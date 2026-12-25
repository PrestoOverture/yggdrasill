import type { MergeFallback, PendingMerge, WorkItem } from "@ygg/protocol";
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

/** One line why the earlier click did not merge; null when the person took it back and knows why. */
export function mergeFallbackText(
  fallback: MergeFallback | null | undefined,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!fallback || fallback.code === "taken_back") return null;
  return strings.mergeWait.fallback(strings.mergeWait.reasons[fallback.code]);
}
