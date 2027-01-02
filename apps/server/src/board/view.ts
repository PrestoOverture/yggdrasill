import { posix } from "node:path";
import {
  MAX_SCENE_UNMAPPED_FILES, UNSORTED_BRANCH_ID, incompleteReports, reportProblem, resolveGraphPlaces, type Board, type BoardState,
  type BoardView, type FeatureView, type RunningBoardRun, type RunningBoardVerify, type Sample, type SampleStatus, type SampleView,
  type TestGroup, type TestResult, type UnlocatedResult,
} from "@ygg/protocol";
import { acceptanceLandHistory, withAcceptanceSamples } from "../acceptance/board-evidence.js";
import type { OpenTasks } from "./activity.js";
import { bodyHash } from "./body-hash.js";
import { readTestSource, reportFile } from "./files.js";
import { createGitReader, gitFields, isBoardMetadataPath, isCommitId } from "./git.js";
import { claimGroups, countTests, inSuiteAndPrefix, publicBindings, worstResult } from "./groups.js";
import { boundTestMatcher, boundTestResult } from "./junit.js";
import { matchFeatureFiles, matchFeaturesByPaths } from "./pathspecs.js";
import { boardHead } from "./ref.js";
import { viewBoardRelations } from "./relations.js";
import { boardVerificationReader, matchesBinding, type BoardVerificationRecord } from "./verification.js";

const statusRank: Record<SampleStatus, number> = {
  passed_verified: -1,
  passed_unfalsified: 0,
  untested: 1,
  stale: 2,
  failed: 3,
};

type GitReader = ReturnType<typeof createGitReader>;

async function bodyChanges(readGit: GitReader, readSource: () => Promise<string | undefined>,
  file: string, test: NonNullable<Sample["test"]>, commit: string) {
  const source = await readSource();
  const current = source === undefined ? undefined : bodyHash(file, source, test.name);
  const previous = await readGit("cat-file", "blob", `${commit}:${file}`).catch(error => {
    if (error.code !== 128) throw error;
    return undefined;
  });
  const previousHash = previous === undefined ? undefined : bodyHash(file, previous, test.name);
  return {
    current,
    changedSinceBinding: test.bodyHash !== undefined && test.bodyHash !== current,
    changedSinceRun: current !== previousHash,
  };
}

const lockfileNames = new Set([
  "bun.lockb", "go.sum", "npm-shrinkwrap.json", "package-lock.json", "packages.lock.json",
  "Package.resolved", "pnpm-lock.yaml",
]);

export function hasLinkedTest(features: Board["features"]) {
  return publicBindings(features).length > 0;
}

export const sampleKey = (featureId: string, sampleId: string) => JSON.stringify([featureId, sampleId]);

/**
 * Which of a run's results each sample stands for: an exact binding first, then the most specific group. Cases of exact
 * bindings can be shared. A case of a group belongs to one sample of the whole Board.
 */
export async function boardTestClaims(root: string, features: Board["features"], results: readonly TestResult[],
  readSource: (file: string) => Promise<string | undefined>) {
  const byFile = new Map<string, TestResult[]>();
  for (const result of results) {
    const rows = byFile.get(result.file);
    if (rows) rows.push(result);
    else byFile.set(result.file, [result]);
  }
  const claims = new Map<string, TestResult[]>();
  const bound = new Set<TestResult>();
  const groups: [string, TestGroup][] = [];
  for (const feature of features) {
    for (const { id, test, covers } of feature.samples) {
      const key = sampleKey(feature.id, id);
      if (!test) {
        const file = covers && reportFile(root, covers.file);
        if (covers && file) groups.push([key, { ...covers, file }]);
        continue;
      }
      const file = reportFile(root, test.file);
      const rows = file ? byFile.get(file) : undefined;
      if (!file || !rows) continue;
      // Another sample's unreadable test file must not take this one's evidence with it.
      const matcher = await boundTestMatcher(test, () => readSource(file).catch(() => undefined));
      const matched = rows.filter(matchesBinding({ file, name: test.name }, matcher));
      claims.set(key, matched);
      for (const row of matched) bound.add(row);
    }
  }
  for (const [key, rows] of claimGroups(groups, results, bound)) claims.set(key, rows);
  return claims;
}

