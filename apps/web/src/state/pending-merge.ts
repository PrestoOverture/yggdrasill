import type { ConversationCard, ConversationCardEntry, MergeFallback, PendingMerge, WorkItem } from "@ygg/protocol";
import { STRINGS, type StringsCatalog } from "../i18n/strings.js";

// A Merge click the server remembers: the Task merges by itself once its rebuild passes.

export function isMergeWaiting(item: Pick<WorkItem, "pendingMerge"> | null | undefined): boolean {
  return Boolean(item?.pendingMerge);
}

export function waitingMergeText(pending: PendingMerge, strings: StringsCatalog = STRINGS): string {
  return pending.afterTaskNumber === undefined
    ? strings.mergeWait.line
    : strings.mergeWait.lineAfter(pending.afterTaskNumber);
}

/**
 * The person took the click back while the rebuild runs on: nobody changes anything, and Merge returns at Ready.
 * The server drops the code once the checks fail or the Task gets a message.
 */
export function isCheckedAgain(item: WorkItem | null | undefined): boolean {
  return item?.mergeFallback?.code === "taken_back" &&
    (item.state === "reviewing" || (item.state === "working" && item.phase !== "worker" && item.phase !== "repairing"));
}

export type MergeFallbackItemContext =
  | WorkItem
  | {
      state: WorkItem["state"];
      readyAt?: string;
      candidateSha?: string;
      checks?: WorkItem["checks"];
      mergeFallback?: MergeFallback;
    };

/**
 * True when a `conflict` fallback belongs to an earlier candidate that has since been repaired
 * and replaced by a newer Ready candidate.
 */
export function isConflictFallbackResolved(
  item: MergeFallbackItemContext | null | undefined,
  fallback: MergeFallback | null | undefined = item?.mergeFallback,
): boolean {
  if (!item || !fallback || fallback.code !== "conflict") return false;
  if (item.state !== "ready") return false;
  const fallbackMs = Date.parse(fallback.at);
  const candidateIso =
    item.readyAt ??
    (item.checks && item.checks.outcome !== "unavailable" ? item.checks.finishedAt : undefined);
  if (candidateIso !== undefined) {
    const candidateMs = Date.parse(candidateIso);
    if (Number.isFinite(fallbackMs) && Number.isFinite(candidateMs)) {
      return candidateMs >= fallbackMs;
    }
  }
  return Boolean(item.candidateSha);
}

/**
 * True while a Task whose clicked Merge met a conflict is actively repairing or re-checking
 * before reaching Ready again.
 */
export function isActiveMergeConflictRepair(
  item: Pick<WorkItem, "state" | "mergeFallback"> | null | undefined,
): boolean {
  if (!item || item.mergeFallback?.code !== "conflict") return false;
  return item.state === "queued" || item.state === "working" || item.state === "reviewing";
}

export type ConflictRepairDisplay = {
  fromClickedMerge: boolean;
  otherTaskNumber: number | null;
  label: string;
};

/**
 * Identifies the landed Task on the same target branch that a clicked Merge conflicted with,
 * only when the available Task / card data points unambiguously to one Task.
 */
