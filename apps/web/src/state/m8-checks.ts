import {
  isCleanCheck,
  type AcceptanceSummary,
  type CheckSkips,
  type ConversationEntry,
  type FalsificationCase,
  type FalsificationSummary,
  type NotReviewedCode,
  type SkipComparisonProblem,
  type SkippedTest,
  type WorkItem,
  type WorkItemCandidateDiffFlags,
  type WorkItemCheck,
  type WorkItemCheckCounts,
  type WorkItemCheckFailureKind,
  type WorkItemCheckSetup,
  type WorkItemDetailResponse,
  type WorkItemHostCheck,
  type WorkItemReviewVerdict,
} from "@ygg/protocol";
import type { LandConfirmationRequired } from "../api/m8-client.js";
import { STRINGS, getStrings, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { decodeBasicHtmlEntities } from "./markdown.js";
import { stripCheckOutput } from "./terminal-text.js";

import { acceptanceFailingCount, acceptanceResult } from "./m8-acceptance.js";

export { isCleanCheck };

export type DiffFlagChipKey =
  | "existingTestsModified"
  | "testsAdded"
  | "testsChanged"
  | "testEntryPointsChanged"
  | "dependencyFilesChanged";

export type DiffFlagTone = "warning" | "neutral";

export type ActiveDiffFlag = {
  key: DiffFlagChipKey;
  label: string;
  tone: DiffFlagTone;
};

export type FailedCheckInfo = {
  outcome: "failed" | "timed_out" | "error";
  failureKind?: WorkItemCheckFailureKind;
  counts?: WorkItemCheckCounts;
};

export type FailedCheckEvidence = {
  source: "card" | "live";
  outcome: WorkItemCheck["outcome"];
  candidateSha?: string;
  failureKind?: WorkItemCheckFailureKind;
  counts?: WorkItemCheckCounts;
};

export type LandConfirmOptions = {
  confirmChecksUnavailable?: true;
  confirmPartialChecks?: true;
  confirmUnreviewed?: true;
  confirmAcceptanceFailed?: true;
};

export type LandActionResult =
  | { status: "accepted" }
  | { status: "confirmation_required"; confirmation: LandConfirmationRequired };

export type LandTaskFn = (
  taskId: string,
  candidateSha: string,
  confirm?: LandConfirmOptions,
) => Promise<LandActionResult>;

export type RunHostCheckFn = (taskId: string, candidateSha: string) => Promise<void>;

export type PendingHostCheckConfirmation = {
  candidateSha: string;
  diffFlags?: WorkItemCandidateDiffFlags;
};

export type PendingLandConfirmation = {
  candidateSha: string;
  source: "local" | "server";
  originCandidateSha: string;
  confirmed?: LandConfirmOptions;
  confirmedAcceptanceVersion?: number;
} & (
  | { kind: "acceptance"; failingCount?: number; infraError?: true; version?: number }
  | { kind: "unavailable" }
  | {
      kind: "partial";
      skippedCount: number;
      diffFlags?: WorkItemCandidateDiffFlags;
      skips?: CheckSkips;
      targetBranch?: string;
    }
  | { kind: "unreviewed" }
);

export type SkippedTestViewModel = {
  key: string;
  file?: string;
  displayName: string;
  count: number;
  change?: SkippedTest["change"];
  changeLabel?: string;
  message?: string;
};

export type CheckSkipsViewModel =
  | {
      state: "compared";
      targetSha: string;
      newCount: number;
      knownCount: number;
      newTests: readonly SkippedTestViewModel[];
      knownTests: readonly SkippedTestViewModel[];
      newOmitted: number;
      knownOmitted: number;
      newHeading: string | null;
      moreKnownLabel: string | null;
      knownListToggle: string | null;
      newOmittedLabel: string | null;
      knownOmittedLabel: string | null;
    }
  | {
      state: "not_compared";
      reason: SkipComparisonProblem;
      reasonText: string;
      tests: readonly SkippedTestViewModel[];
      omitted: number;
      listHeading: string | null;
      omittedLabel: string | null;
    };

export function isCleanPartialCheck(
  check:
    | {
        outcome: WorkItemCheck["outcome"];
        counts?: { passed: number; failed: number; skipped: number };
        skips?: CheckSkips;
      }
    | undefined,
): check is {
  outcome: "partial";
  counts: { passed: number; failed: number; skipped: number };
  skips: CheckSkips;
} {
  return Boolean(check?.outcome === "partial" && isCleanCheck(check) && check.counts && check.skips);
}

export function formatCleanPartialCheckSummary(
  counts: { passed: number; skipped: number },
  targetBranch?: string,
  locale?: UiLocale,
): string {
  return getStrings(locale).checks.skips.cleanPassed(counts.passed, counts.skipped, targetBranch);
}

function toSkippedTestVm(
  test: SkippedTest & { message?: string },
  index: number,
  strings: StringsCatalog,
): SkippedTestViewModel {
  const displayName = test.suite ? `${test.suite} :: ${test.name}` : test.name;
  const message =
    typeof test.message === "string"
      ? stripCheckOutput(test.message).replace(/\s+/gu, " ").trim()
      : "";
  return {
    key: `${index}:${test.file ?? ""}:${test.suite ?? ""}:${test.name}:${test.change ?? ""}`,
    ...(test.file ? { file: test.file } : {}),
    displayName,
    count: test.count,
    ...(test.change ? { change: test.change, changeLabel: strings.checks.skips.changes[test.change] } : {}),
    ...(message ? { message } : {}),
  };
}

export function buildCheckSkipsViewModel(
  skips: CheckSkips | undefined,
  targetBranch?: string,
  locale?: UiLocale,
): CheckSkipsViewModel | null {
  if (!skips) return null;
  const strings = getStrings(locale);
  const copy = strings.checks.skips;

  if (skips.comparison.state === "compared") {
    const newTests: SkippedTestViewModel[] = [];
    const knownTests: SkippedTestViewModel[] = [];
    let newListedCases = 0;
    let knownListedCases = 0;
    skips.tests.forEach((test, index) => {
      const vm = toSkippedTestVm(test, index, strings);
      if (test.change !== undefined) {
        newTests.push(vm);
        newListedCases += test.count;
      } else {
        knownTests.push(vm);
        knownListedCases += test.count;
      }
    });
    const newCount = skips.comparison.new;
    const knownCount = skips.comparison.known;
    const newOmitted = Math.max(0, newCount - newListedCases);
    const knownOmitted = Math.max(0, knownCount - knownListedCases);
    return {
      state: "compared",
      targetSha: skips.comparison.targetSha,
      newCount,
      knownCount,
      newTests,
      knownTests,
      newOmitted,
      knownOmitted,
      newHeading: newCount > 0 ? copy.newHeading(newCount) : null,
      moreKnownLabel: knownCount > 0 ? copy.moreSameAsBranch(knownCount, targetBranch) : null,
      knownListToggle: knownCount > 0 ? copy.knownListToggle(knownCount, targetBranch) : null,
      newOmittedLabel: newOmitted > 0 ? copy.omitted(newOmitted) : null,
      knownOmittedLabel: knownOmitted > 0 ? copy.omitted(knownOmitted) : null,
    };
  }

  const tests = skips.tests.map((test, index) => toSkippedTestVm(test, index, strings));
  const totalCases = tests.reduce((sum, test) => sum + test.count, 0) + skips.omitted;
  return {
    state: "not_compared",
    reason: skips.comparison.reason,
    reasonText: copy.notComparedReasons[skips.comparison.reason](targetBranch),
    tests,
    omitted: skips.omitted,
    listHeading: totalCases > 0 ? copy.uncomparedListHeading(totalCases) : null,
    omittedLabel: skips.omitted > 0 ? copy.omitted(skips.omitted) : null,
  };
}

export function getCheckOutcomeLabel(outcome: WorkItemCheck["outcome"]): string {
  return STRINGS.checks.outcomes[outcome];
}

export function formatCheckCounts(counts: WorkItemCheckCounts, locale?: UiLocale): string {
  return getStrings(locale).checks.countsSummary(counts);
}

export function getCheckCounts(check: WorkItemCheck | undefined): WorkItemCheckCounts | undefined {
  if (!check || check.outcome === "unavailable") return undefined;
  return check.counts;
}

export function getCheckSetup(check: WorkItemCheck | undefined): WorkItemCheckSetup | undefined {
  if (!check || check.outcome === "unavailable") return undefined;
  return check.setup;
}

export function getSetupOutcomeLabel(outcome: WorkItemCheckSetup["outcome"]): string {
  return STRINGS.checks.setupOutcomes[outcome];
}

export function formatSetupDuration(durationMs: number): string {
  if (durationMs < 1000) {
    return `${Math.round(durationMs)}ms`;
  }
  const seconds = durationMs / 1000;
  return seconds >= 10 ? `${seconds.toFixed(1)}s` : `${seconds.toFixed(2)}s`;
}

export function getMatchingHostCheck(
  hostCheck: WorkItemHostCheck | undefined,
  candidateSha: string,
): WorkItemHostCheck | undefined {
  if (!hostCheck || hostCheck.boundary !== "host" || hostCheck.candidateSha !== candidateSha) {
    return undefined;
  }
  return hostCheck;
}

export function hasPassedHostCheck(
  hostCheck: WorkItemHostCheck | undefined,
  candidateSha: string,
): boolean {
  const matched = getMatchingHostCheck(hostCheck, candidateSha);
  return matched?.outcome === "passed";
}

export function canRunHostCheckForWorkItem(workItem: WorkItem | undefined): boolean {
  return Boolean(
    workItem &&
      workItem.state === "ready" &&
      !workItem.pendingMerge &&
      !workItem.hostCheckRunning &&
      workItem.checks.outcome === "partial" &&
      !isCleanCheck(workItem.checks),
  );
}

export function createHostCheckConfirmation(
  workItem: WorkItem | undefined,
  candidateSha: string,
  fallbackDiffFlags?: WorkItemCandidateDiffFlags,
): PendingHostCheckConfirmation | null {
  if (!canRunHostCheckForWorkItem(workItem) || !workItem || workItem.state !== "ready") {
    return null;
  }
  if (workItem.candidateSha !== candidateSha) return null;
  const diffFlags = workItem.diffFlags ?? fallbackDiffFlags;
  return {
    candidateSha,
    ...(diffFlags ? { diffFlags } : {}),
  };
}

export function resolveVisibleHostCheckConfirmation(
  pending: PendingHostCheckConfirmation | null,
  workItem: WorkItem | undefined,
  cardCandidateSha?: string,
  options?: { isCardSettled?: boolean },
): PendingHostCheckConfirmation | null {
  if (
    options?.isCardSettled ||
    !pending ||
    !canRunHostCheckForWorkItem(workItem) ||
    !workItem ||
    workItem.state !== "ready"
  ) {
    return null;
  }
  if (workItem.candidateSha !== pending.candidateSha) return null;
  if (cardCandidateSha !== undefined && cardCandidateSha !== pending.candidateSha) return null;
  return workItem.diffFlags ? { ...pending, diffFlags: workItem.diffFlags } : pending;
}

export async function executeHostCheckConfirmation(params: {
  workItemId: string;
  pending: PendingHostCheckConfirmation;
  onRunHostCheck: RunHostCheckFn;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await params.onRunHostCheck(params.workItemId, params.pending.candidateSha);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : STRINGS.checks.hostCheckFailedFallback,
    };
  }
}