/** One result for the tests of a group. A failure names its test. */
export function groupResult(file: string, rows: readonly TestResult[]): TestResult | undefined {
  const worst = worstResult(rows);
  if (!worst) return;
  const durations = rows.flatMap(result => result.durationMs === undefined ? [] : [result.durationMs]);
  return {
    file, name: worst.name, status: worst.status,
    ...(worst.failureKind !== undefined && { failureKind: worst.failureKind }),
    ...(worst.status === "failed" && { message: worst.message ? `${worst.name}: ${worst.message}` : worst.name }),
    ...(durations.length > 0 && { durationMs: durations.reduce((total, ms) => total + ms, 0) }),
  };
}

/**
 * Marks the agreed behaviours without a test that an open Task names the feature of. Only beside other tests: a feature
 * with nothing else to show stays without tests, and one never looks better than its own tests.
 */
export function withPlanned(feature: Board["features"][number], sample: SampleView, open: OpenTasks): SampleView {
  const tasks = open.get(feature.id);
  if (!tasks || (sample.layer !== "intent" && sample.layer !== "verdict") || !sample.reasons.includes("no_test_bound") ||
    !feature.samples.some(other => other.test || other.covers)) return sample;
  return { ...sample, planned: { tasks } };
}

/**
 * The features of a view with their planned behaviours marked and the states that follow. It reads no Git, so that a
 * change of Tasks alone can be shown on a view compiled earlier.
 */
export function applyPlanned(features: readonly FeatureView[], open: OpenTasks): FeatureView[] {
  return features.map(feature => {
    const samples = feature.samples.map(sample => withPlanned(feature, sample, open));
    if (samples.every((sample, index) => sample === feature.samples[index])) return feature;
    return { ...feature, samples, status: feature.scope?.state === "deferred" ? feature.status : featureStatus(samples) };
  });
}

/** A sample whose tests were only skipped doesn't lower a feature in which another sample passed. */
function featureStatus(all: readonly SampleView[]): SampleStatus {
  const samples = all.filter(sample => !sample.planned);
  const passed = samples.some(sample => sample.status === "passed_unfalsified" || sample.status === "passed_verified" ||
    (sample.status === "stale" && sample.result?.status === "passed"));
  const considered = passed
    ? samples.filter(sample => !(sample.status === "untested" && sample.reasons.includes("skipped"))) : samples;
  return considered.length ? considered.reduce((worst, sample) =>
    statusRank[sample.status] > statusRank[worst] ? sample.status : worst, considered[0].status)
    : "untested";
}

/** Agents get up to 20 example paths. */
export const MAX_AGENT_UNMAPPED_FILES = 20;

export async function coverageGap(
  readGit: GitReader, { features, coverageIgnore }: Board, maxPaths = MAX_AGENT_UNMAPPED_FILES,
): Promise<BoardView["coverageGap"]> {
  const list = (...pathspecs: string[]) =>
    readGit("ls-files", "-z", "--deduplicate", "--", ...pathspecs).then(gitFields);
  // Match each feature separately so its exclusions do not affect other features.
  const groups = features.map(feature => feature.paths);
  if (coverageIgnore) groups.push(coverageIgnore);
  const [tracked, ...covered] = await Promise.all([
    list(),
    ...groups.filter(paths => paths.length > 0).map(paths => list(...paths)),
  ]);
  const excluded = new Set(covered.flat());
  const uncovered = tracked.filter(path => {
    const name = posix.basename(path);
    return !excluded.has(path) && !isBoardMetadataPath(path) && !name.endsWith(".lock") && !lockfileNames.has(name);
  });
  return { count: uncovered.length, paths: uncovered.slice(0, maxPaths) };
}

