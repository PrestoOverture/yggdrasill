import {
  taskActivitySchema,
  type TaskActivity,
  type TaskActivitySignal,
  type TaskStep,
  type WorkItem,
} from "@ygg/protocol";
import { getStrings, STRINGS, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { isCheckedAgain } from "./pending-merge.js";

/** Silent threshold (ms) before showing what the worker finished last in a Task row (0 = immediate). */
export const TASK_LAST_STEP_SILENT_MS = 0;

/** A finished step stays beside a thinking agent only while it is this fresh. */
export const THINKING_FRESH_STEP_MS = 30_000;

/** A sign within this window reads as making progress (allows for the 5s server throttle). */
export const THINKING_RECENT_SIGN_MS = 15_000;

/** After this long without any sign, a thinking agent says how long nothing arrived. */
export const THINKING_SILENT_THRESHOLD_MS = 60_000;

/** Minimum interval (ms) between rapid live task-activity commits so fast steps do not flicker the row. */
export const TASK_ACTIVITY_COALESCE_MS = 350;

export type ThinkingSign = {
  kind: "recent" | "silent";
  label: string;
};

export type TaskActivitySnapshot = {
  activity: TaskActivity;
  lastStep?: TaskStep;
  changedFiles?: number;
  turnStartedAt?: string;
  lastSignAt?: string;
};

export type TaskActivityValue = TaskActivity | TaskActivitySnapshot;
export type TaskActivityByWorkItem = ReadonlyMap<string, TaskActivityValue>;
export type TaskActivityByProject = ReadonlyMap<string, TaskActivityByWorkItem>;

export const EMPTY_TASK_ACTIVITIES: TaskActivityByProject = new Map();

const KNOWN_TASK_ACTIVITIES: ReadonlySet<string> = new Set(taskActivitySchema.options);

export function isKnownTaskActivity(value: unknown): value is TaskActivity {
  return typeof value === "string" && KNOWN_TASK_ACTIVITIES.has(value);
}

export function normalizeTaskActivityValue(
  value: TaskActivityValue | string | null | undefined,
): TaskActivitySnapshot | null {
  if (!value) return null;
  if (typeof value === "string") {
    return isKnownTaskActivity(value) ? { activity: value } : null;
  }
  if (!isKnownTaskActivity(value.activity)) return null;
  const rawLastStepKind: unknown = value.lastStep?.kind;
  const lastStep =
    value.lastStep &&
    isKnownTaskActivity(rawLastStepKind) &&
    rawLastStepKind !== "thinking" &&
    typeof value.lastStep.at === "string"
      ? value.lastStep
      : undefined;
  const changedFiles =
    typeof value.changedFiles === "number" &&
    Number.isInteger(value.changedFiles) &&
    value.changedFiles >= 0
      ? value.changedFiles
      : undefined;
  const turnStartedAt =
    typeof value.turnStartedAt === "string" ? value.turnStartedAt : undefined;
  const lastSignAt =
    typeof value.lastSignAt === "string" ? value.lastSignAt : undefined;
  return {
    activity: value.activity,
    ...(lastStep ? { lastStep } : {}),
    ...(changedFiles !== undefined ? { changedFiles } : {}),
    ...(turnStartedAt ? { turnStartedAt } : {}),
    ...(lastSignAt ? { lastSignAt } : {}),
  };
}

function sameTaskActivitySnapshot(
  prev: TaskActivityValue | undefined,
  next: TaskActivitySnapshot,
): boolean {
  const norm = normalizeTaskActivityValue(prev);
  if (!norm) return false;
  return (
    norm.activity === next.activity &&
    norm.changedFiles === next.changedFiles &&
    norm.lastStep?.kind === next.lastStep?.kind &&
    norm.lastStep?.at === next.lastStep?.at &&
    norm.turnStartedAt === next.turnStartedAt &&
    norm.lastSignAt === next.lastSignAt
  );
}

/** Drops all live Task activities across every project (called on `m8_ready`). */
export function clearAllTaskActivities(): TaskActivityByProject {
  return EMPTY_TASK_ACTIVITIES;
}

/**
 * Applies one live `m8_task_activity` signal to the per-project map.
 * Unknown activity kinds are ignored without error; `null` clears that Task's activity.
 * Projects stay isolated so two projects never mix.
 */
export function applyTaskActivitySignal(
  state: TaskActivityByProject,
  signal: Pick<
    TaskActivitySignal,
    "projectId" | "workItemId" | "lastStep" | "changedFiles" | "turnStartedAt" | "lastSignAt"
  > & {
    activity: TaskActivity | string | null;
  },
): TaskActivityByProject {
  const { projectId, workItemId, activity } = signal;
  if (!projectId || !workItemId) return state;

  const projectMap = state.get(projectId);
  if (activity === null) {
    if (!projectMap || !projectMap.has(workItemId)) return state;
    const nextProjectMap = new Map(projectMap);
    nextProjectMap.delete(workItemId);
    const next = new Map(state);
    if (nextProjectMap.size === 0) {
      next.delete(projectId);
    } else {
      next.set(projectId, nextProjectMap);
    }
    return next;
  }

  const snapshot = normalizeTaskActivityValue({
    activity: activity as TaskActivity,
    ...(signal.lastStep ? { lastStep: signal.lastStep } : {}),
    ...(signal.changedFiles !== undefined ? { changedFiles: signal.changedFiles } : {}),
    ...(signal.turnStartedAt ? { turnStartedAt: signal.turnStartedAt } : {}),
    ...(signal.lastSignAt ? { lastSignAt: signal.lastSignAt } : {}),
  });
  if (!snapshot) {
    return state;
  }

  if (sameTaskActivitySnapshot(projectMap?.get(workItemId), snapshot)) {
    return state;
  }

  const storedValue: TaskActivityValue =
    snapshot.lastStep === undefined &&
    snapshot.changedFiles === undefined &&
    snapshot.turnStartedAt === undefined &&
    snapshot.lastSignAt === undefined
      ? snapshot.activity
      : snapshot;
  const nextProjectMap = new Map(projectMap);
  nextProjectMap.set(workItemId, storedValue);
  const next = new Map(state);
  next.set(projectId, nextProjectMap);
  return next;
}

export function getProjectTaskActivities(
  state: TaskActivityByProject,
  projectId: string | null | undefined,
): TaskActivityByWorkItem | undefined {
  return projectId ? state.get(projectId) : undefined;
}

/**
 * True only while a Task's worker turn is running: not while waiting for an answer or
 * approval, not while being integrated/checked/accepted/reviewed, and not after the turn ends.
 */
export function isTaskWorkerRunning(
  item: WorkItem | undefined,
  options?: { hasPendingDecision?: boolean },
): boolean {
  if (!item) return false;
  if (options?.hasPendingDecision) return false;
  if (item.state !== "working") return false;
  if (
    item.phase !== undefined &&
    item.phase !== "worker" &&
    item.phase !== "repairing"
  ) {
    return false;
  }
  if (item.pendingMerge || isCheckedAgain(item)) return false;
  return true;
}

/**
 * Resolves the active `TaskActivitySnapshot` to display for a Task, or `null` when it has none,
 * the kind is unknown, or its worker is not currently running.
 */
export function resolveTaskActivitySnapshot(params: {
  workItemId: string;
  activities?: TaskActivityByWorkItem | null;
  workItem?: WorkItem;
  hasPendingDecision?: boolean;
  /** Fallback when `workItem` is unavailable (e.g. Board scene rendered without live WorkItems). */
  boardWorkerRunning?: boolean;
}): TaskActivitySnapshot | null {
  const snapshot = normalizeTaskActivityValue(params.activities?.get(params.workItemId));
  if (!snapshot) return null;
  if (params.hasPendingDecision) return null;
  if (params.workItem) {
    return isTaskWorkerRunning(params.workItem) ? snapshot : null;
  }
  return params.boardWorkerRunning ? snapshot : null;
}

/**
 * Resolves the active `TaskActivity` kind to display for a Task, or `null` when it has none,
 * the kind is unknown, or its worker is not currently running.
 */
export function resolveTaskActivity(params: {
  workItemId: string;
  activities?: TaskActivityByWorkItem | null;
  workItem?: WorkItem;
  hasPendingDecision?: boolean;
  /** Fallback when `workItem` is unavailable (e.g. Board scene rendered without live WorkItems). */
  boardWorkerRunning?: boolean;
}): TaskActivity | null {
  return resolveTaskActivitySnapshot(params)?.activity ?? null;
}

function resolveStrings(localeOrStrings?: UiLocale | StringsCatalog): StringsCatalog {
  return typeof localeOrStrings === "string"
    ? getStrings(localeOrStrings)
    : (localeOrStrings ?? STRINGS);
}

/** Formats a `TaskActivity` in plain short words, or `null` for `null`/unknown kinds. */
export function formatTaskActivity(
  activity: TaskActivity | string | null | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!isKnownTaskActivity(activity)) return null;
  const strings = resolveStrings(localeOrStrings);
  switch (activity) {
    case "thinking":
      return strings.taskActivity.thinking;
    case "read":
      return strings.taskActivity.read;
    case "edit":
    case "delete":
    case "move":
      return strings.taskActivity.edit;
    case "search":
      return strings.taskActivity.search;
    case "execute":
      return strings.taskActivity.execute;
    case "fetch":
      return strings.taskActivity.fetch;
    case "switch_mode":
    case "other":
      return strings.taskActivity.working;
  }
}

