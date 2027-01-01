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
