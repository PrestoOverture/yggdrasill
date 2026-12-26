import type { ProjectCoordinator } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { formatLimitTime } from "./m8-coordinator.js";

/**
 * What a Task in review says while the coordinator waits for the known reset time of a usage limit, or null.
 * `brief` is for lists and labels, where a long sentence would cut off the time.
 * The server ends the error at that time, so this doesn't compare it with the browser's clock.
 */
export function reviewLimitText(
  coordinator: Pick<ProjectCoordinator, "status" | "quotaError"> | null | undefined,
  { brief = false, locale = getUiLocale() }: { brief?: boolean; locale?: UiLocale } = {},
): string | null {
  const resetsAt = coordinator?.status === "error" ? coordinator.quotaError?.resetsAt : undefined;
  const time = resetsAt && formatLimitTime(resetsAt, { reset: true, locale });
  const { reviewWaitsUntil, reviewWaitsForLimit } = getStrings(locale).task;
  return time ? (brief ? reviewWaitsUntil : reviewWaitsForLimit)(time) : null;
}