export function getCheckFailureKind(
  check: WorkItemCheck | undefined,
): WorkItemCheckFailureKind | undefined {
  if (!check) return undefined;
  if (check.outcome === "failed" || check.outcome === "timed_out" || check.outcome === "error") {
    return check.failureKind;
  }
  return undefined;
}

export function getFailedCheckInfo(check: WorkItemCheck | undefined): FailedCheckInfo | null {
  if (!check) return null;
  if (check.outcome !== "failed" && check.outcome !== "timed_out" && check.outcome !== "error") {
    return null;
  }
  return {
    outcome: check.outcome,
    ...(check.failureKind ? { failureKind: check.failureKind } : {}),
    ...(check.counts ? { counts: check.counts } : {}),
  };
}

export function resolveFailedCheckEvidence(
  cardChecks: WorkItemCheck | undefined,
  liveChecks: WorkItemCheck | undefined,
  options?: { isSettled?: boolean },
): FailedCheckEvidence | null {
  if (cardChecks) {
    const failureKind = getCheckFailureKind(cardChecks);
    const counts = getCheckCounts(cardChecks);
    return {
      source: "card",
      outcome: cardChecks.outcome,
      candidateSha: cardChecks.candidateSha,
      ...(failureKind ? { failureKind } : {}),
      ...(counts ? { counts } : {}),
    };
  }
  if (options?.isSettled) return null;
  const liveInfo = getFailedCheckInfo(liveChecks);
  if (!liveInfo || (!liveInfo.failureKind && !liveInfo.counts)) return null;
  return {
    source: "live",
    outcome: liveInfo.outcome,
    ...(liveInfo.failureKind ? { failureKind: liveInfo.failureKind } : {}),
    ...(liveInfo.counts ? { counts: liveInfo.counts } : {}),
  };
}

