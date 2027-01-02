import type { BoardM8Intent } from "@ygg/protocol";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import type {
  AgentChoice,
  ProjectConversation,
  BoardIntent,
  BoardSampleScene,
  BoardScene,
  ConversationEntry,
  PendingDecisionEntry,
  Profile,
  ProfileCheckResult,
  Project,
  PublicProfile,
  SampleStatus,
  StopCoordinatorTurnResponse,
  WorkItem,
} from "@ygg/protocol";
import type { ApiClient } from "../api/client.js";
import { STRINGS, getStrings } from "../i18n/strings.js";
import type { ModelNameCache } from "../state/agent-settings.js";
import { toggleBoardFilter, type BoardFilterKey } from "../state/board-filters.js";
import { canEditCommitMessage, resolveReadyCommitSubject } from "../state/commit-message.js";
import { CLOCK_TICK_FINISHED_MS, formatLocalizedDateTime } from "../state/m8-legibility.js";
import { isReviewStopped } from "../state/m8-checks.js";
import { getActiveMergeRebuild, getActiveMergeRefusal } from "../state/m8-tasks.js";
import {
  BOARD_REFETCH_DEBOUNCE_MS,
  BOARD_TWIG_STROKE_WIDTH_PX,
  buildBoardHeaderViewModel,
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildEdgeViewModels,
  buildEmptyBoardM8,
  buildFeatureNodeViewModels,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  buildTrunkNodeViewModel,
  buildTrunkSentence,
  computeHighlightedPath,
  computeSampleRowBandPx,
  computeSampleTooltipPosition,
  computeTreeTabIndices,
  createDebouncedBoardRefetcher,
  dispatchBoardIntent,
  executeBoardSampleVerify,
  formatShortSha,
  getRevealedSampleFeatureIds,
  getSelectedTreeNode,
  getStatusVisual,
  getTreeNodeActivationIntent,
  initialBoardNav,
  isBoardHeaderCompact,
  isDraftingScene,
  isTreeList,
  layoutBoardScene,
  mergeBoardViewportMeasurement,
  moveTreeFocus,
  moveTreeListFocus,
  readBoardViewportMeasurement,
  reconcileTreeFocus,
  reconcileTreeListFocus,
  reduceBoardNav,
  resolveBoardLayoutInput,
  resolveSampleMetadata,
  resolveTooltipSampleTarget,
  sameTreeNode,
  sampleNodeKey,
  sceneForDraft,
  treeNodeKey,
  type BoardAnchorSelection,
  type BoardIntentContext,
  type BoardLens,
  type BoardNavState,
  type BoardSlot,
  type BoardViewportMeasurement,
  type BranchRailViewModel,
  type CachedBoardProjectState,
  type L0RailViewModel,
  type L1RailViewModel,
  type L2RailViewModel,
  type LayerVisual,
  type PositionedTrunkNode,
  type TreeArrowKey,
  createBoardSceneSyncController,
  dispatchBoardM8Intent,
  formatMergedTimeDisplay,
  localizeBoardDisabledReason,
  type BoardM8IntentHandlers,
  type BoardSceneM8State,
  type TreeNodeId,
  type TrunkNodeViewModel,
} from "../state/board.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import type { SessionViewModel } from "../state/viewModels.js";
import type { BoardSignal } from "../state/workspace.js";
import type { BoardViewMode } from "../state/preferences.js";
import {
  BOARD_DRAFT_REQUEST_KEY,
  buildBoardPublication,
  buildBoardShareAction,
  branchSubtitleLines,
  buildCheckHealthView,
  buildProjectUnlinkedTestsView,
  buildUnboundTestsView,
  createBoardSyncController,
  focusIfLost,
  featureUnboundTests,
  IDLE_BOARD_SYNC,
  resolveBoardDraftButtonState,
  type BoardDraftButtonState,
  type BoardFact,
  type BoardSyncActionState,
  type CoordinatorRequestStore,
  type UnboundTestsView,
} from "../state/board-truth.js";
import { BoardGraph } from "./BoardGraph.js";
import {
  BoardHealthBadge,
  BoardPublicationBadge,
  BoardShareMenu,
  CheckHealthNotice,
  DecisionSummary,
  FrozenBindingNote,
  MergedTasksLine,
  ProjectProblems,
  UnboundTests,
  UnmappedFiles,
  type CoordinatorAsk,
  type L0Truth,
} from "./BoardTruth.js";
import { BoardRelationRail } from "./BoardRelationRail.js";
import { CoordinatorNotice } from "./CoordinatorNotice.js";
import { createRepeatClickGuard } from "../state/repeat-click.js";
import { reviewLimitText } from "../state/review-limit.js";
import {
  formatTaskActivityParts,
  resolveTaskActivitySnapshot,
  type TaskActivityByWorkItem,
} from "../state/task-activity.js";
import { WaitingClockContext } from "./WaitingTime.js";
import { WithoutFeatureSection } from "./BoardWithoutFeature.js";
import {
  CheckedAgainLine,
  splitWaitingReady,
  WaitingMergeLine,
  WaitingMergeSection,
  waitingMergeItems,
  type TakeBackMergeFn,
} from "./PendingMerge.js";
import { isCheckedAgain } from "../state/pending-merge.js";
import {
  groupReadyEntriesIntoLines,
  isTopOfReadyLine,
  type LandLineFn,
} from "../state/merge-line.js";
import { resolveBoardReadyMergeNote } from "../state/merge-note.js";
import {
  buildCoordinatorTrouble,
  heldMessageIds,
  queuedCoordinatorMessageIds,
  type CoordinatorStartStore,
} from "../state/coordinator-trouble.js";
import { localizeServerMessage } from "../state/server-messages.js";
import { ConfirmChangedCoordinator } from "./ConfirmChangedCoordinator.js";
import { LiveConversationLiveBar } from "./PendingDecisionsTray.js";
import {
  describeCoordinatorActivity,
  isCoordinatorActivityInLiveBar,
} from "../state/m8-coordinator.js";
import { derivePendingDecisionsFromEntries } from "../state/m8-store.js";
import {
  BoardM8ComingUpSection,
  BoardM8DecisionCard,
  BoardM8InterruptedCard,
  BoardM8ReadyCard,
  BoardM8ReadyLineGroup,
  BoardM8RebuildingCard,
  QuestionShortAnswersContext,
  TaskConfirmationsContext,
  type BoardM8DispatchFn,
  type BoardM8ReadyLineEntry,
} from "./BoardM8Cards.js";
import { buildBoardInterruptedTasks, detectNewlyLandedWorkItemIds } from "../state/board-m8.js";
import {
  questionShortAnswersByCardId,
  taskConfirmationsByCardId,
} from "../state/task-confirmation.js";
import { MergeRebuildNotice } from "./CheckEvidence.js";
import { ConcernIcon, ConcernMarker, SampleDotGlyph, SampleTooltipContent, StatusIcon, StatusTokenBadge, TreeStatusGlyph } from "./BoardNodeContent.js";
import type { TaskPanelTab } from "./ConversationCardView.js";
import { BoardTreeList } from "./BoardTreeList.js";
import { BranchNode, FeatureNode } from "./BoardTreeNodes.js";
import { ConversationComposer } from "./ConversationComposer.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import { MoveFeatureDialog } from "./MoveFeatureDialog.js";
import type { DraftStore } from "../state/draft-store.js";
import { createAnchorChipFromBoard, type ComposerAnchorChip } from "../state/m8-anchors.js";
import {
  executeStopCoordinatorTurn,
  getMaxEntrySeq,
  resolveVisibleStopNotice,
  type ActiveStopNotice,
  type SendConversationMessageFn,
} from "../state/m8-cards.js";
import type { ConnectionStatus } from "../state/reconnect.js";

export { FeatureNode };

type BoardViewProps = {
  api: ApiClient;
  project: Project | null;
  view: BoardViewMode;
  onSetView: (view: BoardViewMode) => void;
  lastSeq: number;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  catalogLoading?: boolean;
  catalogError?: string | null;
  onRefreshCatalog?: () => void;
  effectiveCoordinator?: AgentChoice | null;
  profileChecksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  sessions: readonly SessionViewModel[];
  workItems?: readonly WorkItem[];
  taskActivities?: TaskActivityByWorkItem;
  conversationEntries?: readonly ConversationEntry[];
  /** Open cards, including those older than the loaded conversation. */
  pendingDecisions?: readonly PendingDecisionEntry[];
  boardSignal: BoardSignal | null;
  modalOpen: boolean;
  onOpenAddProject: () => void;
  addProjectBusy?: boolean;
  addProjectBusyLabel?: string | null;
  addProjectError?: string | null;
  onDismissAddProjectError?: () => void;
  onAskAgent: (promptText: string, anchor?: BoardAnchorSelection) => void;
  onJumpToSession: (sessionId: string) => void;
  onOpenTask?: (taskId: string, tab?: TaskPanelTab) => void;
  onShowApproval?: (cardId: string) => void;
  onTakeBackMerge?: TakeBackMergeFn;
  onLandLine?: LandLineFn;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  rightPanelOverride?: ReactNode;
  rightPanelWide?: boolean;
  onDismissRightPanel?: () => void;
  targetAnchor?: { featureId: string; sampleId?: string; nonce: number } | null;
  targetNav?: { nav: BoardNavState; nonce: number } | null;
  onNavChange?: (nav: BoardNavState) => void;
  onSceneLoaded?: (scene: BoardScene | null) => void;
  cachedBoardState?: CachedBoardProjectState | null;
  onBoardCacheChange?: (projectId: string, state: CachedBoardProjectState) => void;
  m8Handlers?: BoardM8IntentHandlers;
  m8RefreshTick?: number;
  disconnected?: boolean;
  coordinatorRequests?: CoordinatorRequestStore;
  coordinatorStarts?: CoordinatorStartStore;
  conversation?: ProjectConversation | null;
  onOpenAgentSettings?: () => void;
  draftStore?: DraftStore;
  composerAnchors?: readonly ComposerAnchorChip[];
  composerFocusNonce?: number;
  connectionStatus?: ConnectionStatus;
  isDemoMode?: boolean;
  onSendMessage?: SendConversationMessageFn;
  onStopCoordinatorTurn?: (turnId: string) => Promise<StopCoordinatorTurnResponse>;
  onMessageTask?: (taskId: string, text: string) => Promise<void>;
  onRemoveAnchor?: (anchor: { featureId: string; sampleId?: string }) => void;
  onOpenConversation?: () => void;
  /** Explicit override for post-Merge updating state (used by tests/SSR). */
  postMergeUpdating?: boolean;
};

type SceneLoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "not_found"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      projectId: string;
      scene: BoardScene;
      m8State: BoardSceneM8State;
      revisionTick: number;
    };

type SampleLoadState =
  | { kind: "idle" }
  | { kind: "loading"; featureId: string; sampleId: string }
  | { kind: "not_found"; featureId: string; sampleId: string; message: string }
  | { kind: "error"; featureId: string; sampleId: string; message: string }
  | { kind: "ready"; sample: BoardSampleScene };

function sampleCountLabel(code: SampleStatus, strings = STRINGS): string {
  return strings.board.counts[code];
}

function LayerTag({ layer }: { layer: LayerVisual }) {
  if (!layer.visibleLabel) return null;
  return (
    <span className="board-layer-tags">
      <span
        className={`board-layer-chip ${layer.code === "verdict" ? "is-highlighted" : ""}`}
        data-layer={layer.code}
        data-layer-rail={layer.railStyle}
      >
        {layer.visibleLabel}
      </span>
    </span>
  );
}

