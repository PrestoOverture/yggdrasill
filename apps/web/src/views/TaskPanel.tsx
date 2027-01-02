import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { BoardScene } from "@ygg/protocol";
import type { UpdateCommitMessageResult } from "../api/m8-client.js";
import { candidateFrozenBindingRev } from "../state/board-truth.js";
import {
  buildCommitMessagePayload,
  buildCommitPreview,
  canEditCommitMessage,
  createCommitMessageDraft,
  formatCommitMessageRefusal,
  formatCommitMessageThrownError,
  isCommitMessageDirty,
  isCommitMessageMergeBlocked,
  type CommitMessageDraft,
  type FormattedCommitMessageError,
} from "../state/commit-message.js";
import { FrozenBindingNote } from "./BoardTruth.js";
import type {
  AgentEvent,
  ConversationEntry,
  Profile,
  ProfileCheckResult,
  PublicProfile,
  SessionInfo,
  TaskOutcome,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import { formatDiffStat } from "../state/diff-stat.js";
import { readCachedModelDisplayNames } from "../state/agent-settings.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import { singleCommand, stripControlCodes } from "../state/terminal-text.js";
import {
  expandDiffFile,
  isDiffFileFolded,
  parseUnifiedDiff,
  toggleDiffFileFold,
  type DiffFileStatus,
  type DiffFoldReason,
  type ParsedDiffFile,
} from "../state/task-diff.js";
import { resolveTaskWorkerMark } from "../state/worker-mark.js";
import { createRepeatClickGuard } from "../state/repeat-click.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";
import { CopyMarkdownButton, MarkdownText, UserMessageText } from "./MarkdownText.js";
import { CollapsibleCommand } from "./M8DecisionControls.js";
import { WorkerMark } from "./WorkerMark.js";
import { isCheckingAcceptance } from "../state/m8-acceptance.js";
import { formatShortSha } from "../state/board.js";
import {
  deriveCardSupersedingMaps,
  evaluateComposerSubmission,
  getActiveConflictMarkersFailure,
} from "../state/m8-cards.js";
import {
  buildFalsificationViewModel,
  createHostCheckConfirmation,
  executeLandAttempt,
  executeLandConfirmation,
  formatCheckCounts,
  formatNotReviewedReason,
  getInitialLandConfirmation,
  getMatchingHostCheck,
  getWorkItemDiffFlags,
  isCleanCheck,
  isReadyUnreviewed,
  isReviewStopped,
  resolveVisibleHostCheckConfirmation,
  resolveVisibleLandConfirmation,
  type LandTaskFn,
  type PendingHostCheckConfirmation,
  type PendingLandConfirmation,
  type RunHostCheckFn,
} from "../state/m8-checks.js";
import { computeTaskAttempt, formatAttemptLabel } from "../state/m8-legibility.js";
import { resolveConflictRepair } from "../state/pending-merge.js";
import {
  createDiscardConfirmation,
  executeTaskContinue,
  filterWorkerSessionEventsWithTimestamps,
  formatBlockedDependencyDetail,
  formatWorkItemEffectiveModeTitle,
  getActiveMergeRebuild,
  getActiveMergeRefusal,
  getReviewApprovalBlockerCardId,
  getWorkItemActions,
  getWorkItemDependencyBlocker,
  getWorkItemEffectiveMode,
  getWorkItemHeaderBase,
  getWorkItemStatusMeta,
  isTaskWorkerStarted,
  mergeTaskThreadEntries,
  resolveVisibleDiscardConfirmation,
  shouldFoldTaskBrief,
  type PendingDiscardConfirmation,
} from "../state/m8-tasks.js";
import {
  createConversationScrollState,
  pinScrollOnSend,
  recordProgrammaticScrollToBottom,
  reduceTranscriptScroll,
} from "../state/conversation-scroll.js";
import { analyzeApprovalCommand } from "../state/m8-legibility.js";
import {
  buildLandLinePayload,
  formatDependencyWait,
  getTaskBuildsOnDisplay,
  hasUnsavedCommitInLine,
  isMergeLineDisabledBecauseMerging,
  isTopOfReadyLine,
  resolveOpenMergeLineCandidates,
  type LandLineFn,
} from "../state/merge-line.js";
import { resolveWorkItemMergeNote } from "../state/merge-note.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import {
  formatSendError,
  isConnectionDisconnected,
  type ConnectionStatus,
} from "../state/reconnect.js";
import {
  deriveSessionViewModel,
  type PlanEntry,
  type TimelineItem,
} from "../state/viewModels.js";
import {
  CheckDetailsCard,
  CheckSkipsEvidence,
  CheckStatusPill,
  ConflictMarkersEvidence,
  DiffFlagChips,
  FalsificationEvidence,
  HostCheckConfirmationBox,
  HostCheckDetailBlock,
  AcceptanceEvidence,
  HostCheckRunningPill,
  HostCheckStatusPill,
  LandConfirmationBox,
  MergeNote,
  MergeRebuildNotice,
  MergeRefusalNotice,
  UnsavedCommitEditNotice,
  ReviewVerdictLine,
} from "./CheckEvidence.js";
import { MergeFallbackLine, WaitingMergeLine } from "./PendingMerge.js";
import { WaitingTime } from "./WaitingTime.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
  type TaskPanelTab,
} from "./ConversationCardView.js";
import {
  MergeLineDisabledNote,
  MergeLinePreviewList,
  MergeLineStopNotice,
  MergeLineTriggerButton,
  OnTopOfBadge,
} from "./MergeLineControls.js";

export type TaskPanelProps = {
  workItem: WorkItem;
  boardScene?: BoardScene | null;
  taskOutcomes?: readonly TaskOutcome[];
  detail: WorkItemDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;
  workerEvents: readonly AgentEvent[];
  workerEventTimestamps?: readonly (string | undefined)[];
  workItems: readonly WorkItem[];
  conversationEntries?: readonly ConversationEntry[];
  /** From `reviewLimitText`: shown while this Task's review waits for the usage limit. */
  reviewLimit?: string | null;
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  profileChecksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  activeTab: TaskPanelTab;
  onChangeTab: (tab: TaskPanelTab) => void;
  onBoardMode: boolean;
  onClose: () => void;
  onShowApproval?: (cardId: string) => void;
  onSendMessage: (taskId: string, text: string) => Promise<void>;
  onCancel: (taskId: string) => Promise<void>;
  onDiscard: (taskId: string) => Promise<void>;
  onRebaseRetest: (taskId: string, candidateSha: string) => Promise<void>;
  onLand: LandTaskFn;
  onLandLine?: LandLineFn;
  onRunHostCheck?: RunHostCheckFn;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  onUpdateCommitMessage?: (
    taskId: string,
    payload: { candidateSha: string; subject: string; body?: string },
  ) => Promise<UpdateCommitMessageResult>;
  cardCallbacks: CardActionCallbacks;
  connectionStatus?: ConnectionStatus;
  isDemoMode?: boolean;
  initialConfirmDiscard?: boolean;
  initialLandConfirm?: PendingLandConfirmation;
  messageDraft?: string;
  onChangeMessageDraft?: (taskId: string, draft: string) => void;
  commitMessageDraft?: CommitMessageDraft | null;
  onChangeCommitMessageDraft?: (taskId: string, draft: CommitMessageDraft | null) => void;
  commitMessageRechecking?: boolean;
  panelWide?: boolean;
  onTogglePanelWide?: () => void;
};

function diffStatusLabel(status: DiffFileStatus): string | null {
  switch (status) {
    case "added":
      return STRINGS.task.diff.statusAdded;
    case "deleted":
      return STRINGS.task.diff.statusDeleted;
    case "renamed":
      return STRINGS.task.diff.statusRenamed;
    case "copied":
      return STRINGS.task.diff.statusCopied;
    case "modified":
      return null;
  }
}

function diffFoldReasonLabel(reason: DiffFoldReason): string {
  return reason === "board" ? STRINGS.task.diff.boardFileTag : STRINGS.task.diff.lockFileTag;
}