/** Formats how long ago a recent step finished ("40s ago" / "40 秒前", "2m ago" / "2 分钟前"). */
export function formatStepAgo(
  atIso: string | undefined,
  nowMs: number,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!atIso) return null;
  const atMs = Date.parse(atIso);
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - atMs) / 1000));
  const strings = resolveStrings(localeOrStrings);
  if (diffSec < 60) {
    return strings.taskActivity.stepAgo.seconds(diffSec);
  }
  const totalMins = Math.floor(diffSec / 60);
  if (totalMins < 60) {
    return strings.taskActivity.stepAgo.minutes(totalMins);
  }
  const totalHours = Math.floor(totalMins / 60);
  return strings.taskActivity.stepAgo.hours(totalHours);
}

/** Formats the kind of a finished worker step ("改文件" / "edited files"). */
export function formatTaskStepKind(
  kind: TaskStep["kind"] | string | null | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!isKnownTaskActivity(kind) || kind === "thinking") return null;
  const strings = resolveStrings(localeOrStrings);
  switch (kind) {
    case "read":
      return strings.taskActivity.stepKinds.read;
    case "edit":
    case "delete":
    case "move":
      return strings.taskActivity.stepKinds.edit;
    case "search":
      return strings.taskActivity.stepKinds.search;
    case "execute":
      return strings.taskActivity.stepKinds.execute;
    case "fetch":
      return strings.taskActivity.stepKinds.fetch;
    case "switch_mode":
    case "other":
      return strings.taskActivity.stepKinds.working;
  }
}

