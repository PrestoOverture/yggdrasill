import type {
  Board, BoardRun, FalsificationCase, Feature, Sample, SampleVerification, TestIdentity, TestResult,
} from "@ygg/protocol";
import { isDeepStrictEqual } from "node:util";
import { testCaseKey, type FalsificationRecord } from "../m8/falsification.js";
import { bodyHash, testTemplates } from "./body-hash.js";
import { boardFile, committedBoard, reportFile } from "./files.js";
import { git, gitFields, gitLine, isBoardMetadataPath, parsePorcelainDirtyFiles, readCommittedSource } from "./git.js";
import { boundTestMatcher, testTemplateMatcher } from "./junit.js";
import { currentBoardRef } from "./ref.js";
import { matchFeaturesByPaths } from "./pathspecs.js";
import { acceptanceAnchorMatches, type AcceptanceDiagnosticRecord, type AcceptanceLandRecord } from "../acceptance/board-evidence.js";

type Binding = NonNullable<Sample["test"]>;
type Anchor = { featureId: string; sampleId: string };
type SampleObservation = Anchor & {
  test: Binding;
  paths: string[];
  bodyHash?: string;
  cases: { key: string; verdict?: FalsificationCase["verdict"] }[];
};

type RevertVerificationRecord = Omit<FalsificationRecord, "cases"> & {
  id: string;
  commit: string;
  source: "revert";
  workItemId?: string;
  candidateSha: string;
  boardRefSha?: string;
  cases: (FalsificationCase & { bodyHash?: string })[];
  observations: SampleObservation[];
};

export type BoardVerificationRecord = RevertVerificationRecord | AcceptanceLandRecord | AcceptanceDiagnosticRecord;

export function matchesBinding(test: TestIdentity, matcher?: (result: TestResult) => boolean) {
  return (result: TestResult) => result.file === test.file && (matcher ? matcher(result) : result.name === test.name);
}

