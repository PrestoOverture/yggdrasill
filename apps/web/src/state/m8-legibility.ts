import { isCleanCheck } from "@ygg/protocol";
import type { AttemptReason, MergeFallback, PendingMerge } from "@ygg/protocol";
import {
  isCheckedAgain,
  resolveConflictRepair,
  waitingMergeText,
  type ConflictRepairDisplay,
} from "./pending-merge.js";
import { formatNotReviewedReason, isReadyUnreviewed, isReviewStopped } from "./m8-checks.js";
import type {
  ConversationCard,
  ConversationCardEntry,
  ConversationEntry,
  ConversationMessageEntry,
  PendingDecisionEntry,
  Profile,
  ProfileCheckResult,
  ProjectConversation,
  ProjectCoordinator,
  PublicProfile,
  TaskActivity,
  TaskStep,
  ToolKind,
  TaskOutcome,
  WorkItem,
  WorkItemPhase,
  WorkItemStall,
} from "@ygg/protocol";
import {
  getUiLocale,
  STRINGS,
  STRINGS_EN,
  STRINGS_ZH,
  type StringsCatalog,
  type UiLocale,
} from "../i18n/strings.js";
import type { ModelNameCache } from "./agent-settings.js";
import { localizeServerMessage } from "./server-messages.js";
import type { AgentCatalogEntry } from "./catalog.js";
import { isLandRefusedCard } from "./m8-cards.js";
import { stripControlCodes } from "./terminal-text.js";
import {
  getActiveMergeRebuild,
  getActiveMergeRefusal,
  getReviewApprovalBlockerCardId,
  getWorkItemStatusMeta,
  isCoordinatorHandledWorkItem,
  summarizeNeedsYou,
  type ActiveMergeRebuild,
  type ActiveMergeRefusal,
  type WorkItemStatusTone,
} from "./m8-tasks.js";
import { formatCoordinatorLiveBarText } from "./m8-coordinator.js";
import { derivePendingDecisionsFromEntries } from "./m8-store.js";
import {
  resolveTaskWorkerMark,
  type TaskWorkerMarkViewModel,
} from "./worker-mark.js";
import { questionAnswerText, questionCardText } from "./task-confirmation.js";
import {
  formatTaskActivityParts,
  isTaskWorkerRunning,
  normalizeTaskActivityValue,
  type TaskActivityByWorkItem,
  type TaskActivityValue,
} from "./task-activity.js";
import { stripCheckOutput } from "./terminal-text.js";
import {
  formatDependencyWait,
  getTaskBuildsOnDisplay,
  type BuildsOnDisplay,
} from "./merge-line.js";

export const LIFECYCLE_CARD_KINDS = new Set<ConversationCard["kind"]>([
  "task_created",
  "task_worker_finished",
  "task_rebuilding",
  "task_ready",
  "task_failed",
  "task_stalled",
  "task_base_behind",
  "task_landed",
]);

export const TERMINAL_WORK_ITEM_STATES = new Set<WorkItem["state"]>([
  "landed",
  "failed",
  "interrupted",
  "cancelled",
  "discarded",
]);

export const FINISHED_WORK_ITEM_STATES = new Set<WorkItem["state"]>([
  "ready",
  "landed",
  "failed",
  "interrupted",
  "cancelled",
  "discarded",
]);

export const LIVE_TIMER_TONES = new Set<TaskRowVisualTone>([
  "working",
  "needs_you",
  "stalled",
]);

export const FINISHED_TIME_TONES = new Set<TaskRowVisualTone>([
  "ready",
  "merged",
  "failed",
  "stopped",
]);

export const ANIMATED_WORK_ITEM_STATES = new Set<WorkItem["state"]>([
  "working",
  "reviewing",
  "landing",
]);

export type TaskRowTimeKind = "elapsed" | "relative" | null;

export const APPROVAL_INLINE_MAX_LINES = 2;
export const APPROVAL_INLINE_MAX_CHARS_PER_LINE = 84;

export type TaskRowVisualTone =
  | "queued"
  | "working"
  | "needs_you"
  | "stalled"
  | "ready"
  | "merged"
  | "failed"
  | "stopped";

export type TaskRowNeedsYouKind = "approval" | "input" | null;

export type TaskRowMergeConflict = {
  files: readonly string[];
  targetBranch?: string;
  retrying: boolean;
  label: string;
};

export type TaskRowViewModel = {
  workItemId: string;
  taskNumber: number;
  title: string;
  duplicateTitle: boolean;
  state: WorkItem["state"];
  phase: WorkItemPhase | null;
  tone: TaskRowVisualTone;
  statusLabel: string;
  activity: TaskActivity | null;
  activityLabel: string | null;
  changedFiles: number | null;
  changedFilesLabel: string | null;
  lastStepKind: TaskStep["kind"] | null;
  lastStepLabel: string | null;
  activitySummary: string | null;
  needsYouKind: TaskRowNeedsYouKind;
  needsYouLabel: string | null;
  animated: boolean;
  timeKind: TaskRowTimeKind;
  timeLabel: string | null;
  timeTitle: string | null;
  elapsedLabel: string | null;
  elapsedTitle: string | null;
  relativeTimeLabel: string | null;
  attempt: number;
  showAttempt: boolean;
  attemptReason: AttemptReason | null;
  attemptLabel: string | null;
  reviewStopped: boolean;
  unreviewedReady: boolean;
  notReviewedReason: string | null;
  canContinue: boolean;
  canMerge: boolean;
  /** Present while the lower Task this builds on still has to merge. */
  buildsOn: BuildsOnDisplay | null;
  mergeFirst: number | null;
  /** Set while a remembered Merge click waits. */
  pendingMerge: PendingMerge | null;
  /** The click was taken back and the checks run again. */
  checkedAgain: boolean;
  mergeFallback: MergeFallback | null;
  conflictRepair: ConflictRepairDisplay | null;
  isMerging: boolean;
  hasWarningMark: boolean;
  stallSince: string | null;
  mergeConflict: TaskRowMergeConflict | null;
  mergeRefusal: ActiveMergeRefusal | null;
  mergeRebuild: ActiveMergeRebuild | null;
  failureOneLine: string | null;
  /** Card id of the coordinator approval a Reviewing Task's review is waiting on, if any. */
  reviewBlockedByCardId: string | null;
  worker: TaskWorkerMarkViewModel;
  tooltip: string;
};

export type RoutedChipViewModel = {
  entryId: string;
  workItemId: string;
  taskNumber: number;
  title: string;
  showNumber: boolean;
  delivery: Extract<ConversationCard, { kind: "task_routed" }>["delivery"];
  source?: Extract<ConversationCard, { kind: "task_routed" }>["source"];
  previousWorkItemId?: string;
  reassignedTo?: Extract<ConversationCard, { kind: "task_routed" }>["reassignedTo"];
};

export type ConversationTimelineItem =
  | {
      kind: "message";
      id: string;
      seq: number;
      entry: ConversationMessageEntry;
      routedChip: RoutedChipViewModel | null;
      routedChips: readonly RoutedChipViewModel[];
    }
  | {
      kind: "task_row";
      id: string;
      seq: number;
      createdAt: string;
      row: TaskRowViewModel;
    }
  | {
      kind: "qa_line";
      id: string;
      seq: number;
      createdAt: string;
      workItemId?: string;
      taskNumber?: number;
      originLabel: string;
      questionText: string;
      answerText: string | null;
      cancelledByUserMessage: boolean;
      /** Stop ended the turn that covered the answer. */
      stopped?: boolean;
      /** Stop left this waiting answer to go along with the next message. */
      held?: boolean;
      status: "answered" | "cancelled";
    }
  | {
      kind: "routed_chip";
      id: string;
      seq: number;
      createdAt: string;
      chip: RoutedChipViewModel;
    }
  | {
      kind: "card";
      id: string;
      seq: number;
      createdAt: string;
      entry: ConversationCardEntry;
    };

export type LiveBarAcceptanceCheck = {
  count: number;
  phase: "baseline" | "revision" | "mixed";
  since: string | null;
  elapsedLabel: string | null;
  startedTitle: string | null;
  text: string;
};

export const LIVE_BAR_MAX_RUNNING_TASKS = 3;

export type LiveBarRunningTask = {
  workItemId: string;
  taskNumber: number;
  title: string;
  conflictRepairLabel: string | null;
  activity: TaskActivity | null;
  activityLabel: string;
  changedFiles: number | null;
  changedFilesLabel: string | null;
  lastStepKind: TaskStep["kind"] | null;
  lastStepLabel: string | null;
  elapsedLabel: string | null;
  elapsedTitle: string | null;
  animated: boolean;
  summary: string;
};

export type LiveBarStoppedReview = {
  workItemId: string;
  taskNumber: number;
  title: string;
  label: string;
};

export type LiveBarViewModel = {
  visible: boolean;
  disconnected: boolean;
  activityText: string | null;
  activityAnimated: boolean;
  activeTurnId: string | null;
  canStop: boolean;
  runningTasks: readonly LiveBarRunningTask[];
  runningTasksOverflow: number;
  stoppedReviews: readonly LiveBarStoppedReview[];
  acceptanceCheck: LiveBarAcceptanceCheck | null;
  countsText: string | null;
  workingCount: number;
  needsYouCount: number;
  readyCount: number;
};

export type SidebarRunningTaskMeta = {
  activityLabel: string;
  elapsedLabel: string | null;
  primaryText: string;
  buildsOnTaskNumber: number | null;
  buildsOnLabel: string | null;
  fullText: string;
};

export type DecisionTrayItemViewModel = {
  entry: PendingDecisionEntry;
  kind: "approval" | "question";
  originLabel: string;
  workItemId?: string;
  taskNumber?: number;
  toolKind?: ToolKind;
  toolKindLabel: string | null;
};

export type DecisionTrayTaskItemViewModel = {
  kind: "task";
  workItem: WorkItem;
  workItemId: string;
  taskNumber: number;
  title: string;
  statusLabel: string;
  sublabel?: string;
  tone: WorkItemStatusTone;
};

export type DecisionsTrayViewModel = {
  totalCount: number;
  primary: DecisionTrayItemViewModel | null;
  rest: readonly DecisionTrayItemViewModel[];
  /** Needs-you Tasks without an open decision card (failed, interrupted, or blocked), ordered by priority. */
  tasks: readonly DecisionTrayTaskItemViewModel[];
  remainingCount: number;
};

/**
 * Formats an elapsed duration between `sinceIso` and `nowMs` using short localized units.
 */
export function formatElapsedDuration(
  sinceIso: string | undefined,
  nowMs: number,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!sinceIso) return null;
  const startMs = Date.parse(sinceIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(nowMs)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  if (diffSec < 60) {
    return strings.legibility.elapsed.seconds(diffSec);
  }
  const totalMins = Math.floor(diffSec / 60);
  const remSec = diffSec % 60;
  if (totalMins < 60) {
    if (totalMins < 10 && remSec > 0) {
      return strings.legibility.elapsed.minutesSeconds(totalMins, remSec);
    }
    return strings.legibility.elapsed.minutes(totalMins);
  }
  const hours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  return strings.legibility.elapsed.hoursMinutes(hours, remMins);
}

/**
 * Formats a quiet relative completion time ("just now", "5m ago", "2h ago", "3d ago")
 * for finished Task rows so they never display a ticking timer or "0s".
 */