export function getHostCheckDetail(hostCheck: WorkItemHostCheck | undefined): string | null {
  const detail = hostCheck?.detail?.trim();
  return detail ? detail : null;
}

export function getWorkItemDiffFlags(
  workItem: WorkItem | undefined,
): WorkItemCandidateDiffFlags | undefined {
  if (!workItem) return undefined;
  if (
    workItem.state === "reviewing" ||
    workItem.state === "ready" ||
    workItem.state === "landing" ||
    workItem.state === "landed"
  ) {
    return workItem.diffFlags;
  }
  return undefined;
}

export function getActiveDiffFlags(
  diffFlags: WorkItemCandidateDiffFlags | undefined,
  locale?: UiLocale,
): readonly ActiveDiffFlag[] {
  if (!diffFlags) return [];
  const strings = getStrings(locale);
  const flags: ActiveDiffFlag[] = [];
  if (diffFlags.existingTestsModified === true) {
    flags.push({
      key: "existingTestsModified",
      label: strings.checks.diffFlags.existingTestsModified,
      tone: "warning",
    });
  } else if (diffFlags.testsChanged && diffFlags.existingTestsModified === false) {
    flags.push({
      key: "testsAdded",
      label: strings.checks.diffFlags.testsAdded,
      tone: "neutral",
    });
  } else if (diffFlags.testsChanged) {
    flags.push({
      key: "testsChanged",
      label: strings.checks.diffFlags.testsChanged,
      tone: "warning",
    });
  }
  if (diffFlags.testEntryPointsChanged) {
    flags.push({
      key: "testEntryPointsChanged",
      label: strings.checks.diffFlags.testEntryPointsChanged,
      tone: "warning",
    });
  }
  if (diffFlags.dependencyFilesChanged) {
    flags.push({
      key: "dependencyFilesChanged",
      label: strings.checks.diffFlags.dependencyFilesChanged,
      tone: "warning",
    });
  }
  return flags;
}

