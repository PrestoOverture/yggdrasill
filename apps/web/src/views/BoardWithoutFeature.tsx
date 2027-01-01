import { useContext } from "react";
import type { BoardM8WithoutFeature, BoardScene, WorkItem } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import { resolveAlsoTouchedForTask } from "../state/board-m8.js";
import { isReviewStopped } from "../state/m8-checks.js";
import { formatDependencyWait } from "../state/merge-line.js";
import {
  formatTaskActivityParts,
  resolveTaskActivitySnapshot,
  type TaskActivityByWorkItem,
} from "../state/task-activity.js";
import type { BoardM8DispatchFn } from "./BoardM8Cards.js";
import { WaitingMergeLine, type TakeBackMergeFn } from "./PendingMerge.js";
import { WaitingClockContext } from "./WaitingTime.js";

/** Running and waiting Tasks that name no feature, which the map can't show. */
export function WithoutFeatureSection({
  tasks,
  scene,
  disconnected,
  locale,
  onDispatchM8,
  onShowApproval,
  workItemsById,
  taskActivities,
  pendingDecisionWorkItemIds,
  onTakeBack,
  reviewLimit,
}: {
  /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
  reviewLimit?: string | null;
  scene?: BoardScene;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  taskActivities?: TaskActivityByWorkItem;
  pendingDecisionWorkItemIds?: ReadonlySet<string>;
  onTakeBack?: TakeBackMergeFn;
  tasks: readonly BoardM8WithoutFeature[];
  disconnected: boolean;
  locale?: UiLocale;
  onDispatchM8: BoardM8DispatchFn;
  onShowApproval?: (cardId: string) => void;
}) {
  if (tasks.length === 0) return null;
  const strings = getStrings(locale);
  const nowMs = useContext(WaitingClockContext)();
  return (
    <section className="board-rail-section" data-board-section="without-feature">
      <h3 className="board-rail-section-title">{strings.waiting.withoutFeatureTitle}</h3>
      <ul className="board-m8-coming-up-list">
        {tasks.map(task => {
          const running = task.state.code === "working" || task.state.code === "reviewing" || task.state.code === "landing";
          const live = workItemsById?.get(task.workItemId);
          const stoppedReview = isReviewStopped(live) && !task.blockedBy;
          const limit = !stoppedReview && (live?.state ?? task.state.code) === "reviewing" && !task.blockedBy ? reviewLimit : null;
          const pausedReview = stoppedReview || Boolean(limit);
          const pendingMerge = live ? live.pendingMerge : task.pendingMerge;
          const taskLabel = strings.boardEvidence.taskRef(task.number);
          const stateText =
            task.state.code === "queued" || task.state.code === "waiting"
              ? strings.board.m8.upcomingState[task.state.code]
              : strings.task.status[task.state.code];
          const activitySnapshot = resolveTaskActivitySnapshot({
            workItemId: task.workItemId,
            activities: taskActivities,
            workItem: live,
            hasPendingDecision:
              Boolean(task.blockedBy) || Boolean(pendingDecisionWorkItemIds?.has(task.workItemId)),
            boardWorkerRunning:
              task.state.code === "working" && task.executing && !task.blockedBy && !pendingMerge,
          });
          const activityParts = formatTaskActivityParts(activitySnapshot, {
            nowMs,
            localeOrStrings: locale,
          });
          const activity = activityParts?.activity ?? null;
          const activityLabel = activityParts?.summary ?? null;
          const alsoTouched = resolveAlsoTouchedForTask(scene, task.workItemId, { locale });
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
                      data-executing={task.executing && !pausedReview && !disconnected ? "true" : "false"}
                      aria-hidden="true"
                    />
                  )}
                  <span className="board-m8-task-number">{taskLabel}</span>
                  <span className="board-m8-task-title">{task.title}</span>
                </button>
                {!pausedReview && <span className="board-m8-state-pill">{stateText}</span>}
              </div>
              {activityLabel && (
                <div className="board-working-task-activity" data-task-activity={activity ?? undefined}>
                  {activityLabel}
                </div>
              )}
              {alsoTouched && (
                <div className="board-also-touched" data-also-touched="true" title={alsoTouched.tooltip}>
                  {alsoTouched.text}
                </div>
              )}
              {pendingMerge && (
                <WaitingMergeLine
                  taskId={task.workItemId}
                  pendingMerge={pendingMerge}
                  onTakeBack={onTakeBack}
                  disabled={disconnected}
                  locale={locale}
                />
              )}
              {stoppedReview && (
                <div className="board-m8-coming-up-blocker" data-review-stopped="true">
                  {strings.task.reviewStoppedBrief}
                </div>
              )}
              {limit && <div className="board-m8-coming-up-blocker" data-review-limit="true">{limit}</div>}
              {running && !task.executing && !task.blockedBy && !pausedReview && (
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
              ) : task.dependency ? (
                <div className="board-m8-coming-up-blocker">
                  {formatDependencyWait(task.dependency, locale)}
                </div>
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
