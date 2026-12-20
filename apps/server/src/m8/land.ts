import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { MAX_LAND_REFUSAL_PATHS, type LandRefusalDetails, type Project, type WorkItem } from "@ygg/protocol";
import { isMissing } from "../board/files.js";
import { git, gitFields, gitLine, repositoryEnv } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { targetRef, targetTip } from "./integration.js";

type Landable = Extract<WorkItem, { state: "ready" | "landing" }>;
type CheckoutUpdate = Pick<Landable, "targetBranch" | "targetSha" | "candidateSha"> & { id?: string };
const retry = (item: CheckoutUpdate) => item.id ? "click Merge again" : "publish the Board again";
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

async function checkoutBlockers(root: string, from: string, to: string) {
  // Compare the index to the source tree explicitly. During recovery HEAD is
  // still the target, but every affected index entry must match the candidate.
  const diff = [...gitOptions, "--no-optional-locks", "diff", "--name-only", "--no-renames", "--ignore-submodules=none", "-z"];
  const [changed, staged, status, ignoreCase] = await Promise.all([
    git(root, ...diff, from, to, "--"),
    git(root, ...diff, "--cached", from, "--"),
    git(root, ...gitOptions, "--no-optional-locks", "status", "--porcelain=v1", "-z", "--no-renames",
      "--untracked-files=all", "--ignored=matching", "--ignore-submodules=none"),
    gitLine(root, "config", "--bool", "--get", "core.ignorecase").catch(() => ""),
  ]);
  const overlaps = pathOverlap(gitFields(changed), ignoreCase === "true");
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
  return { paths, hasTracked: tracked.size > 0, onlyIgnored: !tracked.size && !untracked.length };
}

async function withLockedHead(root: string, item: CheckoutUpdate, command: string, action: () => Promise<void>) {
  const reason = item.id ? `ygg land: ${item.id}` : "Publish Board edits";
  const operation = item.id ? "the merge" : "Board publication";
  // Git prepares the expected-old ref update and holds its locks while read-tree
  // updates the registered index and files. EOF aborts the ref transaction.
  const child = spawn("git", ["-C", root, ...gitOptions, "update-ref", "--stdin", "-m", reason], {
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

async function updateCheckout(root: string, item: CheckoutUpdate, direction: "advance" | "restore") {
  await checkCheckoutIndex(root, item);
  const [from, to] = direction === "advance" ? [item.targetSha, item.candidateSha] : [item.candidateSha, item.targetSha];
  const { paths, hasTracked, onlyIgnored } = await checkoutBlockers(root, from, to);
  if (paths.length) {
    const listed = listPaths(paths);
    if (direction === "restore") {
      throw new LandRefusal({ kind: "recovery_needed", ...blockingPaths(paths), hasTracked },
        `The index or working tree differs from the candidate at ${listed}. Review these paths before retrying ${item.id ? "Merge" : "Board publication"}.`);
    }
    if (onlyIgnored) {
      throw new LandRefusal({ kind: "ignored_overlap", ...blockingPaths(paths), hasTracked },
        `${item.id ? "Merge" : "Publishing the Board"} would overwrite ignored local files (${listed}). Move them out of the checkout, then ${retry(item)}.`);
    }
    const action = hasTracked ? "Commit or move the listed changes" : "Move the files out of the checkout";
    throw new LandRefusal({ kind: "local_changes", ...blockingPaths(paths), hasTracked },
      `The checkout has local changes in ${listed}. ${action}, then ${retry(item)}.`);
  }
  try {
    // After preflight, refresh stat data only. read-tree otherwise rejects
    // files the person edited and then restored byte for byte.
    await git(root, ...gitOptions, "update-index", "-q", "--refresh");
    await git(root, ...gitOptions, "read-tree", "-m", "-u", "--no-sparse-checkout", "--recurse-submodules", from, to);
  } catch {
    throw new LandRefusal({ kind: "other" }, "Git could not safely update the checkout. Check for local files, submodule changes or Git locks");
  }
}

export async function advanceBoard(root: string, targetBranch: string, targetSha: string, candidateSha: string,
  ref: string, expectedRefSha: string) {
  const item = { targetBranch, targetSha, candidateSha };
  let prepared = false;
  try {
    await withLockedHead(root, item, `update HEAD ${candidateSha} ${targetSha}\nverify ${ref} ${expectedRefSha}`, async () => {
      await updateCheckout(root, item, "advance");
      prepared = true;
    });
  } catch (error) {
    // If Git failed after read-tree, reverse only the exact prepared paths,
    // under the same old-HEAD and overlap checks used by Merge recovery.
    if (prepared) {
      if (await gitLine(root, "rev-parse", "--verify", "HEAD") === candidateSha) return;
      await restorePreparedCheckout({ path: root }, item);
    }
    throw error;
  }
}

export async function advanceCandidate(project: Project, item: Landable, checkoutPrepared: () => void): Promise<
  { kind: "landed" } | { kind: "moved"; targetSha: string }
> {
  const root = project.path;
  const targetSha = await targetTip(project, item);
  if (targetSha !== item.targetSha) return { kind: "moved", targetSha };
  await git(root, "merge-base", "--is-ancestor", item.targetSha, item.candidateSha);
  await withLockedHead(root, item, `update HEAD ${item.candidateSha} ${item.targetSha}`, async () => {
    await updateCheckout(root, item, "advance");
    checkoutPrepared();
  });
  return { kind: "landed" };
}

export async function restorePreparedCheckout(project: Pick<Project, "path">, item: CheckoutUpdate) {
  const root = project.path;
  await withLockedHead(root, item, `verify HEAD ${item.targetSha}`, async () => {
    await updateCheckout(root, item, "restore");
  });
}

export async function candidateLanded(project: Project, item: Landable, head: string) {
  if (head === item.candidateSha) return true;
  const entries = await git(project.path, "reflog", "show", "--format=%H%x09%gs", targetRef(item));
  return entries.split("\n").includes(`${item.candidateSha}\tygg land: ${item.id}`);
}
