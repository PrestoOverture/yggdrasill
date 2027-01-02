import {
  isCleanCheck,
  parseTaskAddress,
  type ConversationCard,
  type ConversationCardEntry,
  type ConversationEntry,
  type LandRefusalDetails,
  type SendConversationMessageRequest,
  type StopCoordinatorTurnResponse,
  type WorkItem,
} from "@ygg/protocol";
import { isCoordinatorChanged } from "./coordinator-confirm.js";
import { STRINGS, type StringsCatalog } from "../i18n/strings.js";
import type { ComposerAnchorChip } from "./m8-anchors.js";
import { hasPassedHostCheck } from "./m8-checks.js";
import {
  formatMergeRefusalReason,
  getActiveMergeRebuild,
  getActiveMergeRefusal,
  getLatestLandRefusedByWorkItem,
  getLatestTaskRebuildingByWorkItem,
  getWorkItemActions,
  type ActiveMergeRebuild,
  type ActiveMergeRefusal,
} from "./m8-tasks.js";

export {
  formatMergeRefusalReason,
  getActiveMergeRebuild,
  getActiveMergeRefusal,
  getLatestLandRefusedByWorkItem,
  getLatestTaskRebuildingByWorkItem,
  type ActiveMergeRebuild,
  type ActiveMergeRefusal,
};
import { formatSendError, type ConnectionStatus } from "./reconnect.js";

export type CardActionState =
  | {
      kind: "task_created";
      isSettled: boolean;
      canInspect: boolean;
    }
  | {
      kind: "task_routed";
      isSettled: boolean;
      canReassign: boolean;
      canReassignToCoordinator: boolean;
      reassignTargets: readonly WorkItem[];
    }
  | {
      kind: "task_rebuilding" | "acceptance_blocked";
      isSettled: true;
    }
  | {
      kind: "task_ready";
      isSettled: boolean;
      canLand: boolean;
      mergeFirst?: number;
      needsChecksUnavailableConfirm: boolean;
      needsPartialChecksConfirm: boolean;
      partialSkippedCount: number | null;
      canRebaseRetest: boolean;
      canRunHostCheck: boolean;
      hostCheckRunning: boolean;
      hostCheckPassedForCandidate: boolean;
      candidateSha: string;
      disabledReason: string | null;
    }
  | {
      kind: "task_failed";
      isSettled: boolean;
      canDiscard: boolean;
      isLandRefused: boolean;
      candidateSha: string | null;
      canInspectLand: boolean;
      /** A `land_refused` card whose Task merged afterwards: shown as settled history. */
      mergedLater?: boolean;
    }
  | {
      kind: "task_stalled";
      isSettled: boolean;
      canCancel: boolean;
    }
  | {
      kind: "task_base_behind";
      isSettled: boolean;
      canRebaseRetest: boolean;
      rebaseCandidateSha: string | null;
    }
  | {
      kind: "approval";
      isSettled: boolean;
      canResolve: boolean;
      allowTextReply: false;
    }
  | {
      kind: "question";
      isSettled: boolean;
      canAnswer: boolean;
    }
  | {
      kind: "task_worker_finished" | "task_landed";
      isSettled: true;
      canInspect: boolean;
    };

export const REASSIGN_COORDINATOR_VALUE = "__coordinator__";

export type ReassignRouteTarget =
  | { target: "coordinator" }
  | { targetWorkItemId: string };

export type ReassignOption =
  | {
      value: typeof REASSIGN_COORDINATOR_VALUE;
      kind: "coordinator";
      label: string;
    }
  | {
      value: string;
      kind: "task";
      workItem: WorkItem;
      label: string;
    };

export type ComposerDestinationChip =
  | {
      mode: "task";
      taskNumber: number;
      taskId?: string;
      taskTitle?: string;
      taskState?: WorkItem["state"];
      exists: boolean;
      warnsReadyReset: boolean;
      unavailable: boolean;
      label: string;
      warning: string | null;
    }
  | {
      mode: "coordinator";
      taskNumber: number;
      label: string;
    };

export type StopCoordinatorTurnResult =
  | {
      status: "stopped";
      turnId: string;
      notice: string;
      response: StopCoordinatorTurnResponse;
    }
  | {
      status: "already_stopped";
      turnId: string;
      notice: string;
    }
  | {
      status: "error";
      turnId: string;
      message: string;
    };

export const CLOSED_TASK_STATES: ReadonlySet<WorkItem["state"]> = new Set<WorkItem["state"]>([
  "failed",
  "landing",
  "landed",
  "cancelled",
  "discarded",
]);

export type ClosedTaskFallbackOffer = {
  taskNumber: number;
  taskTitle?: string;
  taskState?: WorkItem["state"];
  reason: string;
  text: string;
  source: "local" | "server_409";
};

export type ComposerSubmissionDecision =
  | { action: "point_to_approval"; pendingApprovalCardIds: readonly string[] }
  | { action: "offer_coordinator_for_closed_task"; offer: ClosedTaskFallbackOffer }
  | { action: "send" };

export type SendConversationMessageFn = (
  text: string,
  anchors: readonly ComposerAnchorChip[],
  options?: {
    route?: SendConversationMessageRequest["route"];
    intent?: SendConversationMessageRequest["intent"];
  },
) => Promise<void>;