export function formatRelativeTimeAgo(
  atIso: string | undefined,
  nowMs: number,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!atIso) return null;
  const atMs = Date.parse(atIso);
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - atMs) / 1000));
  if (diffSec < 60) {
    return strings.legibility.relativeTime.justNow;
  }
  const totalMins = Math.floor(diffSec / 60);
  if (totalMins < 60) {
    return strings.legibility.relativeTime.minutesAgo(totalMins);
  }
  const totalHours = Math.floor(totalMins / 60);
  if (totalHours < 24) {
    return strings.legibility.relativeTime.hoursAgo(totalHours);
  }
  const totalDays = Math.floor(totalHours / 24);
  return strings.legibility.relativeTime.daysAgo(totalDays);
}

export const CLOCK_TICK_LIVE_FAST_MS = 1_000;
export const CLOCK_TICK_LIVE_SLOW_MS = 15_000;
export const CLOCK_TICK_FINISHED_MS = 30_000;

export type FormatTaskTimeOptions = {
  nowMs?: number;
  locale?: UiLocale;
  timeZone?: string;
  strings?: StringsCatalog;
};

function resolveTimestampLocale(
  locale: UiLocale | undefined,
  strings: StringsCatalog,
): UiLocale {
  if (locale) return locale;
  if (strings === STRINGS_ZH) return "zh";
  if (strings === STRINGS_EN) return "en";
  return getUiLocale();
}

function extractDateTimeParts(
  date: Date,
  localeTag: string,
  timeZone?: string,
): {
  year: string;
  month: string;
  monthShort: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} | null {
  const opts = timeZone !== undefined ? { timeZone } : {};
  const numericParts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    ...opts,
  }).formatToParts(date);

  const year = numericParts.find(part => part.type === "year")?.value;
  const month = numericParts.find(part => part.type === "month")?.value;
  const day = numericParts.find(part => part.type === "day")?.value;
  const hour = numericParts.find(part => part.type === "hour")?.value;
  const minute = numericParts.find(part => part.type === "minute")?.value;
  const second = numericParts.find(part => part.type === "second")?.value;
  if (!year || !month || !day || !hour || !minute || !second) {
    return null;
  }

  const monthShort =
    new Intl.DateTimeFormat(localeTag, { month: "short", ...opts })
      .formatToParts(date)
      .find(part => part.type === "month")?.value ?? month;

  return { year, month, monthShort, day, hour, minute, second };
}

/**
 * Formats an ISO timestamp as a human-readable local time ("20:31:36"),
 * adding the date when it is not on the same local calendar day as `nowMs`.
 */
export function formatTaskTimestamp(
  iso: string | undefined,
  options: FormatTaskTimeOptions = {},
): string | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;

  const strings = options.strings ?? STRINGS;
  const locale = resolveTimestampLocale(options.locale, strings);
  const nowMs = options.nowMs ?? Date.now();
  const nowDate = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();

  const localeTag = locale === "zh" ? "zh-CN" : "en-US";
  const targetParts = extractDateTimeParts(date, localeTag, options.timeZone);
  const nowParts = extractDateTimeParts(nowDate, localeTag, options.timeZone);
  if (!targetParts) return null;

  const timeText = `${targetParts.hour}:${targetParts.minute}:${targetParts.second}`;
  const isSameDay =
    nowParts !== null &&
    targetParts.year === nowParts.year &&
    targetParts.month === nowParts.month &&
    targetParts.day === nowParts.day;
  if (isSameDay) {
    return timeText;
  }

  const isSameYear = nowParts !== null && targetParts.year === nowParts.year;
  if (locale === "zh") {
    return isSameYear
      ? `${targetParts.month}月${targetParts.day}日 ${timeText}`
      : `${targetParts.year}年${targetParts.month}月${targetParts.day}日 ${timeText}`;
  }
  return isSameYear
    ? `${targetParts.monthShort} ${targetParts.day}, ${timeText}`
    : `${targetParts.monthShort} ${targetParts.day}, ${targetParts.year}, ${timeText}`;
}

/**
 * Formats an ISO timestamp as a full localized local date and time tooltip
 * (e.g. "Dec 15, 2026, 20:31:36" in EN, "2026年12月15日 20:31:36" in ZH),
 * so message, card, check, and history tooltips never expose raw UTC ISO strings.
 */
export function formatLocalizedDateTime(
  iso: string | undefined,
  options: Omit<FormatTaskTimeOptions, "nowMs"> = {},
): string | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;

  const strings = options.strings ?? STRINGS;
  const locale = resolveTimestampLocale(options.locale, strings);
  const localeTag = locale === "zh" ? "zh-CN" : "en-US";
  const targetParts = extractDateTimeParts(date, localeTag, options.timeZone);
  if (!targetParts) return null;

  const timeText = `${targetParts.hour}:${targetParts.minute}:${targetParts.second}`;
  if (locale === "zh") {
    return `${targetParts.year}年${targetParts.month}月${targetParts.day}日 ${timeText}`;
  }
  return `${targetParts.monthShort} ${targetParts.day}, ${targetParts.year}, ${timeText}`;
}

/**
 * Formats a localized Task start-time tooltip ("Started 20:31:36" / "开始于 20:31:36",
 * with date added when not today).
 */
export function formatTaskStartTooltip(
  iso: string | undefined,
  options: FormatTaskTimeOptions = {},
): string | null {
  const strings = options.strings ?? STRINGS;
  const formatted = formatTaskTimestamp(iso, options);
  if (!formatted) return null;
  return strings.legibility.startedAt(formatted);
}

/**
 * Returns when a Task's work actually started (`workStartedAt` when present,
 * falling back to `createdAt` for older Tasks).
 */
export function resolveTaskWorkStartIso(
  item?: Pick<WorkItem, "workStartedAt" | "createdAt"> | null,
  fallbackCreatedAt?: string,
): string | undefined {
  return item?.workStartedAt ?? item?.createdAt ?? fallbackCreatedAt;
}

/**
 * Returns true only for WorkItems that currently display a running elapsed timer
 * (Working / Reviewing / Merging / Needs you / Stalled).
 */
export function isLiveWorkItemForTimer(
  item: WorkItem,
  pendingDecisions: readonly PendingDecisionEntry[] = [],
): boolean {
  if (item.state === "queued") return false;
  if (item.state === "waiting" && item.wait.reason === "dependency") return false;
  if (item.stall) return true;
  if (isCoordinatorHandledWorkItem(item)) return true;
  if (item.state === "working" || item.state === "reviewing" || item.state === "landing") {
    return true;
  }
  if (item.state === "waiting" && (item.wait.reason === "approval" || item.wait.reason === "input")) {
    return true;
  }
  return pendingDecisions.some(decision => decision.card.workItemId === item.id);
}

/**
 * Chooses a single shared clock interval for all visible Task rows and coordinator live bar:
 * - 1 s while any live elapsed timer is under a minute, any running Task shows live activity
 *   with ticking seconds (elapsed < 10m or recent lastStep), or the coordinator's active turn
 *   displays seconds
 * - 15 s when live timers exist and all are longer than the fast-tick window
 * - 30 s when only finished rows show relative completion times ("just now" -> "1m ago" ...)
 * - `null` when no timed rows or active coordinator turn exist
 */
export function resolveTaskRowClockIntervalMs(params: {
  workItems: readonly WorkItem[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  acceptanceChecks?: ProjectConversation["acceptanceChecks"];
  coordinator?: ProjectCoordinator | null;
  taskActivities?: TaskActivityByWorkItem | null;
  nowMs: number;
}): number | null {
  const {
    workItems,
    pendingDecisions = [],
    acceptanceChecks = [],
    coordinator = null,
    taskActivities = null,
    nowMs,
  } = params;
  let hasLiveSlow = false;
  let hasFinishedRelative = false;

  if (coordinator?.status === "running" && coordinator.activity) {
    const turnStartMs = coordinator.activity.turnStartedAt
      ? Date.parse(coordinator.activity.turnStartedAt)
      : Number.NaN;
    if (Number.isFinite(turnStartMs) && Number.isFinite(nowMs)) {
      if (nowMs - turnStartMs < 10 * 60_000) {
        return CLOCK_TICK_LIVE_FAST_MS;
      }
      hasLiveSlow = true;
    }
    const lastStepMs = coordinator.activity.lastStep?.at
      ? Date.parse(coordinator.activity.lastStep.at)
      : Number.NaN;
    if (Number.isFinite(lastStepMs) && Number.isFinite(nowMs)) {
      if (nowMs - lastStepMs < 60_000) {
        return CLOCK_TICK_LIVE_FAST_MS;
      }
      hasLiveSlow = true;
    }
  }

  for (const check of acceptanceChecks) {
    const startMs = Date.parse(check.since);
    if (Number.isFinite(startMs) && Number.isFinite(nowMs)) {
      if (nowMs - startMs < 60_000) {
        return CLOCK_TICK_LIVE_FAST_MS;
      }
      hasLiveSlow = true;
    }
  }

  for (const item of workItems) {
    if (isLiveWorkItemForTimer(item, pendingDecisions)) {
      const startIso = resolveTaskWorkStartIso(item);
      const startMs = startIso ? Date.parse(startIso) : Number.NaN;
      if (Number.isFinite(startMs) && Number.isFinite(nowMs) && nowMs - startMs < 60_000) {
        return CLOCK_TICK_LIVE_FAST_MS;
      }
      const act = normalizeTaskActivityValue(taskActivities?.get(item.id));
      if (act && isTaskWorkerRunning(item)) {
        if (Number.isFinite(startMs) && Number.isFinite(nowMs) && nowMs - startMs < 10 * 60_000) {
          return CLOCK_TICK_LIVE_FAST_MS;
        }
        const stepMs = act.lastStep?.at ? Date.parse(act.lastStep.at) : Number.NaN;
        if (Number.isFinite(stepMs) && Number.isFinite(nowMs) && nowMs - stepMs < 60_000) {
          return CLOCK_TICK_LIVE_FAST_MS;
        }
      }
      hasLiveSlow = true;
      continue;
    }

    if (FINISHED_WORK_ITEM_STATES.has(item.state)) {
      const finishedAtIso = item.state === "landed" ? item.landedAt : item.updatedAt;
      const finishedMs = finishedAtIso ? Date.parse(finishedAtIso) : Number.NaN;
      if (Number.isFinite(finishedMs)) {
        hasFinishedRelative = true;
      }
    }
  }

  if (hasLiveSlow) return CLOCK_TICK_LIVE_SLOW_MS;
  if (hasFinishedRelative) return CLOCK_TICK_FINISHED_MS;
  return null;
}

/**
 * Computes a stable demo reference clock slightly after the newest demo Task timestamp
 * so demo Task rows display realistic durations instead of multi-day wall-clock drift,
 * and sending new conversation messages never causes existing Task times to jump.
 */
export function resolveDemoClockMs(
  workItems: readonly WorkItem[],
  entries: readonly ConversationEntry[],
  fallbackNowMs: number,
  acceptanceChecks?: ProjectConversation["acceptanceChecks"],
): number {
  let latestWorkItemTs = 0;
  for (const item of workItems) {
    for (const iso of [
      item.updatedAt,
      item.createdAt,
      item.state === "landed" ? item.landedAt : undefined,
    ]) {
      if (!iso) continue;
      const ts = Date.parse(iso);
      if (Number.isFinite(ts) && ts > latestWorkItemTs) latestWorkItemTs = ts;
    }
  }
  if (latestWorkItemTs > 0) {
    return latestWorkItemTs + 2 * 60_000;
  }
  let latestEntryTs = 0;
  for (const entry of entries) {
    const ts = Date.parse(entry.createdAt);
    if (Number.isFinite(ts) && ts > latestEntryTs) latestEntryTs = ts;
  }
  if (latestEntryTs > 0) {
    return latestEntryTs + 2 * 60_000;
  }
  let latestCheckTs = 0;
  for (const check of acceptanceChecks ?? []) {
    const ts = Date.parse(check.since);
    if (Number.isFinite(ts) && ts > latestCheckTs) latestCheckTs = ts;
  }
  return latestCheckTs > 0 ? latestCheckTs + 2 * 60_000 : fallbackNowMs;
}

/**
 * Formats a compact tool-kind badge label, or `null` when omitted by older servers.
 */
export function formatToolKindLabel(
  toolKind: ToolKind | undefined,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!toolKind) return null;
  return strings.toolKinds[toolKind] ?? strings.toolKinds.other;
}

