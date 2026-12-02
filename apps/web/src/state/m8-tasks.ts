import type { AgentEvent, ConversationCardEntry, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatShortSha } from "./board.js";

export type TaskSidebarGroupKey = "needs_you" | "working" | "ready" | "done";

export type TaskSidebarGroups = {
  needsYou: readonly WorkItem[];
  working: readonly WorkItem[];
  ready: readonly WorkItem[];
  done: readonly WorkItem[];
  attentionCount: number;
  activeCount: number;
  readyCount: number;
};

export type WorkItemStatusTone =
  | "warning"
  | "danger"
  | "active"
  | "positive"
  | "neutral"
  | "muted";

export type WorkItemStatusMeta = {
  label: string;
  tone: WorkItemStatusTone;
  sublabel?: string;
};

export type WorkItemActionState = {
  canMessage: boolean;
  clearsCandidateOnMessage: boolean;
  canCancel: boolean;
  canDiscard: boolean;
  canLand: boolean;
  landCandidateSha: string | null;
  needsChecksUnavailableConfirm: boolean;
  needsPartialChecksConfirm: boolean;
  partialSkippedCount: number | null;
  canRebaseRetest: boolean;
  rebaseCandidateSha: string | null;
};

export type WorkItemHeaderBase = {
  kind: "candidate" | "dispatch";
  sha: string;
  shortSha: string;
  label: string;
};

/**
 * Resolves the base commit SHA shown in the Task panel header:
 * the candidate's targetSha when a candidate exists, otherwise the dispatch baseSha.
 */
export function getWorkItemHeaderBase(item: WorkItem): WorkItemHeaderBase | null {
  if (item.candidateSha && item.targetSha) {
    return {
      kind: "candidate",
      sha: item.targetSha,
      shortSha: formatShortSha(item.targetSha),
      label: STRINGS.task.candidateBaseLabel,
    };
  }
  if (item.baseSha) {
    return {
      kind: "dispatch",
      sha: item.baseSha,
      shortSha: formatShortSha(item.baseSha),
      label: STRINGS.task.dispatchBaseLabel,
    };
  }
  return null;
}

/**
 * Classifies a WorkItem into one of the four M8 sidebar groups.
 */
