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

/**
 * The person took the click back while the rebuild runs on: nobody changes anything, and Merge returns at Ready.
 * The server drops the code once the checks fail or the Task gets a message.
 */
export function isCheckedAgain(item: WorkItem | null | undefined): boolean {
  return item?.mergeFallback?.code === "taken_back" &&
    (item.state === "reviewing" || (item.state === "working" && item.phase !== "worker" && item.phase !== "repairing"));
}

/** One line why the earlier click did not merge; null when the person took it back and knows why. */
export function mergeFallbackText(
  fallback: MergeFallback | null | undefined,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!fallback || fallback.code === "taken_back") return null;
  return strings.mergeWait.fallback(strings.mergeWait.reasons[fallback.code]);
}