export type ApprovalOptionKindKey = "allow_once" | "allow_always" | "reject_once" | "reject_always";

export type ApprovalOptionLabelInput = {
  optionId: string;
  name: string;
  kind: string;
  title?: string;
};

export type ResolvedApprovalOptionLabel = {
  optionId: string;
  label: string;
  originalName: string;
  localized: boolean;
  tooltip: string | undefined;
};

const PLAIN_APPROVAL_OPTION_NAMES: Readonly<Record<ApprovalOptionKindKey, ReadonlySet<string>>> = {
  allow_once: new Set([
    "",
    "allow",
    "allow once",
    "allow this time",
    "approve",
    "approve once",
    "yes",
    "yes, allow",
    "yes, allow once",
    "yes, proceed",
    "允许",
    "允许一次",
    "批准",
    "同意",
  ]),
  allow_always: new Set([
    "",
    "always",
    "always allow",
    "allow always",
    "always approve",
    "approve always",
    "始终允许",
    "总是允许",
    "永久允许",
  ]),
  reject_once: new Set([
    "",
    "reject",
    "reject once",
    "deny",
    "deny once",
    "decline",
    "decline once",
    "no",
    "no, reject",
    "no, deny",
    "拒绝",
    "拒绝一次",
    "不允许",
  ]),
  reject_always: new Set([
    "",
    "always reject",
    "reject always",
    "always deny",
    "deny always",
    "always decline",
    "decline always",
    "never allow",
    "始终拒绝",
    "总是拒绝",
    "永久拒绝",
  ]),
};

function isKnownApprovalOptionKind(kind: string): kind is ApprovalOptionKindKey {
  return (
    kind === "allow_once" ||
    kind === "allow_always" ||
    kind === "reject_once" ||
    kind === "reject_always"
  );
}

function normalizeApprovalOptionName(name: string): string {
  return name.trim().replace(/\s+/g, " ").replace(/[.!。！]+$/u, "").toLowerCase();
}

/**
 * Returns true only when `name` is a recognized plain/generic wording for `kind`.
 * Anything carrying extra scope (e.g. "Always allow `npm test`") or unfamiliar phrasing
 * returns false so the caller keeps the agent's original wording visible.
 */
export function isPlainApprovalOptionName(kind: string, name: string): boolean {
  if (!isKnownApprovalOptionKind(kind)) return false;
  return PLAIN_APPROVAL_OPTION_NAMES[kind].has(normalizeApprovalOptionName(name));
}

/**
 * Resolves safe localized button labels for ACP approval options:
 * - Uses the UI-language label for `option.kind` only when the agent's `option.name`
 *   is a recognized plain wording of that kind (never hiding extra scope).
 * - If two options would collide on the same label, reverts localized colliding options
 *   back to the agent's own wording so options remain distinguishable.
 * - Exposes the agent's original wording in `tooltip` whenever the shown label differs.
 */
export function resolveApprovalOptionLabels(
  options: readonly ApprovalOptionLabelInput[],
  strings: StringsCatalog = STRINGS,
): ResolvedApprovalOptionLabel[] {
  const provisional = options.map(option => {
    const kind = option.kind;
    if (isKnownApprovalOptionKind(kind) && isPlainApprovalOptionName(kind, option.name)) {
      return {
        option,
        label: strings.cards.approvalOptions[kind],
        localized: true,
      };
    }
    return {
      option,
      label: option.name,
      localized: false,
    };
  });

  // Fixed-point collision guard: never allow localization to collapse two options onto one label.
  let changed = true;
  while (changed) {
    changed = false;
    const counts = new Map<string, number>();
    for (const entry of provisional) {
      const key = normalizeApprovalOptionName(entry.label);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const entry of provisional) {
      if (!entry.localized) continue;
      const key = normalizeApprovalOptionName(entry.label);
      if ((counts.get(key) ?? 0) > 1) {
        entry.label = entry.option.name;
        entry.localized = false;
        changed = true;
      }
    }
  }

  return provisional.map(({ option, label, localized }) => {
    const originalTrimmed = option.name.trim();
    const differs = originalTrimmed.length > 0 && label !== option.name;
    let tooltip = option.title;
    if (differs) {
      if (tooltip) {
        if (!tooltip.includes(option.name)) {
          tooltip = `${tooltip} (${option.name})`;
        }
      } else {
        tooltip = option.name;
      }
    }
    return {
      optionId: option.optionId,
      label,
      originalName: option.name,
      localized: localized && differs,
      tooltip,
    };
  });
}

export const APPROVAL_ALWAYS_MAX_CHARS = 68;
export const APPROVAL_ALWAYS_MAX_LINES = 2;

export type ApprovalOptionProminence = "primary" | "secondary" | "danger";

export type ApprovalOptionPrepareInput = ApprovalOptionLabelInput & {
  disabled?: boolean;
};

export type PreparedApprovalOption = ResolvedApprovalOptionLabel & {
  kind: string;
  disabled?: boolean;
  prominence: ApprovalOptionProminence;
  displayLabel: string;
  fullLabel: string;
  isShortened: boolean;
  requiresConfirm: boolean;
};

export type PendingAlwaysApprovalConfirm = {
  approvalKey: string;
  optionId: string;
  fullLabel: string;
  originalName: string;
};

const WIDE_CHAR_PATTERN =
  /[\u1100-\u115F\u2E80-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/u;

function measureWeightedDisplayLength(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += WIDE_CHAR_PATTERN.test(ch) ? 1.8 : 1;
  }
  return width;
}

/**
 * Shortens an `allow_always` option label to fit within at most two lines in narrow
 * panels (e.g. 340 px Task panel). Never strips scope silently: shortened text always
 * ends in "…" and sets `isShortened: true` so the caller exposes the full wording on
 * hover, keyboard focus, and a deliberate confirm step.
 */
export function shortenApprovalAlwaysLabel(
  text: string,
  maxWeightedChars: number = APPROVAL_ALWAYS_MAX_CHARS,
  maxLines: number = APPROVAL_ALWAYS_MAX_LINES,
): { displayLabel: string; isShortened: boolean } {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const safeMaxChars = Math.max(8, maxWeightedChars);
  const safeMaxLines = Math.max(1, maxLines);

  const totalWidth = lines.reduce((sum, line) => sum + measureWeightedDisplayLength(line), 0);
  if (lines.length <= safeMaxLines && totalWidth <= safeMaxChars) {
    return { displayLabel: text, isShortened: false };
  }

  const boundedLines = lines.slice(0, safeMaxLines).join("\n");
  const budget = Math.max(4, safeMaxChars - 1);
  let used = 0;
  const kept: string[] = [];
  for (const ch of boundedLines) {
    const chWidth = ch === "\n" ? 0 : WIDE_CHAR_PATTERN.test(ch) ? 1.8 : 1;
    if (used + chWidth > budget) {
      break;
    }
    kept.push(ch);
    used += chWidth;
  }

  const trimmed = kept.join("").trimEnd();
  return {
    displayLabel: `${trimmed}…`,
    isShortened: true,
  };
}

function approvalOptionSortRank(kind: string): number {
  switch (kind) {
    case "allow_once":
      return 0;
    case "reject_once":
      return 1;
    case "allow_always":
      return 2;
    case "reject_always":
      return 3;
    default:
      return 4;
  }
}

/**
 * Prepares approval options for rendering across tray, conversation, Task panel, and Board:
 * - Applies 31.1's safe localization rules (plain wordings localized; scoped/specific kept verbatim).
 * - Places one-time options (`allow_once`, `reject_once`) before `allow_always` / `reject_always`.
 * - Marks ONLY `allow_once` as `"primary"` (never promoting another option when `allow_once` is absent).
 * - Shortens long `allow_always` labels with "…", requires a confirm step for shortened ones,
 *   and guarantees `tooltip` carries the complete wording whenever shortened.
 */
export function prepareApprovalOptions(
  options: readonly ApprovalOptionPrepareInput[],
  strings: StringsCatalog = STRINGS,
  maxAlwaysChars: number = APPROVAL_ALWAYS_MAX_CHARS,
): PreparedApprovalOption[] {
  const resolved = resolveApprovalOptionLabels(options, strings);
  const indexed = options.map((option, index) => {
    const labelInfo = resolved[index]!;
    const prominence: ApprovalOptionProminence =
      option.kind === "allow_once"
        ? "primary"
        : option.kind === "reject_once" || option.kind === "reject_always"
          ? "danger"
          : "secondary";

    const fullLabel = labelInfo.label;
    let displayLabel = fullLabel;
    let isShortened = false;
    let requiresConfirm = false;
    let tooltip = labelInfo.tooltip;

    if (option.kind === "allow_always") {
      const shortened = shortenApprovalAlwaysLabel(fullLabel, maxAlwaysChars);
      displayLabel = shortened.displayLabel;
      isShortened = shortened.isShortened;
      requiresConfirm = shortened.isShortened;
      if (isShortened) {
        if (!tooltip) {
          tooltip = fullLabel;
        } else if (!tooltip.includes(fullLabel)) {
          tooltip = `${tooltip} (${fullLabel})`;
        }
      }
    }

    return {
      index,
      rank: approvalOptionSortRank(option.kind),
      prepared: {
        ...labelInfo,
        tooltip,
        kind: option.kind,
        disabled: option.disabled,
        prominence,
        displayLabel,
        fullLabel,
        isShortened,
        requiresConfirm,
      } satisfies PreparedApprovalOption,
    };
  });

  indexed.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return indexed.map(item => item.prepared);
}

/**
 * Decides what clicking an approval option does:
 * - Shortened `allow_always` options open a confirm step and send nothing on the first click.
 * - Short `allow_always` options, `allow_once`, and reject options send immediately in one click.
 */
export function handleApprovalOptionClick(
  approvalKey: string,
  option: PreparedApprovalOption,
  visuallyShortened = false,
):
  | { action: "confirm"; confirm: PendingAlwaysApprovalConfirm }
  | { action: "send"; optionId: string } {
  if (option.kind === "allow_always" && (option.requiresConfirm || visuallyShortened)) {
    return {
      action: "confirm",
      confirm: {
        approvalKey,
        optionId: option.optionId,
        fullLabel: option.fullLabel,
        originalName: option.originalName,
      },
    };
  }
  return {
    action: "send",
    optionId: option.optionId,
  };
}

/**
 * Reconciles an open "always" confirm step against the live approval identity and options,
 * dropping it immediately if the approval was resolved, disabled, or replaced.
 */
export function resolveVisibleAlwaysConfirm(
  pending: PendingAlwaysApprovalConfirm | null,
  approvalKey: string,
  preparedOptions: readonly PreparedApprovalOption[],
  canResolve: boolean,
): PendingAlwaysApprovalConfirm | null {
  if (!pending || !canResolve || pending.approvalKey !== approvalKey) {
    return null;
  }
  const match = preparedOptions.find(
    opt =>
      opt.optionId === pending.optionId &&
      opt.kind === "allow_always" &&
      !opt.disabled &&
      opt.fullLabel === pending.fullLabel,
  );
  return match ? pending : null;
}

