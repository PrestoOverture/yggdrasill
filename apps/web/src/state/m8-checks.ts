import type {
  WorkItem,
  WorkItemCandidateDiffFlags,
  WorkItemCheck,
  WorkItemCheckCounts,
  WorkItemCheckFailureKind,
} from "@ygg/protocol";
import type { LandConfirmationRequired } from "../api/m8-client.js";
import { STRINGS } from "../i18n/strings.js";

export type ActiveDiffFlag = {
  key: keyof WorkItemCandidateDiffFlags;
  label: string;
};

export type FailedCheckInfo = {
  outcome: "failed" | "timed_out" | "error";
  failureKind?: WorkItemCheckFailureKind;
  counts?: WorkItemCheckCounts;
};

export type LandConfirmOptions = {
  confirmChecksUnavailable?: true;
  confirmPartialChecks?: true;
};

export type LandActionResult =
  | { status: "accepted" }
  | { status: "confirmation_required"; confirmation: LandConfirmationRequired };

export type LandTaskFn = (
  taskId: string,
  candidateSha: string,
  confirm?: LandConfirmOptions,
) => Promise<LandActionResult>;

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

export function getWorkItemDiffFlags(
  workItem: WorkItem | undefined,
): WorkItemCandidateDiffFlags | undefined {
  if (!workItem) return undefined;
  if (workItem.state === "ready" || workItem.state === "landing" || workItem.state === "landed") {
    return workItem.diffFlags;
  }
  return undefined;
}

export function getActiveDiffFlags(
  diffFlags: WorkItemCandidateDiffFlags | undefined,
): readonly ActiveDiffFlag[] {
  if (!diffFlags) return [];
  const flags: ActiveDiffFlag[] = [];
  if (diffFlags.testsChanged) {
    flags.push({ key: "testsChanged", label: STRINGS.checks.diffFlags.testsChanged });
  }
  if (diffFlags.testEntryPointsChanged) {
    flags.push({
      key: "testEntryPointsChanged",
      label: STRINGS.checks.diffFlags.testEntryPointsChanged,
    });
  }
  if (diffFlags.dependencyFilesChanged) {
    flags.push({
      key: "dependencyFilesChanged",
      label: STRINGS.checks.diffFlags.dependencyFilesChanged,
    });
  }
  return flags;
}

export function getInitialLandConfirmation(
  checks: WorkItemCheck | undefined,
  candidateSha: string,
  diffFlags?: WorkItemCandidateDiffFlags,
): PendingLandConfirmation | null {
  if (!checks) return null;
  if (checks.outcome === "unavailable") {
    return {
      kind: "unavailable",
      candidateSha,
      source: "local",
      originCandidateSha: candidateSha,
    };
  }
  if (checks.outcome === "partial") {
    return {
      kind: "partial",
      candidateSha,
      skippedCount: checks.counts.skipped,
      ...(diffFlags ? { diffFlags } : {}),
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
      (liveWorkItem.state === "ready" ||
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
  return { confirmChecksUnavailable: true };
}

/**
 * Validates that an open Land confirmation still applies to the current ready Task
 * and enriches partial confirmations with live diffFlags when the SHA matches.
 */
export function resolveVisibleLandConfirmation(
  pending: PendingLandConfirmation | null,
  workItem: WorkItem | undefined,
  cardCandidateSha?: string,
): PendingLandConfirmation | null {
  if (!pending || !workItem || workItem.state !== "ready") {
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
 * without hitting the server, or sends Land and turns a 409 confirmation response into a
 * confirmation bound to the SHA from that response.
 */
export async function executeLandAttempt(params: {
  workItemId: string;
  candidateSha: string;
  checks: WorkItemCheck | undefined;
  diffFlags?: WorkItemCandidateDiffFlags;
  liveWorkItem?: WorkItem;
  onLand: LandTaskFn;
}): Promise<{ pendingConfirmation: PendingLandConfirmation | null }> {
  const initial = getInitialLandConfirmation(params.checks, params.candidateSha, params.diffFlags);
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
