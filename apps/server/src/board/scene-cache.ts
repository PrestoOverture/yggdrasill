import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import {
  applyBoardSceneM8, compileBoardScene, compileBoardSceneM8, type Board, type BoardM8Snapshot, type BoardM8TaskContext,
  type BoardScene, type BoardSceneBase, type BoardRun, type FeatureView, type Sample, type WorkItem,
} from "@ygg/protocol";
import { acceptanceSceneConcerns, changedBindingRev } from "../acceptance/board-evidence.js";
import type { Store } from "../store/index.js";
import { openTasksByFeature, readBoardActivity, type OpenTasks } from "./activity.js";
import { boardFile, boardPath, isMissing, loadBoard, reportFile } from "./files.js";
import { bodyHash } from "./body-hash.js";
import { boundTestMatcher, boundTestResult } from "./junit.js";
import { worstResult } from "./groups.js";
import { git, gitFields, isBoardMetadataPath, readCommittedSource, type Repository } from "./git.js";
import { boardHead, boardSync, currentBoardRef } from "./ref.js";
import { matchFeaturesByPaths } from "./pathspecs.js";
import { getRunningBoardRun, getRunningBoardVerify } from "./run.js";
import { boardStatePath, readBoardState } from "./state.js";
import { applyPlanned, boardTestClaims, createBoardView, hasLinkedTest, sampleKey } from "./view.js";

/** Reads the Board's M8 records (the M8 engine), or nothing when M8 is unavailable. */
export type BoardM8Source = { boardSnapshot(projectId: string): BoardM8Snapshot };

type Activity = Awaited<ReturnType<typeof readBoardActivity>>;
type BaseEntry = {
  key: string;
  compiledAt: number;
  base: BoardScene;
  identity: BoardSceneBase;
  language?: string;
  head: string;
  root: string;
  features: Board["features"];
  lands: Map<string, BoardRun>;
  /** Features whose every agreed sample passes in the latest clean run on HEAD, whoever ran it. */
  finished: string[];
  unscopedConcerns: Set<string>;
  accepted: Map<string, string[]>;
  passing: Map<string, Promise<string[]>>;
  activity: Activity;
  /** The features as the open Tasks leave them, which `base` shows. */
  planned: FeatureView[];
  plan: (open: OpenTasks) => FeatureView[];
  compile: (active: Activity["active"], planned: FeatureView[]) => BoardScene;
  ancestors: Map<string, Promise<boolean>>;
  /** Candidate diff feature matches, keyed by target..candidate. Immutable for this base. */
  candidates: Map<string, Promise<string[]>>;
};

/** Age limit for Git evidence. Live activity is always read on refresh. */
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
  const [head, ref, state] = await Promise.all([
    boardHead(repo.root),
    currentBoardRef(repo.root),
    boardStatePath(repo).then(readOptional),
  ]);
  const board = ref.sha || await readOptional(await boardPath(repo.root, boardFile));
  return {
    ref,
    key: String(Bun.hash(JSON.stringify([
      repo.root, head, ref.branch, board, state, getRunningBoardRun(repo)?.id ?? null, getRunningBoardVerify(repo) ?? null,
      store.m8.verifications.listAll(projectId),
    ]))),
  };
}

async function compileBase(repo: Repository, store: Store, projectId: string,
  { key, ref }: Awaited<ReturnType<typeof baseKey>>, seq: number): Promise<BaseEntry> {
  const board = await loadBoard(repo.root, { sha: ref.sha });
  const state = readBoardState(await boardStatePath(repo));
  const verifications = store.m8.verifications.listAll(projectId);
  const activity = await readBoardActivity(repo, board.features, store, projectId);
  const facts = await createBoardView(repo.root, board, state, activity.active, getRunningBoardRun(repo), verifications, getRunningBoardVerify(repo));
  facts.boardSync = await boardSync(repo.root, facts.head, board.rev, ref);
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
  const options = { hasTestCommand: Boolean(board.testCommand?.trim()), commitShasByFeature, acceptanceConcerns };
  const plan = (open: OpenTasks) => applyPlanned(facts.features, open);
  const compile = (active: Activity["active"], planned: FeatureView[]) => {
    const features = planned.map(feature => ({
      ...feature, active: active.has(feature.id), activeBy: active.get(feature.id),
    }));
    return compileBoardScene({ ...facts, features }, options);
  };
  const planned = plan(openTasksByFeature(store, projectId));
  const base = compile(activity.active, planned);
  boardSceneCounters.base++;
  const headRun = state.runs.filter(run => run.commit === facts.head && !run.dirty).at(-1);
  const runId = getRunningBoardRun(repo)?.id ?? state.runs.at(-1)?.id ?? null;
  return {
    key, compiledAt: Date.now(), base, language: facts.language, head: facts.head, root: repo.root,
    accepted: new Map(verifications.flatMap(record =>
      record.source === "acceptance" && record.kind === "land" ? [[record.candidateSha,
        record.anchors.filter(anchor => anchor.proof).map(anchor => anchor.featureId)] as const] : [])),
    unscopedConcerns: new Set(verifications.flatMap(record =>
      record.source === "acceptance" && record.kind === "land" && record.concern &&
        !board.features.some(feature => Object.hasOwn(record.affectedPaths, feature.id)) ? [record.workItemId] : [])),
    lands: new Map(state.runs.filter(run => run.source === "land").map(run => [run.commit, run])),
    // Without scope nobody agreed to build it here: a Board drafted for an existing project only describes.
    finished: await passingFeatures(repo.root, headRun, board.features.filter(feature => feature.scope), board.features),
    passing: new Map(), features: board.features, activity, planned, plan, compile,
    candidates: new Map(), ancestors: new Map(),
    identity: { seq, head: facts.head, boardRev: facts.boardRev, runId, seenCommit: state.lastSeen?.commit ?? null },
  };
}