export function getInitialLandConfirmation(
  checks: WorkItemCheck | undefined,
  candidateSha: string,
  diffFlags?: WorkItemCandidateDiffFlags,
  hostCheck?: WorkItemHostCheck,
  workItemState?: WorkItem["state"],
  acceptance?: AcceptanceSummary,
  targetBranch?: string,
): PendingLandConfirmation | null {
  const result = acceptanceResult(acceptance);
  const isInfraError = result?.outcome === "infra_error" || (!result && acceptance?.state === "infra_error");
  if ((result && result.outcome !== "pass") || isInfraError) {
    const failingCount = result && result.outcome !== "pass" ? acceptanceFailingCount(acceptance) : 0;
    return {
      kind: "acceptance",
      candidateSha,
      ...(failingCount > 0 ? { failingCount } : {}),
      ...(isInfraError ? { infraError: true as const } : {}),
      version: acceptance?.version,
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  if (checks?.outcome === "unavailable") {
    return {
      kind: "unavailable",
      candidateSha,
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  if (checks?.outcome === "partial" && !isCleanCheck(checks)) {
    if (hasPassedHostCheck(hostCheck, candidateSha)) {
      return null;
    }
    return {
      kind: "partial",
      candidateSha,
      skippedCount: checks.counts.skipped,
      ...(diffFlags ? { diffFlags } : {}),
      ...(checks.skips ? { skips: checks.skips } : {}),
      ...(targetBranch ? { targetBranch } : {}),
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  if (workItemState === "reviewing") {
    return {
      kind: "unreviewed",
      candidateSha,
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  return null;
}

export function getLandConfirmationFromResponse(
  confirmation: LandConfirmationRequired,
  originCandidateSha: string,
  liveWorkItem?: WorkItem,
  fallbackDiffFlags?: WorkItemCandidateDiffFlags,
  fallbackAcceptance?: AcceptanceSummary,
): PendingLandConfirmation {
  if (confirmation.code === "acceptance_failed_confirmation_required") {
    const acceptance = (liveWorkItem?.candidateSha === confirmation.candidateSha
      ? liveWorkItem.acceptance
      : undefined) ?? (originCandidateSha === confirmation.candidateSha ? fallbackAcceptance : undefined);
    const result = acceptanceResult(acceptance);
    const failingCount = result && result.outcome !== "pass" ? acceptanceFailingCount(acceptance) : 0;
    const isInfraError = result?.outcome === "infra_error" || (!result && acceptance?.state === "infra_error");
    return {
      kind: "acceptance",
      candidateSha: confirmation.candidateSha,
      ...(failingCount > 0 ? { failingCount } : {}),
      ...(isInfraError ? { infraError: true as const } : {}),
      version: acceptance?.version,
      source: "server",
      originCandidateSha,
    };
  }
  if (confirmation.code === "partial_checks_confirmation_required") {
    const liveDiffFlags =
      liveWorkItem &&
      (liveWorkItem.state === "reviewing" ||
        liveWorkItem.state === "ready" ||
        liveWorkItem.state === "landing" ||
        liveWorkItem.state === "landed") &&
      liveWorkItem.candidateSha === confirmation.candidateSha
        ? liveWorkItem.diffFlags
        : undefined;
    const matchedFallback =
      originCandidateSha === confirmation.candidateSha ? fallbackDiffFlags : undefined;
    const diffFlags = liveDiffFlags ?? matchedFallback;
    const liveSkips =
      liveWorkItem &&
      liveWorkItem.candidateSha === confirmation.candidateSha &&
      liveWorkItem.checks?.outcome === "partial"
        ? liveWorkItem.checks.skips
        : undefined;
    const skips = confirmation.skips ?? liveSkips;

    return {
      kind: "partial",
      candidateSha: confirmation.candidateSha,
      skippedCount: confirmation.skippedCount,
      ...(diffFlags ? { diffFlags } : {}),
      ...(skips ? { skips } : {}),
      ...(liveWorkItem?.targetBranch ? { targetBranch: liveWorkItem.targetBranch } : {}),
      source: "server",
      originCandidateSha,
    };
  }

  if (confirmation.code === "unreviewed_confirmation_required") {
    return {
      kind: "unreviewed",
      candidateSha: confirmation.candidateSha,
      source: "server",
      originCandidateSha,
    };
  }

  return {
    kind: "unavailable",
    candidateSha: confirmation.candidateSha,
    source: "server",
    originCandidateSha,
  };
}

export function buildConfirmLandOptions(pending: PendingLandConfirmation): LandConfirmOptions {
  if (pending.kind === "acceptance") {
    return { ...pending.confirmed, confirmAcceptanceFailed: true };
  }
  if (pending.kind === "partial") {
    return { ...pending.confirmed, confirmPartialChecks: true };
  }
  if (pending.kind === "unreviewed") {
    return { ...pending.confirmed, confirmUnreviewed: true };
  }
  return { ...pending.confirmed, confirmChecksUnavailable: true };
}

/**
 * Validates that an open Land confirmation still applies to the current ready or reviewing Task
 * and enriches partial confirmations with live diffFlags when the SHA matches.
 */
export function resolveVisibleLandConfirmation(
  pending: PendingLandConfirmation | null,
  workItem: WorkItem | undefined,
  cardCandidateSha?: string,
  options?: { isCardSettled?: boolean },
): PendingLandConfirmation | null {
  if (
    options?.isCardSettled ||
    !pending ||
    !workItem ||
    (workItem.state !== "ready" && workItem.state !== "reviewing") ||
    workItem.hostCheckRunning
  ) {
    return null;
  }

  if (pending.kind === "unreviewed" && pending.source === "local" && workItem.state !== "reviewing") {
    return null;
  }

  if (pending.source === "local") {
    if (workItem.candidateSha !== pending.candidateSha) return null;
    if (cardCandidateSha !== undefined && cardCandidateSha !== pending.candidateSha) return null;
  } else {
    const matchesServerSha = workItem.candidateSha === pending.candidateSha;
    const matchesOriginSha = workItem.candidateSha === pending.originCandidateSha;
    if (!matchesServerSha && !matchesOriginSha) return null;
  }

  if (workItem.candidateSha === pending.candidateSha) {
    const liveAcceptancePassed = acceptanceResult(workItem.acceptance)?.outcome === "pass";
    if (pending.kind === "acceptance") {
      if (liveAcceptancePassed) return null;
      if (pending.version !== undefined && workItem.acceptance?.version !== pending.version) {
        return null;
      }
    }
    if (pending.confirmed?.confirmAcceptanceFailed) {
      if (liveAcceptancePassed) return null;
      if (
        pending.confirmedAcceptanceVersion !== undefined &&
        workItem.acceptance?.version !== pending.confirmedAcceptanceVersion
      ) {
        return null;
      }
    }
  }

  if (
    pending.kind === "partial" &&
    (hasPassedHostCheck(workItem.hostCheck, pending.candidateSha) ||
      (workItem.candidateSha === pending.candidateSha && isCleanCheck(workItem.checks)))
  ) {
    return null;
  }

  if (pending.kind === "partial" && workItem.candidateSha === pending.candidateSha) {
    const liveSkips =
      workItem.checks?.outcome === "partial" ? workItem.checks.skips : undefined;
    return {
      ...pending,
      ...(workItem.diffFlags ? { diffFlags: workItem.diffFlags } : {}),
      ...(liveSkips && !pending.skips ? { skips: liveSkips } : {}),
      ...(workItem.targetBranch && !pending.targetBranch
        ? { targetBranch: workItem.targetBranch }
        : {}),
    };
  }

  return pending;
}

/**
 * Opens confirmation for the known gate or sends Land and handles a confirmation
 * request for the SHA returned by the server.
 */
export async function executeLandAttempt(params: {
  workItemId: string;
  candidateSha: string;
  checks: WorkItemCheck | undefined;
  diffFlags?: WorkItemCandidateDiffFlags;
  hostCheck?: WorkItemHostCheck;
  acceptance?: AcceptanceSummary;
  liveWorkItem?: WorkItem;
  onLand: LandTaskFn;
}): Promise<{ pendingConfirmation: PendingLandConfirmation | null }> {
  const effectiveHostCheck = params.hostCheck ?? params.liveWorkItem?.hostCheck;
  const acceptance = params.acceptance ?? (params.liveWorkItem?.candidateSha === params.candidateSha
    ? params.liveWorkItem.acceptance
    : undefined);
  const initial = getInitialLandConfirmation(
    params.checks,
    params.candidateSha,
    params.diffFlags,
    effectiveHostCheck,
    params.liveWorkItem?.state,
    acceptance,
    params.liveWorkItem?.targetBranch,
  );
  if (initial) {
    return { pendingConfirmation: initial };
  }
  const result = await params.onLand(params.workItemId, params.candidateSha);
  if (result.status === "confirmation_required") {
    return {
      pendingConfirmation: getLandConfirmationFromResponse(
        result.confirmation,
        params.candidateSha,
        params.liveWorkItem,
        params.diffFlags,
        acceptance,
      ),
    };
  }
  return { pendingConfirmation: null };
}

/**
 * Submits a confirmed Land request bound to pending.candidateSha.
 */
export async function executeLandConfirmation(params: {
  workItemId: string;
  pending: PendingLandConfirmation;
  liveWorkItem?: WorkItem;
  fallbackDiffFlags?: WorkItemCandidateDiffFlags;
  fallbackAcceptance?: AcceptanceSummary;
  onLand: LandTaskFn;
}): Promise<{ pendingConfirmation: PendingLandConfirmation | null }> {
  const confirmed = buildConfirmLandOptions(params.pending);
  const result = await params.onLand(params.workItemId, params.pending.candidateSha, confirmed);
  if (result.status === "confirmation_required") {
    const next = getLandConfirmationFromResponse(
      result.confirmation,
      params.pending.candidateSha,
      params.liveWorkItem,
      params.fallbackDiffFlags,
      params.fallbackAcceptance,
    );
    if (next.candidateSha === params.pending.candidateSha) {
      next.confirmed = confirmed;
      next.confirmedAcceptanceVersion = params.pending.kind === "acceptance"
        ? params.pending.version
        : params.pending.confirmedAcceptanceVersion;
    }
    return { pendingConfirmation: next };
  }
  return { pendingConfirmation: null };
}

const TEST_DIRECTORY_RE =
  /(?:^|\/)(?:tests?|__tests__|__mocks__|specs?|__snapshots__)(?:\/|$)/;
const TEST_FILENAME_RE = /(?:^test_.+\.[^.]+$|[._-](?:tests?|specs?)\.[^.]+$|\.snap$)/;
const DIFF_STAT_LINE_RE = /^\s*(.+?)\s+\|\s+(?:\d+\s*[+-]*|Bin\b.*)$/;
const MAX_INLINE_TASK_CASES = 12;

const VERDICT_NOTE_ORDER: readonly FalsificationCase["verdict"][] = [
  "falsified",
  "unfalsified",
  "missing",
  "error",
];

export function normalizeRepoPath(rawPath: string): string {
  return rawPath
    .trim()
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/|\/)+/, "");
}

function posixBasename(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

/**
 * Mirrors the server's `isTestPath` predicate (`apps/server/src/m8/diff-flags.ts`)
 * so the frontend identifies the same test files for Task-scoped falsification.
 */
export function isTestFilePath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  if (!normalized) return false;
  return TEST_DIRECTORY_RE.test(normalized) || TEST_FILENAME_RE.test(posixBasename(normalized));
}

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (!(trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2)) {
    return trimmed;
  }
  const inner = trimmed.slice(1, -1);
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1]!;
      if (/[0-7]/.test(next) && i + 3 < inner.length && /^[0-7]{3}$/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(Number.parseInt(inner.slice(i + 1, i + 4), 8));
        i += 3;
        continue;
      }
      const escaped =
        next === "n"
          ? "\n"
          : next === "t"
            ? "\t"
            : next === "r"
              ? "\r"
              : next === "b"
                ? "\b"
                : next === "f"
                  ? "\f"
                  : next;
      bytes.push(...encoder.encode(escaped));
      i += 1;
      continue;
    }
    bytes.push(...encoder.encode(ch));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function stripDiffPrefix(raw: string, expectedPrefix: "a/" | "b/"): string {
  const unquoted = unquoteGitPath(raw);
  const cleaned = unquoted.replace(/\t+$/, "");
  if (cleaned === "/dev/null") return "";
  const stripped = cleaned.startsWith(expectedPrefix) ? cleaned.slice(expectedPrefix.length) : cleaned;
  return normalizeRepoPath(stripped);
}

function parseDiffGitHeaderPaths(line: string): string[] {
  const rest = line.slice("diff --git ".length).trim();
  if (!rest) return [];

  if (rest.startsWith('"')) {
    const tokens: string[] = [];
    let i = 0;
    while (i < rest.length && tokens.length < 2) {
      while (i < rest.length && rest[i] === " ") i += 1;
      if (i >= rest.length) break;
      if (rest[i] === '"') {
        let end = i + 1;
        while (end < rest.length) {
          if (rest[end] === "\\" && end + 1 < rest.length) {
            end += 2;
            continue;
          }
          if (rest[end] === '"') break;
          end += 1;
        }
        tokens.push(rest.slice(i, end + 1));
        i = end + 1;
      } else {
        const nextSpace = rest.indexOf(" ", i);
        if (nextSpace === -1) {
          tokens.push(rest.slice(i));
          break;
        }
        tokens.push(rest.slice(i, nextSpace));
        i = nextSpace + 1;
      }
    }
    const result: string[] = [];
    if (tokens[0]) {
      const p = stripDiffPrefix(tokens[0], "a/");
      if (p) result.push(p);
    }
    if (tokens[1]) {
      const p = stripDiffPrefix(tokens[1], "b/");
      if (p && !result.includes(p)) result.push(p);
    }
    return result;
  }

  // Symmetric unquoted path: `a/<path> b/<path>` (safe even when <path> contains spaces).
  if (rest.length % 2 === 1) {
    const mid = (rest.length - 1) / 2;
    if (rest[mid] === " ") {
      const left = rest.slice(0, mid);
      const right = rest.slice(mid + 1);
      if (left.startsWith("a/") && right.startsWith("b/") && left.slice(2) === right.slice(2)) {
        const p = normalizeRepoPath(right.slice(2));
        return p ? [p] : [];
      }
    }
  }

  const splitIdx = rest.indexOf(" b/");
  if (splitIdx !== -1 && rest.startsWith("a/")) {
    const left = normalizeRepoPath(rest.slice(2, splitIdx));
    const right = normalizeRepoPath(rest.slice(splitIdx + 3));
    return [left, right].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);
  }
  return [];
}

/**
 * Extracts repo-relative changed file paths from unified `git diff` output.
 */
export function extractChangedFilesFromDiff(diff: string | null | undefined): string[] {
  if (!diff) return [];
  const files: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    const normalized = normalizeRepoPath(path);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    files.push(normalized);
  };

  let pendingHeaderPaths: string[] = [];
  let blockAddedExplicitPath = false;

  const flushPending = () => {
    if (!blockAddedExplicitPath && pendingHeaderPaths.length > 0) {
      for (const path of pendingHeaderPaths) add(path);
    }
    pendingHeaderPaths = [];
    blockAddedExplicitPath = false;
  };

  for (const rawLine of diff.split(/\r?\n/)) {
    if (rawLine.startsWith("diff --git ")) {
      flushPending();
      pendingHeaderPaths = parseDiffGitHeaderPaths(rawLine);
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      const p = stripDiffPrefix(rawLine.slice(4), "b/");
      if (p) {
        add(p);
        blockAddedExplicitPath = true;
      }
      continue;
    }
    if (rawLine.startsWith("--- ")) {
      const p = stripDiffPrefix(rawLine.slice(4), "a/");
      if (p) {
        add(p);
        blockAddedExplicitPath = true;
      }
      continue;
    }
    if (rawLine.startsWith("rename to ")) {
      const p = normalizeRepoPath(unquoteGitPath(rawLine.slice("rename to ".length)));
      if (p) {
        add(p);
        blockAddedExplicitPath = true;
      }
      continue;
    }
    if (rawLine.startsWith("rename from ")) {
      const p = normalizeRepoPath(unquoteGitPath(rawLine.slice("rename from ".length)));
      if (p) {
        add(p);
        blockAddedExplicitPath = true;
      }
      continue;
    }
    if (rawLine.startsWith("copy to ")) {
      const p = normalizeRepoPath(unquoteGitPath(rawLine.slice("copy to ".length)));
      if (p) {
        add(p);
        blockAddedExplicitPath = true;
      }
      continue;
    }
  }
  flushPending();
  return files;
}

function expandDiffStatPath(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const braceRename = /^(.*)\{([^}]*?)\s+=>\s+([^}]*?)\}(.*)$/.exec(trimmed);
  if (braceRename) {
    const [, prefix, before, after, suffix] = braceRename;
    const oldPath = normalizeRepoPath(`${prefix}${before}${suffix}`.replace(/\/+/g, "/"));
    const newPath = normalizeRepoPath(`${prefix}${after}${suffix}`.replace(/\/+/g, "/"));
    return [newPath, oldPath].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);
  }
  const simpleRename = /^(.+?)\s+=>\s+(.+)$/.exec(trimmed);
  if (simpleRename) {
    const oldPath = normalizeRepoPath(unquoteGitPath(simpleRename[1]!));
    const newPath = normalizeRepoPath(unquoteGitPath(simpleRename[2]!));
    return [newPath, oldPath].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);
  }
  const single = normalizeRepoPath(unquoteGitPath(trimmed));
  return single ? [single] : [];
}