export type ComposerSubmitResult =
  | { status: "coordinator_changed"; refusal: ChangedRefusal }
  | { status: "sent" }
  | { status: "point_to_approval"; pendingApprovalCardIds: readonly string[]; text: string }
  | { status: "offer_coordinator"; offer: ClosedTaskFallbackOffer }
  | { status: "coordinator_required" }
  | { status: "error"; message: string; canRetry?: boolean };

export type ComposerDraftState = {
  draft: string;
  routeOverride?: "coordinator" | null;
  sendError: string | null;
  sendErrorCanRetry?: boolean;
  coordinatorRequired?: boolean;
  pendingYesNudge: {
    pendingApprovalCardIds: readonly string[];
    text: string;
  } | null;
  pendingClosedTaskOffer: ClosedTaskFallbackOffer | null;
  /** The last send was refused because the coordinator's profile changed. */
  changedRefusal?: ChangedRefusal;
};

/** How the refused message was sent, so that confirming sends it the same way. */
export type ChangedRefusal = {
  text: string;
  route?: SendConversationMessageRequest["route"];
  bypassYesGuard: boolean;
};

export function canReassignRouteToCoordinator(
  card: Pick<Extract<ConversationCard, { kind: "task_routed" }>, "delivery" | "source">,
): boolean {
  return card.delivery === "queued" && card.source !== "coordinator";
}

export function getReassignOptions(
  card: Pick<
    Extract<ConversationCard, { kind: "task_routed" }>,
    "workItemId" | "delivery" | "source"
  >,
  workItemsById: ReadonlyMap<string, WorkItem>,
  options?: {
    formatTaskLabel?: (item: WorkItem) => string;
    strings?: StringsCatalog;
  },
): readonly ReassignOption[] {
  const strings = options?.strings ?? STRINGS;
  const formatTaskLabel =
    options?.formatTaskLabel ??
    ((item: WorkItem) => `${item.title} (${strings.legibility.shortNumber(item.number)})`);
  const list: ReassignOption[] = [];
  if (canReassignRouteToCoordinator(card)) {
    list.push({
      value: REASSIGN_COORDINATOR_VALUE,
      kind: "coordinator",
      label: strings.conversation.coordinatorLabel,
    });
  }
  for (const target of getReassignTargets(card.workItemId, workItemsById)) {
    list.push({
      value: target.id,
      kind: "task",
      workItem: target,
      label: formatTaskLabel(target),
    });
  }
  return list;
}

export function resolveReassignSelection(
  selectedValue: string,
  options: readonly ReassignOption[],
): string {
  if (options.some(option => option.value === selectedValue)) {
    return selectedValue;
  }
  return options[0]?.value ?? "";
}

export function toReassignRouteTarget(selectedValue: string): ReassignRouteTarget | null {
  if (!selectedValue) return null;
  if (selectedValue === REASSIGN_COORDINATOR_VALUE) {
    return { target: "coordinator" };
  }
  return { targetWorkItemId: selectedValue };
}

export function getReassignTargets(
  workItemId: string,
  workItemsById: ReadonlyMap<string, WorkItem>,
): readonly WorkItem[] {
  return [...workItemsById.values()]
    .filter(
      item =>
        item.id !== workItemId &&
        !item.hostCheckRunning &&
        ROUTABLE_REASSIGN_STATES.has(item.state),
    )
    .sort((a, b) => a.number - b.number);
}

const ROUTABLE_REASSIGN_STATES = new Set<WorkItem["state"]>([
  "queued",
  "working",
  "waiting",
  "reviewing",
  "ready",
  "interrupted",
]);

export const MAX_VISIBLE_CONFLICT_MARKER_FILES = 5;

export type ConflictMarkersFailure = {
  kind: "conflict_markers";
  tipSha: string;
  files: readonly string[];
};

export type ConflictMarkersSummary = {
  tipSha: string;
  totalCount: number;
  headline: string;
  visibleFiles: readonly string[];
  hiddenCount: number;
  overflowLabel: string | null;
};

export type ActiveConflictMarkersFailure = {
  entryId: string;
  detail: string;
  failure: ConflictMarkersFailure;
  summary: ConflictMarkersSummary;
};

export function isLandRefusedCard(
  card: ConversationCard,
): card is Extract<ConversationCard, { kind: "task_failed" }> & {
  failure: { kind: "land_refused"; candidateSha: string; refusal?: LandRefusalDetails };
} {
  return card.kind === "task_failed" && card.failure?.kind === "land_refused";
}

export function isConflictMarkersCard(
  card: ConversationCard,
): card is Extract<ConversationCard, { kind: "task_failed" }> & {
  failure: { kind: "conflict_markers"; tipSha: string; files: string[] };
} {
  return card.kind === "task_failed" && card.failure?.kind === "conflict_markers";
}

export function formatConflictMarkersFailure(
  failure: { tipSha: string; files: readonly string[] },
  maxVisible = MAX_VISIBLE_CONFLICT_MARKER_FILES,
): ConflictMarkersSummary {
  const limit = Math.max(0, Math.floor(maxVisible));
  const totalCount = failure.files.length;
  const visibleFiles = failure.files.slice(0, limit);
  const hiddenCount = Math.max(0, totalCount - visibleFiles.length);
  return {
    tipSha: failure.tipSha,
    totalCount,
    headline: STRINGS.cards.conflictMarkersSummary(totalCount),
    visibleFiles,
    hiddenCount,
    overflowLabel: hiddenCount > 0 ? STRINGS.cards.conflictMarkersOverflow(hiddenCount) : null,
  };
}

