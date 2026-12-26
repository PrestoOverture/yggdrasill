import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { MAX_LAND_REFUSAL_PATHS, type LandRefusalDetails, type Project, type WorkItem } from "@ygg/protocol";
import { isMissing } from "../board/files.js";
import { git, gitFields, gitLine, repositoryEnv } from "../board/git.js";
import { movingBranch } from "../board/watch.js";
import { ApiError } from "../http/errors.js";
import { targetRef, targetTip } from "./integration.js";

type Landable = Extract<WorkItem, { state: "ready" | "landing" }>;
/** Merge has a Task id. A Board publication has none. */
export type CheckoutUpdate = Pick<Landable, "targetBranch" | "targetSha" | "candidateSha"> & { id?: string };
const reflogReason = (item: CheckoutUpdate) => item.id ? `ygg land: ${item.id}` : "Publish Board edits";
export const retry = (item: CheckoutUpdate) => item.id ? "click Merge again" : "publish the Board again";
const gitOptions = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

export class LandRefusal extends ApiError {
  constructor(readonly details: LandRefusalDetails, message: string) {
    super(409, message);
  }
}

function blockingPaths(paths: string[]) {
  const shown = paths.slice(0, MAX_LAND_REFUSAL_PATHS);
  return { paths: shown, more: paths.length - shown.length };
}

function listPaths(paths: string[]) {
  const shown = paths.slice(0, 5).map(path => /[\s,"\\\p{Cc}]/u.test(path) ? JSON.stringify(path) : path);
  const remaining = paths.length - shown.length;
  return shown.join(", ") + (remaining ? ` and ${remaining} more` : "");
}

/** Lists the paths recovery must leave alone, with how the person clears them. `tracked` are those Git knows. */
export function reviewPaths(item: CheckoutUpdate, reason: string, paths: string[], tracked: string[]) {
  const known = new Set(tracked);
  const move = paths.filter(path => !known.has(path));
  // A file that became a directory, or the reverse, lists both. Git refuses the inner names next to the outer one.
  const listed = new Set(paths.filter(path => known.has(path)));
  const restore = [...listed].filter(path => !path.split("/").some((_, i, parts) => i > 0 && listed.has(parts.slice(0, i).join("/"))));
  // The person pastes this command into a shell. A name must not run anything or match other files there.
  const plain = restore.every(path => /^[\w./@+][\w./@+-]*$/.test(path));
  const command = restore.length > 5 ? `"git restore --staged --worktree" on ${listPaths(restore)}` :
    plain ? `"git restore --staged --worktree ${restore.join(" ")}"` :
    `"git --literal-pathspecs restore --staged --worktree -- ${restore.map(path => `'${path.replaceAll("'", "'\\''")}'`).join(" ")}"`;
  const steps = [
    ...(restore.length ? [`keep a copy of any changes you want, run ${command}`] : []),
    ...(move.length ? [`move ${listPaths(move)} out of the checkout`] : []),
  ].join(", ");
  return new LandRefusal({ kind: "recovery_needed", ...blockingPaths(paths), hasTracked: restore.length > 0 },
    `${reason} ${steps[0].toUpperCase()}${steps.slice(1)}, then ${retry(item)}.`);
}

async function checkCheckoutBranch(root: string, item: CheckoutUpdate) {
  const ref = await gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(() => "");
  if (ref === targetRef(item)) return;
  const currentBranch = ref ? ref.replace(/^refs\/heads\//, "") : undefined;
  const current = currentBranch ? `on branch ${currentBranch}` : "not on a branch";
  throw new LandRefusal({ kind: "wrong_branch", currentBranch, expectedBranch: item.targetBranch },
    `The checkout is ${current}. Switch to ${item.targetBranch}, then ${retry(item)}.`);
}

async function checkCheckoutIndex(root: string, item: CheckoutUpdate) {
  const gitDir = await gitLine(root, "rev-parse", "--absolute-git-dir");
  const markers = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "rebase-merge", "rebase-apply"];
  for (const marker of markers) {
    const present = await lstat(join(gitDir, marker)).catch(error => {
      if (!isMissing(error)) throw error;
    });
    if (present) throw new LandRefusal({ kind: "git_operation" }, `Finish the Git operation in the checkout, then ${retry(item)}.`);
  }
  const index = gitFields(await git(root, "ls-files", "-v", "-z"));
  const conflicts = index.filter(entry => entry.startsWith("M ")).map(entry => entry.slice(2));
  if (conflicts.length) {
    const paths = [...new Set(conflicts)];
    throw new LandRefusal({ kind: "conflicts", ...blockingPaths(paths) },
      `Resolve the Git conflicts in ${listPaths(paths)}, then ${retry(item)}.`);
  }
  const hidden = index.filter(entry => /^[Sa-z] /.test(entry)).map(entry => entry.slice(2));
  if (hidden.length) {
    throw new LandRefusal({ kind: "hidden_index", ...blockingPaths(hidden) },
      `Git skips changes to ${listPaths(hidden)}. Set Git to check these files again, then ${retry(item)}.`);
  }
}

function pathOverlap(changed: string[], ignoreCase: boolean) {
  const normalize = (path: string) => ignoreCase ? path.toLowerCase() : path;
  const files = new Set(changed.map(normalize));
  const directories = new Set<string>();
  for (const path of files) {
    for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) directories.add(path.slice(0, i));
  }
  return (local: string) => {
    const path = normalize(local.replace(/\/$/, ""));
    if (files.has(path) || directories.has(path)) return true;
    for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
      if (files.has(path.slice(0, i))) return true;
    }
    return false;
  };
}

