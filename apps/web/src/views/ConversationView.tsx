import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type {
  AgentChoice,
  BoardScene,
  PendingDecisionEntry,
  ProfileCheckResult,
  TaskOutcome,
  ConversationEntry,
  Profile,
  PublicProfile,
  ProjectConversation,
  SendConversationMessageRequest,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  readCachedModelDisplayNames,
  resolveEffectiveCoordinatorChoice,
} from "../state/agent-settings.js";
import { formatBoardTimestamp } from "../state/board.js";
import {
  resolveHistoricalAnchor,
  type ComposerAnchorChip,
} from "../state/m8-anchors.js";
import {
  applyComposerSubmitResult,
  executeComposerSubmit,
  getReassignTargets,
  keepEditingClosedTaskOffer,
  resolveReassignTargetId,
  type ClosedTaskFallbackOffer,
  type ComposerDraftState,
  type SendConversationMessageFn,
} from "../state/m8-cards.js";
import {
  executeLandAttempt,
  executeLandConfirmation,
  resolveVisibleLandConfirmation,
  type PendingLandConfirmation,
} from "../state/m8-checks.js";
import {
  buildConversationTimeline,
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
  formatLocalizedDateTime,
  resolveActivePendingApprovalPointerId,
  resolveDemoClockMs,
  resolveTaskRowClockIntervalMs,
  type RoutedChipViewModel,
} from "../state/m8-legibility.js";
import { derivePendingDecisionsFromEntries } from "../state/m8-store.js";
import {
  describeCoordinatorInactiveState,
  type CoordinatorAgentInfo,
} from "../state/m8-coordinator.js";
import {
  isConnectionDisconnected,
  type ConnectionStatus,
} from "../state/reconnect.js";
import { ConversationCardView, type CardActionCallbacks } from "./ConversationCardView.js";
import { ConversationTaskRow } from "./ConversationTaskRow.js";
import { ConversationLiveBar, PendingDecisionsTray } from "./PendingDecisionsTray.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";
import { CopyMarkdownButton, MarkdownText, UserMessageText } from "./MarkdownText.js";

export function ClosedTaskOfferBanner({
  offer,
  sending,
  onSendToCoordinator,
  onKeepEditing,
}: {
  offer: ClosedTaskFallbackOffer;
  sending: boolean;
  onSendToCoordinator: () => void;
  onKeepEditing: () => void;
}) {
  return (
    <div
      className="m8-closed-task-offer"
      role="alert"
      data-closed-task-number={offer.taskNumber}
      data-offer-source={offer.source}
      {...(offer.taskState ? { "data-closed-task-state": offer.taskState } : {})}
    >
      <div className="m8-closed-task-offer-copy">
        <strong>{STRINGS.conversation.closedTaskOfferTitle(offer.taskNumber, offer.taskTitle)}</strong>
        <p>
          {offer.reason} {STRINGS.conversation.closedTaskOfferHint}
        </p>
      </div>
      <div className="m8-closed-task-offer-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={sending}
          onClick={onSendToCoordinator}
        >
          {sending ? STRINGS.conversation.sending : STRINGS.conversation.sendToCoordinatorInstead}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={sending}
          onClick={onKeepEditing}
        >
          {STRINGS.conversation.keepEditing}
        </button>
      </div>
    </div>
  );
}

export function ComposerErrorBanner({
  message,
  canRetry,
  sending,
  onRetry,
  onDismiss,
}: {
  message: string;
  canRetry: boolean;
  sending: boolean;
  onRetry?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="inline-error m8-composer-error" role="alert">
      <span className="m8-composer-error-text">{message}</span>
      <div className="m8-composer-error-actions">
        {canRetry && onRetry && (
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={sending}
            onClick={onRetry}
          >
            {STRINGS.conversation.retrySend}
          </button>
        )}
        <button
          type="button"
          className="btn-icon"
          onClick={onDismiss}
          aria-label="Dismiss error"
        >
          ×
        </button>
      </div>
    </div>
  );
}