/**
 * Returns the active conflict-markers failure for a Task panel when the Task is currently
 * failed or interrupted and its newest outcome card is a conflict-markers `task_failed` card.
 */
export function getActiveConflictMarkersFailure(
  workItem: WorkItem,
  taskCards: readonly ConversationCardEntry[],
  maxVisible = MAX_VISIBLE_CONFLICT_MARKER_FILES,
): ActiveConflictMarkersFailure | null {
  if (workItem.state !== "failed" && workItem.state !== "interrupted") {
    return null;
  }
  const latestOutcomeId = getLatestOutcomeCardIdByWorkItem(taskCards).get(workItem.id);
  if (!latestOutcomeId) return null;
  const latestEntry = taskCards.find(entry => entry.id === latestOutcomeId);
  if (!latestEntry || !isConflictMarkersCard(latestEntry.card)) {
    return null;
  }
  return {
    entryId: latestEntry.id,
    detail: latestEntry.card.detail,
    failure: latestEntry.card.failure,
    summary: formatConflictMarkersFailure(latestEntry.card.failure, maxVisible),
  };
}

export type DeriveCardActionsOptions = {
  /**
   * Map of `workItemId -> latest task_ready card entry ID` (by highest `seq`).
   * Earlier `task_ready` cards for the same Task are treated as settled even when
   * the Task's candidateSha still matches (e.g. after a host-check result card).
   */
  latestReadyCardIdByWorkItem?: ReadonlyMap<string, string>;
  /**
   * Map of `workItemId -> latest outcome card entry ID` (by highest `seq`) across
   * `task_ready`, `task_landed`, and non-`land_refused` `task_failed` cards.
   * Earlier `task_failed` cards superseded by a later outcome card are settled.
   */
  latestOutcomeCardIdByWorkItem?: ReadonlyMap<string, string>;
  /**
   * Map of `workItemId -> latest base-behind/ready/landed card entry ID` (by highest `seq`).
   * Earlier `task_base_behind` cards superseded by a newer base-behind, ready, or landed card
   * stay settled and never revive after a later land.
   */
  latestBaseBehindCardIdByWorkItem?: ReadonlyMap<string, string>;
  /**
   * Map of `workItemId -> latest land_refused card` (by highest `seq`) so Ready cards
   * can display an active Merge refusal for the matching candidate SHA.
   */
  latestLandRefusedByWorkItem?: ReadonlyMap<string, ActiveMergeRefusal>;
  /**
   * Map of `workItemId -> latest active task_rebuilding card` (by highest `seq`) so
   * Ready cards can show why Merge started a rebuild instead of a generic not-ready note.
   */
  latestTaskRebuildingByWorkItem?: ReadonlyMap<string, ActiveMergeRebuild>;
  /**
   * Map of `workItemId -> seq of the latest task_landed card`, so an earlier `land_refused`
   * card for a Task that merged afterwards reads as settled ("Merged later").
   */
  latestLandedSeqByWorkItem?: ReadonlyMap<string, number>;
  /**
   * When rendered inside an already-open Task panel, the ID of that open Task so
   * cards for the same Task do not offer a redundant "Open Task" action.
   */
  openTaskId?: string | null;
};

/**
 * True when a card belongs to the same Task whose Thread panel is currently open,
 * so self-opening "Open Task" buttons and links are omitted.
 */
export function isSelfTaskCard(
  card: ConversationCard,
  openTaskId?: string | null,
): boolean {
  return Boolean(openTaskId && "workItemId" in card && card.workItemId === openTaskId);
}

/**
 * Finds the newest `task_ready` card entry ID (by highest `seq`) for each `workItemId`.
 */
export function getLatestReadyCardIdByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, string> {
  const latest = new Map<string, { id: string; seq: number }>();
  for (const entry of entries) {
    if (entry.kind !== "card" || entry.card.kind !== "task_ready") continue;
    const prev = latest.get(entry.card.workItemId);
    if (!prev || entry.seq > prev.seq) {
      latest.set(entry.card.workItemId, { id: entry.id, seq: entry.seq });
    }
  }
  return new Map([...latest.entries()].map(([workItemId, info]) => [workItemId, info.id]));
}

/**
 * Finds the newest outcome card entry ID (by highest `seq`) for each `workItemId`
 * among `task_ready`, `task_landed`, and non-`land_refused` `task_failed` cards.
 */
export function getLatestOutcomeCardIdByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, string> {
  const latest = new Map<string, { id: string; seq: number }>();
  for (const entry of entries) {
    if (entry.kind !== "card") continue;
    const { card } = entry;
    const isOutcome =
      card.kind === "task_ready" ||
      card.kind === "task_landed" ||
      (card.kind === "task_failed" && !isLandRefusedCard(card));
    if (!isOutcome) continue;
    const prev = latest.get(card.workItemId);
    if (!prev || entry.seq > prev.seq) {
      latest.set(card.workItemId, { id: entry.id, seq: entry.seq });
    }
  }
  return new Map([...latest.entries()].map(([workItemId, info]) => [workItemId, info.id]));
}

/**
 * Finds the newest `task_base_behind`, `task_ready`, or `task_landed` card entry ID
 * (by highest `seq`) for each `workItemId`.
 */
export function getLatestBaseBehindCardIdByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, string> {
  const latest = new Map<string, { id: string; seq: number }>();
  for (const entry of entries) {
    if (entry.kind !== "card") continue;
    const { card } = entry;
    if (
      card.kind !== "task_base_behind" &&
      card.kind !== "task_ready" &&
      card.kind !== "task_landed"
    ) {
      continue;
    }
    const prev = latest.get(card.workItemId);
    if (!prev || entry.seq > prev.seq) {
      latest.set(card.workItemId, { id: entry.id, seq: entry.seq });
    }
  }
  return new Map([...latest.entries()].map(([workItemId, info]) => [workItemId, info.id]));
}

/**
 * Computes all card superseding maps from a transcript or Task card list.
 */
export function deriveCardSupersedingMaps(
  entries: readonly ConversationEntry[],
): DeriveCardActionsOptions {
  return {
    latestReadyCardIdByWorkItem: getLatestReadyCardIdByWorkItem(entries),
    latestOutcomeCardIdByWorkItem: getLatestOutcomeCardIdByWorkItem(entries),
    latestBaseBehindCardIdByWorkItem: getLatestBaseBehindCardIdByWorkItem(entries),
    latestLandRefusedByWorkItem: getLatestLandRefusedByWorkItem(entries),
    latestTaskRebuildingByWorkItem: getLatestTaskRebuildingByWorkItem(entries),
    latestLandedSeqByWorkItem: getLatestLandedSeqByWorkItem(entries),
  };
}

/**
 * Finds the `seq` of the newest `task_landed` card for each `workItemId`.
 */
export function getLatestLandedSeqByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, number> {
  const latest = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== "card" || entry.card.kind !== "task_landed") continue;
    const prev = latest.get(entry.card.workItemId);
    if (prev === undefined || entry.seq > prev) latest.set(entry.card.workItemId, entry.seq);
  }
  return latest;
}

/**
 * Resolves the currently selected reassign target against the live eligible target list,
 * falling back to the first eligible target so an open select can never submit a stale ID.
 */
export function resolveReassignTargetId(
  selectedTargetId: string,
  reassignTargets: readonly WorkItem[],
): string {
  if (reassignTargets.some(target => target.id === selectedTargetId)) {
    return selectedTargetId;
  }
  return reassignTargets[0]?.id ?? "";
}

/**
 * Derives live card action availability using the current WorkItem state and evidence,
 * keeping settled or superseded historical cards inert.
 */
