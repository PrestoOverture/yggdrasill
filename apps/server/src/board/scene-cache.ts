import { readFile } from "node:fs/promises";
import {
  applyBoardSceneM8, compileBoardScene, compileBoardSceneM8, type Board, type BoardM8Snapshot, type BoardM8TaskContext,
  type BoardScene, type BoardSceneBase, type FeatureView,
} from "@ygg/protocol";
import { acceptanceSceneConcerns } from "../acceptance/board-evidence.js";
import type { Store } from "../store/index.js";
import { readBoardActivity, worktreeSessionIds } from "./activity.js";
import { boardFile, boardPath, isMissing, loadBoard } from "./files.js";
import { git, gitFields, gitLine, type Repository } from "./git.js";
import { matchFeaturesByPaths } from "./pathspecs.js";
import { getRunningBoardRun, getRunningBoardVerify } from "./run.js";
import { boardStatePath, readBoardState } from "./state.js";
import { createBoardView } from "./view.js";

/** Reads the Board's M8 records (the M8 engine), or nothing when M8 is unavailable. */
export type BoardM8Source = { boardSnapshot(projectId: string): BoardM8Snapshot };

type Activity = Map<string, NonNullable<FeatureView["activeBy"]>>;
type BaseEntry = {
  key: string;
  compiledAt: number;
  base: BoardScene;
  identity: BoardSceneBase;
  language?: string;
  head: string;
  root: string;
  features: Board["features"];
  activity: Activity;
  /** Candidate diff feature matches, keyed by target..candidate. Immutable for this base. */
  candidates: Map<string, Promise<string[]>>;
};

/**
 * A cached base can serve stale `active` from live worktrees at the same HEAD. A full scene request always
 * recompiles; a Task-only refresh reuses a base for at most this long.
 */
export const BASE_SCENE_MAX_AGE_MS = 30_000;

/** Counts compiles, so tests can tell a Task-only refresh from a full one. */
export const boardSceneCounters = { base: 0, m8: 0 };

const bases = new Map<string, BaseEntry>();
let nextSeq = Date.now();

async function readOptional(path: string) {
  return readFile(path, "utf8").catch(error => {
    if (isMissing(error)) return "";
    throw error;
  });
}

/** Cheap inputs of the base scene: no tree walks, diffs or pathspec matching. Live worktree content is not here. */
async function baseKey(repo: Repository, store: Store, projectId: string) {
  const [head, board, state] = await Promise.all([
    gitLine(repo.root, "rev-parse", "--verify", "HEAD"),
    boardPath(repo.root, boardFile).then(readOptional),
    boardStatePath(repo).then(readOptional),
  ]);
  const sessions = store.listSessions(projectId);
  const worktrees = worktreeSessionIds(store, projectId, sessions);
  return {
    head,
    key: String(Bun.hash(JSON.stringify([
      repo.root, head, board, state, getRunningBoardRun(repo)?.id ?? null, getRunningBoardVerify(repo) ?? null,
      store.m8.verifications.listAll(projectId),
      // Which sessions can be active: live turns report tool-call locations, Task and run worktrees report diffs.
      sessions.filter(session => worktrees.has(session.id) ||
        session.status === "running" || session.status === "awaiting_approval").map(({ id, status }) => [id, status]),
    ]))),
  };
}