export function findConflictingLandedTaskNumber(params: {
  item: WorkItem;
  allWorkItems?: readonly WorkItem[];
  lifecycleCards?: readonly ConversationCard[];
  lifecycleEntries?: readonly ConversationCardEntry[];
}): number | null {
  const { item, allWorkItems = [], lifecycleCards, lifecycleEntries } = params;
  if (item.mergeFallback?.code !== "conflict" || allWorkItems.length === 0) return null;
  const conflictMs = Date.parse(item.mergeFallback.at);
  if (!Number.isFinite(conflictMs)) return null;

  const createdMs = Date.parse(item.createdAt);
  const workStartedMs = item.workStartedAt ? Date.parse(item.workStartedAt) : NaN;

  // Prefer the latest Ready before the conflict; never let a restarted repair workStartedAt hide it.
  let lastReadyMs = NaN;
  const considerReadyMs = (candidateMs: number) => {
    if (
      Number.isFinite(candidateMs) &&
      candidateMs <= conflictMs &&
      (!Number.isFinite(lastReadyMs) || candidateMs > lastReadyMs)
    ) {
      lastReadyMs = candidateMs;
    }
  };

  if (item.readyAt) {
    considerReadyMs(Date.parse(item.readyAt));
  }
  if (lifecycleEntries) {
    for (const entry of lifecycleEntries) {
      if (entry.card.kind === "task_ready" && entry.card.workItemId === item.id) {
        const finishedIso =
          entry.card.candidate.checks.outcome !== "unavailable"
            ? entry.card.candidate.checks.finishedAt
            : undefined;
        const finishedMs = finishedIso ? Date.parse(finishedIso) : NaN;
        const entryMs = Date.parse(entry.createdAt);
        considerReadyMs(Number.isFinite(finishedMs) ? finishedMs : entryMs);
      }
    }
  }
  if (lifecycleCards) {
    for (const card of lifecycleCards) {
      if (card.kind === "task_ready" && card.workItemId === item.id) {
        // Card objects do not carry createdAt, so use candidate check finish time when present.
        const finishedIso =
          card.candidate.checks.outcome !== "unavailable"
            ? card.candidate.checks.finishedAt
            : undefined;
        const finishedMs = finishedIso ? Date.parse(finishedIso) : NaN;
        considerReadyMs(finishedMs);
      }
    }
  }

  // Only use workStartedAt as a fallback start when it precedes the conflict.
  // Once repair starts after Ready, the server resets workStartedAt to the repair turn (>= conflictMs).
  const preConflictStartMs =
    Number.isFinite(workStartedMs) && workStartedMs < conflictMs
      ? workStartedMs
      : createdMs;
  const sinceMs = Number.isFinite(lastReadyMs) ? lastReadyMs : preConflictStartMs;

  const overlappingSet = new Set(item.overlappingWorkItemIds);

  const landedOnBranch = allWorkItems.filter(
    (other): other is Extract<WorkItem, { state: "landed" }> =>
      other.id !== item.id &&
      other.state === "landed" &&
      other.targetBranch === item.targetBranch,
  );

  const inWindow = (startMs: number) =>
    Number.isFinite(startMs)
      ? landedOnBranch.filter(other => {
          const landedMs = Date.parse(other.landedAt);
          return Number.isFinite(landedMs) && landedMs >= startMs && landedMs <= conflictMs + 5_000;
        })
      : [];

  if (overlappingSet.size > 0) {
    const overlappingInWindow = inWindow(sinceMs).filter(other => overlappingSet.has(other.id));
    if (overlappingInWindow.length === 1) return overlappingInWindow[0]!.number;
    const overlappingSinceCreate = inWindow(createdMs).filter(other => overlappingSet.has(other.id));
    if (overlappingSinceCreate.length === 1) return overlappingSinceCreate[0]!.number;
  }

  const windowMatches = inWindow(sinceMs);
  if (windowMatches.length === 1) return windowMatches[0]!.number;
  // Multiple Tasks landed between the last Ready and the conflict without a unique overlap: stay generic.
  if (windowMatches.length > 1) return null;

  if (Number.isFinite(createdMs) && (!Number.isFinite(sinceMs) || createdMs < sinceMs)) {
    const createdMatches = inWindow(createdMs);
    if (createdMatches.length === 1) return createdMatches[0]!.number;
  }

  return null;
}

/**
 * Derives the active conflict-repair label for a Task whose clicked Merge met a conflict
 * and is still being repaired / re-checked / reviewed before reaching Ready again.
 */
export function resolveConflictRepair(params: {
  item: WorkItem | null | undefined;
  allWorkItems?: readonly WorkItem[];
  lifecycleCards?: readonly ConversationCard[];
  lifecycleEntries?: readonly ConversationCardEntry[];
  strings?: StringsCatalog;
}): ConflictRepairDisplay | null {
  const { item, allWorkItems, lifecycleCards, lifecycleEntries, strings = STRINGS } = params;
  if (!item || !isActiveMergeConflictRepair(item)) return null;
  const otherTaskNumber = findConflictingLandedTaskNumber({
    item,
    allWorkItems,
    lifecycleCards,
    lifecycleEntries,
  });
  return {
    fromClickedMerge: true,
    otherTaskNumber,
    label:
      otherTaskNumber !== null
        ? strings.mergeWait.fittingToTask(otherTaskNumber)
        : strings.mergeWait.resolvingConflict,
  };
}

export type MergeFallbackNotice = {
  kind: "fallback" | "repair_click_again" | "conflict_resolved";
  code: MergeFallback["code"];
  text: string;
};

/**
 * Resolves the person-facing note for a `mergeFallback`:
 * - `conflict` on a newer Ready candidate: calm line that the conflict is solved and Merge needs one more click.
 * - `conflict` while repair is running and already named in the status: calm non-duplicate line that Merge needs another click.
 * - `taken_back`: null.
 * - otherwise: standard one-line fallback reason.
 */
export function resolveMergeFallbackNotice(
  fallback: MergeFallback | null | undefined,
  options?: {
    item?: MergeFallbackItemContext | null;
    inConflictRepair?: boolean;
    strings?: StringsCatalog;
  },
): MergeFallbackNotice | null {
  if (!fallback || fallback.code === "taken_back") return null;
  const strings = options?.strings ?? STRINGS;
  if (isConflictFallbackResolved(options?.item, fallback)) {
    return {
      kind: "conflict_resolved",
      code: fallback.code,
      text: strings.mergeWait.conflictResolved,
    };
  }
  if (
    fallback.code === "conflict" &&
    (options?.inConflictRepair ||
      (options?.item && isActiveMergeConflictRepair(options.item as WorkItem)))
  ) {
    return {
      kind: "repair_click_again",
      code: fallback.code,
      text: strings.mergeWait.clickAgainAfterRepair,
    };
  }
  return {
    kind: "fallback",
    code: fallback.code,
    text: strings.mergeWait.fallback(strings.mergeWait.reasons[fallback.code]),
  };
}

/** One line why the earlier click did not merge; null when the person took it back and knows why. */
export function mergeFallbackText(
  fallback: MergeFallback | null | undefined,
  strings: StringsCatalog = STRINGS,
  options?: { item?: MergeFallbackItemContext | null; inConflictRepair?: boolean },
): string | null {
  return resolveMergeFallbackNotice(fallback, { ...options, strings })?.text ?? null;
}