export function deriveCardActions(
  entry: ConversationCardEntry,
  workItemsById: ReadonlyMap<string, WorkItem>,
  options?: DeriveCardActionsOptions,
): CardActionState {
  const { card } = entry;

  switch (card.kind) {
    case "task_created":
      return {
        kind: "task_created",
        isSettled: false,
        canInspect:
          workItemsById.has(card.workItemId) && options?.openTaskId !== card.workItemId,
      };

    case "task_routed": {
      const reassignTargets = getReassignTargets(card.workItemId, workItemsById);
      const isQueued = card.delivery === "queued";
      const canReassignToCoordinator = canReassignRouteToCoordinator(card);
      return {
        kind: "task_routed",
        isSettled: !isQueued,
        canReassign: isQueued && (canReassignToCoordinator || reassignTargets.length > 0),
        canReassignToCoordinator,
        reassignTargets,
      };
    }

    case "task_ready": {
      const workItem = workItemsById.get(card.workItemId);
      const latestReadyCardId = options?.latestReadyCardIdByWorkItem?.get(card.workItemId);
      const supersededByNewerCard = Boolean(
        latestReadyCardId !== undefined && latestReadyCardId !== entry.id,
      );
      const candidateMatches = Boolean(
        !supersededByNewerCard &&
          workItem &&
          workItem.state === "ready" &&
          workItem.candidateSha === card.candidate.candidateSha,
      );
      const rebuildMatch = !candidateMatches
        ? getActiveMergeRebuild(workItem, undefined, {
            candidateSha: card.candidate.candidateSha,
            isLatestReadyCard: !supersededByNewerCard,
            latestTaskRebuildingByWorkItem: options?.latestTaskRebuildingByWorkItem,
          })
        : null;
      const hostCheckRunning = Boolean(candidateMatches && workItem?.hostCheckRunning);
      const waitingMerge = Boolean(workItem?.pendingMerge);
      let disabledReason: string | null = null;
      if (workItem?.pendingMerge && !supersededByNewerCard) {
        disabledReason = null; // the card says that it merges by itself
      } else if (!candidateMatches) {
        if (!workItem) {
          disabledReason = STRINGS.cards.taskUnavailableReason;
        } else if (rebuildMatch) {
          disabledReason = null;
        } else if (workItem.state === "landed") {
          disabledReason = STRINGS.cards.alreadyLandedReason;
        } else if (workItem.state === "landing") {
          disabledReason = STRINGS.cards.landingInProgressReason;
        } else if (workItem.state === "ready") {
          disabledReason =
            workItem.candidateSha === card.candidate.candidateSha && supersededByNewerCard
              ? STRINGS.cards.supersededCardReason
              : STRINGS.cards.supersededReason;
        } else {
          disabledReason = STRINGS.cards.notReadyReason;
        }
      } else if (hostCheckRunning) {
        disabledReason = STRINGS.cards.hostCheckRunningReason;
      } else if (workItem?.mergeFirst !== undefined) {
        disabledReason = STRINGS.chain.mergeFirst(workItem.mergeFirst);
      }
      const mergeFirst = candidateMatches ? workItem?.mergeFirst : undefined;
      const baseBehind =
        candidateMatches && !waitingMerge && mergeFirst === undefined && workItem?.state === "ready"
          ? (workItem.baseBehindBy ?? 0)
          : 0;
      const liveHostCheck = candidateMatches
        ? (workItem?.hostCheck ?? card.candidate.hostCheck)
        : undefined;
      const hostCheckPassedForCandidate =
        candidateMatches && hasPassedHostCheck(liveHostCheck, card.candidate.candidateSha);
      const cleanCheck = isCleanCheck(card.candidate.checks);
      const isPartialChecks =
        candidateMatches &&
        !hostCheckRunning &&
        card.candidate.checks.outcome === "partial" &&
        !cleanCheck &&
        !hostCheckPassedForCandidate;
      const canRunHostCheck = Boolean(
        candidateMatches &&
          !waitingMerge &&
          !hostCheckRunning &&
          card.candidate.checks.outcome === "partial" &&
          !cleanCheck &&
          workItem?.state === "ready" &&
          workItem.checks.outcome === "partial" &&
          !isCleanCheck(workItem.checks),
      );

      return {
        kind: "task_ready",
        isSettled: !candidateMatches,
        canLand: candidateMatches && !hostCheckRunning && !waitingMerge && mergeFirst === undefined,
        ...(mergeFirst !== undefined ? { mergeFirst } : {}),
        needsChecksUnavailableConfirm:
          candidateMatches && !hostCheckRunning && card.candidate.checks.outcome === "unavailable",
        needsPartialChecksConfirm: isPartialChecks,
        partialSkippedCount:
          isPartialChecks && card.candidate.checks.outcome === "partial"
            ? card.candidate.checks.counts.skipped
            : null,
        canRebaseRetest: candidateMatches && !hostCheckRunning && baseBehind > 0,
        canRunHostCheck,
        hostCheckRunning,
        hostCheckPassedForCandidate,
        candidateSha: card.candidate.candidateSha,
        disabledReason,
      };
    }

    case "task_failed": {
      const workItem = workItemsById.get(card.workItemId);
      if (card.failure?.kind === "land_refused") {
        const landedSeq = options?.latestLandedSeqByWorkItem?.get(card.workItemId);
        const mergedLater =
          workItem?.state === "landed" || (landedSeq !== undefined && landedSeq > entry.seq);
        const stillRelevant = Boolean(
          !mergedLater &&
            workItem &&
            (workItem.state === "ready" || workItem.state === "reviewing") &&
            workItem.candidateSha === card.failure.candidateSha,
        );
        return {
          kind: "task_failed",
          isSettled: !stillRelevant,
          canDiscard: false,
          isLandRefused: true,
          candidateSha: card.failure.candidateSha,
          canInspectLand: !mergedLater && workItemsById.has(card.workItemId),
          ...(mergedLater ? { mergedLater: true } : {}),
        };
      }
      const latestOutcomeCardId = options?.latestOutcomeCardIdByWorkItem?.get(card.workItemId);
      const supersededByNewerCard = Boolean(
        latestOutcomeCardId !== undefined && latestOutcomeCardId !== entry.id,
      );
      const isCurrentFailure = Boolean(
        !supersededByNewerCard && workItem && workItem.state === "failed",
      );
      const canDiscard = Boolean(
        isCurrentFailure && workItem && getWorkItemActions(workItem).canDiscard,
      );
      return {
        kind: "task_failed",
        isSettled: !isCurrentFailure,
        canDiscard,
        isLandRefused: false,
        candidateSha: null,
        canInspectLand: false,
      };
    }

    case "task_stalled": {
      const cleared = card.clearedAt !== undefined;
      const workItem = workItemsById.get(card.workItemId);
      const canCancel = !cleared && Boolean(workItem && getWorkItemActions(workItem).canCancel);
      const stillActive =
        !cleared &&
        Boolean(card.reason === "ready_overdue" ? workItem?.state === "ready" : canCancel);
      return {
        kind: "task_stalled",
        isSettled: !stillActive,
        canCancel,
      };
    }

    case "task_base_behind": {
      const workItem = workItemsById.get(card.workItemId);
      const latestBaseBehindCardId = options?.latestBaseBehindCardIdByWorkItem?.get(
        card.workItemId,
      );
      const supersededByNewerCard = Boolean(
        latestBaseBehindCardId !== undefined && latestBaseBehindCardId !== entry.id,
      );
      const canRebaseRetest = Boolean(
        !supersededByNewerCard &&
          workItem &&
          workItem.state === "ready" &&
          !workItem.pendingMerge &&
          !workItem.hostCheckRunning &&
          (workItem.baseBehindBy ?? 0) > 0,
      );
      return {
        kind: "task_base_behind",
        isSettled: !canRebaseRetest,
        canRebaseRetest,
        rebaseCandidateSha:
          canRebaseRetest && workItem?.state === "ready" ? workItem.candidateSha : null,
      };
    }

    case "approval": {
      const isSettled = card.resolution !== null;
      return {
        kind: "approval",
        isSettled,
        canResolve: !isSettled && card.options.length > 0,
        allowTextReply: false,
      };
    }

    case "question": {
      const isSettled = card.resolution !== null;
      return {
        kind: "question",
        isSettled,
        canAnswer: !isSettled,
      };
    }

    case "acceptance_blocked":
    case "task_rebuilding":
      return { kind: card.kind, isSettled: true };

    case "task_worker_finished":
      return {
        kind: "task_worker_finished",
        isSettled: true,
        canInspect:
          workItemsById.has(card.workItemId) && options?.openTaskId !== card.workItemId,
      };

    case "task_landed":
      return {
        kind: "task_landed",
        isSettled: true,
        canInspect:
          workItemsById.has(card.workItemId) && options?.openTaskId !== card.workItemId,
      };

    default: {
      const _exhaustive: never = card;
      return _exhaustive;
    }
  }
}