export async function makeBoardVerification(root: string, board: Board | undefined, base: Board | undefined,
  changed: string[], run: Pick<BoardRun, "id" | "commit" | "results">,
  falsification: FalsificationRecord, workItemId?: string, anchor?: Anchor): Promise<RevertVerificationRecord> {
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

function observationState(record: RevertVerificationRecord, observation: SampleObservation): Pick<SampleVerification, "state" | "reason"> {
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

export function boardVerificationReader(root: string, head: string, runs: BoardRun[],
  allRecords: readonly BoardVerificationRecord[], lands: AcceptanceLandRecord[]) {
  const records = allRecords.filter(record => record.source === "revert");
  const observations = new Map<string, { record: RevertVerificationRecord; observation: SampleObservation }[]>();
  const recordsByFile = new Map<string, Set<RevertVerificationRecord>>();
  const casesByRecord = new Map<RevertVerificationRecord, Map<string, RevertVerificationRecord["cases"][number]>>();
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
  let liveBoard: ReturnType<typeof currentBoardRef> | undefined;
  function boardsBetween(from: string, to: string) {
    const key = `${from}..${to}`;
    let check = boardChanges.get(key);
    if (!check) {
      check = gitLine(root, "log", "--first-parent", "--format=%H", key, "--", boardFile)
        .then(output => Promise.all(output.split("\n").filter(Boolean).reverse().map(boardAt)));
      boardChanges.set(key, check);
    }
    return check;
  }

  // An edit followed by a reversal still changes a binding. Inspect local
  // revisions since the pin as well as hand commits since landing. A deletion
  // ends sharing without changing the bindings in the local Board.
  async function boardsSince({ commit, boardRefSha }: RevertVerificationRecord | AcceptanceLandRecord) {
    const published = (await changedSince(commit)).includes(boardFile) ? await boardsBetween(commit, head) : [];
    if (!boardRefSha) return published;
    liveBoard ??= currentBoardRef(root);
    const { sha } = await liveBoard;
    if (!sha) return published;
    const local = sha !== boardRefSha && await isAncestor(boardRefSha, sha) ? await boardsBetween(boardRefSha, sha) : [];
    return [...published.filter(board => board !== undefined), ...local];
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

  async function relevantChanges(commit: string, paths: string[], file?: string) {
    dirty ??= git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all").then(parsePorcelainDirtyFiles);
    const relevant = [...new Set([...await changedSince(commit), ...await dirty])];
    return (file !== undefined && relevant.includes(file)) || await featurePathsChanged(commit, paths, relevant);
  }

  async function readAcceptance(feature: Feature, sampleId: string, file?: string, hash?: string,
    results: TestResult[] = [], matches?: (result: TestResult) => boolean) {
    const land = [...lands].reverse().find(land => land.anchors.some(anchor => anchor.featureId === feature.id &&
      anchor.sampleId === sampleId));
    const anchor = land?.anchors.find(anchor => anchor.featureId === feature.id && anchor.sampleId === sampleId);
    if (!land || !anchor) return;
    const diagnostics = allRecords.filter((record): record is AcceptanceDiagnosticRecord =>
      record.source === "acceptance" && record.kind === "diagnostic" &&
      record.landId === land.id && record.featureId === feature.id && record.sampleId === sampleId);
    const provenance = { source: land.source, isolation: land.isolation, workItemId: land.workItemId,
      commit: land.commit, candidateSha: land.candidateSha, ...(anchor.proofKind && { proofKind: anchor.proofKind }) };
    type Observation = {
      verification: SampleVerification;
      status: "passed_verified" | "passed_unfalsified" | "failed" | "stale" | "untested";
      reasons: string[];
      runCommit: string;
    };
    const expired = (reason: string, code: string): Observation => ({
      verification: { ...provenance, state: "changed_since", reason }, status: "stale", reasons: [code], runCommit: land.commit,
    });
    if (!acceptanceAnchorMatches(feature, anchor) || (anchor.bodyHash && hash !== anchor.bodyHash) ||
        (await boardsSince(land)).some(board => {
          const atCommit = board?.features.find(candidate => candidate.id === feature.id);
          return !atCommit || !acceptanceAnchorMatches(atCommit, anchor);
        })) {
      return expired("The test binding or feature paths changed", "test_changed_since_binding");
    }
    const applicableDiagnostics: AcceptanceDiagnosticRecord[] = [];
    for (const diagnostic of diagnostics) {
      if (await isAncestor(diagnostic.commit) && await isAncestor(land.commit, diagnostic.commit)) {
        applicableDiagnostics.push(diagnostic);
      }
    }
    const latest = applicableDiagnostics.at(-1);
    const runCommit = latest?.commit ?? land.commit;
    const outcome = latest?.outcome ?? anchor.outcome;
    const changed = await relevantChanges(land.commit, feature.paths, file);
    if (changed && (runCommit === land.commit || await relevantChanges(runCommit, feature.paths, file))) {
      return expired("The feature paths or bound test file changed", "feature_code_changed_since_run");
    }
    if (outcome === "fail") return {
      verification: { ...provenance, state: "unfalsified", reason: "A mapped acceptance case failed" },
      status: "failed", reasons: [], runCommit,
    } satisfies Observation;
    const failedDiagnostic = applicableDiagnostics.some(record => record.outcome === "fail" || record.outcome === "error");
    let failedPublic = false;
    if (anchor.test && matches) {
      const index = runIndexes.get(land.id.replace("acceptance-land-", "land-"));
      if (index !== undefined) {
        for (const run of runs.slice(index + 1)) {
          if (run.results.some(result => result.status === "failed" && matches(result)) &&
              await isAncestor(run.commit) && await isAncestor(land.commit, run.commit)) {
            failedPublic = true;
            break;
          }
        }
      }
    }
    const keys = new Set(anchor.publicKeys);
    const publicPass = !anchor.test || (results.length > 0 &&
      results.every(result => result.status === "passed" && keys.has(testCaseKey(result))));
    const proof = anchor.proof && !changed && !failedDiagnostic && !failedPublic && publicPass;
    const reason = proof ? undefined : latest?.outcome === "error" ? "Acceptance Verify could not obtain a result" :
      changed ? "The feature paths or bound test file changed" : failedDiagnostic || failedPublic ? "A later applicable run failed" :
      land.withheld ??
      "The mapped acceptance case or its public binding lacks passing merge evidence";
    return {
      verification: { ...provenance, state: proof ? "verified" : outcome === "error" ? "error" :
        anchor.proof ? "changed_since" : "unfalsified", reason },
      status: proof ? "passed_verified" : outcome === "pass" ? "passed_unfalsified" : "untested",
      reasons: outcome === "missing" || outcome === "error" ? ["not_in_last_run"] : [], runCommit,
    } satisfies Observation;
  }

  async function proofBlockedByLand(featureId: string, commit: string) {
    for (const land of lands) {
      if (land.withheld && Object.hasOwn(land.affectedPaths, featureId) &&
          await isAncestor(commit, land.commit)) return true;
    }
    return false;
  }

  async function readRevert({ featureId, sampleId }: Anchor, test: Binding, file: string | undefined, paths: string[],
    currentHash: string | undefined, results: TestResult[], matches: (result: TestResult) => boolean): Promise<SampleVerification | undefined> {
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
    let outsideHistory: RevertVerificationRecord | undefined;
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

    async function bindingChanged(record: RevertVerificationRecord, caseFallback: boolean) {
      const boards = await boardsSince(record);
      if (!caseFallback) return boards.some(board => {
        const feature = board?.features.find(feature => feature.id === featureId);
        const bound = feature?.samples.find(sample => sample.id === sampleId)?.test;
        return !isDeepStrictEqual(bound, test) || !isDeepStrictEqual(feature?.paths, paths);
      });

      // The feature and binding may first appear after this run. Once present,
      // they must agree with the current Board throughout the remaining history.
      let sawFeature = false;
      let sawBinding = false;
      for (const board of [await boardAt(record.boardRefSha ?? record.commit), ...boards]) {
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

    async function evaluate(record: RevertVerificationRecord, observation: SampleObservation, caseFallback = false): Promise<SampleVerification> {
      const provenance = { source: record.source, commit: record.commit, candidateSha: record.candidateSha, workItemId: record.workItemId };
      const expired = (reason: string): SampleVerification => ({ ...provenance, state: "changed_since", reason });
      if (!file || !isDeepStrictEqual(observation.test, test) || !isDeepStrictEqual(observation.paths, paths)) {
        return expired("The test binding or feature paths changed");
      }
      const state = observationState(record, observation);
      if (state.state !== "verified") {
        if (caseFallback && !observation.bodyHash && await bindingChanged(record, true)) {
          return expired("The test binding or feature paths changed");
        }
        return { ...provenance, ...state };
      }
      if (currentHash !== observation.bodyHash) return expired("The bound test body changed");

      if (await relevantChanges(record.commit, paths, file)) {
        return expired("The feature paths or bound test file changed");
      }
      if (await proofBlockedByLand(featureId, record.commit)) return expired("A later merge withheld verification");
      if (await bindingChanged(record, caseFallback)) {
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
  }
  return { readAcceptance, readRevert };
}
