import type { BoardM8WithoutFeature } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type { BoardM8DispatchFn } from "./BoardM8Cards.js";

/** Running and waiting Tasks that name no feature, which the map can't show. */
export function WithoutFeatureSection({
  tasks,
  disconnected,
  locale,
  onDispatchM8,
  onShowApproval,
}: {
  tasks: readonly BoardM8WithoutFeature[];
  disconnected: boolean;
  locale?: UiLocale;
  onDispatchM8: BoardM8DispatchFn;
  onShowApproval?: (cardId: string) => void;
}) {
  if (tasks.length === 0) return null;
  const strings = getStrings(locale);
  return (
    <section className="board-rail-section" data-board-section="without-feature">
      <h3 className="board-rail-section-title">{strings.waiting.withoutFeatureTitle}</h3>
      <ul className="board-m8-coming-up-list">
        {tasks.map(task => {
          const running = task.state.code === "working" || task.state.code === "reviewing" || task.state.code === "landing";
          return (
            <li key={task.workItemId} className="board-m8-coming-up-item" data-without-feature={task.workItemId}>
              <div className="board-m8-coming-up-row">
                <button
                  type="button"
                  className="board-m8-task-link"
                  disabled={!task.openIntent.enabled}
                  title={task.openIntent.disabledReason ?? task.title}
                  onClick={() => void onDispatchM8({ intent: task.openIntent })}
                >
                  {running && (
                    <span
                      className="board-pulse-dot board-without-feature-dot"
                      data-executing={task.executing && !disconnected ? "true" : "false"}
                      aria-hidden="true"
                    />
                  )}
                  <span className="board-m8-task-number">{task.label}</span>
                  <span className="board-m8-task-title">{task.title}</span>
                </button>
                <span className="board-m8-state-pill">{task.state.text}</span>
              </div>
              {running && !task.executing && !task.blockedBy && (
                <div className="board-m8-coming-up-blocker">{strings.waiting.notRunning}</div>
              )}
              {task.blockedBy?.kind === "coordinator_approval" && (
                <button
                  type="button"
                  className="board-m8-review-blocked"
                  data-review-blocked-by={task.blockedBy.cardId}
                  onClick={() => onShowApproval?.(task.blockedBy!.cardId)}
                >
                  <span>{strings.approvalContext.reviewWaitingForApproval}</span>
                  <span className="board-m8-review-blocked-link">{strings.approvalContext.showApproval}</span>
                </button>
              )}
              {task.blocker ? (
                <div className="board-m8-coming-up-blocker">{task.blocker.text}</div>
              ) : (
                task.state.code === "waiting" && task.dependsOnNumbers.length > 0 && (
                  <div className="board-m8-coming-up-blocker">
                    {strings.board.m8.dependsOnPrefix}: {task.dependsOnNumbers.map(number => `#${number}`).join(", ")}
                  </div>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