function DiffFileCounts({ file }: { file: Pick<ParsedDiffFile, "binary" | "additions" | "deletions"> }) {
  if (file.binary) {
    return (
      <span className="m8-diff-tag is-binary" data-diff-binary="true">
        {STRINGS.task.diff.binaryBadge}
      </span>
    );
  }
  return (
    <span className="m8-diff-counts" data-diff-counts="true">
      {(file.additions > 0 || file.deletions === 0) && (
        <span className="m8-diff-count-add">+{file.additions}</span>
      )}
      {file.deletions > 0 && <span className="m8-diff-count-del">-{file.deletions}</span>}
    </span>
  );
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

/** The command of a message that is only a command and longer than its two-line preview. */
function longCommandOf(text: string): string | null {
  const command = singleCommand(stripControlCodes(text));
  return command !== null && analyzeApprovalCommand(command).isLong ? command : null;
}

function ToolCallTitle({ title: rawTitle }: { title: string }) {
  const title = stripControlCodes(rawTitle);
  if (!analyzeApprovalCommand(title).isLong) return <span className="tool-title">{title}</span>;
  return <CollapsibleCommand commandText={singleCommand(title) ?? title} />;
}

function AgentMessage({ text, final }: { text: string; final: boolean }) {
  const command = final ? longCommandOf(text) : null;
  if (command === null) return <MarkdownText text={text} streaming={!final} />;
  return (
    <div className="md-root has-copy">
      <div className="md-body">
        <CollapsibleCommand commandText={command} />
      </div>
      <CopyMarkdownButton text={text} />
    </div>
  );
}

export function WorkerTimelineItem({
  item,
  disconnected = false,
}: {
  item: TimelineItem;
  disconnected?: boolean;
}) {
  switch (item.kind) {
    case "subagent":
      return (
        <details className="thought-block">
          <summary className="thought-summary">
            {item.title ? stripControlCodes(item.title) : STRINGS.task.timeline.subagent}{" "}
            {item.status && (
              <span className="meta-pill">{STRINGS.task.timeline.subagentStatus[item.status]}</span>
            )}
          </summary>
          <div className="subagent-stream">
            {item.description && <div className="thought-text">{stripControlCodes(item.description)}</div>}
            {item.items.map(child => (
              <WorkerTimelineItem key={child.key} item={child} disconnected={disconnected} />
            ))}
          </div>
        </details>
      );
    case "plan":
      return (
        <details className="plan-panel" open>
          <summary className="plan-summary">
            <span>{STRINGS.task.timeline.plan}</span>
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
                <span className="plan-content">{stripControlCodes(entry.content)}</span>
              </li>
            ))}
          </ul>
        </details>
      );
    case "user_message":
      return (
        <div className="msg msg-user">
          <div className="msg-text">
            <UserMessageText text={item.text} />
          </div>
        </div>
      );
    case "agent_message":
      return (
        <div className={`msg msg-agent ${item.final || disconnected ? "" : "is-streaming"}`}>
          <div className="msg-text">
            <AgentMessage text={item.text} final={item.final} />
            {!item.final && !disconnected && <span className="stream-caret" aria-label="Streaming" />}
          </div>
        </div>
      );
    case "agent_thought":
      return (
        <details className="thought-block">
          <summary className="thought-summary">{STRINGS.task.timeline.thought}</summary>
          <div className="thought-text">{stripControlCodes(item.text)}</div>
        </details>
      );
    case "tool_call":
      return (
        <div className="tool-card" data-tool-status={item.status}>
          <div className="tool-header">
            <ToolCallTitle title={item.title || item.toolCallId} />
            <span className="tool-status" data-tool-status={item.status}>
              {STRINGS.task.timeline.toolStatus[item.status] ?? item.status.replace("_", " ")}
            </span>
          </div>
          {item.locations && item.locations.length > 0 && (
            <div className="tool-locations">
              {item.locations.map((loc, idx) => (
                <code key={`${loc}-${idx}`} className="loc-chip">
                  {stripControlCodes(loc)}
                </code>
              ))}
            </div>
          )}
          {item.output !== undefined && item.output !== "" && (
            <details className="tool-output">
              <summary>{STRINGS.task.timeline.output}</summary>
              <pre>{stripControlCodes(item.output)}</pre>
            </details>
          )}
        </div>
      );
    case "status_notice":
      return (
        <div className="status-notice" data-status={item.status}>
          <strong>
            {STRINGS.task.timeline.sessionStatus[item.status] ?? item.status.replace("_", " ")}:
          </strong>{" "}
          {item.detail && stripControlCodes(item.detail)}
        </div>
      );
    case "error":
      return (
        <div className="event-error" role="alert">
          {localizeDraftServerMessage(stripControlCodes(item.message))}
          {item.quota && <AgentQuotaHint {...item.quota} />}
        </div>
      );
    case "turn_end":
      if (item.stopReason === "end_turn") return null;
      return (
        <div className="turn-end">
          <span>
            {STRINGS.task.timeline.turnEnded(
              STRINGS.task.timeline.stopReasons[item.stopReason] ?? item.stopReason.replace("_", " "),
            )}
          </span>
        </div>
      );
    case "approval":
      return null;
  }
}