/** Formats a positive changed-file count ("已改 12 个文件" / "12 files changed"), or null for 0/absent. */
export function formatTaskChangedFiles(
  changedFiles: number | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (typeof changedFiles !== "number" || !Number.isInteger(changedFiles) || changedFiles <= 0) {
    return null;
  }
  return resolveStrings(localeOrStrings).taskActivity.changedFiles(changedFiles);
}

/** True while a finished step is recent enough to stand beside a thinking agent. */
export function isFreshStep(
  atIso: string | undefined,
  nowMs: number,
  maxAgeMs: number = THINKING_FRESH_STEP_MS,
): boolean {
  if (!atIso || !Number.isFinite(nowMs)) return false;
  const atMs = Date.parse(atIso);
  if (!Number.isFinite(atMs)) return false;
  return Math.max(0, nowMs - atMs) < maxAgeMs;
}

/**
 * Shared helper for both the coordinator's live bar and the Task row while thinking:
 * tells recent signs ("making progress" / "有新进展") from a minute or more of silence
 * ("nothing for 1 min" / "1 分钟没有动静"). Before the first sign, silence counts from
 * `turnStartedAt` (or `lastStepAt` in older payloads without `lastSignAt`).
 */
export function formatThinkingSign(
  times: { lastSignAt?: string; turnStartedAt?: string; lastStepAt?: string },
  nowMs: number,
  localeOrStrings?: UiLocale | StringsCatalog,
): ThinkingSign | null {
  if (!Number.isFinite(nowMs)) return null;
  const strings = resolveStrings(localeOrStrings);
  const formatSilence = (silenceMs: number): ThinkingSign | null => {
    if (silenceMs < THINKING_SILENT_THRESHOLD_MS) return null;
    const totalMins = Math.floor(silenceMs / 60_000);
    const label =
      totalMins < 60
        ? strings.taskActivity.silentMinutes(totalMins)
        : strings.taskActivity.silentHours(Math.floor(totalMins / 60), totalMins % 60);
    return { kind: "silent", label };
  };

  const signMs = times.lastSignAt ? Date.parse(times.lastSignAt) : Number.NaN;
  if (Number.isFinite(signMs)) {
    const ageMs = Math.max(0, nowMs - signMs);
    if (ageMs <= THINKING_RECENT_SIGN_MS) {
      return { kind: "recent", label: strings.taskActivity.makingProgress };
    }
    return formatSilence(ageMs);
  }

  const fallbackIso = times.lastStepAt ?? times.turnStartedAt;
  const fallbackMs = fallbackIso ? Date.parse(fallbackIso) : Number.NaN;
  if (Number.isFinite(fallbackMs)) {
    return formatSilence(Math.max(0, nowMs - fallbackMs));
  }
  return null;
}