/**
 * Extracts repo-relative file paths from `git diff --stat` output.
 * Returns `[]` cleanly for `--shortstat` single-line summaries.
 */
export function extractChangedFilesFromDiffStat(diffStat: string | null | undefined): string[] {
  if (!diffStat) return [];
  const files: string[] = [];
  const seen = new Set<string>();
  for (const line of diffStat.split(/\r?\n/)) {
    const match = DIFF_STAT_LINE_RE.exec(line);
    if (!match) continue;
    for (const path of expandDiffStatPath(match[1]!)) {
      if (!seen.has(path)) {
        seen.add(path);
        files.push(path);
      }
    }
  }
  return files;
}

export type FalsificationScopeSources = {
  changedFiles?: readonly string[];
  diff?: string | null;
  diffStat?: string | null;
  diffFlags?: WorkItemCandidateDiffFlags;
};

/**
 * Resolves the normalized list of test files changed by a Task from the best available source.
 */
export function extractChangedTestFiles(sources?: FalsificationScopeSources): string[] {
  if (!sources || sources.diffFlags?.testsChanged === false) return [];
  let candidatePaths: string[];
  if (sources.changedFiles !== undefined) {
    candidatePaths = sources.changedFiles.map(normalizeRepoPath).filter(Boolean);
  } else {
    const fromDiff = extractChangedFilesFromDiff(sources.diff);
    candidatePaths =
      fromDiff.length > 0 ? fromDiff : extractChangedFilesFromDiffStat(sources.diffStat);
  }
  const testFiles: string[] = [];
  const seen = new Set<string>();
  for (const path of candidatePaths) {
    if (!isTestFilePath(path) || seen.has(path)) continue;
    seen.add(path);
    testFiles.push(path);
  }
  return testFiles;
}