async function compileBase(repo: Repository, store: Store, projectId: string, key: string): Promise<BaseEntry> {
  const board = await loadBoard(repo.root);
  const state = readBoardState(await boardStatePath(repo));
  const verifications = store.m8.verifications.listAll(projectId);
  const activity = await readBoardActivity(repo, board.features, store, projectId);
  const facts = await createBoardView(repo.root, board, state, activity, getRunningBoardRun(repo), verifications, getRunningBoardVerify(repo));
  const commitShasByFeature = new Map<string, string[]>();
  const changed = new Set(facts.sinceLastSeen?.changedFeatureIds);
  const features = facts.features.filter(feature => changed.has(feature.id));
  for (const { sha, files } of facts.sinceLastSeen?.commits ?? []) {
    for (const id of await matchFeaturesByPaths(repo.root, files, features, facts.head)) {
      const shas = commitShasByFeature.get(id) ?? [];
      shas.push(sha);
      commitShasByFeature.set(id, shas);
    }
  }
  const acceptanceConcerns = await acceptanceSceneConcerns(repo.root, facts.head, facts.features, verifications, state.lastSeen?.commit);
  const base = compileBoardScene(facts, {
    hasTestCommand: Boolean(board.testCommand?.trim()), commitShasByFeature, acceptanceConcerns,
  });
  boardSceneCounters.base++;
  const runId = getRunningBoardRun(repo)?.id ?? state.runs.at(-1)?.id ?? null;
  return {
    key, compiledAt: Date.now(), base, language: facts.language, head: facts.head, root: repo.root,
    features: board.features.filter(feature => feature.paths.length), activity, candidates: new Map(),
    identity: { seq: nextSeq++, head: facts.head, boardRev: facts.boardRev, runId, seenCommit: state.lastSeen?.commit ?? null },
  };
}

function candidateFeatures(entry: BaseEntry, targetSha: string, candidateSha: string) {
  const pair = `${targetSha}..${candidateSha}`;
  let matches = entry.candidates.get(pair);
  if (!matches) {
    matches = git(entry.root, "diff", "--name-only", "--no-renames", "-z", targetSha, candidateSha, "--")
      .then(output => matchFeaturesByPaths(entry.root, gitFields(output), entry.features, candidateSha))
      // A candidate that is gone (discarded or rebuilt) observes nothing; the next M8 revision replaces it.
      .catch(() => []);
    entry.candidates.set(pair, matches);
  }
  return matches;
}

/** Adds the features each Task was observed touching: live activity of its worker, and a Ready candidate's diff. */
async function observe(entry: BaseEntry, snapshot: BoardM8Snapshot): Promise<BoardM8Snapshot> {
  const bySession = new Map<string, Set<string>>();
  for (const [featureId, sources] of entry.activity) {
    for (const { sessionId } of sources) {
      const ids = bySession.get(sessionId) ?? new Set<string>();
      ids.add(featureId);
      bySession.set(sessionId, ids);
    }
  }
  const tasks = new Map<string, BoardM8TaskContext>(snapshot.tasks);
  await Promise.all(snapshot.workItems.map(async item => {
    const observed = new Set(item.sessionId ? bySession.get(item.sessionId) : undefined);
    if (item.state === "ready") for (const id of await candidateFeatures(entry, item.targetSha, item.candidateSha)) observed.add(id);
    if (observed.size) tasks.set(item.id, { ...tasks.get(item.id), observedFeatureIds: [...observed] });
  }));
  return { ...snapshot, tasks };
}

export type BoardSceneResult = { scene: BoardScene; base: BoardSceneBase; revision?: number };

/**
 * The Board scene with its M8 section. `fresh` recompiles the base (a full scene request); otherwise a base whose
 * cheap inputs are unchanged and that is younger than BASE_SCENE_MAX_AGE_MS is reused, and only the M8 section is
 * compiled and applied.
 */
export async function readBoardScene(
  repo: Repository, store: Store, projectId: string, m8: BoardM8Source | undefined, { fresh }: { fresh: boolean },
): Promise<BoardSceneResult> {
  const cacheKey = `${projectId}\0${repo.root}`;
  const { key } = await baseKey(repo, store, projectId);
  let entry = bases.get(cacheKey);
  if (fresh || !entry || entry.key !== key || Date.now() - entry.compiledAt >= BASE_SCENE_MAX_AGE_MS) {
    const compiled = await compileBase(repo, store, projectId, key);
    // Keep the newest base when requests overlap.
    const current = bases.get(cacheKey);
    if (!current || current.identity.seq < compiled.identity.seq) bases.set(cacheKey, compiled);
    entry = compiled;
  }
  if (!m8) return { scene: entry.base, base: entry.identity };
  const snapshot = await observe(entry, m8.boardSnapshot(projectId));
  const section = compileBoardSceneM8(entry.base, snapshot, entry.language);
  boardSceneCounters.m8++;
  return { scene: applyBoardSceneM8(entry.base, section), base: entry.identity, revision: section.revision };
}