const diffNames = [...gitOptions, "--no-optional-locks", "diff", "--name-only", "--no-renames", "--ignore-submodules=none", "-z"];

export async function updatedPaths(root: string, item: CheckoutUpdate) {
  return gitFields(await git(root, ...diffNames, item.targetSha, item.candidateSha, "--"));
}

/** Local changes, against the given tree, that overlap the listed paths. */
export async function localChanges(root: string, from: string, changed: string[]) {
  const [staged, status, ignoreCase] = await Promise.all([
    git(root, ...diffNames, "--cached", from, "--"),
    git(root, ...gitOptions, "--no-optional-locks", "status", "--porcelain=v1", "-z", "--no-renames",
      "--untracked-files=all", "--ignored=matching", "--ignore-submodules=none"),
    gitLine(root, "config", "--bool", "--get", "core.ignorecase").catch(() => ""),
  ]);
  const overlaps = pathOverlap(changed, ignoreCase === "true");
  const tracked = new Set(gitFields(staged).filter(overlaps));
  const untracked: string[] = [];
  const ignored: string[] = [];
  for (const entry of gitFields(status)) {
    const path = entry.slice(3);
    if (!overlaps(path)) continue;
    if (entry.startsWith("?? ")) untracked.push(path);
    else if (entry.startsWith("!! ")) {
      // Git can collapse a whole ignored directory. Expand only potential
      // collisions so a sibling in it (or a large unrelated cache) is harmless.
      if (path.endsWith("/")) {
        const files = await git(root, ...gitOptions, "--literal-pathspecs", "ls-files", "--others", "-z", "--", path);
        for (const file of gitFields(files)) if (overlaps(file)) ignored.push(file);
      } else ignored.push(path);
    } else if (entry[1] !== " ") {
      // The second column compares the working tree to the index.
      tracked.add(path);
    }
  }
  const paths = [...new Set([...tracked, ...untracked, ...ignored])];
  return { paths, tracked: [...tracked], hasTracked: tracked.size > 0, onlyIgnored: !tracked.size && !untracked.length };
}