/**
 * Finds workItem IDs for Ready cards that need a background Task detail fetch to obtain
 * changed file paths for Task-scoped falsification (when `diffStat` is `--shortstat`).
 */
export function findWorkItemIdsNeedingFalsificationDiff(params: {
  projectId: string;
  entries: readonly ConversationEntry[];
  workItems: readonly WorkItem[];
  detailsByTaskKey: ReadonlyMap<string, WorkItemDetailResponse>;
  openTaskId?: string | null;
}): readonly { workItemId: string; candidateSha: string }[] {
  const { projectId, entries, workItems, detailsByTaskKey, openTaskId } = params;
  const workItemsById = new Map(workItems.map(item => [item.id, item]));
  const needed: { workItemId: string; candidateSha: string }[] = [];
  const seenWorkItemIds = new Set<string>();

  for (const entry of entries) {
    if (entry.kind !== "card" || entry.card.kind !== "task_ready") continue;
    const { workItemId, candidate } = entry.card;
    if (seenWorkItemIds.has(workItemId) || workItemId === openTaskId) continue;
    if (candidate.falsification?.outcome !== "completed") continue;
    if (candidate.falsification.cases.length === 0) continue;
    if (candidate.diffFlags?.testsChanged === false) continue;
    if (extractChangedFilesFromDiffStat(candidate.diffStat).length > 0) continue;

    const liveWorkItem = workItemsById.get(workItemId);
    if (!liveWorkItem || liveWorkItem.candidateSha !== candidate.candidateSha) continue;

    const detailKey = `${projectId}:${workItemId}`;
    const existingDetail = detailsByTaskKey.get(detailKey);
    if (existingDetail && existingDetail.workItem.candidateSha === candidate.candidateSha) continue;

    seenWorkItemIds.add(workItemId);
    needed.push({ workItemId, candidateSha: candidate.candidateSha });
  }
  return needed;
}

