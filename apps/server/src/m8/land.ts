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

function checkoutBranch(root: string) {
  return gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(() => "");
}

async function checkCheckoutIndex(root: string) {
  const gitDir = await gitLine(root, "rev-parse", "--absolute-git-dir");
  const markers = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "rebase-merge", "rebase-apply"];
  for (const marker of markers) {
    const present = await lstat(join(gitDir, marker)).catch(error => {
      if (!isMissing(error)) throw error;
    });
    if (present) throw new ApiError(409, "Finish the Git operation in the registered checkout before merging");
  }
  const index = gitFields(await git(root, "ls-files", "-v", "-z"));
  if (index.some(entry => /^[Sa-z] /.test(entry))) {
    throw new ApiError(409, "Merge requires a full checkout with no hidden index changes");
  }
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
    throw new ApiError(409, "The registered checkout has local changes. Commit or stash them before merging");
  }
  for (const entry of entries) {
    if (!entry.startsWith("!! ")) continue;
    const path = normalize(entry.slice(3).replace(/\/$/, ""));
    if (touched.some(file => file === path || file.startsWith(path + "/") || path.startsWith(file + "/"))) {
      throw new ApiError(409, "An ignored local file overlaps the candidate. Move it out of the checkout before merging");
    }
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
    if ((await replies.next()).value !== "start: ok" || (await replies.next()).value !== "prepare: ok") {
      throw new ApiError(409, "Git could not lock the target branch for the merge");
    }
    prepared = true;
    if (await checkoutBranch(root) !== targetRef(item)) {
      throw new ApiError(409, "The registered checkout must be on the Task's target branch");
    }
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