export function classifyWorkItemGroup(item: WorkItem): TaskSidebarGroupKey {
  switch (item.state) {
    case "waiting":
      if (
        item.wait.reason === "approval" ||
        item.wait.reason === "input" ||
        item.wait.owner.kind === "user"
      ) {
        return "needs_you";
      }
      return "working";
    case "failed":
    case "interrupted":
      return "needs_you";
    case "queued":
    case "working":
    case "landing":
      return "working";
    case "ready":
      return "ready";
    case "landed":
    case "cancelled":
    case "discarded":
      return "done";
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

function needsYouPriority(item: WorkItem): number {
  if (item.state === "waiting") {
    if (item.wait.reason === "approval") return 0;
    if (item.wait.reason === "input") return 1;
    return 4;
  }
  if (item.state === "failed") return 2;
  if (item.state === "interrupted") return 3;
  return 5;
}

function workingPriority(item: WorkItem): number {
  switch (item.state) {
    case "landing":
      return 0;
    case "working":
      return 1;
    case "queued":
      return 2;
    case "waiting":
      return 3;
    default:
      return 4;
  }
}

/**
 * Groups and orders WorkItems for the sidebar task list.
 */
export function groupWorkItemsForSidebar(items: readonly WorkItem[]): TaskSidebarGroups {
  const needsYou: WorkItem[] = [];
  const working: WorkItem[] = [];
  const ready: WorkItem[] = [];
  const done: WorkItem[] = [];

  for (const item of items) {
    switch (classifyWorkItemGroup(item)) {
      case "needs_you":
        needsYou.push(item);
        break;
      case "working":
        working.push(item);
        break;
      case "ready":
        ready.push(item);
        break;
      case "done":
        done.push(item);
        break;
    }
  }

  needsYou.sort((a, b) => needsYouPriority(a) - needsYouPriority(b) || a.number - b.number);
  working.sort((a, b) => workingPriority(a) - workingPriority(b) || a.number - b.number);
  ready.sort((a, b) => a.number - b.number);
  done.sort((a, b) => b.number - a.number);

  return {
    needsYou,
    working,
    ready,
    done,
    attentionCount: needsYou.length,
    activeCount: working.length,
    readyCount: ready.length,
  };
}

/**
 * Derives human-readable status label, visual tone, and optional sublabel for a WorkItem.
 */
export function getWorkItemStatusMeta(item: WorkItem): WorkItemStatusMeta {
  switch (item.state) {
    case "queued":
      return { label: "Queued", tone: "neutral" };
    case "working":
      return { label: "Working", tone: "active" };
    case "waiting": {
      const reasonLabel =
        item.wait.reason === "approval"
          ? "Needs approval"
          : item.wait.reason === "input"
            ? "Needs input"
            : "Waiting on task";
      return {
        label: reasonLabel,
        tone: item.wait.reason === "dependency" && item.wait.owner.kind !== "user" ? "neutral" : "warning",
        sublabel: item.wait.detail,
      };
    }
    case "ready": {
      const behind = item.baseBehindBy ?? 0;
      const sublabel =
        behind > 0
          ? `Base behind (${behind})`
          : item.checks.outcome === "unavailable"
            ? STRINGS.cards.checksUnavailable
            : item.checks.outcome === "partial"
              ? STRINGS.checks.partialSublabel(item.checks.counts.skipped)
              : undefined;
      return {
        label: "Ready",
        tone: item.checks.outcome === "partial" ? "warning" : "positive",
        ...(sublabel !== undefined ? { sublabel } : {}),
      };
    }
    case "landing":
      return { label: "Landing", tone: "active" };
    case "landed":
      return { label: "Landed", tone: "positive" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "interrupted":
      return { label: "Interrupted", tone: "warning" };
    case "cancelled":
      return { label: "Cancelled", tone: "muted" };
    case "discarded":
      return { label: "Discarded", tone: "muted" };
  }
}

/**
 * Computes available actions for a WorkItem based strictly on its current state and evidence.
 */
export function getWorkItemActions(item: WorkItem): WorkItemActionState {
  const isReady = item.state === "ready";
  const behind = isReady ? (item.baseBehindBy ?? 0) : 0;

  return {
    canMessage:
      item.state === "queued" ||
      item.state === "working" ||
      item.state === "waiting" ||
      item.state === "ready" ||
      item.state === "interrupted",
    clearsCandidateOnMessage: isReady,
    canCancel:
      item.state === "queued" ||
      item.state === "working" ||
      item.state === "waiting" ||
      item.state === "interrupted",
    canDiscard:
      item.state === "queued" ||
      item.state === "ready" ||
      item.state === "failed" ||
      item.state === "interrupted" ||
      item.state === "cancelled",
    canLand: isReady,
    landCandidateSha: isReady ? item.candidateSha : null,
    needsChecksUnavailableConfirm: isReady && item.checks.outcome === "unavailable",
    needsPartialChecksConfirm: isReady && item.checks.outcome === "partial",
    partialSkippedCount:
      isReady && item.checks.outcome === "partial" ? item.checks.counts.skipped : null,
    canRebaseRetest: isReady && behind > 0,
    rebaseCandidateSha: isReady && behind > 0 ? item.candidateSha : null,
  };
}

/**
 * Filters raw worker session events for Task Thread rendering:
 * omits duplicate `user_message` events (already shown via durable WorkItemMessages)
 * and omits `approval_request` / `approval_resolved` events whose `requestId` already
 * appears as a unified M8 approval card on the Task.
 */
export function filterWorkerSessionEventsForTaskThread(
  events: readonly AgentEvent[],
  taskCards: readonly ConversationCardEntry[],
): readonly AgentEvent[] {
  const cardRequestIds = new Set<string>();
  for (const entry of taskCards) {
    if (entry.card.kind === "approval") {
      cardRequestIds.add(entry.card.requestId);
    }
  }

  return events.filter(event => {
    if (event.kind === "user_message") return false;
    if (
      (event.kind === "approval_request" || event.kind === "approval_resolved") &&
      cardRequestIds.has(event.requestId)
    ) {
      return false;
    }
    return true;
  });
}