/**
 * Returns the first referenced approval card ID that is still unresolved in `pendingDecisions`,
 * or `null` once all referenced approvals have been resolved or cancelled.
 */
export function resolveActivePendingApprovalPointerId(
  referencedCardIds: readonly string[] | undefined,
  pendingDecisions: readonly PendingDecisionEntry[],
): string | null {
  if (!referencedCardIds || referencedCardIds.length === 0) return null;
  const activeApprovalIds = new Set(
    pendingDecisions
      .filter(entry => entry.card.kind === "approval" && entry.card.resolution === null)
      .map(entry => entry.id),
  );
  for (const id of referencedCardIds) {
    if (activeApprovalIds.has(id)) return id;
  }
  return null;
}

function isWideMonospaceCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x9fff) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6)
  );
}

/** Estimates monospace display columns for a single line, counting CJK/fullwidth chars as 2. */
export function estimateCommandDisplayColumns(line: string): number {
  let cols = 0;
  for (const ch of line) {
    if (ch === "\t") {
      cols += 2;
    } else {
      const cp = ch.codePointAt(0) ?? 0;
      cols += isWideMonospaceCodePoint(cp) ? 2 : 1;
    }
  }
  return cols;
}

/** Computes how many monospace columns fit inside a command preview `<pre>`. */
export function computeCommandCharsPerLine(metrics: {
  clientWidth: number;
  paddingLeft: number;
  paddingRight: number;
  charWidthPx: number;
}): number | null {
  const innerWidth = metrics.clientWidth - metrics.paddingLeft - metrics.paddingRight;
  if (!Number.isFinite(innerWidth) || innerWidth <= 0) return null;
  if (!Number.isFinite(metrics.charWidthPx) || metrics.charWidthPx <= 0) return null;
  return Math.max(1, Math.floor(innerWidth / metrics.charWidthPx));
}

/** Computes how many visual rows the first line occupies from DOM Range height and line-height. */
export function measureFirstLineVisualRows(metrics: {
  firstLineHeightPx: number;
  lineHeightPx: number;
}): number | null {
  if (!Number.isFinite(metrics.firstLineHeightPx) || metrics.firstLineHeightPx <= 0) return null;
  if (!Number.isFinite(metrics.lineHeightPx) || metrics.lineHeightPx <= 0) return null;
  return Math.max(1, Math.round(metrics.firstLineHeightPx / metrics.lineHeightPx));
}

/**
 * Analyzes an approval command string to decide whether it fits inline (<= 2 lines)
 * or should start collapsed behind a short preview with an optional "+N lines" hint.
 * Accounts for wrapped lines so a first line spanning 2 visual rows hides line 2 as well.
 */
export function analyzeApprovalCommand(
  commandText: string,
  maxInlineLines: number = APPROVAL_INLINE_MAX_LINES,
  maxCharsPerLine: number = APPROVAL_INLINE_MAX_CHARS_PER_LINE,
  options?: { firstLineVisualRows?: number | null },
): {
  lines: readonly string[];
  visualLineCount: number;
  hiddenLineCount: number;
  previewText: string;
  isLong: boolean;
} {
  const normalized = commandText.replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  const safeMaxLines = Math.max(1, maxInlineLines);
  const safeMaxChars = Math.max(1, maxCharsPerLine);
  const measuredFirst =
    options?.firstLineVisualRows != null &&
    Number.isFinite(options.firstLineVisualRows) &&
    options.firstLineVisualRows >= 1
      ? Math.floor(options.firstLineVisualRows)
      : null;

  let visualLineCount = 0;
  let shownRawLines = 0;
  let usedVisualRows = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const estimatedRows = Math.max(1, Math.ceil(estimateCommandDisplayColumns(line) / safeMaxChars));
    const lineRows = i === 0 && measuredFirst !== null ? measuredFirst : estimatedRows;
    visualLineCount += lineRows;
    if (i === 0 || usedVisualRows < safeMaxLines) {
      shownRawLines += 1;
      usedVisualRows += lineRows;
    }
  }

  const isLong = rawLines.length > safeMaxLines || visualLineCount > safeMaxLines;
  let previewText = commandText;
  let hiddenLineCount = 0;

  if (isLong) {
    const headLines = rawLines.slice(0, shownRawLines);
    const maxPreviewChars = safeMaxLines * safeMaxChars;
    const joined = headLines.join("\n");
    const clipped =
      joined.length > maxPreviewChars
        ? joined.slice(0, maxPreviewChars).trimEnd()
        : joined;
    const shownLineCount = clipped.split("\n").length;
    hiddenLineCount = Math.max(0, rawLines.length - shownLineCount);
    previewText = `${clipped}…`;
  }

  return {
    lines: rawLines,
    visualLineCount,
    hiddenLineCount,
    previewText,
    isLong,
  };
}

/**
 * Pure per-card toggle helper for tracking which pending approval commands are expanded.
 * Toggling one card ID never alters any other card's expanded state.
 */
export function toggleExpandedCommandId(
  expandedIds: ReadonlySet<string>,
  cardId: string,
): ReadonlySet<string> {
  const next = new Set(expandedIds);
  if (next.has(cardId)) {
    next.delete(cardId);
  } else {
    next.add(cardId);
  }
  return next;
}

function formatConflictFileList(files: readonly string[]): string {
  if (files.length === 0) return "";
  if (files.length <= 2) return files.join(", ");
  return `${files[0]}, ${files[1]} (+${files.length - 2})`;
}

/**
 * Best-effort parser for legacy merge-conflict failure strings when the server
 * has not yet populated structured `failure.kind === "merge_conflict"`.
 */
export function parseLegacyMergeConflictDetail(
  detail: string | undefined,
): { files: readonly string[]; retrying: boolean } | null {
  if (!detail) return null;
  if (!/\bmerge conflict\b/i.test(detail)) return null;
  const retrying = /\bretrying\b/i.test(detail);
  const firstLine = detail.split(/\r?\n/)[0]?.trim() ?? "";
  const inMatch = firstLine.match(/merge conflicts?\s+in\s+([^·.;\n]+)/i);
  const files = inMatch?.[1]
    ? inMatch[1]
        .split(",")
        .map(part => part.trim())
        .filter(Boolean)
    : [];
  return { files, retrying };
}

/**
 * Derives the concise passive-view merge-conflict label for a Task failure card or Task row.
 * Never returns raw worker instructions.
 */
export function resolveMergeConflictDisplay(params: {
  card?: Extract<ConversationCard, { kind: "task_failed" }>;
  item?: WorkItem;
  strings?: StringsCatalog;
}): TaskRowMergeConflict | null {
  const { card, item, strings = STRINGS } = params;
  const structured = card?.failure?.kind === "merge_conflict" ? card.failure : undefined;
  const activeRepairing = item?.state === "working" && item.phase === "repairing";

  if (structured) {
    const filesText = formatConflictFileList(structured.files);
    const retrying = structured.repair === "retrying" || (activeRepairing && structured.repair !== "paused");
    const label = filesText
      ? retrying
        ? strings.legibility.mergeConflict.retrying(filesText)
        : strings.legibility.mergeConflict.paused(filesText)
      : retrying
        ? strings.legibility.mergeConflict.genericRetrying
        : strings.legibility.mergeConflict.genericPaused;
    return {
      files: structured.files,
      targetBranch: structured.targetBranch,
      retrying,
      label,
    };
  }

  const legacy =
    parseLegacyMergeConflictDetail(card?.detail) ??
    parseLegacyMergeConflictDetail(item?.detail);
  if (!legacy) return null;
  const retrying = legacy.retrying || activeRepairing;
  const filesText = formatConflictFileList(legacy.files);
  const label = filesText
    ? retrying
      ? strings.legibility.mergeConflict.retrying(filesText)
      : strings.legibility.mergeConflict.paused(filesText)
    : retrying
      ? strings.legibility.mergeConflict.genericRetrying
      : strings.legibility.mergeConflict.genericPaused;
  return {
    files: legacy.files,
    retrying,
    label,
  };
}

function summarizeFirstLine(detail: string | undefined): string | null {
  if (!detail) return null;
  const first = stripCheckOutput(detail)
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(line => line.length > 0);
  if (!first) return null;
  if (first.length <= 120) return first;
  return `${first.slice(0, 117)}…`;
}

/**
 * Derives a single concise cause line for a failed Task card / row.
 */
export function formatTaskFailureOneLine(params: {
  item?: WorkItem;
  latestFailedCard?: Extract<ConversationCard, { kind: "task_failed" }>;
  strings?: StringsCatalog;
}): string | null {
  const { item, latestFailedCard, strings = STRINGS } = params;
  const conflict = resolveMergeConflictDisplay({ card: latestFailedCard, item, strings });
  if (conflict) return conflict.label;

  if (latestFailedCard && isLandRefusedCard(latestFailedCard)) {
    return strings.cards.landRefusedTitle;
  }
  if (latestFailedCard?.failure?.kind === "conflict_markers") {
    const filesText = formatConflictFileList(latestFailedCard.failure.files);
    return filesText
      ? strings.legibility.mergeConflict.failedIn(filesText)
      : strings.legibility.mergeConflict.genericPaused;
  }

  const checks = latestFailedCard?.checks ?? item?.checks;
  if (checks && (checks.outcome === "failed" || checks.outcome === "error")) {
    const checkDetail = summarizeFirstLine(checks.detail);
    if (checkDetail) return checkDetail;
  }

  const rawDetail = latestFailedCard?.detail ?? item?.detail;
  const detailLocale = strings === STRINGS_ZH ? "zh" : strings === STRINGS_EN ? "en" : getUiLocale();
  return summarizeFirstLine(rawDetail ? localizeServerMessage(rawDetail, detailLocale) : undefined);
}

/**
 * Computes the attempt number (>= 1) for a Task from structured counts, outcomes,
 * and lifecycle card sequences when explicit attempt numbers are absent.
 */
export function computeTaskAttempt(params: {
  item?: WorkItem;
  lifecycleCards: readonly Extract<ConversationCard, { kind: ConversationCard["kind"] }>[];
  outcomes?: readonly TaskOutcome[];
  workItemId: string;
}): number {
  const { item, lifecycleCards, outcomes = [], workItemId } = params;
  let attempt = 1;
  if (item?.reworkCount !== undefined) {
    attempt = Math.max(attempt, 1 + item.reworkCount);
  }
  if (item?.attemptReason) {
    attempt = Math.max(attempt, 2);
  }

  let outcomeMax = 0;
  let latestOutcomeEvent: TaskOutcome["event"] | null = null;
  for (const outcome of outcomes) {
    if (outcome.workItemId !== workItemId) continue;
    if (outcome.attempt >= outcomeMax) {
      outcomeMax = outcome.attempt;
      latestOutcomeEvent = outcome.event;
    }
  }
  if (outcomeMax > 0) {
    const restartedAfterOutcome =
      latestOutcomeEvent === "failed" &&
      item !== undefined &&
      !TERMINAL_WORK_ITEM_STATES.has(item.state);
    attempt = Math.max(attempt, restartedAfterOutcome ? outcomeMax + 1 : outcomeMax);
  }

  let seqAttempt = 1;
  let sawCandidateOrFailure = false;
  let sawFailureNeedingRetry = false;
  for (const card of lifecycleCards) {
    if (card.kind === "task_rebuilding") {
      // A remembered Merge click only updates the same work: the person asked for no new attempt.
      if (!card.mergeRemembered) seqAttempt += 1;
      sawCandidateOrFailure = false;
      sawFailureNeedingRetry = false;
      continue;
    }
    if (card.kind === "task_failed") {
      if (card.failure?.kind === "land_refused") {
        continue;
      }
      if (sawFailureNeedingRetry || sawCandidateOrFailure) {
        seqAttempt += 1;
      }
      sawCandidateOrFailure = true;
      sawFailureNeedingRetry = true;
      continue;
    }
    if (card.kind === "task_ready") {
      if (sawFailureNeedingRetry) {
        seqAttempt += 1;
        sawFailureNeedingRetry = false;
      } else if (sawCandidateOrFailure) {
        // Rework produced a new ready candidate
        seqAttempt += 1;
      }
      sawCandidateOrFailure = true;
      continue;
    }
    if (card.kind === "task_worker_finished") {
      if (sawFailureNeedingRetry || sawCandidateOrFailure) {
        seqAttempt += 1;
        sawFailureNeedingRetry = false;
      }
    }
  }

  if (
    sawFailureNeedingRetry &&
    item !== undefined &&
    !TERMINAL_WORK_ITEM_STATES.has(item.state)
  ) {
    seqAttempt += 1;
  }

  return Math.max(attempt, seqAttempt);
}

