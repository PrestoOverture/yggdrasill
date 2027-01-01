import {
  taskActivitySchema,
  type TaskActivity,
  type TaskActivitySignal,
  type WorkItem,
} from "@ygg/protocol";
import { getStrings, STRINGS, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { isCheckedAgain } from "./pending-merge.js";

export type TaskActivityByWorkItem = ReadonlyMap<string, TaskActivity>;
export type TaskActivityByProject = ReadonlyMap<string, TaskActivityByWorkItem>;

export const EMPTY_TASK_ACTIVITIES: TaskActivityByProject = new Map();

const KNOWN_TASK_ACTIVITIES: ReadonlySet<string> = new Set(taskActivitySchema.options);

export function isKnownTaskActivity(value: unknown): value is TaskActivity {
  return typeof value === "string" && KNOWN_TASK_ACTIVITIES.has(value);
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
  signal: Pick<TaskActivitySignal, "projectId" | "workItemId"> & {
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

  if (!isKnownTaskActivity(activity)) {
    return state;
  }

  if (projectMap?.get(workItemId) === activity) {
    return state;
  }

  const nextProjectMap = new Map(projectMap);
  nextProjectMap.set(workItemId, activity);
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
 * Resolves the active `TaskActivity` to display for a Task, or `null` when it has none,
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
  const raw = params.activities?.get(params.workItemId);
  if (!isKnownTaskActivity(raw)) return null;
  if (params.hasPendingDecision) return null;
  if (params.workItem) {
    return isTaskWorkerRunning(params.workItem) ? raw : null;
  }
  return params.boardWorkerRunning ? raw : null;
}

/** Formats a `TaskActivity` in plain short words, or `null` for `null`/unknown kinds. */
export function formatTaskActivity(
  activity: TaskActivity | string | null | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!isKnownTaskActivity(activity)) return null;
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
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