function TrunkNode({
  trunkNode,
  positioned,
  selected,
  highlighted,
  leaderHighlighted,
  tabIndex,
  setNodeRef,
  onDispatchIntent,
  onKeyDown,
  onMouseEnter,
  onMouseLeave,
  onFocus,
}: {
  trunkNode: TrunkNodeViewModel;
  positioned: PositionedTrunkNode;
  selected: boolean;
  highlighted: boolean;
  leaderHighlighted: boolean;
  tabIndex: 0 | -1;
  setNodeRef: (el: HTMLElement | null) => void;
  onDispatchIntent: (intent: BoardIntent) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
}) {
  return (
    <button
      ref={setNodeRef}
      type="button"
      role="treeitem"
      tabIndex={tabIndex}
      aria-label={trunkNode.ariaLabel}
      aria-selected={selected}
      className={[
        "board-tree-trunk",
        selected ? "is-selected" : "",
        highlighted ? "is-path-highlighted" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-board-status={trunkNode.status.token.code}
      data-salience={trunkNode.effectiveSalience}
      disabled={!trunkNode.selectIntent?.enabled}
      title={trunkNode.selectIntent?.disabledReason ?? trunkNode.label}
      style={{
        left: `${positioned.pxRect.left}px`,
        top: `${positioned.pxRect.top}px`,
        width: `${positioned.pxRect.width}px`,
        height: `${positioned.pxRect.height}px`,
      }}
      onClick={() => {
        if (trunkNode.selectIntent) onDispatchIntent(trunkNode.selectIntent);
      }}
      onKeyDown={onKeyDown}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
    >
      <span className="board-tree-status-mark" data-board-status={trunkNode.status.token.code}>
        <TreeStatusGlyph visual={trunkNode.status.dotVisual} />
      </span>
      <span className="board-tree-trunk-name" title={trunkNode.label}>
        {trunkNode.label}
      </span>
      {trunkNode.hasOutgoingEdges && (
        <span
          className={`board-tree-leader ${leaderHighlighted ? "is-path-highlighted" : ""}`}
          data-salience={trunkNode.effectiveSalience}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

const openTaskIntent = (workItemId: string): BoardM8Intent =>
  ({ code: "open_task", params: { workItemId }, enabled: true, disabledReason: null });

export function L0AttentionRail({
  rail,
  truth,
  mutationBusy = false,
  workItemsById,
  taskActivities,
  pendingDecisions,
  conversationEntries,
  onDispatchIntent,
  onDispatchM8,
  onOpenTask,
  onShowApproval,
  onMessageTask,
  disconnected = false,
  connectionStatus,
  onTakeBack,
  onLandLine,
  unsavedCommitTaskIds,
  reviewLimit,
}: {
  reviewLimit?: string | null;
  onOpenTask?: (taskId: string, tab?: TaskPanelTab) => void;
  onShowApproval?: (cardId: string) => void;
  onMessageTask?: (taskId: string, text: string) => Promise<void>;
  disconnected?: boolean;
  connectionStatus?: ConnectionStatus;
  onTakeBack?: TakeBackMergeFn;
  onLandLine?: LandLineFn;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  rail: L0RailViewModel;
  truth?: L0Truth;
  mutationBusy?: boolean;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  taskActivities?: TaskActivityByWorkItem;
  pendingDecisions?: readonly PendingDecisionEntry[];
  conversationEntries?: readonly ConversationEntry[];
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8?: BoardM8DispatchFn;
}) {
  const uiClockNow = useContext(WaitingClockContext);
  const boardStrings = getStrings(rail.boardLocale);
  const dispatchM8: BoardM8DispatchFn =
    onDispatchM8 ??
    (async () => ({ ok: false, error: boardStrings.board.m8.actionFailedFallback }));
  const readyWorkItemIds = new Set(rail.readyToMerge?.items.map(item => item.workItemId) ?? []);
  const readyItems = splitWaitingReady(rail.readyToMerge?.items ?? [], workItemsById);
  const interruptedTasks = useMemo(
    () =>
      buildBoardInterruptedTasks({
        scene: truth?.scene ?? null,
        workItemsById,
        locale: rail.boardLocale,
      }),
    [truth?.scene, workItemsById, rail.boardLocale],
  );
  const withoutFeatureTasks = truth?.scene.m8?.withoutFeature ?? rail.withoutFeature;
  const withoutFeatureIds = new Set(withoutFeatureTasks.map(task => task.workItemId));
  const pendingDecisionWorkItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const decision of truth?.scene.m8?.decisions ?? []) {
      if (decision.task?.workItemId) ids.add(decision.task.workItemId);
    }
    for (const decision of pendingDecisions ?? []) {
      if (decision.card.workItemId) ids.add(decision.card.workItemId);
    }
    return ids;
  }, [truth?.scene.m8?.decisions, pendingDecisions]);
  const waitingMerges = waitingMergeItems(workItemsById, item => !withoutFeatureIds.has(item.id));
  const extraRebuildingItems = workItemsById
    ? [...workItemsById.values()]
        .filter(item => !readyWorkItemIds.has(item.id))
        .map(item => {
          const rebuild = getActiveMergeRebuild(item, conversationEntries);
          return rebuild || isCheckedAgain(item) ? { workItem: item, rebuild } : null;
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .sort((a, b) => a.workItem.number - b.workItem.number)
    : [];
  const hasReadyItems = readyItems.length > 0 || extraRebuildingItems.length > 0;
  const hasEntries =
    rail.attentionEntries.length > 0 || interruptedTasks.length > 0 || hasReadyItems;
  const summarized = Boolean(truth?.scene.m8?.decisionSummary);

  return (
    <div className="board-rail-content" data-rail-level="L0">
      <div className="board-rail-header">
        <h2 className="board-rail-title" tabIndex={-1}>{rail.title}</h2>
      </div>

      <div className="board-rail-scroll">
        {truth?.coordinatorNotice}
        {truth && isDraftingScene(truth.scene) && truth.scene.hud.lastRun && (
          <p className="board-draft-progress" role="status" data-draft-progress="true">
            {boardStrings.board.empty.draftBranchesProgress}
          </p>
        )}
        {truth?.health && (
          <CheckHealthNotice health={truth.health} ask={truth.ask} locale={rail.boardLocale} />
        )}
        {truth && (
          <DecisionSummary
            scene={truth.scene}
            lastRunLine={rail.lastRunLine}
            activeFact={truth.activeFact}
            onSelectFact={truth.onSelectFact}
            locale={rail.boardLocale}
            workItemsById={workItemsById}
          />
        )}
        {truth?.showProjectProblems && (
          <ProjectProblems
            scene={truth.scene}
            onDispatchM8={dispatchM8}
            locale={rail.boardLocale}
            workItemsById={workItemsById}
          />
        )}
        {summarized && !hasEntries ? null : !hasEntries && rail.empty ? (
          <div className="board-rail-empty">
            <p className="board-rail-empty-title">{rail.empty.text}</p>
            <p className="board-rail-empty-meta">{rail.empty.lastRunLine}</p>
          </div>
        ) : (
          <>
            {(rail.attentionEntries.length > 0 || interruptedTasks.length > 0) && (
              <ul className="board-attention-list">
                {interruptedTasks.map(task => (
                  <li key={`interrupted-${task.workItemId}`} className="board-m8-attention-item">
                    <BoardM8InterruptedCard
                      task={task}
                      needsYouTitle={rail.m8Titles?.needsYou}
                      projectWideTitle={rail.m8Titles?.projectWide}
                      boardLocale={rail.boardLocale}
                      showUnscoped={true}
                      disconnected={disconnected}
                      connectionStatus={connectionStatus}
                      mutationBusy={mutationBusy}
                      onDispatchIntent={onDispatchIntent}
                      onDispatchM8={dispatchM8}
                      onContinueTask={onMessageTask}
                    />
                  </li>
                ))}
                {rail.attentionEntries.map((entry, idx) =>
                  entry.kind === "decision" ? (
                    <li key={`decision-${entry.decision.cardId}`} className="board-m8-attention-item">
                      <BoardM8DecisionCard
                        decision={entry.decision}
                        features={entry.features}
                        needsYouTitle={rail.m8Titles?.needsYou}
                        projectWideTitle={rail.m8Titles?.projectWide}
                        coordinatorTitle={rail.m8Titles?.coordinator}
                        boardLocale={rail.boardLocale}
                        showUnscoped={true}
                        mutationBusy={mutationBusy}
                        onDispatchIntent={onDispatchIntent}
                        onDispatchM8={dispatchM8}
                      />
                    </li>
                  ) : entry.kind === "working_task" ? (
                    (() => {
                      const { task } = entry;
                      const liveItem = workItemsById?.get(task.workItemId);
                      const limit = task.stateCode === "reviewing" && !task.blockedBy ? reviewLimit : null;
                      const executing = task.executing && !limit && !disconnected;
                      const activitySnapshot = resolveTaskActivitySnapshot({
                        workItemId: task.workItemId,
                        activities: taskActivities,
                        workItem: liveItem,
                        hasPendingDecision:
                          Boolean(task.blockedBy) || pendingDecisionWorkItemIds.has(task.workItemId),
                        boardWorkerRunning:
                          task.stateCode === "working" && task.executing && !task.blockedBy,
                      });
                      const activityParts = formatTaskActivityParts(activitySnapshot, {
                        nowMs: uiClockNow(),
                        localeOrStrings: rail.boardLocale,
                      });
                      const activity = activityParts?.activity ?? null;
                      const activityLabel = activityParts?.summary ?? null;
                      const featuresLine =
                        task.visibleFeatures.length > 0
                          ? `${task.visibleFeatures.map(f => f.label).join(" · ")}${
                              task.moreFeaturesCount > 0 ? ` +${task.moreFeaturesCount}` : ""
                            }`
                          : null;
                      return (
                        <li
                          key={`working-task-${task.workItemId}`}
                          className="board-working-task-item"
                          data-working-task={task.workItemId}
                        >
                          <button
                            type="button"
                            className="board-attention-link board-working-task-entry"
                            data-attention-code="active"
                            data-executing={executing ? "true" : "false"}
                            disabled={!task.openIntent.enabled}
                            title={task.openIntent.disabledReason ?? `${task.label} · ${task.title}`}
                            onClick={() => void dispatchM8({ intent: task.openIntent })}
                          >
                            <div className="board-working-task-head">
                              <span
                                className="board-attention-tag"
                                data-attention-code="active"
                              >
                                <span
                                  className="board-pulse-dot board-working-task-dot"
                                  data-executing={executing ? "true" : "false"}
                                  aria-hidden="true"
                                />
                                {task.stateText}
                              </span>
                              <span className="board-m8-task-number">#{task.number}</span>
                              <span className="board-working-task-title">{task.title}</span>
                            </div>
                            {activityLabel && (
                              <span
                                className="board-working-task-activity"
                                data-task-activity={activity ?? undefined}
                              >
                                {activityLabel}
                              </span>
                            )}
                            {featuresLine && (
                              <span className="board-working-task-features" data-working-task-features="true">
                                {featuresLine}
                              </span>
                            )}
                          </button>
                          {task.blockedBy?.kind === "coordinator_approval" && (
                            <div className="board-m8-review-blocked-row">
                              <button
                                type="button"
                                className="board-m8-review-blocked"
                                data-review-blocked-by={task.blockedBy.cardId}
                                onClick={() => task.blockedBy && onShowApproval?.(task.blockedBy.cardId)}
                              >
                                <span>{boardStrings.approvalContext.reviewWaitingForApproval}</span>
                                <span className="board-m8-review-blocked-link">
                                  {boardStrings.approvalContext.showApproval}
                                </span>
                              </button>
                            </div>
                          )}
                          {limit && (
                            <div className="board-m8-coming-up-blocker board-m8-review-blocked-row" data-review-limit="true">
                              {limit}
                            </div>
                          )}
                        </li>
                      );
                    })()
                  ) : (
                    <li key={`${entry.item.code}-${idx}`}>
                      <button
                        type="button"
                        className="board-attention-link"
                        data-attention-code={entry.item.code}
                        disabled={!entry.item.intent.enabled}
                        title={entry.item.intent.disabledReason ?? undefined}
                        onClick={() => onDispatchIntent(entry.item.intent)}
                      >
                        <span className="board-attention-tag" data-attention-code={entry.item.code}>
                          {entry.item.code === "acceptance_overridden" ? (
                            <ConcernIcon />
                          ) : entry.item.code === "pending_decision" && rail.m8Titles?.needsYou ? (
                            rail.m8Titles.needsYou
                          ) : (
                            boardStrings.board.attentionTags[entry.item.code] ?? entry.item.code
                          )}
                        </span>
                        <span className="board-attention-text">{entry.item.text}</span>
                      </button>
                    </li>
                  ),
                )}
              </ul>
            )}

            {hasReadyItems && (
              <section
                className="board-rail-section board-m8-ready-section"
                data-board-section="ready-to-merge"
              >
                <h3 className="board-rail-section-title">
                  {rail.readyToMerge?.title ?? boardStrings.board.m8.titles.readyToMerge}
                </h3>
                <div className="board-m8-ready-list">
                  {(() => {
                    const lineScope = workItemsById ? [...workItemsById.values()] : readyItems;
                    const toEntry = (ready: (typeof readyItems)[number]): BoardM8ReadyLineEntry => {
                      const liveItem = workItemsById?.get(ready.workItemId);
                      return {
                        item: ready,
                        liveWorkItem: liveItem,
                        features: ready.features,
                        mergeRefusal: liveItem
                          ? getActiveMergeRefusal(liveItem, conversationEntries, {
                              candidateSha: ready.candidateSha,
                            })
                          : null,
                        mergeRebuild: liveItem
                          ? getActiveMergeRebuild(liveItem, conversationEntries)
                          : null,
                        mergeFallback: liveItem ? liveItem.mergeFallback : ready.mergeFallback,
                        mergeNote: resolveBoardReadyMergeNote(ready, liveItem),
                        isLanding: liveItem?.state === "landing",
                        commitSubject: resolveReadyCommitSubject(liveItem),
                        canEditCommit: Boolean(
                          liveItem && !disconnected && canEditCommitMessage(liveItem),
                        ),
                        mergeBlockedByCommitEdit: Boolean(
                          unsavedCommitTaskIds?.has(ready.workItemId),
                        ),
                        onOpenCommitEdit: onOpenTask
                          ? () => onOpenTask(ready.workItemId, "land")
                          : undefined,
                      };
                    };
                    const grouped = groupReadyEntriesIntoLines(readyItems, ready => {
                      const liveItem = workItemsById?.get(ready.workItemId);
                      return {
                        id: ready.workItemId,
                        number: liveItem?.number ?? ready.number,
                        buildsOnWorkItemId:
                          liveItem?.buildsOn?.workItemId ?? ready.buildsOn?.workItemId,
                        mergeFirst: liveItem?.mergeFirst ?? ready.mergeFirst,
                      };
                    });
                    return grouped.map(group => {
                      if (group.kind === "line") {
                        const entries = group.items.map(toEntry);
                        const topId = group.topItem.workItemId;
                        return (
                          <BoardM8ReadyLineGroup
                            key={`ready-line-${topId}`}
                            entries={entries}
                            allWorkItems={workItemsById ? [...workItemsById.values()] : undefined}
                            isTopOfLine={isTopOfReadyLine(topId, lineScope)}
                            boardLocale={rail.boardLocale}
                            mutationBusy={mutationBusy}
                            unsavedCommitTaskIds={unsavedCommitTaskIds}
                            onLandLine={onLandLine}
                            onDispatchIntent={onDispatchIntent}
                            onDispatchM8={dispatchM8}
                          />
                        );
                      }
                      const entry = toEntry(group.item);
                      return (
                        <BoardM8ReadyCard
                          key={entry.item.workItemId}
                          item={entry.item}
                          liveWorkItem={entry.liveWorkItem}
                          features={entry.features}
                          boardLocale={rail.boardLocale}
                          mutationBusy={mutationBusy}
                          mergeRefusal={entry.mergeRefusal}
                          mergeRebuild={entry.mergeRebuild}
                          mergeFallback={entry.mergeFallback}
                          mergeNote={entry.mergeNote}
                          isLanding={entry.isLanding}
                          isTopOfLine={isTopOfReadyLine(entry.item.workItemId, lineScope)}
                          commitSubject={entry.commitSubject}
                          canEditCommit={entry.canEditCommit}
                          mergeBlockedByCommitEdit={entry.mergeBlockedByCommitEdit}
                          unsavedCommitTaskIds={unsavedCommitTaskIds}
                          onOpenCommitEdit={entry.onOpenCommitEdit}
                          onLandLine={onLandLine}
                          onDispatchIntent={onDispatchIntent}
                          onDispatchM8={dispatchM8}
                        />
                      );
                    });
                  })()}
                  {extraRebuildingItems.map(({ workItem, rebuild }) => (
                    <BoardM8RebuildingCard
                      key={`rebuilding-${workItem.id}`}
                      workItem={workItem}
                      rebuild={rebuild}
                      boardLocale={rail.boardLocale}
                      mutationBusy={mutationBusy}
                      onDispatchIntent={onDispatchIntent}
                      onDispatchM8={dispatchM8}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
        <WaitingMergeSection
          items={waitingMerges}
          onOpenTask={workItemId => void dispatchM8({ intent: openTaskIntent(workItemId) })}
          onTakeBack={onTakeBack}
          disabled={disconnected}
          locale={rail.boardLocale}
        />
        <WithoutFeatureSection
          tasks={withoutFeatureTasks.filter(task => !isCheckedAgain(workItemsById?.get(task.workItemId)))}
          reviewLimit={reviewLimit}
          workItemsById={workItemsById}
          taskActivities={taskActivities}
          pendingDecisionWorkItemIds={pendingDecisionWorkItemIds}
          onTakeBack={onTakeBack}
          disconnected={disconnected}
          locale={rail.boardLocale}
          onDispatchM8={dispatchM8}
          onShowApproval={onShowApproval}
        />
        {truth && (
          <MergedTasksLine
            tasks={truth.scene.m8?.mergedTasks ?? []}
            onDispatchM8={dispatchM8}
            onChoose={truth.onOpenMergedTask}
            locale={rail.boardLocale}
          />
        )}
        {truth?.unbound && <UnboundTests view={truth.unbound} ask={truth.ask} locale={rail.boardLocale} />}
      </div>
    </div>
  );
}

export function BranchRail({
  rail,
  onDispatchIntent,
}: {
  rail: BranchRailViewModel;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  return (
    <div className="board-rail-content" data-rail-level="branch">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          {rail.backIntent && (
            <button
              type="button"
              className="board-back-link"
              disabled={!rail.backIntent.enabled}
              title={localizeBoardDisabledReason(rail.backIntent.disabledReason, uiLocale) ?? undefined}
              onClick={() => onDispatchIntent(rail.backIntent!)}
            >
              {strings.board.backToBoard}
            </button>
          )}
          {rail.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.zoomOutIntent.enabled}
              title={
                localizeBoardDisabledReason(rail.zoomOutIntent.disabledReason, uiLocale) ??
                strings.board.closeBranchPanelHint
              }
              aria-label={strings.board.closeBranchPanel}
              onClick={() => onDispatchIntent(rail.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2 className="board-detail-title">{rail.name}</h2>
          <StatusTokenBadge
            token={rail.status.token}
            label={rail.status.label}
            visual={rail.status.visual}
            locale={uiLocale}
          />
        </div>

        {rail.summary && <p className="board-rail-summary">{rail.summary}</p>}
        {rail.sampleCounts.length > 0 && (
          <div className="board-l1-samples-row">
            <div className="board-card-samples" aria-label="Branch sample counts">
              {rail.sampleCounts.map(item => (
                <span
                  key={item.code}
                  className="board-sample-count"
                  data-board-status={item.code}
                  title={`${item.label ?? sampleCountLabel(item.code, strings)}: ${item.count}`}
                >
                  <StatusIcon visual={item.visual} />
                  {item.count}
                </span>
              ))}
            </div>
          </div>
        )}
        <p className="board-status-sentence">{rail.statusLine}</p>
      </div>

      <div className="board-rail-scroll">
        {rail.leaves.length === 0 ? (
          <p className="muted-note">{strings.board.railEmpty.noBranchFeatures}</p>
        ) : (
          <ul className="board-branch-leaf-list">
            {rail.leaves.map(leaf => (
              <li key={leaf.featureId}>
                <button
                  type="button"
                  className="board-branch-leaf-item"
                  disabled={!leaf.intent.enabled}
                  title={localizeBoardDisabledReason(leaf.intent.disabledReason, uiLocale) ?? undefined}
                  onClick={() => onDispatchIntent(leaf.intent)}
                >
                  <div className="board-branch-leaf-top">
                    <span className="board-branch-leaf-name">{leaf.name}</span>
                    <ConcernMarker concern={leaf.concern} />
                  </div>
                  <div className="board-branch-leaf-status-row" data-feature-line="true">
                    <StatusTokenBadge
                      token={leaf.status.token}
                      label={leaf.status.label}
                      visual={leaf.status.visual}
                      locale={uiLocale}
                      compact
                    />
                    {leaf.tally && (
                      <span className="board-branch-leaf-tally" data-feature-tally="true">
                        · {leaf.tally}
                      </span>
                    )}
                  </div>
                  {leaf.line && <div className="board-branch-leaf-line">{leaf.line}</div>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function L1FeatureRail({
  rail,
  mutationBusy,
  workItemsById,
  taskActivities,
  pendingDecisions,
  conversationEntries,
  onDispatchIntent,
  onDispatchM8,
  onJumpToSession,
  onOpenTask,
  onShowApproval,
  onMessageTask,
  onTakeBack,
  onLandLine,
  unsavedCommitTaskIds,
  disconnected = false,
  connectionStatus,
  scene,
  unbound = null,
  ask,
  reviewLimit,
}: {
  /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
  reviewLimit?: string | null;
  onTakeBack?: TakeBackMergeFn;
  onLandLine?: LandLineFn;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  disconnected?: boolean;
  connectionStatus?: ConnectionStatus;
  scene?: BoardScene | null;
  unbound?: UnboundTestsView | null;
  ask?: CoordinatorAsk;
  rail: L1RailViewModel;
  mutationBusy: boolean;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  taskActivities?: TaskActivityByWorkItem;
  pendingDecisions?: readonly PendingDecisionEntry[];
  conversationEntries?: readonly ConversationEntry[];
  onDispatchIntent: (intent: BoardIntent) => void;
  onDispatchM8?: BoardM8DispatchFn;
  onJumpToSession: (sessionId: string) => void;
  onOpenTask?: (taskId: string, tab?: TaskPanelTab) => void;
  onShowApproval?: (cardId: string) => void;
  onMessageTask?: (taskId: string, text: string) => Promise<void>;
}) {
  const uiClockNow = useContext(WaitingClockContext);
  const [, tickMergedTimes] = useReducer((count: number) => count + 1, 0);
  const hasMergedAt =
    rail.mergedTasks.some(entry => Boolean(entry.task.mergedAt)) ||
    rail.touchedTasks.some(entry => Boolean(entry.task.mergedAt));
  useEffect(() => {
    if (!hasMergedAt) return undefined;
    const timer = setInterval(tickMergedTimes, CLOCK_TICK_FINISHED_MS);
    return () => clearInterval(timer);
  }, [hasMergedAt]);
  const boardStrings = getStrings(rail.boardLocale);
  const dispatchM8: BoardM8DispatchFn =
    onDispatchM8 ??
    (async () => ({ ok: false, error: boardStrings.board.m8.actionFailedFallback }));
  const [showAllBehaviours, setShowAllBehaviours] = useState(false);
  const [showAllSamples, setShowAllSamples] = useState(false);
  const [pathsExpanded, setPathsExpanded] = useState(rail.paths.visibleCount > 0);
  // A waiting merge leaves "Waiting for you". One that rebuilds is already listed under "Working now".
  const waitingForYou = rail.waitingForYou?.items.filter(
    entry => entry.kind !== "ready" || !workItemsById?.get(entry.ready.workItemId)?.pendingMerge,
  ) ?? [];
  const interruptedTasks = useMemo(
    () =>
      buildBoardInterruptedTasks({
        scene: scene ?? null,
        workItemsById,
        featureId: rail.featureId,
        locale: rail.boardLocale,
      }),
    [scene, workItemsById, rail.featureId, rail.boardLocale],
  );
  const workingIds = new Set(rail.workingTasks.map(entry => entry.task.workItemId));
  const pendingDecisionWorkItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const decision of scene?.m8?.decisions ?? []) {
      if (decision.task?.workItemId) ids.add(decision.task.workItemId);
    }
    for (const decision of rail.waitingForYou?.decisions ?? []) {
      if (decision.task?.workItemId) ids.add(decision.task.workItemId);
    }
    for (const decision of pendingDecisions ?? []) {
      if (decision.card.workItemId) ids.add(decision.card.workItemId);
    }
    return ids;
  }, [scene?.m8?.decisions, rail.waitingForYou?.decisions, pendingDecisions]);
  const readyIds = new Set(
    rail.waitingForYou?.items.flatMap(entry => entry.kind === "ready" ? [entry.ready.workItemId] : []) ?? [],
  );
  const waitingMerges = waitingMergeItems(workItemsById, item => readyIds.has(item.id) && !workingIds.has(item.id));

  const visibleBehaviours = showAllBehaviours
    ? rail.behaviours.items
    : rail.behaviours.items.slice(0, rail.behaviours.visibleCount);
  const hiddenBehaviours = rail.behaviours.count - visibleBehaviours.length;

  const visibleSamples = showAllSamples
    ? rail.samples.items
    : rail.samples.items.slice(0, rail.samples.visibleCount);
  const hiddenSamples = rail.samples.count - visibleSamples.length;

  return (
    <div className="board-rail-content" data-rail-level="L1">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          <button
            type="button"
            className="board-back-link"
            disabled={!rail.header.branch.intent.enabled}
            title={rail.header.branch.intent.disabledReason ?? undefined}
            onClick={() => onDispatchIntent(rail.header.branch.intent)}
          >
            ← {rail.header.branch.text}
          </button>
          {rail.header.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.header.zoomOutIntent.enabled}
              title={
                localizeBoardDisabledReason(rail.header.zoomOutIntent.disabledReason, rail.boardLocale) ??
                boardStrings.board.backToBranchHint
              }
              aria-label={boardStrings.board.backToBranch}
              onClick={() => onDispatchIntent(rail.header.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2 className="board-detail-title">{rail.header.title}</h2>
        </div>

        <div className="board-detail-status-row" data-feature-line="true">
          <StatusTokenBadge
            token={rail.header.status.token}
            label={rail.header.status.label}
            visual={rail.header.status.visual}
            locale={rail.boardLocale}
          />
          {rail.header.tally && (
            <span className="board-feature-tally" data-feature-tally="true">
              · {rail.header.tally}
            </span>
          )}
        </div>

        {rail.header.concern && (
          <div className="board-rail-concern">
            <ConcernMarker concern={rail.header.concern} showLabel />
          </div>
        )}

        {rail.header.summary && <p className="board-rail-summary">{rail.header.summary}</p>}

        {(rail.header.sampleCounts.length > 0 || rail.header.primaryReason) && (
          <div className="board-l1-samples-row">
            {rail.header.sampleCounts.length > 0 && (
              <div className="board-card-samples" aria-label="Sample counts">
                {rail.header.sampleCounts.map(item => (
                  <span
                    key={item.code}
                    className="board-sample-count"
                    data-board-status={item.code}
                    title={`${item.label ?? sampleCountLabel(item.code, boardStrings)}: ${item.count}`}
                  >
                    <StatusIcon visual={item.visual} />
                    {item.count}
                  </span>
                ))}
              </div>
            )}
            {rail.header.primaryReason && (
              <span className="board-l1-primary-reason">{rail.header.primaryReason.text}</span>
            )}
          </div>
        )}

        {rail.header.statusSentence ? (
          <p className="board-status-sentence">{rail.header.statusSentence}</p>
        ) : rail.header.status.token.code === "passed_unfalsified" ? (
          <p className="board-truth-note" data-board-note="unverified">
            {boardStrings.boardTruth.unverifiedHint}
          </p>
        ) : null}

        {rail.header.actionControls.length > 0 && (
          <div className="board-rail-actions">
            {rail.header.actionControls.map((control, idx) => (
              <button
                key={`${control.intent.code}-${idx}`}
                type="button"
                className={`btn btn-sm ${
                  control.tone === "primary" ? "btn-primary" : "btn-subtle"
                }`}
                disabled={!control.intent.enabled || mutationBusy}
                title={
                  localizeBoardDisabledReason(control.intent.disabledReason, rail.boardLocale) ??
                  undefined
                }
                onClick={() => onDispatchIntent(control.intent)}
              >
                {control.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="board-rail-scroll">
        {(waitingForYou.length > 0 || interruptedTasks.length > 0) && (
          <section
            className="board-rail-section board-m8-waiting-section"
            data-board-section="waiting-for-you"
          >
            <h3 className="board-rail-section-title">
              {rail.waitingForYou?.title ?? boardStrings.board.m8.titles.waitingForYou}
            </h3>
            <div className="board-m8-waiting-list">
              {interruptedTasks.map(task => (
                <BoardM8InterruptedCard
                  key={`interrupted-${task.workItemId}`}
                  task={task}
                  featurePrefix={rail.waitingForYou?.alsoAffectsTitle ?? boardStrings.board.m8.titles.alsoAffects}
                  needsYouTitle={rail.waitingForYou?.needsYouTitle ?? boardStrings.board.m8.titles.needsYou}
                  boardLocale={rail.boardLocale}
                  disconnected={disconnected}
                  connectionStatus={connectionStatus}
                  mutationBusy={mutationBusy}
                  onDispatchIntent={onDispatchIntent}
                  onDispatchM8={dispatchM8}
                  onContinueTask={onMessageTask}
                />
              ))}
              {(() => {
                const lineScope = workItemsById
                  ? [...workItemsById.values()]
                  : rail.waitingForYou!.ready;
                const readyEntries = waitingForYou.flatMap(entry =>
                  entry.kind === "ready" ? [entry.ready] : [],
                );
                const groupedReady = groupReadyEntriesIntoLines(readyEntries, ready => {
                  const liveItem = workItemsById?.get(ready.workItemId);
                  return {
                    id: ready.workItemId,
                    number: liveItem?.number ?? ready.number,
                    buildsOnWorkItemId:
                      liveItem?.buildsOn?.workItemId ?? ready.buildsOn?.workItemId,
                    mergeFirst: liveItem?.mergeFirst ?? ready.mergeFirst,
                  };
                });
                const lineByFirstId = new Map<
                  string,
                  Extract<(typeof groupedReady)[number], { kind: "line" }>
                >();
                const groupedMemberIds = new Set<string>();
                for (const group of groupedReady) {
                  if (group.kind !== "line") continue;
                  const firstListed = readyEntries.find(r =>
                    group.items.some(member => member.workItemId === r.workItemId),
                  );
                  if (firstListed) {
                    lineByFirstId.set(firstListed.workItemId, group);
                  }
                  for (const member of group.items) {
                    groupedMemberIds.add(member.workItemId);
                  }
                }
                const toEntry = (
                  ready: (typeof readyEntries)[number],
                ): BoardM8ReadyLineEntry => {
                  const liveItem = workItemsById?.get(ready.workItemId);
                  return {
                    item: ready,
                    liveWorkItem: liveItem,
                    features: ready.otherFeatures,
                    featurePrefix: rail.waitingForYou!.alsoAffectsTitle,
                    mergeRefusal: liveItem
                      ? getActiveMergeRefusal(liveItem, conversationEntries, {
                          candidateSha: ready.candidateSha,
                        })
                      : null,
                    mergeRebuild: liveItem
                      ? getActiveMergeRebuild(liveItem, conversationEntries)
                      : null,
                    mergeFallback: liveItem ? liveItem.mergeFallback : ready.mergeFallback,
                    mergeNote: resolveBoardReadyMergeNote(ready, liveItem),
                    isLanding: liveItem?.state === "landing",
                    commitSubject: resolveReadyCommitSubject(liveItem),
                    canEditCommit: Boolean(
                      liveItem && !disconnected && canEditCommitMessage(liveItem),
                    ),
                    mergeBlockedByCommitEdit: Boolean(
                      unsavedCommitTaskIds?.has(ready.workItemId),
                    ),
                    onOpenCommitEdit: onOpenTask
                      ? () => onOpenTask(ready.workItemId, "land")
                      : undefined,
                  };
                };

                return waitingForYou.map(entry => {
                  if (entry.kind === "decision") {
                    return (
                      <BoardM8DecisionCard
                        key={`decision-${entry.decision.cardId}`}
                        decision={entry.decision}
                        features={entry.decision.otherFeatures}
                        featurePrefix={rail.waitingForYou!.alsoAffectsTitle}
                        needsYouTitle={rail.waitingForYou!.needsYouTitle}
                        coordinatorTitle={rail.waitingForYou!.coordinatorTitle}
                        boardLocale={rail.boardLocale}
                        mutationBusy={mutationBusy}
                        onDispatchIntent={onDispatchIntent}
                        onDispatchM8={dispatchM8}
                      />
                    );
                  }
                  const lineGroup = lineByFirstId.get(entry.ready.workItemId);
                  if (lineGroup) {
                    const topId = lineGroup.topItem.workItemId;
                    return (
                      <BoardM8ReadyLineGroup
                        key={`ready-line-${topId}`}
                        entries={lineGroup.items.map(toEntry)}
                        allWorkItems={workItemsById ? [...workItemsById.values()] : undefined}
                        isTopOfLine={isTopOfReadyLine(topId, lineScope)}
                        boardLocale={rail.boardLocale}
                        mutationBusy={mutationBusy}
                        unsavedCommitTaskIds={unsavedCommitTaskIds}
                        onLandLine={onLandLine}
                        onDispatchIntent={onDispatchIntent}
                        onDispatchM8={dispatchM8}
                      />
                    );
                  }
                  if (groupedMemberIds.has(entry.ready.workItemId)) {
                    return null;
                  }
                  const readyEntry = toEntry(entry.ready);
                  return (
                    <BoardM8ReadyCard
                      key={`ready-${readyEntry.item.workItemId}`}
                      item={readyEntry.item}
                      liveWorkItem={readyEntry.liveWorkItem}
                      features={readyEntry.features}
                      featurePrefix={readyEntry.featurePrefix}
                      boardLocale={rail.boardLocale}
                      mutationBusy={mutationBusy}
                      mergeRefusal={readyEntry.mergeRefusal}
                      mergeRebuild={readyEntry.mergeRebuild}
                      mergeFallback={readyEntry.mergeFallback}
                      mergeNote={readyEntry.mergeNote}
                      isLanding={readyEntry.isLanding}
                      isTopOfLine={isTopOfReadyLine(readyEntry.item.workItemId, lineScope)}
                      commitSubject={readyEntry.commitSubject}
                      canEditCommit={readyEntry.canEditCommit}
                      mergeBlockedByCommitEdit={readyEntry.mergeBlockedByCommitEdit}
                      unsavedCommitTaskIds={unsavedCommitTaskIds}
                      onOpenCommitEdit={readyEntry.onOpenCommitEdit}
                      onLandLine={onLandLine}
                      onDispatchIntent={onDispatchIntent}
                      onDispatchM8={dispatchM8}
                    />
                  );
                });
              })()}
            </div>
          </section>
        )}

        <WaitingMergeSection
          items={waitingMerges}
          onOpenTask={workItemId => void dispatchM8({ intent: openTaskIntent(workItemId) })}
          onTakeBack={onTakeBack}
          disabled={disconnected}
          locale={rail.boardLocale}
        />

        {rail.comingUp && (
          <BoardM8ComingUpSection
            comingUp={rail.comingUp}
            alsoAffectsTitle={rail.comingUp.alsoAffectsTitle}
            boardLocale={rail.boardLocale}
            mutationBusy={mutationBusy}
            onDispatchIntent={onDispatchIntent}
            onDispatchM8={dispatchM8}
          />
        )}

        {rail.sinceLastSeen && (
          <section className="board-section" aria-label={rail.titles.sinceLastSeen}>
            <h3 className="board-section-title">{rail.titles.sinceLastSeen}</h3>
            {rail.sinceLastSeen.commits.length > 0 && (
              <ul className="board-commit-list">
                {rail.sinceLastSeen.commits.map(commit => (
                  <li key={commit.sha} className="board-commit-item">
                    <div className="board-commit-row">
                      <code className="board-sha" title={commit.sha}>
                        {formatShortSha(commit.sha)}
                      </code>
                      <span className="board-commit-subject">{commit.subject}</span>
                    </div>
                  </li>
                ))}
                {rail.sinceLastSeen.remainingCommits > 0 && (
                  <li className="muted-note">
                    {boardStrings.board.railControls.moreCommits(
                      rail.sinceLastSeen.remainingCommits,
                    )}
                  </li>
                )}
              </ul>
            )}

            {rail.sinceLastSeen.sampleStatusChanges.length > 0 && (
              <ul className="board-status-changes">
                {rail.sinceLastSeen.sampleStatusChanges.map(change => (
                  <li key={change.sampleId}>
                    <button
                      type="button"
                      className="board-status-change-btn"
                      disabled={!change.intent.enabled}
                      title={change.intent.disabledReason ?? undefined}
                      onClick={() => onDispatchIntent(change.intent)}
                    >
                      <span className="board-status-change-text">{change.text}</span>
                      <span className="board-status-change-pair">
                        <StatusTokenBadge
                          token={change.before}
                          visual={change.beforeVisual}
                          locale={rail.boardLocale}
                          compact
                        />
                        <span aria-hidden="true">→</span>
                        <StatusTokenBadge
                          token={change.now}
                          visual={change.nowVisual}
                          locale={rail.boardLocale}
                          compact
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {(rail.workingTasks.length > 0 || rail.workingNow.length > 0) && (
          <section className="board-section" aria-label={rail.titles.workingNow}>
            <h3 className="board-section-title">{rail.titles.workingNow}</h3>
            <div className="board-working-list">
              {rail.workingTasks.length > 0
                ? rail.workingTasks.map(entry => {
                    const liveItem = workItemsById?.get(entry.task.workItemId);
                    const mergeRebuild = liveItem
                      ? getActiveMergeRebuild(liveItem, conversationEntries)
                      : null;
                    const stoppedReview = isReviewStopped(liveItem) && !entry.blockedBy;
                    const limit = !stoppedReview && liveItem?.state === "reviewing" && !entry.blockedBy ? reviewLimit : null;
                    const executing = entry.executing && !limit && !stoppedReview;
                    const activitySnapshot = resolveTaskActivitySnapshot({
                      workItemId: entry.task.workItemId,
                      activities: taskActivities,
                      workItem: liveItem,
                      hasPendingDecision:
                        Boolean(entry.blockedBy) ||
                        pendingDecisionWorkItemIds.has(entry.task.workItemId),
                      boardWorkerRunning:
                        entry.executing && !entry.blockedBy && !entry.pendingMerge,
                    });
                    const activityParts = formatTaskActivityParts(activitySnapshot, {
                      nowMs: uiClockNow(),
                      localeOrStrings: rail.boardLocale,
                    });
                    const activity = activityParts?.activity ?? null;
                    const activityLabel = activityParts?.summary ?? null;
                    return (
                      <div key={entry.task.workItemId} className="board-m8-working-item">
                        <button
                          type="button"
                          className="board-pulse-link"
                          data-executing={executing ? "true" : "false"}
                          disabled={!entry.task.openIntent.enabled}
                          title={`${entry.task.label} · ${entry.task.title}`}
                          onClick={() => void dispatchM8({ intent: entry.task.openIntent })}
                        >
                          <span
                            className="board-pulse-dot"
                            data-executing={executing ? "true" : "false"}
                            aria-hidden="true"
                          />
                          <span className="board-m8-working-title">{entry.task.title}</span>
                          <span className="board-m8-task-number">{entry.task.label}</span>
                        </button>
                        <div className="board-m8-scope-tags">
                          {entry.declared && (
                            <span className="board-m8-scope-tag" data-scope="declared">
                              {boardStrings.boardStatus.declaredScope}
                            </span>
                          )}
                          {entry.observed && (
                            <span className="board-m8-scope-tag" data-scope="observed">
                              {boardStrings.boardStatus.observedScope}
                            </span>
                          )}
                        </div>
                        {liveItem &&
                          (liveItem.state === "interrupted" || liveItem.state === "failed") &&
                          liveItem.coordinatorHandles && (
                            <div
                              className="board-m8-working-activity"
                              data-coordinator-handles="true"
                            >
                              {boardStrings.task.status.coordinatorHandling}
                            </div>
                          )}
                        {activityLabel && (
                          <div
                            className="board-m8-working-activity"
                            data-task-activity={activity ?? undefined}
                          >
                            {activityLabel}
                          </div>
                        )}
                        {entry.blockedBy?.kind === "coordinator_approval" && (
                          <div className="board-m8-review-blocked-row">
                            <button
                              type="button"
                              className="board-m8-review-blocked"
                              data-review-blocked-by={entry.blockedBy.cardId}
                              onClick={() => entry.blockedBy && onShowApproval?.(entry.blockedBy.cardId)}
                            >
                              <span>{boardStrings.approvalContext.reviewWaitingForApproval}</span>
                              <span className="board-m8-review-blocked-link">
                                {boardStrings.approvalContext.showApproval}
                              </span>
                            </button>
                          </div>
                        )}
                        {stoppedReview && (
                          <div className="board-m8-coming-up-blocker board-m8-review-blocked-row" data-review-stopped="true">
                            {boardStrings.task.reviewStoppedBrief}
                          </div>
                        )}
                        {limit && <div className="board-m8-coming-up-blocker board-m8-review-blocked-row" data-review-limit="true">{limit}</div>}
                        <MergeRebuildNotice rebuild={mergeRebuild} locale={rail.boardLocale} compact />
                        {liveItem?.pendingMerge && (
                          <WaitingMergeLine
                            taskId={liveItem.id}
                            pendingMerge={liveItem.pendingMerge}
                            onTakeBack={onTakeBack}
                            disabled={disconnected}
                            locale={rail.boardLocale}
                          />
                        )}
                        <CheckedAgainLine item={liveItem} locale={rail.boardLocale} />
                      </div>
                    );
                  })
                : rail.workingNow.map(session => (
                    <button
                      key={session.sessionId}
                      type="button"
                      className="board-pulse-link"
                      onClick={() => onJumpToSession(session.sessionId)}
                      title={boardStrings.board.railControls.jumpToSession}
                    >
                      <span className="board-pulse-dot" aria-hidden="true" />
                      <span>{session.title}</span>
                    </button>
                  ))}
            </div>
          </section>
        )}

        {rail.mergedTasks.length > 0 && (
          <section
            className="board-section board-m8-merged-section"
            data-board-section="merged-tasks"
            aria-label={boardStrings.boardStatus.mergedTasks}
          >
            <h3 className="board-section-title">
              {boardStrings.boardStatus.mergedTasks}
            </h3>
            <div className="board-working-list board-merged-task-list">
              {rail.mergedTasks.map(entry => {
                const mergedTime = formatMergedTimeDisplay(
                  entry.task.mergedAt,
                  uiClockNow(),
                  rail.boardLocale,
                );
                return (
                  <button
                    key={entry.task.workItemId}
                    type="button"
                    className="board-pulse-link is-merged"
                    data-work-item-id={entry.task.workItemId}
                    disabled={!entry.task.openIntent.enabled}
                    title={`${entry.task.label} · ${entry.task.title}`}
                    onClick={() => void dispatchM8({ intent: entry.task.openIntent })}
                  >
                    <span className="board-merged-task-row">
                      <span className="board-m8-merged-check" aria-hidden="true">
                        ✓
                      </span>
                      <span className="board-m8-working-title">{entry.task.title}</span>
                      <span className="board-merged-task-meta">
                        <span className="board-m8-task-number">{entry.task.label}</span>
                        {mergedTime && (
                          <time
                            className="board-merged-task-time"
                            dateTime={entry.task.mergedAt}
                            title={mergedTime.exact ?? undefined}
                            data-merged-at={entry.task.mergedAt}
                          >
                            {mergedTime.relative}
                          </time>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {rail.touchedTasks.length > 0 && (
          <section
            className="board-section board-m8-touched-section"
            data-board-section="touched-tasks"
            aria-label={boardStrings.boardStatus.touchedTasks}
          >
            <h3 className="board-section-title">
              {boardStrings.boardStatus.touchedTasks}
            </h3>
            <div className="board-working-list board-merged-task-list">
              {rail.touchedTasks.map(entry => {
                const mergedTime = formatMergedTimeDisplay(
                  entry.task.mergedAt,
                  uiClockNow(),
                  rail.boardLocale,
                );
                return (
                  <button
                    key={entry.task.workItemId}
                    type="button"
                    className="board-pulse-link is-touched"
                    data-work-item-id={entry.task.workItemId}
                    disabled={!entry.task.openIntent.enabled}
                    title={`${entry.task.label} · ${entry.task.title}`}
                    onClick={() => void dispatchM8({ intent: entry.task.openIntent })}
                  >
                    <span className="board-merged-task-row">
                      <span className="board-m8-working-title">{entry.task.title}</span>
                      <span className="board-merged-task-meta">
                        <span className="board-m8-task-number">{entry.task.label}</span>
                        {mergedTime && (
                          <time
                            className="board-merged-task-time"
                            dateTime={entry.task.mergedAt}
                            title={mergedTime.exact ?? undefined}
                            data-merged-at={entry.task.mergedAt}
                          >
                            {mergedTime.relative}
                          </time>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {unbound && (
          <UnboundTests key={unbound.requestKey} view={unbound} ask={ask} locale={rail.boardLocale} />
        )}

        <BoardRelationRail rail={rail} onDispatchIntent={onDispatchIntent} />

        <section className="board-section" aria-label={rail.titles.behaviours}>
          <h3 className="board-section-title">
            {rail.titles.behaviours} ({rail.behaviours.count})
          </h3>
          {rail.behaviours.count === 0 ? (
            <p className="muted-note">{boardStrings.board.railEmpty.noBehaviours}</p>
          ) : (
            <>
              <ul className="board-layer-list">
                {visibleBehaviours.map(item => (
                  <li
                    key={item.id}
                    className={`board-layer-item ${item.layer.code === "verdict" ? "is-highlighted" : ""}`}
                    data-layer={item.layer.code}
                    data-layer-rail={item.layer.railStyle}
                  >
                    <span
                      className={`board-layer-text ${item.text.includes("\n") ? "is-multiline" : ""}`}
                      data-multiline={item.text.includes("\n") ? "true" : undefined}
                    >
                      {item.text}
                    </span>
                    <LayerTag layer={item.layer} />
                  </li>
                ))}
              </ul>
              {hiddenBehaviours > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllBehaviours(true)}
                >
                  {boardStrings.board.railControls.showMore(hiddenBehaviours)}
                </button>
              )}
              {showAllBehaviours && rail.behaviours.count > rail.behaviours.visibleCount && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllBehaviours(false)}
                >
                  {boardStrings.board.railControls.showFewer}
                </button>
              )}
            </>
          )}
        </section>

        <section className="board-section" aria-label={rail.titles.samples}>
          <h3 className="board-section-title">
            {rail.titles.samples} ({rail.samples.count})
          </h3>
          {rail.samples.count === 0 ? (
            <p className="muted-note">{boardStrings.board.railEmpty.noSamples}</p>
          ) : (
            <>
              <ul className="board-sample-list">
                {visibleSamples.map(sample => (
                  <li key={sample.id}>
                    <button
                      type="button"
                      className={`board-sample-item board-layer-item ${
                        sample.layer.code === "verdict" ? "is-highlighted" : ""
                      }`}
                      data-layer={sample.layer.code}
                      data-layer-rail={sample.layer.railStyle}
                      disabled={!sample.intent?.enabled}
                      title={
                        localizeBoardDisabledReason(
                          sample.intent?.disabledReason,
                          rail.boardLocale,
                        ) ?? undefined
                      }
                      onClick={() => {
                        if (sample.intent) onDispatchIntent(sample.intent);
                      }}
                    >
                      <div className="board-sample-top">
                        <span
                          className={`board-sample-text ${sample.text.includes("\n") ? "is-multiline" : ""}`}
                          data-multiline={sample.text.includes("\n") ? "true" : undefined}
                        >
                          {sample.text}
                        </span>
                        <div className="board-sample-meta">
                          <LayerTag layer={sample.layer} />
                          <StatusTokenBadge
                            token={sample.status.token}
                            label={sample.status.label}
                            visual={sample.status.visual}
                            locale={rail.boardLocale}
                            compact
                          />
                        </div>
                      </div>
                      {sample.testsLine && (
                        <div className="board-sample-tests" data-sample-group-counts="true">
                          {sample.testsLine}
                        </div>
                      )}
                      {(sample.input !== undefined || sample.output !== undefined) && (
                        <div className="board-sample-io">
                          <span className="board-io-in">{sample.input ?? "—"}</span>
                          <span className="board-io-arrow" aria-hidden="true">
                            →
                          </span>
                          <span className="board-io-out">{sample.output ?? "—"}</span>
                        </div>
                      )}
                      {sample.summary && (
                        <div className="board-sample-summary">{sample.summary}</div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {hiddenSamples > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllSamples(true)}
                >
                  {boardStrings.board.railControls.showMore(hiddenSamples)}
                </button>
              )}
              {showAllSamples && rail.samples.count > rail.samples.visibleCount && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllSamples(false)}
                >
                  {boardStrings.board.railControls.showFewer}
                </button>
              )}
            </>
          )}
        </section>

        <section className="board-section" aria-label={rail.titles.paths}>
          <button
            type="button"
            className="board-paths-toggle"
            aria-expanded={pathsExpanded}
            onClick={() => setPathsExpanded(prev => !prev)}
          >
            <span className="board-section-title">
              {rail.titles.paths} ({rail.paths.count})
            </span>
            <span className="board-paths-chevron" aria-hidden="true">
              {pathsExpanded ? "▾" : "▸"}
            </span>
          </button>
          {pathsExpanded &&
            (rail.paths.count === 0 ? (
              <p className="muted-note">{boardStrings.board.railEmpty.noPaths}</p>
            ) : (
              <div className="board-path-list">
                {rail.paths.items.map(path => (
                  <code key={path} className="loc-chip">
                    {path}
                  </code>
                ))}
              </div>
            ))}
        </section>
      </div>
    </div>
  );
}

export function L2SampleRail({
  rail,
  onVerifySample,
  onOpenTask,
  onDispatchIntent,
}: {
  rail: L2RailViewModel;
  onVerifySample?: (featureId: string, sampleId: string) => void;
  onOpenTask?: (taskId: string, tab?: TaskPanelTab) => void;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  const uiClockNow = useContext(WaitingClockContext);
  const boardStrings = getStrings(rail.boardLocale);
  const verification = rail.verification;
  const verificationLabel = verification?.referenceLabel ?? boardStrings.boardEvidence.verification;
  const taskId = verification?.workItemId;
  const taskLabel = verification?.taskLabel;
  const taskLink = taskLabel && (
    taskId && onOpenTask ? (
      <button
        type="button"
        className="board-verification-task-link"
        onClick={() => onOpenTask(taskId, "checks")}
      >
        {taskLabel}
      </button>
    ) : <span className="board-verification-task-label">{taskLabel}</span>
  );
  const acceptanceOnly =
    rail.acceptanceOnly ?? Boolean(verification?.acceptance && !rail.boundBy && rail.source.code === "not_found");

  return (
    <div className="board-rail-content" data-rail-level="L2">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          {rail.backIntent && (
            <button
              type="button"
              className="board-back-link"
              disabled={!rail.backIntent.enabled}
              title={rail.backIntent.disabledReason ?? undefined}
              onClick={() => onDispatchIntent(rail.backIntent!)}
            >
              ← {rail.featureTitle}
            </button>
          )}
          {rail.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.zoomOutIntent.enabled}
              title={
                localizeBoardDisabledReason(rail.zoomOutIntent.disabledReason, rail.boardLocale) ??
                boardStrings.board.backToFeatureHint
              }
              aria-label={boardStrings.board.backToFeature}
              onClick={() => onDispatchIntent(rail.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2
            className={`board-detail-title ${rail.text.includes("\n") ? "is-multiline" : ""}`}
            data-multiline={rail.text.includes("\n") ? "true" : undefined}
          >
            {rail.text}
          </h2>
        </div>

        <div className="board-card-badges">
          <StatusTokenBadge
            token={rail.status.token}
            label={rail.status.label}
            visual={rail.status.visual}
            locale={rail.boardLocale}
          />
          <LayerTag layer={rail.layer} />
          {rail.boundBy && <span className="board-bound-by">{rail.boundBy}</span>}
          <ConcernMarker concern={rail.concern} showLabel />
        </div>

        {rail.status.token.code === "passed_unfalsified" && (
          <p className="board-truth-note" data-board-note="unverified">
            {rail.covers
              ? boardStrings.board.sampleGroup.unverifiedHint
              : boardStrings.boardTruth.unverifiedHint}
          </p>
        )}
        <FrozenBindingNote rev={rail.frozenBindingRev} locale={rail.boardLocale} />

        {(rail.askAgentIntent || rail.verify) && (
          <div className="board-rail-actions">
            {rail.askAgentIntent && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!rail.askAgentIntent.enabled}
                title={
                  localizeBoardDisabledReason(
                    rail.askAgentIntent.disabledReason,
                    rail.boardLocale,
                  ) ?? undefined
                }
                onClick={() => onDispatchIntent(rail.askAgentIntent!)}
              >
                {boardStrings.board.actions.askAgent}
              </button>
            )}
            {rail.verify && (
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                data-action="verify-sample"
                data-verify-state={rail.verify.state}
                disabled={!rail.verify.enabled}
                title={rail.verify.disabledReason ?? boardStrings.boardEvidence.verifyHint}
                onClick={() => {
                  const params = rail.verify?.intent?.params ?? {
                    featureId: rail.featureId,
                    sampleId: rail.sampleId,
                  };
                  onVerifySample?.(params.featureId, params.sampleId);
                }}
              >
                {rail.verify.label}
              </button>
            )}
          </div>
        )}

        {rail.verify?.statusNote && (
          <p className="board-verify-note" data-verify-state={rail.verify.state} role="status">
            {rail.verify.statusNote}
          </p>
        )}

        {rail.verify?.error && (
          <div className="inline-error board-verify-error" role="alert">
            {rail.verify.error}
          </div>
        )}
      </div>

      <div className="board-rail-scroll">
        {rail.covers && rail.groupDescription && (
          <section
            className="board-section"
            aria-label={boardStrings.board.sampleGroup.heading}
            data-board-section="sample-group"
          >
            <h3 className="board-section-title">{boardStrings.board.sampleGroup.heading}</h3>
            <div className="board-sample-group-card">
              <div className="board-sample-group-desc">{rail.groupDescription}</div>
              {rail.tests && (
                <div className="board-sample-group-counts" data-sample-group-counts="true">
                  {rail.tests.failed > 0 && (
                    <span className="board-sample-group-count is-failed" data-group-count="failed">
                      {boardStrings.board.sampleGroup.failedCount(rail.tests.failed)}
                    </span>
                  )}
                  {rail.tests.skipped > 0 && (
                    <span className="board-sample-group-count is-skipped" data-group-count="skipped">
                      {boardStrings.board.sampleGroup.skippedCount(rail.tests.skipped)}
                    </span>
                  )}
                  {rail.tests.passed > 0 && (
                    <span className="board-sample-group-count is-passed" data-group-count="passed">
                      {boardStrings.board.sampleGroup.passedCount(rail.tests.passed)}
                    </span>
                  )}
                  <span className="board-sample-group-total">
                    {boardStrings.board.sampleGroup.totalTests(
                      rail.tests.passed + rail.tests.failed + rail.tests.skipped,
                    )}
                  </span>
                </div>
              )}
              {rail.groupTests && (
                <div className="board-sample-group-tests" data-board-group-tests="true">
                  {rail.groupTests.attention.length > 0 && (
                    <ul className="board-sample-group-test-list" data-group-tests="attention">
                      {rail.groupTests.attention.map((item, idx) => (
                        <li
                          key={`${item.status}:${item.name}:${idx}`}
                          className={`board-sample-group-test-item is-${item.status}`}
                          data-group-test-status={item.status}
                        >
                          <span className={`board-sample-group-test-badge is-${item.status}`}>
                            {item.status === "failed"
                              ? boardStrings.board.sampleGroup.failedLabel
                              : boardStrings.board.sampleGroup.skippedLabel}
                          </span>
                          <span className="board-sample-group-test-main">
                            <span className="board-sample-group-test-name">{item.name}</span>
                            {item.status === "skipped" && item.message && (
                              <span
                                className="board-sample-group-test-reason"
                                title={item.message}
                                data-group-test-reason="true"
                              >
                                {item.message}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!rail.groupTests.remainingInPassed && rail.groupTests.remaining > 0 && (
                    <p
                      className="board-sample-group-more"
                      data-group-tests-remaining={rail.groupTests.remaining}
                    >
                      {boardStrings.board.sampleGroup.moreTests(rail.groupTests.remaining)}
                    </p>
                  )}
                  {rail.groupTests.passed.length > 0 && (
                    <details className="board-sample-group-passed" data-group-tests="passed">
                      <summary className="board-sample-group-passed-toggle">
                        {boardStrings.board.sampleGroup.passedTestsToggle(
                          rail.groupTests.passedTotal,
                        )}
                      </summary>
                      <ul className="board-sample-group-test-list">
                        {rail.groupTests.passed.map((item, idx) => (
                          <li
                            key={`passed:${item.name}:${idx}`}
                            className="board-sample-group-test-item is-passed"
                            data-group-test-status="passed"
                          >
                            <span className="board-sample-group-test-main">
                            <span className="board-sample-group-test-name">{item.name}</span>
                            {item.status === "skipped" && item.message && (
                              <span
                                className="board-sample-group-test-reason"
                                title={item.message}
                                data-group-test-reason="true"
                              >
                                {item.message}
                              </span>
                            )}
                          </span>
                          </li>
                        ))}
                      </ul>
                      {rail.groupTests.remainingInPassed && rail.groupTests.remaining > 0 && (
                        <p
                          className="board-sample-group-more"
                          data-group-tests-remaining={rail.groupTests.remaining}
                        >
                          {boardStrings.board.sampleGroup.moreTests(rail.groupTests.remaining)}
                        </p>
                      )}
                    </details>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {(rail.input !== undefined || rail.output !== undefined) && (
          <section className="board-section">
            <h3 className="board-section-title">{boardStrings.board.l2.example}</h3>
            <div
              className={`board-layer-item board-l2-io ${
                rail.layer.code === "verdict" ? "is-highlighted" : ""
              } ${rail.input?.includes("\n") || rail.output?.includes("\n") ? "is-multiline" : ""}`}
              data-layer={rail.layer.code}
              data-layer-rail={rail.layer.railStyle}
              data-multiline={
                rail.input?.includes("\n") || rail.output?.includes("\n") ? "true" : undefined
              }
            >
              <div>
                <span className="board-kv-label">{boardStrings.board.l2.input}</span>
                <div className="board-kv-val">{rail.input ?? "—"}</div>
              </div>
              <span className="board-io-arrow" aria-hidden="true">
                →
              </span>
              <div>
                <span className="board-kv-label">{boardStrings.board.l2.output}</span>
                <div className="board-kv-val">{rail.output ?? "—"}</div>
              </div>
            </div>
          </section>
        )}

        {rail.reasons.length > 0 && (
          <section className="board-section" aria-label={boardStrings.board.l2.reasons}>
            <h3 className="board-section-title">{boardStrings.board.l2.reasons}</h3>
            <ul className="board-reason-list">
              {rail.reasons.map(reason => (
                <li key={reason.code} className="board-reason-item">
                  {reason.text}
                </li>
              ))}
            </ul>
          </section>
        )}

        {verification && (
          <section
            className="board-section board-verification-section"
            aria-label={verificationLabel}
            data-verification-state={verification.state}
          >
            <h3 className="board-section-title">{verificationLabel}</h3>
            <div
              className="board-verification-card"
              data-verification-state={verification.state}
              data-proof-kind={verification.acceptance?.proofKind}
              data-reference-only={verification.referenceLabel !== undefined || undefined}
            >
              <div className="board-verification-summary">
                {verification.acceptance ? (
                  <>
                    <span>
                      {verification.headline}
                      {taskLink && (
                        <>
                          {" ("}{taskLink}
                          {verification.acceptance.version !== undefined && `, v${verification.acceptance.version}`}
                          {")"}
                        </>
                      )}
                    </span>
                    {verification.acceptance.proofLabel && (
                      <span className="board-verification-proof-kind" data-proof-kind="structure">
                        {verification.acceptance.proofLabel}
                      </span>
                    )}
                    {verification.acceptance.inProcess && (
                      <span className="m8-acceptance-isolation" data-isolation="in-process">
                        {STRINGS.acceptance.isolation["in-process"]}
                      </span>
                    )}
                  </>
                ) : (
                  <><span>{verification.headline}</span>{taskLink}</>
                )}
              </div>
              {verification.detail && (
                <p className="board-verification-detail">{verification.detail}</p>
              )}
            </div>
          </section>
        )}

        {(rail.failureKind !== null || rail.failureMessage !== null) && (
          <section
            className="board-section"
            aria-label={rail.failureKind ? rail.failureKind.label : boardStrings.board.l2.failureMessage}
          >
            <h3 className="board-section-title">
              {rail.failureKind ? rail.failureKind.label : boardStrings.board.l2.failureMessage}
            </h3>
            {rail.failureKind && (
              <p
                className="board-failure-kind-note"
                data-failure-kind={rail.failureKind.kind}
              >
                {rail.failureKind.description}
              </p>
            )}
            {rail.failureMessage !== null && (
              <pre className="board-failure-box">{rail.failureMessage}</pre>
            )}
          </section>
        )}

        {!acceptanceOnly && !(rail.covers && rail.source.code === "not_found") && (
          <section className="board-section" aria-label={boardStrings.board.l2.testSource}>
            <h3 className="board-section-title">{boardStrings.board.l2.testSource}</h3>
            {rail.source.code === "found" ? (
              <div className="board-source-card">
                <div className="board-source-meta">
                  <code className="board-source-file">{rail.source.file}</code>
                  <span className="board-source-range">
                    L{rail.source.startLine}
                    {rail.source.endLine !== rail.source.startLine
                      ? `–${rail.source.endLine}`
                      : ""}
                  </span>
                  <code className="board-sha" title={rail.source.commit}>
                    {formatShortSha(rail.source.commit)}
                  </code>
                </div>
                <div className="board-source-lines" role="region" aria-label="Test source code">
                  {rail.source.lines.map(line => (
                    <div key={line.lineNumber} className="board-source-line">
                      <span className="board-source-gutter" aria-hidden="true">
                        {line.lineNumber}
                      </span>
                      <code className="board-source-code">{line.text || " "}</code>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted-note">{rail.source.text}</p>
            )}
          </section>
        )}

        {(!acceptanceOnly || rail.history.length > 0) && (
          <section className="board-section" aria-label={boardStrings.board.l2.historyHeading(rail.history.length)}>
            <h3 className="board-section-title">
              {boardStrings.board.l2.historyHeading(rail.history.length)}
            </h3>
            {rail.history.length === 0 ? (
              <p className="muted-note">{boardStrings.board.railEmpty.noHistory}</p>
            ) : (
              <ul className="board-history-list">
                {rail.history.map((entry, idx) => (
                  <li key={`${entry.commit}-${entry.startedAt}-${idx}`} className="board-history-item">
                    <span
                      className="board-history-result"
                      data-result-code={entry.result.code}
                      data-failure-kind={entry.result.failureKind}
                    >
                      {entry.result.text}
                    </span>
                    <code className="board-sha" title={entry.commit}>
                      {formatShortSha(entry.commit)}
                    </code>
                    {(() => {
                      const timeTooltip = formatLocalizedDateTime(entry.startedAt) ?? undefined;
                      return (
                        <span
                          className="board-history-time"
                          title={timeTooltip}
                          data-time-tooltip={timeTooltip}
                        >
                          {entry.startedAtLabel}
                        </span>
                      );
                    })()}
                    <code className="board-history-duration">{entry.durationLabel}</code>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export function BoardNotFoundState({
  project,
  draftState,
  draftBusy = false,
  draftFeedback,
  onDraftBoard,
  onRefresh,
}: {
  project: Project;
  draftState?: BoardDraftButtonState;
  draftBusy?: boolean;
  draftFeedback?: ReactNode;
  onDraftBoard?: () => void;
  onRefresh: () => void;
}) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  const startDraft = onDraftBoard ?? (() => {});
  const isDraftInFlight = draftBusy || Boolean(draftState?.busy);
  const buttonLabel =
    draftState?.label ??
    (draftBusy ? strings.board.empty.draftRunningButton : strings.board.empty.draftBoard);

  return (
    <section className="board-empty" aria-label={strings.shell.modes.board}>
      <div className="board-empty-card">
        <h2>{strings.board.empty.noBoardTitle(project.name)}</h2>
        <p>{strings.board.empty.noBoardBody}</p>
        <p className="muted-note">{strings.board.empty.noBoardHint}</p>
        {isDraftInFlight && (
          <p className="board-draft-progress" role="status" data-draft-progress="true">
            {strings.board.empty.draftOutlineProgress}
          </p>
        )}

        <div className="board-empty-actions">
          <button
            type="button"
            className="btn btn-primary"
            data-action="draft-board"
            data-draft-phase={draftState?.phase ?? (isDraftInFlight ? "running" : "idle")}
            disabled={isDraftInFlight}
            aria-busy={isDraftInFlight || undefined}
            onClick={startDraft}
          >
            {buttonLabel}
          </button>
          <button type="button" className="btn btn-subtle" onClick={onRefresh}>
            {strings.board.empty.refresh}
          </button>
        </div>

        {draftFeedback && <div className="board-draft-feedback">{draftFeedback}</div>}
      </div>
    </section>
  );
}

export function hasEmptyBoardWaitingContent({
  conversation,
  workItems,
  pendingDecisions,
  disconnected = false,
}: {
  conversation?: ProjectConversation | null;
  workItems: readonly WorkItem[];
  pendingDecisions: readonly PendingDecisionEntry[];
  disconnected?: boolean;
}): boolean {
  if (pendingDecisions.length > 0) return true;
  if (
    workItems.some(
      item =>
        item.state === "ready" ||
        item.state === "working" ||
        item.state === "reviewing" ||
        item.state === "landing" ||
        item.state === "queued" ||
        item.state === "waiting" ||
        item.state === "interrupted" ||
        Boolean(item.pendingMerge) ||
        isCheckedAgain(item),
    )
  ) {
    return true;
  }
  const trouble = buildCoordinatorTrouble(conversation);
  if (trouble && (!disconnected || trouble.kind === "quota")) return true;
  if (
    describeCoordinatorActivity(conversation?.coordinator, disconnected) &&
    !isCoordinatorActivityInLiveBar(conversation?.coordinator, disconnected)
  ) {
    return true;
  }
  return false;
}

export function EmptyBoardWaitingRail({
  workItems,
  taskActivities,
  pendingDecisions,
  conversationEntries = [],
  conversation,
  coordinatorStarts,
  disconnected = false,
  connectionStatus,
  mutationBusy = false,
  reviewLimit,
  onDispatchM8,
  onOpenTask,
  onShowApproval,
  onMessageTask,
  onTakeBack,
  onLandLine,
  unsavedCommitTaskIds,
  onOpenAgentSettings,
}: {
  workItems: readonly WorkItem[];
  taskActivities?: TaskActivityByWorkItem;
  pendingDecisions: readonly PendingDecisionEntry[];
  conversationEntries?: readonly ConversationEntry[];
  conversation?: ProjectConversation | null;
  coordinatorStarts?: CoordinatorStartStore;
  disconnected?: boolean;
  connectionStatus?: ConnectionStatus;
  mutationBusy?: boolean;
  reviewLimit?: string | null;
  onDispatchM8?: BoardM8DispatchFn;
  onOpenTask?: (taskId: string, tab?: TaskPanelTab) => void;
  onShowApproval?: (cardId: string) => void;
  onMessageTask?: (taskId: string, text: string) => Promise<void>;
  onTakeBack?: TakeBackMergeFn;
  onLandLine?: LandLineFn;
  unsavedCommitTaskIds?: ReadonlySet<string>;
  onOpenAgentSettings?: () => void;
}) {
  const uiLocale = useUiLocale();
  const strings = getStrings(uiLocale);
  const dispatchM8: BoardM8DispatchFn =
    onDispatchM8 ??
    (async () => ({ ok: false, error: strings.board.m8.actionFailedFallback }));
  const emptyM8 = useMemo(
    () => buildEmptyBoardM8(workItems, pendingDecisions, uiLocale),
    [workItems, pendingDecisions, uiLocale],
  );
  const workItemsById = useMemo(
    () => new Map(workItems.map(item => [item.id, item] as const)),
    [workItems],
  );
  const pendingDecisionWorkItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const decision of pendingDecisions) {
      if (decision.card.workItemId) ids.add(decision.card.workItemId);
    }
    return ids;
  }, [pendingDecisions]);
  const interruptedTasks = useMemo(
    () => buildBoardInterruptedTasks({ scene: null, workItemsById, locale: uiLocale }),
    [workItemsById, uiLocale],
  );
  const readyWorkItemIds = new Set(emptyM8.ready.map(item => item.workItemId));
  const readyItems = splitWaitingReady(emptyM8.ready, workItemsById);
  const withoutFeatureIds = new Set(emptyM8.withoutFeature.map(task => task.workItemId));
  const waitingMerges = waitingMergeItems(workItemsById, item => !withoutFeatureIds.has(item.id));
  const extraRebuildingItems = workItems
    .filter(item => !readyWorkItemIds.has(item.id))
    .map(item => {
      const rebuild = getActiveMergeRebuild(item, conversationEntries);
      return rebuild || isCheckedAgain(item) ? { workItem: item, rebuild } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.workItem.number - b.workItem.number);
  const hasReadyItems = readyItems.length > 0 || extraRebuildingItems.length > 0;
  const noopIntent = () => {};

  return (
    <div className="board-rail-content" data-rail-level="L0" data-empty-board-rail="true">
      <div className="board-rail-header">
        <h2 className="board-rail-title" tabIndex={-1}>{emptyM8.title}</h2>
      </div>

      <div className="board-rail-scroll">
        <CoordinatorNotice
          conversation={conversation}
          entries={conversationEntries}
          placement="rail"
          disconnected={disconnected}
          store={coordinatorStarts}
          onOpenAgentSettings={() => onOpenAgentSettings?.()}
          focusTarget=".board-rail-title"
          locale={uiLocale}
        />

        {(emptyM8.decisions.length > 0 || interruptedTasks.length > 0) && (
          <ul className="board-attention-list">
            {interruptedTasks.map(task => (
              <li key={`interrupted-${task.workItemId}`} className="board-m8-attention-item">
                <BoardM8InterruptedCard
                  task={task}
                  needsYouTitle={emptyM8.needsYouTitle}
                  projectWideTitle={emptyM8.projectWideTitle}
                  boardLocale={emptyM8.boardLocale}
                  showUnscoped={true}
                  disconnected={disconnected}
                  connectionStatus={connectionStatus}
                  mutationBusy={mutationBusy}
                  onDispatchIntent={noopIntent}
                  onDispatchM8={dispatchM8}
                  onContinueTask={onMessageTask}
                />
              </li>
            ))}
            {emptyM8.decisions.map(decision => (
              <li key={`decision-${decision.cardId}`} className="board-m8-attention-item">
                <BoardM8DecisionCard
                  decision={decision}
                  features={[]}
                  needsYouTitle={emptyM8.needsYouTitle}
                  projectWideTitle={emptyM8.projectWideTitle}
                  coordinatorTitle={emptyM8.coordinatorTitle}
                  boardLocale={emptyM8.boardLocale}
                  showUnscoped={true}
                  mutationBusy={mutationBusy}
                  onDispatchIntent={noopIntent}
                  onDispatchM8={dispatchM8}
                />
              </li>
            ))}
          </ul>
        )}

        {hasReadyItems && (
          <section
            className="board-rail-section board-m8-ready-section"
            data-board-section="ready-to-merge"
          >
            <h3 className="board-rail-section-title">{emptyM8.readyTitle}</h3>
            <div className="board-m8-ready-list">
              {(() => {
                const lineScope = [...workItemsById.values()];
                const toEntry = (ready: (typeof readyItems)[number]): BoardM8ReadyLineEntry => {
                  const liveItem = workItemsById.get(ready.workItemId);
                  return {
                    item: ready,
                    liveWorkItem: liveItem,
                    features: [],
                    mergeRefusal: liveItem
                      ? getActiveMergeRefusal(liveItem, conversationEntries, {
                          candidateSha: ready.candidateSha,
                        })
                      : null,
                    mergeRebuild: liveItem
                      ? getActiveMergeRebuild(liveItem, conversationEntries)
                      : null,
                    mergeFallback: liveItem ? liveItem.mergeFallback : ready.mergeFallback,
                    mergeNote: resolveBoardReadyMergeNote(ready, liveItem),
                    isLanding: liveItem?.state === "landing",
                    commitSubject: resolveReadyCommitSubject(liveItem),
                    canEditCommit: Boolean(
                      liveItem && !disconnected && canEditCommitMessage(liveItem),
                    ),
                    mergeBlockedByCommitEdit: Boolean(
                      unsavedCommitTaskIds?.has(ready.workItemId),
                    ),
                    onOpenCommitEdit: onOpenTask
                      ? () => onOpenTask(ready.workItemId, "land")
                      : undefined,
                  };
                };
                const grouped = groupReadyEntriesIntoLines(readyItems, ready => {
                  const liveItem = workItemsById.get(ready.workItemId);
                  return {
                    id: ready.workItemId,
                    number: liveItem?.number ?? ready.number,
                    buildsOnWorkItemId:
                      liveItem?.buildsOn?.workItemId ?? ready.buildsOn?.workItemId,
                    mergeFirst: liveItem?.mergeFirst ?? ready.mergeFirst,
                  };
                });
                return grouped.map(group => {
                  if (group.kind === "line") {
                    const topId = group.topItem.workItemId;
                    return (
                      <BoardM8ReadyLineGroup
                        key={`ready-line-${topId}`}
                        entries={group.items.map(toEntry)}
                        allWorkItems={[...workItemsById.values()]}
                        isTopOfLine={isTopOfReadyLine(topId, lineScope)}
                        boardLocale={emptyM8.boardLocale}
                        mutationBusy={mutationBusy}
                        unsavedCommitTaskIds={unsavedCommitTaskIds}
                        onLandLine={onLandLine}
                        onDispatchIntent={noopIntent}
                        onDispatchM8={dispatchM8}
                      />
                    );
                  }
                  const entry = toEntry(group.item);
                  return (
                    <BoardM8ReadyCard
                      key={entry.item.workItemId}
                      item={entry.item}
                      liveWorkItem={entry.liveWorkItem}
                      features={entry.features}
                      boardLocale={emptyM8.boardLocale}
                      mutationBusy={mutationBusy}
                      mergeRefusal={entry.mergeRefusal}
                      mergeRebuild={entry.mergeRebuild}
                      mergeFallback={entry.mergeFallback}
                      mergeNote={entry.mergeNote}
                      isLanding={entry.isLanding}
                      isTopOfLine={isTopOfReadyLine(entry.item.workItemId, lineScope)}
                      commitSubject={entry.commitSubject}
                      canEditCommit={entry.canEditCommit}
                      mergeBlockedByCommitEdit={entry.mergeBlockedByCommitEdit}
                      unsavedCommitTaskIds={unsavedCommitTaskIds}
                      onOpenCommitEdit={entry.onOpenCommitEdit}
                      onLandLine={onLandLine}
                      onDispatchIntent={noopIntent}
                      onDispatchM8={dispatchM8}
                    />
                  );
                });
              })()}
              {extraRebuildingItems.map(({ workItem, rebuild }) => (
                <BoardM8RebuildingCard
                  key={`rebuilding-${workItem.id}`}
                  workItem={workItem}
                  rebuild={rebuild}
                  boardLocale={emptyM8.boardLocale}
                  mutationBusy={mutationBusy}
                  onDispatchIntent={noopIntent}
                  onDispatchM8={dispatchM8}
                />
              ))}
            </div>
          </section>
        )}

        <WaitingMergeSection
          items={waitingMerges}
          onOpenTask={workItemId => void dispatchM8({ intent: openTaskIntent(workItemId) })}
          onTakeBack={onTakeBack}
          disabled={disconnected}
          locale={emptyM8.boardLocale}
        />

        <WithoutFeatureSection
          tasks={emptyM8.withoutFeature.filter(task => !isCheckedAgain(workItemsById.get(task.workItemId)))}
          reviewLimit={reviewLimit}
          workItemsById={workItemsById}
          taskActivities={taskActivities}
          pendingDecisionWorkItemIds={pendingDecisionWorkItemIds}
          onTakeBack={onTakeBack}
          disconnected={disconnected}
          locale={emptyM8.boardLocale}
          onDispatchM8={dispatchM8}
          onShowApproval={onShowApproval}
        />
      </div>
    </div>
  );
}

const NO_COORDINATOR_REQUESTS: ReturnType<CoordinatorRequestStore["snapshot"]> = new Map();
const subscribeNoCoordinatorRequests = () => () => {};
const getNoCoordinatorRequests = () => NO_COORDINATOR_REQUESTS;

export function BoardView({
  api,
  project,
  view,
  onSetView,
  lastSeq,
  effectiveCoordinator,
  workItems,
  taskActivities,
  conversationEntries = [],
  pendingDecisions,
  boardSignal,
  modalOpen,
  onOpenAddProject,
  addProjectBusy = false,
  addProjectBusyLabel = null,
  addProjectError = null,
  onDismissAddProjectError,
  onAskAgent,
  onJumpToSession,
  onOpenTask,
  onShowApproval,
  onTakeBackMerge,
  onLandLine,
  unsavedCommitTaskIds,
  rightPanelOverride,
  rightPanelWide = false,
  onDismissRightPanel,
  targetAnchor,
  targetNav,
  onNavChange,
  onSceneLoaded,
  cachedBoardState = null,
  onBoardCacheChange,
  m8Handlers,
  m8RefreshTick,
  disconnected = false,
  coordinatorRequests,
  coordinatorStarts,
  conversation,
  onOpenAgentSettings,
  draftStore,
  composerAnchors = [],
  composerFocusNonce = 0,
  connectionStatus = "Connected",
  isDemoMode = false,
  onSendMessage,
  onStopCoordinatorTurn,
  onMessageTask,
  onRemoveAnchor,
  onOpenConversation,
  postMergeUpdating = false,
}: BoardViewProps) {
  const [sceneState, setSceneState] = useState<SceneLoadState>(() => {
    if (project?.id && cachedBoardState?.kind === "ready") {
      return {
        kind: "ready",
        projectId: project.id,
        scene: cachedBoardState.m8State.scene,
        m8State: cachedBoardState.m8State,
        revisionTick: 1,
      };
    }
    if (project?.id && cachedBoardState?.kind === "not_found") {
      return { kind: "not_found", message: cachedBoardState.message };
    }
    return { kind: "idle" };
  });
  const [sampleState, setSampleState] = useState<SampleLoadState>({ kind: "idle" });
  const [verifySubmittingKey, setVerifySubmittingKey] = useState<string | null>(null);
  const [verifyErrorBySample, setVerifyErrorBySample] = useState<Readonly<Record<string, string>>>({});
  const [nav, dispatchNav] = useReducer(reduceBoardNav, initialBoardNav);
  const workItemsById = useMemo(
    () => new Map((workItems ?? []).map(item => [item.id, item] as const)),
    [workItems],
  );
  const [lens, setLens] = useState<BoardLens>("all");
  const [activeFilter, setActiveFilter] = useState<BoardFilterKey | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    function handleOutsideInteraction(event: MouseEvent) {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMoreMenuOpen(false);
      }
    }
    window.addEventListener("mousedown", handleOutsideInteraction, true);
    window.addEventListener("click", handleOutsideInteraction, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handleOutsideInteraction, true);
      window.removeEventListener("click", handleOutsideInteraction, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [moreMenuOpen]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [moveDialogTarget, setMoveDialogTarget] = useState<{
    featureId: string;
    expectedRev: number;
  } | null>(null);
  const [stoppingCoordinator, setStoppingCoordinator] = useState(false);
  const [stopNoticeState, setStopNoticeState] = useState<ActiveStopNotice | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const stopRequestTokenRef = useRef(0);
  const [draggingFeatureId, setDraggingFeatureId] = useState<string | null>(null);
  const [dragOverTargetKey, setDragOverTargetKey] = useState<string | null>(null);
  const [viewport, setViewport] = useState<BoardViewportMeasurement | null>(null);
  const [rovingNode, setRovingNode] = useState<TreeNodeId>({ kind: "trunk" });
  const [treeHasFocus, setTreeHasFocus] = useState(false);
  const [hoveredNode, setHoveredNode] = useState<TreeNodeId | null>(null);
  const [boardReplyAfterSeq, setBoardReplyAfterSeq] = useState<number | null>(null);

  const tooltipId = useId();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const mapPaneRef = useRef<HTMLDivElement | null>(null);
  const treeNodeRefs = useRef(new Map<string, HTMLElement | SVGGElement>());
  const projectId = project?.id ?? null;
  const projectIdRef = useRef<string | null>(projectId);
  projectIdRef.current = projectId;
  const sampleFetchTokenRef = useRef(0);

  useEffect(() => {
    setBoardReplyAfterSeq(null);
    stopRequestTokenRef.current += 1;
    setStopNoticeState(null);
    setStopError(null);
  }, [projectId]);

  const activeCoordinatorTurnId = !disconnected ? (conversation?.coordinator?.activeTurnId ?? null) : null;
  const stopNotice = useMemo(
    () =>
      resolveVisibleStopNotice(stopNoticeState, {
        activeTurnId: activeCoordinatorTurnId,
        entries: conversationEntries ?? [],
      }),
    [stopNoticeState, activeCoordinatorTurnId, conversationEntries],
  );
  useEffect(() => {
    if (stopNoticeState && stopNotice === null) {
      setStopNoticeState(null);
      setStopError(null);
    }
  }, [stopNoticeState, stopNotice]);

  const scene = sceneState.kind === "ready" ? sceneState.scene : null;
  const activeSampleScene = sampleState.kind === "ready" ? sampleState.sample : null;

  useEffect(() => {
    onSceneLoaded?.(scene);
  }, [onSceneLoaded, scene]);

  useEffect(() => {
    onNavChange?.(nav);
  }, [nav, onNavChange]);

  const appliedAnchorNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!targetAnchor || !scene || targetAnchor.nonce === appliedAnchorNonceRef.current) return;
    appliedAnchorNonceRef.current = targetAnchor.nonce;
    if (targetAnchor.sampleId) {
      dispatchNav({
        type: "select_sample",
        featureId: targetAnchor.featureId,
        sampleId: targetAnchor.sampleId,
      });
    } else {
      dispatchNav({
        type: "select_feature",
        featureId: targetAnchor.featureId,
      });
    }
  }, [scene, targetAnchor]);

  const appliedNavNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!targetNav || targetNav.nonce === appliedNavNonceRef.current) return;
    appliedNavNonceRef.current = targetNav.nonce;
    if (targetNav.nav.level === "L0") {
      dispatchNav({ type: "go_to_board" });
    } else if (targetNav.nav.level === "branch") {
      dispatchNav({ type: "select_branch", branchId: targetNav.nav.branchId });
    } else if (targetNav.nav.level === "L1") {
      dispatchNav({ type: "select_feature", featureId: targetNav.nav.featureId });
    } else {
      dispatchNav({
        type: "select_sample",
        featureId: targetNav.nav.featureId,
        sampleId: targetNav.nav.sampleId,
      });
    }
  }, [targetNav]);
  const sceneBoundsKey = scene
    ? `${scene.map.bounds.x}:${scene.map.bounds.y}:${scene.map.bounds.w}:${scene.map.bounds.h}`
    : "";
  const sceneNodeCount = scene ? scene.map.branches.length + scene.map.features.length : 0;
  const measuredContainerWidthPx = viewport?.containerWidthPx ?? null;

  const measureViewport = useCallback(() => {
    const next = readBoardViewportMeasurement(bodyRef.current, mapPaneRef.current);
    if (!next) return;
    setViewport(prev => mergeBoardViewportMeasurement(prev, next));
  }, []);

  useLayoutEffect(() => {
    if (!projectId || sceneState.kind !== "ready") {
      setViewport(null);
      return;
    }
    measureViewport();
  }, [
    projectId,
    sceneState.kind,
    sceneBoundsKey,
    sceneNodeCount,
    measuredContainerWidthPx,
    measureViewport,
  ]);

  useEffect(() => {
    if (!projectId || sceneState.kind !== "ready") return;
    const bodyNode = bodyRef.current;
    const mapNode = mapPaneRef.current;
    if (!bodyNode || !mapNode) return;
    measureViewport();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measureViewport);
      return () => window.removeEventListener("resize", measureViewport);
    }
    const observer = new ResizeObserver(() => measureViewport());
    observer.observe(bodyNode);
    observer.observe(mapNode);
    return () => observer.disconnect();
  }, [projectId, sceneState.kind, measureViewport]);

  const cachedBoardStateRef = useRef<CachedBoardProjectState | null>(cachedBoardState);
  cachedBoardStateRef.current = cachedBoardState;
  const onBoardCacheChangeRef = useRef(onBoardCacheChange);
  onBoardCacheChangeRef.current = onBoardCacheChange;

  const [boardUpdatingAfterMerge, setBoardUpdatingAfterMerge] = useState(false);
  const prevWorkItemsRef = useRef<{ projectId: string | null; items: readonly WorkItem[] | null }>({
    projectId: null,
    items: null,
  });

  const syncController = useMemo(
    () =>
      createBoardSceneSyncController(api, {
        onLoading: () => setSceneState({ kind: "loading" }),
        onState: (id, nextM8State, { baseChanged }) => {
          onBoardCacheChangeRef.current?.(id, { kind: "ready", m8State: nextM8State });
          setSceneState(prev => ({
            kind: "ready",
            projectId: id,
            scene: nextM8State.scene,
            m8State: nextM8State,
            revisionTick:
              prev.kind === "ready"
                ? baseChanged
                  ? prev.revisionTick + 1
                  : prev.revisionTick
                : 1,
          }));
          dispatchNav({ type: "reconcile", scene: nextM8State.scene });
        },
        onNotFound: (id, message) => {
          onBoardCacheChangeRef.current?.(id, { kind: "not_found", message });
          setSceneState({ kind: "not_found", message });
          dispatchNav({ type: "go_to_board" });
        },
        onError: (_id, message) => {
          setSceneState({ kind: "error", message });
        },
        onUpdatingChange: (_id, updating) => {
          setBoardUpdatingAfterMerge(updating);
        },
      }),
    [api],
  );

  const fetchScene = useCallback(
    (id: string, showLoading: boolean) => syncController.fetchFullScene(id, { showLoading }),
    [syncController],
  );

  const refreshSceneM8 = useCallback(
    (id: string) => syncController.refreshM8(id),
    [syncController],
  );

  const fetchSampleScene = useCallback(
    async (id: string, featureId: string, sampleId: string, showLoading: boolean) => {
      const requestToken = ++sampleFetchTokenRef.current;
      if (showLoading) {
        setSampleState({ kind: "loading", featureId, sampleId });
      }
      const result = await api.getBoardSampleScene(id, featureId, sampleId);
      if (projectIdRef.current !== id || requestToken !== sampleFetchTokenRef.current) {
        return;
      }
      if (result.status === "ok") {
        setSampleState({ kind: "ready", sample: result.sample });
      } else if (result.status === "not_found") {
        setSampleState({
          kind: "not_found",
          featureId,
          sampleId,
          message: result.message,
        });
      } else {
        setSampleState({
          kind: "error",
          featureId,
          sampleId,
          message: result.message,
        });
      }
    },
    [api],
  );

  const refetcherRef = useRef(
    createDebouncedBoardRefetcher(targetProjectId => {
      void fetchScene(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS),
  );

  useEffect(() => {
    const refetcher = createDebouncedBoardRefetcher(targetProjectId => {
      void fetchScene(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS);
    refetcherRef.current = refetcher;
    return () => refetcher.cancel();
  }, [fetchScene]);

  useEffect(() => {
    setActionError(null);
    setConflictNotice(null);
    setMoveDialogTarget(null);
    setDraggingFeatureId(null);
    setDragOverTargetKey(null);
    setHoveredNode(null);
    setTreeHasFocus(false);
    setRovingNode({ kind: "trunk" });
    setSampleState({ kind: "idle" });
    setVerifySubmittingKey(null);
    setVerifyErrorBySample({});
    setBoardUpdatingAfterMerge(false);
    prevWorkItemsRef.current = { projectId, items: null };
    refetcherRef.current.cancel();
    dispatchNav({ type: "go_to_board" });

    if (!projectId) {
      syncController.setActiveProject(null);
      setSceneState({ kind: "idle" });
      return;
    }

    const cached = cachedBoardStateRef.current;
    if (cached?.kind === "ready") {
      syncController.seedState(projectId, cached.m8State);
      setSceneState(prev =>
        prev.kind === "ready" && prev.projectId === projectId
          ? prev
          : {
              kind: "ready",
              projectId,
              scene: cached.m8State.scene,
              m8State: cached.m8State,
              revisionTick: 1,
            },
      );
      void fetchScene(projectId, false);
    } else if (cached?.kind === "not_found") {
      syncController.setActiveProject(projectId);
      setSceneState({ kind: "not_found", message: cached.message });
      void fetchScene(projectId, false);
    } else {
      syncController.setActiveProject(projectId);
      void fetchScene(projectId, true);
    }
    return () => {
      syncController.setActiveProject(null);
    };
  }, [fetchScene, projectId, syncController]);

  const [syncAction, setSyncAction] = useState<BoardSyncActionState>(IDLE_BOARD_SYNC);
  const boardSyncController = useMemo(
    () => createBoardSyncController({
      run: (id, intent) => api.syncBoard(id, intent),
      refresh: id => fetchScene(id, false),
      onChange: setSyncAction,
    }),
    [api, fetchScene],
  );
  useEffect(() => boardSyncController.reset(), [boardSyncController, projectId]);

  const [repeatClickGuard] = useState(createRepeatClickGuard);
  const taskConfirmations = useMemo(
    () => taskConfirmationsByCardId(conversationEntries ?? [], pendingDecisions),
    [conversationEntries, pendingDecisions],
  );
  const questionShortAnswers = useMemo(
    () => questionShortAnswersByCardId(conversationEntries ?? [], pendingDecisions),
    [conversationEntries, pendingDecisions],
  );

  // Keyboard focus, when the control that had it is removed by its own action.
  const boardViewRef = useRef<HTMLElement>(null);
  const focusAfterSyncRef = useRef(false);
  useEffect(() => {
    if (syncAction.busy || !focusAfterSyncRef.current) return;
    focusAfterSyncRef.current = false;
    focusIfLost(boardViewRef.current, [
      '[data-board-badge="commit"]', '[data-board-badge="diverged"]', '[data-board-menu="trigger"]', "[data-board-filter]",
    ]);
  }, [syncAction]);
  const panelOpen = Boolean(rightPanelOverride);
  const openedFromMergedRef = useRef(false);
  useEffect(() => {
    if (!openedFromMergedRef.current) return;
    if (panelOpen) {
      focusIfLost(boardViewRef.current, [".board-back-link"]);
    } else {
      openedFromMergedRef.current = false;
      focusIfLost(boardViewRef.current, ['[data-board-section="merged-task-list"] button', "[data-board-filter]"]);
    }
  }, [panelOpen]);

  const checksHealthy = scene !== null && !scene.hud.checkHealth;
  useEffect(() => {
    if (projectId && checksHealthy) coordinatorRequests?.forget(projectId, "checks:");
  }, [checksHealthy, coordinatorRequests, projectId]);

  const seenM8RefreshTickRef = useRef(m8RefreshTick ?? 0);
  useEffect(() => {
    const tick = m8RefreshTick ?? 0;
    if (tick === seenM8RefreshTickRef.current) return;
    seenM8RefreshTickRef.current = tick;
    if (projectId) {
      void refreshSceneM8(projectId);
    }
  }, [m8RefreshTick, projectId, refreshSceneM8]);

  const uiLocale = useUiLocale();

  const fallbackM8Handlers: BoardM8IntentHandlers = useMemo(
    () => {
      const actionFailed = getStrings(uiLocale).board.m8.actionFailedFallback;
      return {
        resolveApproval: async () => {
          throw new Error(actionFailed);
        },
        answerQuestion: async () => {
          throw new Error(actionFailed);
        },
        mergeTask: async () => {
          throw new Error(actionFailed);
        },
        openTask: (workItemId, tab) => onOpenTask?.(workItemId, tab),
      };
    },
    [uiLocale, onOpenTask],
  );

  const prevItemsForProject =
    prevWorkItemsRef.current.projectId === projectId ? prevWorkItemsRef.current.items : null;
  const newlyLandedWorkItemIds = useMemo(
    () => detectNewlyLandedWorkItemIds(prevItemsForProject, workItems, scene),
    [prevItemsForProject, workItems, scene],
  );
  const isBoardUpdating =
    postMergeUpdating || boardUpdatingAfterMerge || newlyLandedWorkItemIds.length > 0;

  useEffect(() => {
    const prevItems =
      prevWorkItemsRef.current.projectId === projectId ? prevWorkItemsRef.current.items : null;
    const landed = detectNewlyLandedWorkItemIds(prevItems, workItems, scene);
    prevWorkItemsRef.current = { projectId, items: workItems ?? [] };
    if (projectId && scene && landed.length > 0) {
      syncController.markPostMergeUpdating(projectId, scene.hud.head);
      void fetchScene(projectId, false);
    }
  }, [fetchScene, projectId, scene, syncController, workItems]);

  const handleDispatchM8Intent: BoardM8DispatchFn = useCallback(
    async opts => {
      if (!projectId) {
        return { ok: false, error: getStrings(uiLocale).board.m8.actionFailedFallback };
      }
      const handlers = m8Handlers ?? fallbackM8Handlers;
      return dispatchBoardM8Intent({
        projectId,
        intent: opts.intent,
        handlers,
        answerText: opts.answerText,
        acceptedConfirmations: opts.acceptedConfirmations,
        requiredConfirmations: opts.requiredConfirmations,
        extraConfirm: opts.extraConfirm,
        locale: uiLocale,
        onRefreshM8: refreshSceneM8,
        onMergeCompleted: id => {
          syncController.markPostMergeUpdating(id);
          void fetchScene(id, false);
        },
      });
    },
    [uiLocale, fallbackM8Handlers, m8Handlers, projectId, refreshSceneM8, syncController, fetchScene],
  );

  const revisionTick = sceneState.kind === "ready" ? sceneState.revisionTick : 0;
  const navSampleFeatureId = nav.level === "L2" ? nav.featureId : null;
  const navSampleId = nav.level === "L2" ? nav.sampleId : null;

  useEffect(() => {
    if (!projectId || !navSampleFeatureId || !navSampleId) {
      sampleFetchTokenRef.current += 1;
      setSampleState({ kind: "idle" });
      return;
    }
    const showLoading =
      sampleState.kind !== "ready" ||
      sampleState.sample.featureId !== navSampleFeatureId ||
      sampleState.sample.id !== navSampleId;
    void fetchSampleScene(projectId, navSampleFeatureId, navSampleId, showLoading);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchSampleScene, navSampleFeatureId, navSampleId, projectId, revisionTick]);

  // Live refresh on WS { type: "board", projectId, rev } (debounced ~300ms)
  const lastHandledTickRef = useRef<number>(boardSignal?.tick ?? 0);
  useEffect(() => {
    if (!boardSignal || boardSignal.tick === lastHandledTickRef.current) return;
    lastHandledTickRef.current = boardSignal.tick;
    refetcherRef.current.onWsMessage(
      { type: "board", projectId: boardSignal.projectId, rev: boardSignal.rev },
      projectId,
    );
  }, [boardSignal, projectId]);

  useSyncExternalStore(
    coordinatorRequests?.subscribe ?? subscribeNoCoordinatorRequests,
    coordinatorRequests?.snapshot ?? getNoCoordinatorRequests,
    coordinatorRequests?.snapshot ?? getNoCoordinatorRequests,
  );
  const draftRequestState =
    projectId && coordinatorRequests
      ? coordinatorRequests.get(projectId, BOARD_DRAFT_REQUEST_KEY)
      : undefined;
  const draftButtonState = useMemo(
    () =>
      resolveBoardDraftButtonState({
        conversation,
        entries: conversationEntries,
        requestState: draftRequestState,
        disconnected,
        locale: uiLocale,
      }),
    [conversation, conversationEntries, disconnected, draftRequestState, uiLocale],
  );
  const isDraftBusy = draftButtonState.busy;
  const displayScene = useMemo(
    () => (scene && isDraftBusy ? sceneForDraft(scene) : scene),
    [scene, isDraftBusy],
  );

  const layout = useMemo(() => {
    if (!scene) return null;
    const input = resolveBoardLayoutInput(viewport);
    if (!input) return null;
    return layoutBoardScene(scene, input.containerWidthPx, "L0", "all", {
      mapClientWidthPx: input.mapClientWidthPx,
    });
  }, [scene, viewport]);
  const treeAsList = Boolean(layout && isTreeList(layout.areas));
  const headerVm = useMemo(
    () =>
      displayScene
        ? buildBoardHeaderViewModel(displayScene, nav, lens, activeSampleScene, undefined, activeFilter)
        : null,
    [displayScene, nav, lens, activeSampleScene, activeFilter, uiLocale],
  );
  const hudVm = headerVm?.hud ?? null;
  // The Verified filter can go away while it is on.
  const verifiedGone = scene?.m8?.verifiedAvailable === false;
  useEffect(() => {
    if (verifiedGone) setActiveFilter(prev => (prev === "verified" ? null : prev));
  }, [verifiedGone]);
  useEffect(() => {
    if (isDraftBusy) {
      setActiveFilter(prev => (prev === "untested" || prev === "untested_fact" ? null : prev));
    }
  }, [isDraftBusy]);
  const trunkSentence = useMemo(() => (displayScene ? buildTrunkSentence(displayScene) : null), [displayScene, uiLocale]);
  const trunkNodeVm = useMemo(
    () => (displayScene ? buildTrunkNodeViewModel(displayScene, lens, project?.name) : null),
    [displayScene, lens, project?.name, uiLocale],
  );
  const branchNodeVms = useMemo(
    () => (displayScene ? buildBranchNodeViewModels(displayScene, lens) : []),
    [displayScene, lens, uiLocale],
  );
  const effectiveRovingNode = useMemo(
    () => (treeAsList ? reconcileTreeListFocus : reconcileTreeFocus)(rovingNode, scene),
    [rovingNode, scene, treeAsList],
  );
  // The nodes are other elements in the other layout, so the keyboard focus has to follow.
  const keepTreeFocusRef = useRef(false);
  keepTreeFocusRef.current = treeHasFocus;
  useLayoutEffect(() => {
    if (!keepTreeFocusRef.current) return;
    treeNodeRefs.current.get(treeNodeKey(effectiveRovingNode))?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeAsList]);
  const selectedTreeNode = useMemo(() => getSelectedTreeNode(nav), [nav]);
  const revealedSampleFeatureIds = useMemo(
    () =>
      getRevealedSampleFeatureIds({
        selectedNode: selectedTreeNode,
        // In one column samples take a row, so rows would move under the mouse.
        hoveredNode: treeAsList ? null : hoveredNode,
        focusedNode: treeHasFocus ? effectiveRovingNode : null,
      }),
    [selectedTreeNode, hoveredNode, treeHasFocus, effectiveRovingNode, treeAsList],
  );
  const featureNodeVms = useMemo(
    () =>
      displayScene
        ? buildFeatureNodeViewModels(
            displayScene,
            lens,
            activeFilter,
            disconnected,
            revealedSampleFeatureIds,
            workItemsById,
          )
        : [],
    [displayScene, lens, activeFilter, disconnected, revealedSampleFeatureIds, workItemsById, uiLocale],
  );
  const edgeVms = useMemo(() => (displayScene ? buildEdgeViewModels(displayScene, lens) : []), [displayScene, lens]);
  const l0RailVm = useMemo(
    () => (displayScene ? buildL0RailViewModel(displayScene, undefined, workItemsById) : null),
    [displayScene, workItemsById, uiLocale],
  );
  const branchRailVm = useMemo(
    () =>
      displayScene && nav.level === "branch"
        ? buildBranchRailViewModel(displayScene, nav.branchId, workItemsById)
        : null,
    [displayScene, nav, workItemsById, uiLocale],
  );
  const taskNumberById = useMemo(
    () => new Map((workItems ?? []).map(item => [item.id, item.number])),
    [workItems],
  );
  const acceptanceTasksById = useMemo(
    () => new Map((workItems ?? []).filter(item => item.acceptance).map(item => [item.id, item])),
    [workItems],
  );
  const l1RailVm = useMemo(
    () =>
      displayScene && (nav.level === "L1" || nav.level === "L2")
        ? buildL1RailViewModel(displayScene, nav.featureId, workItemsById)
        : null,
    [displayScene, nav, workItemsById, uiLocale],
  );
  const l2RailVm = useMemo(() => {
    if (
      nav.level !== "L2" ||
      !activeSampleScene ||
      activeSampleScene.featureId !== nav.featureId ||
      activeSampleScene.id !== nav.sampleId
    ) {
      return null;
    }
    const sampleKey = sampleNodeKey(nav.featureId, nav.sampleId);
    return buildL2RailViewModel(activeSampleScene, scene, undefined, {
      taskNumberById,
      acceptanceTasksById,
      verifySubmitting: verifySubmittingKey === sampleKey,
      verifyError: verifyErrorBySample[sampleKey] ?? null,
    });
  }, [
    acceptanceTasksById,
    activeSampleScene,
    nav,
    scene,
    taskNumberById,
    verifyErrorBySample,
    verifySubmittingKey,
    uiLocale,
  ]);

  const activeTreeNode = hoveredNode ?? (treeHasFocus ? effectiveRovingNode : null);
  const pathHighlightNode = activeTreeNode ?? selectedTreeNode;
  const highlightPath = useMemo(
    () => (scene ? computeHighlightedPath(scene, pathHighlightNode) : null),
    [scene, pathHighlightNode],
  );
  const tabIndices = useMemo(
    () => (scene ? computeTreeTabIndices(scene, effectiveRovingNode) : new Map<string, 0 | -1>()),
    [scene, effectiveRovingNode],
  );

  const activeSampleTooltip = useMemo(() => {
    if (!displayScene || !layout) return null;
    const target = resolveTooltipSampleTarget(activeTreeNode, nav);
    if (!target) return null;
    const meta = resolveSampleMetadata(displayScene, target.featureId, target.sampleId, uiLocale);
    if (!meta) return null;
    const posFeature = layout.features.find(f => f.featureId === target.featureId);
    const posSample = posFeature?.samples.find(s => s.sampleId === target.sampleId);
    if (!posFeature || !posSample) return null;
    const rowBand = computeSampleRowBandPx(posFeature.pxRect, posSample.place);
    return {
      meta,
      position: computeSampleTooltipPosition(posSample.pxPoint, layout.canvas, rowBand),
    };
  }, [activeTreeNode, displayScene, layout, nav, uiLocale]);

  function navigateTo(next: BoardNavState) {
    if (rightPanelOverride) onDismissRightPanel?.();
    if (next.level === "L0") {
      dispatchNav({ type: "go_to_board" });
    } else if (next.level === "branch") {
      dispatchNav({ type: "select_branch", branchId: next.branchId });
    } else if (next.level === "L1") {
      dispatchNav({ type: "select_feature", featureId: next.featureId });
    } else {
      dispatchNav({
        type: "select_sample",
        featureId: next.featureId,
        sampleId: next.sampleId,
      });
    }
  }

  const handleStartDraft = useCallback(async () => {
    if (!projectId || isDraftBusy) return;
    if (!effectiveCoordinator) {
      onOpenAgentSettings?.();
      return;
    }
    const targetProjectId = projectId;
    setActionError(null);
    setConflictNotice(null);
    stopRequestTokenRef.current += 1;
    setStopNoticeState(null);
    setStopError(null);
    const text = getStrings(uiLocale).board.empty.draftMessage;
    if (coordinatorRequests) {
      const result = await coordinatorRequests.request(
        targetProjectId,
        BOARD_DRAFT_REQUEST_KEY,
        text,
        {
          intent: "draft_board",
          allowRepeat: true,
          connectionStatus,
        },
      );
      if (result.status === "failed" && result.noCoordinator) {
        coordinatorRequests.forget(targetProjectId, BOARD_DRAFT_REQUEST_KEY);
        if (projectIdRef.current === targetProjectId) {
          onOpenAgentSettings?.();
        }
      }
      return;
    }
    if (onSendMessage) {
      try {
        await onSendMessage(text, [], { route: "coordinator", intent: "draft_board" });
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code === "coordinator_required") {
          if (projectIdRef.current === targetProjectId) onOpenAgentSettings?.();
          return;
        }
        if (projectIdRef.current === targetProjectId) {
          setActionError(
            error instanceof Error ? localizeServerMessage(error.message, uiLocale) : String(error),
          );
        }
      }
    }
  }, [
    connectionStatus,
    coordinatorRequests,
    effectiveCoordinator,
    isDraftBusy,
    onOpenAgentSettings,
    onSendMessage,
    projectId,
    uiLocale,
  ]);

  const handleStopCoordinator = useCallback(
    async (turnId: string) => {
      if (!onStopCoordinatorTurn || stoppingCoordinator) return;
      const atSeq = getMaxEntrySeq(conversationEntries ?? []);
      const requestToken = ++stopRequestTokenRef.current;
      setStoppingCoordinator(true);
      setStopError(null);
      try {
        const result = await executeStopCoordinatorTurn({
          turnId,
          onStopTurn: onStopCoordinatorTurn,
          strings: getStrings(uiLocale),
        });
        if (stopRequestTokenRef.current !== requestToken) return;
        if (result.status === "stopped" || result.status === "already_stopped") {
          setStopNoticeState({
            turnId,
            notice: result.notice,
            atSeq,
            alreadyStopped: result.status === "already_stopped",
          });
          setStopError(null);
        } else {
          setStopError(result.message);
        }
      } finally {
        setStoppingCoordinator(false);
      }
    },
    [conversationEntries, onStopCoordinatorTurn, stoppingCoordinator, uiLocale],
  );

  const dispatchIntent = useCallback(
    async (intent: BoardIntent) => {
      setMoreMenuOpen(false);
      if (!projectId || !scene) return;
      if (intent.code === "draft_board" && intent.enabled) {
        await handleStartDraft();
        return;
      }
      const isMutation =
        intent.code === "run_tests" ||
        intent.code === "mark_seen" ||
        intent.code === "move_feature" ||
        intent.code === "rearrange_graph";

      if (isMutation && intent.enabled && actionBusy) return;
      if (isMutation && intent.enabled) {
        setActionBusy(true);
        setActionError(null);
        setConflictNotice(null);
      }

      const context: BoardIntentContext = {
        projectId,
        scene,
        sampleScene: activeSampleScene,
        lastSeq,
        api,
        navigate: navigateTo,
        zoomOut: () => dispatchNav({ type: "escape", scene }),
        setLens: nextLens => setLens(nextLens),
        setView: onSetView,
        confirmGraphRearrange: retry => {
          if (projectIdRef.current !== projectId) return false;
          const confirmed = window.confirm(retry
            ? "The board changed. Re-arrange the latest Graph?"
            : "Re-arrange all features in the Graph?");
          if (confirmed && retry) setConflictNotice(null);
          return confirmed;
        },
        onDraftBoard: () => handleStartDraft(),
        openMoveDialog: (featureId, expectedRev) => {
          setMoveDialogTarget({ featureId, expectedRev });
        },
        onAskAgent,
        onSceneUpdate: updatedScene => {
          syncController.applyLocalScene(projectId, updatedScene);
        },
        refetchScene: () => fetchScene(projectId, false),
        onConflict: message => {
          if (projectIdRef.current === projectId) setConflictNotice(message);
        },
        onError: message => {
          if (projectIdRef.current === projectId) {
            setActionError(localizeServerMessage(message, uiLocale));
          }
        },
      };

      try {
        await dispatchBoardIntent(intent, context);
      } finally {
        if (isMutation && intent.enabled) {
          setActionBusy(false);
        }
      }
    },
    [
      actionBusy,
      activeSampleScene,
      api,
      fetchScene,
      handleStartDraft,
      lastSeq,
      onAskAgent,
      onDismissRightPanel,
      onSetView,
      projectId,
      rightPanelOverride,
      scene,
      syncController,
    ],
  );

  // Esc = zoom_out via scene intent (after any open docked Task panel closes first)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        modalOpen ||
        moveDialogTarget ||
        Boolean(rightPanelOverride)
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (nav.level === "branch" && branchRailVm?.zoomOutIntent) {
        void dispatchIntent(branchRailVm.zoomOutIntent);
      } else if (nav.level === "L1" && l1RailVm?.header.zoomOutIntent) {
        void dispatchIntent(l1RailVm.header.zoomOutIntent);
      } else if (nav.level === "L2") {
        const zoomOutIntent = l2RailVm?.zoomOutIntent ?? {
          code: "zoom_out" as const,
          enabled: true,
          disabledReason: null,
        };
        void dispatchIntent(zoomOutIntent);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    branchRailVm,
    dispatchIntent,
    l1RailVm,
    l2RailVm,
    modalOpen,
    moveDialogTarget,
    nav.level,
    rightPanelOverride,
  ]);

  async function handleVerifySample(featureId: string, sampleId: string) {
    if (!projectId) return;
    const sampleKey = sampleNodeKey(featureId, sampleId);
    setVerifySubmittingKey(sampleKey);
    setVerifyErrorBySample(prev => {
      if (!(sampleKey in prev)) return prev;
      const next = { ...prev };
      delete next[sampleKey];
      return next;
    });
    try {
      await executeBoardSampleVerify({
        projectId,
        featureId,
        sampleId,
        api,
        refetchScene: () => fetchScene(projectId, false),
        onError: message => {
          if (projectIdRef.current !== projectId) return;
          setVerifyErrorBySample(prev => ({ ...prev, [sampleKey]: message }));
        },
      });
    } finally {
      if (projectIdRef.current === projectId) {
        setVerifySubmittingKey(prev => (prev === sampleKey ? null : prev));
      }
    }
  }

  function handleSlotDragOver(targetKey: string, event: DragEvent) {
    if (!draggingFeatureId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverTargetKey !== targetKey) {
      setDragOverTargetKey(targetKey);
    }
  }

  function handleSlotDrop(targetSlot: BoardSlot, event: DragEvent) {
    event.preventDefault();
    const sourceId = draggingFeatureId || event.dataTransfer.getData("text/plain");
    setDraggingFeatureId(null);
    setDragOverTargetKey(null);
    if (!sourceId) return;
    const sourceFeature = featureNodeVms.find(feature => feature.featureId === sourceId);
    if (!sourceFeature?.moveIntent) return;
    const { branchId, place } = sourceFeature.moveIntent.params;
    if (branchId === targetSlot.branchId && place === targetSlot.place) return;
    void dispatchIntent({
      ...sourceFeature.moveIntent,
      params: { ...sourceFeature.moveIntent.params, ...targetSlot },
    });
  }

  const registerTreeRef = useCallback(
    (key: string) => (el: HTMLElement | SVGGElement | null) => {
      if (el) treeNodeRefs.current.set(key, el);
      else treeNodeRefs.current.delete(key);
    },
    [],
  );

  function handleTreeKeyDown(
    node: TreeNodeId,
    event: ReactKeyboardEvent<HTMLElement | SVGGElement>,
  ) {
    if (!scene) return;
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      const next = (treeAsList ? moveTreeListFocus : moveTreeFocus)(scene, node, event.key as TreeArrowKey);
      setRovingNode(next);
      setTreeHasFocus(true);
      treeNodeRefs.current.get(treeNodeKey(next))?.focus();
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      const intent = getTreeNodeActivationIntent(scene, node);
      if (intent) {
        event.preventDefault();
        void dispatchIntent(intent);
      }
      return;
    }

    if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      (event.key === "m" || event.key === "M") &&
      node.kind === "feature" &&
      !actionBusy
    ) {
      const feature = featureNodeVms.find(entry => entry.featureId === node.featureId);
      if (feature?.moveIntent) {
        event.preventDefault();
        void dispatchIntent(feature.moveIntent);
      }
    }
  }

  if (!project) {
    const busyLabel = addProjectBusyLabel ?? STRINGS.addProject.choosingFolder;
    return (
      <div className="empty-workspace">
        <h2>{STRINGS.shell.noProjectTitle}</h2>
        <p>{STRINGS.board.empty.noProjectBody}</p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={addProjectBusy}
          aria-busy={addProjectBusy || undefined}
          onClick={onOpenAddProject}
        >
          {addProjectBusy ? busyLabel : STRINGS.shell.addProjectCta}
        </button>
        {addProjectError && (
          <div className="inline-error m8-empty-state-error" role="alert">
            <span>{addProjectError}</span>
            {onDismissAddProjectError && (
              <button
                type="button"
                className="btn-icon m8-inline-error-dismiss"
                onClick={onDismissAddProjectError}
                aria-label={STRINGS.addProject.dismissError}
              >
                ×
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const boardLiveBarNeedsClock =
    !disconnected &&
    conversation?.coordinator?.status === "running" &&
    Boolean(
      conversation.coordinator.activity?.turnStartedAt ||
        conversation.coordinator.activity?.lastStep ||
        conversation.coordinator.activity?.lastSignAt,
    );

  const boardLiveBar = (
    <LiveConversationLiveBar
      conversation={conversation ?? null}
      disconnected={disconnected}
      coordinatorOnly={true}
      needsClock={boardLiveBarNeedsClock}
      stopping={stoppingCoordinator}
      stopNotice={stopNotice}
      stopError={stopError}
      onStop={onStopCoordinatorTurn ? turnId => void handleStopCoordinator(turnId) : undefined}
      onDismissStopNotice={() => {
        stopRequestTokenRef.current += 1;
        setStopNoticeState(null);
        setStopError(null);
      }}
    />
  );

  const boardComposer = onSendMessage && project ? (
    <ConversationComposer
      key={`board-composer:${project.id}`}
      variant="board"
      conversation={conversation ?? null}
      effectiveCoordinator={effectiveCoordinator}
      entries={conversationEntries}
      pendingDecisions={pendingDecisions}
      workItems={workItems ?? []}
      composerAnchors={composerAnchors}
      connectionStatus={connectionStatus}
      isDemoMode={isDemoMode}
      onOpenAgentSettings={onOpenAgentSettings}
      coordinatorStarts={coordinatorStarts}
      onSendMessage={onSendMessage}
      onRemoveAnchor={onRemoveAnchor ?? (() => {})}
      onJumpToApprovalCard={onShowApproval}
      draftStore={draftStore}
      draftProjectId={project.id}
      focusNonce={composerFocusNonce}
      onBeforeSend={() => {
        stopRequestTokenRef.current += 1;
        setStopNoticeState(null);
        setStopError(null);
      }}
      beforeComposer={boardLiveBar}
      onOpenConversation={onOpenConversation}
      boardReplyAfterSeq={boardReplyAfterSeq}
      onBoardReplyAfterSeqChange={setBoardReplyAfterSeq}
    />
  ) : (
    boardLiveBar
  );

  const draftFeedback = (() => {
    if (!project || draftRequestState?.status !== "failed") return null;
    if (draftRequestState.changedText !== undefined && coordinatorRequests) {
      const changedText = draftRequestState.changedText;
      const changedOptions = draftRequestState.changedOptions;
      return (
        <ConfirmChangedCoordinator
          requestKey={`ask:${BOARD_DRAFT_REQUEST_KEY}`}
          repeat={() =>
            coordinatorRequests.request(project.id, BOARD_DRAFT_REQUEST_KEY, changedText, {
              ...changedOptions,
              allowRepeat: true,
              connectionStatus,
            })
          }
          onOpenAgentSettings={onOpenAgentSettings}
          focusFallbacks={['[data-action="draft-board"]', '[data-board-menu="trigger"]']}
          locale={uiLocale}
        />
      );
    }
    if (draftRequestState.noCoordinator) return null;
    return (
      <span className="board-ask-error" role="alert">
        {getStrings(uiLocale).boardTruth.sendFailed(
          localizeServerMessage(draftRequestState.message, uiLocale),
        )}
      </span>
    );
  })();

  if (sceneState.kind === "loading" || sceneState.kind === "idle") {
    return (
      <section className="board-view is-no-board" aria-label={STRINGS.shell.modes.board}>
        <div className="board-empty">
          <div className="board-empty-card">
            <h2>{STRINGS.board.empty.loadingTitle}</h2>
            <p>{STRINGS.board.empty.loadingBody(project.name)}</p>
          </div>
        </div>
        {boardComposer}
      </section>
    );
  }

  if (sceneState.kind === "not_found") {
    const resolvedPending = pendingDecisions ?? derivePendingDecisionsFromEntries(conversationEntries);
    const resolvedWorkItems = workItems ?? [];
    const showEmptyRail =
      Boolean(rightPanelOverride) ||
      hasEmptyBoardWaitingContent({
        conversation,
        workItems: resolvedWorkItems,
        pendingDecisions: resolvedPending,
        disconnected,
      });
    const emptyReviewLimit = reviewLimitText(conversation?.coordinator, { locale: uiLocale });
    return (
      <section
        ref={boardViewRef}
        className="board-view is-no-board"
        aria-label={`Board for ${project.name}`}
        data-disconnected={disconnected ? "true" : undefined}
      >
        {showEmptyRail ? (
          <div className="board-body">
            <div className="board-map-pane">
              <BoardNotFoundState
                project={project}
                draftState={draftButtonState}
                draftFeedback={draftFeedback}
                onDraftBoard={() => void handleStartDraft()}
                onRefresh={() => void fetchScene(project.id, true)}
              />
            </div>
            <aside
              className="board-rail-pane"
              data-panel-wide={rightPanelOverride && rightPanelWide ? "true" : undefined}
              onClickCapture={repeatClickGuard}
              aria-label="Board detail rail"
            >
              <TaskConfirmationsContext.Provider value={taskConfirmations}>
                <QuestionShortAnswersContext.Provider value={questionShortAnswers}>
                {rightPanelOverride ? (
                  rightPanelOverride
                ) : (
                  <EmptyBoardWaitingRail
                    workItems={resolvedWorkItems}
                    taskActivities={taskActivities}
                    pendingDecisions={resolvedPending}
                    conversationEntries={conversationEntries}
                    conversation={conversation}
                    coordinatorStarts={coordinatorStarts}
                    disconnected={disconnected}
                    connectionStatus={connectionStatus}
                    mutationBusy={actionBusy}
                    reviewLimit={emptyReviewLimit}
                    onDispatchM8={handleDispatchM8Intent}
                    onOpenTask={onOpenTask}
                    onShowApproval={onShowApproval}
                    onMessageTask={onMessageTask}
                    onTakeBack={onTakeBackMerge}
                    onLandLine={onLandLine}
                    unsavedCommitTaskIds={unsavedCommitTaskIds}
                    onOpenAgentSettings={onOpenAgentSettings}
                  />
                )}
                </QuestionShortAnswersContext.Provider>
              </TaskConfirmationsContext.Provider>
            </aside>
          </div>
        ) : (
          <BoardNotFoundState
            project={project}
            draftState={draftButtonState}
            draftFeedback={draftFeedback}
            onDraftBoard={() => void handleStartDraft()}
            onRefresh={() => void fetchScene(project.id, true)}
          />
        )}
        {boardComposer}
      </section>
    );
  }

  if (sceneState.kind === "error" || !scene || !displayScene || !headerVm || !hudVm || !l0RailVm || !trunkNodeVm) {
    return (
      <section className="board-view is-no-board" aria-label={STRINGS.shell.modes.board}>
        <div className="board-empty">
          <div className="board-empty-card">
            <h2>{STRINGS.board.empty.loadErrorTitle}</h2>
            <p>{sceneState.kind === "error" ? sceneState.message : STRINGS.board.empty.unknownError}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void fetchScene(project.id, true)}
            >
              {STRINGS.shell.retry}
            </button>
          </div>
        </div>
        {boardComposer}
      </section>
    );
  }

  // The chosen item goes with the menu, so the focus returns to "More".
  const closeMoreMenu = () => {
    moreMenuRef.current?.querySelector<HTMLElement>(".board-more-trigger")?.focus();
    setMoreMenuOpen(false);
  };
  const branchById = new Map(branchNodeVms.map(branch => [branch.branchId, branch]));
  const featureById = new Map(featureNodeVms.map(feature => [feature.featureId, feature]));
  const edgeVmByKey = new Map(edgeVms.map(edge => [edge.key, edge]));
  const askWaitingIds = new Set<string>([
    ...heldMessageIds(conversation),
    ...queuedCoordinatorMessageIds(conversation),
  ]);
  const ask: CoordinatorAsk | undefined = coordinatorRequests && {
    store: coordinatorRequests,
    projectId: project.id,
    onOpenAgentSettings: () => onOpenAgentSettings?.(),
    waitingIds: askWaitingIds,
    connectionStatus,
  };
  const reviewLimit = reviewLimitText(conversation?.coordinator, { locale: uiLocale });
  const publication = buildBoardPublication(displayScene, uiLocale);
  const boardShare = buildBoardShareAction(displayScene);
  const checkHealth = buildCheckHealthView(displayScene, uiLocale);
  const toggleFilter = (key: BoardFilterKey) => setActiveFilter(prev => toggleBoardFilter(prev, key));
  const l0Truth: L0Truth = {
    onOpenMergedTask: () => { openedFromMergedRef.current = true; },
    scene: displayScene,
    ask,
    coordinatorNotice: (
      <CoordinatorNotice
        conversation={conversation}
        entries={conversationEntries}
        placement="rail"
        disconnected={disconnected}
        store={coordinatorStarts}
        onOpenAgentSettings={() => onOpenAgentSettings?.()}
        focusTarget=".board-rail-title"
        locale={uiLocale}
      />
    ),
    health: checkHealth,
    unbound: buildProjectUnlinkedTestsView(displayScene, uiLocale),
    activeFact: activeFilter === "problems" ? "failed"
      : activeFilter === "planned" ? "planned"
      : activeFilter === "untested_fact" ? "untested" : null,
    showProjectProblems: activeFilter === "problems",
    onSelectFact: (fact: BoardFact["key"]) =>
      toggleFilter(fact === "failed" ? "problems" : fact === "planned" ? "planned" : "untested_fact"),
  };
  const l1Unbound = nav.level === "L1" && l1RailVm
    ? buildUnboundTestsView(
        featureUnboundTests(displayScene, nav.featureId),
        l1RailVm.header.title,
        uiLocale,
        createAnchorChipFromBoard({ featureId: nav.featureId }, displayScene),
      )
    : null;

  const moveFeature = moveDialogTarget ? featureById.get(moveDialogTarget.featureId) : undefined;
  const draftAction = hudVm.actionControls.find(c => c.intent.code === "draft_board");
  const isMapEmpty = branchNodeVms.length === 0 && featureNodeVms.length === 0;
  const headerActionControls = hudVm.actionControls.filter(c => c.intent.code !== "draft_board");
  const draftMenuLabel = isDraftBusy ? draftButtonState.label : STRINGS.board.actions.draftBoard;
  const menuDraftAction =
    !isMapEmpty && draftAction
      ? {
          label: draftMenuLabel,
          disabled: !draftAction.intent.enabled || actionBusy || isDraftBusy,
          busy: isDraftBusy,
          title:
            localizeBoardDisabledReason(draftAction.intent.disabledReason, uiLocale) ?? undefined,
          onTrigger: () => void dispatchIntent(draftAction.intent),
        }
      : null;
  const isStacked = Boolean(layout?.areas.stacked);
  const isCompactHeader =
    viewport !== null ? isBoardHeaderCompact(viewport.containerWidthPx) : false;

  return (
    <section
      ref={boardViewRef}
      className="board-view"
      aria-label={`Board for ${project.name}`}
      aria-busy={isBoardUpdating || undefined}
      data-stacked={isStacked ? "true" : undefined}
      data-compact-header={isCompactHeader ? "true" : undefined}
      data-disconnected={disconnected ? "true" : undefined}
      data-board-updating={isBoardUpdating ? "true" : undefined}
    >
      <header className="board-header">
        <div className="board-header-row board-header-nav-row">
          <nav className="board-breadcrumbs" aria-label="Board navigation">
            {headerVm.breadcrumbs.map((crumb, idx) => (
              <span
                key={`${crumb.kind}-${idx}`}
                className={`board-crumb-wrap is-${crumb.role}`}
                data-crumb-role={crumb.role}
              >
                {idx > 0 && (
                  <span className="board-crumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                {crumb.intent ? (
                  <button
                    type="button"
                    className="board-crumb-btn"
                    disabled={!crumb.intent.enabled}
                    title={crumb.intent.disabledReason ?? crumb.title}
                    onClick={() => void dispatchIntent(crumb.intent!)}
                  >
                    {crumb.text}
                  </button>
                ) : (
                  <span
                    className={`board-crumb ${crumb.isCurrent ? "is-active" : ""}`}
                    aria-current={crumb.isCurrent ? "page" : undefined}
                    title={crumb.title}
                  >
                    {crumb.text}
                  </span>
                )}
              </span>
            ))}

            {headerVm.showEscHint && (
              <span className="board-esc-hint" title={STRINGS.board.escHintTitle}>
                Esc ↑
              </span>
            )}
          </nav>

          <div className="board-header-controls">
            <div className="board-lens-toggle" role="group" aria-label="Board view">
              {scene.map.intents.filter(intent => intent.code === "set_view").map(intent => (
                <button
                  key={intent.params.view}
                  type="button"
                  className={`board-lens-btn ${intent.params.view === view ? "is-active" : ""}`}
                  aria-pressed={intent.params.view === view}
                  disabled={!intent.enabled}
                  title={intent.disabledReason ?? undefined}
                  onClick={() => void dispatchIntent(intent)}
                >
                  {intent.params.view === "tree" ? STRINGS.board.views.tree : STRINGS.board.views.graph}
                </button>
              ))}
            </div>
            <div className="board-lens-toggle" role="group" aria-label="Map lens">
              {hudVm.lensControls.map(control => (
                <button
                  key={control.lens}
                  type="button"
                  className={`board-lens-btn ${control.active ? "is-active" : ""}`}
                  aria-pressed={control.active}
                  disabled={!control.intent.enabled}
                  title={control.intent.disabledReason ?? undefined}
                  onClick={() => void dispatchIntent(control.intent)}
                >
                  {control.label}
                </button>
              ))}
            </div>

            <div className="board-header-actions">
              {headerActionControls.map(control => (
                <button
                  key={control.intent.code}
                  type="button"
                  className={`btn btn-sm ${
                    control.tone === "primary" ? "btn-primary" : "btn-subtle"
                  }`}
                  disabled={!control.intent.enabled || actionBusy}
                  title={localizeBoardDisabledReason(control.intent.disabledReason, uiLocale) ?? undefined}
                  onClick={() => void dispatchIntent(control.intent)}
                >
                  {control.label}
                </button>
              ))}
              {(boardShare || menuDraftAction) && (
                <BoardShareMenu
                  share={boardShare}
                  draft={menuDraftAction}
                  action={syncAction}
                  onDispatch={intent => {
                    focusAfterSyncRef.current = true;
                    void boardSyncController.dispatch(project.id, intent);
                  }}
                  locale={uiLocale}
                />
              )}
            </div>
          </div>
        </div>

        <div className="board-header-row board-header-hud-row">
          <div className="board-counts" role="group" aria-label={STRINGS.boardFilters.groupLabel}>
            <div className="board-counts-group" data-board-filter-unit="features">
              <span
                className="board-counts-label"
                data-board-filter-unit="true"
                data-board-feature-count={scene.map.features.length}
                title={STRINGS.board.featureCount(scene.map.features.length)}
              >
                <span>{STRINGS.boardFilters.featuresPrefix}</span>
                <strong>{scene.map.features.length}</strong>
              </span>
              {hudVm.primaryFilters.map(pill => {
                const reason = pill.key === "verified" && pill.count === 0 ? scene.hud.verifiedReason : undefined;
                const pillTitle = STRINGS.boardFilters.featurePillTitle(pill.label, pill.count);
                const button = (
                <button
                  key={pill.key}
                  aria-describedby={reason ? "board-verified-reason" : undefined}
                  aria-label={pillTitle}
                  title={pillTitle}
                  type="button"
                  className={`board-filter-pill ${pill.active ? "is-active" : ""}`}
                  data-board-filter={pill.key}
                  data-filter-tone={pill.tone}
                  aria-pressed={pill.active}
                  onClick={() => {
                    setActiveFilter(prev => toggleBoardFilter(prev, pill.key));
                    setMoreMenuOpen(false);
                  }}
                >
                  <span>{pill.label}</span>
                  <strong>{pill.count}</strong>
                </button>
                );
                return reason ? (
                  <span key={pill.key} className="board-pill-reason">
                    {button}
                    <span id="board-verified-reason" role="tooltip" className="board-pill-tooltip">
                      {reason}
                    </span>
                  </span>
                ) : button;
              })}
            </div>

            <div ref={moreMenuRef} className="board-more-wrap">
              <button
                type="button"
                className={`board-filter-pill board-more-trigger ${
                  hudVm.activeMoreFilter ? "is-active" : ""
                }`}
                data-board-filter="more"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen(open => !open)}
              >
                <span>
                  {hudVm.activeMoreFilter
                    ? `${hudVm.activeMoreFilter.label} (${hudVm.activeMoreFilter.count})`
                    : STRINGS.boardFilters.more}
                </span>
                <span aria-hidden="true">▾</span>
              </button>

              {moreMenuOpen && (
                <div className="board-more-menu" role="menu">
                  {hudVm.moreFilters.map(item => (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={item.active}
                      className={`board-more-menu-item ${item.active ? "is-active" : ""}`}
                      data-board-filter={item.key}
                      onClick={() => {
                        setActiveFilter(prev => toggleBoardFilter(prev, item.key));
                        closeMoreMenu();
                      }}
                    >
                      <span>{item.label}</span>
                      <strong>{item.count}</strong>
                    </button>
                  ))}
                  {hudVm.activeFilter && (
                    <button
                      type="button"
                      role="menuitem"
                      className="board-more-menu-item is-clear"
                      data-board-filter="clear"
                      onClick={() => {
                        setActiveFilter(null);
                        closeMoreMenu();
                      }}
                    >
                      <span>{STRINGS.boardFilters.clearFilter}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {(publication || checkHealth) && (
            <div className="board-truth-badges">
              {publication && (
                <BoardPublicationBadge
                  publication={publication}
                  action={syncAction}
                  onDispatch={intent => {
                    focusAfterSyncRef.current = true;
                    void boardSyncController.dispatch(project.id, intent);
                  }}
                  ask={ask}
                  locale={uiLocale}
                />
              )}
              {checkHealth && <BoardHealthBadge health={checkHealth} ask={ask} locale={uiLocale} />}
            </div>
          )}

          <div className="board-run-meta">
            {isBoardUpdating && (
              <span
                className="board-meta-item is-updating"
                role="status"
                data-board-updating-label="true"
              >
                {STRINGS.board.updatingAfterMerge}
              </span>
            )}
            {isDraftBusy && !isMapEmpty && (
              <span
                className="board-meta-item is-updating"
                role="status"
                data-draft-progress="true"
              >
                {STRINGS.board.empty.draftBranchesProgress}
              </span>
            )}
            <span className="board-meta-item" title={`HEAD ${hudVm.head}`}>
              HEAD <code>{formatShortSha(hudVm.head)}</code>
            </span>
            {hudVm.tally && (
              <span
                className="board-meta-item"
                data-board-overview-tally="true"
                title={hudVm.tally}
              >
                {hudVm.tally}
              </span>
            )}
            {hudVm.running && (
              <span className="board-meta-item">
                {hudVm.runningVerify ? STRINGS.board.verifyingSampleMeta : STRINGS.board.runningTestsMeta}
              </span>
            )}
            {hudVm.lastRun ? (
              (() => {
                const formattedLastRunTime = formatLocalizedDateTime(hudVm.lastRun.startedAt);
                const lastRunTitle = formattedLastRunTime
                  ? `${hudVm.lastRun.text} (${formattedLastRunTime})`
                  : hudVm.lastRun.text;
                return (
                  <span
                    className={`board-meta-item is-last-run ${
                      hudVm.lastRun.isFailure ? "is-run-failure" : ""
                    }`}
                    title={lastRunTitle}
                  >
                    {hudVm.lastRun.text}
                  </span>
                );
              })()
            ) : !hudVm.running && !isDraftBusy ? (
              <span className="board-meta-item">{STRINGS.board.noRunsYet}</span>
            ) : null}
          </div>
        </div>

        {!isMapEmpty && draftFeedback && (
          <div className="board-draft-feedback">{draftFeedback}</div>
        )}

        {conflictNotice && (
          <div className="board-notice" role="status">
            <span>{conflictNotice}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setConflictNotice(null)}
              aria-label="Dismiss notice"
            >
              ×
            </button>
          </div>
        )}

        {actionError && (
          <div className="inline-error board-action-error" role="alert">
            <span>{actionError}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
      </header>

      <div ref={bodyRef} className="board-body" data-zoom-level={nav.level} data-lens={lens}>
        <div ref={mapPaneRef} className="board-map-pane" aria-label="Feature map">
          {(view === "graph" || !isMapEmpty) && trunkSentence && (
            <div className="board-trunk-line" data-wrapped={treeAsList && view === "tree" ? "true" : undefined} title={trunkSentence}>
              {trunkSentence}
            </div>
          )}
          {view === "graph" ? (
            <BoardGraph
              key={projectId}
              scene={displayScene}
              nav={nav}
              lens={lens}
              viewport={viewport}
              paneRef={mapPaneRef}
              projectName={project.name}
              mutationBusy={actionBusy}
              activeFilter={activeFilter}
              disconnected={disconnected}
              workItemsById={workItemsById}
              draftBusy={isDraftBusy}
              draftLabel={draftMenuLabel}
              onDispatchIntent={dispatchIntent}
            />
          ) : isMapEmpty ? (
            <div className="board-empty-map">
              <div className="board-empty-card">
                <h2>{STRINGS.board.empty.noFeaturesTitle}</h2>
                <p>{STRINGS.board.empty.noFeaturesBody}</p>
                {isDraftBusy && (
                  <p className="board-draft-progress" role="status" data-draft-progress="true">
                    {STRINGS.board.empty.draftOutlineProgress}
                  </p>
                )}

                {draftAction && (
                  <div className="board-empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-action="draft-board"
                      data-draft-phase={draftButtonState.phase}
                      disabled={!draftAction.intent.enabled || actionBusy || isDraftBusy}
                      aria-busy={isDraftBusy || undefined}
                      title={
                        localizeBoardDisabledReason(draftAction.intent.disabledReason, uiLocale) ??
                        undefined
                      }
                      onClick={() => void dispatchIntent(draftAction.intent)}
                    >
                      {draftButtonState.label}
                    </button>
                  </div>
                )}

                {draftFeedback && <div className="board-draft-feedback">{draftFeedback}</div>}
              </div>
            </div>
          ) : (
            <>
              {layout && treeAsList && (
                <BoardTreeList
                  label={`Feature tree for ${project.name}`}
                  scene={scene}
                  branches={branchNodeVms}
                  features={featureNodeVms}
                  selectedNode={selectedTreeNode}
                  focusedNode={treeHasFocus ? effectiveRovingNode : null}
                  tabStop={effectiveRovingNode}
                  highlightPath={highlightPath}
                  mutationBusy={actionBusy}
                  tooltip={activeSampleTooltip && { id: tooltipId, meta: activeSampleTooltip.meta }}
                  registerRef={registerTreeRef}
                  onDispatchIntent={intent => void dispatchIntent(intent)}
                  onKeyDown={handleTreeKeyDown}
                  onHover={(node, inside) =>
                    setHoveredNode(prev => (inside ? node : sameTreeNode(prev, node) ? null : prev))
                  }
                  onFocusNode={node => {
                    setTreeHasFocus(true);
                    setRovingNode(node);
                  }}
                  onLeave={() => setTreeHasFocus(false)}
                />
              )}
              {layout && !treeAsList && (
                <div
                  className={`board-map-canvas ${draggingFeatureId ? "is-dragging-feature" : ""}`}
                  role="tree"
                  aria-label={`Feature tree for ${project.name}`}
                  style={{
                    width: `${layout.canvas.widthPx}px`,
                    height: `${layout.canvas.heightPx}px`,
                  }}
                  onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setTreeHasFocus(false);
                    }
                  }}
                >
                  <svg
                    className="board-tree-svg"
                    width={layout.canvas.widthPx}
                    height={layout.canvas.heightPx}
                    viewBox={`0 0 ${layout.canvas.widthPx} ${layout.canvas.heightPx}`}
                  >
                    <g className="board-tree-edges" aria-hidden="true">
                      {layout.edges.map(edge => {
                        const edgeVm = edgeVmByKey.get(edge.key);
                        const highlighted = highlightPath?.edgeKeys.has(edge.key) ?? false;
                        return (
                          <path
                            key={edge.key}
                            className={`board-tree-edge ${highlighted ? "is-path-highlighted" : ""}`}
                            d={edge.px.pathD}
                            strokeWidth={edge.strokeWidthPx}
                            data-edge-kind={edge.kind}
                            data-weight-class={edge.weightClass}
                            data-salience={edgeVm?.effectiveSalience ?? "normal"}
                          />
                        );
                      })}
                    </g>

                    <g className="board-tree-twigs" aria-hidden="true">
                      {layout.features.map(posFeature => {
                        const featureVm = featureById.get(posFeature.featureId);
                        if (!featureVm?.nodeMarks.showSamples) return null;
                        const highlighted =
                          highlightPath?.twigFeatureIds.has(posFeature.featureId) ?? false;
                        return (
                          <g
                            key={`twigs-${posFeature.featureId}`}
                            data-filter-dimmed={featureVm.filterDimmed ? "true" : undefined}
                          >
                            {posFeature.twigBridge && (
                              <line
                                className={`board-tree-twig board-tree-twig-bridge ${highlighted ? "is-path-highlighted" : ""}`}
                                x1={posFeature.twigBridge.pxFrom.x}
                                y1={posFeature.twigBridge.pxFrom.y}
                                x2={posFeature.twigBridge.pxTo.x}
                                y2={posFeature.twigBridge.pxTo.y}
                                strokeWidth={BOARD_TWIG_STROKE_WIDTH_PX}
                                data-salience={featureVm.effectiveSalience}
                              />
                            )}
                            {posFeature.twigs.map((twig, idx) => (
                              <line
                                key={`twig-${posFeature.featureId}-${idx}`}
                                className={`board-tree-twig ${highlighted ? "is-path-highlighted" : ""}`}
                                x1={twig.pxFrom.x}
                                y1={twig.pxFrom.y}
                                x2={twig.pxTo.x}
                                y2={twig.pxTo.y}
                                strokeWidth={BOARD_TWIG_STROKE_WIDTH_PX}
                                data-salience={featureVm.effectiveSalience}
                              />
                            ))}
                          </g>
                        );
                      })}
                    </g>

                    <g className="board-tree-samples">
                      {layout.features.map(posFeature => {
                        const featureVm = featureById.get(posFeature.featureId);
                        if (!featureVm || !featureVm.nodeMarks.showSamples) return null;
                        const sampleVmById = new Map(
                          featureVm.samples.map(sample => [sample.sampleId, sample]),
                        );
                        const featureHoverNode: TreeNodeId = {
                          kind: "feature",
                          featureId: posFeature.featureId,
                        };
                        let minY = posFeature.pxRect.top;
                        let maxY = posFeature.pxRect.top + posFeature.pxRect.height;
                        let maxX = posFeature.pxRect.left + posFeature.pxRect.width;
                        for (const posSample of posFeature.samples) {
                          minY = Math.min(minY, posSample.alignedPoint.y - 10);
                          maxY = Math.max(maxY, posSample.alignedPoint.y + 10);
                          maxX = Math.max(maxX, posSample.alignedPoint.x + 10);
                        }
                        const bridgeLeft = posFeature.pxRect.left + posFeature.pxRect.width;
                        const bridgeWidth = Math.max(0, maxX - bridgeLeft);
                        return (
                          <g
                            key={`samples-${posFeature.featureId}`}
                            data-filter-dimmed={featureVm.filterDimmed ? "true" : undefined}
                          >
                            {bridgeWidth > 0 && (
                              <rect
                                x={bridgeLeft}
                                y={minY}
                                width={bridgeWidth}
                                height={Math.max(1, maxY - minY)}
                                fill="transparent"
                                pointerEvents="all"
                                onMouseEnter={() => setHoveredNode(featureHoverNode)}
                                onMouseLeave={() =>
                                  setHoveredNode(prev =>
                                    sameTreeNode(prev, featureHoverNode) ? null : prev,
                                  )
                                }
                              />
                            )}
                            {posFeature.samples.map(posSample => {
                              const sampleVm = sampleVmById.get(posSample.sampleId);
                              if (!sampleVm) return null;
                              const sampleNode: TreeNodeId = {
                                kind: "sample",
                                featureId: posSample.featureId,
                                sampleId: posSample.sampleId,
                              };
                              const nodeKey = treeNodeKey(sampleNode);
                              const sampleKey = sampleNodeKey(
                                posSample.featureId,
                                posSample.sampleId,
                              );
                              const selected = sameTreeNode(selectedTreeNode, sampleNode);
                              const highlighted = highlightPath?.sampleKeys.has(sampleKey) ?? false;
                              const isFocused =
                                treeHasFocus && sameTreeNode(effectiveRovingNode, sampleNode);
                              const isTooltipTarget =
                                activeSampleTooltip?.meta.featureId === posSample.featureId &&
                                activeSampleTooltip.meta.sampleId === posSample.sampleId;

                              return (
                                <g
                                  key={nodeKey}
                                  ref={registerTreeRef(nodeKey)}
                                  role="treeitem"
                                  tabIndex={tabIndices.get(nodeKey) ?? -1}
                                  aria-label={sampleVm.ariaLabel}
                                  aria-selected={selected}
                                  aria-describedby={isTooltipTarget ? tooltipId : undefined}
                                  className={[
                                    "board-sample-dot",
                                    selected ? "is-selected" : "",
                                    isFocused ? "is-focused" : "",
                                    highlighted ? "is-path-highlighted" : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" ")}
                                  data-feature-id={posSample.featureId}
                                  data-sample-id={posSample.sampleId}
                                  data-board-status={sampleVm.status.token.code}
                                  data-sample-planned={sampleVm.planned ? "true" : undefined}
                                  data-sample-shape={sampleVm.dotVisual.shape}
                                  data-salience={sampleVm.effectiveSalience}
                                  transform={`translate(${posSample.alignedPoint.x}, ${posSample.alignedPoint.y})`}
                                  onClick={() => {
                                    if (sampleVm.selectIntent) {
                                      void dispatchIntent(sampleVm.selectIntent);
                                    }
                                  }}
                                  onKeyDown={event => handleTreeKeyDown(sampleNode, event)}
                                  onMouseEnter={() => setHoveredNode(sampleNode)}
                                  onMouseLeave={() =>
                                    setHoveredNode(prev =>
                                      sameTreeNode(prev, sampleNode) ? null : prev,
                                    )
                                  }
                                  onFocus={() => {
                                    setTreeHasFocus(true);
                                    setRovingNode(sampleNode);
                                  }}
                                >
                                  <circle cx={0} cy={0} r={7.5} fill="transparent" />
                                  {(selected || isFocused) && (
                                    <circle
                                      className="board-sample-ring"
                                      cx={0}
                                      cy={0}
                                      r={8.5}
                                      fill="none"
                                    />
                                  )}
                                  <SampleDotGlyph visual={sampleVm.dotVisual} />
                                </g>
                              );
                            })}
                          </g>
                        );
                      })}
                    </g>
                  </svg>

                  <TrunkNode
                    trunkNode={trunkNodeVm}
                    positioned={layout.trunkNode}
                    selected={sameTreeNode(selectedTreeNode, { kind: "trunk" })}
                    highlighted={highlightPath?.trunk ?? false}
                    leaderHighlighted={Boolean(
                      highlightPath && highlightPath.branchIds.size > 0,
                    )}
                    tabIndex={tabIndices.get("trunk") ?? 0}
                    setNodeRef={registerTreeRef("trunk")}
                    onDispatchIntent={intent => void dispatchIntent(intent)}
                    onKeyDown={event => handleTreeKeyDown({ kind: "trunk" }, event)}
                    onMouseEnter={() => setHoveredNode({ kind: "trunk" })}
                    onMouseLeave={() =>
                      setHoveredNode(prev =>
                        sameTreeNode(prev, { kind: "trunk" }) ? null : prev,
                      )
                    }
                    onFocus={() => {
                      setTreeHasFocus(true);
                      setRovingNode({ kind: "trunk" });
                    }}
                  />

                  {layout.branches.map(positioned => {
                    const branch = branchById.get(positioned.branchId);
                    if (!branch) return null;
                    const branchNode: TreeNodeId = { kind: "branch", branchId: branch.branchId };
                    const nodeKey = treeNodeKey(branchNode);
                    const selected = sameTreeNode(selectedTreeNode, branchNode);
                    const highlighted = highlightPath?.branchIds.has(branch.branchId) ?? false;
                    const leaderHighlighted =
                      highlighted && Boolean(highlightPath && highlightPath.featureIds.size > 0);
                    const below = layout.branches
                      .map(other => other.pxRect.top + other.pxRect.height / 2 -
                        (positioned.pxRect.top + positioned.pxRect.height / 2))
                      .filter(distance => distance > 0);
                    return (
                      <BranchNode
                        subtitleLines={branchSubtitleLines(below.length ? Math.min(...below) : undefined)}
                        key={branch.branchId}
                        branch={branch}
                        positioned={positioned}
                        selected={selected}
                        highlighted={highlighted}
                        leaderHighlighted={leaderHighlighted}
                        tabIndex={tabIndices.get(nodeKey) ?? -1}
                        setNodeRef={registerTreeRef(nodeKey)}
                        onDispatchIntent={intent => void dispatchIntent(intent)}
                        onKeyDown={event => handleTreeKeyDown(branchNode, event)}
                        onMouseEnter={() => setHoveredNode(branchNode)}
                        onMouseLeave={() =>
                          setHoveredNode(prev =>
                            sameTreeNode(prev, branchNode) ? null : prev,
                          )
                        }
                        onFocus={() => {
                          setTreeHasFocus(true);
                          setRovingNode(branchNode);
                        }}
                      />
                    );
                  })}

                  {draggingFeatureId &&
                    layout.freePlaces.map((free, idx) => {
                      const key = `free-${idx}`;
                      const isDropTarget = dragOverTargetKey === key;
                      return (
                        <div
                          key={key}
                          className={`board-free-slot ${isDropTarget ? "is-drop-target" : ""}`}
                          style={{
                            left: `${free.pxRect.left}px`,
                            top: `${free.pxRect.top}px`,
                            width: `${free.pxRect.width}px`,
                            height: `${free.pxRect.height}px`,
                          }}
                          onDragOver={event => handleSlotDragOver(key, event)}
                          onDragLeave={() => {
                            if (dragOverTargetKey === key) setDragOverTargetKey(null);
                          }}
                          onDrop={event => handleSlotDrop(free.slot, event)}
                          aria-label="Open drop slot"
                        />
                      );
                    })}

                  {layout.features.map(positioned => {
                    const feature = featureById.get(positioned.featureId);
                    if (!feature) return null;
                    const featureNode: TreeNodeId = {
                      kind: "feature",
                      featureId: feature.featureId,
                    };
                    const nodeKey = treeNodeKey(featureNode);
                    const dropKey = `feature-${feature.featureId}`;
                    const selected = sameTreeNode(selectedTreeNode, featureNode);
                    const highlighted = highlightPath?.featureIds.has(feature.featureId) ?? false;
                    const leaderHighlighted =
                      highlightPath?.twigFeatureIds.has(feature.featureId) ?? false;
                    return (
                      <FeatureNode
                        key={feature.featureId}
                        feature={feature}
                        positioned={positioned}
                        canvasWidthPx={layout.canvas.widthPx}
                        selected={selected}
                        highlighted={highlighted}
                        leaderHighlighted={leaderHighlighted}
                        tabIndex={tabIndices.get(nodeKey) ?? -1}
                        mutationBusy={actionBusy}
                        isDragging={draggingFeatureId === feature.featureId}
                        isDropTarget={
                          dragOverTargetKey === dropKey &&
                          draggingFeatureId !== feature.featureId
                        }
                        setNodeRef={registerTreeRef(nodeKey)}
                        onDispatchIntent={intent => void dispatchIntent(intent)}
                        onKeyDown={event => handleTreeKeyDown(featureNode, event)}
                        onMouseEnter={() => setHoveredNode(featureNode)}
                        onMouseLeave={() =>
                          setHoveredNode(prev =>
                            sameTreeNode(prev, featureNode) ? null : prev,
                          )
                        }
                        onFocus={() => {
                          setTreeHasFocus(true);
                          setRovingNode(featureNode);
                        }}
                        onDragStart={event => {
                          setDraggingFeatureId(feature.featureId);
                          event.dataTransfer.setData("text/plain", feature.featureId);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragOver={event => handleSlotDragOver(dropKey, event)}
                        onDragLeave={() => {
                          if (dragOverTargetKey === dropKey) setDragOverTargetKey(null);
                        }}
                        onDrop={event => handleSlotDrop(positioned.slot, event)}
                        onDragEnd={() => {
                          setDraggingFeatureId(null);
                          setDragOverTargetKey(null);
                        }}
                      />
                    );
                  })}

                  {activeSampleTooltip && (
                    <div
                      id={tooltipId}
                      role="tooltip"
                      className={`board-sample-tooltip align-${activeSampleTooltip.position.alignX} place-${activeSampleTooltip.position.placeY}`}
                      style={{
                        left: `${activeSampleTooltip.position.leftPx}px`,
                        top: `${activeSampleTooltip.position.topPx}px`,
                        maxWidth: `${activeSampleTooltip.position.maxWidthPx}px`,
                      }}
                    >
                      <SampleTooltipContent meta={activeSampleTooltip.meta} locale={uiLocale} />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <aside
          className="board-rail-pane"
          data-panel-wide={rightPanelOverride && rightPanelWide ? "true" : undefined}
          onClickCapture={repeatClickGuard}
          style={layout && !isStacked ? { width: `${layout.areas.railArea.width}px` } : undefined}
          aria-label="Board detail rail"
        >
          {activeFilter === "unmapped" && !rightPanelOverride && <UnmappedFiles scene={scene} locale={uiLocale} />}
          <TaskConfirmationsContext.Provider value={taskConfirmations}>
            <QuestionShortAnswersContext.Provider value={questionShortAnswers}>
            {rightPanelOverride ? (
              rightPanelOverride
            ) : (
              <>
                {nav.level === "L0" && (
              <L0AttentionRail
                rail={l0RailVm}
                truth={l0Truth}
                mutationBusy={actionBusy}
                workItemsById={workItemsById}
                taskActivities={taskActivities}
                pendingDecisions={pendingDecisions}
                conversationEntries={conversationEntries}
                reviewLimit={reviewLimit}
                onDispatchIntent={intent => void dispatchIntent(intent)}
                onDispatchM8={handleDispatchM8Intent}
                onOpenTask={onOpenTask}
                onShowApproval={onShowApproval}
                onMessageTask={onMessageTask}
                disconnected={disconnected}
                connectionStatus={connectionStatus}
                onTakeBack={onTakeBackMerge}
                onLandLine={onLandLine}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
              />
            )}

            {nav.level === "branch" && branchRailVm && (
              <BranchRail
                key={`branch:${branchRailVm.branchId}`}
                rail={branchRailVm}
                onDispatchIntent={intent => void dispatchIntent(intent)}
              />
            )}

            {nav.level === "branch" && !branchRailVm && (
              <L0AttentionRail
                rail={l0RailVm}
                truth={l0Truth}
                mutationBusy={actionBusy}
                workItemsById={workItemsById}
                taskActivities={taskActivities}
                pendingDecisions={pendingDecisions}
                conversationEntries={conversationEntries}
                reviewLimit={reviewLimit}
                onDispatchIntent={intent => void dispatchIntent(intent)}
                onDispatchM8={handleDispatchM8Intent}
                onOpenTask={onOpenTask}
                onShowApproval={onShowApproval}
                onMessageTask={onMessageTask}
                disconnected={disconnected}
                connectionStatus={connectionStatus}
                onTakeBack={onTakeBackMerge}
                onLandLine={onLandLine}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
              />
            )}

            {nav.level === "L1" && l1RailVm && (
              <L1FeatureRail
                key={`L1:${l1RailVm.featureId}`}
                rail={l1RailVm}
                mutationBusy={actionBusy}
                workItemsById={workItemsById}
                taskActivities={taskActivities}
                pendingDecisions={pendingDecisions}
                conversationEntries={conversationEntries}
                reviewLimit={reviewLimit}
                onDispatchIntent={intent => void dispatchIntent(intent)}
                onDispatchM8={handleDispatchM8Intent}
                onJumpToSession={onJumpToSession}
                onOpenTask={onOpenTask}
                onShowApproval={onShowApproval}
                onMessageTask={onMessageTask}
                onTakeBack={onTakeBackMerge}
                onLandLine={onLandLine}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
                disconnected={disconnected}
                connectionStatus={connectionStatus}
                scene={scene}
                unbound={l1Unbound}
                ask={ask}
              />
            )}

            {nav.level === "L1" && !l1RailVm && (
              <L0AttentionRail
                rail={l0RailVm}
                truth={l0Truth}
                mutationBusy={actionBusy}
                workItemsById={workItemsById}
                taskActivities={taskActivities}
                pendingDecisions={pendingDecisions}
                conversationEntries={conversationEntries}
                reviewLimit={reviewLimit}
                onDispatchIntent={intent => void dispatchIntent(intent)}
                onDispatchM8={handleDispatchM8Intent}
                onOpenTask={onOpenTask}
                onShowApproval={onShowApproval}
                onMessageTask={onMessageTask}
                disconnected={disconnected}
                connectionStatus={connectionStatus}
                onTakeBack={onTakeBackMerge}
                onLandLine={onLandLine}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
              />
            )}

            {nav.level === "L2" && (
              <>
                {l2RailVm ? (
                  <L2SampleRail
                    key={`L2:${l2RailVm.featureId}:${l2RailVm.sampleId}`}
                    rail={l2RailVm}
                    onVerifySample={(featureId, sampleId) => void handleVerifySample(featureId, sampleId)}
                    onOpenTask={onOpenTask}
                    onDispatchIntent={intent => void dispatchIntent(intent)}
                  />
                ) : sampleState.kind === "error" || sampleState.kind === "not_found" ? (
                  <div className="board-rail-content" data-rail-level="L2">
                    <div className="board-rail-header">
                      <button
                        type="button"
                        className="board-back-link"
                        onClick={() =>
                          void dispatchIntent(
                            featureById.get(nav.featureId)?.selectIntent ?? {
                              code: "zoom_out",
                              enabled: true,
                              disabledReason: null,
                            },
                          )
                        }
                      >
                        ← {l1RailVm?.header.title ?? STRINGS.board.backToFeature}
                      </button>
                    </div>
                    <div className="board-rail-empty">
                      <p className="board-rail-empty-title">{STRINGS.board.l2.loadErrorTitle}</p>
                      <p className="board-rail-empty-meta">{sampleState.message}</p>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void fetchSampleScene(project.id, nav.featureId, nav.sampleId, true)
                        }
                      >
                        {STRINGS.board.l2.retry}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="board-rail-content" data-rail-level="L2">
                    <div className="board-rail-header">
                      <button
                        type="button"
                        className="board-back-link"
                        onClick={() =>
                          void dispatchIntent(
                            featureById.get(nav.featureId)?.selectIntent ?? {
                              code: "zoom_out",
                              enabled: true,
                              disabledReason: null,
                            },
                          )
                        }
                      >
                        ← {l1RailVm?.header.title ?? STRINGS.board.backToFeature}
                      </button>
                    </div>
                    <div className="board-rail-empty">
                      <p className="board-rail-empty-title">{STRINGS.board.l2.loading}</p>
                    </div>
                  </div>
                )}
              </>
            )}
              </>
            )}
            </QuestionShortAnswersContext.Provider>
          </TaskConfirmationsContext.Provider>
        </aside>
      </div>

      {boardComposer}

      {moveDialogTarget && moveFeature?.moveIntent && (
        <MoveFeatureDialog
          scene={scene}
          featureId={moveDialogTarget.featureId}
          fullNames={treeAsList && view === "tree"}
          busy={actionBusy}
          onConfirmMove={async slot => {
            await dispatchIntent({
              ...moveFeature.moveIntent!,
              params: {
                featureId: moveDialogTarget.featureId,
                expectedRev: moveDialogTarget.expectedRev,
                ...slot,
              },
            });
            setMoveDialogTarget(null);
          }}
          onClose={() => setMoveDialogTarget(null)}
          onRestoreFallback={() => {
            treeNodeRefs.current.get(treeNodeKey({ kind: "feature", featureId: moveDialogTarget.featureId }))?.focus();
          }}
        />
      )}
    </section>
  );
}
