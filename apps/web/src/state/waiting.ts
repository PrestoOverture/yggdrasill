import type { Project, ProjectWaiting, WorkItem } from "@ygg/protocol";
import { STRINGS, type StringsCatalog } from "../i18n/strings.js";
import { isCheckedAgain } from "./pending-merge.js";

// What waits for the person. The server counts; this only adds up and words it.

export function waitingCount(waiting: ProjectWaiting): number {
  return waiting.approvals + waiting.questions + waiting.ready + (waiting.tasks ?? 0);
}

/** The sum over all projects, or null while any project's number is unknown (older server). */
export function totalWaiting(projects: readonly Project[]): number | null {
  let total = 0;
  for (const project of projects) {
    if (!project.waiting) return null;
    total += waitingCount(project.waiting);
  }
  return total;
}

export const APP_TITLE = "Yggdrasill";

export function tabTitle(total: number | null): string {
  return total ? `(${total}) ${APP_TITLE}` : APP_TITLE;
}

/** "waiting 13 min", once it is a minute or more; null before that or without a time. */
export function formatWaiting(since: string | undefined, nowMs: number, strings: StringsCatalog = STRINGS): string | null {
  const minutes = Math.floor((nowMs - Date.parse(since ?? "")) / 60_000);
  if (!(minutes >= 1)) return null;
  if (minutes < 60) return strings.waiting.minutes(minutes);
  if (minutes < 24 * 60) return strings.waiting.hours(Math.floor(minutes / 60), minutes % 60);
  return strings.waiting.days(Math.floor(minutes / (24 * 60)));
}

export type ReadyLine = WorkItem;

/**
 * Ready, merging and waiting-to-merge Tasks by number, and those whose checks run again after the click was taken back:
 * a line keeps its place from the Merge click until it leaves.
 */
export function readyLines(workItems: readonly WorkItem[]): ReadyLine[] {
  return workItems
    .filter(item => item.state === "ready" || item.state === "landing" || item.pendingMerge || isCheckedAgain(item))
    .sort((a, b) => a.number - b.number);
}
