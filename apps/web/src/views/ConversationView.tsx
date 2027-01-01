import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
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
  StopCoordinatorTurnResponse,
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
  deriveComposerDestinationChip,
  executeComposerSubmit,
  executeStopCoordinatorTurn,
  getLatestLandedSeqByWorkItem,
  getReassignOptions,
  keepEditingClosedTaskOffer,
  resolveReassignSelection,
  setComposerRouteOverride,
  toReassignRouteTarget,
  updateComposerDraft,
  type ClosedTaskFallbackOffer,
  type ComposerDestinationChip,
  type ComposerDraftState,
  type ReassignRouteTarget,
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
import { reviewLimitText } from "../state/review-limit.js";
import { useUiLocale } from "./LanguageSwitcher.js";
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
import {
  advanceScopedDemoClock,
  DEMO_CLOCK_TICK_MS,
  demoClockAnchorEquals,
  type ScopedDemoClockAnchor,
} from "../state/demo-clock.js";
import { ConversationTaskRow } from "./ConversationTaskRow.js";
import { candidateFrozenBindingRev } from "../state/board-truth.js";
import { ConversationLiveBar, PendingDecisionsTray } from "./PendingDecisionsTray.js";
import { CopyMarkdownButton, MarkdownText, UserMessageText } from "./MarkdownText.js";
import { CoordinatorNotice } from "./CoordinatorNotice.js";
import type { CoordinatorStartStore } from "../state/coordinator-trouble.js";
import { isCoordinatorChanged } from "../state/coordinator-confirm.js";
import type { DraftStore } from "../state/draft-store.js";
import { readyLines } from "../state/waiting.js";
import { ReadyTaskLines } from "./ReadyTaskLines.js";
import { ConfirmChangedCoordinator, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";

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

function RoutedChipInline({
  chip,
  workItemsById,
  onOpenTask,
  onReassignRoute,
}: {
  chip: RoutedChipViewModel;
  workItemsById: ReadonlyMap<string, WorkItem>;
  onOpenTask: (workItemId: string) => void;
  onReassignRoute: (
    currentWorkItemId: string,
    routeCardId: string,
    target: ReassignRouteTarget,
  ) => Promise<void>;
}) {
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [reassignBusy, setReassignBusy] = useState(false);
  const [redirectRefused, setRedirectRefused] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const redirectKey = `redirect:${chip.entryId}`;
  const redirectConfirm = useCoordinatorConfirm(redirectKey);

  const reassignOptions = useMemo(
    () =>
      getReassignOptions(
        {
          workItemId: chip.workItemId,
          delivery: chip.delivery,
          source: chip.source,
        },
        workItemsById,
      ),
    [chip.workItemId, chip.delivery, chip.source, workItemsById],
  );
  const canReassign = chip.delivery === "queued" && reassignOptions.length > 0;
  const effectiveTargetId = resolveReassignSelection(reassignTargetId, reassignOptions);

  async function redirect() {
    const target = toReassignRouteTarget(effectiveTargetId);
    if (!target) return;
    redirectConfirm?.clear();
    setReassignBusy(true);
    setReassignError(null);
    try {
      await onReassignRoute(chip.workItemId, chip.entryId, target);
      setRedirectRefused(false);
      setReassignOpen(false);
    } catch (err) {
      const changed = isCoordinatorChanged(err);
      setRedirectRefused(changed);
      if (!changed) setReassignError(err instanceof Error ? err.message : String(err));
    } finally {
      setReassignBusy(false);
    }
  }

  function closeReassign() {
    setReassignOpen(false);
    setRedirectRefused(false);
    setReassignError(null);
  }

  if (chip.reassignedTo === "coordinator") {
    return (
      <div
        className="m8-routed-inline"
        data-routed-entry={chip.entryId}
        data-reassigned-to="coordinator"
      >
        <span className="m8-routed-inline-chip is-coordinator">
          <span aria-hidden="true">{STRINGS.legibility.routedPrefix}</span>
          <span>{STRINGS.conversation.coordinatorLabel}</span>
        </span>
      </div>
    );
  }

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
            if (reassignOpen) closeReassign();
            else setReassignOpen(true);
            setReassignTargetId(reassignOptions[0]?.value ?? "");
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
            onChange={event => {
              setReassignTargetId(event.target.value);
              setRedirectRefused(false);
            }}
          >
            {reassignOptions.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={reassignBusy || redirectConfirm?.confirming || !effectiveTargetId}
            onClick={() => void redirect()}
          >
            {STRINGS.cards.confirmReassign}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={reassignBusy}
            onClick={closeReassign}
          >
            {STRINGS.cards.cancelReassign}
          </button>
          {redirectRefused && <ConfirmChangedCoordinator requestKey={redirectKey} repeat={redirect} />}
          {reassignError && <span className="form-error" role="alert">{reassignError}</span>}
        </div>
      )}
    </div>
  );
}

