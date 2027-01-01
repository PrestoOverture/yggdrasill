import type { FalsificationCase, FalsificationSummary, Project, TestIdentity, TestResult, WorkItemCandidate, WorkItemCheck } from "@ygg/protocol";
import { committedBoard } from "../board/files.js";
import { isBoardMetadataPath } from "../board/git.js";
import type { JUnitCase } from "../board/junit.js";
import { matchPaths } from "../board/pathspecs.js";
import { isTestPath } from "./diff-flags.js";

import { boardCheck, buildControl, changedPaths, checkConfinedCommit } from "./integration.js";

export type FalsificationRecord = Omit<FalsificationSummary, "cases"> & { cases: FalsificationCase[] };

const verdictPriority = { falsified: 0, error: 1, missing: 2, unfalsified: 3 } satisfies Record<FalsificationCase["verdict"], number>;

export function summarizeFalsification(record: FalsificationRecord, changedTestFiles: readonly string[] = []): FalsificationSummary {
  const taskFiles = new Set(changedTestFiles);
  const cases = [...record.cases].sort((a, b) =>
    Number(taskFiles.has(b.file)) - Number(taskFiles.has(a.file)) ||
    verdictPriority[a.verdict] - verdictPriority[b.verdict]);
  return { ...record, cases: cases.slice(0, 200) };
}

export function testCaseKey({ file, name, caseName }: TestIdentity & { caseName?: string }) {
  return JSON.stringify([file, name, caseName]);
}

export function identifiedCases(cases: readonly JUnitCase[] | undefined): TestResult[] {
  return cases?.filter((result): result is TestResult => Boolean(result.file && result.name)) ?? [];
}

function groupCases(results: readonly JUnitCase[]) {
  const groups = new Map<string, TestResult[]>();
  for (const result of identifiedCases(results)) {
    const key = testCaseKey(result);
    const group = groups.get(key);
    if (group) group.push(result);
    else groups.set(key, [result]);
  }
  return groups;
}

export function falsificationRecord(date: () => string, outcome: FalsificationRecord["outcome"],
  reason?: string, cases: FalsificationCase[] = []): FalsificationRecord {
  const counts = { falsified: 0, unfalsified: 0, error: 0, missing: 0 };
  for (const { verdict } of cases) counts[verdict]++;
  return { outcome, ...(reason && { reason }), counts, cases, finishedAt: date() };
}

export function compareCases(candidate: readonly JUnitCase[], control: readonly JUnitCase[]): FalsificationCase[] {
  const controls = groupCases(control);
  const cases: FalsificationCase[] = [];
  for (const [key, results] of groupCases(candidate)) {
    if (!results.every(result => result.status === "passed")) continue;
    const { file, name, caseName } = results[0];
    const peers = controls.get(key) ?? [];
    const verdict = peers.some(peer => peer.status === "failed" && peer.failureKind !== "assertion") ? "error" :
      peers.some(peer => peer.status === "passed") ? "unfalsified" :
        !peers.length || peers.some(peer => peer.status === "skipped") ? "missing" : "falsified";
    cases.push({ file, name, ...(caseName !== undefined && { caseName }), verdict });
  }
  return cases;
}

export function finishedWithReport(check: WorkItemCheck): boolean {
  return check.outcome === "passed" || check.outcome === "partial" ||
    (check.outcome === "failed" && check.failureKind === "tests" && [0, 1].includes(check.exitCode ?? -1));
}

export async function falsifyCommit(project: Project, attempt: string, base: string, head: string,
  check: ReturnType<typeof boardCheck>, candidate: JUnitCase[], dataDir: string, signal: AbortSignal, date: () => string,
  includeBoard = false) {
  try {
    const control = await buildControl(project, attempt, base, head, signal, includeBoard);
    let results: JUnitCase[] | undefined;
    const outcome = await checkConfinedCommit(project, control.path, control.sha, check, dataDir, attempt,
      signal, date, cases => { results = cases; });
    if (outcome.outcome === "timed_out") return falsificationRecord(date, "error", "The control check timed out");
    if (signal.aborted || outcome.outcome === "unavailable" || outcome.outcome === "error" ||
        outcome.exitCode === null || (outcome.outcome === "failed" && outcome.failureKind === "setup")) {
      return falsificationRecord(date, "error", "The confined control check did not complete");
    }
    if (!results) return falsificationRecord(date, "error", "The control check did not write a fresh JUnit report");
    const cases = compareCases(candidate, results);
    return falsificationRecord(date, "completed", cases.length ? undefined : "No identified candidate test case passed", cases);
  } catch {
    return falsificationRecord(date, "error", "Could not prepare or run the confined control");
  }
}

export async function falsifyCandidate(project: Project, candidate: WorkItemCandidate,
  autoFalsify: boolean, attempt: string, results: JUnitCase[] | undefined,
  dataDir: string, signal: AbortSignal, date: () => string, onStart: () => void) {
  const { targetSha, candidateSha, diffFlags, checks } = candidate;
  try {
    if (!autoFalsify) return {
      ...falsificationRecord(date, "skipped", "Automatic falsification is disabled"),
      reasonCode: "auto_falsify_disabled" as const,
    };
    if (checks.outcome === "unavailable") return falsificationRecord(date, "skipped", checks.detail ?? "There is no confined candidate check");
    if (diffFlags?.testEntryPointsChanged) {
      return falsificationRecord(date, "declined", "The candidate changes test entry points or runner configuration");
    }
    const paths = (await changedPaths(project.path, targetSha, candidateSha))
      .filter(path => !isTestPath(path) && !isBoardMetadataPath(path));
    const board = await committedBoard(project.path, candidate.boardRefSha ?? targetSha);
    const ignored = await matchPaths(project.path, paths, board?.coverageIgnore ?? [], candidateSha);
    if (paths.every(path => ignored.has(path))) return falsificationRecord(date, "skipped", "The candidate changes no production paths");
    if (!results) return falsificationRecord(date, "skipped", "The candidate check did not write a fresh JUnit report");
    if (!identifiedCases(results).some(result => result.status === "passed")) {
      return falsificationRecord(date, "skipped", "No identified candidate test case passed");
    }
    signal.throwIfAborted();
    onStart();
    return await falsifyCommit(project, attempt, targetSha, candidateSha, boardCheck(board), results, dataDir, signal, date,
      !candidate.commit && !!candidate.boardRefSha && candidate.boardRefSha !== targetSha);
  } catch {
    return falsificationRecord(date, "error", "Could not determine the control for the candidate");
  }
}