/**
 * Coordinator questions (cards without a workItemId) that end with
 * `resolution.status === "cancelled"` were superseded by a person composer message.
 */
export function isSupersededCoordinatorQuestion(
  card: Extract<ConversationCard, { kind: "question" }>,
): boolean {
  return card.resolution?.status === "cancelled" && !card.workItemId;
}

export function getQuestionResolutionLabel(
  card: Extract<ConversationCard, { kind: "question" }>,
): string | null {
  if (!card.resolution) return null;
  if (card.resolution.status === "answered") return STRINGS.cards.questionAnswered;
  return isSupersededCoordinatorQuestion(card)
    ? STRINGS.cards.questionSuperseded
    : STRINGS.cards.questionCancelled;
}

/**
 * Returns IDs of unresolved approval cards in transcript sequence order.
 */
export function getPendingApprovalCardIds(entries: readonly ConversationEntry[]): string[] {
  return entries
    .filter(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" &&
        entry.card.kind === "approval" &&
        entry.card.resolution === null,
    )
    .sort((a, b) => a.seq - b.seq)
    .map(entry => entry.id);
}

const AFFIRMATIVE_REPLIES = new Set([
  "yes",
  "y",
  "yeah",
  "yep",
  "yup",
  "ok",
  "okay",
  "sure",
  "approve",
  "approved",
  "allow",
  "go ahead",
  "confirm",
  "accept",
  "lgtm",
  "proceed",
  "do it",
  "是",
  "好",
  "好的",
  "同意",
  "允许",
  "确认",
  "批准",
  "可以",
  "行",
  "通过",
]);

/**
 * Detects short affirmative replies that look like an attempt to grant a permission via chat.
 */
export function isAffirmativeApprovalText(text: string): boolean {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[\s.!?,。！？~]+$/gu, "")
    .replace(/\s+/gu, " ");
  if (!normalized) return false;
  return AFFIRMATIVE_REPLIES.has(normalized);
}

/**
 * Extracts a leading `#n` Task address using the shared `@ygg/protocol` parser so the web
 * composer and server always agree: only a leading `#n` routes; mid-sentence `#n` is prose.
 */
export function extractExplicitTaskNumber(text: string): number | null {
  return parseTaskAddress(text);
}

/**
 * Derives the destination chip shown above the composer textarea when the draft starts with `#n`.
 * Returns `null` when the draft does not start with a Task address (including mid-sentence `#n`).
 */
export function deriveComposerDestinationChip(params: {
  draft: string;
  workItems: readonly WorkItem[];
  routeOverride?: "coordinator" | null;
  strings?: StringsCatalog;
}): ComposerDestinationChip | null {
  const { draft, workItems, routeOverride = null, strings = STRINGS } = params;
  const taskNumber = parseTaskAddress(draft);
  if (taskNumber === null) return null;

  if (routeOverride === "coordinator") {
    return {
      mode: "coordinator",
      taskNumber,
      label: `${strings.legibility.routedPrefix} ${strings.conversation.coordinatorLabel}`,
    };
  }

  const target = workItems.find(item => item.number === taskNumber);
  if (!target) {
    return {
      mode: "task",
      taskNumber,
      exists: false,
      warnsReadyReset: false,
      unavailable: false,
      label: `${strings.legibility.routedPrefix} #${taskNumber}`,
      warning: strings.conversation.destinationTaskNotFoundNote,
    };
  }

  const warnsReadyReset = target.state === "ready" || target.state === "reviewing";
  const unavailable = isTaskClosedForMessages(target) || Boolean(target.hostCheckRunning);
  return {
    mode: "task",
    taskNumber,
    taskId: target.id,
    taskTitle: target.title,
    taskState: target.state,
    exists: true,
    warnsReadyReset,
    unavailable,
    label: `${strings.legibility.routedPrefix} #${taskNumber} · ${target.title}`,
    warning: warnsReadyReset ? strings.conversation.destinationReadyResetWarning : null,
  };
}

/**
 * Updates the composer draft and clears coordinator route override once the draft
 * no longer starts with a `#n` Task address.
 */
export function updateComposerDraft(
  state: ComposerDraftState,
  nextDraft: string,
): ComposerDraftState {
  const stillAddressed = parseTaskAddress(nextDraft) !== null;
  return {
    ...state,
    draft: nextDraft,
    routeOverride: stillAddressed ? (state.routeOverride ?? null) : null,
    pendingYesNudge: null,
    pendingClosedTaskOffer: null,
  };
}

export function setComposerRouteOverride(
  state: ComposerDraftState,
  override: "coordinator" | null,
): ComposerDraftState {
  return {
    ...state,
    routeOverride: override,
    sendError: null,
    sendErrorCanRetry: false,
    pendingClosedTaskOffer: null,
  };
}

export function formatStopCoordinatorResult(
  response: StopCoordinatorTurnResponse,
  strings: StringsCatalog = STRINGS,
): string {
  return strings.conversation.stoppedSummary(
    response.workingTaskNumbers,
    response.runningAcceptanceChecks,
  );
}