function RoutedChipInline({
  chip,
  workItemsById,
  onOpenTask,
  onReassignRoute,
}: {
  chip: RoutedChipViewModel;
  workItemsById: ReadonlyMap<string, WorkItem>;
  onOpenTask: (workItemId: string) => void;
  onReassignRoute: (currentWorkItemId: string, routeCardId: string, targetWorkItemId: string) => Promise<void>;
}) {
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [reassignBusy, setReassignBusy] = useState(false);

  const reassignTargets = useMemo(
    () => getReassignTargets(chip.workItemId, workItemsById),
    [chip.workItemId, workItemsById],
  );
  const canReassign = chip.delivery === "queued" && reassignTargets.length > 0;
  const effectiveTargetId = resolveReassignTargetId(reassignTargetId, reassignTargets);

  return (
    <div className="m8-routed-inline" data-routed-entry={chip.entryId}>
      <button
        type="button"
        className="m8-routed-inline-chip"
        title={`#${chip.taskNumber} · ${chip.title}`}
        onClick={() => onOpenTask(chip.workItemId)}
      >
        <span aria-hidden="true">{STRINGS.legibility.routedPrefix}</span>
        <span>{chip.title}</span>
        {chip.showNumber && (
          <span className="m8-routed-inline-num">{STRINGS.legibility.shortNumber(chip.taskNumber)}</span>
        )}
      </button>
      {canReassign && (
        <button
          type="button"
          className="m8-routed-inline-reassign"
          disabled={reassignBusy}
          aria-expanded={reassignOpen}
          onClick={() => {
            setReassignOpen(open => !open);
            setReassignTargetId(reassignTargets[0]?.id ?? "");
          }}
        >
          {STRINGS.legibility.reassign}
        </button>
      )}
      {reassignOpen && canReassign && (
        <div className="m8-inline-reassign">
          <label className="m8-inline-label" htmlFor={`reassign-inline-${chip.entryId}`}>
            {STRINGS.cards.reassignToLabel}
          </label>
          <select
            id={`reassign-inline-${chip.entryId}`}
            className="select"
            value={effectiveTargetId}
            onChange={event => setReassignTargetId(event.target.value)}
          >
            {reassignTargets.map(target => (
              <option key={target.id} value={target.id}>
                {target.title} ({STRINGS.legibility.shortNumber(target.number)})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={reassignBusy || !effectiveTargetId}
            onClick={() => {
              if (!effectiveTargetId) return;
              setReassignBusy(true);
              void onReassignRoute(chip.workItemId, chip.entryId, effectiveTargetId).finally(() => {
                setReassignBusy(false);
                setReassignOpen(false);
              });
            }}
          >
            {STRINGS.cards.confirmReassign}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={reassignBusy}
            onClick={() => setReassignOpen(false)}
          >
            {STRINGS.cards.cancelReassign}
          </button>
        </div>
      )}
    </div>
  );
}

const INITIAL_COMPOSER_STATE: ComposerDraftState = {
  draft: "",
  sendError: null,
  sendErrorCanRetry: false,
  coordinatorRequired: false,
  pendingYesNudge: null,
  pendingClosedTaskOffer: null,
};

type ConversationViewProps = {
  conversation: ProjectConversation | null;
  effectiveCoordinator?: AgentChoice | null;
  entries: readonly ConversationEntry[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  nextBeforeSeq: number | null;
  loadingHistory: boolean;
  historyError?: string | null;
  syncError?: string | null;
  onRetrySync?: () => void;
  connectionStatus?: ConnectionStatus;
  isDemoMode?: boolean;
  workItems: readonly WorkItem[];
  taskOutcomes?: readonly TaskOutcome[];
  taskDetailsByWorkItemId?: ReadonlyMap<string, WorkItemDetailResponse>;
  boardScene: BoardScene | null;
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly CoordinatorAgentInfo[];
  profileChecksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  composerAnchors: readonly ComposerAnchorChip[];
  coordinatorBusy?: boolean;
  coordinatorError?: string | null;
  initialCoordinatorRequired?: boolean;
  onSelectCoordinator?: (profileId: string) => Promise<void>;
  onOpenAgentSettings?: () => void;
  onOpenProfilesSettings?: () => void;
  onLoadEarlier: () => Promise<void>;
  onSendMessage: SendConversationMessageFn;
  onRemoveAnchor: (anchor: { featureId: string; sampleId?: string }) => void;
  onOpenBoardAnchor: (target: { featureId: string; sampleId?: string }) => void;
  cardCallbacks: CardActionCallbacks;
};

export function ConversationView({
  conversation,
  effectiveCoordinator,
  entries,
  pendingDecisions: propPendingDecisions,
  nextBeforeSeq,
  loadingHistory,
  historyError = null,
  syncError = null,
  onRetrySync,
  connectionStatus = "Connected",
  isDemoMode = false,
  workItems,
  taskOutcomes,
  boardScene,
  profiles,
  agents,
  profileChecksByProfileId,
  composerAnchors,
  initialCoordinatorRequired = false,
  onOpenAgentSettings,
  onOpenProfilesSettings,
  onLoadEarlier,
  onSendMessage,
  onRemoveAnchor,
  onOpenBoardAnchor,
  cardCallbacks,
}: ConversationViewProps) {
  const [composer, setComposer] = useState<ComposerDraftState>(() => ({
    ...INITIAL_COMPOSER_STATE,
    coordinatorRequired: initialCoordinatorRequired,
  }));
  const [sending, setSending] = useState(false);
  const [landBusyTaskId, setLandBusyTaskId] = useState<string | null>(null);
  const [pendingLandConfirm, setPendingLandConfirm] = useState<{
    workItemId: string;
    confirmation: PendingLandConfirmation;
  } | null>(null);
  const [landError, setLandError] = useState<string | null>(null);

  const streamRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickToBottomRef = useRef(true);

  const disconnected = isConnectionDisconnected(connectionStatus, isDemoMode);
  const projectId = conversation?.projectId ?? null;
  const resolvedCoordinator =
    effectiveCoordinator !== undefined
      ? effectiveCoordinator
      : resolveEffectiveCoordinatorChoice(null, conversation);
  const hasCoordinator = resolvedCoordinator !== null;
  const coordinatorKey = resolvedCoordinator
    ? `${resolvedCoordinator.profileId}\0${resolvedCoordinator.model ?? ""}`
    : "";

  useEffect(() => {
    setComposer(prev => ({
      ...prev,
      sendError: null,
      sendErrorCanRetry: false,
      coordinatorRequired: false,
      pendingYesNudge: null,
      pendingClosedTaskOffer: null,
    }));
    setPendingLandConfirm(null);
    setLandError(null);
  }, [projectId, coordinatorKey]);

  const needsCoordinator = !hasCoordinator || Boolean(composer.coordinatorRequired);
  const openAgentSettings = onOpenAgentSettings ?? onOpenProfilesSettings ?? (() => {});

  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item])),
    [workItems],
  );
  const pendingDecisions = useMemo(
    () => propPendingDecisions ?? derivePendingDecisionsFromEntries(entries),
    [propPendingDecisions, entries],
  );

  // Single shared clock: 1s while any live timer is < 1m, 15s for longer live timers,
  // 30s while finished rows show relative completion times, and off when idle with no timed rows.
  const [clockMs, setClockMs] = useState(() => Date.now());
  const clockIntervalMs = useMemo(
    () =>
      disconnected || isDemoMode
        ? null
        : resolveTaskRowClockIntervalMs({
            workItems,
            pendingDecisions,
            nowMs: clockMs,
          }),
    [disconnected, isDemoMode, workItems, pendingDecisions, clockMs],
  );

  useEffect(() => {
    if (clockIntervalMs === null) return;
    setClockMs(Date.now());
    const id = window.setInterval(() => setClockMs(Date.now()), clockIntervalMs);
    return () => window.clearInterval(id);
  }, [clockIntervalMs]);

  const effectiveNowMs = useMemo(
    () => (isDemoMode ? resolveDemoClockMs(workItems, entries, clockMs) : clockMs),
    [isDemoMode, workItems, entries, clockMs],
  );

  const cachedModelNames = useMemo(
    () => readCachedModelDisplayNames(),
    [profileChecksByProfileId],
  );

  const timeline = useMemo(
    () =>
      buildConversationTimeline({
        entries,
        workItems,
        outcomes: taskOutcomes,
        pendingDecisions,
        profiles,
        agents,
        checksByProfileId: profileChecksByProfileId,
        cachedModelNames,
        disconnected,
        nowMs: effectiveNowMs,
      }),
    [
      entries,
      workItems,
      taskOutcomes,
      pendingDecisions,
      profiles,
      agents,
      profileChecksByProfileId,
      cachedModelNames,
      disconnected,
      effectiveNowMs,
    ],
  );

  const liveBar = useMemo(
    () =>
      buildLiveBarViewModel({
        coordinator: conversation?.coordinator ?? null,
        workItems,
        pendingDecisions,
        disconnected,
      }),
    [conversation?.coordinator, workItems, pendingDecisions, disconnected],
  );

  const decisionsTray = useMemo(
    () =>
      buildDecisionsTrayViewModel({
        pendingDecisions,
        workItems,
      }),
    [pendingDecisions, workItems],
  );

  const guardEntries = useMemo(() => {
    if (pendingDecisions.length === 0) return entries;
    const byId = new Map(entries.map(entry => [entry.id, entry] as const));
    for (const dec of pendingDecisions) {
      if (!byId.has(dec.id)) byId.set(dec.id, dec);
    }
    return [...byId.values()].sort((a, b) => a.seq - b.seq);
  }, [entries, pendingDecisions]);

  const visibleLandConfirm = useMemo(() => {
    if (!pendingLandConfirm) return null;
    const item = workItemsById.get(pendingLandConfirm.workItemId);
    if (!item || item.state !== "ready") return null;
    const resolved = resolveVisibleLandConfirmation(
      pendingLandConfirm.confirmation,
      item,
      item.candidateSha,
      { isCardSettled: false },
    );
    return resolved ? { workItemId: pendingLandConfirm.workItemId, confirmation: resolved } : null;
  }, [pendingLandConfirm, workItemsById]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [entries]);

  function jumpToCard(cardId: string) {
    const el =
      document.querySelector(`[data-tray-decision="${cardId}"]`) ??
      document.getElementById(`m8-card-${cardId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function handleLandRowClick(workItem: WorkItem) {
    if (workItem.state !== "ready") return;
    setLandBusyTaskId(workItem.id);
    setLandError(null);
    try {
      const { pendingConfirmation } = await executeLandAttempt({
        workItemId: workItem.id,
        candidateSha: workItem.candidateSha,
        checks: workItem.checks,
        diffFlags: workItem.diffFlags,
        hostCheck: workItem.hostCheck,
        acceptance: workItem.acceptance,
        liveWorkItem: workItem,
        onLand: cardCallbacks.onLandTask,
      });
      setPendingLandConfirm(
        pendingConfirmation ? { workItemId: workItem.id, confirmation: pendingConfirmation } : null,
      );
    } catch (err) {
      setLandError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setLandBusyTaskId(prev => (prev === workItem.id ? null : prev));
    }
  }

  async function handleConfirmRowLand(confirmation: PendingLandConfirmation, workItem: WorkItem) {
    if (workItem.state !== "ready") return;
    setLandBusyTaskId(workItem.id);
    setLandError(null);
    try {
      const { pendingConfirmation } = await executeLandConfirmation({
        workItemId: workItem.id,
        pending: confirmation,
        liveWorkItem: workItem,
        fallbackDiffFlags: workItem.diffFlags,
        fallbackAcceptance: workItem.acceptance,
        onLand: cardCallbacks.onLandTask,
      });
      setPendingLandConfirm(
        pendingConfirmation ? { workItemId: workItem.id, confirmation: pendingConfirmation } : null,
      );
    } catch (err) {
      setLandError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setLandBusyTaskId(prev => (prev === workItem.id ? null : prev));
    }
  }

  async function submitText(
    text: string,
    opts: { bypassYesGuard?: boolean; route?: SendConversationMessageRequest["route"] } = {},
  ) {
    if (!text || sending || needsCoordinator) return;
    setSending(true);
    setComposer(prev => ({ ...prev, sendError: null }));
    try {
      const result = await executeComposerSubmit({
        text,
        entries: guardEntries,
        workItems,
        anchors: composerAnchors,
        bypassYesGuard: opts.bypassYesGuard,
        route: opts.route,
        connectionStatus,
        onSendMessage,
      });
      setComposer(prev => applyComposerSubmitResult(prev, result));
      if (result.status === "point_to_approval") {
        const firstId = result.pendingApprovalCardIds[0];
        if (firstId) jumpToCard(firstId);
      }
    } finally {
      setSending(false);
    }
  }

  async function handleSubmit(bypassYesGuard = false) {
    const trimmed = composer.draft.trim();
    if (!trimmed || sending || needsCoordinator) return;
    await submitText(trimmed, { bypassYesGuard });
  }

  async function handleSendToCoordinatorInstead() {
    const offer = composer.pendingClosedTaskOffer;
    if (!offer || sending) return;
    await submitText(offer.text, { route: "coordinator" });
  }

  function handleKeepEditing() {
    setComposer(keepEditingClosedTaskOffer);
    textareaRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSubmit(false);
    }
  }

  const syncErrorBanner = syncError ? (
    <div className="inline-error m8-sync-error-banner" role="alert">
      <span>{syncError}</span>
      {onRetrySync && (
        <button type="button" className="btn btn-sm btn-subtle" onClick={onRetrySync}>
          {STRINGS.shell.retry}
        </button>
      )}
    </div>
  ) : null;

  const activeCoordinator = conversation?.coordinator ?? null;
  const coordinatorInactive = disconnected
    ? null
    : describeCoordinatorInactiveState(activeCoordinator);

  return (
    <div
      className="m8-conversation"
      data-disconnected={disconnected ? "true" : undefined}
    >
      {syncErrorBanner}
      {activeCoordinator?.status === "error" && activeCoordinator.quotaError && (
        <div className="inline-error m8-sync-error-banner m8-quota-error-banner" role="alert">
          <div className="m8-quota-error-copy">
            <strong>{STRINGS.coordinator.quotaExhaustedTitle}</strong>
            <AgentQuotaHint {...activeCoordinator.quotaError} />
          </div>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            onClick={onOpenProfilesSettings ?? openAgentSettings}
          >
            {STRINGS.coordinator.manageProfiles}
          </button>
        </div>
      )}
      <div
        ref={streamRef}
        className="m8-transcript"
        onScroll={() => {
          const el = streamRef.current;
          if (!el) return;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {(nextBeforeSeq !== null || historyError) && (
          <div className="m8-load-more-row">
            {nextBeforeSeq !== null && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={loadingHistory}
                onClick={() => void onLoadEarlier()}
              >
                {loadingHistory ? STRINGS.conversation.loadingEarlier : STRINGS.conversation.loadEarlier}
              </button>
            )}
            {historyError && (
              <div className="inline-error m8-load-more-error" role="alert">
                {historyError}
              </div>
            )}
          </div>
        )}

        {timeline.length === 0 ? (
          !hasCoordinator ? (
            <div className="m8-transcript-empty m8-no-coordinator-empty" data-no-coordinator="true">
              <p className="m8-no-coordinator-sentence">{STRINGS.agents.noCoordinatorSentence}</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={openAgentSettings}
              >
                {STRINGS.agents.openAgentSettings}
              </button>
            </div>
          ) : (
            <div className="m8-transcript-empty">
              <h2>{STRINGS.conversation.emptyTitle}</h2>
              <p className="muted-note">{STRINGS.conversation.emptyBody}</p>
            </div>
          )
        ) : (
          <div className="m8-transcript-items">
            {landError && (
              <div className="inline-error m8-composer-error" role="alert">
                {landError}
              </div>
            )}
            {timeline.map(item => {
              if (item.kind === "task_row") {
                const workItem = workItemsById.get(item.row.workItemId);
                return (
                  <ConversationTaskRow
                    key={item.id}
                    row={item.row}
                    workItem={workItem}
                    disconnected={disconnected}
                    landBusy={landBusyTaskId === item.row.workItemId}
                    landConfirmation={
                      visibleLandConfirm?.workItemId === item.row.workItemId
                        ? visibleLandConfirm.confirmation
                        : null
                    }
                    onOpenTask={cardCallbacks.onOpenTask}
                    onLandClick={wi => void handleLandRowClick(wi)}
                    onConfirmLand={(confirm, wi) => void handleConfirmRowLand(confirm, wi)}
                    onCancelLand={() => setPendingLandConfirm(null)}
                  />
                );
              }

              if (item.kind === "qa_line") {
                const summary =
                  item.status === "answered"
                    ? STRINGS.legibility.decisionsTray.qaLine(
                        item.questionText,
                        item.answerText ?? STRINGS.cards.questionAnswered,
                      )
                    : item.cancelledByUserMessage
                      ? STRINGS.legibility.decisionsTray.qaLine(
                          item.questionText,
                          STRINGS.cards.questionSuperseded,
                        )
                      : STRINGS.legibility.decisionsTray.qaLine(
                          item.questionText,
                          STRINGS.cards.questionCancelled,
                        );
                return (
                  <div
                    key={item.id}
                    className="m8-qa-collapsed-line"
                    data-qa-line={item.id}
                    data-qa-status={item.status}
                  >
                    {item.workItemId ? (
                      <button
                        type="button"
                        className="m8-qa-origin-link"
                        onClick={() => cardCallbacks.onOpenTask(item.workItemId!, "thread")}
                      >
                        {item.originLabel}
                      </button>
                    ) : (
                      <span className="m8-qa-origin">{item.originLabel}</span>
                    )}
                    <span className="m8-qa-text">{summary}</span>
                  </div>
                );
              }

              if (item.kind === "routed_chip") {
                return (
                  <RoutedChipInline
                    key={item.id}
                    chip={item.chip}
                    workItemsById={workItemsById}
                    onOpenTask={id => cardCallbacks.onOpenTask(id, "thread")}
                    onReassignRoute={cardCallbacks.onReassignRoute}
                  />
                );
              }

              if (item.kind === "card") {
                return (
                  <ConversationCardView
                    key={item.id}
                    entry={item.entry}
                    workItemsById={workItemsById}
                    taskOutcomes={taskOutcomes}
                    callbacks={cardCallbacks}
                  />
                );
              }

              const { entry, routedChip } = item;
              const { message } = entry;
              if (message.role === "user") {
                return (
                  <div key={entry.id} className="msg msg-user m8-msg-user">
                    <div className="m8-msg-header">
                      <span className="msg-label">{STRINGS.conversation.youLabel}</span>
                      {(() => {
                        const timeTooltip = formatLocalizedDateTime(entry.createdAt) ?? undefined;
                        return (
                          <span
                            className="m8-card-time"
                            title={timeTooltip}
                            data-time-tooltip={timeTooltip}
                          >
                            {formatBoardTimestamp(entry.createdAt)}
                          </span>
                        );
                      })()}
                    </div>

                    {message.anchors.length > 0 && (
                      <div className="m8-entry-anchors">
                        {message.anchors.map((anchor, idx) => {
                          const resolved = resolveHistoricalAnchor(anchor, boardScene);
                          return resolved.navigable ? (
                            <button
                              key={`${anchor.featureId}-${anchor.sampleId ?? "f"}-${idx}`}
                              type="button"
                              className={`m8-anchor-chip ${resolved.stale ? "is-historical" : ""}`}
                              onClick={() => onOpenBoardAnchor(resolved.target)}
                              title={
                                resolved.stale
                                  ? `${STRINGS.conversation.historicalAnchorNote} (${STRINGS.conversation.anchorRevPrefix} ${resolved.boardRev})`
                                  : undefined
                              }
                            >
                              <span>{resolved.label}</span>
                              <span className="m8-anchor-rev">
                                {STRINGS.conversation.anchorRevPrefix} {resolved.boardRev}
                              </span>
                            </button>
                          ) : (
                            <span
                              key={`${anchor.featureId}-${anchor.sampleId ?? "f"}-${idx}`}
                              className="m8-anchor-chip is-historical"
                              title={STRINGS.conversation.historicalAnchorNote}
                            >
                              <span>{resolved.label}</span>
                              <span className="m8-anchor-rev">
                                {STRINGS.conversation.anchorRevPrefix} {resolved.boardRev}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="msg-text">
                      <UserMessageText text={message.text} />
                    </div>

                    {routedChip && (
                      <RoutedChipInline
                        chip={routedChip}
                        workItemsById={workItemsById}
                        onOpenTask={id => cardCallbacks.onOpenTask(id, "thread")}
                        onReassignRoute={cardCallbacks.onReassignRoute}
                      />
                    )}

                    {(() => {
                      const activePointerId = resolveActivePendingApprovalPointerId(
                        message.pendingApprovalCardIds,
                        pendingDecisions,
                      );
                      if (!activePointerId) return null;
                      return (
                        <div className="m8-pending-approval-pointer" role="status">
                          <span>{STRINGS.conversation.pendingApprovalJumpHint}</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-subtle"
                            onClick={() => jumpToCard(activePointerId)}
                          >
                            {STRINGS.conversation.jumpToApprovalCard}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                );
              }

              const canCopyMarkdown =
                message.status === "complete" && message.text.trim().length > 0;
              return (
                <div
                  key={entry.id}
                  className={`msg msg-agent m8-msg-coordinator ${
                    message.status === "streaming" && !disconnected ? "is-streaming" : ""
                  }`}
                >
                  <div className="m8-msg-header">
                    <span className="msg-label">{STRINGS.conversation.coordinatorLabel}</span>
                    {message.status === "interrupted" && (
                      <span className="meta-pill">{STRINGS.conversation.interruptedLabel}</span>
                    )}
                    {message.status === "streaming" && disconnected && (
                      <span className="meta-pill">
                        {STRINGS.conversation.disconnectedStreamingLabel}
                      </span>
                    )}
                    <div className="m8-msg-header-actions">
                      {canCopyMarkdown && <CopyMarkdownButton text={message.text} />}
                      {(() => {
                        const timeTooltip = formatLocalizedDateTime(entry.createdAt) ?? undefined;
                        return (
                          <span
                            className="m8-card-time"
                            title={timeTooltip}
                            data-time-tooltip={timeTooltip}
                          >
                            {formatBoardTimestamp(entry.createdAt)}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="msg-text">
                    <MarkdownText
                      text={message.text}
                      streaming={message.status !== "complete"}
                      showCopy={false}
                    />
                    {message.status === "streaming" && !disconnected && (
                      <span
                        className="stream-caret"
                        aria-label={STRINGS.conversation.streamingLabel}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <footer className="m8-composer-dock">
        <PendingDecisionsTray
          tray={decisionsTray}
          disconnected={disconnected}
          onOpenTask={workItemId => cardCallbacks.onOpenTask(workItemId, "thread")}
          onResolveApproval={cardCallbacks.onResolveApproval}
          onAnswerQuestion={cardCallbacks.onAnswerQuestion}
        />

        <ConversationLiveBar liveBar={liveBar} />
        {composer.pendingClosedTaskOffer && (
          <ClosedTaskOfferBanner
            offer={composer.pendingClosedTaskOffer}
            sending={sending}
            onSendToCoordinator={() => void handleSendToCoordinatorInstead()}
            onKeepEditing={handleKeepEditing}
          />
        )}

        {(() => {
          const activeNudgeCardId = resolveActivePendingApprovalPointerId(
            composer.pendingYesNudge?.pendingApprovalCardIds,
            pendingDecisions,
          );
          if (!composer.pendingYesNudge || !activeNudgeCardId) return null;
          return (
            <div className="m8-yes-nudge" role="alert">
              <div className="m8-yes-nudge-copy">
                <strong>{STRINGS.conversation.yesNudgeTitle}</strong>
                <p>{STRINGS.conversation.yesNudgeBody}</p>
              </div>
              <div className="m8-yes-nudge-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => jumpToCard(activeNudgeCardId)}
                >
                  {STRINGS.conversation.jumpToApprovalCard}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => void handleSubmit(true)}
                >
                  {STRINGS.conversation.sendAsTextAnyway}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={() => setComposer(prev => ({ ...prev, pendingYesNudge: null }))}
                >
                  {STRINGS.conversation.dismissNudge}
                </button>
              </div>
            </div>
          );
        })()}

        {composer.sendError && (
          <ComposerErrorBanner
            message={composer.sendError}
            canRetry={Boolean(composer.sendErrorCanRetry && composer.draft.trim())}
            sending={sending}
            onRetry={() => void handleSubmit(false)}
            onDismiss={() =>
              setComposer(prev => ({ ...prev, sendError: null, sendErrorCanRetry: false }))
            }
          />
        )}

        {composerAnchors.length > 0 && (
          <div className="m8-composer-anchors" aria-label="Attached Board anchors">
            {composerAnchors.map(chip => (
              <span
                key={`${chip.featureId}:${chip.sampleId ?? ""}`}
                className="m8-anchor-chip"
                data-feature-id={chip.featureId}
                data-sample-id={chip.sampleId}
                data-board-rev={chip.boardRev}
              >
                <span>{chip.label}</span>
                <span className="m8-anchor-rev">
                  {STRINGS.conversation.anchorRevPrefix} {chip.boardRev}
                </span>
                <button
                  type="button"
                  className="m8-anchor-remove"
                  aria-label={`${STRINGS.conversation.anchorRemoveLabel}: ${chip.label}`}
                  onClick={() =>
                    onRemoveAnchor({
                      featureId: chip.featureId,
                      ...(chip.sampleId !== undefined ? { sampleId: chip.sampleId } : {}),
                    })
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {(composer.coordinatorRequired || (!hasCoordinator && entries.length > 0)) && (
          <div
            className="m8-coordinator-required-banner"
            role="alert"
            data-coordinator-required="true"
          >
            <span>{STRINGS.agents.noCoordinatorSentence}</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={openAgentSettings}
            >
              {STRINGS.agents.openAgentSettings}
            </button>
          </div>
        )}

        {coordinatorInactive && !needsCoordinator && (
          <div
            className="m8-coordinator-inactive-note"
            role="status"
            data-coordinator-status={coordinatorInactive.status}
          >
            <span
              className="m8-tone-dot"
              data-tone={coordinatorInactive.tone}
              aria-hidden="true"
            />
            <span>{coordinatorInactive.conversationNotice}</span>
          </div>
        )}

        <div className={`prompt-box m8-composer-box ${needsCoordinator ? "is-disabled" : ""}`}>
          <textarea
            ref={textareaRef}
            className="prompt-input"
            rows={2}
            value={composer.draft}
            disabled={needsCoordinator}
            title={needsCoordinator ? STRINGS.agents.composerDisabledReason : undefined}
            onChange={event => {
              const nextDraft = event.target.value;
              setComposer(prev => ({
                ...prev,
                draft: nextDraft,
                pendingYesNudge: null,
                pendingClosedTaskOffer: null,
              }));
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              needsCoordinator
                ? STRINGS.agents.composerDisabledReason
                : STRINGS.conversation.composerPlaceholder
            }
            aria-label={
              needsCoordinator
                ? STRINGS.agents.composerDisabledReason
                : STRINGS.conversation.composerPlaceholder
            }
          />
          <div className="prompt-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={needsCoordinator || sending || !composer.draft.trim()}
              onClick={() => void handleSubmit(false)}
            >
              {sending ? STRINGS.conversation.sending : STRINGS.conversation.send}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
