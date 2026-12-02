import { useState, type FormEvent } from "react";
import type { ConversationCardEntry, WorkItem } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatBoardTimestamp, formatShortSha } from "../state/board.js";
import { deriveCardActions } from "../state/m8-cards.js";

export type TaskPanelTab = "thread" | "diff" | "checks" | "land";

export type CardActionCallbacks = {
  onOpenTask: (taskId: string, tab?: TaskPanelTab) => void;
  onResolveApproval: (cardId: string, optionId: string) => Promise<void>;
  onAnswerQuestion: (cardId: string, text: string) => Promise<void>;
  onReassignRoute: (currentWorkItemId: string, routeCardId: string, targetWorkItemId: string) => Promise<void>;
  onLandTask: (
    taskId: string,
    candidateSha: string,
    confirmChecksUnavailable?: boolean,
  ) => Promise<boolean>;
  onRebaseRetestTask: (taskId: string, candidateSha: string) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onDiscardTask: (taskId: string) => Promise<void>;
};

export function ConversationCardView({
  entry,
  workItemsById,
  highlighted = false,
  callbacks,
}: {
  entry: ConversationCardEntry;
  workItemsById: ReadonlyMap<string, WorkItem>;
  highlighted?: boolean;
  callbacks: CardActionCallbacks;
}) {
  const actions = deriveCardActions(entry, workItemsById);
  const { card } = entry;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [confirmChecksOpen, setConfirmChecksOpen] = useState(false);

  const taskNumberById = (workItemId: string): number | string =>
    workItemsById.get(workItemId)?.number ?? workItemId;

  async function runBusy(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      id={`m8-card-${entry.id}`}
      data-card-id={entry.id}
      data-card-kind={card.kind}
      data-settled={actions.isSettled ? "true" : "false"}
      className={`m8-card m8-card-${card.kind} ${actions.isSettled ? "is-settled" : ""} ${
        highlighted ? "is-highlighted" : ""
      }`}
    >
      <header className="m8-card-header">
        <div className="m8-card-title-row">
          <span className="m8-card-kind-label">{STRINGS.cards.kinds[card.kind]}</span>
          {"taskNumber" in card && (
            <button
              type="button"
              className="m8-task-chip"
              onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
            >
              #{card.taskNumber}
            </button>
          )}
          {!("taskNumber" in card) && card.workItemId && (
            <button
              type="button"
              className="m8-task-chip"
              onClick={() => callbacks.onOpenTask(card.workItemId!, "thread")}
            >
              #{taskNumberById(card.workItemId)}
            </button>
          )}
        </div>
        <span className="m8-card-time" title={entry.createdAt}>
          {formatBoardTimestamp(entry.createdAt)}
        </span>
      </header>

      {card.kind === "task_created" && actions.kind === "task_created" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{card.title}</div>
          {card.overlappingWorkItemIds.length > 0 && (
            <div className="m8-card-warn">
              {STRINGS.cards.overlapWarning}:{" "}
              {card.overlappingWorkItemIds.map(id => `#${taskNumberById(id)}`).join(", ")}
            </div>
          )}
          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={!actions.canInspect}
              onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
            >
              {STRINGS.cards.inspectTask}
            </button>
          </div>
        </div>
      )}

      {card.kind === "task_routed" && actions.kind === "task_routed" && (
        <div className="m8-card-body">
          <div className="m8-routing-row">
            <button
              type="button"
              className="m8-routing-chip"
              onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
            >
              {STRINGS.cards.routedChipPrefix} #{card.taskNumber}
            </button>
            <span className="meta-pill" data-delivery={card.delivery}>
              {STRINGS.cards.deliveryLabels[card.delivery]}
            </span>
            {card.previousWorkItemId && (
              <span className="muted-note">
                {STRINGS.cards.reassignedFrom} #{taskNumberById(card.previousWorkItemId)}
              </span>
            )}
            {actions.canReassign && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={busy}
                onClick={() => {
                  setReassignOpen(open => !open);
                  setReassignTargetId(actions.reassignTargets[0]?.id ?? "");
                }}
              >
                {STRINGS.cards.reassignButton}
              </button>
            )}
          </div>

          {reassignOpen && actions.canReassign && (
            <div className="m8-inline-reassign">
              <label className="m8-inline-label" htmlFor={`reassign-${entry.id}`}>
                {STRINGS.cards.reassignToLabel}
              </label>
              <select
                id={`reassign-${entry.id}`}
                className="select"
                value={reassignTargetId}
                onChange={event => setReassignTargetId(event.target.value)}
              >
                {actions.reassignTargets.map(target => (
                  <option key={target.id} value={target.id}>
                    #{target.number} {target.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy || !reassignTargetId}
                onClick={() =>
                  void runBusy(async () => {
                    await callbacks.onReassignRoute(card.workItemId, entry.id, reassignTargetId);
                    setReassignOpen(false);
                  })
                }
              >
                {STRINGS.cards.confirmReassign}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => setReassignOpen(false)}
              >
                {STRINGS.cards.cancelReassign}
              </button>
            </div>
          )}
        </div>
      )}

      {card.kind === "task_ready" && actions.kind === "task_ready" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <code className="board-sha" title={card.candidate.candidateSha}>
              {formatShortSha(card.candidate.candidateSha)}
            </code>
            <span
              className="m8-checks-pill"
              data-outcome={card.candidate.checks.outcome}
            >
              {card.candidate.checks.outcome === "passed"
                ? STRINGS.cards.checksPassed
                : STRINGS.cards.checksUnavailable}
            </span>
          </div>
          {card.candidate.diffStat && (
            <pre className="m8-diffstat-box">{card.candidate.diffStat}</pre>
          )}
          {actions.disabledReason && (
            <div className="muted-note">{actions.disabledReason}</div>
          )}

          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!actions.canLand || busy}
              title={actions.disabledReason ?? undefined}
              onClick={() => {
                if (actions.needsChecksUnavailableConfirm) {
                  setConfirmChecksOpen(true);
                  return;
                }
                void runBusy(async () => {
                  const ok = await callbacks.onLandTask(card.workItemId, actions.candidateSha, false);
                  if (!ok) setConfirmChecksOpen(true);
                });
              }}
            >
              {STRINGS.cards.landButton}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "diff")}
            >
              {STRINGS.cards.diffButton}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "checks")}
            >
              {STRINGS.cards.checksButton}
            </button>
            {actions.canRebaseRetest && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={busy}
                onClick={() =>
                  void runBusy(() =>
                    callbacks.onRebaseRetestTask(card.workItemId, actions.candidateSha),
                  )
                }
              >
                {STRINGS.cards.rebaseRetestButton}
              </button>
            )}
          </div>

          {confirmChecksOpen && actions.canLand && (
            <div className="m8-confirm-box" role="region" aria-label={STRINGS.task.landChecksUnavailableConfirmTitle}>
              <strong>{STRINGS.task.landChecksUnavailableConfirmTitle}</strong>
              <p>{STRINGS.task.landChecksUnavailableConfirmBody}</p>
              <div className="m8-card-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() =>
                    void runBusy(async () => {
                      await callbacks.onLandTask(card.workItemId, actions.candidateSha, true);
                      setConfirmChecksOpen(false);
                    })
                  }
                >
                  {STRINGS.task.landConfirmProceed}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  disabled={busy}
                  onClick={() => setConfirmChecksOpen(false)}
                >
                  {STRINGS.task.landConfirmCancel}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {card.kind === "task_failed" && actions.kind === "task_failed" && (
        <div className="m8-card-body">
          <div className="m8-card-error-text">{card.detail}</div>
          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "checks")}
            >
              {STRINGS.cards.inspectTask}
            </button>
            {actions.canDiscard && (
              <button
                type="button"
                className="btn btn-sm btn-danger-subtle"
                disabled={busy}
                onClick={() => void runBusy(() => callbacks.onDiscardTask(card.workItemId))}
              >
                {STRINGS.cards.discardButton}
              </button>
            )}
          </div>
        </div>
      )}

      {card.kind === "task_stalled" && actions.kind === "task_stalled" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{STRINGS.cards.stallReasons[card.reason]}</div>
          <div className="muted-note">
            Since {formatBoardTimestamp(card.since)}
            {card.clearedAt ? ` · ${STRINGS.cards.stallCleared} ${formatBoardTimestamp(card.clearedAt)}` : ""}
          </div>
          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "thread")}
            >
              {STRINGS.cards.inspectTask}
            </button>
            {actions.canCancel && (
              <button
                type="button"
                className="btn btn-sm btn-danger-subtle"
                disabled={busy}
                onClick={() => void runBusy(() => callbacks.onCancelTask(card.workItemId))}
              >
                {STRINGS.cards.cancelTaskButton}
              </button>
            )}
          </div>
        </div>
      )}

      {card.kind === "task_base_behind" && actions.kind === "task_base_behind" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">
            {STRINGS.cards.baseBehindSummary(card.targetBranch, card.commitsBehind)} (
            <code className="board-sha">{formatShortSha(card.targetSha)}</code>)
          </div>
          <div className="m8-card-actions">
            {actions.canRebaseRetest && actions.rebaseCandidateSha && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() =>
                  void runBusy(() =>
                    callbacks.onRebaseRetestTask(card.workItemId, actions.rebaseCandidateSha!),
                  )
                }
              >
                {STRINGS.cards.rebaseRetestButton}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => callbacks.onOpenTask(card.workItemId, "land")}
            >
              {STRINGS.cards.inspectTask}
            </button>
          </div>
        </div>
      )}

      {card.kind === "approval" && actions.kind === "approval" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{card.title}</div>
          {card.resolution ? (
            <div className="m8-card-resolved">
              <span className="meta-pill">
                {card.resolution.optionId === null
                  ? STRINGS.cards.approvalCancelled
                  : `${STRINGS.cards.approvalResolved}: ${
                      card.options.find(opt => opt.optionId === card.resolution?.optionId)?.name ??
                      card.resolution.optionId
                    }`}
              </span>
            </div>
          ) : (
            <>
              <div className="muted-note">{STRINGS.cards.approvalButtonsOnlyNote}</div>
              <div className="approval-actions">
                {card.options.map(option => (
                  <button
                    key={option.optionId}
                    type="button"
                    disabled={!actions.canResolve || busy}
                    className={`btn btn-sm approval-btn approval-${option.kind}`}
                    onClick={() =>
                      void runBusy(() => callbacks.onResolveApproval(entry.id, option.optionId))
                    }
                  >
                    {option.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {card.kind === "question" && actions.kind === "question" && (
        <div className="m8-card-body">
          <div className="m8-card-main-text">{card.text}</div>
          {card.resolution ? (
            <div className="m8-card-resolved">
              <span className="meta-pill">
                {card.resolution.status === "answered"
                  ? STRINGS.cards.questionAnswered
                  : STRINGS.cards.questionCancelled}
              </span>
            </div>
          ) : (
            <form
              className="m8-question-form"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                const trimmed = questionText.trim();
                if (!trimmed || busy || !actions.canAnswer) return;
                void runBusy(async () => {
                  await callbacks.onAnswerQuestion(entry.id, trimmed);
                  setQuestionText("");
                });
              }}
            >
              <input
                type="text"
                className="input"
                value={questionText}
                disabled={busy || !actions.canAnswer}
                placeholder={STRINGS.cards.questionPlaceholder}
                aria-label={card.text}
                onChange={event => setQuestionText(event.target.value)}
              />
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={busy || !actions.canAnswer || !questionText.trim()}
              >
                {busy ? STRINGS.cards.questionSubmitting : STRINGS.cards.questionSubmit}
              </button>
            </form>
          )}
        </div>
      )}

      {card.kind === "task_worker_finished" && actions.kind === "task_worker_finished" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <code className="board-sha" title={card.tipSha}>{formatShortSha(card.tipSha)}</code>
          </div>
          <pre className="m8-diffstat-box">{card.diffStat}</pre>
          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={!actions.canInspect}
              onClick={() => callbacks.onOpenTask(card.workItemId, "diff")}
            >
              {STRINGS.cards.inspectTask}
            </button>
          </div>
        </div>
      )}

      {card.kind === "task_landed" && actions.kind === "task_landed" && (
        <div className="m8-card-body">
          <div className="m8-card-meta-row">
            <span>{STRINGS.cards.landedSummary(card.targetBranch)}</span>
            <code className="board-sha" title={card.candidateSha}>
              {formatShortSha(card.candidateSha)}
            </code>
          </div>
          <div className="m8-card-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={!actions.canInspect}
              onClick={() => callbacks.onOpenTask(card.workItemId, "land")}
            >
              {STRINGS.cards.inspectTask}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="inline-error m8-card-error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}