/**
 * Formats a worker's last finished step ("上一步：改文件，5 秒前" / "Last step: edited files, 5s ago").
 * Shown while fresh (under 30 s) so its growing age never reads as a hang.
 */
export function formatTaskLastStep(
  lastStep: TaskStep | undefined,
  nowMs: number,
  localeOrStrings?: UiLocale | StringsCatalog,
  silentThresholdMs: number = TASK_LAST_STEP_SILENT_MS,
): string | null {
  if (!lastStep) return null;
  const atMs = Date.parse(lastStep.at);
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs)) return null;
  if (silentThresholdMs > 0 && nowMs - atMs < silentThresholdMs) return null;
  if (!isFreshStep(lastStep.at, nowMs)) return null;
  const stepLabel = formatTaskStepKind(lastStep.kind, localeOrStrings);
  const ago = formatStepAgo(lastStep.at, nowMs, localeOrStrings);
  if (!stepLabel || !ago) return null;
  return resolveStrings(localeOrStrings).taskActivity.lastStep(stepLabel, ago);
}

export type TaskActivitySignalInput = Pick<
  TaskActivitySignal,
  "projectId" | "workItemId" | "lastStep" | "changedFiles" | "turnStartedAt" | "lastSignAt"
> & {
  activity: TaskActivity | string | null;
};

export type TaskActivityCoalescer = {
  push: (signal: TaskActivitySignalInput) => void;
  clearAll: () => void;
  dispose: () => void;
};

/**
 * Coalesces rapid `m8_task_activity` bursts per Task so fast tool steps do not flicker
 * the Task row while still committing the first step and clearing (`activity: null`) at once.
 */
export function createTaskActivityCoalescer<TTimer = ReturnType<typeof setTimeout>>(options: {
  onCommit: (signal: TaskActivitySignalInput) => void;
  minIntervalMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, delayMs: number) => TTimer;
  clearTimer?: (handle: TTimer) => void;
}): TaskActivityCoalescer {
  const {
    onCommit,
    minIntervalMs = TASK_ACTIVITY_COALESCE_MS,
    now = Date.now,
    setTimer = (fn, delayMs) => setTimeout(fn, delayMs) as unknown as TTimer,
    clearTimer = handle => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
  } = options;

  const lastCommitMsByKey = new Map<string, number>();
  const pendingByKey = new Map<string, { signal: TaskActivitySignalInput; timer: TTimer }>();

  function keyOf(signal: TaskActivitySignalInput): string {
    return `${signal.projectId}\0${signal.workItemId}`;
  }

  function cancelKey(key: string) {
    const pending = pendingByKey.get(key);
    if (!pending) return;
    clearTimer(pending.timer);
    pendingByKey.delete(key);
  }

  function clearAll() {
    for (const pending of pendingByKey.values()) {
      clearTimer(pending.timer);
    }
    pendingByKey.clear();
    lastCommitMsByKey.clear();
  }

  function push(signal: TaskActivitySignalInput) {
    if (!signal.projectId || !signal.workItemId) return;
    const key = keyOf(signal);

    if (signal.activity === null) {
      cancelKey(key);
      lastCommitMsByKey.delete(key);
      onCommit(signal);
      return;
    }

    const currentNow = now();
    const lastCommit = lastCommitMsByKey.get(key);
    if (minIntervalMs <= 0 || lastCommit === undefined || currentNow - lastCommit >= minIntervalMs) {
      cancelKey(key);
      lastCommitMsByKey.set(key, currentNow);
      onCommit(signal);
      return;
    }

    const existing = pendingByKey.get(key);
    if (existing) {
      existing.signal = signal;
      return;
    }

    const delayMs = Math.max(1, minIntervalMs - (currentNow - lastCommit));
    const entry = {
      signal,
      timer: setTimer(() => {
        const latest = pendingByKey.get(key);
        if (!latest) return;
        pendingByKey.delete(key);
        lastCommitMsByKey.set(key, now());
        onCommit(latest.signal);
      }, delayMs),
    };
    pendingByKey.set(key, entry);
  }

  return {
    push,
    clearAll,
    dispose: clearAll,
  };
}

