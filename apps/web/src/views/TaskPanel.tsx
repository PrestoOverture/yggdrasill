import { useMemo, useState, type KeyboardEvent } from "react";
import type {
  AgentEvent,
  SessionInfo,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatBoardTimestamp, formatShortSha } from "../state/board.js";
import { evaluateComposerSubmission } from "../state/m8-cards.js";
import {
  executeLandAttempt,
  executeLandConfirmation,
  formatCheckCounts,
  getCheckCounts,
  getCheckFailureKind,
  getInitialLandConfirmation,
  getWorkItemDiffFlags,
  resolveVisibleLandConfirmation,
  type LandTaskFn,
  type PendingLandConfirmation,
} from "../state/m8-checks.js";
import {
  filterWorkerSessionEventsForTaskThread,
  getWorkItemActions,
  getWorkItemHeaderBase,
  getWorkItemStatusMeta,
} from "../state/m8-tasks.js";
import {
  deriveSessionViewModel,
  type PlanEntry,
  type TimelineItem,
} from "../state/viewModels.js";
import {
  CheckStatusPill,
  DiffFlagChips,
  FailureKindPill,
  LandConfirmationBox,
} from "./CheckEvidence.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
  type TaskPanelTab,
} from "./ConversationCardView.js";

type TaskPanelProps = {
  workItem: WorkItem;
  detail: WorkItemDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;
  workerEvents: readonly AgentEvent[];
  workItems: readonly WorkItem[];
  activeTab: TaskPanelTab;
  onChangeTab: (tab: TaskPanelTab) => void;
  onBoardMode: boolean;
  onClose: () => void;
  onSendMessage: (taskId: string, text: string) => Promise<void>;
  onCancel: (taskId: string) => Promise<void>;
  onDiscard: (taskId: string) => Promise<void>;
  onRebaseRetest: (taskId: string, candidateSha: string) => Promise<void>;
  onLand: LandTaskFn;
  cardCallbacks: CardActionCallbacks;
};

function renderDiffLines(diff: string) {
  return diff.split("\n").map((line, index) => {
    const kind =
      line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff --git")
        ? "meta"
        : line.startsWith("@@")
          ? "hunk"
          : line.startsWith("+")
            ? "add"
            : line.startsWith("-")
              ? "del"
              : "ctx";
    return (
      <div key={index} className={`m8-diff-line is-${kind}`}>
        {line || " "}
      </div>
    );
  });
}

function planIcon(status: PlanEntry["status"]): string {
  switch (status) {
    case "completed":
      return "✓";
    case "in_progress":
      return "◐";
    case "pending":
      return "○";
  }
}

