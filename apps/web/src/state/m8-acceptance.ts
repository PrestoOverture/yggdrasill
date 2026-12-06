import type { AcceptanceSummary, ConversationCard, TaskOutcome, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";

export function acceptanceResult(acceptance?: AcceptanceSummary) {
  return acceptance?.merged ?? acceptance?.patch;
}

export function acceptanceFailingCount(acceptance?: AcceptanceSummary) {
  const result = acceptanceResult(acceptance);
  return result ? result.counts.fail + result.counts.error : 0;
}

export function isCheckingAcceptance(item: Pick<WorkItem, "state" | "detail">): boolean {
  // The Task detail signals a running candidate gate while the package itself stays frozen.
  return item.state === "working" && (
    item.detail === "Running acceptance on the candidate" ||
    item.detail === "Checking an acceptance revision on the base"
  );
}

export function describeAcceptance(acceptance?: AcceptanceSummary, checking = false) {
  const result = acceptanceResult(acceptance);
  const status = acceptance?.packageExposed ? "exposed"
    : acceptance?.stalled ? "stalled"
    : (checking || acceptance?.state === "checking") ? "checking"
    : result
      ? (result.outcome === "pass" ? "passed" : result.outcome === "infra_error" ? "infra_error" : "failing")
      : (acceptance?.state === "infra_error" ? "infra_error" : "notRun");
  const count = acceptanceFailingCount(acceptance);
  const label = status === "failing"
    ? STRINGS.acceptance.failing(count > 0 ? count : undefined)
    : status === "infra_error"
      ? STRINGS.acceptance.infraError
      : STRINGS.acceptance[status];
  return {
    status,
    label,
    isolation: acceptance?.isolation,
    base: acceptance?.base?.counts,
  };
}

export function wasForceLanded(
  card: Extract<ConversationCard, { kind: "task_landed" }>,
  outcomes: readonly TaskOutcome[],
): boolean {
  return outcomes.some(outcome =>
    outcome.workItemId === card.workItemId &&
    outcome.candidateSha === card.candidateSha &&
    outcome.event === "landed" &&
    outcome.override === "acceptance_failed"
  );
}
