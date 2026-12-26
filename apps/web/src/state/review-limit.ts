import type { ProjectCoordinator } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { formatLimitTime } from "./m8-coordinator.js";

/**
 * What a Task in review says while the coordinator waits for the known reset time of a usage limit, or null.
 * The server ends the error at that time, so this doesn't compare it with the browser's clock.
 */
export function reviewLimitText(
  coordinator: Pick<ProjectCoordinator, "status" | "quotaError"> | null | undefined,
  locale: UiLocale = getUiLocale(),
): string | null {
  const resetsAt = coordinator?.status === "error" ? coordinator.quotaError?.resetsAt : undefined;
  const time = resetsAt && formatLimitTime(resetsAt, { reset: true, locale });
  return time ? getStrings(locale).task.reviewWaitsForLimit(time) : null;
}