export function TaskPanel({
  workItem,
  boardScene,
  detail,
  detailLoading,
  detailError,
  workerEvents,
  workerEventTimestamps,
  workItems,
  conversationEntries = [],
  reviewLimit,
  profiles,
  agents,
  profileChecksByProfileId,
  activeTab,
  onChangeTab,
  onBoardMode,
  onClose,
  onShowApproval,
  onSendMessage,
  onCancel,
  onDiscard,
  onRebaseRetest,
  onLand,
  onLandLine,
  onRunHostCheck,
  unsavedCommitTaskIds,
  onUpdateCommitMessage,
  cardCallbacks,
  taskOutcomes,
  connectionStatus = "Connected",
  isDemoMode = false,
  initialConfirmDiscard = false,
  initialLandConfirm,
  messageDraft: controlledMessageDraft,
  onChangeMessageDraft,
  commitMessageDraft: controlledCommitDraft,
  onChangeCommitMessageDraft,
  commitMessageRechecking: controlledCommitRechecking,
  panelWide: controlledPanelWide,
  onTogglePanelWide,
}: TaskPanelProps) {
  const [repeatClickGuard] = useState(createRepeatClickGuard);
  const [localPanelWide, setLocalPanelWide] = useState(false);
  const isPanelWide = controlledPanelWide !== undefined ? controlledPanelWide : localPanelWide;
  const handleTogglePanelWide = () => {
    if (onTogglePanelWide) {
      onTogglePanelWide();
    } else {
      setLocalPanelWide(prev => !prev);
    }
  };
  const [diffScope, setDiffScope] = useState<"task" | "line">("task");
  const [diffFoldOverrides, setDiffFoldOverrides] = useState<Readonly<Record<string, boolean>>>({});
  const [highlightedDiffFilePath, setHighlightedDiffFilePath] = useState<string | null>(null);
  const [briefExpanded, setBriefExpanded] = useState(false);
  const panelBodyRef = useRef<HTMLDivElement | null>(null);
  const threadRootRef = useRef<HTMLDivElement | null>(null);
  const threadScrollStateRef = useRef(createConversationScrollState());
  const diffScrollAnchorRef = useRef<{
    filePath: string | null;
    offsetWithinFile: number;
    scrollTop: number;
  } | null>(null);
  const lastDiffContextRef = useRef<string | null>(null);
  const diffSectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const commitEditorRef = useRef<HTMLDivElement | null>(null);
  const commitSubjectRef = useRef<HTMLInputElement | null>(null);
  const hasLineDiff = Boolean(detail?.lineDiff);
  const activeDiffScope: "task" | "line" = hasLineDiff ? diffScope : "task";
  const activeDiffText =
    activeDiffScope === "line" && detail?.lineDiff ? detail.lineDiff.diff : detail?.diff;
  const parsedDiff = useMemo(() => parseUnifiedDiff(activeDiffText), [activeDiffText]);

  useEffect(() => {
    setDiffScope("task");
    setBriefExpanded(false);
  }, [workItem.id, hasLineDiff]);

  useEffect(() => {
    setDiffFoldOverrides({});
    setHighlightedDiffFilePath(null);
    diffScrollAnchorRef.current = null;
  }, [workItem.id, activeDiffScope]);

  function handleJumpToDiffFile(file: ParsedDiffFile) {
    setDiffFoldOverrides(prev => expandDiffFile(prev, file.path));
    setHighlightedDiffFilePath(file.path);
    const scrollToTarget = () => {
      const target = diffSectionRefs.current.get(file.path);
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(scrollToTarget);
    } else {
      scrollToTarget();
    }
  }
  const [localMessageDraft, setLocalMessageDraft] = useState("");
  const isDraftControlled = controlledMessageDraft !== undefined && onChangeMessageDraft !== undefined;
  const messageDraft = isDraftControlled ? controlledMessageDraft : localMessageDraft;
  const setMessageDraft = (next: string) => {
    if (isDraftControlled) {
      onChangeMessageDraft(workItem.id, next);
    } else {
      setLocalMessageDraft(next);
    }
  };
  const [localCommitDraft, setLocalCommitDraft] = useState<CommitMessageDraft | null>(null);
  const isCommitDraftControlled =
    controlledCommitDraft !== undefined && onChangeCommitMessageDraft !== undefined;
  const commitDraft = isCommitDraftControlled ? controlledCommitDraft : localCommitDraft;
  const setCommitDraft = (next: CommitMessageDraft | null) => {
    if (isCommitDraftControlled) {
      onChangeCommitMessageDraft(workItem.id, next);
    } else {
      setLocalCommitDraft(next);
    }
  };
  const [commitSaving, setCommitSaving] = useState(false);
  const [commitError, setCommitError] = useState<FormattedCommitMessageError | null>(null);
  const [localCommitRechecking, setLocalCommitRechecking] = useState(false);
  const isTaskTerminal =
    workItem.state === "landed" || workItem.state === "cancelled" || workItem.state === "discarded";
  const isTaskRebuilding = workItem.state === "working" || workItem.state === "queued";
  const commitRechecking =
    isTaskRebuilding && Boolean(controlledCommitRechecking || localCommitRechecking);

  useEffect(() => {
    if (!isTaskRebuilding && localCommitRechecking) {
      setLocalCommitRechecking(false);
    }
  }, [isTaskRebuilding, localCommitRechecking]);
  const [actionBusy, setActionBusy] = useState(false);
  const [continueBusy, setContinueBusy] = useState(false);
  const continueInFlightRef = useRef(false);
  const [landBusy, setLandBusy] = useState(false);
  const [openedLineSnapshot, setOpenedLineSnapshot] = useState<
    readonly { workItemId: string; candidateSha: string }[] | null
  >(null);
  const [lineBusy, setLineBusy] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [messageErrorCanRetry, setMessageErrorCanRetry] = useState(false);

  useEffect(() => {
    continueInFlightRef.current = false;
    setContinueBusy(false);
    setOpenedLineSnapshot(null);
    setLineBusy(false);
    setLineError(null);
    setActionError(null);
    setMessageErrorCanRetry(false);
  }, [workItem.id]);
  const [pendingLandConfirm, setPendingLandConfirm] = useState<{
    workItemId: string;
    confirmation: PendingLandConfirmation;
  } | null>(() =>
    initialLandConfirm ? { workItemId: workItem.id, confirmation: initialLandConfirm } : null,
  );
  const [pendingHostCheckConfirm, setPendingHostCheckConfirm] = useState<{
    workItemId: string;
    confirmation: PendingHostCheckConfirmation;
  } | null>(null);
  const [pendingDiscardConfirm, setPendingDiscardConfirm] =
    useState<PendingDiscardConfirmation | null>(() =>
      initialConfirmDiscard ? createDiscardConfirmation(workItem, workItems) : null,
    );
  const [yesNudge, setYesNudge] = useState(false);

  const uiLocale = useUiLocale();
  const disconnected = isConnectionDisconnected(connectionStatus, isDemoMode);
  const runHostCheck = onRunHostCheck ?? cardCallbacks.onRunHostCheckTask;
  const landLineFn = onLandLine ?? cardCallbacks.onLandLine;
  const actions = useMemo(() => getWorkItemActions(workItem), [workItem]);
  const buildsOnDisplay = useMemo(() => {
    const raw = getTaskBuildsOnDisplay(workItem);
    if (!raw) return null;
    if (raw.workItemId) return raw;
    const match = workItems.find(item => item.number === raw.taskNumber);
    return match ? { ...raw, workItemId: match.id } : raw;
  }, [workItem, workItems]);
  const isTopOfLine = useMemo(
    () => isTopOfReadyLine(workItem.id, workItems),
    [workItem.id, workItems],
  );
  const activeMergeLine =
    actions.canLand && workItem.state === "ready" && isTopOfLine ? workItem.mergeLine : undefined;
  const enabledMergeLine = activeMergeLine?.enabled ? activeMergeLine : null;
  const rawDisabledMergeLine =
    activeMergeLine && !activeMergeLine.enabled ? activeMergeLine : null;
  const disabledMergeLine = isMergeLineDisabledBecauseMerging(rawDisabledMergeLine, workItems)
    ? null
    : rawDisabledMergeLine;
  const openLineCandidates = resolveOpenMergeLineCandidates(openedLineSnapshot, activeMergeLine);
  const effectiveUnsavedTaskIds = useMemo(() => {
    if (unsavedCommitTaskIds) return unsavedCommitTaskIds;
    return undefined;
  }, [unsavedCommitTaskIds]);
  const stopResult =
    !landBusy && !lineBusy && workItem.state !== "landed" ? workItem.mergeLineResult : undefined;
  const taskCards = detail?.cards ?? [];
  const taskMessages = detail?.messages ?? [];
  const mergedRefusalEntries = useMemo(() => {
    if (conversationEntries.length === 0) return taskCards;
    if (taskCards.length === 0) return conversationEntries;
    const byId = new Map<string, ConversationEntry>();
    for (const entry of conversationEntries) {
      byId.set(entry.id, entry);
    }
    for (const card of taskCards) {
      byId.set(card.id, card);
    }
    return [...byId.values()].sort((a, b) => a.seq - b.seq);
  }, [conversationEntries, taskCards]);
  const activeMergeRefusal = useMemo(
    () => getActiveMergeRefusal(workItem, mergedRefusalEntries, { inFlight: landBusy }),
    [workItem, mergedRefusalEntries, landBusy, uiLocale],
  );
  const activeMergeRebuild = useMemo(
    () => getActiveMergeRebuild(workItem, mergedRefusalEntries),
    [workItem, mergedRefusalEntries, uiLocale],
  );
  const statusMeta = useMemo(
    () =>
      getWorkItemStatusMeta(workItem, {
        disconnected,
        mergeRefusal: activeMergeRefusal,
        mergeRebuild: activeMergeRebuild,
        allWorkItems: workItems,
        reviewLimit,
      }),
    [workItem, disconnected, activeMergeRefusal, activeMergeRebuild, workItems, reviewLimit, uiLocale],
  );
  const panelAttempt = useMemo(
    () =>
      computeTaskAttempt({
        item: workItem,
        lifecycleCards: taskCards.map(entry => entry.card),
        workItemId: workItem.id,
      }),
    [workItem, taskCards],
  );
  const panelAttemptLabel = useMemo(
    () => formatAttemptLabel(panelAttempt, workItem.attemptReason),
    [panelAttempt, workItem.attemptReason, uiLocale],
  );
  const panelConflictRepair = useMemo(
    () =>
      resolveConflictRepair({
        item: workItem,
        allWorkItems: workItems,
        lifecycleCards: taskCards.map(entry => entry.card),
        lifecycleEntries: taskCards,
      }),
    [workItem, workItems, taskCards, uiLocale],
  );
  const unreviewedReady = isReadyUnreviewed(workItem) && !workItem.pendingMerge;
  const unreviewedReason = unreviewedReady ? formatNotReviewedReason(workItem.reviewVerdict) : null;
  const reviewStopped = isReviewStopped(workItem);
  const headerBase = useMemo(() => getWorkItemHeaderBase(workItem), [workItem, uiLocale]);
  const reviewBlockedByCardId = getReviewApprovalBlockerCardId(workItem);
  const effectiveMode = getWorkItemEffectiveMode(workItem);
  const cachedModelNames = useMemo(
    () => readCachedModelDisplayNames(),
    [profileChecksByProfileId],
  );
  const workerMark = useMemo(
    () =>
      resolveTaskWorkerMark({
        choice: {
          profileId: workItem.profileId,
          ...(workItem.model ? { model: workItem.model } : {}),
        },
        profiles,
        agents,
        checksByProfileId: profileChecksByProfileId,
        cachedModelNames,
      }),
    [workItem.profileId, workItem.model, profiles, agents, profileChecksByProfileId, cachedModelNames],
  );
  const workItemDiffFlags = useMemo(() => getWorkItemDiffFlags(workItem), [workItem, uiLocale]);
  const matchingHostCheck = useMemo(
    () =>
      workItem.candidateSha
        ? getMatchingHostCheck(workItem.hostCheck, workItem.candidateSha)
        : undefined,
    [workItem],
  );
  const activeLandConfirm = useMemo(
    () =>
      pendingLandConfirm && pendingLandConfirm.workItemId === workItem.id
        ? resolveVisibleLandConfirmation(pendingLandConfirm.confirmation, workItem)
        : null,
    [pendingLandConfirm, workItem],
  );
  const activeHostCheckConfirm = useMemo(
    () =>
      pendingHostCheckConfirm && pendingHostCheckConfirm.workItemId === workItem.id
        ? resolveVisibleHostCheckConfirmation(pendingHostCheckConfirm.confirmation, workItem)
        : null,
    [pendingHostCheckConfirm, workItem],
  );
  const activeDiscardConfirm = useMemo(
    () => resolveVisibleDiscardConfirmation(pendingDiscardConfirm, workItem, workItems),
    [pendingDiscardConfirm, workItem, workItems],
  );

  // Inline confirmations inside the Task panel take Escape before the panel itself closes.
  const hasInlineConfirmOpen = Boolean(
    activeDiscardConfirm || activeLandConfirm || activeHostCheckConfirm,
  );
  useEffect(() => {
    if (!hasInlineConfirmOpen || typeof window === "undefined") return;
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || actionBusy || landBusy) return;
      if (activeDiscardConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPendingDiscardConfirm(null);
        return;
      }
      if (activeLandConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPendingLandConfirm(null);
        return;
      }
      if (activeHostCheckConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPendingHostCheckConfirm(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    actionBusy,
    activeDiscardConfirm,
    activeHostCheckConfirm,
    activeLandConfirm,
    hasInlineConfirmOpen,
    landBusy,
  ]);
  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item])),
    [workItems],
  );
  const taskDetailsByWorkItemId = useMemo(
    () => (detail ? new Map([[detail.workItem.id, detail]]) : undefined),
    [detail],
  );
  const matchingCandidateDiff =
    detail && detail.workItem.candidateSha === workItem.candidateSha ? detail.diff : null;

  const hasPendingApprovalCard = taskCards.some(
    entry => entry.card.kind === "approval" && entry.card.resolution === null,
  );
  const cardSuperseding = useMemo(
    () => deriveCardSupersedingMaps(mergedRefusalEntries),
    [mergedRefusalEntries],
  );
  const activeConflictMarkers = useMemo(
    () => getActiveConflictMarkersFailure(workItem, taskCards),
    [workItem, taskCards, uiLocale],
  );
  const dependencyBlocker = useMemo(() => getWorkItemDependencyBlocker(workItem), [workItem, uiLocale]);

  const workerVm = useMemo(() => {
    const filtered = filterWorkerSessionEventsWithTimestamps(
      workerEvents,
      workerEventTimestamps,
      taskCards,
    );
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
    return deriveSessionViewModel(syntheticSession, filtered.events, {
      eventTimestamps: filtered.timestamps,
    });
  }, [taskCards, workerEvents, workerEventTimestamps, workItem, uiLocale]);

  const mergedThreadEntries = useMemo(
    () =>
      mergeTaskThreadEntries({
        messages: taskMessages,
        cards: taskCards,
        workerItems: workerVm.items,
        fallbackWorkerStartIso: workItem.workStartedAt ?? workItem.createdAt,
      }),
    [taskMessages, taskCards, workerVm.items, workItem.workStartedAt, workItem.createdAt],
  );

  const hasTimelineActivity = mergedThreadEntries.length > 0;
  const workerStarted = isTaskWorkerStarted(workItem, hasTimelineActivity);
  const briefFoldable = shouldFoldTaskBrief(workItem, hasTimelineActivity);
  const briefFolded = briefFoldable && !briefExpanded;

  const lastThreadEntry = mergedThreadEntries[mergedThreadEntries.length - 1];
  const lastWorkerItem = workerVm.items[workerVm.items.length - 1];
  const threadScrollSignature = `${mergedThreadEntries.length}:${lastThreadEntry?.key ?? ""}:${
    lastWorkerItem
      ? `${lastWorkerItem.key}:${
          lastWorkerItem.kind === "agent_message" || lastWorkerItem.kind === "agent_thought"
            ? lastWorkerItem.text.length
            : lastWorkerItem.kind === "tool_call"
              ? `${lastWorkerItem.status}:${lastWorkerItem.output?.length ?? 0}`
              : lastWorkerItem.kind
        }`
      : ""
  }:${taskMessages.map(msg => `${msg.id}:${msg.delivery}`).join(",")}:${taskCards.length}`;

  const scrollPanelBodyToBottom = () => {
    const body = panelBodyRef.current;
    if (!body) return;
    body.scrollTop = body.scrollHeight;
    threadScrollStateRef.current = recordProgrammaticScrollToBottom({
      scrollTop: body.scrollTop,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
    });
  };

  // On opening a started Task's Thread tab, start pinned to the newest step.
  useLayoutEffect(() => {
    if (activeTab !== "thread") return;
    threadScrollStateRef.current = {
      stickToBottom: workerStarted,
      lastScrollTop: 0,
    };
    if (workerStarted) {
      scrollPanelBodyToBottom();
    }
  }, [workItem.id, activeTab]);

  // Follow new steps in Thread unless the person scrolled up.
  useLayoutEffect(() => {
    if (activeTab !== "thread") return;
    if (!threadScrollStateRef.current.stickToBottom) return;
    scrollPanelBodyToBottom();
  }, [activeTab, threadScrollSignature, workerStarted]);

  useEffect(() => {
    if (activeTab !== "thread" || typeof ResizeObserver === "undefined") return;
    const node = threadRootRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (threadScrollStateRef.current.stickToBottom) {
        scrollPanelBodyToBottom();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, workItem.id]);

  // Preserve the reading position when a running Task's Diff refreshes.
  useLayoutEffect(() => {
    const contextKey = `${workItem.id}:${activeDiffScope}`;
    if (activeTab !== "diff") {
      lastDiffContextRef.current = null;
      return;
    }
    const body = panelBodyRef.current;
    if (lastDiffContextRef.current !== contextKey) {
      lastDiffContextRef.current = contextKey;
      diffScrollAnchorRef.current = null;
      if (body) body.scrollTop = 0;
      return;
    }
    const anchor = diffScrollAnchorRef.current;
    if (!body || !anchor) return;
    if (anchor.scrollTop <= 0) {
      body.scrollTop = 0;
      return;
    }
    if (anchor.filePath) {
      const target = diffSectionRefs.current.get(anchor.filePath);
      if (target) {
        const nextTop = Math.max(0, target.offsetTop + anchor.offsetWithinFile);
        body.scrollTop = nextTop;
        return;
      }
    }
    body.scrollTop = Math.min(anchor.scrollTop, Math.max(0, body.scrollHeight - body.clientHeight));
  }, [activeTab, activeDiffText, workItem.id, activeDiffScope]);

  function handlePanelBodyScroll() {
    const body = panelBodyRef.current;
    if (!body) return;
    if (activeTab === "thread") {
      threadScrollStateRef.current = reduceTranscriptScroll(threadScrollStateRef.current, {
        scrollTop: body.scrollTop,
        scrollHeight: body.scrollHeight,
        clientHeight: body.clientHeight,
      });
      return;
    }
    if (activeTab === "diff") {
      const scrollTop = body.scrollTop;
      let anchorFilePath: string | null = null;
      let offsetWithinFile = 0;
      if (scrollTop > 0) {
        for (const [filePath, section] of diffSectionRefs.current.entries()) {
          const top = section.offsetTop;
          const bottom = top + section.offsetHeight;
          if (bottom > scrollTop + 4) {
            anchorFilePath = filePath;
            offsetWithinFile = scrollTop - top;
            break;
          }
        }
      }
      diffScrollAnchorRef.current = {
        filePath: anchorFilePath,
        offsetWithinFile,
        scrollTop,
      };
    }
  }

  async function handleContinueTask() {
    if (disconnected || actionBusy || continueInFlightRef.current || !actions.canContinue) return;
    setContinueBusy(true);
    setActionError(null);
    setMessageErrorCanRetry(false);
    try {
      const result = await executeTaskContinue({
        taskId: workItem.id,
        disconnected,
        inFlight: continueInFlightRef,
        onSendMessage,
        connectionStatus,
        locale: uiLocale,
      });
      if (!result.ok && !result.skipped) {
        setActionError(result.error);
      }
    } finally {
      setContinueBusy(false);
    }
  }

  async function runTaskAction(fn: () => Promise<void>, opts?: { isLand?: boolean }) {
    setActionBusy(true);
    if (opts?.isLand) setLandBusy(true);
    setActionError(null);
    setMessageErrorCanRetry(false);
    try {
      await fn();
    } catch (err) {
      setActionError(
        localizeDraftServerMessage(
          err instanceof Error ? err.message : "Task action failed",
          uiLocale,
        ),
      );
    } finally {
      setActionBusy(false);
      if (opts?.isLand) setLandBusy(false);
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
    setActionBusy(true);
    setActionError(null);
    setMessageErrorCanRetry(false);
    threadScrollStateRef.current = pinScrollOnSend(threadScrollStateRef.current);
    try {
      await onSendMessage(workItem.id, trimmed);
      setMessageDraft("");
      setYesNudge(false);
    } catch (err) {
      const formatted = formatSendError(err, connectionStatus);
      setActionError(formatted.message);
      setMessageErrorCanRetry(formatted.canRetry);
    } finally {
      setActionBusy(false);
    }
  }

  function handleMessageKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitMessage(false);
    }
  }

  const commitPreview = useMemo(
    () => buildCommitPreview(workItem, detail, { detailLoading, locale: uiLocale }),
    [workItem, detail, detailLoading, uiLocale],
  );
  const canEditCommit = canEditCommitMessage(workItem);
  const showCommitEditor = Boolean(commitDraft?.editing && !isTaskTerminal);
  const commitDirty = isCommitMessageDirty(commitDraft, workItem.commit);
  const mergeBlockedByCommitEdit = isCommitMessageMergeBlocked(workItem, commitDraft);
  const lineBlockedByUnsaved =
    mergeBlockedByCommitEdit || hasUnsavedCommitInLine(activeMergeLine, effectiveUnsavedTaskIds);

  async function handleConfirmMergeLine() {
    if (
      !landLineFn ||
      !openLineCandidates ||
      disconnected ||
      actionBusy ||
      lineBusy ||
      commitSaving ||
      lineBlockedByUnsaved
    ) {
      return;
    }
    const payload = buildLandLinePayload(openLineCandidates);
    setLineBusy(true);
    setLineError(null);
    try {
      await landLineFn(workItem.id, payload.candidates);
      setOpenedLineSnapshot(null);
    } catch (err) {
      setLineError(
        localizeDraftServerMessage(
          err instanceof Error ? err.message : STRINGS.conversation.sendFailedGeneric,
          uiLocale,
        ),
      );
    } finally {
      setLineBusy(false);
    }
  }

  function focusCommitEditor() {
    commitEditorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    commitSubjectRef.current?.focus();
  }

  async function submitCommitMessage() {
    if (!commitDraft || commitSaving || !workItem.candidateSha || !onUpdateCommitMessage) return;
    setCommitSaving(true);
    setCommitError(null);
    try {
      const result = await onUpdateCommitMessage(
        workItem.id,
        buildCommitMessagePayload(workItem.candidateSha, commitDraft),
      );
      if (result.status === "accepted") {
        setCommitDraft(null);
        setCommitError(null);
        setLocalCommitRechecking(true);
      } else {
        setCommitError(formatCommitMessageRefusal(result, uiLocale));
      }
    } catch (err) {
      setCommitError(formatCommitMessageThrownError(err, uiLocale));
    } finally {
      setCommitSaving(false);
    }
  }

  const tabs: { id: TaskPanelTab; label: string }[] = [
    { id: "thread", label: STRINGS.task.tabs.thread },
    { id: "diff", label: STRINGS.task.tabs.diff },
    { id: "checks", label: STRINGS.task.tabs.checks },
    { id: "land", label: STRINGS.task.tabs.land },
  ];

  return (
    <section
      className="m8-right-content"
      onClickCapture={repeatClickGuard}
      aria-label={`Task #${workItem.number}: ${workItem.title}`}
    >
      <header className="m8-task-panel-header">
        <div className="m8-task-panel-nav">
          {onBoardMode ? (
            <button type="button" className="board-back-link" onClick={onClose}>
              {STRINGS.task.backToBoardInspector}
            </button>
          ) : (
            <span className="m8-task-chip">#{workItem.number}</span>
          )}
          <div className="m8-task-panel-nav-actions">
            <button
              type="button"
              className={`btn btn-sm btn-subtle m8-panel-widen-btn ${isPanelWide ? "is-active" : ""}`}
              data-action="toggle-panel-wide"
              aria-pressed={isPanelWide}
              title={isPanelWide ? STRINGS.task.narrowPanelTitle : STRINGS.task.widenPanelTitle}
              onClick={handleTogglePanelWide}
            >
              {isPanelWide ? STRINGS.task.narrowPanel : STRINGS.task.widenPanel}
            </button>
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
        </div>

        <div className="m8-task-panel-title-row">
          <h2 className="m8-task-panel-title">
            {onBoardMode ? `#${workItem.number} ${workItem.title}` : workItem.title}
          </h2>
          <span
            className="m8-status-pill"
            data-tone={statusMeta.tone}
            data-ready-unreviewed={unreviewedReady ? "true" : undefined}
            data-review-stopped={reviewStopped ? "true" : undefined}
            data-conflict-repair={panelConflictRepair ? "true" : undefined}
          >
            <span className="m8-tone-dot" data-tone={statusMeta.tone} aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
          {panelAttemptLabel && (
            <span
              className="m8-live-task-attempt"
              data-task-attempt={panelAttempt}
              data-attempt-reason={workItem.attemptReason ?? undefined}
              title={panelAttemptLabel}
            >
              {panelAttemptLabel}
            </span>
          )}
          {workItem.state === "ready" && !workItem.pendingMerge && <WaitingTime since={workItem.readyAt} />}
        </div>

        {/* The Merge tab shows the same line where its button was. */}
        {workItem.pendingMerge && activeTab !== "land" && (
          <WaitingMergeLine
            taskId={workItem.id}
            pendingMerge={workItem.pendingMerge}
            onTakeBack={cardCallbacks.onTakeBackMerge}
            disabled={disconnected}
          />
        )}
        {activeTab !== "land" && !activeMergeRefusal && (
          <MergeFallbackLine
            fallback={workItem.mergeFallback}
            item={workItem}
            inConflictRepair={Boolean(panelConflictRepair)}
          />
        )}

        {reviewBlockedByCardId && (
          <button
            type="button"
            className="m8-task-review-blocked"
            data-review-blocked-by={reviewBlockedByCardId}
            title={STRINGS.approvalContext.reviewWaitingForApproval}
            onClick={() => onShowApproval?.(reviewBlockedByCardId)}
          >
            <span className="m8-task-review-blocked-link">{STRINGS.approvalContext.showApproval}</span>
          </button>
        )}

        <div
          className="m8-task-panel-worker"
          data-task-panel-worker="true"
          data-worker-kind={workerMark.kind}
          title={workerMark.tooltip}
        >
          <WorkerMark worker={workerMark} size="sm" />
          <span className="m8-task-panel-worker-label">{STRINGS.task.workerLabel}</span>
          <span className="m8-task-panel-worker-name">{workerMark.label}</span>
        </div>

        <div className="m8-task-panel-branch">
          <code>{workItem.branch}</code>
          {buildsOnDisplay ? (
            <OnTopOfBadge
              buildsOn={buildsOnDisplay}
              onOpenTask={id => cardCallbacks.onOpenTask(id, "thread")}
            />
          ) : (
            <>
              <span aria-hidden="true">→</span>
              <code>{workItem.targetBranch}</code>
            </>
          )}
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
          {effectiveMode && (
            <span
              className="m8-task-panel-mode"
              data-effective-mode-id={effectiveMode.id}
              data-effective-mode-autonomy={effectiveMode.autonomy}
              title={formatWorkItemEffectiveModeTitle(effectiveMode)}
            >
              <span className="m8-task-panel-mode-label">{STRINGS.task.effectiveModeLabel}</span>
              <span className="m8-task-panel-mode-value">{effectiveMode.label}</span>
            </span>
          )}
        </div>

        <ReviewVerdictLine
          verdict={workItem.reviewVerdict}
          reworkCount={workItem.reworkCount}
        />

        <AcceptanceEvidence acceptance={workItem.acceptance} checking={isCheckingAcceptance(workItem)} />

        {(actions.canContinue || actions.canRebaseRetest || actions.canCancel || actions.canDiscard) && (
          <div className="m8-task-panel-actions" data-task-actions-bar="true">
            <div className="m8-task-panel-primary-actions">
              {actions.canContinue && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary m8-task-continue-btn"
                  data-action="continue-task"
                  disabled={disconnected || actionBusy || continueBusy}
                  onClick={() => void handleContinueTask()}
                >
                  {continueBusy ? STRINGS.task.actions.continuing : STRINGS.task.actions.continue}
                </button>
              )}
              {actions.canRebaseRetest && actions.rebaseCandidateSha && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  disabled={actionBusy || continueBusy}
                  onClick={() =>
                    void runTaskAction(() => onRebaseRetest(workItem.id, actions.rebaseCandidateSha!))
                  }
                >
                  {actionBusy ? STRINGS.task.actions.rebasing : STRINGS.task.actions.rebaseRetest}
                </button>
              )}
            </div>
            {(actions.canCancel || actions.canDiscard) && (
              <div className="m8-task-panel-destructive-actions" data-destructive-actions="true">
                {actions.canCancel && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-subtle"
                    disabled={actionBusy || continueBusy}
                    onClick={() => void runTaskAction(() => onCancel(workItem.id))}
                  >
                    {actionBusy ? STRINGS.task.actions.cancelling : STRINGS.task.actions.cancel}
                  </button>
                )}
                {actions.canDiscard && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-subtle"
                    disabled={actionBusy || continueBusy}
                    aria-expanded={activeDiscardConfirm !== null}
                    onClick={() => setPendingDiscardConfirm(createDiscardConfirmation(workItem, workItems))}
                  >
                    {actionBusy ? STRINGS.task.actions.discarding : STRINGS.task.actions.discard}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {activeDiscardConfirm && (
          <div
            className="m8-confirm-box m8-discard-confirm-box"
            role="alertdialog"
            data-discard-confirm="true"
            aria-label={STRINGS.task.discardConfirmTitle(activeDiscardConfirm.taskNumber)}
          >
            <strong>{STRINGS.task.discardConfirmTitle(activeDiscardConfirm.taskNumber)}</strong>
            <p>{STRINGS.task.discardConfirmBody(activeDiscardConfirm.dependentTaskNumbers)}</p>
            <div className="m8-card-actions">
              <button
                type="button"
                className="btn btn-sm m8-btn-danger-solid"
                data-action="confirm-discard"
                disabled={actionBusy}
                onClick={() =>
                  void runTaskAction(async () => {
                    await onDiscard(activeDiscardConfirm.workItemId);
                    setPendingDiscardConfirm(null);
                  })
                }
              >
                {actionBusy ? STRINGS.task.actions.discarding : STRINGS.task.discardConfirmProceed}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                data-action="cancel-discard"
                disabled={actionBusy}
                onClick={() => setPendingDiscardConfirm(null)}
              >
                {STRINGS.task.discardConfirmCancel}
              </button>
            </div>
          </div>
        )}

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
          <span>{actionError ?? detailError}</span>
          {actionError && messageErrorCanRetry && messageDraft.trim() && (
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={actionBusy}
              onClick={() => void submitMessage(false)}
            >
              {STRINGS.conversation.retrySend}
            </button>
          )}
        </div>
      )}

      <div
        ref={panelBodyRef}
        className="m8-task-panel-body"
        onScroll={handlePanelBodyScroll}
      >
        {activeTab === "thread" && (
          <div ref={threadRootRef} className="m8-task-thread">
            <div className="m8-task-brief-card" data-brief-folded={briefFolded ? "true" : "false"}>
              <div className="m8-task-brief-head">
                <div className="m8-section-mini-label">
                  {taskMessages.length > 0
                    ? STRINGS.task.firstBriefHeading
                    : STRINGS.task.briefHeading}
                </div>
                {workItem.brief.trim().length > 0 && (
                  <div className="m8-task-brief-head-actions">
                    <CopyMarkdownButton text={workItem.brief} />
                  </div>
                )}
              </div>
              <div
                className={`m8-task-brief-text ${briefFolded ? "is-folded" : ""}`}
                data-brief-folded={briefFolded ? "true" : "false"}
              >
                <MarkdownText text={workItem.brief} showCopy={false} />
              </div>
              {briefFoldable && (
                <button
                  type="button"
                  className="m8-task-brief-toggle"
                  data-action="toggle-brief"
                  aria-expanded={!briefFolded}
                  onClick={() => {
                    setBriefExpanded(prev => {
                      const next = !prev;
                      if (next) {
                        threadScrollStateRef.current = {
                          ...threadScrollStateRef.current,
                          stickToBottom: false,
                        };
                      }
                      return next;
                    });
                  }}
                >
                  {briefFolded ? STRINGS.task.briefExpand : STRINGS.task.briefCollapse}
                </button>
              )}
              {workItem.state === "waiting" && (
                <div
                  className="m8-task-wait-box"
                  data-wait-reason={workItem.wait.reason}
                  data-blocked={dependencyBlocker ? "true" : undefined}
                >
                  {dependencyBlocker ? (
                    <>
                      <strong>{STRINGS.task.blockedHeading}:</strong>{" "}
                      {formatBlockedDependencyDetail(dependencyBlocker)}
                    </>
                  ) : workItem.wait.reason === "dependency" && workItem.wait.dependency ? (
                    <>
                      <strong>{STRINGS.task.waitHeading}:</strong>{" "}
                      {formatDependencyWait(workItem.wait.dependency)}
                    </>
                  ) : (
                    <>
                      <strong>{STRINGS.task.waitHeading}:</strong> {stripControlCodes(workItem.wait.detail)}
                    </>
                  )}
                </div>
              )}
              {activeConflictMarkers && (
                <div className="m8-task-conflict-box" data-task-conflict-markers="true">
                  <ConflictMarkersEvidence
                    summary={activeConflictMarkers.summary}
                    detail={activeConflictMarkers.detail}
                  />
                </div>
              )}
              {workItem.detail && !activeConflictMarkers && !activeMergeRefusal && !activeMergeRebuild && !workItem.pendingMerge && (
                <div className="muted-note">
                  {localizeDraftServerMessage(stripControlCodes(workItem.detail), uiLocale)}
                </div>
              )}
            </div>

            {detailLoading && !detail && <p className="muted-note">{STRINGS.task.threadLoading}</p>}

            {mergedThreadEntries.length > 0 && (
              <div
                className="m8-task-worker-stream"
                data-task-thread-entries={mergedThreadEntries.length}
              >
                {mergedThreadEntries.map(entry => {
                  if (entry.kind === "message") {
                    const msg = entry.message;
                    const command = longCommandOf(msg.text);
                    return (
                      <div
                        key={entry.key}
                        className="m8-task-msg"
                        data-task-message={msg.id}
                        data-delivery={msg.delivery}
                      >
                        <div className="m8-msg-header">
                          <span className="msg-label">
                            {msg.source === "user"
                              ? STRINGS.conversation.youLabel
                              : STRINGS.conversation.coordinatorLabel}
                          </span>
                          <span className="meta-pill" data-delivery={msg.delivery}>
                            {STRINGS.cards.deliveryLabels[msg.delivery]}
                          </span>
                          {msg.source === "coordinator" && msg.text.trim().length > 0 && (
                            <div className="m8-msg-header-actions">
                              <CopyMarkdownButton text={msg.text} />
                            </div>
                          )}
                        </div>
                        <div className="msg-text">
                          {command !== null ? (
                            <CollapsibleCommand commandText={command} />
                          ) : msg.source === "coordinator" ? (
                            <MarkdownText text={msg.text} showCopy={false} />
                          ) : (
                            <UserMessageText text={msg.text} />
                          )}
                        </div>
                      </div>
                    );
                  }
                  if (entry.kind === "card") {
                    const cardEntry = entry.entry;
                    return (
                      <ConversationCardView
                        key={entry.key}
                        entry={cardEntry}
                        taskOutcomes={taskOutcomes}
                        showAcceptance={cardEntry.card.kind !== "task_ready" ||
                          cardEntry.card.candidate.candidateSha !== workItem.candidateSha}
                        workItemsById={workItemsById}
                        taskDetailsByWorkItemId={taskDetailsByWorkItemId}
                        cardSuperseding={cardSuperseding}
                        openTaskId={workItem.id}
                        boardScene={boardScene}
                        mergeBlockedByCommitEdit={mergeBlockedByCommitEdit}
                        callbacks={cardCallbacks}
                      />
                    );
                  }
                  return (
                    <WorkerTimelineItem
                      key={entry.key}
                      item={entry.item}
                      disconnected={disconnected}
                    />
                  );
                })}
              </div>
            )}

            {mergedThreadEntries.length === 0 && !detailLoading && (
              <p className="muted-note">{STRINGS.task.threadEmpty}</p>
            )}
          </div>
        )}

        {activeTab === "diff" && (
          <div
            className="m8-task-diff"
            data-diff-panel="true"
            data-active-diff-scope={activeDiffScope}
          >
            {activeDiffScope === "task" && detail?.unfinished && (
              <div className="m8-diff-unfinished-banner" data-diff-unfinished="true" role="status">
                <span>{STRINGS.task.diff.unfinishedNotice}</span>
              </div>
            )}
            {activeDiffScope === "task" && detail?.diffTruncated && (
              <div className="m8-diff-truncated-note" data-diff-truncated="true">
                {STRINGS.task.diff.truncatedNotice}
              </div>
            )}
            {hasLineDiff && detail?.lineDiff && (
              <div
                className="m8-diff-scope-bar"
                role="group"
                aria-label={STRINGS.chain.diffScope.label}
                data-diff-scope-bar="true"
              >
                <div className="m8-diff-scope-tabs">
                  <button
                    type="button"
                    className={`btn btn-xs ${activeDiffScope === "task" ? "btn-primary" : "btn-subtle"}`}
                    data-diff-scope="task"
                    aria-pressed={activeDiffScope === "task"}
                    onClick={() => setDiffScope("task")}
                  >
                    {STRINGS.chain.diffScope.thisTask}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-xs ${activeDiffScope === "line" ? "btn-primary" : "btn-subtle"}`}
                    data-diff-scope="line"
                    aria-pressed={activeDiffScope === "line"}
                    onClick={() => setDiffScope("line")}
                  >
                    {STRINGS.chain.diffScope.wholeLine}
                  </button>
                </div>
                <p className="m8-diff-scope-caption" data-diff-scope-caption="true">
                  {activeDiffScope === "line"
                    ? STRINGS.chain.diffScope.showingWholeLine(
                        workItem.number,
                        workItem.targetBranch || "main",
                        formatShortSha(detail.lineDiff.baseSha),
                      )
                    : buildsOnDisplay || workItem.buildsOn
                      ? STRINGS.chain.diffScope.showingTaskOnTopOf(
                          workItem.number,
                          (buildsOnDisplay ?? workItem.buildsOn)!.taskNumber,
                        )
                      : STRINGS.chain.diffScope.showingTaskAlone(workItem.number)}
                </p>
              </div>
            )}
            {parsedDiff.files.length === 0 ? (
              <>
                {workItem.diffStat && (
                  <div className="m8-task-section">
                    <div className="m8-section-mini-label">{STRINGS.task.diffStatHeading}</div>
                    <pre className="m8-diffstat-box">{formatDiffStat(workItem.diffStat)}</pre>
                  </div>
                )}
                <p className="muted-note" data-diff-empty="true">
                  {STRINGS.task.diffEmpty}
                </p>
              </>
            ) : (
              <>
                <div className="m8-diff-files-card" data-diff-file-list="true">
                  <div className="m8-diff-files-head">
                    <span className="m8-section-mini-label">
                      {STRINGS.task.diff.filesHeading(parsedDiff.files.length)}
                    </span>
                    <span className="m8-diff-counts" data-diff-total-counts="true">
                      <span className="m8-diff-count-add">+{parsedDiff.totalAdditions}</span>
                      <span className="m8-diff-count-del">-{parsedDiff.totalDeletions}</span>
                    </span>
                  </div>
                  <ul className="m8-diff-file-list">
                    {parsedDiff.files.map(file => {
                      const statusLabel = diffStatusLabel(file.status);
                      return (
                        <li key={file.path} className="m8-diff-file-list-item">
                          <button
                            type="button"
                            className={`m8-diff-file-jump ${highlightedDiffFilePath === file.path ? "is-active" : ""}`}
                            data-diff-file-jump={file.path}
                            data-file-status={file.status}
                            data-fold-reason={file.foldReason ?? undefined}
                            aria-label={STRINGS.task.diff.jumpToFile(file.path)}
                            onClick={() => handleJumpToDiffFile(file)}
                          >
                            <span className="m8-diff-file-jump-main">
                              <span
                                className="m8-diff-file-path"
                                title={
                                  file.previousPath
                                    ? `${file.previousPath} → ${file.path}`
                                    : file.path
                                }
                              >
                                {file.path}
                              </span>
                              {file.previousPath && (
                                <span className="m8-diff-file-prev">← {file.previousPath}</span>
                              )}
                            </span>
                            <span className="m8-diff-file-jump-meta">
                              {statusLabel && (
                                <span className={`m8-diff-tag is-${file.status}`}>
                                  {statusLabel}
                                </span>
                              )}
                              {file.foldReason && (
                                <span className="m8-diff-tag is-fold">
                                  {diffFoldReasonLabel(file.foldReason)}
                                </span>
                              )}
                              <DiffFileCounts file={file} />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="m8-diff-sections" data-diff-sections="true">
                  {parsedDiff.files.map(file => {
                    const folded = isDiffFileFolded(file, diffFoldOverrides);
                    const statusLabel = diffStatusLabel(file.status);
                    return (
                      <section
                        key={file.path}
                        id={`task-diff-${workItem.id}-${file.id}`}
                        ref={node => {
                          if (node) {
                            diffSectionRefs.current.set(file.path, node);
                          } else {
                            diffSectionRefs.current.delete(file.path);
                          }
                        }}
                        className={`m8-diff-file-section ${folded ? "is-folded" : "is-open"} ${
                          highlightedDiffFilePath === file.path ? "is-highlighted" : ""
                        }`}
                        data-diff-file={file.path}
                        data-file-status={file.status}
                        data-folded={folded ? "true" : "false"}
                        data-fold-reason={file.foldReason ?? undefined}
                        data-binary={file.binary ? "true" : undefined}
                      >
                        <button
                          type="button"
                          className="m8-diff-file-header"
                          aria-expanded={!folded}
                          aria-label={
                            folded
                              ? STRINGS.task.diff.expandFile(file.path)
                              : STRINGS.task.diff.foldFile(file.path)
                          }
                          onClick={() =>
                            setDiffFoldOverrides(prev => toggleDiffFileFold(prev, file))
                          }
                        >
                          <span className="m8-diff-chevron" aria-hidden="true">
                            {folded ? "▸" : "▾"}
                          </span>
                          <span className="m8-diff-file-header-main">
                            <span
                              className="m8-diff-file-path"
                              title={
                                file.previousPath
                                  ? `${file.previousPath} → ${file.path}`
                                  : file.path
                              }
                            >
                              {file.path}
                            </span>
                            {file.previousPath && (
                              <span className="m8-diff-file-prev">← {file.previousPath}</span>
                            )}
                          </span>
                          <span className="m8-diff-file-header-meta">
                            {statusLabel && (
                              <span className={`m8-diff-tag is-${file.status}`}>
                                {statusLabel}
                              </span>
                            )}
                            {file.foldReason && (
                              <span className="m8-diff-tag is-fold">
                                {diffFoldReasonLabel(file.foldReason)}
                              </span>
                            )}
                            <DiffFileCounts file={file} />
                          </span>
                        </button>

                        {!folded && (
                          file.lines.length > 0 ? (
                            <div
                              className="m8-diff-patch"
                              role="region"
                              aria-label={file.path}
                            >
                              {file.modeLines.map((modeLine, idx) => (
                                <div key={`mode-${idx}`} className="m8-diff-line is-meta">
                                  {modeLine}
                                </div>
                              ))}
                              {file.lines.map((line, idx) => (
                                <div key={idx} className={`m8-diff-line is-${line.kind}`}>
                                  {line.text || " "}
                                </div>
                              ))}
                            </div>
                          ) : file.binary ? (
                            <div className="m8-diff-file-note" data-diff-note="binary">
                              {STRINGS.task.diff.binaryNotice}
                            </div>
                          ) : file.status === "renamed" || file.status === "copied" ? (
                            <div className="m8-diff-file-note" data-diff-note="renamed">
                              {STRINGS.task.diff.renamedWithoutChanges}
                            </div>
                          ) : file.modeLines.length > 0 ? (
                            <div
                              className="m8-diff-patch"
                              role="region"
                              aria-label={file.path}
                            >
                              {file.modeLines.map((modeLine, idx) => (
                                <div key={`mode-${idx}`} className="m8-diff-line is-meta">
                                  {modeLine}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="m8-diff-file-note" data-diff-note="empty">
                              {STRINGS.task.diff.emptyFileNotice}
                            </div>
                          )
                        )}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "checks" && (
          <div className="m8-task-checks">
            {activeConflictMarkers && (
              <div className="m8-checks-card m8-task-conflict-card" data-outcome="failed">
                <ConflictMarkersEvidence
                  summary={activeConflictMarkers.summary}
                  detail={activeConflictMarkers.detail}
                />
              </div>
            )}
            {!workItem.checks &&
              !activeConflictMarkers &&
              !buildFalsificationViewModel(workItem.falsification) && (
                <p className="muted-note">{STRINGS.task.checksEmpty}</p>
              )}
            {workItem.checks && (
              <>
                <CheckDetailsCard
                  check={workItem.checks}
                  boundary="confined"
                  isLanded={workItem.state === "landed"}
                  showBoundaryLabel={Boolean(
                    workItem.hostCheckRunning ||
                      matchingHostCheck ||
                      (workItem.checks.outcome === "partial" && !isCleanCheck(workItem.checks)),
                  )}
                  diffFlags={workItemDiffFlags}
                  targetBranch={workItem.targetBranch}
                />

                <FrozenBindingNote
                  rev={candidateFrozenBindingRev(workItem, workItem.candidateSha, boardScene)}
                />

                <FalsificationEvidence
                  falsification={workItem.falsification}
                  isLanded={workItem.state === "landed"}
                  diff={matchingCandidateDiff}
                  diffStat={workItem.diffStat}
                  diffFlags={workItemDiffFlags}
                />

                {workItem.hostCheckRunning ? (
                  <div
                    className="m8-checks-card m8-host-check-card is-running"
                    data-boundary="host"
                    data-host-check-running="true"
                  >
                    <div className="m8-card-meta-row">
                      <HostCheckRunningPill />
                      {workItem.candidateSha && (
                        <code className="board-sha" title={workItem.candidateSha}>
                          {formatShortSha(workItem.candidateSha)}
                        </code>
                      )}
                    </div>
                    <p className="m8-host-check-running-text">
                      {STRINGS.checks.hostCheckRunningDetail(
                        workItem.candidateSha ? formatShortSha(workItem.candidateSha) : "—",
                      )}
                    </p>
                  </div>
                ) : (
                  matchingHostCheck && (
                    <CheckDetailsCard
                      check={matchingHostCheck}
                      boundary="host"
                      note={
                        workItem.state !== "landed" && workItem.checks.outcome === "partial"
                          ? matchingHostCheck.outcome === "passed"
                            ? STRINGS.checks.hostPassedWaivesPartial(
                                formatShortSha(matchingHostCheck.candidateSha),
                              )
                            : STRINGS.checks.hostFailedKeepsPartial
                          : undefined
                      }
                    />
                  )
                )}

                {actions.canRunHostCheck && actions.hostCheckCandidateSha && (
                  <div className="m8-checks-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      disabled={actionBusy}
                      onClick={() => {
                        setPendingLandConfirm(null);
                        const confirm = createHostCheckConfirmation(
                          workItem,
                          actions.hostCheckCandidateSha!,
                          workItemDiffFlags,
                        );
                        setPendingHostCheckConfirm(
                          confirm ? { workItemId: workItem.id, confirmation: confirm } : null,
                        );
                      }}
                    >
                      {STRINGS.checks.runHostCheckButton}
                    </button>
                  </div>
                )}

                {activeHostCheckConfirm && (
                  <HostCheckConfirmationBox
                    confirmation={activeHostCheckConfirm}
                    busy={actionBusy}
                    onOpenDiff={() => onChangeTab("diff")}
                    onConfirm={() =>
                      void runTaskAction(async () => {
                        await runHostCheck(workItem.id, activeHostCheckConfirm.candidateSha);
                        setPendingHostCheckConfirm(null);
                      })
                    }
                    onCancel={() => setPendingHostCheckConfirm(null)}
                  />
                )}
              </>
            )}
            {!workItem.checks && workItem.falsification && (
              <FalsificationEvidence
                falsification={workItem.falsification}
                isLanded={workItem.state === "landed"}
                diff={matchingCandidateDiff}
                diffStat={workItem.diffStat}
                diffFlags={workItemDiffFlags}
              />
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
                  <span className="m8-land-checks-value">
                    <code>{workItem.targetBranch}</code>
                    {workItem.candidateSha && (
                      <code className="board-sha" title={workItem.candidateSha}>
                        {formatShortSha(workItem.candidateSha)}
                      </code>
                    )}
                  </span>
                </div>
                {workItem.checks && (
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.landChecksLabel}</span>
                    <span className="m8-land-checks-value">
                      <CheckStatusPill
                        checks={workItem.checks}
                        targetBranch={workItem.targetBranch}
                      />
                    </span>
                  </div>
                )}
                {(workItem.hostCheckRunning || matchingHostCheck) && (
                  <div className="m8-kv-row">
                    <span>{STRINGS.task.landHostCheckLabel}</span>
                    <span className="m8-land-checks-value">
                      {workItem.hostCheckRunning ? (
                        <HostCheckRunningPill />
                      ) : (
                        matchingHostCheck && <HostCheckStatusPill hostCheck={matchingHostCheck} />
                      )}
                    </span>
                  </div>
                )}
              </div>

              {!workItem.hostCheckRunning && matchingHostCheck && (
                <HostCheckDetailBlock hostCheck={matchingHostCheck} />
              )}

              {(workItem.personInstructionCount ?? 0) > 0 && (
                <div className="m8-person-instructions-row">
                  <button
                    type="button"
                    className="m8-person-instructions-link"
                    data-person-instructions={workItem.personInstructionCount}
                    onClick={() => onChangeTab("thread")}
                  >
                    {STRINGS.cards.personInstructionsCount(workItem.personInstructionCount!)}
                  </button>
                </div>
              )}

              <DiffFlagChips diffFlags={workItemDiffFlags} />

              {workItem.diffStat && (
                <pre className="m8-diffstat-box">{formatDiffStat(workItem.diffStat)}</pre>
              )}

              {workItem.hostCheckRunning && (
                <div
                  className="m8-host-check-running-card"
                  data-boundary="host"
                  data-host-check-running="true"
                >
                  <div className="m8-card-meta-row">
                    <HostCheckRunningPill />
                  </div>
                  <p>{STRINGS.task.landHostCheckRunningNote}</p>
                </div>
              )}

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

              {actions.hostCheckPassedForCandidate &&
                workItem.state === "ready" &&
                workItem.checks.outcome === "partial" && (
                  <div
                    className="m8-host-check-passed-card"
                    data-boundary="host"
                    data-outcome="passed"
                  >
                    <strong>{STRINGS.checks.hostPassedSublabel}</strong>
                    <p>
                      {STRINGS.checks.hostPassedWaivesPartial(formatShortSha(workItem.candidateSha))}
                    </p>
                  </div>
                )}

              {actions.needsPartialChecksConfirm &&
                workItem.state === "ready" &&
                workItem.checks.outcome === "partial" && (
                  <div className="m8-checks-partial-card">
                    <strong>{STRINGS.task.checksPartialTitle}</strong>
                    {workItem.checks.skips ? (
                      !(activeLandConfirm?.kind === "partial" && activeLandConfirm.skips) && (
                        <CheckSkipsEvidence
                          skips={workItem.checks.skips}
                          targetBranch={workItem.targetBranch}
                          compact
                        />
                      )
                    ) : (
                      <p>{STRINGS.task.checksPartialBody(workItem.checks.counts.skipped)}</p>
                    )}
                    {matchingHostCheck && matchingHostCheck.outcome !== "passed" && (
                      <p>{STRINGS.checks.hostFailedKeepsPartial}</p>
                    )}
                    <div className="m8-checks-counts" data-outcome="partial">
                      {formatCheckCounts(workItem.checks.counts)}
                    </div>
                  </div>
                )}

              {!landBusy && !activeMergeRefusal && (
                <MergeFallbackLine
                  fallback={workItem.mergeFallback}
                  item={workItem}
                  inConflictRepair={Boolean(panelConflictRepair)}
                />
              )}

              {workItem.pendingMerge && (
                <WaitingMergeLine
                  taskId={workItem.id}
                  pendingMerge={workItem.pendingMerge}
                  onTakeBack={cardCallbacks.onTakeBackMerge}
                  disabled={disconnected}
                />
              )}

              {!actions.canLand && !workItem.hostCheckRunning && !workItem.pendingMerge && (
                workItem.state === "landing" ? (
                  <>
                    <MergeNote note={resolveWorkItemMergeNote(workItem)} />
                    <div className="m8-land-actions">
                      <button type="button" className="btn btn-primary" disabled>
                        {STRINGS.task.actions.landing}
                      </button>
                    </div>
                  </>
                ) : commitRechecking && !activeMergeRebuild?.cardEntryId ? (
                  <div
                    className="m8-merge-rebuild-notice"
                    role="status"
                    data-commit-rechecking="true"
                  >
                    <strong className="m8-merge-rebuild-label">
                      {STRINGS.task.commit.recheckingTitle}
                    </strong>
                    <p className="m8-merge-rebuild-reason">
                      {STRINGS.task.commit.recheckingBody}
                    </p>
                  </div>
                ) : activeMergeRebuild ? (
                  <MergeRebuildNotice rebuild={activeMergeRebuild} />
                ) : workItem.state === "landed" ? (
                  <p className="muted-note" data-land-merged="true">
                    {STRINGS.cards.landedSummary(workItem.targetBranch || "main")}
                    {workItem.candidateSha ? ` · ${formatShortSha(workItem.candidateSha)}` : ""}
                  </p>
                ) : (
                  <p className="muted-note">{STRINGS.task.landNotReadyNote(workItem.state)}</p>
                )
              )}

              {actions.needsUnreviewedConfirm && (
                <p
                  className="muted-note"
                  data-reviewing-land-note="true"
                  data-review-stopped={reviewStopped ? "true" : undefined}
                >
                  {reviewStopped ? STRINGS.task.landReviewStoppedNote : STRINGS.task.landReviewingNote}
                </p>
              )}

              {unreviewedReady && unreviewedReason && (
                <div className="m8-unreviewed-ready-note" data-ready-unreviewed="true" role="status">
                  <strong>{STRINGS.checks.review.outcomes.not_reviewed}</strong>
                  <span>{unreviewedReason}</span>
                </div>
              )}

              {actions.canLand && actions.landCandidateSha && (
                <>
                  {buildsOnDisplay && (
                    <div className="m8-merge-first-box" data-merge-first={buildsOnDisplay.taskNumber}>
                      <span>{STRINGS.chain.mergeFirstExplain(buildsOnDisplay.taskNumber)}</span>
                      {buildsOnDisplay.workItemId && (
                        <button
                          type="button"
                          className="m8-merge-first-link"
                          onClick={() => cardCallbacks.onOpenTask(buildsOnDisplay.workItemId!, "thread")}
                        >
                          {STRINGS.boardEvidence.taskRef(buildsOnDisplay.taskNumber)}
                        </button>
                      )}
                    </div>
                  )}
                  {mergeBlockedByCommitEdit && (
                    <UnsavedCommitEditNotice onOpenEdit={focusCommitEditor} />
                  )}
                  <MergeNote note={resolveWorkItemMergeNote(workItem)} />
                  <div className="m8-land-actions">
                    <button
                      type="button"
                      className="btn btn-subtle"
                      data-action="open-diff"
                      onClick={() => onChangeTab("diff")}
                    >
                      {STRINGS.legibility.diff}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-ready-unreviewed={unreviewedReady ? "true" : undefined}
                      disabled={
                        actions.mergeFirst !== null ||
                        actionBusy ||
                        lineBusy ||
                        commitSaving ||
                        mergeBlockedByCommitEdit
                      }
                      title={
                        actions.mergeFirst !== null
                          ? STRINGS.chain.mergeFirst(actions.mergeFirst)
                          : mergeBlockedByCommitEdit
                            ? STRINGS.task.commit.unsavedBlocksMerge
                            : undefined
                      }
                      onClick={() => {
                        if (actions.mergeFirst !== null || mergeBlockedByCommitEdit) return;
                        setPendingHostCheckConfirm(null);
                        const initialConfirm = getInitialLandConfirmation(
                          workItem.checks,
                          actions.landCandidateSha!,
                          workItemDiffFlags,
                          workItem.hostCheck,
                          workItem.state,
                          workItem.acceptance,
                          workItem.targetBranch,
                        );
                        if (initialConfirm) {
                          setPendingLandConfirm({
                            workItemId: workItem.id,
                            confirmation: initialConfirm,
                          });
                          return;
                        }
                        void runTaskAction(
                          async () => {
                            const { pendingConfirmation } = await executeLandAttempt({
                              workItemId: workItem.id,
                              candidateSha: actions.landCandidateSha!,
                              checks: workItem.checks,
                              diffFlags: workItemDiffFlags,
                              hostCheck: workItem.hostCheck,
                              liveWorkItem: workItem,
                              onLand,
                            });
                            setPendingLandConfirm(
                              pendingConfirmation
                                ? { workItemId: workItem.id, confirmation: pendingConfirmation }
                                : null,
                            );
                          },
                          { isLand: true },
                        );
                      }}
                    >
                      {landBusy || actionBusy
                        ? STRINGS.task.actions.landing
                        : actions.mergeFirst !== null
                          ? STRINGS.chain.mergeFirst(actions.mergeFirst)
                          : STRINGS.task.actions.land}
                    </button>
                    {enabledMergeLine && landLineFn && (
                      <MergeLineTriggerButton
                        mergeLine={enabledMergeLine}
                        open={openLineCandidates !== null}
                        busy={lineBusy}
                        disabled={disconnected || actionBusy || commitSaving}
                        size="md"
                        onToggle={() => {
                          setLineError(null);
                          setOpenedLineSnapshot(prev =>
                            resolveOpenMergeLineCandidates(prev, enabledMergeLine)
                              ? null
                              : enabledMergeLine.candidates.map(({ workItemId, candidateSha }) => ({
                                  workItemId,
                                  candidateSha,
                                })),
                          );
                        }}
                      />
                    )}
                    {actions.canRunHostCheck && actions.hostCheckCandidateSha && (
                      <button
                        type="button"
                        className="btn btn-subtle"
                        disabled={actionBusy}
                        onClick={() => {
                          setPendingLandConfirm(null);
                          const confirm = createHostCheckConfirmation(
                            workItem,
                            actions.hostCheckCandidateSha!,
                            workItemDiffFlags,
                          );
                          setPendingHostCheckConfirm(
                            confirm ? { workItemId: workItem.id, confirmation: confirm } : null,
                          );
                        }}
                      >
                        {STRINGS.checks.runHostCheckButton}
                      </button>
                    )}
                  </div>
                  {openLineCandidates && (
                    <MergeLinePreviewList
                      candidates={openLineCandidates}
                      busy={lineBusy}
                      disabled={disconnected}
                      blockedNote={lineBlockedByUnsaved ? STRINGS.chain.mergeLineUnsavedBlock : null}
                      error={lineError}
                      onConfirm={() => void handleConfirmMergeLine()}
                      onClose={() => {
                        setOpenedLineSnapshot(null);
                        setLineError(null);
                      }}
                    />
                  )}
                  {disabledMergeLine && <MergeLineDisabledNote mergeLine={disabledMergeLine} />}
                </>
              )}

              {stopResult?.stopped && <MergeLineStopNotice result={stopResult} />}

              <MergeRefusalNotice refusal={activeMergeRefusal} />
              {actions.canLand && <MergeRebuildNotice rebuild={activeMergeRebuild} />}

              {activeHostCheckConfirm && (
                <HostCheckConfirmationBox
                  confirmation={activeHostCheckConfirm}
                  busy={actionBusy}
                  onOpenDiff={() => onChangeTab("diff")}
                  onConfirm={() =>
                    void runTaskAction(async () => {
                      await runHostCheck(workItem.id, activeHostCheckConfirm.candidateSha);
                      setPendingHostCheckConfirm(null);
                    })
                  }
                  onCancel={() => setPendingHostCheckConfirm(null)}
                />
              )}

              {activeLandConfirm && (
                <LandConfirmationBox
                  confirmation={activeLandConfirm}
                  busy={actionBusy}
                  onConfirm={() =>
                    void runTaskAction(
                      async () => {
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
                      },
                      { isLand: true },
                    )
                  }
                  onCancel={() => setPendingLandConfirm(null)}
                />
              )}
            </div>

            {(commitPreview || showCommitEditor) && (
              <div
                className="m8-commit-preview-card"
                data-commit-preview={commitPreview?.kind ?? "editing"}
              >
                <div className="m8-commit-preview-head">
                  <div className="m8-commit-preview-title">
                    <span className="m8-section-mini-label">
                      {commitPreview?.kind === "legacy"
                        ? STRINGS.task.commit.legacyHeading
                        : STRINGS.task.commit.heading}
                    </span>
                    {commitPreview?.kind === "single" && (
                      <span className="m8-commit-count-pill" data-commit-count="1">
                        {commitPreview.countLabel}
                      </span>
                    )}
                    {commitPreview?.kind === "legacy" && commitPreview.commits.length > 0 && (
                      <span className="m8-commit-count-pill" data-commit-count={commitPreview.commits.length}>
                        {STRINGS.task.commit.legacyCount(commitPreview.commits.length)}
                      </span>
                    )}
                    <span className="m8-commit-target-note">
                      {workItem.state === "landed"
                        ? STRINGS.task.commit.addedToTarget(workItem.targetBranch || "main")
                        : STRINGS.task.commit.onTarget(workItem.targetBranch || "main")}
                    </span>
                  </div>
                  {commitPreview?.kind === "single" && commitPreview.canEdit && !showCommitEditor && (
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      data-action="edit-commit-message"
                      disabled={actionBusy}
                      onClick={() => {
                        setCommitError(null);
                        setCommitDraft(createCommitMessageDraft(workItem.commit!));
                      }}
                    >
                      {STRINGS.task.commit.editButton}
                    </button>
                  )}
                </div>

                {showCommitEditor && commitDraft ? (
                  <div ref={commitEditorRef} className="m8-commit-editor" data-commit-editor="true">
                    <label className="m8-commit-field">
                      <span className="m8-commit-field-label">{STRINGS.task.commit.subjectLabel}</span>
                      <input
                        ref={commitSubjectRef}
                        type="text"
                        className="m8-commit-subject-input"
                        data-commit-input="subject"
                        value={commitDraft.subject}
                        disabled={commitSaving}
                        placeholder={STRINGS.task.commit.subjectPlaceholder}
                        aria-invalid={commitError?.subjectError ? "true" : undefined}
                        onChange={event => {
                          setCommitDraft({ ...commitDraft, subject: event.target.value });
                          if (commitError?.subjectError) {
                            setCommitError({ ...commitError, subjectError: null });
                          }
                        }}
                      />
                      {commitError?.subjectError && (
                        <span className="m8-commit-field-error" role="alert" data-commit-error="subject">
                          {commitError.subjectError}
                        </span>
                      )}
                    </label>

                    <label className="m8-commit-field">
                      <span className="m8-commit-field-label">{STRINGS.task.commit.bodyLabel}</span>
                      <textarea
                        className="m8-commit-body-input"
                        data-commit-input="body"
                        rows={4}
                        value={commitDraft.body}
                        disabled={commitSaving}
                        placeholder={STRINGS.task.commit.bodyPlaceholder}
                        aria-invalid={commitError?.bodyError ? "true" : undefined}
                        onChange={event => {
                          setCommitDraft({ ...commitDraft, body: event.target.value });
                          if (commitError?.bodyError) {
                            setCommitError({ ...commitError, bodyError: null });
                          }
                        }}
                      />
                      {commitError?.bodyError && (
                        <span className="m8-commit-field-error" role="alert" data-commit-error="body">
                          {commitError.bodyError}
                        </span>
                      )}
                    </label>

                    <p className="m8-commit-recheck-note" data-commit-save-notice="true">
                      {STRINGS.task.commit.saveRecheckNotice}
                    </p>

                    {commitError?.formError && (
                      <div className="inline-error m8-commit-form-error" role="alert" data-commit-error="form">
                        {commitError.formError}
                      </div>
                    )}

                    <div className="m8-commit-editor-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        data-action="save-commit-message"
                        disabled={commitSaving || !canEditCommit || !commitDirty}
                        onClick={() => void submitCommitMessage()}
                      >
                        {commitSaving
                          ? STRINGS.task.commit.savingButton
                          : STRINGS.task.commit.saveButton}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-subtle"
                        data-action="cancel-commit-message"
                        disabled={commitSaving}
                        onClick={() => {
                          setCommitDraft(null);
                          setCommitError(null);
                        }}
                      >
                        {STRINGS.task.commit.cancelEditButton}
                      </button>
                    </div>
                  </div>
                ) : commitPreview?.kind === "single" ? (
                  <div className="m8-commit-message-view">
                    <p className="m8-commit-subject" data-commit-subject="true">
                      {commitPreview.subject}
                    </p>
                    {commitPreview.body && (
                      <pre className="m8-commit-body" data-commit-body="true">
                        {commitPreview.body}
                      </pre>
                    )}
                  </div>
                ) : commitPreview?.kind === "legacy" ? (
                  <div className="m8-commit-legacy" data-commit-legacy="true">
                    {commitPreview.loading ? (
                      <p className="muted-note">{STRINGS.task.commit.legacyLoading}</p>
                    ) : commitPreview.commits.length > 0 ? (
                      <ul className="m8-commit-legacy-list">
                        {commitPreview.commits.map(entry => (
                          <li key={entry.sha} className="m8-commit-legacy-item">
                            <code className="board-sha" title={entry.sha}>
                              {entry.shortSha}
                            </code>
                            <span className="m8-commit-legacy-subject">{entry.subject}</span>
                            <span className="m8-commit-legacy-author">{entry.authorText}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted-note">{STRINGS.task.commit.legacyEmpty}</p>
                    )}
                    {commitPreview.boardChanged && (
                      <p className="m8-commit-notice" data-commit-notice="legacy-board">
                        {STRINGS.task.commit.legacyBoardChangedNotice}
                      </p>
                    )}
                  </div>
                ) : null}

                {commitPreview?.kind === "single" && (
                  <>
                    <div className="m8-commit-meta">
                      <div className="m8-kv-row">
                        <span>{STRINGS.task.commit.authorLabel}</span>
                        <span className="m8-commit-author" data-commit-author="true">
                          {commitPreview.authorText}
                        </span>
                      </div>
                      {commitPreview.committerText && (
                        <div className="m8-kv-row">
                          <span>{STRINGS.task.commit.committerLabel}</span>
                          <span className="m8-commit-committer" data-commit-committer="true">
                            {commitPreview.committerText}
                          </span>
                        </div>
                      )}
                      {workItem.candidateSha && (
                        <div className="m8-kv-row">
                          <span>{STRINGS.task.landCandidateSha}</span>
                          <code className="m8-full-sha">{workItem.candidateSha}</code>
                        </div>
                      )}
                    </div>

                    {commitPreview.identityFallback && (
                      <p className="m8-commit-notice is-warning" data-commit-notice="identity-fallback">
                        {STRINGS.task.commit.identityFallbackNotice}
                      </p>
                    )}

                    {commitPreview.signingRequested && (
                      <p className="m8-commit-notice is-warning" data-commit-notice="signing-requested">
                        {STRINGS.task.commit.signingRequestedNotice}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {!(commitPreview?.kind === "single") && workItem.candidateSha && (
              <div className="m8-land-summary-card m8-land-details-card">
                <div className="m8-kv-row">
                  <span>{STRINGS.task.landCandidateSha}</span>
                  <code className="m8-full-sha">{workItem.candidateSha}</code>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {activeTab === "thread" && actions.canMessage && (
        <footer className="m8-task-panel-footer">
          {yesNudge && hasPendingApprovalCard && (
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
            <div className="m8-ready-followup-note">
              {workItem.state === "reviewing"
                ? STRINGS.task.reviewingFollowupNote
                : STRINGS.task.readyFollowupNote}
            </div>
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
