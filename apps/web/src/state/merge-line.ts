import type {
  DependencyWait,
  LandLineRequest,
  LandLineResponse,
  MergeLine,
  MergeLineResult,
  TaskCandidateRef,
  WorkItem,
} from "@ygg/protocol";
import { getStrings, STRINGS, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { formatMergeRefusalReason } from "./m8-tasks.js";
import { isCheckedAgain } from "./pending-merge.js";

export type LandLineFn = (
  taskId: string,
  candidates: LandLineRequest["candidates"],
) => Promise<LandLineResponse>;

export type MergeLineEnabled = Extract<MergeLine, { enabled: true }>;
export type MergeLineDisabled = Extract<MergeLine, { enabled: false }>;
export type MergeLineCandidate = MergeLineEnabled["candidates"][number];

export type BuildsOnDisplay = {
  taskNumber: number;
  workItemId?: string;
  candidateSha?: string;
};

export type FormattedMergeLineStop = {
  title: string;
  mergedText: string;
  stoppedText: string;
  restHint: string;
  fullText: string;
};

function resolveStrings(localeOrStrings?: UiLocale | StringsCatalog): StringsCatalog {
  return typeof localeOrStrings === "string"
    ? getStrings(localeOrStrings)
    : (localeOrStrings ?? STRINGS);
}

/**
 * Localized waiting text from a machine-readable `wait.dependency`.
 * Never reads the English `wait.detail`.
 */
export function formatDependencyWait(
  dependency: DependencyWait,
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings = resolveStrings(localeOrStrings);
  return strings.chain.dependencyWait[dependency.code](dependency.taskNumber);
}

/**
 * Resolves localized dependency-wait text for a waiting Task.
 * Prefers `wait.blocker` (terminal failure/cancel/discard), then `wait.dependency`
 * (never exposing English `wait.detail` when a structured code exists).
 */
export function getWorkItemDependencyWaitText(
  item: WorkItem,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (item.state !== "waiting" || item.wait.reason !== "dependency") return null;
  const strings = resolveStrings(localeOrStrings);
  if (item.wait.blocker) {
    return strings.task.blockedByPrerequisite(
      item.wait.blocker.taskNumber,
      item.wait.blocker.state,
    );
  }
  if (item.wait.dependency) {
    return formatDependencyWait(item.wait.dependency, strings);
  }
  return null;
}

/**
 * Returns the lower Task to show as "On top of #n" ONLY while `mergeFirst` is set.
 * `buildsOn` stays on the Task for history after the lower one merges and must not be shown then.
 */
export function getTaskBuildsOnDisplay(
  item: { buildsOn?: TaskCandidateRef; mergeFirst?: number } | null | undefined,
): BuildsOnDisplay | null {
  if (!item || item.mergeFirst === undefined) return null;
  if (item.buildsOn) {
    return {
      taskNumber: item.buildsOn.taskNumber,
      workItemId: item.buildsOn.workItemId,
      candidateSha: item.buildsOn.candidateSha,
    };
  }
  return { taskNumber: item.mergeFirst };
}

type LineParticipant = {
  id?: string;
  workItemId?: string;
  state?: WorkItem["state"];
  buildsOn?: TaskCandidateRef;
  mergeFirst?: number;
};

/**
 * Returns true when no other active Ready/Landing Task in `items` builds directly on `workItemId`.
 * Used so the line's Merge button (and disabled reason) only appears on the top Task of the line.
 */
export function isTopOfReadyLine(
  workItemId: string,
  items: readonly LineParticipant[] | undefined,
): boolean {
  if (!items || items.length === 0) return true;
  for (const other of items) {
    const otherId = other.id ?? other.workItemId;
    if (!otherId || otherId === workItemId) continue;
    if (other.state !== undefined && other.state !== "ready" && other.state !== "landing") {
      continue;
    }
    if (other.mergeFirst !== undefined && other.buildsOn?.workItemId === workItemId) {
      return false;
    }
  }
  return true;
}

/**
 * Formats the line button label ("Merge #2 to #5" / "合并 #2 到 #5").
 */
export function formatMergeLineButtonLabel(
  mergeLine: MergeLineEnabled,
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings = resolveStrings(localeOrStrings);
  const first = mergeLine.candidates[0]!.taskNumber;
  const last = mergeLine.candidates[mergeLine.candidates.length - 1]!.taskNumber;
  return strings.chain.mergeLineButton(first, last);
}

/**
 * Formats why a line cannot be merged in one click, always naming the blocking Task.
 */
export function formatMergeLineDisabledReason(
  mergeLine: MergeLineDisabled,
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings = resolveStrings(localeOrStrings);
  return strings.chain.disabled[mergeLine.code](mergeLine.taskNumber);
}

export type ActiveLineMerge = {
  readonly taskIds: readonly string[];
};

export type LineMergeProgress = {
  current: number | null;
  total: number | null;
  label: string;
};

/**
 * True when a disabled `mergeLine` reason (`code: "busy"`) is only reporting that a Task in the
 * line is currently merging (`state === "landing"`), so the UI should never show "can't merge"
 * mid-merge.
 */
export function isMergeLineDisabledBecauseMerging(
  disabledMergeLine: MergeLineDisabled | null | undefined,
  workItems: readonly WorkItem[] | undefined,
): boolean {
  if (!disabledMergeLine || disabledMergeLine.code !== "busy" || !workItems) return false;
  return workItems.some(
    item => item.number === disabledMergeLine.taskNumber && item.state === "landing",
  );
}

/**
 * Resolves live progress while a clicked line is being merged:
 * - When the client knows the clicked line (`activeLineMerge`), reports exact progress
 *   ("Merging in order, 3 of 5" / "正在按顺序合并，第 3 / 5 项") from the Tasks that have
 *   landed since the click plus the one currently landing.
 * - When the client only sees a Task in the line `landing` (e.g. after reload or from
 *   another tab), says only what is certain ("Merging in order" / "正在按顺序合并").
 * - Returns `null` when the line is not currently being merged.
 */
export function resolveLineMergeProgress(params: {
  lineItemIds: readonly string[];
  allWorkItems?: readonly WorkItem[];
  activeLineMerge?: ActiveLineMerge | null;
  inFlight?: boolean;
  anyLanding?: boolean;
  disabledMergeLine?: MergeLineDisabled | null;
  localeOrStrings?: UiLocale | StringsCatalog;
}): LineMergeProgress | null {
  const {
    lineItemIds,
    allWorkItems,
    activeLineMerge = null,
    inFlight = false,
    anyLanding = false,
    disabledMergeLine = null,
    localeOrStrings,
  } = params;
  const strings = resolveStrings(localeOrStrings);

  if (activeLineMerge && activeLineMerge.taskIds.length >= 2) {
    const lineIdSet = new Set(lineItemIds);
    const overlapsLine = activeLineMerge.taskIds.some(id => lineIdSet.has(id));
    if (overlapsLine) {
      const byId = allWorkItems
        ? new Map(allWorkItems.map(item => [item.id, item] as const))
        : null;
      const anyTaskInMergeLanding =
        anyLanding ||
        (byId !== null &&
          activeLineMerge.taskIds.some(id => byId.get(id)?.state === "landing"));
      const hasStoppedResult =
        !inFlight &&
        !anyTaskInMergeLanding &&
        byId !== null &&
        activeLineMerge.taskIds.some(id => Boolean(byId.get(id)?.mergeLineResult?.stopped));
      if ((inFlight || anyTaskInMergeLanding) && !hasStoppedResult) {
        let mergedCount = 0;
        if (byId) {
          for (const id of activeLineMerge.taskIds) {
            if (byId.get(id)?.state === "landed") mergedCount += 1;
          }
        } else {
          const firstRemainingIdx = activeLineMerge.taskIds.findIndex(id => lineIdSet.has(id));
          mergedCount = firstRemainingIdx > 0 ? firstRemainingIdx : 0;
        }
        const total = activeLineMerge.taskIds.length;
        const current = Math.min(mergedCount + 1, total);
        return {
          current,
          total,
          label: strings.chain.mergingInOrderProgress(current, total),
        };
      }
    }
  }

  if (anyLanding || isMergeLineDisabledBecauseMerging(disabledMergeLine, allWorkItems)) {
    return {
      current: null,
      total: null,
      label: strings.chain.mergingInOrder,
    };
  }

  return null;
}

/**
 * Formats a stopped line merge result: what merged, why the next Task stopped, and what remains.
 * Returns null when the result has no `stopped` entry.
 */
export function formatMergeLineStopNotice(
  result: MergeLineResult | null | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): FormattedMergeLineStop | null {
  if (!result?.stopped) return null;
  const strings = resolveStrings(localeOrStrings);
  const { merged, stopped } = result;
  const mergedNumbers = merged.map(entry => entry.taskNumber);
  const mergedText =
    mergedNumbers.length > 0
      ? strings.chain.stop.mergedSome(mergedNumbers)
      : strings.chain.stop.mergedNone;

  let stopReason: string;
  if (stopped.code === "land_refused") {
    if (stopped.refusal) {
      stopReason = formatMergeRefusalReason(
        { refusal: stopped.refusal, reason: stopped.reason },
        strings,
      );
    } else {
      stopReason = stopped.reason.trim() || strings.chain.stop.reasons.land_refused_fallback;
    }
  } else {
    stopReason = strings.chain.stop.reasons[stopped.code];
  }

  const stoppedText = strings.chain.stop.stoppedAt(stopped.taskNumber, stopReason);
  const restHint = strings.chain.stop.restReady;
  return {
    title: strings.chain.stop.title,
    mergedText,
    stoppedText,
    restHint,
    fullText: `${mergedText} ${stoppedText} ${restHint}`,
  };
}

/**
 * Builds the exact ordered `{ workItemId, candidateSha }` payload for POST /tasks/:taskId/land-line.
 */
export function buildLandLinePayload(
  candidates: readonly Pick<MergeLineCandidate, "workItemId" | "candidateSha">[],
): LandLineRequest {
  return {
    candidates: candidates.map(({ workItemId, candidateSha }) => ({
      workItemId,
      candidateSha,
    })),
  };
}

export function areMergeLineCandidatesSame(
  a: readonly { workItemId: string; candidateSha: string }[],
  b: readonly { workItemId: string; candidateSha: string }[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]!.workItemId !== b[i]!.workItemId || a[i]!.candidateSha !== b[i]!.candidateSha) {
      return false;
    }
  }
  return true;
}