export type FormattedTaskActivityParts = {
  activity: TaskActivity;
  activityLabel: string;
  changedFiles: number | null;
  changedFilesLabel: string | null;
  lastStepKind: TaskStep["kind"] | null;
  lastStepLabel: string | null;
  thinkingSignKind: ThinkingSign["kind"] | null;
  thinkingSignLabel: string | null;
  summary: string;
};

/**
 * Formats a Task's live activity snapshot into its individual parts and combined summary:
 * e.g. "思考中 · 已改 12 个文件 · 有新进展".
 */
export function formatTaskActivityParts(
  snapshot: TaskActivitySnapshot | null | undefined,
  options: {
    nowMs?: number;
    localeOrStrings?: UiLocale | StringsCatalog;
  } = {},
): FormattedTaskActivityParts | null {
  if (!snapshot) return null;
  const { nowMs = Date.now(), localeOrStrings } = options;
  const activityLabel = formatTaskActivity(snapshot.activity, localeOrStrings);
  if (!activityLabel) return null;
  const changedFilesLabel = formatTaskChangedFiles(snapshot.changedFiles, localeOrStrings);
  const thinking = snapshot.activity === "thinking";
  const lastStepLabel = thinking
    ? formatTaskLastStep(snapshot.lastStep, nowMs, localeOrStrings)
    : null;
  const thinkingSign = thinking
    ? formatThinkingSign(
        {
          lastSignAt: snapshot.lastSignAt,
          turnStartedAt: snapshot.turnStartedAt,
          lastStepAt: snapshot.lastStep?.at,
        },
        nowMs,
        localeOrStrings,
      )
    : null;
  const parts = [
    activityLabel,
    changedFilesLabel,
    lastStepLabel,
    thinkingSign?.label,
  ].filter((part): part is string => Boolean(part));
  return {
    activity: snapshot.activity,
    activityLabel,
    changedFiles:
      typeof snapshot.changedFiles === "number" && snapshot.changedFiles > 0
        ? snapshot.changedFiles
        : null,
    changedFilesLabel,
    lastStepKind: lastStepLabel && snapshot.lastStep ? snapshot.lastStep.kind : null,
    lastStepLabel,
    thinkingSignKind: thinkingSign?.kind ?? null,
    thinkingSignLabel: thinkingSign?.label ?? null,
    summary: parts.join(" · "),
  };
}

/** Minimum interval between automatic checkout-diff refetches while a Task is running. */
export const TASK_DIFF_REFETCH_MIN_INTERVAL_MS = 3_000;

/**
 * Returns a stable fingerprint for a Task's checkout-diff triggers (`lastStep` and `changedFiles`).
 * Used to refetch an open running Task's Diff tab when the worker finishes a step or edits files.
 */
export function getTaskDiffRefreshFingerprint(
  value: TaskActivityValue | string | null | undefined,
): string | null {
  const snapshot = normalizeTaskActivityValue(value);
  if (!snapshot) return null;
  if (!snapshot.lastStep && snapshot.changedFiles === undefined) return null;
  return `${snapshot.lastStep?.kind ?? ""}:${snapshot.lastStep?.at ?? ""}|${snapshot.changedFiles ?? ""}`;
}