export type FalsificationTone = "positive" | "warning" | "danger" | "neutral";

export type FalsificationCaseViewModel = {
  key: string;
  file: string;
  name: string;
  caseName?: string;
  verdict: FalsificationCase["verdict"];
  verdictLabel: string;
  verdictExplanation: string;
};

export type FalsificationVerdictNote = {
  verdict: FalsificationCase["verdict"];
  label: string;
  explanation: string;
};

export type FalsificationViewModel = {
  outcome: FalsificationSummary["outcome"];
  outcomeLabel: string;
  tone: FalsificationTone;
  reason: string | null;
  counts: FalsificationSummary["counts"];
  countsSummary: string;
  finishedAt: string;
  isProvisional: boolean;
  provisionalLabel: string | null;
  scopedToTask: boolean;
  taskCounts: FalsificationSummary["counts"] | null;
  taskHeadline: string | null;
  taskCases: readonly FalsificationCaseViewModel[];
  visibleTaskCases: readonly FalsificationCaseViewModel[];
  hiddenTaskCaseCount: number;
  taskCasesShowFile: boolean;
  taskVerdictNotes: readonly FalsificationVerdictNote[];
  otherCounts: FalsificationSummary["counts"] | null;
  otherSummary: string | null;
  cases: readonly FalsificationCaseViewModel[];
  casesSummary: string | null;
};

export function formatFalsificationCounts(counts: FalsificationSummary["counts"]): string {
  return STRINGS.checks.falsification.countsSummary(counts);
}

export type BuildFalsificationOptions = {
  isLanded?: boolean;
} & FalsificationScopeSources;

export function buildFalsificationViewModel(
  falsification: FalsificationSummary | undefined,
  options?: BuildFalsificationOptions,
): FalsificationViewModel | null {
  if (
    !falsification ||
    falsification.outcome === "skipped" ||
    falsification.reasonCode === "auto_falsify_disabled"
  ) {
    return null;
  }
  const { outcome, counts, finishedAt, cases } = falsification;
  const caseViewModels: FalsificationCaseViewModel[] = cases.map((entry, idx) => ({
    key: `${idx}:${entry.file}:${entry.name}:${entry.caseName ?? ""}`,
    file: entry.file,
    name: entry.name,
    ...(entry.caseName !== undefined ? { caseName: entry.caseName } : {}),
    verdict: entry.verdict,
    verdictLabel: STRINGS.checks.falsification.verdicts[entry.verdict],
    verdictExplanation: STRINGS.checks.falsification.verdictExplanations[entry.verdict],
  }));

  const changedTestFiles = outcome === "completed" ? extractChangedTestFiles(options) : [];
  const changedTestFileSet = new Set(changedTestFiles);
  const taskCases =
    changedTestFileSet.size > 0
      ? caseViewModels.filter(entry => changedTestFileSet.has(normalizeRepoPath(entry.file)))
      : [];
  const scopedToTask = outcome === "completed" && taskCases.length > 0;

  let taskCounts: FalsificationSummary["counts"] | null = null;
  let otherCounts: FalsificationSummary["counts"] | null = null;
  let taskHeadline: string | null = null;
  let otherSummary: string | null = null;
  let taskVerdictNotes: FalsificationVerdictNote[] = [];

  if (scopedToTask) {
    const computedTaskCounts = { falsified: 0, unfalsified: 0, error: 0, missing: 0 };
    for (const entry of taskCases) {
      computedTaskCounts[entry.verdict] += 1;
    }
    const computedOtherCounts = {
      falsified: Math.max(0, counts.falsified - computedTaskCounts.falsified),
      unfalsified: Math.max(0, counts.unfalsified - computedTaskCounts.unfalsified),
      error: Math.max(0, counts.error - computedTaskCounts.error),
      missing: Math.max(0, counts.missing - computedTaskCounts.missing),
    };
    taskCounts = computedTaskCounts;
    otherCounts = computedOtherCounts;
    taskHeadline = STRINGS.checks.falsification.taskHeadline(computedTaskCounts);
    otherSummary = STRINGS.checks.falsification.otherTestsSummary(computedOtherCounts);
    taskVerdictNotes = VERDICT_NOTE_ORDER.filter(verdict => computedTaskCounts[verdict] > 0).map(
      verdict => ({
        verdict,
        label: STRINGS.checks.falsification.verdicts[verdict],
        explanation: STRINGS.checks.falsification.verdictExplanations[verdict],
      }),
    );
  }

  const toneCounts = taskCounts ?? counts;
  const tone: FalsificationTone =
    outcome === "error"
      ? "danger"
      : outcome === "declined"
        ? "warning"
        : toneCounts.falsified > 0 &&
            toneCounts.unfalsified === 0 &&
            toneCounts.error === 0 &&
            toneCounts.missing === 0
          ? "positive"
          : toneCounts.unfalsified > 0 || toneCounts.error > 0 || toneCounts.missing > 0
            ? "warning"
            : "neutral";
  const isProvisional = !options?.isLanded;
  const reason = falsification.reason?.trim() || null;

  const visibleTaskCases = scopedToTask ? taskCases.slice(0, MAX_INLINE_TASK_CASES) : [];
  const hiddenTaskCaseCount = scopedToTask ? Math.max(0, taskCases.length - visibleTaskCases.length) : 0;
  const taskCasesShowFile =
    scopedToTask && new Set(taskCases.map(entry => normalizeRepoPath(entry.file))).size > 1;
  const hasOtherTests =
    otherCounts !== null &&
    otherCounts.falsified + otherCounts.unfalsified + otherCounts.error + otherCounts.missing > 0;

  return {
    outcome,
    outcomeLabel: STRINGS.checks.falsification.outcomes[outcome],
    tone,
    reason,
    counts,
    countsSummary: formatFalsificationCounts(counts),
    finishedAt,
    isProvisional,
    provisionalLabel: isProvisional ? STRINGS.checks.falsification.provisionalLabel : null,
    scopedToTask,
    taskCounts,
    taskHeadline,
    taskCases,
    visibleTaskCases,
    hiddenTaskCaseCount,
    taskCasesShowFile,
    taskVerdictNotes,
    otherCounts,
    otherSummary,
    cases: caseViewModels,
    casesSummary:
      caseViewModels.length > 0
        ? scopedToTask && hasOtherTests
          ? STRINGS.checks.falsification.allCasesSummary(caseViewModels.length)
          : STRINGS.checks.falsification.casesSummary(caseViewModels.length)
        : null,
  };
}