function StoppedNote() {
  return <div className="m8-msg-stopped" data-message-stopped="true">{STRINGS.conversation.stoppedMessage}</div>;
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
  initialDraft?: string;
  initialRouteOverride?: "coordinator" | null;
  onSelectCoordinator?: (profileId: string) => Promise<void>;
  onOpenAgentSettings?: () => void;
  coordinatorStarts?: CoordinatorStartStore;
  onLoadEarlier: () => Promise<void>;
  onSendMessage: SendConversationMessageFn;
  onStopCoordinatorTurn?: (turnId: string) => Promise<StopCoordinatorTurnResponse>;
  onRemoveAnchor: (anchor: { featureId: string; sampleId?: string }) => void;
  onOpenBoardAnchor: (target: { featureId: string; sampleId?: string }) => void;
  onShowApproval?: (cardId: string) => void;
  decisionsTrayShowAll?: boolean;
  onDecisionsTrayShowAllChange?: (showAll: boolean) => void;
  cardCallbacks: CardActionCallbacks;
  /** Keeps the half-typed message of `draftProjectId`. */
  draftStore?: DraftStore;
  draftProjectId?: string;
  /** Real clock; injectable so tests can drive the (demo) timers. */
  now?: () => number;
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
  initialDraft = "",
  initialRouteOverride = null,
  onOpenAgentSettings,
  coordinatorStarts,
  onLoadEarlier,
  onSendMessage,
  onStopCoordinatorTurn,
  onRemoveAnchor,
  onOpenBoardAnchor,
  onShowApproval,
  decisionsTrayShowAll,
  onDecisionsTrayShowAllChange,
  cardCallbacks,
  draftStore,
  draftProjectId,
  now = Date.now,
}: ConversationViewProps) {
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
  // A send that outlived a project switch: its outcome shows up here.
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
  useEffect(() => {
    if (keptText !== null) setComposer(prev => (prev.draft === keptText ? prev : { ...prev, draft: keptText }));
  }, [keptText]);
  // A message that arrived while the page was reloading must not come back.
  useEffect(() => {
    kept?.store.reconcile(kept.projectId, entries);
  }, [draftStore, draftProjectId, entries]);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stopNotice, setStopNotice] = useState<string | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const stoppedTurnIdRef = useRef<string | null>(null);
  const [landBusyTaskId, setLandBusyTaskId] = useState<string | null>(null);
  const [pendingLandConfirm, setPendingLandConfirm] = useState<{
    workItemId: string;
    confirmation: PendingLandConfirmation;
  } | null>(null);
  const [landError, setLandError] = useState<string | null>(null);
  /** Where the last Merge was clicked: its confirmation and errors show there. */
  const [landOrigin, setLandOrigin] = useState<"row" | "tray">("row");
  const [landErrorTaskId, setLandErrorTaskId] = useState<string | null>(null);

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
      changedRefusal: undefined,
    }));
    setPendingLandConfirm(null);
    setLandError(null);
    setStopNotice(null);
    setStopError(null);
    stoppedTurnIdRef.current = null;
  }, [projectId, coordinatorKey]);

  const needsCoordinator = !hasCoordinator || Boolean(composer.coordinatorRequired);
  const composerConfirm = useCoordinatorConfirm("composer");
  const confirmingSend = composerConfirm?.confirming ?? false;
  const openAgentSettings = onOpenAgentSettings ?? (() => {});

  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item])),
    [workItems],
  );
  const pendingDecisions = useMemo(
    () => propPendingDecisions ?? derivePendingDecisionsFromEntries(entries),
    [propPendingDecisions, entries],
  );
  const cardSuperseding = useMemo(
    () => ({ latestLandedSeqByWorkItem: getLatestLandedSeqByWorkItem(entries) }),
    [entries],
  );

  // Single shared clock: 1s while any live timer is < 1m, 15s for longer live timers,
  // 30s while finished rows show relative completion times, and off when idle with no timed rows.
  // In demo mode the clock ticks too (see demo-clock.ts); `now` is injectable for tests.
  const [clockMs, setClockMs] = useState(() => now());
  const clockIntervalMs = useMemo(
    () =>
      isDemoMode
        ? DEMO_CLOCK_TICK_MS
        : disconnected
        ? null
        : resolveTaskRowClockIntervalMs({
            workItems,
            pendingDecisions,
            acceptanceChecks: conversation?.acceptanceChecks,
            nowMs: clockMs,
          }),
    [disconnected, isDemoMode, workItems, pendingDecisions, conversation?.acceptanceChecks, clockMs],
  );

  useEffect(() => {
    if (clockIntervalMs === null) return;
    setClockMs(now());
    const id = window.setInterval(() => setClockMs(now()), clockIntervalMs);
    return () => window.clearInterval(id);
  }, [clockIntervalMs, now]);

  const [demoClockAnchor, setDemoClockAnchor] = useState<ScopedDemoClockAnchor | null>(null);
  const stableDemoMs = useMemo(
    () =>
      isDemoMode
        ? resolveDemoClockMs(workItems, entries, clockMs, conversation?.acceptanceChecks)
        : clockMs,
    [isDemoMode, workItems, entries, clockMs, conversation?.acceptanceChecks],
  );
  const demoClockStep = useMemo(
    () =>
      advanceScopedDemoClock(demoClockAnchor, {
        enabled: isDemoMode,
        scopeKey: projectId,
        stableDemoMs,
        realNowMs: clockMs,
      }),
    [demoClockAnchor, isDemoMode, projectId, stableDemoMs, clockMs],
  );
  useEffect(() => {
    if (!demoClockAnchorEquals(demoClockAnchor, demoClockStep.anchor)) {
      setDemoClockAnchor(demoClockStep.anchor);
    }
  }, [demoClockAnchor, demoClockStep.anchor]);
  const effectiveNowMs = demoClockStep.nowMs;

  const uiLocale = useUiLocale();
  const cachedModelNames = useMemo(
    () => readCachedModelDisplayNames(),
    [profileChecksByProfileId],
  );

  const reviewLimit = reviewLimitText(conversation?.coordinator, { brief: true });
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
        reviewLimit,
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
      reviewLimit,
      effectiveNowMs,
      uiLocale,
    ],
  );

  const liveBar = useMemo(
    () =>
      buildLiveBarViewModel({
        coordinator: conversation?.coordinator ?? null,
        acceptanceChecks: conversation?.acceptanceChecks,
        workItems,
        pendingDecisions,
        disconnected,
        nowMs: effectiveNowMs,
      }),
    [
      conversation?.coordinator,
      conversation?.acceptanceChecks,
      workItems,
      pendingDecisions,
      disconnected,
      effectiveNowMs,
      uiLocale,
    ],
  );

  useEffect(() => {
    if (liveBar.activeTurnId && liveBar.activeTurnId !== stoppedTurnIdRef.current) {
      setStopNotice(null);
      setStopError(null);
    }
  }, [liveBar.activeTurnId]);

  const destinationChip = useMemo(
    () =>
      deriveComposerDestinationChip({
        draft: composer.draft,
        workItems,
        routeOverride: composer.routeOverride ?? null,
      }),
    [composer.draft, composer.routeOverride, workItems, uiLocale],
  );

  const decisionsTray = useMemo(
    () =>
      buildDecisionsTrayViewModel({
        pendingDecisions,
        workItems,
      }),
    [pendingDecisions, workItems, uiLocale],
  );

  const ready = useMemo(() => readyLines(workItems), [workItems, uiLocale]);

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

  // Notes that appear above the composer take their room from the transcript, such as after Stop.
  useEffect(() => {
    const el = streamRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function jumpToCard(cardId: string) {
    if (onShowApproval) {
      onShowApproval(cardId);
      return;
    }
    const el =
      document.querySelector(`[data-tray-decision="${cardId}"]`) ??
      document.getElementById(`m8-card-${cardId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function handleLandRowClick(workItem: WorkItem, origin: "row" | "tray" = "row") {
    if (workItem.state !== "ready") return;
    setLandOrigin(origin);
    setLandErrorTaskId(workItem.id);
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
    setLandErrorTaskId(workItem.id);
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

  async function handleStopCoordinator(turnId: string) {
    if (!onStopCoordinatorTurn || stopping) return;
    setStopping(true);
    setStopError(null);
    try {
      const result = await executeStopCoordinatorTurn({
        turnId,
        onStopTurn: onStopCoordinatorTurn,
        focusComposer: () => textareaRef.current?.focus(),
      });
      if (result.status === "stopped" || result.status === "already_stopped") {
        stoppedTurnIdRef.current = turnId;
        setStopNotice(result.notice);
        setStopError(null);
      } else {
        setStopError(result.message);
      }
    } finally {
      setStopping(false);
    }
  }

  async function submitText(
    text: string,
    opts: { bypassYesGuard?: boolean; route?: SendConversationMessageRequest["route"] } = {},
  ) {
    if (!text || sending || sendingKept || needsCoordinator) return;
    composerConfirm?.clear();
    setSending(true);
    setStopNotice(null);
    setStopError(null);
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
              kept.store.beginSend(kept.projectId, sentText, anchors, entries.reduce((seq, e) => Math.max(seq, e.seq), 0));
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
        return result.status === "sent" && kept ? { ...next, draft: kept.store.get(kept.projectId).text } : next;
      });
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
      <CoordinatorNotice
        conversation={conversation}
        placement="banner"
        disconnected={disconnected}
        store={coordinatorStarts}
        onOpenAgentSettings={openAgentSettings}
        focusTarget=".m8-composer-box textarea"
      />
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
            {landError && landOrigin === "row" && (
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
                    frozenBindingRev={candidateFrozenBindingRev(workItem, workItem?.candidateSha, boardScene)}
                    disconnected={disconnected}
                    landBusy={landBusyTaskId === item.row.workItemId}
                    landConfirmation={
                      landOrigin === "row" && visibleLandConfirm?.workItemId === item.row.workItemId
                        ? visibleLandConfirm.confirmation
                        : null
                    }
                    onOpenTask={cardCallbacks.onOpenTask}
                    onShowApproval={onShowApproval}
                    onLandClick={wi => void handleLandRowClick(wi, "row")}
                    onConfirmLand={(confirm, wi) => void handleConfirmRowLand(confirm, wi)}
                    onCancelLand={() => setPendingLandConfirm(null)}
                    onTakeBack={cardCallbacks.onTakeBackMerge}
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
                    <span className="m8-qa-text">
                      {summary}
                      {item.stopped && <StoppedNote />}
                    </span>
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
                    cardSuperseding={cardSuperseding}
                    boardScene={boardScene}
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

                    {message.stopped && <StoppedNote />}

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

              if (message.failure) {
                return (
                  <div
                    key={entry.id}
                    className="m8-failure-line"
                    data-message-failure="true"
                    title={formatLocalizedDateTime(entry.createdAt) ?? undefined}
                  >
                    {message.text.trim().replace(/\s+/g, " ")}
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
          showAll={decisionsTrayShowAll}
          onShowAllChange={onDecisionsTrayShowAllChange}
          onOpenTask={workItemId => cardCallbacks.onOpenTask(workItemId, "thread")}
          onResolveApproval={cardCallbacks.onResolveApproval}
          onAnswerQuestion={cardCallbacks.onAnswerQuestion}
          readyLines={ready.length > 0 ? (
            <ReadyTaskLines
              items={ready}
              entries={entries}
              disconnected={disconnected}
              landBusyTaskId={landBusyTaskId}
              confirmation={landOrigin === "tray" ? visibleLandConfirm : null}
              error={landOrigin === "tray" && landError && landErrorTaskId
                ? { workItemId: landErrorTaskId, message: landError }
                : null}
              onOpenTask={id => cardCallbacks.onOpenTask(id, "thread")}
              onLandClick={wi => void handleLandRowClick(wi, "tray")}
              onConfirmLand={(confirm, wi) => void handleConfirmRowLand(confirm, wi)}
              onCancelLand={() => setPendingLandConfirm(null)}
              onTakeBack={cardCallbacks.onTakeBackMerge}
            />
          ) : null}
        />

        <ConversationLiveBar
          liveBar={liveBar}
          stopping={stopping}
          stopNotice={stopNotice}
          stopError={stopError}
          onStop={onStopCoordinatorTurn ? turnId => void handleStopCoordinator(turnId) : undefined}
          onDismissStopNotice={() => {
            setStopNotice(null);
            setStopError(null);
          }}
        />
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

        {!needsCoordinator && (
          <CoordinatorNotice
            conversation={conversation}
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
            rows={2}
            value={composer.draft}
            disabled={needsCoordinator}
            title={needsCoordinator ? STRINGS.agents.composerDisabledReason : undefined}
            onChange={event => {
              const nextDraft = event.target.value;
              const next = updateComposerDraft(composer, nextDraft);
              kept?.store.setText(kept.projectId, next.draft, next.routeOverride);
              setComposer(prev => updateComposerDraft(prev, nextDraft));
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
              disabled={needsCoordinator || sending || sendingKept || confirmingSend || !composer.draft.trim()}
              onClick={() => void handleSubmit(false)}
            >
              {sending || sendingKept ? STRINGS.conversation.sending : STRINGS.conversation.send}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
