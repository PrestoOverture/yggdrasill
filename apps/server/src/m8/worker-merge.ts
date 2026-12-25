import type { Project, WorkItem } from "@ygg/protocol";
import { git, gitLine } from "../board/git.js";
import { boardFile, optionalTip } from "../board/ref.js";
import {
  commitPendingChanges, listWorktrees, mutateWorktrees, requireManagedWorktree, waitForLocks, WorktreeError, worktreeStatus,
} from "../orchestration/worktrees.js";
import { workerSubject } from "./commit-messages.js";

// A conflict is repaired by merging the target into the worker's own checkout. The worker cannot write Git
// metadata, so the server opens the merge before the turn and commits it afterwards. Git records the open
// merge in MERGE_HEAD, which tells a restart how far it got:
//
//   no MERGE_HEAD, not started     nothing has happened
//   no MERGE_HEAD, started         Git died while it wrote the files
//   MERGE_HEAD                     the worker can edit, or has edited
//   the target is an ancestor      the merge is committed

export type ConflictRepair = {
  targetSha: string;
  /** Saved while the checkout is clean, right before Git changes it. Files found without a MERGE_HEAD are then Git's. */
  started?: true;
};

/** The Task's checkout needs a person. Trying again without them would not help. */
export class WorkerCheckoutError extends WorktreeError {
  constructor(message: string) {
    super(409, message);
  }
}

const gitOptions = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "rerere.enabled=false",
  "-c", "merge.conflictStyle=merge", "-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost"];

const mergeHead = (path: string) => optionalTip(path, "MERGE_HEAD");

async function contains(path: string, ref: string, sha: string) {
  return gitLine(path, "merge-base", "--is-ancestor", sha, ref).then(() => true, error => {
    if (error.code !== 1) throw error;
    return false;
  });
}

/** A Git command outlives the server that started it, so wait for it before judging the checkout. */
export async function waitForWorkerGit(path: string, item: WorkItem) {
  const held = await waitForLocks(path, ["index", "HEAD", `refs/heads/${item.branch}`]);
  if (held.length) {
    throw new WorkerCheckoutError("Another Git command has locked the Task worktree. " +
      `If no Git command is running, delete its .lock files (${held.join(", ")}), then restart the server.`);
  }
}

/** The Board always comes from the server's side of the merge. */
async function takeTargetBoard(path: string, targetSha: string) {
  if (await git(path, "diff", "--name-only", targetSha, "--", boardFile)) {
    await git(path, ...gitOptions, "restore", `--source=${targetSha}`, "--staged", "--worktree", "--", boardFile);
  }
}

/** Puts a half-written merge back. Its files stay available under a ref, in case something else wrote one of them. */
async function undoPartialMerge(path: string, item: WorkItem) {
  if (!await worktreeStatus(path)) return;
  await git(path, ...gitOptions, "add", "--all");
  const tree = await gitLine(path, "write-tree");
  const sha = await gitLine(path, ...gitOptions, "commit-tree", tree, "-p", "HEAD", "-m", "Files of an interrupted merge");
  await git(path, ...gitOptions, "update-ref", `refs/yggdrasill/interrupted/${item.id}/${sha}`, sha);
  await git(path, ...gitOptions, "reset", "--hard", "HEAD");
}

/** Merges the target into the worker's checkout and leaves the conflicts for the worker. Safe to repeat after a kill at any step. */
export function openWorkerMerge(project: Project, item: WorkItem, repair: ConflictRepair, saveStarted: () => void): Promise<void> {
  return mutateWorktrees(project.path, async repo => {
    const worktrees = await listWorktrees(repo);
    const worktree = await requireManagedWorktree(repo, worktrees, item.id);
    const { path } = worktree;
    const { targetSha } = repair;
    await waitForWorkerGit(path, item);
    let merging = await mergeHead(path);
    if (!merging && repair.started && await worktreeStatus(path)) {
      // Git releases the index a moment before it writes MERGE_HEAD.
      await Bun.sleep(250);
      merging = await mergeHead(path);
    }
    if (merging && merging !== targetSha) throw new WorkerCheckoutError("The Task worktree holds another unfinished merge. Finish or abort it, then restart the server.");
    if (!merging) {
      if (await contains(path, "HEAD", targetSha)) return;
      if (repair.started) await undoPartialMerge(path, item);
      // Anything written since the last turn is the worker's.
      await commitPendingChanges(repo, worktrees, worktree, { subject: workerSubject(item), serverManaged: true });
      saveStarted();
      try {
        await git(path, ...gitOptions, "merge", "--no-commit", "--no-ff", "--no-autostash", targetSha);
      } catch {
        if (await mergeHead(path) !== targetSha) {
          throw new WorkerCheckoutError("Git could not merge the target branch into the Task worktree. Check the worktree, then restart the server.");
        }
      }
    }
    await takeTargetBoard(path, targetSha);
  }, true);
}

/** How far the repair got when the turn ended. Once the target is in the branch, later comparisons start from it. */
export async function workerMergeState(path: string, item: WorkItem, repair: ConflictRepair | undefined): Promise<"none" | "open" | "committed"> {
  if (!repair) return "none";
  if (await mergeHead(path) === repair.targetSha) {
    await takeTargetBoard(path, repair.targetSha);
    return "open";
  }
  return await contains(path, `refs/heads/${item.branch}`, repair.targetSha) ? "committed" : "none";
}
