import { posix } from "node:path";
import type { Feature, Project, WorkItem } from "@ygg/protocol";
import { loadBoard } from "../board/files.js";
import { git, gitFields, gitLine } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { createTaskWorktree, findTaskWorktree, finishWorkerWorktree, WorktreeError } from "../orchestration/worktrees.js";

export async function targetBranch(project: Project) {
  const branch = await gitLine(project.path, "symbolic-ref", "--quiet", "HEAD").catch(() => "");
  if (!branch.startsWith("refs/heads/")) throw new ApiError(409, "The registered checkout must be on a branch to create Tasks");
  return branch.slice("refs/heads/".length);
}

export const taskRef = (task: WorkItem) => `refs/heads/${task.branch}`;

export async function openTaskWorktree(project: Project, item: WorkItem) {
  return findTaskWorktree(project.path, item.id, item.branch);
}

export async function ensureTaskWorktree(project: Project, item: WorkItem) {
  try {
    return await openTaskWorktree(project, item);
  } catch (error) {
    if (!(error instanceof WorktreeError) || error.status !== 404 || item.worktreeId || !item.baseSha) throw error;
    return createTaskWorktree(project.path, item.id, item.baseSha);
  }
}

export async function verifyTaskBase(project: Project, item: WorkItem) {
  if (!item.baseSha) throw new ApiError(409, "Task dispatch base is missing");
  await gitLine(project.path, "merge-base", "--is-ancestor", item.baseSha, taskRef(item));
}

export async function finishTaskWorktree(project: Project, item: WorkItem) {
  const tree = await openTaskWorktree(project, item);
  await verifyTaskBase(project, item);
  if (await git(tree.path, "status", "--porcelain=v1", "--", ".yggdrasill/board.json") ||
      await git(tree.path, "diff", "--name-only", item.baseSha!, taskRef(item), "--", ".yggdrasill/board.json")) {
    throw new ApiError(409, "The worker changed board.json. Board changes must go through the coordinator");
  }
  const diffStat = await finishWorkerWorktree(project.path, item.id, item.title, item.baseSha!);
  await verifyTaskBase(project, item);
  const tipSha = await gitLine(project.path, "rev-parse", "--verify", taskRef(item));
  await gitLine(project.path, "update-ref", `refs/yggdrasill/tasks/${item.id}`, tipSha);
  return { diffStat, tipSha };
}

export async function taskDiff(project: Project, item: WorkItem) {
  const from = item.candidateSha ? item.targetSha : item.baseSha;
  const to = item.candidateSha ?? item.tipSha;
  if (!from || !to) return null;
  return git(project.path, "diff", "--no-ext-diff", "--no-textconv", from, to, "--").catch(() => null);
}

export async function boardOverlap(project: Project) {
  const board = await loadBoard(project.path, { checkSamplePaths: false }).catch(() => undefined);
  const matches = new Map<string, Set<string>>();
  const features = new Map<string, Feature>();
  await Promise.all((board?.features ?? []).map(async feature => {
    features.set(feature.id, feature);
    if (feature.paths.length) {
      const output = await git(project.path, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...feature.paths).catch(() => "");
      matches.set(feature.id, new Set(gitFields(output)));
    }
  }));
  const literal = (path: string) => !/^:|[*?[\\]/.test(path) ? posix.normalize(path).replace(/\/$/, "") : undefined;
  const overlaps = (a: string, b: string) => {
    const first = features.get(a);
    const second = features.get(b);
    if (!first?.paths.length || !second?.paths.length) return false;
    if (a === b || [...(matches.get(a) ?? [])].some(path => matches.get(b)?.has(path))) return true;
    return first.paths.some(left => second.paths.some(right => {
      if (left === right) return true;
      const l = literal(left);
      const r = literal(right);
      return l && r && (l === "." || r === "." || l === r || l.startsWith(r + "/") || r.startsWith(l + "/"));
    }));
  };
  return (left: string[], right: string[]) => left.some(a => right.some(b => overlaps(a, b)));
}