function candidateFeatures(entry: BaseEntry, targetSha: string, candidateSha: string) {
  const pair = `${targetSha}..${candidateSha}`;
  let matches = entry.candidates.get(pair);
  if (!matches) {
    matches = git(entry.root, "diff", "--name-only", "--no-renames", "-z", targetSha, candidateSha, "--")
      .then(output => matchFeaturesByPaths(entry.root, gitFields(output).filter(file => !isBoardMetadataPath(file)), entry.features, candidateSha))
      // A candidate that is gone (discarded or rebuilt) observes nothing; the next M8 revision replaces it.
      .catch(() => []);
    entry.candidates.set(pair, matches);
  }
  return matches;
}

/** Features whose every agreed sample is bound and passes in this clean, successful run. */
async function passingFeatures(root: string, run: BoardRun | undefined, features: Board["features"], all = features) {
  if (!run || run.exitCode !== 0 || run.dirty) return [];
  const files = new Set(run.results.map(row => row.file));
  let claims: ReturnType<typeof boardTestClaims> | undefined;
  const passes = async (featureId: string, { id, test, covers }: Sample) => {
    if (!test && covers) {
      claims ??= boardTestClaims(root, all, run.results, file => readCommittedSource(root, run.commit, file));
      const rows = (await claims).get(sampleKey(featureId, id)) ?? [];
      return worstResult(rows)?.status === "passed";
    }
    const file = test && reportFile(root, test.file);
    if (!test || !file || !files.has(file)) return false;
    let source: Promise<string | undefined> | undefined;
    const read = () => source ??= readCommittedSource(root, run.commit, file).catch(() => undefined);
    const matcher = await boundTestMatcher(test, read);
    if (boundTestResult(run.results, { file, name: test.name }, matcher)?.status !== "passed") return false;
    return !test.bodyHash || bodyHash(file, await read() ?? "", test.name) === test.bodyHash;
  };
  const passing = [];
  for (const feature of features) {
    // Other layers describe what the code does, so they neither establish nor block completion.
    const agreed = feature.samples.filter(({ layer }) => layer === "intent" || layer === "verdict");
    if (agreed.length && (await Promise.all(agreed.map(sample => passes(feature.id, sample)))).every(Boolean)) {
      passing.push(feature.id);
    }
  }
  return passing;
}

function inHistory(entry: BaseEntry, candidate: string) {
  if (candidate === entry.head) return true;
  let result = entry.ancestors.get(candidate);
  if (!result) {
    result = git(entry.root, "--no-replace-objects", "merge-base", "--is-ancestor", candidate, entry.head)
      .then(() => true, () => false);
    entry.ancestors.set(candidate, result);
  }
  return result;
}

function withoutUnmatched<T extends WorkItem>(item: T): T {
  const clean = <C extends WorkItem["checks"] | WorkItem["hostCheck"]>(check: C): C =>
    check && check.outcome !== "unavailable" && check.reportProblem?.kind === "unmatched" ? { ...check, reportProblem: undefined } : check;
  return { ...item, checks: clean(item.checks), hostCheck: clean(item.hostCheck) };
}