function WorkerTimelineItem({ item }: { item: TimelineItem }) {
  switch (item.kind) {
    case "subagent":
      return (
        <details className="thought-block">
          <summary className="thought-summary">
            {item.title || "Subagent"}{" "}
            {item.status && <span className="meta-pill">{item.status}</span>}
          </summary>
          <div className="subagent-stream">
            {item.description && <div className="thought-text">{item.description}</div>}
            {item.items.map(child => (
              <WorkerTimelineItem key={child.key} item={child} />
            ))}
          </div>
        </details>
      );
    case "plan":
      return (
        <details className="plan-panel" open>
          <summary className="plan-summary">
            <span>Plan</span>
            <span className="plan-progress">
              {item.entries.filter(entry => entry.status === "completed").length}/{item.entries.length}
            </span>
          </summary>
          <ul className="plan-list">
            {item.entries.map((entry, idx) => (
              <li key={`${idx}-${entry.content}`} className="plan-item" data-plan-status={entry.status}>
                <span className="plan-icon" aria-hidden="true">
                  {planIcon(entry.status)}
                </span>
                <span className="plan-content">{entry.content}</span>
              </li>
            ))}
          </ul>
        </details>
      );
    case "user_message":
      return (
        <div className="msg msg-user">
          <div className="msg-text">{item.text}</div>
        </div>
      );
    case "agent_message":
      return (
        <div className={`msg msg-agent ${item.final ? "" : "is-streaming"}`}>
          <div className="msg-text">
            {item.text}
            {!item.final && <span className="stream-caret" aria-label="Streaming" />}
          </div>
        </div>
      );
    case "agent_thought":
      return (
        <details className="thought-block">
          <summary className="thought-summary">Thought</summary>
          <div className="thought-text">{item.text}</div>
        </details>
      );
    case "tool_call":
      return (
        <div className="tool-card" data-tool-status={item.status}>
          <div className="tool-header">
            <span className="tool-title">{item.title || item.toolCallId}</span>
            <span className="tool-status" data-tool-status={item.status}>
              {item.status.replace("_", " ")}
            </span>
          </div>
          {item.locations && item.locations.length > 0 && (
            <div className="tool-locations">
              {item.locations.map((loc, idx) => (
                <code key={`${loc}-${idx}`} className="loc-chip">
                  {loc}
                </code>
              ))}
            </div>
          )}
          {item.output !== undefined && item.output !== "" && (
            <details className="tool-output">
              <summary>Output</summary>
              <pre>{item.output}</pre>
            </details>
          )}
        </div>
      );
    case "status_notice":
      return (
        <div className="status-notice" data-status={item.status}>
          <strong>{item.status.replace("_", " ")}:</strong> {item.detail}
        </div>
      );
    case "error":
      return (
        <div className="event-error" role="alert">
          {item.message}
        </div>
      );
    case "turn_end":
      if (item.stopReason === "end_turn") return null;
      return (
        <div className="turn-end">
          <span>Turn ended: {item.stopReason.replace("_", " ")}</span>
        </div>
      );
    case "approval":
      return null;
  }
}