function sampleStatusChanges(features: FeatureView[], lastSeen: NonNullable<BoardState["lastSeen"]>) {
  const baselines = new Map(lastSeen.sampleStatuses?.map(({ featureId, sampleId, status }) =>
    [JSON.stringify([featureId, sampleId]), status]));
  return features.flatMap(feature => feature.samples.flatMap(sample => {
    const before = baselines.get(JSON.stringify([feature.id, sample.id]));
    if (before === undefined || before === sample.status) return [];
    return [{ featureId: feature.id, sampleId: sample.id, before, now: sample.status }];
  }));
}

async function sinceLastSeen(readGit: GitReader, head: string, board: Board, lastSeen: BoardState["lastSeen"]) {
  const unlinkedFiles = new Set<string>();
  const unlinkedCommits: string[] = [];
  if (!lastSeen) return { sinceLastSeen: null, unlinked: { files: [], commits: [] } };
  if (!isCommitId(lastSeen.commit)) throw new Error("Invalid board last-seen commit");

  const changed = new Set<string>();
  const fields = gitFields(await readGit("log", "-z", "--format=%H%x00%s", `${lastSeen.commit}..${head}`, "--"));
  const commits: NonNullable<BoardView["sinceLastSeen"]>["commits"] = [];
  for (let i = 0; i < fields.length; i += 2) {
    const [sha, subject] = [fields[i], fields[i + 1]];
    const args = ["diff-tree", "--root", "--no-commit-id", "--name-only", "-z", "-r",
      "--no-renames", "--diff-merges=first-parent", sha, "--"];
    const files = [...new Set(gitFields(await readGit(...args)))];
    const owned = new Set<string>();
    if (files.length) {
      for (const { id, paths } of board.features) {
        if (!paths.length) continue;
        const matched = gitFields(await readGit(...args, ...paths));
        if (matched.length) changed.add(id);
        for (const file of matched) owned.add(file);
      }
    }
    const unmatched = files.filter(file => !owned.has(file));
    for (const file of unmatched) unlinkedFiles.add(file);
    if (unmatched.length) unlinkedCommits.push(sha);
    commits.push({ sha, subject, files });
  }

  return {
    sinceLastSeen: { commits, changedFeatureIds: board.features.filter(f => changed.has(f.id)).map(f => f.id) },
    unlinked: { files: [...unlinkedFiles], commits: unlinkedCommits },
  };
}