/** Live observations and immutable candidate evidence stay distinct from declared scope. */
async function observe(entry: BaseEntry, snapshot: BoardM8Snapshot, store: Store): Promise<BoardM8Snapshot> {
  const bySession = new Map<string, Set<string>>();
  for (const [featureId, sources] of entry.activity.observed) {
    for (const { sessionId } of sources) {
      const ids = bySession.get(sessionId) ?? new Set<string>();
      ids.add(featureId);
      bySession.set(sessionId, ids);
    }
  }
  const tasks = new Map<string, BoardM8TaskContext>(snapshot.tasks);
  await Promise.all(snapshot.workItems.map(async item => {
    if (item.state === "landed") {
      if (await inHistory(entry, item.candidateSha)) {
        const touchedFeatureIds = await candidateFeatures(entry, item.targetSha, item.candidateSha);
        const passing = entry.passing.get(item.candidateSha) ?? passingFeatures(entry.root, entry.lands.get(item.candidateSha),
          entry.features.filter(feature => touchedFeatureIds.includes(feature.id)), entry.features);
        entry.passing.set(item.candidateSha, passing);
        const proved = new Set([...await passing, ...entry.accepted.get(item.candidateSha) ?? []]);
        tasks.set(item.id, { touchedFeatureIds, mergedFeatureIds: touchedFeatureIds.filter(id => proved.has(id)),
          acceptanceFailed: entry.unscopedConcerns.has(item.id) });
      }
      return;
    }
    if (item.acceptance && (item.state === "ready" || item.state === "landing")) {
      const { packageId, version } = item.acceptance;
      const frozen = store.m8.acceptance.get(item.projectId, packageId)?.versions[version - 1]?.privateReport.frozen;
      const frozenBindingRev = changedBindingRev(frozen, entry.features);
      tasks.set(item.id, { ...tasks.get(item.id), frozenBindingRev: frozenBindingRev ?? null });
    }
    const observed = new Set(item.sessionId ? bySession.get(item.sessionId) : undefined);
    if (item.targetSha && item.candidateSha && ["working", "reviewing", "ready", "landing", "failed", "interrupted"].includes(item.state)) {
      for (const id of await candidateFeatures(entry, item.targetSha, item.candidateSha)) observed.add(id);
    }
    if (observed.size) tasks.set(item.id, { ...tasks.get(item.id), observedFeatureIds: [...observed] });
  }));
  // Checks recorded by an earlier version report unmatched results even before the first test is linked.
  const workItems = hasLinkedTest(entry.features) ? snapshot.workItems : snapshot.workItems.map(withoutUnmatched);
  return { ...snapshot, workItems, tasks, finishedFeatureIds: entry.finished };
}

export type BoardSceneResult = { scene: BoardScene; base: BoardSceneBase; revision?: number };

/**
 * A full scene request recompiles Git evidence. M8 refreshes reuse that evidence while its cheap inputs
 * match, reapplying live activity and compiling the M8 section from the current Task records.
 */
export async function readBoardScene(
  repo: Repository, store: Store, projectId: string, m8: BoardM8Source | undefined, { fresh }: { fresh: boolean },
): Promise<BoardSceneResult> {
  const cacheKey = `${projectId}\0${repo.root}`;
  // Allocate before async reads so a slower overlapping refresh cannot replace newer activity.
  const seq = nextSeq++;
  const inputs = await baseKey(repo, store, projectId);
  let entry = bases.get(cacheKey);
  if (fresh || !entry || entry.key !== inputs.key || Date.now() - entry.compiledAt >= BASE_SCENE_MAX_AGE_MS) {
    entry = await compileBase(repo, store, projectId, inputs, seq);
  } else {
    // Worktree edits, tool locations and the open Tasks can change without moving HEAD or changing session status.
    const activity = await readBoardActivity(repo, entry.features, store, projectId);
    const planned = entry.plan(openTasksByFeature(store, projectId));
    if (!isDeepStrictEqual(activity, entry.activity) || !isDeepStrictEqual(planned, entry.planned)) {
      entry = { ...entry, base: entry.compile(activity.active, planned), activity, planned, identity: { ...entry.identity, seq } };
    }
  }
  const current = bases.get(cacheKey);
  if (!current || current.identity.seq < entry.identity.seq) bases.set(cacheKey, entry);
  if (!m8) return { scene: entry.base, base: entry.identity };
  const snapshot = await observe(entry, m8.boardSnapshot(projectId), store);
  const section = compileBoardSceneM8(entry.base, snapshot, entry.language);
  boardSceneCounters.m8++;
  return { scene: applyBoardSceneM8(entry.base, section), base: entry.identity, revision: section.revision };
}
