import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { Board, FeatureView, SessionInfo } from "@ygg/protocol";
import { readManagedWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { isMissing, reportFile } from "./files.js";
import { git, gitLine, type Repository } from "./git.js";
import { matchFeaturesByPaths } from "./pathspecs.js";

type Activity = Map<string, NonNullable<FeatureView["activeBy"]>[number][]>;
type Features = Board["features"];

function currentLocations(store: Store, session: SessionInfo): string[] {
  if (session.status !== "running" && session.status !== "awaiting_approval") return [];
  const locations = new Set<string>();
  for (const { event } of store.replayEvents(0, session.id).reverse()) {
    if (event.kind === "turn_end") return [];
    if (event.kind === "user_message") return [...locations];
    if (event.kind === "tool_call") {
      for (const path of event.locations ?? []) {
        if (path && !path.includes("\0")) locations.add(resolve(session.cwd, path));
      }
    }
  }
  return [];
}

async function worktreeMatches(path: string, mainHead: string, features: Features): Promise<string[]> {
  try {
    const head = await gitLine(path, "rev-parse", "--verify", "HEAD");
    const commonBase = await gitLine(path, "merge-base", mainHead, head);
    // A managed worktree's initial HEAD reflog entry records the commit it was created from.
    const reflog = await gitLine(path, "reflog", "show", "--format=%H", "HEAD");
    const base = reflog.split("\n").at(-1) || commonBase;
    if (head !== base && head === commonBase) return [];

    const matches = await Promise.all(features.map(async ({ id, paths }) => {
      const [tracked, untracked] = await Promise.all([
        git(path, "diff", "--name-only", "--no-renames", "-z", base, "--", ...paths),
        git(path, "ls-files", "--others", "--exclude-standard", "-z", "--", ...paths),
      ]);
      return tracked || untracked ? [id] : [];
    }));
    return matches.flat();
  } catch (error) {
    // A run can discard its worktree while the board is being read.
    const exists = await stat(path).then(() => true, statError => {
      if (isMissing(statError)) return false;
      throw statError;
    });
    if (exists) throw error;
    return [];
  }
}

// An M8 Task worker's worktree diff counts while its worker can still change it.
const liveTaskStates = new Set(["working", "waiting"]);
const liveSession = (session: SessionInfo) => session.status === "running" || session.status === "awaiting_approval";

/** Sessions whose managed worktree diff counts as activity: M2 run workers and live M8 Task workers. */
export function worktreeSessionIds(store: Store, projectId: string, sessions = store.listSessions(projectId)): Set<string> {
  const taskStates = new Map(store.m8.tasks.list(projectId).flatMap(({ item }) =>
    item.sessionId ? [[item.sessionId, item.state] as const] : []));
  return new Set(sessions.filter(session => session.runId ||
    (session.role === "task-worker" && session.worktreeId && liveTaskStates.has(taskStates.get(session.id) ?? "")))
    .map(session => session.id));
}

export async function readBoardActivity(
  repo: Repository, features: Features, store: Store, projectId: string,
): Promise<Activity> {
  const activity: Activity = new Map();
  const mapped = features.filter(feature => feature.paths.length);
  if (!mapped.length) return activity;
  const sessions = store.listSessions(projectId);
  const diffSessions = worktreeSessionIds(store, projectId, sessions);
  // A live Task worker reports tool-call paths inside its worktree, also during a follow-up on a Ready Task.
  const worktreeSessions = sessions.filter(session => diffSessions.has(session.id) ||
    (session.role === "task-worker" && session.worktreeId && liveSession(session)));
  const runPaths = new Set(worktreeSessions.map(session => session.cwd));
  const managedPaths = new Set<string>();
  const worktrees = new Map<string, Promise<string[]>>();
  if (runPaths.size) {
    const { mainPath, managed } = await readManagedWorktrees(repo, runPaths);
    if (managed.length) {
      const mainHead = await gitLine(mainPath, "rev-parse", "--verify", "HEAD");
      const diffPaths = new Set(sessions.filter(session => diffSessions.has(session.id)).map(session => session.cwd));
      for (const { path } of managed) {
        managedPaths.add(path);
        if (diffPaths.has(path)) worktrees.set(path, worktreeMatches(path, mainHead, mapped));
      }
    }
  }

  const touched = await Promise.all(sessions.map(async session => {
    const managed = (session.runId || session.role === "task-worker") && managedPaths.has(session.cwd);
    const worktree = diffSessions.has(session.id) ? worktrees.get(session.cwd) : undefined;
    const local: string[] = [];
    const project: string[] = [];
    for (const path of currentLocations(store, session)) {
      const file = managed && reportFile(session.cwd, path);
      if (file) local.push(file);
      else {
        const file = reportFile(repo.root, path);
        if (file) project.push(file);
      }
    }
    const [projectMatches, localMatches, changes] = await Promise.all([
      matchFeaturesByPaths(repo.root, project, mapped),
      matchFeaturesByPaths(session.cwd, local, mapped),
      worktree ?? [],
    ]);
    return new Set([...projectMatches, ...localMatches, ...changes]);
  }));

  for (const [index, ids] of touched.entries()) {
    const { id: sessionId, title } = sessions[index];
    for (const id of ids) {
      const sources = activity.get(id) ?? [];
      sources.push({ sessionId, title });
      activity.set(id, sources);
    }
  }
  return activity;
}