/**
 * Formats "Attempt N" / "第 N 次尝试", naming the reason in a few words when known.
 * Older Tasks without `attemptReason` show the plain attempt label.
 */
export function formatAttemptLabel(
  attempt: number,
  attemptReason?: AttemptReason | null,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (attempt <= 1) return null;
  if (attemptReason) {
    return strings.legibility.attemptWithReason(
      attempt,
      strings.legibility.attemptReasons[attemptReason],
    );
  }
  return strings.legibility.attempt(attempt);
}

function getPhaseLabel(phase: WorkItemPhase, strings: StringsCatalog): string {
  switch (phase) {
    case "worker":
      return strings.legibility.phases.worker;
    case "integrating":
      return strings.legibility.phases.integrating;
    case "checking":
      return strings.legibility.phases.checking;
    case "acceptance":
      return strings.legibility.phases.acceptance;
    case "repairing":
      return strings.legibility.phases.repairing;
  }
}

function getStallLabel(stall: WorkItemStall, strings: StringsCatalog): string {
  switch (stall.reason) {
    case "no_activity":
      return strings.legibility.states.stalled;
    case "waiting_overdue":
      return strings.legibility.states.waitingOverdue;
    case "ready_overdue":
      return strings.legibility.states.readyOverdue;
  }
}

function collectPendingTaskBadges(pendingDecisions: readonly PendingDecisionEntry[]): {
  approvalWorkItemIds: Set<string>;
  questionWorkItemIds: Set<string>;
} {
  const approvalWorkItemIds = new Set<string>();
  const questionWorkItemIds = new Set<string>();
  for (const decision of pendingDecisions) {
    if (!decision.card.workItemId) continue;
    if (decision.card.kind === "approval") {
      approvalWorkItemIds.add(decision.card.workItemId);
    } else if (decision.card.kind === "question") {
      questionWorkItemIds.add(decision.card.workItemId);
    }
  }
  return { approvalWorkItemIds, questionWorkItemIds };
}

function findActiveUnclearedStall(
  item: WorkItem | undefined,
  lifecycleCards: readonly ConversationCard[],
): WorkItemStall | null {
  if (item?.stall) return item.stall;
  let latestStall: WorkItemStall | null = null;
  for (const card of lifecycleCards) {
    if (card.kind === "task_stalled") {
      if (card.clearedAt) {
        latestStall = null;
      } else {
        latestStall = { reason: card.reason, since: card.since };
      }
    } else if (
      card.kind === "task_worker_finished" ||
      card.kind === "task_ready" ||
      card.kind === "task_failed" ||
      card.kind === "task_landed"
    ) {
      latestStall = null;
    }
  }
  if (latestStall && item && TERMINAL_WORK_ITEM_STATES.has(item.state)) {
    return null;
  }
  return latestStall;
}

/**
 * Derives the single live Task row view model from a `WorkItem` (optional during early creation)
 * and its chronological lifecycle cards in the conversation.
 */
