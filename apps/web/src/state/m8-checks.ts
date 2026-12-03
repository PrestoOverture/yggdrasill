import type {
  FalsificationCase,
  FalsificationSummary,
  WorkItem,
  WorkItemCandidateDiffFlags,
  WorkItemCheck,
  WorkItemCheckCounts,
  WorkItemCheckFailureKind,
  WorkItemCheckSetup,
  WorkItemHostCheck,
  WorkItemReviewVerdict,
} from "@ygg/protocol";
import type { LandConfirmationRequired } from "../api/m8-client.js";
import { STRINGS } from "../i18n/strings.js";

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

export type PendingLandConfirmation =
  | {
      kind: "unavailable";
      candidateSha: string;
      source: "local" | "server";
      originCandidateSha: string;
    }
  | {
      kind: "partial";
      candidateSha: string;
      skippedCount: number;
      diffFlags?: WorkItemCandidateDiffFlags;
      source: "local" | "server";
      originCandidateSha: string;
    }
  | {
      kind: "unreviewed";
      candidateSha: string;
      source: "local" | "server";
      originCandidateSha: string;
    };

export function getCheckOutcomeLabel(outcome: WorkItemCheck["outcome"]): string {
  return STRINGS.checks.outcomes[outcome];
}

export function formatCheckCounts(counts: WorkItemCheckCounts): string {
  return STRINGS.checks.countsSummary(counts);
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
      !workItem.hostCheckRunning &&
      workItem.checks.outcome === "partial",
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
): readonly ActiveDiffFlag[] {
  if (!diffFlags) return [];
  const flags: ActiveDiffFlag[] = [];
  if (diffFlags.existingTestsModified === true) {
    flags.push({
      key: "existingTestsModified",
      label: STRINGS.checks.diffFlags.existingTestsModified,
      tone: "warning",
    });
  } else if (diffFlags.testsChanged && diffFlags.existingTestsModified === false) {
    flags.push({
      key: "testsAdded",
      label: STRINGS.checks.diffFlags.testsAdded,
      tone: "neutral",
    });
  } else if (diffFlags.testsChanged) {
    flags.push({
      key: "testsChanged",
      label: STRINGS.checks.diffFlags.testsChanged,
      tone: "warning",
    });
  }
  if (diffFlags.testEntryPointsChanged) {
    flags.push({
      key: "testEntryPointsChanged",
      label: STRINGS.checks.diffFlags.testEntryPointsChanged,
      tone: "warning",
    });
  }
  if (diffFlags.dependencyFilesChanged) {
    flags.push({
      key: "dependencyFilesChanged",
      label: STRINGS.checks.diffFlags.dependencyFilesChanged,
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
): PendingLandConfirmation | null {
  if (checks?.outcome === "unavailable") {
    return {
      kind: "unavailable",
      candidateSha,
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  if (checks?.outcome === "partial") {
    if (hasPassedHostCheck(hostCheck, candidateSha)) {
      return null;
    }
    return {
      kind: "partial",
      candidateSha,
      skippedCount: checks.counts.skipped,
      ...(diffFlags ? { diffFlags } : {}),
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
): PendingLandConfirmation {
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

    return {
      kind: "partial",
      candidateSha: confirmation.candidateSha,
      skippedCount: confirmation.skippedCount,
      ...(diffFlags ? { diffFlags } : {}),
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
  if (pending.kind === "partial") {
    return { confirmPartialChecks: true };
  }
  if (pending.kind === "unreviewed") {
    return { confirmUnreviewed: true };
  }
  return { confirmChecksUnavailable: true };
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

  if (pending.kind === "partial" && hasPassedHostCheck(workItem.hostCheck, pending.candidateSha)) {
    return null;
  }

  if (
    pending.kind === "partial" &&
    workItem.candidateSha === pending.candidateSha &&
    workItem.diffFlags
  ) {
    return { ...pending, diffFlags: workItem.diffFlags };
  }

  return pending;
}

/**
 * Starts a Land click: opens local confirmation immediately for unavailable/partial checks
 * or unreviewed reviewing Tasks without hitting the server (unless a host check passed for
 * the same SHA), or sends Land and turns a 409 confirmation response into a confirmation
 * bound to the SHA from that response.
 */
export async function executeLandAttempt(params: {
  workItemId: string;
  candidateSha: string;
  checks: WorkItemCheck | undefined;
  diffFlags?: WorkItemCandidateDiffFlags;
  hostCheck?: WorkItemHostCheck;
  liveWorkItem?: WorkItem;
  onLand: LandTaskFn;
}): Promise<{ pendingConfirmation: PendingLandConfirmation | null }> {
  const effectiveHostCheck = params.hostCheck ?? params.liveWorkItem?.hostCheck;
  const initial = getInitialLandConfirmation(
    params.checks,
    params.candidateSha,
    params.diffFlags,
    effectiveHostCheck,
    params.liveWorkItem?.state,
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
  onLand: LandTaskFn;
}): Promise<{ pendingConfirmation: PendingLandConfirmation | null }> {
  const result = await params.onLand(
    params.workItemId,
    params.pending.candidateSha,
    buildConfirmLandOptions(params.pending),
  );
  if (result.status === "confirmation_required") {
    return {
      pendingConfirmation: getLandConfirmationFromResponse(
        result.confirmation,
        params.pending.candidateSha,
        params.liveWorkItem,
        params.fallbackDiffFlags,
      ),
    };
  }
  return { pendingConfirmation: null };
}

export type FalsificationTone = "positive" | "warning" | "danger" | "neutral";

export type FalsificationCaseViewModel = {
  key: string;
  file: string;
  name: string;
  caseName?: string;
  verdict: FalsificationCase["verdict"];
  verdictLabel: string;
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
  cases: readonly FalsificationCaseViewModel[];
  casesSummary: string | null;
};

export function formatFalsificationCounts(counts: FalsificationSummary["counts"]): string {
  return STRINGS.checks.falsification.countsSummary(counts);
}

export function buildFalsificationViewModel(
  falsification: FalsificationSummary | undefined,
  options?: { isLanded?: boolean },
): FalsificationViewModel | null {
  if (!falsification) return null;
  const { outcome, counts, finishedAt, cases } = falsification;
  const tone: FalsificationTone =
    outcome === "error"
      ? "danger"
      : outcome === "declined"
        ? "warning"
        : outcome === "skipped"
          ? "neutral"
          : counts.falsified > 0 && counts.unfalsified === 0 && counts.error === 0 && counts.missing === 0
            ? "positive"
            : counts.unfalsified > 0 || counts.error > 0 || counts.missing > 0
              ? "warning"
              : "neutral";
  const isProvisional = !options?.isLanded;
  const reason = falsification.reason?.trim() || null;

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
    cases: cases.map((entry, idx) => ({
      key: `${idx}:${entry.file}:${entry.name}:${entry.caseName ?? ""}`,
      file: entry.file,
      name: entry.name,
      ...(entry.caseName !== undefined ? { caseName: entry.caseName } : {}),
      verdict: entry.verdict,
      verdictLabel: STRINGS.checks.falsification.verdicts[entry.verdict],
    })),
    casesSummary:
      cases.length > 0 ? STRINGS.checks.falsification.casesSummary(cases.length) : null,
  };
}

export type ReviewVerdictTone = "quiet" | "warning" | "muted";

export type ReviewVerdictViewModel = {
  outcome: WorkItemReviewVerdict["outcome"];
  label: string;
  summary: string;
  tone: ReviewVerdictTone;
};

export function buildReviewVerdictViewModel(
  verdict: WorkItemReviewVerdict | undefined,
): ReviewVerdictViewModel | null {
  if (!verdict) return null;
  const summary = verdict.summary.trim();
  if (!summary) return null;
  const tone: ReviewVerdictTone =
    verdict.outcome === "approved"
      ? "quiet"
      : verdict.outcome === "concern"
        ? "warning"
        : "muted";
  return {
    outcome: verdict.outcome,
    label: STRINGS.checks.review.outcomes[verdict.outcome],
    summary,
    tone,
  };
}

export function formatReworkCount(reworkCount: number | undefined): string | null {
  if (reworkCount === undefined || !Number.isFinite(reworkCount) || reworkCount <= 0) {
    return null;
  }
  return STRINGS.checks.review.reworkRounds(Math.floor(reworkCount));
}