export type ReviewVerdictTone = "quiet" | "warning" | "muted";

export type ReviewVerdictViewModel = {
  outcome: WorkItemReviewVerdict["outcome"];
  label: string;
  summary: string;
  tone: ReviewVerdictTone;
  notReviewedCode?: NotReviewedCode;
};

/**
 * Maps older stored English `not_reviewed` summaries (written before `code` existed)
 * to their machine-readable `NotReviewedCode`. Unknown summaries stay untouched.
 */
const LEGACY_NOT_REVIEWED_SUMMARY_TO_CODE: Readonly<Record<string, NotReviewedCode>> = {
  "no coordinator": "no_coordinator",
  "the coordinator session is unavailable": "coordinator_unavailable",
  "the coordinator was interrupted": "coordinator_interrupted",
  "the coordinator errored or could not start a turn": "coordinator_failed",
  "the coordinator review turn was interrupted": "review_interrupted",
  "the coordinator stopped reporting activity": "no_activity",
  "the coordinator gave no verdict after a reminder": "no_verdict",
};

export function resolveNotReviewedCode(
  verdict:
    | Pick<WorkItemReviewVerdict, "outcome" | "code" | "summary">
    | { outcome?: WorkItemReviewVerdict["outcome"]; code?: NotReviewedCode; summary?: string }
    | null
    | undefined,
): NotReviewedCode | null {
  if (!verdict) return null;
  if (verdict.outcome !== undefined && verdict.outcome !== "not_reviewed") return null;
  if (verdict.code) return verdict.code;
  const normalized = verdict.summary?.trim().replace(/\.$/, "").toLowerCase();
  if (!normalized) return null;
  return LEGACY_NOT_REVIEWED_SUMMARY_TO_CODE[normalized] ?? null;
}

export function formatNotReviewedReason(
  verdict:
    | Pick<WorkItemReviewVerdict, "outcome" | "code" | "summary">
    | { outcome?: WorkItemReviewVerdict["outcome"]; code?: NotReviewedCode; summary?: string }
    | null
    | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!verdict) return null;
  if (verdict.outcome !== undefined && verdict.outcome !== "not_reviewed") return null;
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  const code = resolveNotReviewedCode(verdict);
  if (code) {
    return strings.checks.review.notReviewedReasons[code];
  }
  const fallback = verdict.summary ? decodeBasicHtmlEntities(verdict.summary.trim()) : "";
  return fallback || null;
}

export function isReadyUnreviewed(
  item: Pick<WorkItem, "state" | "reviewVerdict"> | null | undefined,
): boolean {
  return item?.state === "ready" && item.reviewVerdict?.outcome === "not_reviewed";
}

export function isReviewStopped(
  item: Pick<WorkItem, "state"> & { reviewStopped?: true } | null | undefined,
): boolean {
  return item?.state === "reviewing" && Boolean(item.reviewStopped);
}

export function buildReviewVerdictViewModel(
  verdict: WorkItemReviewVerdict | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): ReviewVerdictViewModel | null {
  if (!verdict) return null;
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  const notReviewedCode =
    verdict.outcome === "not_reviewed" ? (resolveNotReviewedCode(verdict) ?? undefined) : undefined;
  const summary =
    verdict.outcome === "not_reviewed"
      ? (formatNotReviewedReason(verdict, strings) ?? decodeBasicHtmlEntities(verdict.summary.trim()))
      : decodeBasicHtmlEntities(verdict.summary.trim());
  if (!summary) return null;
  const tone: ReviewVerdictTone =
    verdict.outcome === "approved"
      ? "quiet"
      : verdict.outcome === "concern"
        ? "warning"
        : "muted";
  return {
    outcome: verdict.outcome,
    label: strings.checks.review.outcomes[verdict.outcome],
    summary,
    tone,
    ...(notReviewedCode ? { notReviewedCode } : {}),
  };
}

export function formatReworkCount(reworkCount: number | undefined): string | null {
  if (reworkCount === undefined || !Number.isFinite(reworkCount) || reworkCount <= 0) {
    return null;
  }
  return STRINGS.checks.review.reworkRounds(Math.floor(reworkCount));
}
