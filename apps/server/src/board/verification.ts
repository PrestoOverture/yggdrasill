import type {
  Board, BoardRun, FalsificationCase, Sample, SampleVerification, TestIdentity, TestResult,
} from "@ygg/protocol";
import { isDeepStrictEqual } from "node:util";
import { testCaseKey, type FalsificationRecord } from "../m8/falsification.js";
import { bodyHash, testTemplates } from "./body-hash.js";
import { boardFile, committedBoard, reportFile } from "./files.js";
import { git, gitFields, gitLine, isBoardMetadataPath, parsePorcelainDirtyFiles, readCommittedSource } from "./git.js";
import { boundTestMatcher, testTemplateMatcher } from "./junit.js";
import { matchFeaturesByPaths } from "./pathspecs.js";

type Binding = NonNullable<Sample["test"]>;
type Anchor = { featureId: string; sampleId: string };
type SampleObservation = Anchor & {
  test: Binding;
  paths: string[];
  bodyHash?: string;
  cases: { key: string; verdict?: FalsificationCase["verdict"] }[];
};

export type BoardVerificationRecord = Omit<FalsificationRecord, "cases"> & {
  id: string;
  commit: string;
  source: "revert";
  workItemId?: string;
  candidateSha: string;
  cases: (FalsificationCase & { bodyHash?: string })[];
  observations: SampleObservation[];
};

export function matchesBinding(test: TestIdentity, matcher?: (result: TestResult) => boolean) {
  return (result: TestResult) => result.file === test.file && (matcher ? matcher(result) : result.name === test.name);
}

export async function makeBoardVerification(root: string, board: Board | undefined, base: Board | undefined,
  changed: string[], run: Pick<BoardRun, "id" | "commit" | "results">,
  falsification: FalsificationRecord, workItemId?: string, anchor?: Anchor): Promise<BoardVerificationRecord> {
  const { commit, id, results } = run;
  const byCase = new Map(falsification.cases.map(result => [testCaseKey(result), result.verdict]));
  const falsifiedFiles = new Set(falsification.cases.filter(result => result.verdict === "falsified").map(result => result.file));
  const resultsByFile = new Map<string, TestResult[]>();
  for (const result of results) {
    const group = resultsByFile.get(result.file);
    if (group) group.push(result);
    else resultsByFile.set(result.file, [result]);
  }
  const hashes = new Map<string, string | undefined>();
  const sources = new Map<string, Promise<string | undefined>>();
  const readSource = (file: string) => {
    let read = sources.get(file);
    if (!read) {
      read = readCommittedSource(root, commit, file);
      sources.set(file, read);
    }
    return read;
  };

  const features = board?.features ?? [];
  const affected = anchor ? [] : await matchFeaturesByPaths(root, changed.filter(file => !isBoardMetadataPath(file)), features, commit);
  const observations: SampleObservation[] = [];
  for (const feature of features) {
    if (anchor && feature.id !== anchor.featureId) continue;
    const prior = base?.features.find(other => other.id === feature.id);
    for (const sample of feature.samples) {
      const { test } = sample;
      if (!test || (anchor && sample.id !== anchor.sampleId)) continue;
      const file = reportFile(root, test.file);
      if (!file) continue;
      const bindingChanged = !isDeepStrictEqual(prior?.samples.find(other => other.id === sample.id)?.test, test) ||
        !isDeepStrictEqual(prior?.paths, feature.paths);
      const directlyAffected = anchor || bindingChanged || affected.includes(feature.id) || changed.includes(file);
      if (!directlyAffected && !falsifiedFiles.has(file)) continue;
      const read = () => readSource(file);
      const matcher = await boundTestMatcher({ ...test, file }, read);
      const matching = (resultsByFile.get(file) ?? []).filter(matchesBinding({ ...test, file }, matcher));
      const cases = matching.map(result => {
        const key = testCaseKey(result);
        return { key, verdict: byCase.get(key) };
      });
      if (!directlyAffected && !cases.some(result => result.verdict === "falsified")) continue;

      const source = await read();
      const hash = source === undefined ? undefined : bodyHash(file, source, test.name);
      if (hash) {
        for (const { key } of cases) hashes.set(key, hash);
      }
      observations.push({ featureId: feature.id, sampleId: sample.id, test, paths: feature.paths, bodyHash: hash, cases });
    }
  }
  const templates = new Map<string, ReturnType<typeof testTemplates>>();
  const cases = await Promise.all(falsification.cases.map(async result => {
    if (result.verdict !== "falsified") return result;
    const { file, name } = result;
    const observedHash = hashes.get(testCaseKey(result));
    if (observedHash) return { ...result, bodyHash: observedHash };
    const source = await readSource(file);
    if (source === undefined) return result;
    const directHash = bodyHash(file, source, name);
    if (directHash) return { ...result, bodyHash: directHash };
    let declarations = templates.get(file);
    if (!declarations) {
      declarations = testTemplates(file, source);
      templates.set(file, declarations);
    }
    const expanded = declarations.filter(({ name, title }) => testTemplateMatcher(name, title)?.({ ...result, status: "passed" }));
    return expanded.length === 1 ? { ...result, bodyHash: bodyHash(file, source, expanded[0].name) } : result;
  }));
  return { ...falsification, cases, id, source: "revert", commit, candidateSha: commit, workItemId, observations };
}