export function deriveTaskRowViewModel(params: {
  workItemId: string;
  taskNumber: number;
  item?: WorkItem;
  allWorkItems?: readonly WorkItem[];
  createdAt?: string;
  lifecycleCards: readonly ConversationCard[];
  outcomes?: readonly TaskOutcome[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  duplicateTitle?: boolean;
  disconnected?: boolean;
  /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
  reviewLimit?: string | null;
  /** Live worker activity from `m8_task_activity` (shown only while the worker runs). */
  taskActivity?: TaskActivityValue | string | null;
  nowMs?: number;
  strings?: StringsCatalog;
}): TaskRowViewModel {
  const {
    workItemId,
    taskNumber,
    item,
    allWorkItems,
    createdAt,
    lifecycleCards,
    outcomes = [],
    pendingDecisions = [],
    profiles = [],
    agents = [],
    checksByProfileId,
    cachedModelNames,
    duplicateTitle = false,
    disconnected = false,
    reviewLimit = null,
    taskActivity = null,
    nowMs = Date.now(),
    strings = STRINGS,
  } = params;

  const createdCard = lifecycleCards.find(
    (card): card is Extract<ConversationCard, { kind: "task_created" }> => card.kind === "task_created",
  );
  const title = item?.title ?? createdCard?.title ?? strings.legibility.shortNumber(taskNumber);
  const state: WorkItem["state"] = item?.state ?? inferFallbackStateFromCards(lifecycleCards);
  const phase: WorkItemPhase | null = item?.phase ?? null;
  const attempt = computeTaskAttempt({ item, lifecycleCards, outcomes, workItemId });
  const showAttempt = attempt > 1;
  const attemptReason = item?.attemptReason ?? null;
  const attemptLabel = formatAttemptLabel(attempt, attemptReason, strings);
  const reviewStopped = isReviewStopped(item);
  const pendingMerge = item?.pendingMerge ?? null;
  const unreviewedReady = isReadyUnreviewed(item) && !pendingMerge;
  const notReviewedReason = unreviewedReady
    ? formatNotReviewedReason(item?.reviewVerdict, strings)
    : null;
  const conflictRepair = resolveConflictRepair({
    item,
    allWorkItems,
    lifecycleCards,
    strings,
  });

  const { approvalWorkItemIds, questionWorkItemIds } = collectPendingTaskBadges(pendingDecisions);
  let needsYouKind: TaskRowNeedsYouKind = null;
  if (approvalWorkItemIds.has(workItemId)) {
    needsYouKind = "approval";
  } else if (questionWorkItemIds.has(workItemId)) {
    needsYouKind = "input";
  } else if (item?.state === "waiting" && item.wait.reason === "approval") {
    needsYouKind = "approval";
  } else if (item?.state === "waiting" && item.wait.reason === "input") {
    needsYouKind = "input";
  }

  const needsYouLabel =
    needsYouKind === "approval"
      ? strings.legibility.states.needsApproval
      : needsYouKind === "input"
        ? strings.legibility.states.needsReply
        : null;

  const reviewBlockedByCardId = getReviewApprovalBlockerCardId(item);
  const activeStall = findActiveUnclearedStall(item, lifecycleCards);
  let lastFailedIdx = -1;
  for (let i = 0; i < lifecycleCards.length; i += 1) {
    if (lifecycleCards[i]!.kind === "task_failed") {
      lastFailedIdx = i;
    }
  }
  const latestFailedCard =
    lastFailedIdx >= 0
      ? (lifecycleCards[lastFailedIdx] as Extract<ConversationCard, { kind: "task_failed" }>)
      : undefined;
  const clearedAfterFailure =
    lastFailedIdx >= 0 &&
    lifecycleCards
      .slice(lastFailedIdx + 1)
      .some(c => c.kind === "task_ready" || c.kind === "task_landed" || c.kind === "task_worker_finished");
  const activeMergeConflictOnWorking =
    state === "working" &&
    (phase === "repairing" || (!clearedAfterFailure && latestFailedCard?.failure?.kind === "merge_conflict"));

  const mergeConflict =
    state === "failed" || activeMergeConflictOnWorking
      ? resolveMergeConflictDisplay({ card: latestFailedCard, item, strings })
      : null;

  const mergeRefusal = getActiveMergeRefusal(item, lifecycleCards);
  const mergeRebuild = getActiveMergeRebuild(item, lifecycleCards);

  const failureOneLine =
    state === "failed"
      ? formatTaskFailureOneLine({ item, latestFailedCard, strings })
      : null;

  let tone: TaskRowVisualTone = "working";
  let statusLabel: string = strings.legibility.states.working;
  let animated = false;

  if (state === "queued") {
    tone = "queued";
    statusLabel = conflictRepair ? conflictRepair.label : strings.legibility.states.queued;
  } else if (item?.state === "waiting" && item.wait.reason === "dependency") {
    if (item.wait.blocker) {
      tone = "needs_you";
      statusLabel = strings.task.blockedByPrerequisite(
        item.wait.blocker.taskNumber,
        item.wait.blocker.state,
      );
    } else if (item.wait.dependency) {
      tone = "queued";
      statusLabel = formatDependencyWait(item.wait.dependency, strings);
    } else {
      tone = "queued";
      statusLabel = strings.legibility.states.queued;
    }
  } else if (needsYouKind !== null) {
    tone = "needs_you";
    statusLabel = needsYouLabel ?? strings.legibility.states.waiting;
  } else if (reviewBlockedByCardId !== null) {
    tone = "needs_you";
    statusLabel = strings.approvalContext.reviewWaitingForApproval;
  } else if (state === "ready") {
    if (mergeRefusal) {
      tone = "ready";
      statusLabel = strings.legibility.states.readyMergeRefused;
    } else {
      tone = activeStall ? "stalled" : "ready";
      statusLabel = activeStall
        ? getStallLabel(activeStall, strings)
        : unreviewedReady
          ? strings.legibility.states.readyUnreviewed
          : strings.legibility.states.ready;
    }
  } else if (state === "landing") {
    tone = activeStall ? "stalled" : "working";
    statusLabel = activeStall
      ? getStallLabel(activeStall, strings)
      : strings.legibility.states.merging;
    animated = !activeStall && !disconnected;
  } else if (state === "landed") {
    tone = "merged";
    statusLabel = strings.legibility.states.merged;
  } else if (isCoordinatorHandledWorkItem(item)) {
    tone = "working";
    statusLabel = strings.legibility.states.coordinatorHandling;
    animated = !disconnected;
  } else if (state === "failed") {
    tone = "failed";
    statusLabel = failureOneLine ?? strings.legibility.states.failed;
  } else if (state === "interrupted" || state === "cancelled" || state === "discarded") {
    tone = "stopped";
    statusLabel =
      state === "interrupted"
        ? strings.legibility.states.interrupted
        : state === "cancelled"
          ? strings.legibility.states.cancelled
          : strings.legibility.states.discarded;
  } else if (activeStall) {
    tone = "stalled";
    statusLabel = getStallLabel(activeStall, strings);
  } else if (state === "reviewing") {
    if (mergeRefusal) {
      tone = "working";
      statusLabel = strings.legibility.states.reviewingMergeRefused;
      animated = false;
    } else if (reviewStopped) {
      tone = "stopped";
      statusLabel = strings.task.reviewStoppedBrief;
      animated = false;
    } else if (reviewLimit) {
      tone = "queued";
      statusLabel = reviewLimit;
      animated = false;
    } else {
      tone = "working";
      const baseReview = phase ? getPhaseLabel(phase, strings) : strings.legibility.states.reviewing;
      statusLabel = conflictRepair ? `${conflictRepair.label} · ${baseReview}` : baseReview;
      animated = !disconnected;
    }
  } else {
    // Working (including repairing)
    tone = "working";
    if (conflictRepair) {
      statusLabel =
        phase === "integrating" || phase === "checking" || phase === "acceptance"
          ? `${conflictRepair.label} · ${getPhaseLabel(phase, strings)}`
          : conflictRepair.label;
    } else if (mergeConflict) {
      statusLabel = mergeConflict.label;
    } else if (mergeRebuild) {
      statusLabel = strings.legibility.states.rebuilding;
    } else if (phase) {
      statusLabel = getPhaseLabel(phase, strings);
    } else {
      statusLabel = strings.legibility.states.working;
    }
    animated = !disconnected;
  }

  // The click is remembered: quiet, and no longer Ready or waiting for the person.
  if (pendingMerge && needsYouKind === null && reviewBlockedByCardId === null && !activeStall &&
      !(state === "reviewing" && (reviewLimit || reviewStopped))) {
    tone = item?.state === "ready" ? "queued" : "working";
    statusLabel = waitingMergeText(pendingMerge, strings);
  }
  // A Reviewing Task keeps its own status, which names what the review waits for.
  const checkedAgain = state === "working" && !activeStall && isCheckedAgain(item);
  if (checkedAgain) statusLabel = strings.mergeWait.checkedAgain;

  const candidateActivity = normalizeTaskActivityValue(taskActivity);
  const activeSnapshot =
    candidateActivity !== null &&
    needsYouKind === null &&
    reviewBlockedByCardId === null &&
    (item ? isTaskWorkerRunning(item) : state === "working")
      ? candidateActivity
      : null;
  const activityParts = formatTaskActivityParts(activeSnapshot, {
    nowMs,
    localeOrStrings: strings,
  });
  const activity = activityParts?.activity ?? null;
  const activityLabel = activityParts?.activityLabel ?? null;
  const changedFiles = activityParts?.changedFiles ?? null;
  const changedFilesLabel = activityParts?.changedFilesLabel ?? null;
  const lastStepKind = activityParts?.lastStepKind ?? null;
  const lastStepLabel = activityParts?.lastStepLabel ?? null;
  const activitySummary = activityParts?.summary ?? null;

  let timeKind: TaskRowTimeKind = null;
  let elapsedLabel: string | null = null;
  let relativeTimeLabel: string | null = null;
  let timeTitle: string | null = null;
  let secondaryDurationNote: string | null = null;

  const isDependencyWait = item?.state === "waiting" && item.wait.reason === "dependency";
  if (LIVE_TIMER_TONES.has(tone) && !isDependencyWait) {
    const startIso = resolveTaskWorkStartIso(item, createdAt);
    elapsedLabel = formatElapsedDuration(startIso, nowMs, strings);
    timeKind = elapsedLabel ? "elapsed" : null;
    if (activeStall?.since) {
      const stallDuration = formatElapsedDuration(activeStall.since, nowMs, strings);
      if (stallDuration) {
        secondaryDurationNote = strings.legibility.stalledFor(stallDuration);
      }
    } else if (tone === "needs_you" && item?.state === "waiting") {
      const waitDuration = formatElapsedDuration(item.wait.since, nowMs, strings);
      if (waitDuration) {
        secondaryDurationNote = strings.legibility.waitingFor(waitDuration);
      }
    }
    const titleParts: string[] = [];
    const startedTooltip = formatTaskStartTooltip(startIso, { nowMs, strings });
    if (startedTooltip) titleParts.push(startedTooltip);
    if (secondaryDurationNote) titleParts.push(secondaryDurationNote);
    timeTitle = titleParts.length > 0 ? titleParts.join(" · ") : null;
  } else if (FINISHED_TIME_TONES.has(tone)) {
    const finishedAtIso = item
      ? item.state === "landed"
        ? item.landedAt
        : item.updatedAt
      : undefined;
    relativeTimeLabel = formatRelativeTimeAgo(finishedAtIso, nowMs, strings);
    timeKind = relativeTimeLabel ? "relative" : null;
    timeTitle = formatTaskTimestamp(finishedAtIso, { nowMs, strings });
  }

  const timeLabel = elapsedLabel ?? relativeTimeLabel;

  const hasWarningMark =
    item?.state === "ready" &&
    !pendingMerge &&
    (mergeRefusal !== null ||
      (item.checks.outcome === "partial" && !isCleanCheck(item.checks)) ||
      item.reviewVerdict?.outcome === "concern" ||
      item.reviewVerdict?.outcome === "not_reviewed");

  const worker = resolveTaskWorkerMark({
    choice: item ? { profileId: item.profileId, ...(item.model ? { model: item.model } : {}) } : null,
    profiles,
    agents,
    checksByProfileId,
    cachedModelNames,
    strings,
  });

  const tooltipParts = [strings.legibility.taskNumberTitle(taskNumber, title), statusLabel];
  if (activitySummary) {
    tooltipParts.push(activitySummary);
  }
  if (secondaryDurationNote) {
    tooltipParts.push(secondaryDurationNote);
  }
  if (worker.resolved) {
    tooltipParts.push(worker.label);
  }
  const tooltip = tooltipParts.join(" · ");

  return {
    workItemId,
    taskNumber,
    title,
    duplicateTitle,
    state,
    phase,
    tone,
    statusLabel,
    activity,
    activityLabel,
    changedFiles,
    changedFilesLabel,
    lastStepKind,
    lastStepLabel,
    activitySummary,
    needsYouKind,
    needsYouLabel,
    animated,
    timeKind,
    timeLabel,
    timeTitle,
    elapsedLabel,
    elapsedTitle: timeTitle,
    relativeTimeLabel,
    attempt,
    showAttempt,
    attemptReason,
    attemptLabel,
    reviewStopped,
    unreviewedReady,
    notReviewedReason,
    canContinue: state === "interrupted" && !item?.hostCheckRunning && !item?.coordinatorHandles,
    canMerge: state === "ready" && !pendingMerge,
    buildsOn: getTaskBuildsOnDisplay(item),
    mergeFirst: item?.mergeFirst ?? null,
    pendingMerge,
    checkedAgain,
    mergeFallback: item?.mergeFallback ?? null,
    conflictRepair,
    isMerging: state === "landing",
    hasWarningMark,
    stallSince: activeStall?.since ?? null,
    mergeConflict,
    mergeRefusal,
    mergeRebuild,
    failureOneLine,
    reviewBlockedByCardId,
    worker,
    tooltip,
  };
}

function inferFallbackStateFromCards(cards: readonly ConversationCard[]): WorkItem["state"] {
  for (let idx = cards.length - 1; idx >= 0; idx -= 1) {
    const card = cards[idx]!;
    if (card.kind === "task_landed") return "landed";
    if (card.kind === "task_failed") {
      return isLandRefusedCard(card) ? "ready" : "failed";
    }
    if (card.kind === "task_ready") return "ready";
    if (card.kind === "task_worker_finished") return "reviewing";
    if (card.kind === "task_created") return "working";
  }
  return "working";
}

function buildTitleFrequencyMap(
  workItems: readonly WorkItem[],
  entries: readonly ConversationEntry[],
): Map<string, number> {
  const titlesByWorkItem = new Map<string, string>();
  for (const item of workItems) {
    titlesByWorkItem.set(item.id, item.title);
  }
  for (const entry of entries) {
    if (entry.kind === "card" && entry.card.kind === "task_created" && !titlesByWorkItem.has(entry.card.workItemId)) {
      titlesByWorkItem.set(entry.card.workItemId, entry.card.title);
    }
  }
  const counts = new Map<string, number>();
  for (const title of titlesByWorkItem.values()) {
    const key = title.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Folds conversation entries into the passive legibility timeline:
 * - Lifecycle cards collapse into one live row per Task at its creation anchor.
 * - `task_routed` attaches quietly under the originating user message.
 * - Pending approvals and questions live exclusively in the tray (resolved approvals disappear from passive chat;
 *   resolved/cancelled questions collapse into a single muted Q/A line, absorbing their linked answer message).
 */
export function collectTaskLifecycleCards(
  entries: readonly ConversationEntry[],
): Map<string, ConversationCard[]> {
  const byWorkItem = new Map<string, ConversationCard[]>();
  for (const entry of entries) {
    if (entry.kind !== "card") continue;
    const card = entry.card;
    if (LIFECYCLE_CARD_KINDS.has(card.kind) && "workItemId" in card && card.workItemId) {
      const list = byWorkItem.get(card.workItemId) ?? [];
      list.push(card);
      byWorkItem.set(card.workItemId, list);
    }
  }
  return byWorkItem;
}

export function buildConversationTimeline(params: {
  entries: readonly ConversationEntry[];
  workItems: readonly WorkItem[];
  outcomes?: readonly TaskOutcome[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  disconnected?: boolean;
  reviewLimit?: string | null;
  taskActivities?: TaskActivityByWorkItem | null;
  nowMs?: number;
  strings?: StringsCatalog;
}): readonly ConversationTimelineItem[] {
  const {
    entries,
    workItems,
    outcomes = [],
    pendingDecisions: passedPending,
    profiles = [],
    agents = [],
    checksByProfileId,
    cachedModelNames,
    disconnected = false,
    reviewLimit,
    taskActivities,
    nowMs = Date.now(),
    strings = STRINGS,
  } = params;

  const pendingDecisions = passedPending ?? derivePendingDecisionsFromEntries(entries);
  const workItemsById = new Map(workItems.map(item => [item.id, item] as const));
  const titleCounts = buildTitleFrequencyMap(workItems, entries);

  // Pass 1: group lifecycle cards by workItemId and locate the anchor entry id per Task
  const lifecycleByWorkItem = new Map<string, ConversationCard[]>();
  const anchorEntryIdByWorkItem = new Map<string, string>();
  const routedByMessageId = new Map<string, RoutedChipViewModel[]>();
  const routedByEntryId = new Map<string, RoutedChipViewModel>();
  const entriesById = new Map(entries.map(entry => [entry.id, entry] as const));
  const answerMessageByQuestionCardId = new Map<string, ConversationMessageEntry>();
  const absorbedAnswerEntryIds = new Set<string>();

  for (const entry of entries) {
    if (entry.kind === "message" && entry.message.role === "user" && entry.message.questionCardId) {
      answerMessageByQuestionCardId.set(entry.message.questionCardId, entry);
      continue;
    }
    if (entry.kind !== "card") continue;
    const card = entry.card;

    if (LIFECYCLE_CARD_KINDS.has(card.kind) && "workItemId" in card && card.workItemId) {
      const list = lifecycleByWorkItem.get(card.workItemId) ?? [];
      list.push(card);
      lifecycleByWorkItem.set(card.workItemId, list);
      if (card.kind === "task_created") {
        anchorEntryIdByWorkItem.set(card.workItemId, entry.id);
      } else if (!anchorEntryIdByWorkItem.has(card.workItemId)) {
        anchorEntryIdByWorkItem.set(card.workItemId, entry.id);
      }
      continue;
    }

    if (card.kind === "task_routed") {
      const routedItem = workItemsById.get(card.workItemId);
      const title = routedItem?.title ?? strings.legibility.shortNumber(card.taskNumber);
      const isDuplicate = (titleCounts.get(title.trim().toLowerCase()) ?? 0) > 1;
      const chip: RoutedChipViewModel = {
        entryId: entry.id,
        workItemId: card.workItemId,
        taskNumber: card.taskNumber,
        title,
        showNumber: isDuplicate || !routedItem,
        delivery: card.delivery,
        ...(card.source ? { source: card.source } : {}),
        previousWorkItemId: card.previousWorkItemId,
        ...(card.reassignedTo ? { reassignedTo: card.reassignedTo } : {}),
      };
      routedByEntryId.set(entry.id, chip);
      const existing = routedByMessageId.get(card.messageId);
      if (existing) {
        existing.push(chip);
      } else {
        routedByMessageId.set(card.messageId, [chip]);
      }
    }
  }

  // Track which resolved questions absorb a user answer entry so the answer does not render twice
  for (const entry of entries) {
    if (entry.kind !== "card" || entry.card.kind !== "question" || !entry.card.resolution) continue;
    if (entry.card.resolution.status === "answered") {
      const linked =
        answerMessageByQuestionCardId.get(entry.id) ??
        (() => {
          const byMsg = entriesById.get(entry.card.resolution.messageId);
          return byMsg?.kind === "message" ? byMsg : undefined;
        })();
      if (linked) {
        absorbedAnswerEntryIds.add(linked.id);
      }
    }
  }

  // Pass 2: build ordered timeline
  const items: ConversationTimelineItem[] = [];
  const emittedTaskRowIds = new Set<string>();

  for (const entry of entries) {
    if (entry.kind === "message") {
      if (absorbedAnswerEntryIds.has(entry.id)) {
        continue;
      }
      const routedChips = routedByMessageId.get(entry.id) ?? [];
      items.push({
        kind: "message",
        id: entry.id,
        seq: entry.seq,
        entry,
        routedChip: routedChips[0] ?? null,
        routedChips,
      });
      continue;
    }

    const card = entry.card;

    if (LIFECYCLE_CARD_KINDS.has(card.kind) && "workItemId" in card && card.workItemId) {
      const workItemId = card.workItemId;
      if (anchorEntryIdByWorkItem.get(workItemId) === entry.id && !emittedTaskRowIds.has(workItemId)) {
        emittedTaskRowIds.add(workItemId);
        const item = workItemsById.get(workItemId);
        const lifecycleCards = lifecycleByWorkItem.get(workItemId) ?? [];
        const createdCard = lifecycleCards.find(
          (c): c is Extract<ConversationCard, { kind: "task_created" }> => c.kind === "task_created",
        );
        const taskNumber =
          item?.number ??
          ("taskNumber" in card ? card.taskNumber : createdCard?.taskNumber ?? 0);
        const rawTitle = item?.title ?? createdCard?.title ?? strings.legibility.shortNumber(taskNumber);
        const duplicateTitle = (titleCounts.get(rawTitle.trim().toLowerCase()) ?? 0) > 1;
        const row = deriveTaskRowViewModel({
          workItemId,
          taskNumber,
          item,
          allWorkItems: workItems,
          createdAt: entry.createdAt,
          lifecycleCards,
          outcomes,
          pendingDecisions,
          profiles,
          agents,
          checksByProfileId,
          cachedModelNames,
          duplicateTitle,
          disconnected,
          reviewLimit,
          taskActivity: taskActivities?.get(workItemId) ?? null,
          nowMs,
          strings,
        });
        items.push({
          kind: "task_row",
          id: `task-row:${workItemId}`,
          seq: entry.seq,
          createdAt: item?.createdAt ?? entry.createdAt,
          row,
        });
      }
      if (isLandRefusedCard(card)) {
        items.push({
          kind: "card",
          id: entry.id,
          seq: entry.seq,
          createdAt: entry.createdAt,
          entry,
        });
      }
      continue;
    }

    if (card.kind === "task_routed") {
      // Attached to its user message when present on the page; otherwise keep an inline chip
      if (!entriesById.has(card.messageId)) {
        const chip = routedByEntryId.get(entry.id);
        if (chip) {
          items.push({
            kind: "routed_chip",
            id: entry.id,
            seq: entry.seq,
            createdAt: entry.createdAt,
            chip,
          });
        }
      }
      continue;
    }

    if (card.kind === "acceptance_blocked") {
      items.push({ kind: "card", id: entry.id, seq: entry.seq, createdAt: entry.createdAt, entry });
      continue;
    }

    if (card.kind === "approval") {
      // Pending approvals belong in the tray; resolved approvals live in the Task panel.
      continue;
    }

    if (card.kind === "question") {
      if (card.resolution === null) {
        // Pending questions belong in the decisions tray directly above the live bar.
        continue;
      }
      const taskItem = card.workItemId ? workItemsById.get(card.workItemId) : undefined;
      const originLabel = taskItem
        ? taskItem.title
        : strings.legibility.coordinatorOrigin;
      if (card.resolution.status === "answered") {
        const answerEntry =
          answerMessageByQuestionCardId.get(entry.id) ??
          (() => {
            const byMsg = entriesById.get(card.resolution.messageId);
            return byMsg?.kind === "message" ? byMsg : undefined;
          })();
        const answerText =
          answerEntry?.message.text ?? strings.cards.questionAnswered;
        items.push({
          kind: "qa_line",
          id: entry.id,
          seq: entry.seq,
          createdAt: entry.createdAt,
          workItemId: card.workItemId,
          taskNumber: taskItem?.number,
          originLabel,
          questionText: questionCardText(card, strings),
          answerText: questionAnswerText(card, answerText, strings),
          cancelledByUserMessage: false,
          ...(answerEntry?.message.role === "user" && answerEntry.message.stopped && { stopped: true }),
          ...(answerEntry?.message.role === "user" && !answerEntry.message.stopped && answerEntry.message.held && { held: true }),
          status: "answered",
        });
      } else {
        const cancelledByUserMessage = !card.workItemId;
        items.push({
          kind: "qa_line",
          id: entry.id,
          seq: entry.seq,
          createdAt: entry.createdAt,
          workItemId: card.workItemId,
          taskNumber: taskItem?.number,
          originLabel,
          questionText: questionCardText(card, strings),
          answerText: null,
          cancelledByUserMessage,
          status: "cancelled",
        });
      }
      continue;
    }
  }

  return items;
}

const QUESTION_FENCE_OR_RULE_RE =
  /^(?:`{3,}.*|~{3,}.*|-(?:[ \t]*-){2,}|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,})$/;

/**
 * Returns the first non-empty line of a resolved/cancelled question that isn't
 * a code fence or horizontal rule, for the collapsed Q/A summary.
 */
export function firstQuestionSummaryLine(rawText: string): string {
  const lines = stripControlCodes(rawText)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(line => line.trim())
    .filter(line => line.length > 0);
  if (lines.length === 0) return "";
  return lines.find(line => !QUESTION_FENCE_OR_RULE_RE.test(line)) ?? lines[0]!;
}

function resolveLiveBarAcceptanceCheck(
  acceptanceChecks: ProjectConversation["acceptanceChecks"],
  nowMs: number,
  strings: StringsCatalog,
): LiveBarAcceptanceCheck | null {
  if (!acceptanceChecks || acceptanceChecks.length === 0) {
    return null;
  }
  const count = acceptanceChecks.length;
  let hasBaseline = false;
  let hasRevision = false;
  let earliestSince: string | null = null;
  let earliestMs = Number.POSITIVE_INFINITY;

  for (const check of acceptanceChecks) {
    if (check.phase === "baseline") {
      hasBaseline = true;
    } else {
      hasRevision = true;
    }
    const ms = Date.parse(check.since);
    if (Number.isFinite(ms) && ms < earliestMs) {
      earliestMs = ms;
      earliestSince = check.since;
    }
  }

  const phase: LiveBarAcceptanceCheck["phase"] =
    hasBaseline && hasRevision ? "mixed" : hasRevision ? "revision" : "baseline";
  const elapsedLabel = earliestSince
    ? formatElapsedDuration(earliestSince, nowMs, strings)
    : null;
  const startedTitle = earliestSince
    ? formatTaskStartTooltip(earliestSince, { nowMs, strings })
    : null;

  const baseText =
    count === 1
      ? phase === "revision"
        ? strings.coordinatorActivity.acceptanceCheckingRevision
        : strings.coordinatorActivity.acceptanceCheckingBaseline
      : phase === "baseline"
        ? strings.coordinatorActivity.acceptanceCheckingBaselineMany(count)
        : phase === "revision"
          ? strings.coordinatorActivity.acceptanceCheckingRevisionMany(count)
          : strings.coordinatorActivity.acceptanceCheckingMixedMany(count);

  return {
    count,
    phase,
    since: earliestSince,
    elapsedLabel,
    startedTitle,
    text: elapsedLabel ? `${baseText} · ${elapsedLabel}` : baseText,
  };
}

export function isRunningTaskForActivityDisplay(
  item: WorkItem,
  reviewLimit?: string | null,
): boolean {
  if (item.state === "working" || item.state === "landing") return true;
  if (item.state === "reviewing") {
    return getReviewApprovalBlockerCardId(item) === null && !reviewLimit && !item.reviewStopped;
  }
  return isCoordinatorHandledWorkItem(item);
}

function resolveRunningTaskFallbackLabel(
  item: WorkItem,
  strings: StringsCatalog,
): string {
  if (isCoordinatorHandledWorkItem(item)) {
    return strings.legibility.states.coordinatorHandling;
  }
  if (item.state === "landing") {
    return strings.legibility.states.merging;
  }
  if (item.state === "reviewing") {
    return item.phase ? getPhaseLabel(item.phase, strings) : strings.legibility.states.reviewing;
  }
  if (item.pendingMerge) {
    return waitingMergeText(item.pendingMerge, strings);
  }
  if (isCheckedAgain(item)) {
    return strings.mergeWait.checkedAgain;
  }
  if (item.phase) {
    return getPhaseLabel(item.phase, strings);
  }
  return strings.legibility.states.working;
}

/**
 * Formats one running Task's live activity line for the conversation live bar,
 * reusing the same `formatTaskActivityParts` and `workStartedAt` elapsed formatter as the Task row.
 */
export function buildLiveBarRunningTask(params: {
  item: WorkItem;
  allWorkItems?: readonly WorkItem[];
  taskActivity?: TaskActivityValue | string | null;
  pendingDecisions?: readonly PendingDecisionEntry[];
  disconnected?: boolean;
  nowMs?: number;
  strings?: StringsCatalog;
}): LiveBarRunningTask {
  const {
    item,
    allWorkItems,
    taskActivity = null,
    pendingDecisions = [],
    disconnected = false,
    nowMs = Date.now(),
    strings = STRINGS,
  } = params;
  const hasPendingDecision = pendingDecisions.some(
    decision => decision.card.workItemId === item.id,
  );
  const snapshot =
    !hasPendingDecision && isTaskWorkerRunning(item)
      ? normalizeTaskActivityValue(taskActivity)
      : null;
  const activityParts = formatTaskActivityParts(snapshot, {
    nowMs,
    localeOrStrings: strings,
  });
  const conflictRepair = resolveConflictRepair({ item, allWorkItems, strings });
  const conflictRepairLabel = conflictRepair?.label ?? null;
  const activityLabel = conflictRepairLabel
    ? (activityParts?.activityLabel ??
      (item.state === "reviewing"
        ? strings.legibility.states.reviewing
        : item.phase === "integrating" ||
            item.phase === "checking" ||
            item.phase === "acceptance"
          ? getPhaseLabel(item.phase, strings)
          : ""))
    : (activityParts?.activityLabel ?? resolveRunningTaskFallbackLabel(item, strings));
  const changedFiles = activityParts?.changedFiles ?? null;
  const changedFilesLabel = activityParts?.changedFilesLabel ?? null;
  const lastStepKind = activityParts?.lastStepKind ?? null;
  const lastStepLabel = activityParts?.lastStepLabel ?? null;
  const startIso = resolveTaskWorkStartIso(item);
  const elapsedLabel = formatElapsedDuration(startIso, nowMs, strings);
  const elapsedTitle = formatTaskStartTooltip(startIso, { nowMs, strings });
  const detailParts = [
    conflictRepairLabel,
    activityLabel,
    changedFilesLabel,
    lastStepLabel,
    elapsedLabel,
  ].filter((part): part is string => Boolean(part));
  const summary = `${strings.legibility.shortNumber(item.number)} ${detailParts.join(" · ")}`;

  return {
    workItemId: item.id,
    taskNumber: item.number,
    title: item.title,
    conflictRepairLabel,
    activity: activityParts?.activity ?? null,
    activityLabel,
    changedFiles,
    changedFilesLabel,
    lastStepKind,
    lastStepLabel,
    elapsedLabel,
    elapsedTitle,
    animated: !disconnected && !item.stall,
    summary,
  };
}

/**
 * Formats the compact second line of a running Task in the sidebar:
 * short activity + elapsed time (e.g. "正在改文件 · 1 分 12 秒") and, for a Task
 * built on top of an unmerged one, "基于 #n" / "On top of #n".
 * Returns `null` when disconnected or when the Task is not actively running.
 */
export function formatSidebarRunningTaskMeta(params: {
  item: WorkItem;
  allWorkItems?: readonly WorkItem[];
  taskActivity?: TaskActivityValue | string | null;
  disconnected?: boolean;
  reviewLimit?: string | null;
  nowMs?: number;
  strings?: StringsCatalog;
}): SidebarRunningTaskMeta | null {
  const {
    item,
    allWorkItems,
    taskActivity = null,
    disconnected = false,
    reviewLimit = null,
    nowMs = Date.now(),
    strings = STRINGS,
  } = params;
  if (disconnected || !isRunningTaskForActivityDisplay(item, reviewLimit)) {
    return null;
  }
  const snapshot = isTaskWorkerRunning(item) ? normalizeTaskActivityValue(taskActivity) : null;
  const activityParts = formatTaskActivityParts(snapshot, {
    nowMs,
    localeOrStrings: strings,
  });
  const conflictRepair = resolveConflictRepair({ item, allWorkItems, strings });
  let activityLabel: string;
  if (conflictRepair) {
    const secondary =
      activityParts?.activityLabel ??
      (item.state === "reviewing"
        ? strings.legibility.states.reviewing
        : item.phase === "integrating" ||
            item.phase === "checking" ||
            item.phase === "acceptance"
          ? getPhaseLabel(item.phase, strings)
          : null);
    activityLabel = secondary ? `${conflictRepair.label} · ${secondary}` : conflictRepair.label;
  } else {
    activityLabel =
      activityParts?.activityLabel ?? resolveRunningTaskFallbackLabel(item, strings);
  }
  const elapsedLabel = formatElapsedDuration(resolveTaskWorkStartIso(item), nowMs, strings);
  const primaryText = elapsedLabel ? `${activityLabel} · ${elapsedLabel}` : activityLabel;
  const buildsOn = getTaskBuildsOnDisplay(item);
  const buildsOnTaskNumber = buildsOn?.taskNumber ?? null;
  const buildsOnLabel =
    buildsOnTaskNumber !== null ? strings.chain.onTopOf(buildsOnTaskNumber) : null;
  const fullText = buildsOnLabel ? `${primaryText} · ${buildsOnLabel}` : primaryText;

  return {
    activityLabel,
    elapsedLabel,
    primaryText,
    buildsOnTaskNumber,
    buildsOnLabel,
    fullText,
  };
}

/**
 * Builds the view model for the single compact live bar above the composer.
 * Hidden when disconnected is false and coordinator activity, acceptance checks, and active task counts are idle.
 */
export function buildLiveBarViewModel(params: {
  coordinator: ProjectCoordinator | null;
  acceptanceChecks?: ProjectConversation["acceptanceChecks"];
  workItems: readonly WorkItem[];
  pendingDecisions: readonly PendingDecisionEntry[];
  taskActivities?: TaskActivityByWorkItem | null;
  reviewLimit?: string | null;
  disconnected?: boolean;
  /** When true (e.g. on the Board), only show coordinator activity and Stop without duplicating Task counts. */
  coordinatorOnly?: boolean;
  nowMs?: number;
  strings?: StringsCatalog;
}): LiveBarViewModel {
  const {
    coordinator,
    acceptanceChecks,
    workItems,
    pendingDecisions,
    taskActivities = null,
    reviewLimit = null,
    disconnected = false,
    coordinatorOnly = false,
    nowMs = Date.now(),
    strings = STRINGS,
  } = params;

  let workingCount = 0;
  let readyCount = 0;
  const runningWorkItems: WorkItem[] = [];
  const stoppedReviewItems: WorkItem[] = [];

  if (!coordinatorOnly) {
    for (const item of workItems) {
      if (item.state === "reviewing" && getReviewApprovalBlockerCardId(item) === null) {
        if (item.reviewStopped) {
          stoppedReviewItems.push(item);
          continue;
        }
        workingCount += 1;
        if (isRunningTaskForActivityDisplay(item, reviewLimit)) {
          runningWorkItems.push(item);
        }
      } else if (
        item.state === "working" ||
        item.state === "landing" ||
        isCoordinatorHandledWorkItem(item)
      ) {
        workingCount += 1;
        if (isRunningTaskForActivityDisplay(item, reviewLimit)) {
          runningWorkItems.push(item);
        }
      } else if (item.state === "ready") {
        if (!item.pendingMerge) readyCount += 1;
      }
    }
  }

  const liveBarPriority = (item: WorkItem): number => {
    if (item.state === "working" || item.state === "reviewing") return 0;
    if (item.state === "landing") return 1;
    return 2;
  };
  runningWorkItems.sort((a, b) => {
    const pDiff = liveBarPriority(a) - liveBarPriority(b);
    if (pDiff !== 0) return pDiff;
    return a.number - b.number;
  });
  const runningTasks = runningWorkItems
    .slice(0, LIVE_BAR_MAX_RUNNING_TASKS)
    .map(item =>
      buildLiveBarRunningTask({
        item,
        allWorkItems: workItems,
        taskActivity: taskActivities?.get(item.id) ?? null,
        pendingDecisions,
        disconnected,
        nowMs,
        strings,
      }),
    );
  const runningTasksOverflow = Math.max(0, runningWorkItems.length - runningTasks.length);
  const stoppedReviews: LiveBarStoppedReview[] = stoppedReviewItems
    .sort((a, b) => a.number - b.number)
    .map(item => ({
      workItemId: item.id,
      taskNumber: item.number,
      title: item.title,
      label: strings.task.reviewStoppedBrief,
    }));

  const needsYouCount = coordinatorOnly ? 0 : summarizeNeedsYou(workItems, pendingDecisions).count;

  const countParts: string[] = [];
  if (workingCount > 0) countParts.push(strings.legibility.liveCounts.working(workingCount));
  if (needsYouCount > 0) countParts.push(strings.legibility.liveCounts.needsYou(needsYouCount));
  if (readyCount > 0) countParts.push(strings.legibility.liveCounts.ready(readyCount));
  const countsText = countParts.length > 0 ? countParts.join(" · ") : null;

  const activeTurnId = !disconnected && coordinator?.activeTurnId ? coordinator.activeTurnId : null;
  const canStop = activeTurnId !== null;
  const coordinatorWasActive =
    coordinator !== null &&
    (coordinator.status === "starting" ||
      coordinator.status === "running" ||
      coordinator.status === "awaiting_approval" ||
      Boolean(coordinator.activeTurnId));

  let activityText: string | null = null;
  let activityAnimated = false;

  if (disconnected) {
    if (!coordinatorOnly || coordinatorWasActive) {
      activityText = strings.legibility.reconnectingLastKnown;
    }
    activityAnimated = false;
  } else {
    const liveActivity = formatCoordinatorLiveBarText(coordinator, {
      nowMs,
      canStop,
      strings,
    });
    if (liveActivity) {
      activityText = liveActivity.text;
      activityAnimated = liveActivity.animated;
    }
  }

  const acceptanceCheck = coordinatorOnly
    ? null
    : resolveLiveBarAcceptanceCheck(acceptanceChecks, nowMs, strings);

  const visible =
    (!coordinatorOnly && disconnected) ||
    activityText !== null ||
    runningTasks.length > 0 ||
    stoppedReviews.length > 0 ||
    countsText !== null ||
    canStop ||
    acceptanceCheck !== null;

  return {
    visible,
    disconnected,
    activityText,
    activityAnimated,
    activeTurnId,
    canStop,
    runningTasks,
    runningTasksOverflow,
    stoppedReviews,
    acceptanceCheck,
    countsText,
    workingCount,
    needsYouCount,
    readyCount,
  };
}

/**
 * Builds the view model for the needs-you tray anchored directly above the live bar.
 * Uses the shared `summarizeNeedsYou` rule so the tray's count matches the sidebar,
 * live bar, collapsed rail, and project list: open decision cards first (oldest first),
 * followed by Needs-you Tasks that have no open card (failed, interrupted, or blocked).
 */
export function buildDecisionsTrayViewModel(params: {
  pendingDecisions: readonly PendingDecisionEntry[];
  workItems: readonly WorkItem[];
  strings?: StringsCatalog;
}): DecisionsTrayViewModel {
  const { pendingDecisions, workItems, strings = STRINGS } = params;
  const summary = summarizeNeedsYou(workItems, pendingDecisions);
  if (summary.count === 0) {
    return {
      totalCount: 0,
      primary: null,
      rest: [],
      tasks: [],
      remainingCount: 0,
    };
  }

  const workItemsById = new Map(workItems.map(item => [item.id, item] as const));
  const items: DecisionTrayItemViewModel[] = summary.decisions.map(entry => {
    const workItem = entry.card.workItemId ? workItemsById.get(entry.card.workItemId) : undefined;
    const originLabel = workItem ? workItem.title : strings.legibility.coordinatorOrigin;
    const toolKind = entry.card.kind === "approval" ? entry.card.toolKind : undefined;
    return {
      entry,
      kind: entry.card.kind,
      originLabel,
      workItemId: entry.card.workItemId,
      taskNumber: workItem?.number,
      toolKind,
      toolKindLabel: formatToolKindLabel(toolKind, strings),
    };
  });

  const tasks: DecisionTrayTaskItemViewModel[] = summary.tasksWithoutCard.map(item => {
    const meta = getWorkItemStatusMeta(item, { allWorkItems: workItems });
    return {
      kind: "task",
      workItem: item,
      workItemId: item.id,
      taskNumber: item.number,
      title: item.title,
      statusLabel: meta.label,
      ...(meta.sublabel ? { sublabel: meta.sublabel } : {}),
      tone: meta.tone,
    };
  });

  const [primary, ...rest] = items;
  const remainingCount = primary ? rest.length + tasks.length : Math.max(0, tasks.length - 1);
  return {
    totalCount: summary.count,
    primary: primary ?? null,
    rest,
    tasks,
    remainingCount,
  };
}