export type ActiveStopNotice = {
  turnId: string;
  notice: string;
  /** Highest conversation entry seq observed when Stop was requested. */
  atSeq: number;
  /** True when the turn had already ended before Stop reached the server. */
  alreadyStopped?: boolean;
};

export function getMaxEntrySeq(entries: readonly ConversationEntry[]): number {
  let max = 0;
  for (const entry of entries) {
    if (entry.seq > max) max = entry.seq;
  }
  return max;
}

/**
 * True when a user message after `afterSeq` (that was not itself stopped) has received
 * a non-failure coordinator reply after it.
 */
export function hasAnsweredLaterUserMessage(
  entries: readonly ConversationEntry[],
  afterSeq: number,
): boolean {
  let earliestLaterUserSeq: number | null = null;
  for (const entry of entries) {
    if (entry.kind !== "message") continue;
    if (
      entry.message.role === "user" &&
      entry.seq > afterSeq &&
      !entry.message.stopped
    ) {
      if (earliestLaterUserSeq === null || entry.seq < earliestLaterUserSeq) {
        earliestLaterUserSeq = entry.seq;
      }
    }
  }
  if (earliestLaterUserSeq === null) return false;
  return entries.some(
    entry =>
      entry.kind === "message" &&
      entry.message.role === "coordinator" &&
      entry.seq > earliestLaterUserSeq &&
      !entry.message.failure &&
      (entry.message.status === "complete" || entry.message.status === "streaming"),
  );
}

/**
 * Resolves whether the post-Stop notice should still be shown. Clears automatically when
 * a newer coordinator turn is running, when a later message of the person has been answered,
 * or (for a stopped turn) when a new complete coordinator reply arrives after the stop.
 */
export function resolveVisibleStopNotice(
  state: ActiveStopNotice | null,
  params: {
    activeTurnId: string | null;
    entries: readonly ConversationEntry[];
  },
): string | null {
  if (!state) return null;
  if (params.activeTurnId && params.activeTurnId !== state.turnId) return null;
  if (hasAnsweredLaterUserMessage(params.entries, state.atSeq)) return null;
  if (
    !state.alreadyStopped &&
    params.entries.some(
      entry =>
        entry.kind === "message" &&
        entry.message.role === "coordinator" &&
        entry.seq > state.atSeq &&
        !entry.message.failure &&
        entry.message.status === "complete",
    )
  ) {
    return null;
  }
  return state.notice;
}

export async function executeStopCoordinatorTurn(params: {
  turnId: string;
  onStopTurn: (turnId: string) => Promise<StopCoordinatorTurnResponse>;
  /** Called at once: the Stop button goes with the turn. */
  focusComposer?: () => void;
  strings?: StringsCatalog;
}): Promise<StopCoordinatorTurnResult> {
  const { turnId, onStopTurn, focusComposer, strings = STRINGS } = params;
  focusComposer?.();
  try {
    const response = await onStopTurn(turnId);
    return {
      status: "stopped",
      turnId,
      notice: formatStopCoordinatorResult(response, strings),
      response,
    };
  } catch (err) {
    if (getErrorStatus(err) === 409) {
      return {
        status: "already_stopped",
        turnId,
        notice: strings.conversation.alreadyStoppedNotice,
      };
    }
    const message =
      err instanceof Error && err.message.trim().length > 0
        ? err.message.trim()
        : strings.conversation.stopFailedGeneric;
    return {
      status: "error",
      turnId,
      message,
    };
  }
}

/**
 * Returns true when a WorkItem is in a state that cannot accept new messages.
 */
export function isTaskClosedForMessages(item: WorkItem): boolean {
  return CLOSED_TASK_STATES.has(item.state);
}

/**
 * Guards composer submissions before sending:
 * 1. If `workItems` is supplied and `text` contains an explicit `#n` matching a Task that cannot
 *    accept messages (`failed`, `landing`, `landed`, `cancelled`, `discarded`), offers sending
 *    the exact text to the coordinator instead of hitting the Task route.
 * 2. Otherwise, when a permission card is unresolved and the message is a standalone affirmative
 *    reply, points the person to the pending approval card(s) instead of silently sending.
 */
export function evaluateComposerSubmission(
  text: string,
  entries: readonly ConversationEntry[],
  workItems?: readonly WorkItem[],
): ComposerSubmissionDecision {
  if (workItems && workItems.length > 0) {
    const taskNumber = extractExplicitTaskNumber(text);
    if (taskNumber !== null) {
      const target = workItems.find(item => item.number === taskNumber);
      if (target && isTaskClosedForMessages(target)) {
        return {
          action: "offer_coordinator_for_closed_task",
          offer: {
            taskNumber: target.number,
            taskTitle: target.title,
            taskState: target.state,
            reason: STRINGS.conversation.closedTaskReason(target.number, target.state),
            text,
            source: "local",
          },
        };
      }
      return { action: "send" };
    }
  }

  if (!isAffirmativeApprovalText(text)) {
    return { action: "send" };
  }
  const pendingApprovalCardIds = getPendingApprovalCardIds(entries);
  if (pendingApprovalCardIds.length === 0) {
    return { action: "send" };
  }
  return {
    action: "point_to_approval",
    pendingApprovalCardIds,
  };
}

function getErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function getErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Returns true when the server rejected a message with HTTP 409 `coordinator_required`.
 */
