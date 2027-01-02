import { useMemo, useState, type ReactNode } from "react";
import type { PendingDecisionEntry, ProjectConversation, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  buildLiveBarViewModel,
  toggleExpandedCommandId,
  type DecisionTrayItemViewModel,
  type DecisionTrayTaskItemViewModel,
  type DecisionsTrayViewModel,
  type LiveBarViewModel,
} from "../state/m8-legibility.js";
import { isCoordinatorChanged } from "../state/coordinator-confirm.js";
import type { TaskActivityByWorkItem } from "../state/task-activity.js";
import { questionCardText } from "../state/task-confirmation.js";
import { localizeServerMessage } from "../state/server-messages.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import {
  ApprovalDecisionPanel,
  QuestionAnswerForm,
  ScrollableQuestionText,
  type AnswerOutcome,
} from "./M8DecisionControls.js";
import { useLiveClockNowMs, WaitingTime } from "./WaitingTime.js";

function DecisionTrayCard({
  item,
  busy,
  error,
  canResolve,
  commandExpanded,
  onToggleCommandExpanded,
  onOpenTask,
  onResolveApproval,
  onAnswerQuestion,
}: {
  item: DecisionTrayItemViewModel;
  busy: boolean;
  error: string | null;
  canResolve: boolean;
  commandExpanded: boolean;
  onToggleCommandExpanded: (cardId: string) => void;
  onOpenTask?: (workItemId: string) => void;
  onResolveApproval: (cardId: string, optionId: string) => Promise<void>;
  onAnswerQuestion: (cardId: string, text: string) => Promise<AnswerOutcome>;
}) {
  const { entry } = item;
  const headingId = `tray-decision-title-${entry.id}`;

  return (
    <div
      className="m8-tray-decision-card"
      data-tray-decision={entry.id}
      data-card-kind={entry.card.kind}
      data-card-id={entry.id}
    >
      <div className="m8-tray-decision-head">
        {item.workItemId && onOpenTask ? (
          <button
            type="button"
            className="m8-tray-origin-btn"
            title={
              item.taskNumber !== undefined
                ? STRINGS.legibility.taskNumberTitle(item.taskNumber, item.originLabel)
                : item.originLabel
            }
            onClick={() => onOpenTask(item.workItemId!)}
          >
            {item.originLabel}
          </button>
        ) : (
          <span className="m8-tray-origin-label" data-card-origin="coordinator">
            {item.originLabel}
          </span>
        )}
        <span className="m8-tray-head-side">
          <WaitingTime since={entry.createdAt} />
          <span className="m8-tray-kind-tag" data-decision-kind={item.kind}>
            {item.kind === "approval"
              ? STRINGS.legibility.states.needsApproval
              : STRINGS.legibility.states.needsReply}
          </span>
        </span>
      </div>

      {entry.card.kind === "approval" ? (
        <ApprovalDecisionPanel
          approvalKey={entry.id}
          commandText={entry.card.title}
          purpose={entry.card.purpose}
          touchesCheckout={entry.card.touchesCheckout}
          toolKind={entry.card.toolKind}
          headlineId={headingId}
          options={entry.card.options}
          busy={busy}
          canResolve={canResolve}
          expanded={commandExpanded}
          onToggleExpanded={() => onToggleCommandExpanded(entry.id)}
          onSelectOption={optionId => onResolveApproval(entry.id, optionId)}
        />
      ) : (
        <div className="m8-tray-question-body">
          <ScrollableQuestionText
            id={headingId}
            text={questionCardText(entry.card)}
            className="m8-tray-question-text m8-question-text"
          />
          <QuestionAnswerForm
            requestKey={entry.id}
            taskConfirmation={Boolean(entry.card.taskConfirmation)}
            shortAnswer={entry.card.shortAnswer}
            ariaLabelledBy={headingId}
            busy={busy}
            canAnswer={canResolve}
            onSubmitAnswer={text => onAnswerQuestion(entry.id, text)}
          />
        </div>
      )}

      {error && (
        <div className="form-error m8-tray-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

function DecisionTrayTaskRow({
  item,
  onOpenTask,
}: {
  item: DecisionTrayTaskItemViewModel;
  onOpenTask?: (workItemId: string) => void;
}) {
  const statusText = item.sublabel ?? item.statusLabel;
  const label = `${STRINGS.legibility.taskNumberTitle(item.taskNumber, item.title)} — ${statusText}`;
  return (
    <div
      className="m8-tray-decision-card m8-tray-task-card"
      data-tray-task={item.workItemId}
      data-task-number={item.taskNumber}
    >
      <button
        type="button"
        className="m8-tray-task-row"
        title={label}
        onClick={() => onOpenTask?.(item.workItemId)}
      >
        <span className="m8-tone-dot" data-tone={item.tone} aria-hidden="true" />
        <span className="m8-tray-task-num">{STRINGS.legibility.shortNumber(item.taskNumber)}</span>
        <span className="m8-tray-task-title">{item.title}</span>
        <span className="m8-tray-kind-tag" data-decision-kind="task">
          {statusText}
        </span>
      </button>
    </div>
  );
}

export function PendingDecisionsTray({
  tray,
  disconnected,
  initialShowAll = false,
  showAll: showAllProp,
  onShowAllChange,
  expandedCommandIds: expandedCommandIdsProp,
  onToggleCommandExpanded,
  onOpenTask,
  onResolveApproval,
  onAnswerQuestion,
  readyLines = null,
}: {
  tray: DecisionsTrayViewModel;
  /** One line per Ready Task, below the decisions. */
  readyLines?: ReactNode;
  disconnected: boolean;
  initialShowAll?: boolean;
  showAll?: boolean;
  onShowAllChange?: (showAll: boolean) => void;
  expandedCommandIds?: ReadonlySet<string>;
  onToggleCommandExpanded?: (cardId: string) => void;
  onOpenTask?: (workItemId: string) => void;
  onResolveApproval: (cardId: string, optionId: string) => Promise<void>;
  onAnswerQuestion: (cardId: string, text: string) => Promise<void>;
}) {
  const [localShowAll, setLocalShowAll] = useState(initialShowAll);
  const showAll = showAllProp ?? localShowAll;
  const [localExpandedCommandIds, setLocalExpandedCommandIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [errorsByCardId, setErrorsByCardId] = useState<ReadonlyMap<string, string>>(new Map());

  const trayTasks = tray.tasks ?? [];
  const hasDecisions = tray.totalCount > 0 && (tray.primary !== null || trayTasks.length > 0);
  if (!hasDecisions && !readyLines) {
    return null;
  }

  function handleToggleShowAll() {
    const next = !showAll;
    if (onShowAllChange) {
      onShowAllChange(next);
    }
    if (showAllProp === undefined) {
      setLocalShowAll(next);
    }
  }

  const effectiveExpandedCommandIds = expandedCommandIdsProp ?? localExpandedCommandIds;

  function handleToggleCommandExpanded(cardId: string) {
    if (onToggleCommandExpanded) {
      onToggleCommandExpanded(cardId);
    }
    if (expandedCommandIdsProp === undefined) {
      setLocalExpandedCommandIds(prev => toggleExpandedCommandId(prev, cardId));
    }
  }

  const visibleItems: readonly DecisionTrayItemViewModel[] = !tray.primary
    ? []
    : showAll
      ? [tray.primary, ...tray.rest]
      : [tray.primary];
  const visibleTasks: readonly DecisionTrayTaskItemViewModel[] = showAll
    ? trayTasks
    : !tray.primary && trayTasks.length > 0
      ? [trayTasks[0]!]
      : [];

  function clearError(cardId: string) {
    setErrorsByCardId(prev => {
      if (!prev.has(cardId)) return prev;
      const next = new Map(prev);
      next.delete(cardId);
      return next;
    });
  }

  function recordError(cardId: string, err: unknown) {
    const message =
      err instanceof Error && err.message.trim()
        ? localizeServerMessage(err.message.trim())
        : STRINGS.conversation.sendFailedGeneric;
    setErrorsByCardId(prev => new Map(prev).set(cardId, message));
  }

  async function handleResolveApproval(cardId: string, optionId: string) {
    setBusyCardId(cardId);
    clearError(cardId);
    try {
      await onResolveApproval(cardId, optionId);
    } catch (err) {
      recordError(cardId, err);
    } finally {
      setBusyCardId(prev => (prev === cardId ? null : prev));
    }
  }

  async function handleAnswerQuestion(cardId: string, text: string): Promise<AnswerOutcome> {
    setBusyCardId(cardId);
    clearError(cardId);
    try {
      await onAnswerQuestion(cardId, text);
      return true;
    } catch (err) {
      if (isCoordinatorChanged(err)) return "coordinator_changed";
      recordError(cardId, err);
      return false;
    } finally {
      setBusyCardId(prev => (prev === cardId ? null : prev));
    }
  }

  return (
    <section
      className="m8-decisions-tray"
      aria-label={hasDecisions
        ? STRINGS.legibility.decisionsTray.heading(tray.totalCount)
        : STRINGS.waiting.readyLabel}
      data-disconnected={disconnected ? "true" : undefined}
      data-ready-only={hasDecisions ? undefined : "true"}
    >
      {hasDecisions && <>
      <div className="m8-decisions-tray-bar">
        <span className="m8-decisions-tray-count">
          {STRINGS.legibility.decisionsTray.heading(tray.totalCount)}
        </span>
        {tray.remainingCount > 0 && (
          <button
            type="button"
            className="btn btn-xs btn-subtle m8-decisions-tray-toggle"
            aria-expanded={showAll}
            onClick={handleToggleShowAll}
          >
            {showAll
              ? STRINGS.legibility.decisionsTray.collapseExtra
              : `${STRINGS.legibility.decisionsTray.moreCount(tray.remainingCount)} · ${STRINGS.legibility.decisionsTray.showAll(tray.totalCount)}`}
          </button>
        )}
      </div>

      <div className="m8-decisions-tray-list">
        {visibleItems.map(item => (
          <DecisionTrayCard
            key={item.entry.id}
            item={item}
            busy={busyCardId === item.entry.id}
            error={errorsByCardId.get(item.entry.id) ?? null}
            canResolve={!disconnected}
            commandExpanded={effectiveExpandedCommandIds.has(item.entry.id)}
            onToggleCommandExpanded={handleToggleCommandExpanded}
            onOpenTask={onOpenTask}
            onResolveApproval={handleResolveApproval}
            onAnswerQuestion={handleAnswerQuestion}
          />
        ))}
        {visibleTasks.map(item => (
          <DecisionTrayTaskRow
            key={item.workItemId}
            item={item}
            onOpenTask={onOpenTask}
          />
        ))}
      </div>
      </>}
      {readyLines}
    </section>
  );
}

export function ConversationLiveBar({
  liveBar,
  stopping = false,
  stopNotice = null,
  stopError = null,
  onStop,
  onOpenTask,
  onDismissStopNotice,
}: {
  liveBar: LiveBarViewModel;
  stopping?: boolean;
  stopNotice?: string | null;
  stopError?: string | null;
  onStop?: (turnId: string) => void;
  onOpenTask?: (workItemId: string, tab?: "thread" | "diff" | "checks" | "land") => void;
  onDismissStopNotice?: () => void;
}) {
  const showStopButton = Boolean(liveBar.canStop && liveBar.activeTurnId && onStop);
  const runningTasks = liveBar.runningTasks ?? [];
  const runningTasksOverflow = liveBar.runningTasksOverflow ?? 0;
  const stoppedReviews = liveBar.stoppedReviews ?? [];
  const hasCoordinatorRow = Boolean(liveBar.activityText || showStopButton);
  const hasRunningTasks = runningTasks.length > 0;
  const hasStoppedReviews = stoppedReviews.length > 0;
  const hasNotice = Boolean(stopNotice || stopError);
  const hasLeftActivity = Boolean(hasCoordinatorRow || hasRunningTasks || hasStoppedReviews);
  const hasAcceptanceRow = Boolean(liveBar.acceptanceCheck);
  const inlineAcceptanceInMainRow = hasAcceptanceRow && !hasLeftActivity;
  const hasMainRow = Boolean(hasLeftActivity || liveBar.countsText || inlineAcceptanceInMainRow);
  const isAnimated =
    (liveBar.activityAnimated ||
      runningTasks.some(task => task.animated) ||
      hasAcceptanceRow) &&
    !liveBar.disconnected;

  if (!liveBar.visible && !hasNotice) {
    return null;
  }

  const acceptanceNode = liveBar.acceptanceCheck ? (
    <div
      className={`m8-live-bar-acceptance ${
        !inlineAcceptanceInMainRow && hasMainRow ? "has-divider" : ""
      }`}
      data-acceptance-checks-count={liveBar.acceptanceCheck.count}
      data-acceptance-phase={liveBar.acceptanceCheck.phase}
      title={liveBar.acceptanceCheck.startedTitle ?? undefined}
    >
      <span
        className={`m8-live-bar-dot m8-live-bar-acceptance-dot ${
          !liveBar.disconnected ? "is-animated" : ""
        }`}
        data-disconnected={liveBar.disconnected ? "true" : undefined}
        aria-hidden="true"
      />
      <span className="m8-live-bar-acceptance-text">{liveBar.acceptanceCheck.text}</span>
    </div>
  ) : null;

  return (
    <div
      className="m8-live-bar-wrap"
      data-has-stop-notice={stopNotice ? "true" : undefined}
    >
      {liveBar.visible && (
        <div
          className="m8-live-bar"
          role="status"
          aria-live="polite"
          data-disconnected={liveBar.disconnected ? "true" : undefined}
          data-animated={isAnimated ? "true" : "false"}
          data-can-stop={showStopButton ? "true" : "false"}
          data-has-acceptance-checks={hasAcceptanceRow ? "true" : undefined}
        >
          {hasMainRow && (
            <div className="m8-live-bar-main">
              <div className="m8-live-bar-left-stack">
                {hasCoordinatorRow && (
                  <div className="m8-live-bar-left">
                    {liveBar.activityText && (
                      <div className="m8-live-bar-activity">
                        <span
                          className={`m8-live-bar-dot ${
                            liveBar.activityAnimated && !liveBar.disconnected ? "is-animated" : ""
                          }`}
                          data-disconnected={liveBar.disconnected ? "true" : undefined}
                          aria-hidden="true"
                        />
                        <span className="m8-live-bar-activity-text">{liveBar.activityText}</span>
                      </div>
                    )}
                    {showStopButton && (
                      <button
                        type="button"
                        className="btn btn-xs btn-subtle m8-live-bar-stop-btn"
                        data-action="stop-coordinator"
                        data-turn-id={liveBar.activeTurnId ?? undefined}
                        aria-disabled={stopping || undefined}
                        // The click gives the focus to the composer. A second press must not take it back.
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => {
                          if (!stopping && liveBar.activeTurnId && onStop) {
                            onStop(liveBar.activeTurnId);
                          }
                        }}
                      >
                        {stopping ? STRINGS.conversation.stopping : STRINGS.conversation.stop}
                      </button>
                    )}
                  </div>
                )}
                {hasRunningTasks && (
                  <div
                    className="m8-live-bar-tasks"
                    data-live-bar-tasks={runningTasks.length}
                  >
                    {runningTasks.map(task => {
                      const taskTitle = `${STRINGS.legibility.taskNumberTitle(task.taskNumber, task.title)} · ${task.summary}`;
                      return (
                        <button
                          key={task.workItemId}
                          type="button"
                          className="m8-live-bar-task-btn"
                          data-live-bar-task={task.workItemId}
                          data-task-number={task.taskNumber}
                          data-task-activity={task.activity ?? undefined}
                          title={taskTitle}
                          onClick={() => onOpenTask?.(task.workItemId, "thread")}
                        >
                          <span
                            className={`m8-live-bar-dot ${
                              task.animated && !liveBar.disconnected ? "is-animated" : ""
                            }`}
                            data-disconnected={liveBar.disconnected ? "true" : undefined}
                            aria-hidden="true"
                          />
                          <span className="m8-live-bar-task-num">
                            {STRINGS.legibility.shortNumber(task.taskNumber)}
                          </span>
                          {task.conflictRepairLabel && (
                            <span
                              className="m8-live-bar-task-repair"
                              data-conflict-repair="true"
                            >
                              {task.conflictRepairLabel}
                            </span>
                          )}
                          {task.activityLabel && (
                            <span className="m8-live-bar-task-activity">
                              {task.conflictRepairLabel && (
                                <span className="m8-live-bar-task-sep" aria-hidden="true"> · </span>
                              )}
                              <span>{task.activityLabel}</span>
                            </span>
                          )}
                          {task.changedFilesLabel && (
                            <span
                              className="m8-live-bar-task-files"
                              data-changed-files={task.changedFiles ?? undefined}
                            >
                              <span className="m8-live-bar-task-sep" aria-hidden="true"> · </span>
                              <span>{task.changedFilesLabel}</span>
                            </span>
                          )}
                          {task.lastStepLabel && (
                            <span
                              className="m8-live-bar-task-last-step"
                              data-last-step={task.lastStepKind ?? undefined}
                            >
                              <span className="m8-live-bar-task-sep" aria-hidden="true"> · </span>
                              <span>{task.lastStepLabel}</span>
                            </span>
                          )}
                          {task.elapsedLabel && (
                            <span
                              className="m8-live-bar-task-elapsed"
                              title={task.elapsedTitle ?? undefined}
                            >
                              <span
                                className="m8-live-bar-task-sep m8-live-bar-task-elapsed-sep"
                                aria-hidden="true"
                              >
                                {" · "}
                              </span>
                              <span>{task.elapsedLabel}</span>
                            </span>
                          )}
                          {task.thinkingSignLabel && (
                            <span
                              className="m8-live-bar-task-sign"
                              data-thinking-sign={task.thinkingSignKind ?? undefined}
                            >
                              <span className="m8-live-bar-task-sep" aria-hidden="true"> · </span>
                              <span>{task.thinkingSignLabel}</span>
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {runningTasksOverflow > 0 && (
                      <span
                        className="m8-live-bar-task-more"
                        data-live-bar-tasks-more={runningTasksOverflow}
                      >
                        {STRINGS.legibility.liveBarMoreTasks(runningTasksOverflow)}
                      </span>
                    )}
                  </div>
                )}
                {hasStoppedReviews && (
                  <div
                    className="m8-live-bar-tasks m8-live-bar-stopped-reviews"
                    data-live-bar-stopped-reviews={stoppedReviews.length}
                  >
                    {stoppedReviews.map(task => {
                      const taskTitle = `${STRINGS.legibility.taskNumberTitle(task.taskNumber, task.title)} · ${task.label}`;
                      return (
                        <button
                          key={task.workItemId}
                          type="button"
                          className="m8-live-bar-task-btn m8-live-bar-stopped-btn"
                          data-live-bar-stopped-review={task.workItemId}
                          data-task-number={task.taskNumber}
                          data-animated="false"
                          title={taskTitle}
                          onClick={() => onOpenTask?.(task.workItemId, "thread")}
                        >
                          <span className="m8-live-bar-dot is-stopped" aria-hidden="true" />
                          <span className="m8-live-bar-task-num">
                            {STRINGS.legibility.shortNumber(task.taskNumber)}
                          </span>
                          <span className="m8-live-bar-stopped-label">{task.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {inlineAcceptanceInMainRow && <div className="m8-live-bar-left">{acceptanceNode}</div>}
              </div>
              {liveBar.countsText && (
                <span className="m8-live-bar-counts">{liveBar.countsText}</span>
              )}
            </div>
          )}
          {!inlineAcceptanceInMainRow && acceptanceNode}
        </div>
      )}
      {stopNotice && (
        <div className="m8-live-bar-stop-notice" role="status" data-stop-notice="true">
          <span>{stopNotice}</span>
          {onDismissStopNotice && (
            <button
              type="button"
              className="btn-icon m8-live-bar-notice-dismiss"
              aria-label={STRINGS.conversation.dismissNotice}
              onClick={onDismissStopNotice}
            >
              ×
            </button>
          )}
        </div>
      )}
      {stopError && (
        <div className="inline-error m8-live-bar-stop-error" role="alert" data-stop-error="true">
          <span>{stopError}</span>
          {onDismissStopNotice && (
            <button
              type="button"
              className="btn-icon m8-live-bar-notice-dismiss"
              aria-label={STRINGS.conversation.dismissNotice}
              onClick={onDismissStopNotice}
            >
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function LiveConversationLiveBar({
  conversation,
  workItems = [],
  pendingDecisions = [],
  taskActivities,
  reviewLimit = null,
  disconnected = false,
  coordinatorOnly = false,
  needsClock = false,
  propNowMs,
  fallbackNowMs = Date.now(),
  stopping = false,
  stopNotice = null,
  stopError = null,
  onStop,
  onOpenTask,
  onDismissStopNotice,
}: {
  conversation: ProjectConversation | null;
  workItems?: readonly WorkItem[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  taskActivities?: TaskActivityByWorkItem;
  reviewLimit?: string | null;
  disconnected?: boolean;
  coordinatorOnly?: boolean;
  needsClock?: boolean;
  propNowMs?: number;
  fallbackNowMs?: number;
  stopping?: boolean;
  stopNotice?: string | null;
  stopError?: string | null;
  onStop?: (turnId: string) => void;
  onOpenTask?: (workItemId: string, tab?: "thread" | "diff" | "checks" | "land") => void;
  onDismissStopNotice?: () => void;
}) {
  useUiLocale();
  const nowMs = useLiveClockNowMs(propNowMs, {
    enabled: needsClock && !disconnected,
    fallbackNow: () => fallbackNowMs,
  });
  const liveBar = useMemo(
    () =>
      buildLiveBarViewModel({
        coordinator: conversation?.coordinator ?? null,
        acceptanceChecks: coordinatorOnly ? undefined : conversation?.acceptanceChecks,
        workItems,
        pendingDecisions,
        taskActivities,
        reviewLimit,
        disconnected,
        coordinatorOnly,
        nowMs,
      }),
    [
      conversation?.coordinator,
      conversation?.acceptanceChecks,
      coordinatorOnly,
      workItems,
      pendingDecisions,
      taskActivities,
      reviewLimit,
      disconnected,
      nowMs,
    ],
  );
  return (
    <ConversationLiveBar
      liveBar={liveBar}
      stopping={stopping}
      stopNotice={stopNotice}
      stopError={stopError}
      onStop={onStop}
      onOpenTask={onOpenTask}
      onDismissStopNotice={onDismissStopNotice}
    />
  );
}

export type { PendingDecisionEntry };