export function TaskPanel({
  workItem,
  detail,
  detailLoading,
  detailError,
  workerEvents,
  workItems,
  activeTab,
  onChangeTab,
  onBoardMode,
  onClose,
  onSendMessage,
  onCancel,
  onDiscard,
  onRebaseRetest,
  onLand,
  cardCallbacks,
}: TaskPanelProps) {
  const [messageDraft, setMessageDraft] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingLandConfirm, setPendingLandConfirm] = useState<{
    workItemId: string;
    confirmation: PendingLandConfirmation;
  } | null>(null);
  const [yesNudge, setYesNudge] = useState(false);

  const actions = useMemo(() => getWorkItemActions(workItem), [workItem]);
  const statusMeta = useMemo(() => getWorkItemStatusMeta(workItem), [workItem]);
  const headerBase = useMemo(() => getWorkItemHeaderBase(workItem), [workItem]);
  const workItemDiffFlags = useMemo(() => getWorkItemDiffFlags(workItem), [workItem]);
  const activeLandConfirm = useMemo(
    () =>
      pendingLandConfirm && pendingLandConfirm.workItemId === workItem.id
        ? resolveVisibleLandConfirmation(pendingLandConfirm.confirmation, workItem)
        : null,
    [pendingLandConfirm, workItem],
  );
  const checkCounts = getCheckCounts(workItem.checks);
  const checkFailureKind = getCheckFailureKind(workItem.checks);
  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item])),
    [workItems],
  );

  const taskCards = detail?.cards ?? [];
  const taskMessages = detail?.messages ?? [];

  const workerVm = useMemo(() => {
    const filteredEvents = filterWorkerSessionEventsForTaskThread(workerEvents, taskCards);
    const syntheticSession: SessionInfo = {
      id: workItem.sessionId ?? `task-${workItem.id}`,
      projectId: workItem.projectId,
      profileId: workItem.profileId,
      agentId: "worker",
      title: workItem.title,
      cwd: workItem.branch,
      status:
        workItem.state === "working" || workItem.state === "landing"
          ? "running"
          : workItem.state === "waiting"
            ? "awaiting_approval"
            : workItem.state === "interrupted"
              ? "interrupted"
              : workItem.state === "failed"
                ? "error"
                : "idle",
      createdAt: workItem.createdAt,
    };
    return deriveSessionViewModel(syntheticSession, filteredEvents);
  }, [taskCards, workerEvents, workItem]);

  async function runTaskAction(fn: () => Promise<void>) {
    setActionBusy(true);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Task action failed");
    } finally {
      setActionBusy(false);
    }
  }

  async function submitMessage(bypassYesGuard = false) {
    const trimmed = messageDraft.trim();
    if (!trimmed || actionBusy || !actions.canMessage) return;
    if (!bypassYesGuard) {
      const decision = evaluateComposerSubmission(trimmed, taskCards);
      if (decision.action === "point_to_approval") {
        setYesNudge(true);
        return;
      }
    }
    await runTaskAction(async () => {
      await onSendMessage(workItem.id, trimmed);
      setMessageDraft("");
      setYesNudge(false);
    });
  }

  function handleMessageKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitMessage(false);
    }
  }

  const tabs: { id: TaskPanelTab; label: string }[] = [
    { id: "thread", label: STRINGS.task.tabs.thread },
    { id: "diff", label: STRINGS.task.tabs.diff },
    { id: "checks", label: STRINGS.task.tabs.checks },
    { id: "land", label: STRINGS.task.tabs.land },
  ];

  return (
    <section className="m8-right-content" aria-label={`Task #${workItem.number}: ${workItem.title}`}>
      <header className="m8-task-panel-header">
        <div className="m8-task-panel-nav">
          {onBoardMode ? (
            <button type="button" className="board-back-link" onClick={onClose}>
              {STRINGS.task.backToBoardInspector}
            </button>
          ) : (
            <span className="m8-task-chip">#{workItem.number}</span>
          )}
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label={STRINGS.task.closeTaskPanel}
            title={STRINGS.task.closeTaskPanel}
          >
            ×
          </button>
        </div>

        <div className="m8-task-panel-title-row">
          <h2 className="m8-task-panel-title">
            {onBoardMode ? `#${workItem.number} ${workItem.title}` : workItem.title}
          </h2>
          <span className="m8-status-pill" data-tone={statusMeta.tone}>
            <span className="m8-tone-dot" data-tone={statusMeta.tone} aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
        </div>

        <div className="m8-task-panel-branch">
          <code>{workItem.branch}</code>
          <span aria-hidden="true">→</span>
          <code>{workItem.targetBranch}</code>
          {headerBase && (
            <span
              className="m8-task-panel-base"
              data-base-kind={headerBase.kind}
              title={`${headerBase.label} ${headerBase.sha}`}
            >
              <span className="m8-task-panel-base-label">{headerBase.label}</span>
              <code className="board-sha">@{headerBase.shortSha}</code>
            </span>
          )}
        </div>

        <div className="m8-task-panel-actions">
          {actions.canRebaseRetest && actions.rebaseCandidateSha && (
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={actionBusy}
              onClick={() =>
                void runTaskAction(() => onRebaseRetest(workItem.id, actions.rebaseCandidateSha!))
              }
            >
              {actionBusy ? STRINGS.task.actions.rebasing : STRINGS.task.actions.rebaseRetest}
            </button>
          )}
          {actions.canCancel && (
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              disabled={actionBusy}
              onClick={() => void runTaskAction(() => onCancel(workItem.id))}
            >
              {actionBusy ? STRINGS.task.actions.cancelling : STRINGS.task.actions.cancel}
            </button>
          )}
          {actions.canDiscard && (
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              disabled={actionBusy}
              onClick={() => void runTaskAction(() => onDiscard(workItem.id))}
            >
              {actionBusy ? STRINGS.task.actions.discarding : STRINGS.task.actions.discard}
            </button>
          )}
        </div>

        <div className="m8-panel-tabs" role="tablist" aria-label="Task views">
          {tabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`m8-panel-tab ${activeTab === tab.id ? "is-active" : ""}`}
              onClick={() => onChangeTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {(detailError || actionError) && (
        <div className="inline-error m8-panel-error" role="alert">
          {actionError ?? detailError}
        </div>
      )}

      <div className="m8-task-panel-body">
        {activeTab === "thread" && (
          <div className="m8-task-thread">
            <div className="m8-task-brief-card">
              <div className="m8-section-mini-label">{STRINGS.task.briefHeading}</div>
              <div className="m8-task-brief-text">{workItem.brief}</div>
              {workItem.state === "waiting" && (
                <div className="m8-task-wait-box">
                  <strong>{STRINGS.task.waitHeading}:</strong> {workItem.wait.detail}
                </div>
              )}
              {workItem.detail && <div className="muted-note">{workItem.detail}</div>}
            </div>

            {detailLoading && !detail && <p className="muted-note">Loading task thread…</p>}

            {taskMessages.length > 0 && (
              <div className="m8-task-messages">
                {taskMessages.map(msg => (
                  <div key={msg.id} className="m8-task-msg">
                    <div className="m8-msg-header">
                      <span className="msg-label">
                        {msg.source === "user"
                          ? STRINGS.conversation.youLabel
                          : STRINGS.conversation.coordinatorLabel}
                      </span>
                      <span className="meta-pill" data-delivery={msg.delivery}>
                        {STRINGS.cards.deliveryLabels[msg.delivery]}
                      </span>
                    </div>
                    <div className="msg-text">{msg.text}</div>
                  </div>
                ))}
              </div>
            )}

            {taskCards.length > 0 && (
              <div className="m8-task-cards">
                {taskCards.map(cardEntry => (
                  <ConversationCardView
                    key={cardEntry.id}
                    entry={cardEntry}
                    workItemsById={workItemsById}
                    callbacks={cardCallbacks}
                  />
                ))}
              </div>
            )}

            {workerVm.items.length > 0 && (
              <div className="m8-task-worker-stream">
                {workerVm.items.map(item => (
                  <WorkerTimelineItem key={item.key} item={item} />
                ))}
              </div>
            )}

            {taskMessages.length === 0 && taskCards.length === 0 && workerVm.items.length === 0 && !detailLoading && (
              <p className="muted-note">{STRINGS.task.threadEmpty}</p>
            )}
          </div>
        )}

        {activeTab === "diff" && (
          <div className="m8-task-diff">
            {workItem.diffStat && (
              <div className="m8-task-section">
                <div className="m8-section-mini-label">{STRINGS.task.diffStatHeading}</div>
                <pre className="m8-diffstat-box">{workItem.diffStat}</pre>
              </div>
            )}
            <div className="m8-task-section">
              <div className="m8-section-mini-label">{STRINGS.task.diffPatchHeading}</div>
              {detail?.diff ? (
                <pre className="m8-diff-patch">{renderDiffLines(detail.diff)}</pre>
              ) : (
                <p className="muted-note">{STRINGS.task.diffEmpty}</p>
              )}
            </div>
          </div>
        )}

        {activeTab === "checks" && (
          <div className="m8-task-checks">
            {!workItem.checks ? (
              <p className="muted-note">{STRINGS.task.checksEmpty}</p>
            ) : workItem.checks.outcome === "unavailable" ? (
              <div className="m8-checks-unavailable-card">
                <div className="m8-card-meta-row">
                  <CheckStatusPill checks={workItem.checks} showCounts={false} />
                </div>
                <p>{STRINGS.task.checksUnavailableBody}</p>
                <DiffFlagChips diffFlags={workItemDiffFlags} />
                <div className="m8-kv-row">
                  <span>{STRINGS.task.landCandidateSha}</span>
                  <code className="board-sha">{workItem.checks.candidateSha}</code>
                </div>
              </div>
            ) : (
              <div className="m8-checks-card" data-outcome={workItem.checks.outcome}>
                <div className="m8-card-meta-row">
                  <CheckStatusPill checks={workItem.checks} showCounts={false} />
                  <FailureKindPill failureKind={checkFailureKind} />
                  <code className="board-sha" title={workItem.checks.candidateSha}>
                    {formatShortSha(workItem.checks.candidateSha)}
                  </code>
                </div>
                {workItem.checks.outcome === "partial" && (
                  <p className="m8-checks-partial-note">
                    {STRINGS.task.checksPartialBody(workItem.checks.counts.skipped)}
                  </p>
                )}
                <DiffFlagChips diffFlags={workItemDiffFlags} />
                <div className="m8-kv-list">
                  {checkCounts && (
                    <div className="m8-kv-row">
                      <span>{STRINGS.task.checksCountsLabel}</span>
                      <span className="m8-checks-counts" data-outcome={workItem.checks.outcome}>
                        {formatCheckCounts(checkCounts)}
                      </span>
                    </div>
                  )}
                  {checkFailureKind && (
                    <div className="m8-kv-row">
                      <span>{STRINGS.task.checksFailureKindLabel}</span>
                      <span>{STRINGS.checks.failureKindNames[checkFailureKind]}</span>
                    </div>
                  )}
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.checksCommandLabel}</span>
                    <code>{workItem.checks.command}</code>
                  </div>
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.checksCwdLabel}</span>
                    <code>{workItem.checks.cwd}</code>
                  </div>
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.checksExitCodeLabel}</span>
                    <code>{workItem.checks.exitCode === null ? "—" : workItem.checks.exitCode}</code>
                  </div>
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.checksTimeoutLabel}</span>
                    <span>{workItem.checks.timeoutSec}s</span>
                  </div>
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.checksFinishedLabel}</span>
                    <span>{formatBoardTimestamp(workItem.checks.finishedAt)}</span>
                  </div>
                </div>
                {workItem.checks.detail && (
                  <pre className="board-failure-box">{workItem.checks.detail}</pre>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "land" && (
          <div className="m8-task-land">
            <div className="m8-land-summary-card">
              <div className="m8-section-mini-label">{STRINGS.task.landTitle}</div>
              <div className="m8-kv-list">
                <div className="m8-kv-row">
                  <span>{STRINGS.task.landTargetBranch}</span>
                  <code>{workItem.targetBranch}</code>
                </div>
                <div className="m8-kv-row">
                  <span>{STRINGS.task.landCandidateSha}</span>
                  <code className="m8-full-sha">
                    {workItem.candidateSha ?? "—"}
                  </code>
                </div>
                {workItem.checks && (
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.landChecksLabel}</span>
                    <span className="m8-land-checks-value">
                      <CheckStatusPill checks={workItem.checks} />
                    </span>
                  </div>
                )}
              </div>

              <DiffFlagChips diffFlags={workItemDiffFlags} />

              {workItem.diffStat && <pre className="m8-diffstat-box">{workItem.diffStat}</pre>}

              {actions.canRebaseRetest && workItem.baseBehindBy && actions.rebaseCandidateSha && (
                <div className="m8-card-warn">
                  <div>{STRINGS.task.landBaseBehindWarning(workItem.baseBehindBy)}</div>
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    disabled={actionBusy}
                    onClick={() =>
                      void runTaskAction(() =>
                        onRebaseRetest(workItem.id, actions.rebaseCandidateSha!),
                      )
                    }
                  >
                    {actionBusy
                      ? STRINGS.task.actions.rebasing
                      : STRINGS.task.actions.rebaseRetest}
                  </button>
                </div>
              )}

              {actions.needsChecksUnavailableConfirm && (
                <div className="m8-checks-unavailable-card">
                  <strong>{STRINGS.task.checksUnavailableTitle}</strong>
                  <p>{STRINGS.task.checksUnavailableBody}</p>
                </div>
              )}

              {actions.needsPartialChecksConfirm &&
                workItem.state === "ready" &&
                workItem.checks.outcome === "partial" && (
                  <div className="m8-checks-partial-card">
                    <strong>{STRINGS.task.checksPartialTitle}</strong>
                    <p>{STRINGS.task.checksPartialBody(workItem.checks.counts.skipped)}</p>
                    <div className="m8-checks-counts" data-outcome="partial">
                      {formatCheckCounts(workItem.checks.counts)}
                    </div>
                  </div>
                )}

              {!actions.canLand && (
                <p className="muted-note">{STRINGS.task.landNotReadyNote(workItem.state)}</p>
              )}

              {actions.canLand && actions.landCandidateSha && (
                <div className="m8-land-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={actionBusy}
                    onClick={() => {
                      const initialConfirm = getInitialLandConfirmation(
                        workItem.checks,
                        actions.landCandidateSha!,
                        workItemDiffFlags,
                      );
                      if (initialConfirm) {
                        setPendingLandConfirm({
                          workItemId: workItem.id,
                          confirmation: initialConfirm,
                        });
                        return;
                      }
                      void runTaskAction(async () => {
                        const { pendingConfirmation } = await executeLandAttempt({
                          workItemId: workItem.id,
                          candidateSha: actions.landCandidateSha!,
                          checks: workItem.checks,
                          diffFlags: workItemDiffFlags,
                          liveWorkItem: workItem,
                          onLand,
                        });
                        setPendingLandConfirm(
                          pendingConfirmation
                            ? { workItemId: workItem.id, confirmation: pendingConfirmation }
                            : null,
                        );
                      });
                    }}
                  >
                    {actionBusy ? STRINGS.task.actions.landing : STRINGS.task.actions.land}
                  </button>
                </div>
              )}

              {activeLandConfirm && (
                <LandConfirmationBox
                  confirmation={activeLandConfirm}
                  busy={actionBusy}
                  onConfirm={() =>
                    void runTaskAction(async () => {
                      const { pendingConfirmation } = await executeLandConfirmation({
                        workItemId: workItem.id,
                        pending: activeLandConfirm,
                        liveWorkItem: workItem,
                        fallbackDiffFlags: workItemDiffFlags,
                        onLand,
                      });
                      setPendingLandConfirm(
                        pendingConfirmation
                          ? { workItemId: workItem.id, confirmation: pendingConfirmation }
                          : null,
                      );
                    })
                  }
                  onCancel={() => setPendingLandConfirm(null)}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {activeTab === "thread" && actions.canMessage && (
        <footer className="m8-task-panel-footer">
          {yesNudge && (
            <div className="m8-yes-nudge" role="alert">
              <div className="m8-yes-nudge-copy">
                <strong>{STRINGS.conversation.yesNudgeTitle}</strong>
                <p>{STRINGS.conversation.yesNudgeBody}</p>
              </div>
              <div className="m8-yes-nudge-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => void submitMessage(true)}
                >
                  {STRINGS.conversation.sendAsTextAnyway}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => setYesNudge(false)}
                >
                  {STRINGS.conversation.dismissNudge}
                </button>
              </div>
            </div>
          )}

          {actions.clearsCandidateOnMessage && (
            <div className="m8-ready-followup-note">{STRINGS.task.readyFollowupNote}</div>
          )}

          <div className="prompt-box">
            <textarea
              className="prompt-input"
              rows={2}
              value={messageDraft}
              onChange={event => {
                setMessageDraft(event.target.value);
                if (yesNudge) setYesNudge(false);
              }}
              onKeyDown={handleMessageKeyDown}
              placeholder={STRINGS.task.messageBoxPlaceholder}
              aria-label={STRINGS.task.messageBoxPlaceholder}
            />
            <div className="prompt-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={actionBusy || !messageDraft.trim()}
                onClick={() => void submitMessage(false)}
              >
                {actionBusy ? STRINGS.conversation.sending : STRINGS.conversation.send}
              </button>
            </div>
          </div>
        </footer>
      )}
    </section>
  );
}