async function withLockedHead(root: string, item: CheckoutUpdate, command: string, action: () => Promise<void>) {
  const operation = item.id ? "the merge" : "Board publication";
  // Git prepares the expected-old ref update and holds its locks while read-tree
  // updates the registered index and files. EOF aborts the ref transaction.
  const child = spawn("git", ["-C", root, ...gitOptions, "update-ref", "--stdin", "-m", reflogReason(item)], {
    env: repositoryEnv(), stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.on("error", () => {});
  const exit = new Promise<number | null>(resolve => {
    child.once("error", () => resolve(null));
    child.once("close", resolve);
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const replies = lines[Symbol.asyncIterator]();
  let prepared = false;
  try {
    child.stdin.write(`start\n${command}\nprepare\n`);
    prepared = (await replies.next()).value === "start: ok" && (await replies.next()).value === "prepare: ok";
    // A different branch can itself cause prepare to fail when its tip differs.
    await checkCheckoutBranch(root, item);
    if (!prepared) throw new LandRefusal({ kind: "other" }, `Git could not lock the target branch for ${operation}`);
    await action();
    child.stdin.end("commit\n");
    if ((await replies.next()).value !== "commit: ok" || await exit !== 0) {
      throw new LandRefusal({ kind: "other" }, `Git could not finish ${operation}. Check the index and working tree before retrying`);
    }
  } finally {
    if (!child.stdin.writableEnded) child.stdin.end(prepared ? "abort\n" : undefined);
    lines.close();
    await exit;
  }
}

async function checkBeforeAdvance(root: string, item: CheckoutUpdate) {
  const { paths, hasTracked, onlyIgnored } = await localChanges(root, item.targetSha, await updatedPaths(root, item));
  if (!paths.length) return;
  const listed = listPaths(paths);
  if (onlyIgnored) {
    throw new LandRefusal({ kind: "ignored_overlap", ...blockingPaths(paths), hasTracked },
      `${item.id ? "Merge" : "Publishing the Board"} would overwrite ignored local files (${listed}). Move them out of the checkout, then ${retry(item)}.`);
  }
  const action = hasTracked ? "Commit or move the listed changes" : "Move the files out of the checkout";
  throw new LandRefusal({ kind: "local_changes", ...blockingPaths(paths), hasTracked },
    `The checkout has local changes in ${listed}. ${action}, then ${retry(item)}.`);
}

async function checkBeforeRestore(root: string, item: CheckoutUpdate, retrying: boolean) {
  // Compare the index to the candidate explicitly. HEAD is still the target, but
  // every affected index entry and file must be exactly as Git left it.
  const changed = await updatedPaths(root, item);
  const { paths, hasTracked } = await localChanges(root, item.candidateSha, changed);
  if (!paths.length) return;
  const left = await localChanges(root, item.targetSha, changed);
  const remaining = new Set(left.paths);
  const unclear = paths.filter(path => remaining.has(path));
  if (unclear.length) {
    throw reviewPaths(item, `The server cannot tell your changes from the Merge's in ${listPaths(unclear)}.`, unclear, left.tracked);
  }
  // The other paths are back as the branch has them. Somebody has started to sort out
  // the checkout, so leave the rest to them until they ask for the Merge again.
  if (retrying) return;
  throw new LandRefusal({ kind: "recovery_needed", ...blockingPaths(paths), hasTracked },
    `The checkout no longer has the Merge's version of ${listPaths(paths)}, so its other files were left in place. To put them back and merge, ${retry(item)}.`);
}

async function updateCheckout(root: string, from: string, to: string) {
  try {
    // After preflight, refresh stat data only. read-tree otherwise rejects
    // files the person edited and then restored byte for byte.
    await git(root, ...gitOptions, "update-index", "-q", "--refresh");
    await git(root, ...gitOptions, "read-tree", "-m", "-u", "--no-sparse-checkout", "--recurse-submodules", from, to);
  } catch {
    throw new LandRefusal({ kind: "other" }, "Git could not safely update the checkout. Check for local files, submodule changes or Git locks");
  }
}

/** Moves the branch and the checkout together. `verify` adds conditions to the same ref transaction. */
async function advanceCheckout(root: string, item: CheckoutUpdate, beforeChange: () => void, verify = "") {
  const { targetSha, candidateSha } = item;
  await movingBranch(root, targetSha, candidateSha, () =>
    withLockedHead(root, item, `update HEAD ${candidateSha} ${targetSha}${verify}`, async () => {
      await checkCheckoutIndex(root, item);
      await checkBeforeAdvance(root, item);
      beforeChange();
      await updateCheckout(root, targetSha, candidateSha);
    }));
}

export async function advanceBoard(root: string, item: CheckoutUpdate, ref: string, expectedRefSha: string, beforeChange: () => void) {
  await advanceCheckout(root, item, beforeChange, `\nverify ${ref} ${expectedRefSha}`);
}

export async function advanceCandidate(project: Project, item: Landable, beforeChange: () => void): Promise<
  { kind: "landed" } | { kind: "moved"; targetSha: string }
> {
  const root = project.path;
  const targetSha = await targetTip(project, item);
  if (targetSha !== item.targetSha) return { kind: "moved", targetSha };
  await git(root, "merge-base", "--is-ancestor", item.targetSha, item.candidateSha);
  await advanceCheckout(root, item, beforeChange);
  return { kind: "landed" };
}

/** Puts the affected files back. `retrying` when the person has seen a refusal and asked again. */
export async function restorePreparedCheckout(root: string, item: CheckoutUpdate, retrying: boolean) {
  await withLockedHead(root, item, `verify HEAD ${item.targetSha}`, async () => {
    await checkCheckoutIndex(root, item);
    await checkBeforeRestore(root, item, retrying);
    await updateCheckout(root, item.candidateSha, item.targetSha);
  });
}

export async function candidateLanded(project: Pick<Project, "path">, item: CheckoutUpdate, head: string) {
  if (head === item.candidateSha) return true;
  const entries = await git(project.path, "reflog", "show", "--format=%H%x09%gs", targetRef(item));
  return entries.split("\n").includes(`${item.candidateSha}\t${reflogReason(item)}`);
}