/**
 * Keeps an open merge-line preview list bound strictly to the exact candidates that were opened.
 * If a lower Task changes (so `liveMergeLine` disappears, disables, or has different SHAs),
 * returns `null` so the list closes immediately and clicking merges nothing.
 */
export function resolveOpenMergeLineCandidates(
  openedSnapshot: readonly { workItemId: string; candidateSha: string }[] | null,
  liveMergeLine: MergeLine | undefined,
): readonly MergeLineCandidate[] | null {
  if (!openedSnapshot || !liveMergeLine || !liveMergeLine.enabled) return null;
  if (!areMergeLineCandidatesSame(openedSnapshot, liveMergeLine.candidates)) return null;
  return liveMergeLine.candidates;
}

/**
 * Formats the Ready bar / Board rail line header title
 * (e.g. "3 Tasks, merged in order" / "3 个任务，按顺序合并").
 */
export function formatReadyLineTitle(
  count: number,
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings = resolveStrings(localeOrStrings);
  return strings.chain.readyLineTitle(count);
}

export type ReadyLineMeta = {
  id: string;
  number: number;
  buildsOnWorkItemId?: string;
  mergeFirst?: number;
};

export type ReadyLineGroup<T> =
  | { kind: "single"; item: T }
  | { kind: "line"; items: readonly T[]; lowestItem: T; topItem: T };

