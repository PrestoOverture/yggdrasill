import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  AgentChoice,
  ConversationEntry,
  PendingDecisionEntry,
  ProjectConversation,
  SendConversationMessageRequest,
  WorkItem,
} from "@ygg/protocol";
import { getStrings, STRINGS } from "../i18n/strings.js";
import { resolveEffectiveCoordinatorChoice } from "../state/agent-settings.js";
import {
  maxConversationSeq,
  resolveBoardComposerStatus,
  selectBoardCoordinatorReply,
  type BoardComposerSentTarget,
} from "../state/board-reply.js";
import type { DraftStore } from "../state/draft-store.js";
import type { ComposerAnchorChip } from "../state/m8-anchors.js";
import {
  applyComposerSubmitResult,
  deriveComposerDestinationChip,
  executeComposerSubmit,
  extractExplicitTaskNumber,
  keepEditingClosedTaskOffer,
  setComposerRouteOverride,
  updateComposerDraft,
  type ClosedTaskFallbackOffer,
  type ComposerDestinationChip,
  type ComposerDraftState,
  type SendConversationMessageFn,
} from "../state/m8-cards.js";
import {
  describeCoordinatorActivity,
  describeCoordinatorInactiveState,
} from "../state/m8-coordinator.js";
import { resolveActivePendingApprovalPointerId } from "../state/m8-legibility.js";
import { derivePendingDecisionsFromEntries } from "../state/m8-store.js";
import {
  countHeldUserMessages,
  type CoordinatorStartStore,
} from "../state/coordinator-trouble.js";
import { isConnectionDisconnected, type ConnectionStatus } from "../state/reconnect.js";
import { ConfirmChangedCoordinator, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";
import { CoordinatorNotice } from "./CoordinatorNotice.js";
import { useUiLocale } from "./LanguageSwitcher.js";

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

export function ComposerDestinationChipBar({
  chip,
  disabled = false,
  onSendToCoordinator,
  onRouteToTask,
}: {
  chip: ComposerDestinationChip;
  disabled?: boolean;
  onSendToCoordinator: () => void;
  onRouteToTask: () => void;
}) {
  if (chip.mode === "coordinator") {
    return (
      <div
        className="m8-dest-chip is-coordinator"
        role="status"
        data-dest-chip="true"
        data-dest-mode="coordinator"
        data-dest-task-number={chip.taskNumber}
      >
        <span className="m8-dest-chip-label">{chip.label}</span>
        <button
          type="button"
          className="btn btn-xs btn-subtle m8-dest-chip-toggle"
          data-action="route-to-task"
          disabled={disabled}
          onClick={onRouteToTask}
        >
          {STRINGS.conversation.destinationRouteToTask(chip.taskNumber)}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`m8-dest-chip ${chip.warnsReadyReset ? "is-warning" : ""} ${
        !chip.exists ? "is-missing" : ""
      }`}
      role="status"
      data-dest-chip="true"
      data-dest-mode="task"
      data-dest-task-number={chip.taskNumber}
      data-dest-exists={chip.exists ? "true" : "false"}
      data-dest-warns-reset={chip.warnsReadyReset ? "true" : undefined}
    >
      <div className="m8-dest-chip-main">
        <span className="m8-dest-chip-label">{chip.label}</span>
        {chip.warning && (
          <span className="m8-dest-chip-warning" data-dest-warning="true">
            {chip.warning}
          </span>
        )}
      </div>
      <button
        type="button"
        className="btn btn-xs btn-subtle m8-dest-chip-toggle"
        data-action="send-to-coordinator"
        disabled={disabled}
        onClick={onSendToCoordinator}
      >
        {STRINGS.conversation.destinationToCoordinator}
      </button>
    </div>
  );
}

const subscribeNothing = () => () => {};

const INITIAL_COMPOSER_STATE: ComposerDraftState = {
  draft: "",
  routeOverride: null,
  sendError: null,
  sendErrorCanRetry: false,
  coordinatorRequired: false,
  pendingYesNudge: null,
  pendingClosedTaskOffer: null,
};

export type ConversationComposerProps = {
  variant?: "conversation" | "board";
  conversation: ProjectConversation | null;
  effectiveCoordinator?: AgentChoice | null;
  entries: readonly ConversationEntry[];
  pendingDecisions?: readonly PendingDecisionEntry[];
  workItems: readonly WorkItem[];
  composerAnchors: readonly ComposerAnchorChip[];
  connectionStatus?: ConnectionStatus;
  isDemoMode?: boolean;
  initialCoordinatorRequired?: boolean;
  initialDraft?: string;
  initialRouteOverride?: "coordinator" | null;
  onOpenAgentSettings?: () => void;
  coordinatorStarts?: CoordinatorStartStore;
  onSendMessage: SendConversationMessageFn;
  onRemoveAnchor: (anchor: { featureId: string; sampleId?: string }) => void;
  onJumpToApprovalCard?: (cardId: string) => void;
  draftStore?: DraftStore;
  draftProjectId?: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  focusNonce?: number;
  onBeforeSend?: () => void;
  beforeComposer?: ReactNode;
  onOpenConversation?: () => void;
  boardReplyAfterSeq?: number | null;
  onBoardReplyAfterSeqChange?: (seq: number | null) => void;
};

export function ConversationComposer({
  variant = "conversation",
  conversation,
  effectiveCoordinator,
  entries,
  pendingDecisions: propPendingDecisions,
  workItems,
  composerAnchors,
  connectionStatus = "Connected",
  isDemoMode = false,
  initialCoordinatorRequired = false,
  initialDraft = "",
  initialRouteOverride = null,
  onOpenAgentSettings,
  coordinatorStarts,
  onSendMessage,
  onRemoveAnchor,
  onJumpToApprovalCard,
  draftStore,
  draftProjectId,
  textareaRef: externalTextareaRef,
  focusNonce = 0,
  onBeforeSend,
  beforeComposer,
  onOpenConversation,
  boardReplyAfterSeq,
  onBoardReplyAfterSeqChange,
}: ConversationComposerProps) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  const isBoard = variant === "board";
  const kept = draftStore && draftProjectId ? { store: draftStore, projectId: draftProjectId } : null;

  const [composer, setComposer] = useState<ComposerDraftState>(() => {
    const draft = kept?.store.get(kept.projectId);
    return {
      ...INITIAL_COMPOSER_STATE,
      draft: draft?.text || initialDraft,
      routeOverride: draft?.routeOverride ?? initialRouteOverride,
      coordinatorRequired: initialCoordinatorRequired,
    };
  });
  const [sending, setSending] = useState(false);
  const [focused, setFocused] = useState(false);
  const [sentTarget, setSentTarget] = useState<BoardComposerSentTarget | null>(null);
  const [localBoardReplyAfterSeq, setLocalBoardReplyAfterSeq] = useState<number | null>(null);

  const effectiveBoardReplyAfterSeq =
    boardReplyAfterSeq !== undefined ? boardReplyAfterSeq : localBoardReplyAfterSeq;

  function updateBoardReplyAfterSeq(next: number | null) {
    onBoardReplyAfterSeqChange?.(next);
    if (boardReplyAfterSeq === undefined) {
      setLocalBoardReplyAfterSeq(next);
    }
  }

  const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalTextareaRef ?? internalTextareaRef;

  const sendingKept = useSyncExternalStore(
    draftStore?.subscribe ?? subscribeNothing,
    () => Boolean(kept?.store.isSending(kept.projectId)),
    () => false,
  );
  const keptText = useSyncExternalStore(
    draftStore?.subscribe ?? subscribeNothing,
    () => (kept ? kept.store.get(kept.projectId).text : null),
    () => null,
  );
  const keptRouteOverride = useSyncExternalStore(
    draftStore?.subscribe ?? subscribeNothing,
    () => (kept ? kept.store.get(kept.projectId).routeOverride : undefined),
    () => undefined,
  );
  useEffect(() => {
    if (keptText === null) return;
    setComposer(prev =>
      prev.draft === keptText && prev.routeOverride === keptRouteOverride
        ? prev
        : { ...prev, draft: keptText, routeOverride: keptRouteOverride ?? null },
    );
  }, [keptText, keptRouteOverride]);

  // A message that arrived while the page was reloading must not come back.
  useEffect(() => {
    kept?.store.reconcile(kept.projectId, entries);
  }, [draftStore, draftProjectId, entries]);

  const appliedFocusNonceRef = useRef(focusNonce);
  useEffect(() => {
    if (focusNonce === appliedFocusNonceRef.current) return;
    appliedFocusNonceRef.current = focusNonce;
    setFocused(true);
    textareaRef.current?.focus();
  }, [focusNonce, textareaRef]);

  const disconnected = isConnectionDisconnected(connectionStatus, isDemoMode);
  const projectId = conversation?.projectId ?? draftProjectId ?? null;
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
      changedRefusal: undefined,
    }));
    setSentTarget(null);
    if (boardReplyAfterSeq === undefined) {
      setLocalBoardReplyAfterSeq(null);
    }
  }, [projectId, coordinatorKey]);

  const needsCoordinator = !hasCoordinator || Boolean(composer.coordinatorRequired);
  const composerConfirm = useCoordinatorConfirm("composer");
  const confirmingSend = composerConfirm?.confirming ?? false;
  const openAgentSettings = onOpenAgentSettings ?? (() => {});

  const pendingDecisions = useMemo(
    () => propPendingDecisions ?? derivePendingDecisionsFromEntries(entries),
    [propPendingDecisions, entries],
  );

  const destinationChip = useMemo(
    () =>
      deriveComposerDestinationChip({
        draft: composer.draft,
        workItems,
        routeOverride: composer.routeOverride ?? null,
      }),
    [composer.draft, composer.routeOverride, workItems, uiLocale],
  );

  const guardEntries = useMemo(() => {
    if (pendingDecisions.length === 0) return entries;
    const byId = new Map(entries.map(entry => [entry.id, entry] as const));
    for (const dec of pendingDecisions) {
      if (!byId.has(dec.id)) byId.set(dec.id, dec);
    }
    return [...byId.values()].sort((a, b) => a.seq - b.seq);
  }, [entries, pendingDecisions]);

  function jumpToCard(cardId: string) {
    if (onJumpToApprovalCard) {
      onJumpToApprovalCard(cardId);
      return;
    }
    const el =
      document.querySelector(`[data-tray-decision="${cardId}"]`) ??
      document.getElementById(`m8-card-${cardId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function submitText(
    text: string,
    opts: { bypassYesGuard?: boolean; route?: SendConversationMessageRequest["route"] } = {},
  ) {
    if (!text || sending || sendingKept || needsCoordinator) return;
    const preSendSeq = maxConversationSeq(entries);
    composerConfirm?.clear();
    setSending(true);
    setSentTarget(null);
    if (isBoard) {
      updateBoardReplyAfterSeq(null);
    }
    onBeforeSend?.();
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
        onSendMessage: kept
          ? async (sentText, anchors, options) => {
              kept.store.beginSend(
                kept.projectId,
                sentText,
                anchors,
                entries.reduce((seq, e) => Math.max(seq, e.seq), 0),
              );
              let arrived = false;
              try {
                await onSendMessage(sentText, anchors, options);
                arrived = true;
              } finally {
                kept.store.endSend(kept.projectId, arrived);
              }
            }
          : onSendMessage,
      });
      setComposer(prev => {
        const next = applyComposerSubmitResult(prev, result);
        // What was typed while the message was on its way stays.
        return result.status === "sent" && kept
          ? { ...next, draft: kept.store.get(kept.projectId).text }
          : next;
      });
      if (result.status === "sent" && isBoard) {
        const routedTask = opts.route === "coordinator" ? null : extractExplicitTaskNumber(text);
        setSentTarget(
          routedTask !== null
            ? { kind: "task", taskNumber: routedTask }
            : { kind: "coordinator" },
        );
        updateBoardReplyAfterSeq(routedTask === null ? preSendSeq : null);
      }
      if (result.status === "coordinator_changed") textareaRef.current?.focus();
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
    if (!trimmed || sending || sendingKept || confirmingSend || needsCoordinator) return;
    const route = composer.routeOverride === "coordinator" ? "coordinator" : undefined;
    await submitText(trimmed, { bypassYesGuard, route });
  }

  /** Sends what the composer holds now, the way the refused message was sent. */
  async function handleSendConfirmed() {
    const refused = composer.changedRefusal;
    const text = composer.draft.trim();
    if (!refused) return;
    const unchanged = text === refused.text;
    await submitText(text, {
      route: composer.routeOverride === "coordinator" ? "coordinator" : unchanged ? refused.route : undefined,
      bypassYesGuard: unchanged && refused.bypassYesGuard,
    });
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

  const activeCoordinator = conversation?.coordinator ?? null;
  const coordinatorInactive = disconnected
    ? null
    : describeCoordinatorInactiveState(activeCoordinator);
  const coordinatorActivity = isBoard
    ? describeCoordinatorActivity(activeCoordinator, disconnected, uiLocale)
    : null;
  const boardReply = useMemo(
    () => (isBoard ? selectBoardCoordinatorReply(entries, effectiveBoardReplyAfterSeq) : null),
    [isBoard, entries, effectiveBoardReplyAfterSeq],
  );
  const heldCount = useMemo(() => countHeldUserMessages(entries), [entries]);
  const boardStatusLine = useMemo(
    () =>
      isBoard && !boardReply
        ? resolveBoardComposerStatus({
            conversation,
            sentTarget,
            coordinatorActivity,
            disconnected,
            heldCount,
            locale: uiLocale,
          })
        : null,
    [isBoard, boardReply, conversation, sentTarget, coordinatorActivity, disconnected, heldCount, uiLocale],
  );

  const hasDraft = composer.draft.length > 0 || composerAnchors.length > 0;
  const isExpanded = !isBoard || focused || hasDraft;
  const showNoCoordinatorBanner = isBoard
    ? needsCoordinator
    : composer.coordinatorRequired || (!hasCoordinator && entries.length > 0);

  const placeholder = needsCoordinator
    ? strings.agents.composerDisabledReason
    : isBoard
      ? strings.board.composer.placeholder
      : strings.conversation.composerPlaceholder;

  return (
    <footer
      className={`m8-composer-dock ${isBoard ? "board-composer-dock" : ""}`}
      data-composer-variant={variant}
      data-expanded={isExpanded ? "true" : "false"}
      onFocus={() => setFocused(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      {beforeComposer}

      {composer.pendingClosedTaskOffer && (
        <ClosedTaskOfferBanner
          offer={composer.pendingClosedTaskOffer}
          sending={sending || confirmingSend}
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
              <strong>{strings.conversation.yesNudgeTitle}</strong>
              <p>{strings.conversation.yesNudgeBody}</p>
            </div>
            <div className="m8-yes-nudge-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => jumpToCard(activeNudgeCardId)}
              >
                {strings.conversation.jumpToApprovalCard}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => void handleSubmit(true)}
              >
                {strings.conversation.sendAsTextAnyway}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => setComposer(prev => ({ ...prev, pendingYesNudge: null }))}
              >
                {strings.conversation.dismissNudge}
              </button>
            </div>
          </div>
        );
      })()}

      {composer.changedRefusal && !needsCoordinator && (
        <ConfirmChangedCoordinator
          requestKey="composer"
          className="m8-composer-error inline-error"
          repeat={handleSendConfirmed}
          onConfirmClick={() => textareaRef.current?.focus()}
          onOpenAgentSettings={openAgentSettings}
        />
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
                {strings.conversation.anchorRevPrefix} {chip.boardRev}
              </span>
              <button
                type="button"
                className="m8-anchor-remove"
                aria-label={`${strings.conversation.anchorRemoveLabel}: ${chip.label}`}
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

      {showNoCoordinatorBanner && (
        <div
          className="m8-coordinator-required-banner"
          role="alert"
          data-coordinator-required="true"
        >
          <span>{strings.agents.noCoordinatorSentence}</span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={openAgentSettings}
          >
            {strings.agents.openAgentSettings}
          </button>
        </div>
      )}

      {!isBoard && !needsCoordinator && (
        <CoordinatorNotice
          conversation={conversation}
          entries={entries}
          placement="note"
          disconnected={disconnected}
          store={coordinatorStarts}
          onOpenAgentSettings={openAgentSettings}
          focusTarget=".m8-composer-box textarea"
        >
          {coordinatorInactive && (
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
        </CoordinatorNotice>
      )}

      {isBoard && boardReply ? (
        <div
          className="board-composer-reply"
          role="status"
          data-board-composer-reply="true"
          data-reply-kind={boardReply.kind}
          data-reply-entry-id={boardReply.entryId}
          data-reply-streaming={boardReply.streaming ? "true" : undefined}
        >
          <span
            className={`m8-tone-dot ${
              (boardReply.streaming || Boolean(coordinatorActivity)) && !disconnected
                ? "is-animated"
                : ""
            }`}
            data-tone={
              boardReply.kind === "question"
                ? "warning"
                : coordinatorActivity
                  ? coordinatorActivity.tone
                  : "active"
            }
            aria-hidden="true"
          />
          <span className="board-composer-reply-label">
            {boardReply.kind === "question"
              ? strings.board.composer.coordinatorQuestionLabel
              : strings.board.composer.coordinatorReplyLabel}
          </span>
          <span className="board-composer-reply-text" title={boardReply.preview}>
            {boardReply.preview}
            {boardReply.streaming && !disconnected && (
              <span
                className="stream-caret"
                aria-label={strings.conversation.streamingLabel}
              />
            )}
          </span>
          {onOpenConversation && (
            <button
              type="button"
              className="board-composer-reply-link"
              data-action="open-conversation"
              onClick={() => {
                updateBoardReplyAfterSeq(null);
                setSentTarget(null);
                onOpenConversation();
              }}
            >
              {strings.board.composer.openConversation}
            </button>
          )}
        </div>
      ) : boardStatusLine ? (
        <div
          className="board-composer-status"
          role="status"
          data-board-composer-status="true"
          data-status-kind={boardStatusLine.kind}
        >
          <span
            className="m8-tone-dot"
            data-tone={boardStatusLine.tone}
            aria-hidden="true"
          />
          <span>{boardStatusLine.text}</span>
        </div>
      ) : null}

      {destinationChip && !needsCoordinator && (
        <ComposerDestinationChipBar
          chip={destinationChip}
          disabled={sending}
          onSendToCoordinator={() => {
            kept?.store.setText(kept.projectId, composer.draft, "coordinator");
            setComposer(prev => setComposerRouteOverride(prev, "coordinator"));
            textareaRef.current?.focus();
          }}
          onRouteToTask={() => {
            kept?.store.setText(kept.projectId, composer.draft, null);
            setComposer(prev => setComposerRouteOverride(prev, null));
            textareaRef.current?.focus();
          }}
        />
      )}

      <div className={`prompt-box m8-composer-box ${needsCoordinator ? "is-disabled" : ""}`}>
        <textarea
          ref={textareaRef}
          className="prompt-input"
          rows={isExpanded ? 2 : 1}
          value={composer.draft}
          disabled={needsCoordinator}
          title={needsCoordinator ? strings.agents.composerDisabledReason : undefined}
          onChange={event => {
            const nextDraft = event.target.value;
            if (nextDraft && sentTarget) setSentTarget(null);
            const next = updateComposerDraft(composer, nextDraft);
            kept?.store.setText(kept.projectId, next.draft, next.routeOverride);
            setComposer(prev => updateComposerDraft(prev, nextDraft));
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        <div className="prompt-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={needsCoordinator || sending || sendingKept || confirmingSend || !composer.draft.trim()}
            onClick={() => void handleSubmit(false)}
          >
            {sending || sendingKept ? strings.conversation.sending : strings.conversation.send}
          </button>
        </div>
      </div>
    </footer>
  );
}
