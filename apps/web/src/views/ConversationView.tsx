import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type {
  AgentChoice,
  BoardScene,
  TaskOutcome,
  ConversationEntry,
  Profile,
  ProjectConversation,
  PublicProfile,
  SendConversationMessageRequest,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { resolveEffectiveCoordinatorChoice } from "../state/agent-settings.js";
import { formatBoardTimestamp } from "../state/board.js";
import {
  resolveHistoricalAnchor,
  type ComposerAnchorChip,
} from "../state/m8-anchors.js";
import {
  applyComposerSubmitResult,
  deriveCardSupersedingMaps,
  executeComposerSubmit,
  keepEditingClosedTaskOffer,
  type ClosedTaskFallbackOffer,
  type ComposerDraftState,
  type SendConversationMessageFn,
} from "../state/m8-cards.js";
import {
  describeCoordinatorInactiveState,
  type CoordinatorAgentInfo,
} from "../state/m8-coordinator.js";
import {
  isConnectionDisconnected,
  type ConnectionStatus,
} from "../state/reconnect.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
} from "./ConversationCardView.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";
import { MarkdownText } from "./MarkdownText.js";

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
  nextBeforeSeq,
  loadingHistory,
  historyError = null,
  syncError = null,
  onRetrySync,
  connectionStatus = "Connected",
  isDemoMode = false,
  workItems,
  taskDetailsByWorkItemId,
  taskOutcomes,
  boardScene,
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
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null);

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
  }, [projectId, coordinatorKey]);

  const needsCoordinator = !hasCoordinator || Boolean(composer.coordinatorRequired);
  const openAgentSettings = onOpenAgentSettings ?? onOpenProfilesSettings ?? (() => {});

  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item])),
    [workItems],
  );
  const cardSuperseding = useMemo(() => deriveCardSupersedingMaps(entries), [entries]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [entries]);

  useEffect(() => {
    if (!highlightedCardId) return;
    const timer = window.setTimeout(() => setHighlightedCardId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedCardId]);

  function jumpToCard(cardId: string) {
    setHighlightedCardId(cardId);
    const el = document.getElementById(`m8-card-${cardId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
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
        entries,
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
    <div className="m8-conversation">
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

        {entries.length === 0 ? (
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
            {entries.map(entry => {
              if (entry.kind === "card") {
                return (
                  <ConversationCardView
                    key={entry.id}
                    entry={entry}
                    taskOutcomes={taskOutcomes}
                    workItemsById={workItemsById}
                    taskDetailsByWorkItemId={taskDetailsByWorkItemId}
                    cardSuperseding={cardSuperseding}
                    highlighted={highlightedCardId === entry.id}
                    callbacks={cardCallbacks}
                  />
                );
              }

              const { message } = entry;
              if (message.role === "user") {
                return (
                  <div key={entry.id} className="msg msg-user m8-msg-user">
                    <div className="m8-msg-header">
                      <span className="msg-label">{STRINGS.conversation.youLabel}</span>
                      <span className="m8-card-time" title={entry.createdAt}>
                        {formatBoardTimestamp(entry.createdAt)}
                      </span>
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

                    <div className="msg-text">{message.text}</div>

                    {message.questionCardId && (
                      <div className="m8-msg-meta-note">
                        <span className="meta-pill">{STRINGS.conversation.replyToQuestionTag}</span>
                      </div>
                    )}

                    {message.pendingApprovalCardIds && message.pendingApprovalCardIds.length > 0 && (
                      <div className="m8-pending-approval-pointer" role="status">
                        <span>{STRINGS.conversation.pendingApprovalJumpHint}</span>
                        <button
                          type="button"
                          className="btn btn-sm btn-subtle"
                          onClick={() => jumpToCard(message.pendingApprovalCardIds![0]!)}
                        >
                          {STRINGS.conversation.jumpToApprovalCard}
                        </button>
                      </div>
                    )}
                  </div>
                );
              }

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
                    <span className="m8-card-time" title={entry.createdAt}>
                      {formatBoardTimestamp(entry.createdAt)}
                    </span>
                  </div>
                  <div className="msg-text">
                    <MarkdownText
                      text={message.text}
                      streaming={message.status !== "complete"}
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
        {composer.pendingClosedTaskOffer && (
          <ClosedTaskOfferBanner
            offer={composer.pendingClosedTaskOffer}
            sending={sending}
            onSendToCoordinator={() => void handleSendToCoordinatorInstead()}
            onKeepEditing={handleKeepEditing}
          />
        )}

        {composer.pendingYesNudge && (
          <div className="m8-yes-nudge" role="alert">
            <div className="m8-yes-nudge-copy">
              <strong>{STRINGS.conversation.yesNudgeTitle}</strong>
              <p>{STRINGS.conversation.yesNudgeBody}</p>
            </div>
            <div className="m8-yes-nudge-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const first = composer.pendingYesNudge?.pendingApprovalCardIds[0];
                  if (first) jumpToCard(first);
                }}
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
        )}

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