/**
 * Groups Ready entries that actively stack on each other (`mergeFirst` set and prerequisite
 * present in `items`) into ordered bottom-to-top line groups. Entries without another line
 * member in `items` remain `{ kind: "single" }` so Tasks outside a line render unchanged.
 */
export function groupReadyEntriesIntoLines<T>(
  items: readonly T[],
  getMeta: (item: T) => ReadyLineMeta,
): ReadyLineGroup<T>[] {
  if (items.length === 0) return [];

  const entries = items.map(item => ({ item, meta: getMeta(item) }));
  const byId = new Map<string, (typeof entries)[number]>();
  const byNumber = new Map<number, (typeof entries)[number]>();
  for (const entry of entries) {
    byId.set(entry.meta.id, entry);
    if (!byNumber.has(entry.meta.number)) {
      byNumber.set(entry.meta.number, entry);
    }
  }

  const parentById = new Map<string, string>();
  const childrenById = new Map<string, string[]>();

  for (const entry of entries) {
    if (entry.meta.mergeFirst === undefined) continue;
    const parent =
      (entry.meta.buildsOnWorkItemId ? byId.get(entry.meta.buildsOnWorkItemId) : undefined) ??
      byNumber.get(entry.meta.mergeFirst);
    if (!parent || parent.meta.id === entry.meta.id) continue;
    parentById.set(entry.meta.id, parent.meta.id);
    const list = childrenById.get(parent.meta.id);
    if (list) list.push(entry.meta.id);
    else childrenById.set(parent.meta.id, [entry.meta.id]);
  }

  for (const list of childrenById.values()) {
    list.sort((a, b) => (byId.get(a)!.meta.number ?? 0) - (byId.get(b)!.meta.number ?? 0));
  }

  const visited = new Set<string>();
  const groups: ReadyLineGroup<T>[] = [];

  for (const entry of entries) {
    if (visited.has(entry.meta.id)) continue;

    // Walk up to the lowest member present in `items` (guarding against any cycle).
    let rootId = entry.meta.id;
    const seenUp = new Set<string>([rootId]);
    while (true) {
      const parentId = parentById.get(rootId);
      if (!parentId || seenUp.has(parentId)) break;
      seenUp.add(parentId);
      rootId = parentId;
    }

    // Collect the chain from bottom to top.
    const chain: T[] = [];
    const queue: string[] = [rootId];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      if (visited.has(currentId)) continue;
      visited.add(currentId);
      const current = byId.get(currentId);
      if (!current) continue;
      chain.push(current.item);
      const kids = childrenById.get(currentId);
      if (kids) {
        for (const kid of kids) {
          if (!visited.has(kid)) queue.push(kid);
        }
      }
    }

    if (chain.length >= 2) {
      groups.push({
        kind: "line",
        items: chain,
        lowestItem: chain[0]!,
        topItem: chain[chain.length - 1]!,
      });
    } else if (chain.length === 1) {
      groups.push({ kind: "single", item: chain[0]! });
    }
  }

  return groups;
}