export async function createBoardView(
  root: string, board: Board, state: BoardState, activity: ReadonlyMap<string, FeatureView["activeBy"]>,
  runningRun?: RunningBoardRun,
  verifications: readonly BoardVerificationRecord[] = [],
  runningVerify?: RunningBoardVerify,
  /** Sample detail shares the full Board's latest claims so its names and counts cover the same tests. */
  latestClaims?: ReadonlyMap<string, TestResult[]>,
): Promise<BoardView> {
  const head = await boardHead(root);
  const readGit = createGitReader(root);
  const sources = new Map<string, Promise<string | undefined>>();
  function readSource(file: string) {
    let source = sources.get(file);
    if (!source) {
      source = readTestSource(root, file);
      sources.set(file, source);
    }
    return source;
  }
  const diffPaths = (range: string, paths: string[] = []) =>
    readGit("diff", "--name-only", "-z", "--no-renames", range, "--", ...paths).then(gitFields);
  const run = state.runs.at(-1);
  const lands = await acceptanceLandHistory(root, head, verifications);
  const { readAcceptance, readRevert } = boardVerificationReader(root, head, state.runs, verifications, lands);
  if (run && !isCommitId(run.commit)) throw new Error("Invalid board run commit");
  const range = run && run.commit !== head ? `${run.commit}..${head}` : undefined;
  const changedFiles = new Set(range ? await diffPaths(range) : []);
  const dirtyEverywhere = Boolean(run && run.dirty && run.dirtyFiles === undefined);
  const dirtyFiles = (run?.dirtyFiles ?? []).map(path => path.replace(/\/+$/, "")).filter(Boolean);
  const dirtyFileSet = new Set(dirtyFiles);
  const dirtyFeatures = new Set(
    run && dirtyFiles.length
      ? await matchFeaturesByPaths(root, dirtyFiles, board.features, head)
      : [],
  );
  const [changes, coverage, relations] = await Promise.all([
    sinceLastSeen(readGit, head, board, state.lastSeen),
    coverageGap(readGit, board, MAX_SCENE_UNMAPPED_FILES),
    viewBoardRelations(root, board),
  ]);
  const changedFeatures = new Set(changes.sinceLastSeen?.changedFeatureIds);
  const resultsByFile = new Map<string, TestResult[]>();
  for (const result of run?.results ?? []) {
    const results = resultsByFile.get(result.file) ?? [];
    results.push(result);
    resultsByFile.set(result.file, results);
  }

  const claims = latestClaims ?? await boardTestClaims(root, board.features, run?.results ?? [], readSource);
  const featureTests = new Map<string, Set<TestResult>>();
  const unlocated = run?.unlocatedResults ?? [];
  const reportedUnlocated = new Set(unlocated.filter(result => result.status === "failed"));
  const matchedResults = new Set<TestResult>();
  const features: FeatureView[] = await Promise.all(board.features.map(async feature => {
    const featureDirty = dirtyEverywhere || dirtyFeatures.has(feature.id);
    const featureChanged = !!(range && changedFiles.size && feature.paths.length
      && (await diffPaths(range, feature.paths)).some(path => !isBoardMetadataPath(path)));
    const placed = withAcceptanceSamples(feature, lands, board.language);
    const tests = new Set<TestResult>();
    featureTests.set(feature.id, tests);

    async function groupSample(sample: Sample, covers: TestGroup): Promise<SampleView> {
      const file = reportFile(root, covers.file);
      const rows = claims.get(sampleKey(feature.id, sample.id)) ?? [];
      for (const row of rows) {
        matchedResults.add(row);
        tests.add(row);
      }
      // A Python case whose module is ambiguous has no class to compare.
      const possible = file ? unlocated.filter(row => row.files.includes(file) &&
        inSuiteAndPrefix(row.suite === undefined ? { ...covers, suite: undefined } : covers, row)) : [];
      for (const row of possible) reportedUnlocated.add(row);
      const acceptance = await readAcceptance(feature, sample.id, file, undefined, rows, row => rows.includes(row));
      // A group gets no independent proof. A failed acceptance case still fails it.
      const verification = acceptance?.verification.state === "verified" ? { ...acceptance.verification,
        state: "unfalsified" as const, reason: "A group of tests gets no independent proof" } : acceptance?.verification;
      const bound = { ...sample, ...(verification && { verification }), ...(rows.length && { tests: countTests(rows) }) };
      if (acceptance?.status === "failed") return { ...bound, ...acceptance };
      const result = file && groupResult(file, rows);
      const missing = !result || (result.status !== "failed" && possible.length);
      if (!run || !file || missing) {
        const reason = !run ? "no_run_yet" : possible.length ? "result_not_located" : "not_in_last_run";
        return { ...bound, status: "untested", reasons: [reason] };
      }
      const evidence = { ...bound, result, runCommit: run.commit };
      if (result.status === "skipped") return { ...evidence, status: "untested", reasons: ["skipped"] };
      if (run.commit === head && result.status === "failed") return { ...evidence, status: "failed", reasons: [] };
      const reasons: string[] = [];
      if (changedFiles.has(file)) reasons.push("test_changed_since_run");
      if (featureChanged) reasons.push("feature_code_changed_since_run");
      if (featureDirty || dirtyFileSet.has(file)) reasons.push("run_had_uncommitted_changes");
      const status = reasons.length ? "stale" : result.status === "failed" ? "failed" : "passed_unfalsified";
      return { ...evidence, status, reasons };
    }

    const samples: SampleView[] = await Promise.all(placed.samples.map(async sample => {
      const test = sample.test;
      const file = test && reportFile(root, test.file);
      if (!test) {
        if (sample.covers) return groupSample(sample, sample.covers);
        const acceptance = await readAcceptance(feature, sample.id);
        return acceptance ? { ...sample, ...acceptance } : { ...sample, status: "untested", reasons: ["no_test_bound"] };
      }
      const results = file ? resultsByFile.get(file) : undefined;
      const matcher = file && (results || verifications.length) ? await boundTestMatcher(test, () => readSource(file)) : undefined;
      const result = file && results && boundTestResult(results, { file, name: test.name }, matcher);
      const changes = file && run && (result || verifications.length)
        ? await bodyChanges(readGit, () => readSource(file), file, test, run.commit) : undefined;
      const matches = matchesBinding({ file: file ?? "", name: test.name }, matcher);
      const boundResults = results?.filter(matches) ?? [];
      for (const row of boundResults) {
        matchedResults.add(row);
        tests.add(row);
      }
      const possible: UnlocatedResult[] = file && !result
        ? unlocated.filter(row => row.name === test.name && row.files.includes(file)) : [];
      for (const row of possible) reportedUnlocated.add(row);
      const acceptance = await readAcceptance(feature, sample.id, file, changes?.current, boundResults, matches);
      const revert = acceptance?.verification.state === "verified" ? undefined :
        await readRevert({ featureId: feature.id, sampleId: sample.id }, test, file, feature.paths, changes?.current, boundResults, matches);
      const verification = revert?.state === "verified" ? revert : acceptance?.verification ?? revert;
      const bound = {
        ...sample, ...(verification && { verification }), ...(boundResults.length && { tests: countTests(boundResults) }),
      };
      if (acceptance?.status === "failed") return { ...bound, ...acceptance };
      if (!run || !result || !changes || !file) {
        const reason = !run ? "no_run_yet" : possible.length ? "result_not_located" : "not_in_last_run";
        return { ...bound, status: "untested", reasons: [reason] };
      }

      const evidence = { ...bound, result, runCommit: run.commit };
      if (result.status === "skipped") return { ...evidence, status: "untested", reasons: ["skipped"] };
      if (run.commit === head && result.status === "failed") {
        return { ...evidence, status: "failed", reasons: [] };
      }

      const { changedSinceBinding, changedSinceRun } = changes;
      const reasons: string[] = [];
      if (changedSinceBinding) reasons.push("test_changed_since_binding");
      if (changedSinceRun || changedFiles.has(file)) reasons.push("test_changed_since_run");
      if (featureChanged) reasons.push("feature_code_changed_since_run");
      if (featureDirty || dirtyFileSet.has(file)) reasons.push("run_had_uncommitted_changes");
      // The revert verdict is reference evidence. Only an acceptance proof can verify the sample.
      const status = reasons.length ? "stale" : result.status === "failed" ? "failed" :
        acceptance?.status === "passed_verified" ? "passed_verified" : "passed_unfalsified";
      return { ...evidence, status, reasons };
    }));

    const status = featureStatus(samples);
    const activeBy = activity.get(feature.id);
    return { ...feature, samples, ...(tests.size && { tests: countTests(tests) }),
      status: feature.scope?.state === "deferred" ? "untested" : status, changedSinceSeen: changedFeatures.has(feature.id),
      active: !!activeBy?.length, ...(activeBy?.length && { activeBy }) };
  }));

  // Suggest possible owners but never infer a binding from a path or a short name.
  const unboundTests = [], unscopedFailures = [];
  const inspect = [...resultsByFile].filter(([, rows]) =>
    rows.some(row => !matchedResults.has(row) || (row.status === "failed" && run?.commit === head)));
  const ownership = await matchFeatureFiles(root, inspect.map(([file]) => file), features, head);
  for (const [file, rows] of inspect) {
    const owners = features.filter(feature => ownership.get(feature.id)?.has(file));
    const possible = features.filter(feature => owners.includes(feature) ||
      feature.samples.some(({ test, covers }) => {
        const bound = (test ?? covers)?.file;
        return bound === file || bound?.endsWith("/" + file);
      }));
    for (const row of rows) {
      const test = { file, name: row.name };
      if (!matchedResults.has(row)) {
        unboundTests.push(test);
        for (const feature of possible) (feature.unboundTests ??= []).push(test);
      }
      if (row.status !== "failed" || run?.commit !== head) continue;
      const owner = owners.length === 1 ? owners[0] : undefined;
      if (owner && !owner.samples.length && owner.scope?.state !== "deferred") owner.status = "failed";
      else if (!matchedResults.has(row)) unscopedFailures.push(test);
    }
  }
  // Each case counts once in a branch and in the whole, however many features show it.
  const counted = new Set<TestResult>();
  const countedByBranch = new Map<string, Set<TestResult>>();
  const branchIds = new Set(board.branches?.map(branch => branch.id));
  for (const feature of board.features) {
    const rows = featureTests.get(feature.id);
    if (!rows?.size || feature.scope?.state === "deferred") continue;
    const branchId = feature.branchId && branchIds.has(feature.branchId) ? feature.branchId : UNSORTED_BRANCH_ID;
    const branch = countedByBranch.get(branchId) ?? new Set<TestResult>();
    countedByBranch.set(branchId, branch);
    for (const row of rows) {
      counted.add(row);
      branch.add(row);
    }
  }
  // Bindings change without a new run, so whether the retained results match or matter is decided here and not by the record.
  const stored = run?.reportProblem;
  const unmatched = hasLinkedTest(board.features) && !matchedResults.size &&
    (stored?.kind === "unmatched" || Boolean(run?.results.length || unlocated.length));
  const kind = stored && stored.kind !== "unmatched" ? stored.kind : unmatched ? "unmatched" : reportedUnlocated.size ? "unlocated" : undefined;
  // Every result of a reported name counts, so that the text can say how many of them failed.
  const reportedNames = new Set([...reportedUnlocated].map(result => result.name));
  const problem = stored?.omissions ? incompleteReports(stored.omissions, board.language) : kind && reportProblem(kind, board.language,
    kind === "unmatched" ? unlocated : unlocated.filter(result => reportedNames.has(result.name)));
  // A run's error can repeat its report problem. Results that match no sample are no error, also in older runs.
  const runError = !stored || run?.error !== stored.text ? run?.error : stored.kind === "unmatched" ? undefined : problem?.text;
  const statusChanges = state.lastSeen ? sampleStatusChanges(features, state.lastSeen) : [];
  return {
    head,
    boardRev: board.rev,
    hasTestCommand: Boolean(board.testCommand?.trim()),
    ...(unboundTests.length && { unboundTests }),
    ...(counted.size && { tests: {
      all: countTests(counted),
      branches: Object.fromEntries([...countedByBranch].map(([id, rows]) => [id, countTests(rows)])),
    } }),
    ...(unscopedFailures.length && { unscopedFailures }),
    trunk: board.trunk ?? "",
    language: board.language ?? "en",
    branches: board.branches ?? [],
    rowSpans: board.rowSpans,
    features,
    relations,
    graphPlaces: resolveGraphPlaces(board),
    unlinked: changes.unlinked,
    coverageGap: coverage,
    sinceLastSeen: changes.sinceLastSeen ? {
      ...changes.sinceLastSeen,
      ...(statusChanges.length > 0 && { sampleStatusChanges: statusChanges }),
    } : null,
    ...(run && {
      lastRun: {
        id: run.id,
        commit: run.commit,
        startedAt: run.startedAt,
        exitCode: run.exitCode,
        ...(run.timedOut !== undefined && { timedOut: run.timedOut }),
        ...(run.timeoutSec !== undefined && { timeoutSec: run.timeoutSec }),
        ...(runError !== undefined && { error: runError }),
        ...(run.source && { source: run.source }),
        ...(problem && { reportProblem: problem }),
        ...(run.runnerError && { runnerError: true }),
        resultCount: run.results.length + unlocated.length,
        counts: countTests([...run.results, ...unlocated]),
        unlinkedCount: run.results.filter(result => !matchedResults.has(result)).length + unlocated.length,
      },
    }),
    ...(runningRun && { runningRun }),
    ...(runningVerify && { runningVerify }),
  };
}