export function isCoordinatorRequiredError(error: unknown): boolean {
  return getErrorStatus(error) === 409 && getErrorCode(error) === "coordinator_required";
}

/**
 * Converts a 409 rejection from an implicit `#n` conversation send (e.g. a Task that is stopping
 * or blocked on worktree recovery) into the same coordinator-fallback offer.
 */
export function buildClosedTaskOfferFromError(
  error: unknown,
  text: string,
  workItems: readonly WorkItem[],
  route?: SendConversationMessageRequest["route"],
): ClosedTaskFallbackOffer | null {
  if (route === "coordinator") return null;
  if (getErrorStatus(error) !== 409) return null;

  const taskNumber = extractExplicitTaskNumber(text);
  if (taskNumber === null) return null;

  const message =
    error instanceof Error && error.message.trim().length > 0
      ? error.message.trim()
      : STRINGS.conversation.closedTaskGenericReason(taskNumber);
  const target = workItems.find(item => item.number === taskNumber);

  return {
    taskNumber,
    ...(target ? { taskTitle: target.title, taskState: target.state } : {}),
    reason: message,
    text,
    source: "server_409",
  };
}

/**
 * Orchestrates a conversation composer submission:
 * - Pre-checks explicit `#n` references to closed Tasks without calling the server.
 * - Pre-checks standalone affirmative replies while approvals are pending.
 * - Sends via `onSendMessage` and converts a 409 Task rejection into the same coordinator offer.
 * - When `route: "coordinator"` is explicitly requested, sends verbatim to the coordinator.
 */
export async function executeComposerSubmit(params: {
  text: string;
  entries: readonly ConversationEntry[];
  workItems: readonly WorkItem[];
  anchors: readonly ComposerAnchorChip[];
  bypassYesGuard?: boolean;
  route?: SendConversationMessageRequest["route"];
  connectionStatus?: ConnectionStatus;
  onSendMessage: SendConversationMessageFn;
}): Promise<ComposerSubmitResult> {
  const {
    text,
    entries,
    workItems,
    anchors,
    bypassYesGuard = false,
    route,
    connectionStatus,
    onSendMessage,
  } = params;

  if (route !== "coordinator") {
    const decision = evaluateComposerSubmission(text, entries, workItems);
    if (decision.action === "offer_coordinator_for_closed_task") {
      return { status: "offer_coordinator", offer: decision.offer };
    }
    if (decision.action === "point_to_approval" && !bypassYesGuard) {
      return {
        status: "point_to_approval",
        pendingApprovalCardIds: decision.pendingApprovalCardIds,
        text,
      };
    }
  }

  try {
    await onSendMessage(text, anchors, route ? { route } : undefined);
    return { status: "sent" };
  } catch (err) {
    if (isCoordinatorChanged(err)) {
      return { status: "coordinator_changed", refusal: { text, bypassYesGuard, ...(route && { route }) } };
    }
    if (isCoordinatorRequiredError(err)) {
      return { status: "coordinator_required" };
    }
    const offer = buildClosedTaskOfferFromError(err, text, workItems, route);
    if (offer) {
      return { status: "offer_coordinator", offer };
    }
    if (route !== "coordinator" && getErrorStatus(err) === 404) {
      const taskNumber = parseTaskAddress(text);
      if (taskNumber !== null) {
        return {
          status: "error",
          message: STRINGS.conversation.taskNotFoundError(taskNumber),
          canRetry: false,
        };
      }
    }
    const formatted = formatSendError(err, connectionStatus);
    return {
      status: "error",
      message: formatted.message,
      ...(formatted.canRetry ? {} : { canRetry: false }),
    };
  }
}

export function applyComposerSubmitResult(
  previous: ComposerDraftState,
  result: ComposerSubmitResult,
): ComposerDraftState {
  // Each result replaces what the last refusal offered.
  const { changedRefusal: _refusal, ...state } = previous;
  switch (result.status) {
    case "coordinator_changed":
      return {
        ...state,
        sendError: null,
        sendErrorCanRetry: false,
        pendingYesNudge: null,
        pendingClosedTaskOffer: null,
        changedRefusal: result.refusal,
      };
    case "sent":
      return {
        draft: "",
        routeOverride: null,
        sendError: null,
        sendErrorCanRetry: false,
        coordinatorRequired: false,
        pendingYesNudge: null,
        pendingClosedTaskOffer: null,
      };
    case "offer_coordinator":
      return {
        ...state,
        sendError: null,
        sendErrorCanRetry: false,
        pendingYesNudge: null,
        pendingClosedTaskOffer: result.offer,
      };
    case "coordinator_required":
      return {
        ...state,
        sendError: null,
        sendErrorCanRetry: false,
        coordinatorRequired: true,
        pendingYesNudge: null,
        pendingClosedTaskOffer: null,
      };
    case "point_to_approval":
      return {
        ...state,
        sendError: null,
        sendErrorCanRetry: false,
        pendingClosedTaskOffer: null,
        pendingYesNudge: {
          pendingApprovalCardIds: result.pendingApprovalCardIds,
          text: result.text,
        },
      };
    case "error":
      return {
        ...state,
        sendError: result.message,
        sendErrorCanRetry: result.canRetry ?? true,
        pendingClosedTaskOffer: null,
      };
  }
}

export function keepEditingClosedTaskOffer(state: ComposerDraftState): ComposerDraftState {
  return {
    ...state,
    sendError: null,
    pendingClosedTaskOffer: null,
  };
}