/**
 * Returns the Task IDs for which the Ready bar currently displays an enabled whole-line
 * Merge button, so transcript rows (`ConversationTaskRow`) don't repeat the same button.
 */
export function getReadyBarLineButtonTaskIds(
  readyItems: readonly WorkItem[],
  hasLandLineHandler: boolean,
): ReadonlySet<string> {
  if (!hasLandLineHandler || readyItems.length === 0) return new Set();
  const shown = new Set<string>();
  const groups = groupReadyEntriesIntoLines(readyItems, item => ({
    id: item.id,
    number: item.number,
    buildsOnWorkItemId: item.buildsOn?.workItemId,
    mergeFirst: item.mergeFirst,
  }));

  for (const group of groups) {
    if (group.kind === "line") {
      const anyBlockedState = group.items.some(
        item => item.state === "landing" || Boolean(item.pendingMerge) || isCheckedAgain(item),
      );
      if (!anyBlockedState && group.topItem.mergeLine?.enabled) {
        shown.add(group.topItem.id);
      }
    } else {
      const item = group.item;
      const blockedState =
        item.state === "landing" || Boolean(item.pendingMerge) || isCheckedAgain(item);
      if (!blockedState && item.mergeLine?.enabled && isTopOfReadyLine(item.id, readyItems)) {
        shown.add(item.id);
      }
    }
  }
  return shown;
}

/**
 * Returns the Task IDs whose stopped line-merge notice is currently shown in the Ready bar,
 * so `ConversationTaskRow` doesn't repeat the same stop notice at the same time.
 */
export function getReadyBarStopNoticeTaskIds(
  readyItems: readonly WorkItem[],
): ReadonlySet<string> {
  if (readyItems.length === 0) return new Set();
  const shown = new Set<string>();
  const groups = groupReadyEntriesIntoLines(readyItems, item => ({
    id: item.id,
    number: item.number,
    buildsOnWorkItemId: item.buildsOn?.workItemId,
    mergeFirst: item.mergeFirst,
  }));

  for (const group of groups) {
    if (group.kind === "line") {
      const anyMerging = group.items.some(item => item.state === "landing");
      if (anyMerging) continue;
      const hasStop = group.items.some(
        item => item.state !== "landed" && Boolean(item.mergeLineResult?.stopped),
      );
      if (hasStop) {
        for (const item of group.items) shown.add(item.id);
      }
    } else {
      const item = group.item;
      if (item.state !== "landing" && item.state !== "landed" && item.mergeLineResult?.stopped) {
        shown.add(item.id);
      }
    }
  }
  return shown;
}

/**
 * Returns true if any Task in an enabled line has an unsaved commit message edit.
 */
export function hasUnsavedCommitInLine(
  mergeLine: MergeLine | undefined,
  unsavedCommitTaskIds?: ReadonlySet<string>,
): boolean {
  if (!mergeLine?.enabled || !unsavedCommitTaskIds || unsavedCommitTaskIds.size === 0) {
    return false;
  }
  return mergeLine.candidates.some(candidate => unsavedCommitTaskIds.has(candidate.workItemId));
}

/**
 * Pure Escape-key check for closing an open merge-line preview list.
 */
export function shouldDismissMergeLineOnKeyDown(params: {
  key: string;
  isComposing?: boolean;
  busy?: boolean;
}): boolean {
  return params.key === "Escape" && !params.isComposing && !params.busy;
}

/**
 * Pure outside-click check for closing an open merge-line preview list.
 * Returns false when busy, when clicking inside the list, or when clicking an open
 * merge-line trigger button (whose own click handler toggles it closed).
 */
export function shouldDismissMergeLineOnOutsideTarget(params: {
  busy?: boolean;
  insideList: boolean;
  insideOpenTrigger: boolean;
}): boolean {
  if (params.busy) return false;
  if (params.insideList || params.insideOpenTrigger) return false;
  return true;
}

/**
 * Pure check for whether the scrollable merge-line preview list has unseen items below the fold.
 */
export function hasMergeLineOverflowBelow(metrics: {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}): boolean {
  const remaining = metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop;
  return metrics.scrollHeight > metrics.clientHeight + 2 && remaining > 2;
}