function observationState(record: BoardVerificationRecord, observation: SampleObservation): Pick<SampleVerification, "state" | "reason"> {
  if (record.outcome === "declined" || record.outcome === "error") return { state: record.outcome, reason: record.reason };
  if (record.outcome === "skipped") return { state: "unfalsified", reason: record.reason };
  const { cases } = observation;
  if (cases.some(result => result.verdict === "error")) return { state: "error", reason: "A bound case errored on the control" };
  if (cases.some(result => result.verdict === "unfalsified")) {
    return { state: "unfalsified", reason: "A bound case still passed on the control" };
  }
  if (!cases.length || cases.some(result => result.verdict !== "falsified")) {
    return { state: "missing", reason: "A bound case did not have comparable candidate and control results" };
  }
  if (!observation.bodyHash) return { state: "missing", reason: "Could not identify the bound test body at this commit" };
  if (observation.test.bodyHash !== undefined && observation.test.bodyHash !== observation.bodyHash) {
    return { state: "changed_since", reason: "The bound test body changed since it was linked" };
  }
  return { state: "verified" };
}

export function boardVerificationReader(root: string, head: string, runs: BoardRun[], records: readonly BoardVerificationRecord[]) {
  const observations = new Map<string, { record: BoardVerificationRecord; observation: SampleObservation }[]>();
  const recordsByFile = new Map<string, Set<BoardVerificationRecord>>();
  const casesByRecord = new Map<BoardVerificationRecord, Map<string, BoardVerificationRecord["cases"][number]>>();
  const runIndexes = new Map(runs.map(({ id }, index) => [id, index]));
  for (const record of records) {
    for (const observation of record.observations) {
      const key = JSON.stringify([observation.featureId, observation.sampleId]);
      const group = observations.get(key);
      if (group) group.push({ record, observation });
      else observations.set(key, [{ record, observation }]);
    }
    const index = runIndexes.get(record.id);
    if (index === undefined) continue;
    const cases = record.outcome === "completed" ? record.cases : runs[index].results;
    for (const { file } of cases) {
      const group = recordsByFile.get(file);
      if (group) group.add(record);
      else recordsByFile.set(file, new Set([record]));
    }
  }
  const ancestry = new Map<string, Promise<boolean>>();
  function isAncestor(sha: string, descendant = head) {
    if (sha === head && descendant === head) return Promise.resolve(true);
    const key = JSON.stringify([sha, descendant]);
    let check = ancestry.get(key);
    if (!check) {
      check = git(root, "merge-base", "--is-ancestor", sha, descendant).then(() => true, () => false);
      ancestry.set(key, check);
    }
    return check;
  }
  const changes = new Map<string, Promise<string[]>>();
  function changedSince(commit: string) {
    let check = changes.get(commit);
    if (!check) {
      // Log paths from each commit, so editing a file and then reverting it still expires proof.
      check = commit === head ? Promise.resolve([]) : git(root, "log", "--format=", "--name-only", "-z",
        "--no-renames", "--diff-merges=first-parent", `${commit}..${head}`, "--")
        .then(output => [...new Set(gitFields(output))]);
      changes.set(commit, check);
    }
    return check;
  }
  const boardChanges = new Map<string, Promise<(Board | undefined | null)[]>>();
  const committedBoards = new Map<string, Promise<Board | undefined | null>>();
  function boardAt(commit: string) {
    let board = committedBoards.get(commit);
    if (!board) {
      board = committedBoard(root, commit).catch(() => null);
      committedBoards.set(commit, board);
    }
    return board;
  }
  function boardsSince(commit: string) {
    let check = boardChanges.get(commit);
    if (!check) {
      check = gitLine(root, "log", "--first-parent", "--format=%H", `${commit}..${head}`, "--", boardFile)
        .then(output => Promise.all(output.split("\n").filter(Boolean).reverse().map(boardAt)));
      boardChanges.set(commit, check);
    }
    return check;
  }
  let dirty: Promise<string[]> | undefined;
  const pathChanges = new Map<string, Promise<boolean>>();
  function featurePathsChanged(commit: string, paths: string[], relevant: string[]) {
    const key = JSON.stringify([commit, paths]);
    let check = pathChanges.get(key);
    if (!check) {
      check = matchFeaturesByPaths(root, relevant.filter(path => !isBoardMetadataPath(path)),
        [{ id: "feature", paths }], head).then(matches => matches.length > 0);
      pathChanges.set(key, check);
    }
    return check;
  }

  return async ({ featureId, sampleId }: Anchor, test: Binding, file: string | undefined, paths: string[],
    currentHash: string | undefined, results: TestResult[], matches: (result: TestResult) => boolean): Promise<SampleVerification | undefined> => {
    const group = observations.get(JSON.stringify([featureId, sampleId])) ?? [];
    let latestApplicable: SampleVerification | undefined;
    let observedBinding = false;
    for (const { record, observation } of [...group].reverse()) {
      if (!await isAncestor(record.commit)) continue;
      observedBinding ||= isDeepStrictEqual(observation.test, test) && isDeepStrictEqual(observation.paths, paths);
      const summary = await evaluate(record, observation);
      if (summary.state === "verified") return summary;
      latestApplicable ??= summary;
    }
    let outsideHistory: BoardVerificationRecord | undefined;
    if (!observedBinding && file) {
      let latestFallback: SampleVerification | undefined;
      for (const record of Array.from(recordsByFile.get(file) ?? []).reverse()) {
        const index = runIndexes.get(record.id);
        if (index === undefined) continue;
        const boundCases = runs[index].results.filter(matches);
        if (!boundCases.length) continue;
        let storedCases = casesByRecord.get(record);
        if (!storedCases) {
          storedCases = new Map(record.cases.map(result => [testCaseKey(result), result]));
          casesByRecord.set(record, storedCases);
        }
        const cases = boundCases.map(result => {
          const key = testCaseKey(result);
          const stored = storedCases.get(key);
          return { key, verdict: stored?.verdict, bodyHash: stored?.bodyHash, status: result.status };
        });
        if (record.outcome === "completed" && cases.some(result => result.verdict === undefined)) continue;
        // Only the original case-and-body match can reach proof evaluation.
        const proofHash = record.outcome === "completed" && currentHash && cases.every(result =>
          result.status === "passed" && result.verdict === "falsified" && result.bodyHash === currentHash)
          ? currentHash : undefined;
        if (latestFallback && !proofHash) continue;
        if (!await isAncestor(record.commit)) {
          outsideHistory ??= record;
          continue;
        }
        const summary = await evaluate(record, { featureId, sampleId, test, paths, bodyHash: proofHash, cases }, true);
        if (summary.state === "verified") return summary;
        latestFallback ??= summary;
      }
      if (latestFallback) return latestFallback;
    }
    if (latestApplicable) return latestApplicable;
    const lastObservation = group.at(-1)?.record;
    const last = outsideHistory && (!lastObservation || records.indexOf(outsideHistory) > records.indexOf(lastObservation))
      ? outsideHistory : lastObservation;
    if (!last) return;
    const { source, commit, candidateSha, workItemId } = last;
    return { source, commit, candidateSha, workItemId, state: "changed_since",
      reason: "The verification commit is outside the current history" };

    async function bindingChanged(commit: string, boardChanged: boolean, caseFallback: boolean) {
      const boards = boardChanged ? await boardsSince(commit) : [];
      if (!caseFallback) return boards.some(board => {
        const feature = board?.features.find(feature => feature.id === featureId);
        const bound = feature?.samples.find(sample => sample.id === sampleId)?.test;
        return !isDeepStrictEqual(bound, test) || !isDeepStrictEqual(feature?.paths, paths);
      });

      // The feature and binding may first appear after this run. Once present,
      // they must agree with the current Board throughout the remaining history.
      let sawFeature = false;
      let sawBinding = false;
      for (const board of [await boardAt(commit), ...boards]) {
        if (board === null) return true;
        const feature = board?.features.find(feature => feature.id === featureId);
        const bound = feature?.samples.find(sample => sample.id === sampleId)?.test;
        if ((feature || sawFeature) && !isDeepStrictEqual(feature?.paths, paths)) return true;
        if ((bound || sawBinding) && !isDeepStrictEqual(bound, test)) return true;
        sawFeature ||= feature !== undefined;
        sawBinding ||= bound !== undefined;
      }
      return false;
    }

    async function evaluate(record: BoardVerificationRecord, observation: SampleObservation, caseFallback = false): Promise<SampleVerification> {
      const provenance = { source: record.source, commit: record.commit, candidateSha: record.candidateSha, workItemId: record.workItemId };
      const expired = (reason: string): SampleVerification => ({ ...provenance, state: "changed_since", reason });
      if (!file || !isDeepStrictEqual(observation.test, test) || !isDeepStrictEqual(observation.paths, paths)) {
        return expired("The test binding or feature paths changed");
      }
      const state = observationState(record, observation);
      if (state.state !== "verified") {
        if (caseFallback && !observation.bodyHash && await bindingChanged(record.commit, record.commit !== head, true)) {
          return expired("The test binding or feature paths changed");
        }
        return { ...provenance, ...state };
      }
      if (currentHash !== observation.bodyHash) return expired("The bound test body changed");

      dirty ??= git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all").then(parsePorcelainDirtyFiles);
      const changed = await changedSince(record.commit);
      const relevant = [...new Set([...changed, ...await dirty])];
      if (relevant.includes(file) || await featurePathsChanged(record.commit, paths, relevant)) {
        return expired("The feature paths or bound test file changed");
      }
      if (await bindingChanged(record.commit, changed.includes(boardFile), caseFallback)) {
        return expired("The test binding or feature paths changed");
      }

      const index = runIndexes.get(record.id);
      if (index === undefined) return { ...provenance, state: "missing", reason: "The verification run is missing from Board history" };
      for (const run of runs.slice(index + 1)) {
        if (run.results.some(result => result.status === "failed" && matches(result)) &&
            await isAncestor(run.commit) &&
            await isAncestor(record.commit, run.commit)) {
          return expired("A later applicable run failed");
        }
      }
      const keys = new Set(observation.cases.map(result => result.key));
      if (results.length && results.some(result => result.status !== "passed" || !keys.has(testCaseKey(result)))) {
        return { ...provenance, state: "missing", reason: "The current run includes a bound case without passing verification evidence" };
      }
      return { ...provenance, ...state };
    }
  };
}
