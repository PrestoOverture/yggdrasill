import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  executeStopCoordinatorTurn,
  getLatestLandedSeqByWorkItem,
  getReassignOptions,
  resolveReassignSelection,
  toReassignRouteTarget,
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
  collectTaskLifecycleCards,
  deriveTaskRowViewModel,
  formatLocalizedDateTime,
  resolveActivePendingApprovalPointerId,
  resolveDemoClockMs,
  type ConversationTimelineItem,
  type RoutedChipViewModel,
  type TaskRowViewModel,
} from "../state/m8-legibility.js";
import { reviewLimitText } from "../state/review-limit.js";
import type { TaskActivityByWorkItem } from "../state/task-activity.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import { derivePendingDecisionsFromEntries } from "../state/m8-store.js";
import type { CoordinatorAgentInfo } from "../state/m8-coordinator.js";
import {
  isConnectionDisconnected,
  type ConnectionStatus,
} from "../state/reconnect.js";
import { ConversationCardView, type CardActionCallbacks } from "./ConversationCardView.js";
import { ConversationTaskRow, type ConversationTaskRowProps } from "./ConversationTaskRow.js";
import { candidateFrozenBindingRev } from "../state/board-truth.js";
import { ConversationLiveBar, PendingDecisionsTray } from "./PendingDecisionsTray.js";
import { useLiveClockNowMs } from "./WaitingTime.js";
import {
  CollapsedQuestionPreview,
  CopyMarkdownButton,
  InlineMarkdownText,
  MarkdownText,
  UserMessageText,
} from "./MarkdownText.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import { CoordinatorNotice } from "./CoordinatorNotice.js";
import {
  queuedCoordinatorMessageIds,
  type CoordinatorStartStore,
} from "../state/coordinator-trouble.js";
import { isCoordinatorChanged } from "../state/coordinator-confirm.js";
import type { DraftStore } from "../state/draft-store.js";
import { readyLines } from "../state/waiting.js";
import {
  getReadyBarLineButtonTaskIds,
  getReadyBarStopNoticeTaskIds,
  isTopOfReadyLine,
  type ActiveLineMerge,
} from "../state/merge-line.js";
import {
  adjustScrollTopAfterPrepend,
  captureTranscriptReadingAnchor,
  createConversationScrollState,
  distanceFromBottom,
  hasTranscriptLayoutShift,
  isEarlierPagePrepended,
  isNearBottom,
  pinScrollOnSend,
  recordProgrammaticScrollToBottom,
  reduceTranscriptFocusScroll,
  reduceTranscriptResize,
  reduceTranscriptScroll,
  resolveAnchoredScrollTop,
  type ConversationScrollState,
  type TranscriptItemBox,
  type TranscriptReadingAnchor,
} from "../state/conversation-scroll.js";
import { ReadyTaskLines } from "./ReadyTaskLines.js";
import { ConfirmChangedCoordinator, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";
import {
  ClosedTaskOfferBanner,
  ComposerDestinationChipBar,
  ComposerErrorBanner,
  ConversationComposer,
} from "./ConversationComposer.js";

export { ClosedTaskOfferBanner, ComposerDestinationChipBar, ComposerErrorBanner };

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

function HeldNote() {
  return <div className="m8-msg-held" data-message-held="true">{STRINGS.conversation.heldMessage}</div>;
}

function QueuedNote() {
  return <div className="m8-msg-queued" data-message-queued="true">{STRINGS.conversation.queuedMessage}</div>;
}

export type QaLineTimelineItem = Extract<ConversationTimelineItem, { kind: "qa_line" }>;

export function CollapsedQaLine({
  item,
  expanded,
  onToggle,
  onOpenTask,
  onMouseDownToggle,
  onMouseLeaveToggle,
}: {
  item: QaLineTimelineItem;
  expanded: boolean;
  onToggle: () => void;
  onOpenTask?: (workItemId: string) => void;
  onMouseDownToggle?: () => void;
  onMouseLeaveToggle?: () => void;
}) {
  const answerText =
    item.status === "answered"
      ? (item.answerText ?? STRINGS.cards.questionAnswered)
      : item.cancelledByUserMessage
        ? STRINGS.cards.questionSuperseded
        : STRINGS.cards.questionCancelled;
  const bodyId = `m8-qa-body-${item.id}`;
  return (
    <div
      className={`m8-qa-collapsed-line${expanded ? " is-expanded" : ""}`}
      data-qa-line={item.id}
      data-qa-status={item.status}
      data-qa-expanded={expanded ? "true" : "false"}
    >
      <div className="m8-qa-summary-row">
        {item.workItemId && (
          <button
            type="button"
            className="m8-qa-origin-link"
            onClick={() => onOpenTask?.(item.workItemId!)}
          >
            {item.originLabel}
          </button>
        )}
        <button
          type="button"
          className="m8-qa-toggle"
          data-qa-toggle={item.id}
          aria-expanded={expanded}
          aria-controls={expanded ? bodyId : undefined}
          onMouseDown={onMouseDownToggle}
          onMouseLeave={onMouseLeaveToggle}
          onClick={onToggle}
        >
          {!item.workItemId && (
            <span className="m8-qa-origin">{item.originLabel}</span>
          )}
          <span className="m8-qa-chevron" aria-hidden="true">
            {expanded ? "▾" : "▸"}
          </span>
          <span className="m8-qa-text">
            {STRINGS.legibility.decisionsTray.qaQuestionPrefix}
            <CollapsedQuestionPreview text={item.questionText} />
            {STRINGS.legibility.decisionsTray.qaAnswerSeparator}
            <InlineMarkdownText text={answerText} inertLinks />
          </span>
        </button>
      </div>
      {expanded && (
        <div
          id={bodyId}
          className="m8-qa-expanded-body"
          data-qa-expanded-body="true"
        >
          <MarkdownText text={item.questionText} className="m8-qa-question-md" showCopy={false} />
        </div>
      )}
      {item.stopped ? <StoppedNote /> : item.held ? <HeldNote /> : null}
    </div>
  );
}

type LiveConversationTaskRowProps = Omit<ConversationTaskRowProps, "row"> & {
  initialRow: TaskRowViewModel;
  createdAt: string;
  lifecycleCards: readonly Extract<ConversationEntry, { kind: "card" }>["card"][];
  outcomes?: readonly TaskOutcome[];
  pendingDecisions: readonly PendingDecisionEntry[];
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly CoordinatorAgentInfo[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames: ReturnType<typeof readCachedModelDisplayNames>;
  reviewLimit: string | null;
  taskActivity: TaskActivityByWorkItem extends ReadonlyMap<string, infer V> ? V | null : null;
  propNowMs?: number;
  fallbackNowMs: number;
};

function LiveConversationTaskRow({
  initialRow,
  createdAt,
  lifecycleCards,
  outcomes,
  pendingDecisions,
  profiles,
  agents,
  checksByProfileId,
  cachedModelNames,
  reviewLimit,
  taskActivity,
  propNowMs,
  fallbackNowMs,
  ...rowProps
}: LiveConversationTaskRowProps) {
  useUiLocale();
  const nowMs = useLiveClockNowMs(propNowMs, {
    enabled: !rowProps.disconnected,
    fallbackNow: () => fallbackNowMs,
  });
  const liveRow = useMemo(
    () =>
      deriveTaskRowViewModel({
        workItemId: initialRow.workItemId,
        taskNumber: initialRow.taskNumber,
        item: rowProps.workItem,
        allWorkItems: rowProps.allWorkItems,
        createdAt,
        lifecycleCards,
        outcomes,
        pendingDecisions,
        profiles,
        agents,
        checksByProfileId,
        cachedModelNames,
        duplicateTitle: initialRow.duplicateTitle,
        disconnected: rowProps.disconnected,
        reviewLimit,
        taskActivity,
        nowMs,
      }),
    [
      initialRow.workItemId,
      initialRow.taskNumber,
      initialRow.duplicateTitle,
      rowProps.workItem,
      rowProps.allWorkItems,
      createdAt,
      lifecycleCards,
      outcomes,
      pendingDecisions,
      profiles,
      agents,
      checksByProfileId,
      cachedModelNames,
      rowProps.disconnected,
      reviewLimit,
      taskActivity,
      nowMs,
    ],
  );
  return <ConversationTaskRow {...rowProps} row={liveRow} />;
}

function LiveConversationLiveBar({
  conversation,
  workItems,
  pendingDecisions,
  taskActivities,
  reviewLimit,
  disconnected,
  needsClock,
  propNowMs,
  fallbackNowMs,
  stopping,
  stopNotice,
  stopError,
  onStop,
  onOpenTask,
  onDismissStopNotice,
}: {
  conversation: ProjectConversation | null;
  workItems: readonly WorkItem[];
  pendingDecisions: readonly PendingDecisionEntry[];
  taskActivities?: TaskActivityByWorkItem;
  reviewLimit: string | null;
  disconnected: boolean;
  needsClock: boolean;
  propNowMs?: number;
  fallbackNowMs: number;
  stopping: boolean;
  stopNotice: string | null;
  stopError: string | null;
  onStop?: (turnId: string) => void;
  onOpenTask: (workItemId: string, tab?: "thread" | "diff" | "checks" | "land") => void;
  onDismissStopNotice: () => void;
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
        acceptanceChecks: conversation?.acceptanceChecks,
        workItems,
        pendingDecisions,
        taskActivities,
        reviewLimit,
        disconnected,
        nowMs,
      }),
    [
      conversation?.coordinator,
      conversation?.acceptanceChecks,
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

function getTranscriptItemAnchorId(node: Element): string | null {
  const explicit = node.getAttribute("data-transcript-item");
  if (explicit) return explicit;
  const taskRow = node.getAttribute("data-task-row");
  if (taskRow) return `task-row:${taskRow}`;
  const qaLine = node.getAttribute("data-qa-line");
  if (qaLine) return `qa:${qaLine}`;
  const routed = node.getAttribute("data-routed-entry");
  if (routed) return `routed:${routed}`;
  const card = node.getAttribute("data-card-id");
  if (card) return `card:${card}`;
  return null;
}

function readTranscriptItemBoxes(
  container: HTMLDivElement,
  itemsRoot: HTMLDivElement | null,
): TranscriptItemBox[] {
  if (!itemsRoot) return [];
  const containerTop = container.getBoundingClientRect().top;
  const boxes: TranscriptItemBox[] = [];
  for (const child of Array.from(itemsRoot.children)) {
    const id = getTranscriptItemAnchorId(child);
    if (!id) continue;
    const rect = child.getBoundingClientRect();
    boxes.push({
      id,
      viewportTop: rect.top - containerTop,
      viewportBottom: rect.bottom - containerTop,
    });
  }
  return boxes;
}

function findTranscriptItemViewportTop(
  container: HTMLDivElement,
  itemsRoot: HTMLDivElement | null,
  itemId: string,
): number | null {
  if (!itemsRoot) return null;
  const containerTop = container.getBoundingClientRect().top;
  for (const child of Array.from(itemsRoot.children)) {
    if (getTranscriptItemAnchorId(child) === itemId) {
      return child.getBoundingClientRect().top - containerTop;
    }
  }
  return null;
}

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
  taskActivities?: TaskActivityByWorkItem;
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
  onMessageTask?: (taskId: string, text: string) => Promise<void>;
  onStopCoordinatorTurn?: (turnId: string) => Promise<StopCoordinatorTurnResponse>;
  onRemoveAnchor: (anchor: { featureId: string; sampleId?: string }) => void;
  onOpenBoardAnchor: (target: { featureId: string; sampleId?: string }) => void;
  onShowApproval?: (cardId: string) => void;
  decisionsTrayShowAll?: boolean;
  onDecisionsTrayShowAllChange?: (showAll: boolean) => void;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  activeLineMerge?: ActiveLineMerge | null;
  cardCallbacks: CardActionCallbacks;
  /** Keeps the half-typed message of `draftProjectId`. */
  draftStore?: DraftStore;
  draftProjectId?: string;
  /** Shared live clock timestamp supplied by App so Sidebar, rows, and live bar tick together. */
  nowMs?: number;
  /** Real clock; injectable so tests can drive the (demo) timers when `nowMs` is omitted. */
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
  taskActivities,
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
  onMessageTask,
  onStopCoordinatorTurn,
  onRemoveAnchor,
  onOpenBoardAnchor,
  onShowApproval,
  decisionsTrayShowAll,
  onDecisionsTrayShowAllChange,
  unsavedCommitTaskIds,
  activeLineMerge = null,
  cardCallbacks,
  draftStore,
  draftProjectId,
  nowMs: propNowMs,
  now = Date.now,
}: ConversationViewProps) {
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
  const [expandedQaIds, setExpandedQaIds] = useState<ReadonlySet<string>>(() => new Set());
  const qaToggleWasAtBottomRef = useRef(false);

  const streamRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollStateRef = useRef<ConversationScrollState>(createConversationScrollState());
  const readingAnchorRef = useRef<TranscriptReadingAnchor | null>(null);
  const prevEntriesBoundsRef = useRef<{
    projectId: string | null;
    firstSeq: number | null;
    lastSeq: number | null;
    clientWidth: number;
    clientHeight: number;
    scrollHeight: number;
    scrollTop: number;
  }>({
    projectId: null,
    firstSeq: null,
    lastSeq: null,
    clientWidth: 0,
    clientHeight: 0,
    scrollHeight: 0,
    scrollTop: 0,
  });
  const resizeFollowRafRef = useRef<number | null>(null);

  const captureReadingAnchor = useCallback((el: HTMLDivElement) => {
    readingAnchorRef.current = captureTranscriptReadingAnchor(
      readTranscriptItemBoxes(el, itemsRef.current),
      el.scrollTop,
    );
  }, []);

  const restoreReadingAnchor = useCallback((el: HTMLDivElement) => {
    const anchor = readingAnchorRef.current;
    if (!anchor) return;
    const nextViewportTop = findTranscriptItemViewportTop(el, itemsRef.current, anchor.itemId);
    const nextScrollTop = resolveAnchoredScrollTop(anchor, nextViewportTop, {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    if (nextScrollTop !== null) {
      el.scrollTop = nextScrollTop;
      scrollStateRef.current = {
        stickToBottom: false,
        lastScrollTop: el.scrollTop,
      };
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = streamRef.current;
    if (!el) return;
    readingAnchorRef.current = null;
    el.scrollTop = el.scrollHeight;
    scrollStateRef.current = recordProgrammaticScrollToBottom({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
  }, []);

  const scheduleScrollToBottomSettled = useCallback(() => {
    scrollToBottom();
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      return;
    }
    if (resizeFollowRafRef.current !== null) {
      window.cancelAnimationFrame(resizeFollowRafRef.current);
    }
    resizeFollowRafRef.current = window.requestAnimationFrame(() => {
      resizeFollowRafRef.current = null;
      const el = streamRef.current;
      if (!el || !scrollStateRef.current.stickToBottom) return;
      if (
        distanceFromBottom({
          scrollTop: el.scrollTop,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
        }) > 1
      ) {
        scrollToBottom();
      }
      prevEntriesBoundsRef.current = {
        ...prevEntriesBoundsRef.current,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    });
  }, [scrollToBottom]);

  useEffect(() => {
    return () => {
      if (
        resizeFollowRafRef.current !== null &&
        typeof window !== "undefined" &&
        typeof window.cancelAnimationFrame === "function"
      ) {
        window.cancelAnimationFrame(resizeFollowRafRef.current);
        resizeFollowRafRef.current = null;
      }
    };
  }, []);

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
    setPendingLandConfirm(null);
    setLandError(null);
    setStopNotice(null);
    setStopError(null);
    stoppedTurnIdRef.current = null;
  }, [projectId, coordinatorKey]);

  useEffect(() => {
    setExpandedQaIds(new Set());
    qaToggleWasAtBottomRef.current = false;
    scrollStateRef.current = createConversationScrollState();
    readingAnchorRef.current = null;
    prevEntriesBoundsRef.current = {
      projectId,
      firstSeq: null,
      lastSeq: null,
      clientWidth: 0,
      clientHeight: 0,
      scrollHeight: 0,
      scrollTop: 0,
    };
  }, [projectId]);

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

  // Fallback static timestamp for standalone renders/tests without LiveClockContext.
  // Inside App, individual timed Task rows and the live bar subscribe to LiveClockContext
  // directly so ConversationView itself never re-renders on clock ticks.
  const fallbackNowMs = useMemo(
    () =>
      propNowMs !== undefined
        ? propNowMs
        : isDemoMode
          ? resolveDemoClockMs(workItems, entries, now(), conversation?.acceptanceChecks)
          : now(),
    [propNowMs, isDemoMode, workItems, entries, now, conversation?.acceptanceChecks],
  );

  const uiLocale = useUiLocale();
  const queuedIds = useMemo(
    () => (disconnected ? new Set<string>() : queuedCoordinatorMessageIds(conversation)),
    [disconnected, conversation],
  );
  const cachedModelNames = useMemo(
    () => readCachedModelDisplayNames(),
    [profileChecksByProfileId],
  );

  const reviewLimit = reviewLimitText(conversation?.coordinator, { brief: true });
  const lifecycleCardsByWorkItem = useMemo(
    () => collectTaskLifecycleCards(entries),
    [entries],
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
        reviewLimit,
        taskActivities,
        nowMs: fallbackNowMs,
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
      taskActivities,
      fallbackNowMs,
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
        taskActivities,
        reviewLimit,
        disconnected,
        nowMs: fallbackNowMs,
      }),
    [
      conversation?.coordinator,
      conversation?.acceptanceChecks,
      workItems,
      pendingDecisions,
      taskActivities,
      reviewLimit,
      disconnected,
      fallbackNowMs,
      uiLocale,
    ],
  );
  const liveBarNeedsClock =
    !disconnected &&
    (liveBar.runningTasks.length > 0 ||
      liveBar.acceptanceCheck !== null ||
      (conversation?.coordinator?.status === "running" &&
        Boolean(
          conversation.coordinator.activity?.turnStartedAt ||
            conversation.coordinator.activity?.lastStep,
        )));

  useEffect(() => {
    if (liveBar.activeTurnId && liveBar.activeTurnId !== stoppedTurnIdRef.current) {
      setStopNotice(null);
      setStopError(null);
    }
  }, [liveBar.activeTurnId]);

  const decisionsTray = useMemo(
    () =>
      buildDecisionsTrayViewModel({
        pendingDecisions,
        workItems,
      }),
    [pendingDecisions, workItems, uiLocale],
  );

  const ready = useMemo(() => readyLines(workItems), [workItems, uiLocale]);
  const readyBarLineButtonTaskIds = useMemo(
    () => getReadyBarLineButtonTaskIds(ready, Boolean(cardCallbacks.onLandLine)),
    [ready, cardCallbacks.onLandLine],
  );
  const readyBarStopNoticeTaskIds = useMemo(
    () => getReadyBarStopNoticeTaskIds(ready),
    [ready],
  );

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

  const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
  const firstEntrySeq = entries.length > 0 ? entries[0]!.seq : null;
  const lastEntrySeq = entries.length > 0 ? entries[entries.length - 1]!.seq : null;
  const hasTimelineItems = timeline.length > 0;

  useIsomorphicLayoutEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    const prev = prevEntriesBoundsRef.current;
    const sameProject = prev.projectId === projectId;
    const isInitialMountForProject = !sameProject || prev.scrollHeight === 0;
    if (
      sameProject &&
      isEarlierPagePrepended(prev, { firstSeq: firstEntrySeq, lastSeq: lastEntrySeq })
    ) {
      el.scrollTop = adjustScrollTopAfterPrepend(prev.scrollTop, prev.scrollHeight, el.scrollHeight);
      scrollStateRef.current = {
        stickToBottom: false,
        lastScrollTop: el.scrollTop,
      };
      captureReadingAnchor(el);
    } else if (scrollStateRef.current.stickToBottom) {
      if (!isInitialMountForProject) {
        // Reconcile live scroll position while respecting layout-driven height/width shifts
        // (such as a merged Task row or Ready tray shrinking in the same commit).
        scrollStateRef.current = reduceTranscriptResize(
          scrollStateRef.current,
          {
            clientWidth: prev.clientWidth,
            clientHeight: prev.clientHeight,
            scrollHeight: prev.scrollHeight,
          },
          {
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
          },
        );
      }
      if (scrollStateRef.current.stickToBottom) {
        scrollToBottom();
      } else {
        captureReadingAnchor(el);
      }
    } else {
      restoreReadingAnchor(el);
      captureReadingAnchor(el);
    }
    prevEntriesBoundsRef.current = {
      projectId,
      firstSeq: firstEntrySeq,
      lastSeq: lastEntrySeq,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
  }, [
    projectId,
    firstEntrySeq,
    lastEntrySeq,
    entries,
    workItems,
    pendingDecisions,
    landBusyTaskId,
    landOrigin,
    pendingLandConfirm,
    visibleLandConfirm,
    landError,
    stopNotice,
    stopError,
    ready.length,
    decisionsTray.totalCount,
    liveBar.visible,
    liveBar.runningTasks.length,
    liveBar.runningTasksOverflow,
    expandedQaIds,
    captureReadingAnchor,
    restoreReadingAnchor,
    scrollToBottom,
  ]);

  // Keep the newest message above growing bottom bars (Ready bar, decisions tray, live bar)
  // and follow width/height changes (panel opened/widened, window resized) or streaming growth,
  // while keeping the reading anchor stationary when scrolled up.
  useEffect(() => {
    const el = streamRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const prev = prevEntriesBoundsRef.current;
      if (scrollStateRef.current.stickToBottom) {
        scrollStateRef.current = reduceTranscriptResize(
          scrollStateRef.current,
          {
            clientWidth: prev.clientWidth,
            clientHeight: prev.clientHeight,
            scrollHeight: prev.scrollHeight,
          },
          {
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
          },
        );
        if (scrollStateRef.current.stickToBottom) {
          scheduleScrollToBottomSettled();
        } else {
          captureReadingAnchor(el);
        }
      } else {
        restoreReadingAnchor(el);
        captureReadingAnchor(el);
      }
      prevEntriesBoundsRef.current = {
        ...prevEntriesBoundsRef.current,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    });
    observer.observe(el);
    if (itemsRef.current) {
      observer.observe(itemsRef.current);
    }
    return () => observer.disconnect();
  }, [hasTimelineItems, captureReadingAnchor, restoreReadingAnchor, scheduleScrollToBottomSettled]);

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
    if (unsavedCommitTaskIds?.has(workItem.id)) return;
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
      setLandError(
        err instanceof Error && err.message.trim()
          ? localizeDraftServerMessage(err.message.trim(), uiLocale)
          : STRINGS.conversation.sendFailedGeneric,
      );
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
      setLandError(
        err instanceof Error && err.message.trim()
          ? localizeDraftServerMessage(err.message.trim(), uiLocale)
          : STRINGS.conversation.sendFailedGeneric,
      );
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
        tabIndex={-1}
        onFocus={() => {
          const el = streamRef.current;
          if (!el) return;
          const prev = prevEntriesBoundsRef.current;
          const metrics = {
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
          };
          if (hasTranscriptLayoutShift(prev, metrics) && scrollStateRef.current.stickToBottom) {
            scheduleScrollToBottomSettled();
          } else {
            scrollStateRef.current = reduceTranscriptFocusScroll(scrollStateRef.current, metrics);
            if (!scrollStateRef.current.stickToBottom) {
              captureReadingAnchor(el);
            }
          }
          prevEntriesBoundsRef.current = {
            ...prevEntriesBoundsRef.current,
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollHeight: el.scrollHeight,
            scrollTop: el.scrollTop,
          };
        }}
        onScroll={() => {
          const el = streamRef.current;
          if (!el) return;
          const prev = prevEntriesBoundsRef.current;
          const metrics = {
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
          };
          if (hasTranscriptLayoutShift(prev, metrics) && scrollStateRef.current.stickToBottom) {
            scheduleScrollToBottomSettled();
          } else {
            scrollStateRef.current = reduceTranscriptScroll(scrollStateRef.current, metrics);
          }
          if (scrollStateRef.current.stickToBottom) {
            readingAnchorRef.current = null;
          } else {
            captureReadingAnchor(el);
          }
          prevEntriesBoundsRef.current = {
            ...prevEntriesBoundsRef.current,
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollHeight: el.scrollHeight,
            scrollTop: el.scrollTop,
          };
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
          <div ref={itemsRef} className="m8-transcript-items">
            {landError && landOrigin === "row" && (
              <div className="inline-error m8-composer-error" role="alert">
                {landError}
              </div>
            )}
            {timeline.map(item => {
              if (item.kind === "task_row") {
                const workItem = workItemsById.get(item.row.workItemId);
                const rowProps = {
                  workItem,
                  allWorkItems: workItems,
                  frozenBindingRev: candidateFrozenBindingRev(workItem, workItem?.candidateSha, boardScene),
                  disconnected,
                  connectionStatus,
                  landBusy: landBusyTaskId === item.row.workItemId,
                  mergeBlockedByCommitEdit: Boolean(unsavedCommitTaskIds?.has(item.row.workItemId)),
                  unsavedCommitTaskIds,
                  isTopOfLine: isTopOfReadyLine(item.row.workItemId, workItems),
                  hideLineMergeButton: readyBarLineButtonTaskIds.has(item.row.workItemId),
                  hideLineStopNotice: readyBarStopNoticeTaskIds.has(item.row.workItemId),
                  landConfirmation:
                    landOrigin === "row" && visibleLandConfirm?.workItemId === item.row.workItemId
                      ? visibleLandConfirm.confirmation
                      : null,
                  onOpenTask: cardCallbacks.onOpenTask,
                  onShowApproval,
                  onContinueTask: onMessageTask,
                  onLandClick: (wi: WorkItem) => void handleLandRowClick(wi, "row"),
                  onConfirmLand: (confirm: PendingLandConfirmation, wi: WorkItem) =>
                    void handleConfirmRowLand(confirm, wi),
                  onCancelLand: () => setPendingLandConfirm(null),
                  onLandLine: cardCallbacks.onLandLine,
                  onTakeBack: cardCallbacks.onTakeBackMerge,
                };
                if (!disconnected && (item.row.timeKind !== null || item.row.lastStepKind !== null)) {
                  return (
                    <LiveConversationTaskRow
                      key={item.id}
                      {...rowProps}
                      initialRow={item.row}
                      createdAt={item.createdAt}
                      lifecycleCards={lifecycleCardsByWorkItem.get(item.row.workItemId) ?? []}
                      outcomes={taskOutcomes}
                      pendingDecisions={pendingDecisions}
                      profiles={profiles}
                      agents={agents}
                      checksByProfileId={profileChecksByProfileId}
                      cachedModelNames={cachedModelNames}
                      reviewLimit={reviewLimit}
                      taskActivity={taskActivities?.get(item.row.workItemId) ?? null}
                      propNowMs={propNowMs}
                      fallbackNowMs={fallbackNowMs}
                    />
                  );
                }
                return <ConversationTaskRow key={item.id} {...rowProps} row={item.row} />;
              }

              if (item.kind === "qa_line") {
                const isExpanded = expandedQaIds.has(item.id);
                return (
                  <CollapsedQaLine
                    key={item.id}
                    item={item}
                    expanded={isExpanded}
                    onOpenTask={taskId => cardCallbacks.onOpenTask(taskId, "thread")}
                    onMouseDownToggle={() => {
                      const el = streamRef.current;
                      qaToggleWasAtBottomRef.current = Boolean(
                        el &&
                          (scrollStateRef.current.stickToBottom ||
                            isNearBottom({
                              scrollTop: el.scrollTop,
                              scrollHeight: el.scrollHeight,
                              clientHeight: el.clientHeight,
                            })),
                      );
                    }}
                    onMouseLeaveToggle={() => {
                      qaToggleWasAtBottomRef.current = false;
                    }}
                    onToggle={() => {
                      const el = streamRef.current;
                      const wasAtBottom =
                        qaToggleWasAtBottomRef.current ||
                        Boolean(
                          el &&
                            (scrollStateRef.current.stickToBottom ||
                              isNearBottom({
                                scrollTop: el.scrollTop,
                                scrollHeight: el.scrollHeight,
                                clientHeight: el.clientHeight,
                              })),
                        );
                      qaToggleWasAtBottomRef.current = false;
                      if (wasAtBottom && el) {
                        scrollStateRef.current = {
                          stickToBottom: true,
                          lastScrollTop: el.scrollTop,
                        };
                      }
                      setExpandedQaIds(prev => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      });
                    }}
                  />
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
                    mergeBlockedByCommitEdit={
                      item.entry.card.kind === "task_ready" &&
                      Boolean(unsavedCommitTaskIds?.has(item.entry.card.workItemId))
                    }
                    callbacks={cardCallbacks}
                  />
                );
              }

              const { entry, routedChips } = item;
              const { message } = entry;
              if (message.role === "user") {
                return (
                  <div
                    key={entry.id}
                    className="msg msg-user m8-msg-user"
                    data-transcript-item={entry.id}
                  >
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

                    {message.stopped ? (
                      <StoppedNote />
                    ) : message.held ? (
                      <HeldNote />
                    ) : queuedIds.has(entry.id) ? (
                      <QueuedNote />
                    ) : null}

                    {routedChips.length > 0 && (
                      <div className="m8-routed-inline-list" data-routed-chips={routedChips.length}>
                        {routedChips.map(chip => (
                          <RoutedChipInline
                            key={chip.entryId}
                            chip={chip}
                            workItemsById={workItemsById}
                            onOpenTask={id => cardCallbacks.onOpenTask(id, "thread")}
                            onReassignRoute={cardCallbacks.onReassignRoute}
                          />
                        ))}
                      </div>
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
                    data-transcript-item={entry.id}
                    data-message-failure="true"
                    title={formatLocalizedDateTime(entry.createdAt) ?? undefined}
                  >
                    {localizeDraftServerMessage(message.text.trim().replace(/\s+/g, " "), uiLocale)}
                  </div>
                );
              }

              const canCopyMarkdown =
                message.status === "complete" && message.text.trim().length > 0;
              return (
                <div
                  key={entry.id}
                  data-transcript-item={entry.id}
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

      <ConversationComposer
        variant="conversation"
        conversation={conversation}
        effectiveCoordinator={effectiveCoordinator}
        entries={entries}
        pendingDecisions={pendingDecisions}
        workItems={workItems}
        composerAnchors={composerAnchors}
        connectionStatus={connectionStatus}
        isDemoMode={isDemoMode}
        initialCoordinatorRequired={initialCoordinatorRequired}
        initialDraft={initialDraft}
        initialRouteOverride={initialRouteOverride}
        onOpenAgentSettings={openAgentSettings}
        coordinatorStarts={coordinatorStarts}
        onSendMessage={onSendMessage}
        onRemoveAnchor={onRemoveAnchor}
        onJumpToApprovalCard={jumpToCard}
        draftStore={draftStore}
        draftProjectId={draftProjectId}
        textareaRef={textareaRef}
        onBeforeSend={() => {
          setStopNotice(null);
          setStopError(null);
          readingAnchorRef.current = null;
          scrollStateRef.current = pinScrollOnSend(scrollStateRef.current);
          scrollToBottom();
        }}
        beforeComposer={
          <>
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
                  allWorkItems={workItems}
                  activeLineMerge={activeLineMerge}
                  entries={entries}
                  disconnected={disconnected}
                  landBusyTaskId={landBusyTaskId}
                  unsavedCommitTaskIds={unsavedCommitTaskIds}
                  confirmation={landOrigin === "tray" ? visibleLandConfirm : null}
                  error={landOrigin === "tray" && landError && landErrorTaskId
                    ? { workItemId: landErrorTaskId, message: landError }
                    : null}
                  onOpenTask={cardCallbacks.onOpenTask}
                  onLandClick={wi => void handleLandRowClick(wi, "tray")}
                  onConfirmLand={(confirm, wi) => void handleConfirmRowLand(confirm, wi)}
                  onCancelLand={() => setPendingLandConfirm(null)}
                  onLandLine={cardCallbacks.onLandLine}
                  onTakeBack={cardCallbacks.onTakeBackMerge}
                />
              ) : null}
            />

            <LiveConversationLiveBar
              conversation={conversation}
              workItems={workItems}
              pendingDecisions={pendingDecisions}
              taskActivities={taskActivities}
              reviewLimit={reviewLimit}
              disconnected={disconnected}
              needsClock={liveBarNeedsClock}
              propNowMs={propNowMs}
              fallbackNowMs={fallbackNowMs}
              stopping={stopping}
              stopNotice={stopNotice}
              stopError={stopError}
              onStop={onStopCoordinatorTurn ? turnId => void handleStopCoordinator(turnId) : undefined}
              onOpenTask={cardCallbacks.onOpenTask}
              onDismissStopNotice={() => {
                setStopNotice(null);
                setStopError(null);
              }}
            />
          </>
        }
      />
    </div>
  );
}
