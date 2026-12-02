import type {
  ConversationCardEntry,
  ConversationEntry,
  WorkItem,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { getWorkItemActions } from "./m8-tasks.js";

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
      reassignTargets: readonly WorkItem[];
    }
  | {
      kind: "task_ready";
      isSettled: boolean;
      canLand: boolean;
      needsChecksUnavailableConfirm: boolean;
      needsPartialChecksConfirm: boolean;
      partialSkippedCount: number | null;
      canRebaseRetest: boolean;
      candidateSha: string;
      disabledReason: string | null;
    }
  | {
      kind: "task_failed";
      isSettled: boolean;
      canDiscard: boolean;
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

export type ComposerSubmissionDecision =
  | { action: "point_to_approval"; pendingApprovalCardIds: readonly string[] }
  | { action: "send" };

const ROUTABLE_REASSIGN_STATES = new Set<WorkItem["state"]>([
  "queued",
  "working",
  "waiting",
  "ready",
  "interrupted",
]);

/**
 * Derives live card action availability using the current WorkItem state and evidence,
 * keeping settled or superseded historical cards inert.
 */
export function deriveCardActions(
  entry: ConversationCardEntry,
  workItemsById: ReadonlyMap<string, WorkItem>,
): CardActionState {
  const { card } = entry;

  switch (card.kind) {
    case "task_created":
      return {
        kind: "task_created",
        isSettled: false,
        canInspect: workItemsById.has(card.workItemId),
      };

    case "task_routed": {
      const reassignTargets = [...workItemsById.values()]
        .filter(item => item.id !== card.workItemId && ROUTABLE_REASSIGN_STATES.has(item.state))
        .sort((a, b) => a.number - b.number);
      const isQueued = card.delivery === "queued";
      return {
        kind: "task_routed",
        isSettled: !isQueued,
        canReassign: isQueued && reassignTargets.length > 0,
        reassignTargets,
      };
    }

    case "task_ready": {
      const workItem = workItemsById.get(card.workItemId);
      const candidateMatches = Boolean(
        workItem &&
          workItem.state === "ready" &&
          workItem.candidateSha === card.candidate.candidateSha,
      );
      let disabledReason: string | null = null;
      if (!candidateMatches) {
        if (!workItem) {
          disabledReason = STRINGS.cards.taskUnavailableReason;
        } else if (workItem.state === "ready") {
          disabledReason = STRINGS.cards.supersededReason;
        } else if (workItem.state === "landed") {
          disabledReason = STRINGS.cards.alreadyLandedReason;
        } else if (workItem.state === "landing") {
          disabledReason = STRINGS.cards.landingInProgressReason;
        } else {
          disabledReason = STRINGS.cards.notReadyReason;
        }
      }
      const baseBehind =
        candidateMatches && workItem?.state === "ready" ? (workItem.baseBehindBy ?? 0) : 0;
      const isPartialChecks = candidateMatches && card.candidate.checks.outcome === "partial";

      return {
        kind: "task_ready",
        isSettled: !candidateMatches,
        canLand: candidateMatches,
        needsChecksUnavailableConfirm:
          candidateMatches && card.candidate.checks.outcome === "unavailable",
        needsPartialChecksConfirm: isPartialChecks,
        partialSkippedCount:
          isPartialChecks && card.candidate.checks.outcome === "partial"
            ? card.candidate.checks.counts.skipped
            : null,
        canRebaseRetest: candidateMatches && baseBehind > 0,
        candidateSha: card.candidate.candidateSha,
        disabledReason,
      };
    }

    case "task_failed": {
      const workItem = workItemsById.get(card.workItemId);
      const canDiscard = Boolean(workItem && getWorkItemActions(workItem).canDiscard);
      return {
        kind: "task_failed",
        isSettled: !canDiscard && workItem?.state !== "failed",
        canDiscard,
      };
    }

    case "task_stalled": {
      const cleared = card.clearedAt !== undefined;
      const workItem = workItemsById.get(card.workItemId);
      const canCancel = !cleared && Boolean(workItem && getWorkItemActions(workItem).canCancel);
      return {
        kind: "task_stalled",
        isSettled: cleared || !canCancel,
        canCancel,
      };
    }

    case "task_base_behind": {
      const workItem = workItemsById.get(card.workItemId);
      const canRebaseRetest = Boolean(
        workItem && workItem.state === "ready" && (workItem.baseBehindBy ?? 0) > 0,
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

    case "task_worker_finished":
      return {
        kind: "task_worker_finished",
        isSettled: true,
        canInspect: workItemsById.has(card.workItemId),
      };

    case "task_landed":
      return {
        kind: "task_landed",
        isSettled: true,
        canInspect: workItemsById.has(card.workItemId),
      };

    default: {
      const _exhaustive: never = card;
      return _exhaustive;
    }
  }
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
 * Guards against granting tool approvals by typing "yes" in the composer:
 * when a permission card is unresolved and the message is an affirmative reply,
 * points the person to the pending approval card(s) instead of silently sending.
 */
export function evaluateComposerSubmission(
  text: string,
  entries: readonly ConversationEntry[],
): ComposerSubmissionDecision {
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
