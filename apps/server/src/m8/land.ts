import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Project, WorkItem } from "@ygg/protocol";
import { isMissing } from "../board/files.js";
import { git, gitFields, gitLine, repositoryEnv } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { targetRef, targetTip } from "./integration.js";

type Landable = Extract<WorkItem, { state: "ready" | "landing" }>;
const gitOptions = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

function listPaths(paths: string[]) {
  const shown = paths.slice(0, 5).map(path => /[\s,"\\\p{Cc}]/u.test(path) ? JSON.stringify(path) : path);
  const remaining = paths.length - shown.length;
  return shown.join(", ") + (remaining ? ` and ${remaining} more` : "");
}

async function checkCheckoutBranch(root: string, item: Landable) {
  const ref = await gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(() => "");
  if (ref === targetRef(item)) return;
  const current = ref ? `on branch ${ref.replace(/^refs\/heads\//, "")}` : "not on a branch";
  throw new ApiError(409, `The checkout is ${current}. Switch to ${item.targetBranch}, then click Merge again.`);
}

async function checkCheckoutIndex(root: string) {
  const gitDir = await gitLine(root, "rev-parse", "--absolute-git-dir");
  const markers = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "rebase-merge", "rebase-apply"];
  for (const marker of markers) {
    const present = await lstat(join(gitDir, marker)).catch(error => {
      if (!isMissing(error)) throw error;
    });
    if (present) throw new ApiError(409, "Finish the Git operation in the checkout, then click Merge again.");
  }
  const index = gitFields(await git(root, "ls-files", "-v", "-z"));
  const hidden = index.filter(entry => /^[Sa-z] /.test(entry)).map(entry => entry.slice(2));
  if (hidden.length) {
    throw new ApiError(409, `Git skips changes to ${listPaths(hidden)}. Set Git to check these files again, then click Merge again.`);
  }
}

async function localChangesDetail(root: string, entries: string[], recovering: boolean) {
  const tracked: string[] = [];
  let untracked: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const status = entry.slice(0, 2);
    if (status === "??") untracked.push(entry.slice(3));
    else if (status !== "!!" && !recovering) tracked.push(entry.slice(3));
    // In porcelain -z the source of a rename or copy follows as a bare path.
    if (/[RC]/.test(status)) {
      const source = entries[++i];
      if (!recovering && status.includes("R")) tracked.push(source);
    }
  }
  // Expand untracked directories only for the message. Fall back to the
  // directory names if the listing is too large or the files have moved.
  if (untracked.some(path => path.endsWith("/"))) {
    const expanded = await git(root, ...gitOptions, "--no-optional-locks", "ls-files", "--others", "--exclude-standard", "-z")
      .catch(() => "");
    if (expanded) untracked = gitFields(expanded);
  }
  const paths = listPaths([...new Set([...tracked, ...untracked])]);
  const action = tracked.length ? "Commit or stash all listed changes" : "Move the files out of the checkout";
  return `The checkout has local changes in ${paths}. ${action}, then click Merge again.`;
}

async function checkLocalFiles(root: string, item: Landable, recovering = false) {
  // read-tree protects ordinary untracked files but may replace ignored ones.
  const [changed, status, ignoreCase] = await Promise.all([
    git(root, "diff", "--name-only", "--no-renames", "-z", item.targetSha, item.candidateSha, "--"),
    git(root, ...gitOptions, "--no-optional-locks", "status", "--porcelain=v1", "-z",
      "--untracked-files=normal", "--ignored=matching", "--ignore-submodules=none"),
    gitLine(root, "config", "--bool", "--get", "core.ignorecase").catch(() => ""),
  ]);
  const normalize = (path: string) => ignoreCase === "true" ? path.toLowerCase() : path;
  const touched = gitFields(changed).map(normalize);
  const entries = gitFields(status);
  if (entries.some(entry => recovering ? entry.startsWith("?? ") : !entry.startsWith("!! "))) {
    throw new ApiError(409, await localChangesDetail(root, entries, recovering));
  }
  const overlaps: string[] = [];
  for (const entry of entries) {
    if (!entry.startsWith("!! ")) continue;
    const path = normalize(entry.slice(3).replace(/\/$/, ""));
    if (touched.some(file => file === path || file.startsWith(path + "/") || path.startsWith(file + "/"))) {
      overlaps.push(entry.slice(3));
    }
  }
  if (overlaps.length) {
    throw new ApiError(409, `Merge would overwrite ignored local files (${listPaths(overlaps)}). Move them out of the checkout, then click Merge again.`);
  }
}

async function withLockedHead(root: string, item: Landable, command: string, action: () => Promise<void>) {
  // Git prepares the expected-old ref update and holds its locks while read-tree
  // updates the registered index and files. EOF aborts the ref transaction.
  const child = spawn("git", ["-C", root, ...gitOptions, "update-ref", "--stdin", "-m", `ygg land: ${item.id}`], {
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
    if (!prepared) throw new ApiError(409, "Git could not lock the target branch for the merge");
    await action();
    child.stdin.end("commit\n");
    if ((await replies.next()).value !== "commit: ok" || await exit !== 0) {
      throw new ApiError(409, "Git could not finish the merge. Check the index and working tree before retrying");
    }
  } finally {
    if (!child.stdin.writableEnded) child.stdin.end(prepared ? "abort\n" : undefined);
    lines.close();
    await exit;
  }
}

async function updateCheckout(root: string, from: string, to: string) {
  try {
    await git(root, ...gitOptions, "read-tree", "-m", "-u", "--no-sparse-checkout", "--recurse-submodules", from, to);
  } catch {
    throw new ApiError(409, "Git could not safely update the checkout. Check for local files, submodule changes or Git locks");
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
    await checkCheckoutIndex(root);
    await checkLocalFiles(root, item);
    await updateCheckout(root, item.targetSha, item.candidateSha);
    checkoutPrepared();
  });
  return { kind: "landed" };
}

export async function restorePreparedCheckout(project: Project, item: Landable) {
  const root = project.path;
  await withLockedHead(root, item, `verify HEAD ${item.targetSha}`, async () => {
    await checkCheckoutIndex(root);
    await checkLocalFiles(root, item, true);
    // Only reverse the completed checkout step if the index and files still
    // match the candidate exactly. Preserve anything edited after the crash.
    await git(root, ...gitOptions, "diff-index", "--cached", "--quiet", item.candidateSha, "--");
    await git(root, ...gitOptions, "diff-files", "--quiet", "--ignore-submodules=none", "--");
    await updateCheckout(root, item.candidateSha, item.targetSha);
  });
}

export async function candidateLanded(project: Project, item: Landable, head: string) {
  if (head === item.candidateSha) return true;
  const entries = await git(project.path, "reflog", "show", "--format=%H%x09%gs", targetRef(item));
  return entries.split("\n").includes(`${item.candidateSha}\tygg land: ${item.id}`);
}
