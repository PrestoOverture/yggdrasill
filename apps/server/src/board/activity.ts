import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { Board, FeatureView, PlannedSample, SessionInfo } from "@ygg/protocol";
import { readManagedWorktrees } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { isMissing, reportFile } from "./files.js";
import { git, gitFields, gitLine, type Repository } from "./git.js";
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

    // Read each path once, even on Boards with many features.
    const [tracked, untracked] = await Promise.all([
      git(path, "diff", "--name-only", "--no-renames", "-z", base, "--"),
      git(path, "ls-files", "--others", "--exclude-standard", "-z", "--"),
    ]);
    return await matchFeaturesByPaths(path, [...gitFields(tracked), ...gitFields(untracked)], features, head);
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

// Keep observed scope through candidate review and Merge.
const liveTaskStates = new Set(["working", "waiting", "reviewing", "landing"]);
const liveSession = (session: SessionInfo) => session.status === "running" || session.status === "awaiting_approval";

/** Sessions whose managed worktree diff counts as activity: M2 run workers and live M8 Task workers. */
export function worktreeSessionIds(store: Store, projectId: string, sessions = store.listSessions(projectId)): Set<string> {
  const taskStates = new Map(store.m8.tasks.list(projectId).flatMap(({ item }) =>
    item.sessionId ? [[item.sessionId, item.state] as const] : []));
  return new Set(sessions.filter(session => session.runId ||
    (session.role === "task-worker" && session.worktreeId && liveTaskStates.has(taskStates.get(session.id) ?? "")))
    .map(session => session.id));
}

/** Neither merged nor given up: what such a Task still has to bring isn't missing yet. */
const settledTaskStates = new Set(["landed", "cancelled", "discarded"]);
export type OpenTasks = ReadonlyMap<string, PlannedSample["tasks"]>;

/** The open Tasks that name each feature, by number. */
export function openTasksByFeature(store: Store, projectId: string): OpenTasks {
  const open = new Map<string, PlannedSample["tasks"]>();
  for (const { item } of [...store.m8.tasks.list(projectId)].sort((a, b) => a.item.number - b.item.number)) {
    if (settledTaskStates.has(item.state)) continue;
    for (const id of new Set(item.featureIds)) {
      open.set(id, [...open.get(id) ?? [], { workItemId: item.id, taskNumber: item.number }]);
    }
  }
  return open;
}

export async function readBoardActivity(
  repo: Repository, features: Features, store: Store, projectId: string,
) {
  const observed: Activity = new Map();
  const mapped = features.filter(feature => feature.paths.length);

  const sessions = store.listSessions(projectId);
  const diffSessions = worktreeSessionIds(store, projectId, sessions);
  // A live Task worker reports tool-call paths inside its worktree, also during a follow-up on a Ready Task.
  const worktreeSessions = sessions.filter(session => diffSessions.has(session.id) ||
    (session.role === "task-worker" && session.worktreeId && liveSession(session)));
  const runPaths = new Set(worktreeSessions.map(session => session.cwd));
  const managedPaths = new Set<string>();
  const worktrees = new Map<string, Promise<string[]>>();
  if (mapped.length && runPaths.size) {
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
      const sources = observed.get(id) ?? [];
      sources.push({ sessionId, title });
      observed.set(id, sources);
    }
  }
  const tasks = store.m8.tasks.list(projectId);
  // A Task that names features works on only those. What else its worker touches is observed, not active.
  const named = new Map(tasks.flatMap(({ item }) => {
    const own = new Set(item.featureIds.filter(id => features.some(feature => feature.id === id)));
    return item.sessionId && own.size ? [[item.sessionId, own] as const] : [];
  }));
  const active: Activity = new Map([...observed].flatMap(([id, sources]) => {
    const working = sources.filter(source => named.get(source.sessionId)?.has(id) ?? true);
    return working.length ? [[id, working] as const] : [];
  }));
  // Declared scope also lights up unmapped features. Never attribute it to a tool or diff.
  const bySession = new Map(sessions.map(session => [session.id, session]));
  for (const { item } of tasks) {
    if (!item.sessionId || !["working", "reviewing", "landing"].includes(item.state)) continue;
    const session = bySession.get(item.sessionId);
    if (!session) continue;
    for (const id of item.featureIds) {
      const sources = active.get(id) ?? [];
      if (!sources.some(source => source.sessionId === session.id)) {
        active.set(id, [...sources, { sessionId: session.id, title: session.title }]);
      }
    }
  }
  return { active, observed };
}
