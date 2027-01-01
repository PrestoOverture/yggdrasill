import { posix } from "node:path";
import type { Feature, Project, WorkItem } from "@ygg/protocol";
import { loadBoard } from "../board/files.js";
import { git, gitFields, gitLine, isCommitId, repositoryEnv, withGitProcess } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { boardFile } from "../board/ref.js";
import { createTaskWorktree, findTaskWorktree, finishWorkerWorktree, WorktreeError } from "../orchestration/worktrees.js";
import { workerSubject } from "./commit-messages.js";
import { waitForWorkerGit, workerMergeState, type ConflictRepair } from "./worker-merge.js";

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

export async function finishTaskWorktree(project: Project, item: WorkItem, repair?: ConflictRepair) {
  const tree = await openTaskWorktree(project, item);
  await waitForWorkerGit(tree.path, item);
  await verifyTaskBase(project, item);
  const merge = await workerMergeState(tree.path, item, repair);
  const baseSha = merge === "none" ? item.baseSha! : repair!.targetSha;
  // An open merge has just taken the target's Board.
  if (merge !== "open" && (await git(tree.path, "status", "--porcelain=v1", "--", boardFile) ||
      await git(tree.path, "diff", "--name-only", baseSha, taskRef(item), "--", boardFile))) {
    throw new ApiError(409, "The worker changed board.json. Board changes must go through the coordinator");
  }
  const diffStat = await finishWorkerWorktree(project.path, item.id, item.title,
    { base: baseSha, subject: workerSubject(item), merging: merge === "open" });
  await verifyTaskBase(project, { ...item, baseSha });
  if (repair?.mergeBase) await git(tree.path, "config", "--local", `branch.${item.branch}.ygg-base`, baseSha);
  const tipSha = await gitLine(project.path, "rev-parse", "--verify", taskRef(item));
  await gitLine(project.path, "update-ref", `refs/yggdrasill/tasks/${item.id}`, tipSha);
  return { baseSha, diffStat, tipSha };
}

const taskDiffArgs = ["diff", "--no-ext-diff", "--no-textconv"];

export async function taskDiff(project: Project, item: WorkItem, redact: (text: string, truncated: boolean) => string) {
  const from = item.candidateSha ? item.targetSha : item.baseSha;
  const to = item.candidateSha ?? item.tipSha;
  if (!from || !to) return null;
  return git(project.path, ...taskDiffArgs, from, to, "--").then(patch => redact(patch, false)).catch(() => null);
}

/** Old candidates can include all worker turns, a merge commit and a Board snapshot. */
export async function legacyHistory(project: Project, item: WorkItem, redact: (text: string, truncated: boolean) => string) {
  const { targetSha, candidateSha, commit } = item;
  if (commit || !targetSha || !candidateSha || !isCommitId(targetSha) || !isCommitId(candidateSha)) return;
  const [log, board] = await Promise.all([
    git(project.path, "--no-replace-objects", "log", "--no-show-signature", "--no-notes", "--no-color",
      "--format=%H%x00%s%x00%an%x00%ae", "-z", `${targetSha}..${candidateSha}`, "--"),
    git(project.path, ...taskDiffArgs, "--name-only", targetSha, candidateSha, "--", boardFile),
  ]);
  const fields = gitFields(log);
  const legacyCommits = [];
  for (let i = 0; i < fields.length; i += 4) {
    legacyCommits.push({ sha: fields[i], subject: redact(fields[i + 1], false),
      author: { name: redact(fields[i + 2], false), email: redact(fields[i + 3], false) } });
  }
  return { legacyCommits, legacyBoardChanged: !!board };
}

export const taskDiffLimit = { maxBytes: 64 * 1024, maxFiles: 100 };

export async function candidatePatch(project: Project, from: string, to: string,
  redact: (text: string, truncated: boolean) => string) {
  if (!isCommitId(from) || !isCommitId(to)) throw new ApiError(409, "Candidate commits are unavailable");
  return withGitProcess(async () => {
    const child = Bun.spawn(["git", "-C", project.path, "--no-pager", "--no-replace-objects", "-c", "core.fsmonitor=false",
      ...taskDiffArgs, "--patch", "--no-color", "--submodule=short",
      "--ignore-submodules=none", "--output-indicator-context= ", "--output-indicator-old=-",
      "--output-indicator-new=+", `${from}^{commit}`, `${to}^{commit}`, "--"], {
      env: { ...repositoryEnv(), GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
      stdin: "ignore", stdout: "pipe", stderr: "ignore",
    });
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let truncated = false;
    try {
      for await (const chunk of child.stdout) {
        const remaining = taskDiffLimit.maxBytes - bytes;
        chunks.push(chunk.subarray(0, remaining));
        bytes += Math.min(chunk.length, remaining);
        if (chunk.length > remaining) {
          truncated = true;
          break;
        }
      }
    } finally {
      if (truncated) child.kill();
      if (await child.exited && !truncated) throw new ApiError(409, "Candidate patch is unavailable");
    }
    let patch = new TextDecoder().decode(Buffer.concat(chunks, bytes), { stream: truncated });
    let files = 0;
    for (const header of patch.matchAll(/(?:^|\n)(?=diff --git )/g)) {
      if (++files > taskDiffLimit.maxFiles) {
        patch = patch.slice(0, header.index + header[0].length);
        truncated = true;
        break;
      }
    }
    patch = redact(patch, truncated);
    const encoded = Buffer.from(patch);
    if (encoded.length > taskDiffLimit.maxBytes) {
      return { patch: new TextDecoder().decode(encoded.subarray(0, taskDiffLimit.maxBytes), { stream: true }), truncated: true };
    }
    return { patch, truncated };
  });
}

export const loadScopeBoard = (project: Project) =>
  loadBoard(project.path, { checkSamplePaths: false }).catch(() => undefined);

export function validateFeatureIds(featureIds: string[] | undefined, boardFeatureIds: ReadonlySet<string>) {
  const unique = [...new Set(featureIds)];
  const unknown = unique.filter(id => !boardFeatureIds.has(id));
  if (unknown.length) {
    throw new ApiError(400, `Unknown Board feature IDs: ${unknown.join(", ")}. ` +
      "Pass only feature IDs from get_board, or omit featureIds when the Board has no matching feature.");
  }
  return unique;
}

export async function boardOverlap(project: Project) {
  const board = await loadScopeBoard(project);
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
  return {
    overlaps: (left: string[], right: string[]) => left.some(a => right.some(b => overlaps(a, b))),
    /** Board feature IDs in the checkout's board.json; empty when it has no Board. */
    featureIds: new Set(features.keys()),
  };
}
