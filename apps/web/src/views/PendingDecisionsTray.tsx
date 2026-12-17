import { useState } from "react";
import type { PendingDecisionEntry } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  toggleExpandedCommandId,
  type DecisionTrayItemViewModel,
  type DecisionsTrayViewModel,
  type LiveBarViewModel,
} from "../state/m8-legibility.js";
import { ApprovalDecisionPanel, QuestionAnswerForm } from "./M8DecisionControls.js";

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
  onAnswerQuestion: (cardId: string, text: string) => Promise<boolean>;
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
        <span className="m8-tray-kind-tag" data-decision-kind={item.kind}>
          {item.kind === "approval"
            ? STRINGS.legibility.states.needsApproval
            : STRINGS.legibility.states.needsReply}
        </span>
      </div>

      {entry.card.kind === "approval" ? (
        <ApprovalDecisionPanel
          approvalKey={entry.id}
          commandText={entry.card.title}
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
          <div id={headingId} className="m8-tray-question-text m8-question-text">
            {entry.card.text}
          </div>
          <QuestionAnswerForm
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

export function PendingDecisionsTray({
  tray,
  disconnected,
  initialShowAll = false,
  expandedCommandIds: expandedCommandIdsProp,
  onToggleCommandExpanded,
  onOpenTask,
  onResolveApproval,
  onAnswerQuestion,
}: {
  tray: DecisionsTrayViewModel;
  disconnected: boolean;
  initialShowAll?: boolean;
  expandedCommandIds?: ReadonlySet<string>;
  onToggleCommandExpanded?: (cardId: string) => void;
  onOpenTask?: (workItemId: string) => void;
  onResolveApproval: (cardId: string, optionId: string) => Promise<void>;
  onAnswerQuestion: (cardId: string, text: string) => Promise<void>;
}) {
  const [showAll, setShowAll] = useState(initialShowAll);
  const [localExpandedCommandIds, setLocalExpandedCommandIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [errorsByCardId, setErrorsByCardId] = useState<ReadonlyMap<string, string>>(new Map());

  if (tray.totalCount === 0 || !tray.primary) {
    return null;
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

  const visibleItems: readonly DecisionTrayItemViewModel[] = showAll
    ? [tray.primary, ...tray.rest]
    : [tray.primary];

  function clearError(cardId: string) {
    setErrorsByCardId(prev => {
      if (!prev.has(cardId)) return prev;
      const next = new Map(prev);
      next.delete(cardId);
      return next;
    });
  }

  function recordError(cardId: string, err: unknown) {
    const message = err instanceof Error ? err.message : "Action failed";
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

  async function handleAnswerQuestion(cardId: string, text: string): Promise<boolean> {
    setBusyCardId(cardId);
    clearError(cardId);
    try {
      await onAnswerQuestion(cardId, text);
      return true;
    } catch (err) {
      recordError(cardId, err);
      return false;
    } finally {
      setBusyCardId(prev => (prev === cardId ? null : prev));
    }
  }

  return (
    <section
      className="m8-decisions-tray"
      aria-label={STRINGS.legibility.decisionsTray.heading(tray.totalCount)}
      data-disconnected={disconnected ? "true" : undefined}
    >
      <div className="m8-decisions-tray-bar">
        <span className="m8-decisions-tray-count">
          {STRINGS.legibility.decisionsTray.heading(tray.totalCount)}
        </span>
        {tray.remainingCount > 0 && (
          <button
            type="button"
            className="btn btn-xs btn-subtle m8-decisions-tray-toggle"
            aria-expanded={showAll}
            onClick={() => setShowAll(prev => !prev)}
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
      </div>
    </section>
  );
}

export function ConversationLiveBar({
  liveBar,
}: {
  liveBar: LiveBarViewModel;
}) {
  if (!liveBar.visible) {
    return null;
  }

  return (
    <div
      className="m8-live-bar"
      role="status"
      aria-live="polite"
      data-disconnected={liveBar.disconnected ? "true" : undefined}
      data-animated={liveBar.activityAnimated && !liveBar.disconnected ? "true" : "false"}
    >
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
      {liveBar.countsText && (
        <span className="m8-live-bar-counts">{liveBar.countsText}</span>
      )}
    </div>
  );
}

export type { PendingDecisionEntry };