/**
 * Snapshot of what was known for a Task when its detail was last requested,
 * used so entering or watching the Diff tab refreshes stale details once
 * without looping if the server's answer lags behind.
 */
export type TaskDiffFetchRecord = {
  requestedFingerprint: string | null;
  requestedWorkState: WorkItem["state"] | null;
  requestedCandidateSha: string | null;
  lastFetchAtMs: number;
};

/**
 * Computes how long (in ms) to wait before refetching a Task's detail for the Diff tab.
 *
 * - Returns `0` immediately when entering the Diff tab and the shown detail is older
 *   than the latest known step/file-count fingerprint (or no record exists yet for an
 *   unfinished/running detail).
 * - Returns `0` immediately once after the worker has ended (`liveWorkState !== "working"`)
 *   while the shown detail is still unfinished, still says `"working"`, or has an older
 *   `candidateSha` — and never loops for the same `(liveWorkState, liveCandidateSha)` even
 *   if the server's response lags behind.
 * - While staying on the Diff tab for a running Task, throttles fingerprint-driven
 *   refetches to at most once every `minIntervalMs`.
 * - Returns `null` when nothing has changed (no request on re-render).
 */
export function computeDiffTabRefetchDelayMs(params: {
  isDiffTabOpen: boolean;
  hasDetail: boolean;
  detailUnfinished: boolean;
  detailWorkState: WorkItem["state"] | null;
  detailCandidateSha: string | null;
  liveWorkState: WorkItem["state"] | null;
  liveCandidateSha: string | null;
  liveFingerprint: string | null;
  lastRequest: TaskDiffFetchRecord | null;
  enteringDiffTab: boolean;
  nowMs: number;
  minIntervalMs?: number;
}): number | null {
  if (!params.isDiffTabOpen || !params.hasDetail) return null;

  const last = params.lastRequest;
  const workerEnded = params.liveWorkState !== null && params.liveWorkState !== "working";

  if (workerEnded) {
    const detailIsStaleAfterEnd =
      params.detailUnfinished ||
      params.detailWorkState === "working" ||
      (params.liveCandidateSha !== null && params.liveCandidateSha !== params.detailCandidateSha);
    if (!detailIsStaleAfterEnd) return null;
    if (
      last &&
      last.requestedWorkState === params.liveWorkState &&
      last.requestedCandidateSha === params.liveCandidateSha
    ) {
      return null;
    }
    return 0;
  }

  const isRunningOrUnfinished = params.liveWorkState === "working" || params.detailUnfinished;
  if (!isRunningOrUnfinished) return null;

  if (!params.liveFingerprint) {
    // Entering Diff tab on an unfinished detail that hasn't been fetched yet (e.g. prefetched).
    if (params.enteringDiffTab && !last && params.detailUnfinished) return 0;
    return null;
  }

  if (last && params.liveFingerprint === last.requestedFingerprint) {
    return null;
  }

  if (params.enteringDiffTab || !last || last.lastFetchAtMs <= 0) {
    return 0;
  }

  const minInterval = params.minIntervalMs ?? TASK_DIFF_REFETCH_MIN_INTERVAL_MS;
  const elapsed = params.nowMs - last.lastFetchAtMs;
  if (elapsed >= minInterval) return 0;
  return Math.max(0, minInterval - elapsed);
}

/**
 * Computes how long (in ms) to wait before refetching a running Task's Diff tab.
 * Returns `null` when no refetch is needed (tab closed, Task not running, or fingerprint unchanged).
 */
export function computeRunningDiffRefetchDelayMs(params: {
  isDiffTabOpen: boolean;
  isTaskRunningOrUnfinished: boolean;
  prevFingerprint: string | null;
  nextFingerprint: string | null;
  lastFetchAtMs: number;
  nowMs: number;
  minIntervalMs?: number;
}): number | null {
  if (!params.isDiffTabOpen || !params.isTaskRunningOrUnfinished) return null;
  if (!params.nextFingerprint || params.nextFingerprint === params.prevFingerprint) return null;
  const minInterval = params.minIntervalMs ?? TASK_DIFF_REFETCH_MIN_INTERVAL_MS;
  const elapsed = params.nowMs - params.lastFetchAtMs;
  if (params.lastFetchAtMs <= 0 || elapsed >= minInterval) return 0;
  return Math.max(0, minInterval - elapsed);
}
