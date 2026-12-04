import type { AcceptanceRunReport, AcceptanceSummary } from "@ygg/protocol";
import type { TaskRecord } from "../store/m8.js";
import type { PackageVersion } from "./packages.js";

function summarize({ outcome, tests }: AcceptanceRunReport): NonNullable<AcceptanceSummary["patch"]> {
  const counts = { pass: 0, fail: 0, error: 0 };
  for (const test of tests) counts[test.outcome]++;
  return { outcome, counts };
}

export function acceptanceSummary(record: TaskRecord, version: PackageVersion | undefined): AcceptanceSummary | undefined {
  if (!version) return;
  const { packageId, isolation, state, baseRuns } = version;
  const result = record.acceptanceResult?.version === version.version ? record.acceptanceResult : undefined;
  const patch = record.acceptanceRebuild?.previous;
  return {
    packageId, version: version.version, state, isolation, base: baseRuns?.[0] && summarize(baseRuns[0]),
    patch: patch?.version === version.version ? summarize(patch.report) :
      result && (result.targetSha === version.baseSha || !patch) ? summarize(result.report) : undefined,
    merged: result && (result.targetSha !== version.baseSha || record.item.state === "landed") &&
      result.candidateSha === record.item.candidateSha ? summarize(result.report) : undefined,
    overlapCount: result?.overlap?.length,
    packageExposed: record.packageExposed || undefined,
    stalled: version.stalled || record.item.acceptance?.stalled || undefined,
  };
}

export function acceptanceFailed(record: TaskRecord) {
  if (!record.acceptance) return false;
  const result = record.acceptanceResult;
  if (result?.version !== record.acceptance.version || result.report.outcome !== "pass") return true;
  if (record.acceptanceRebuild && record.acceptanceRebuild.decision !== "rerun") return false;
  return result.candidateSha !== record.item.candidateSha || result.integrationId !== record.integrationId;
}

export function acceptanceFailingCount(record: TaskRecord) {
  return record.acceptanceResult?.report.tests.filter(test => test.outcome !== "pass").length ?? 0;
}
