import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import type {
  AgentChoice,
  AgentEvent,
  AgentSettings,
  BoardScene,
  CheckProfileRequest,
  CreateProfileRequest,
  M8ServerUpdate,
  Preset,
  Profile,
  ProfileCheckResult,
  ProviderChangeConfirmationRequired,
  PublicProfile,
  SendConversationMessageRequest,
  SelectCoordinatorResponse,
  TaskOutcome,
  UpdateAgentSettingsRequest,
  UpdateProfileRequest,
  UpdateProjectSettingsRequest,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import {
  ApiClientError,
  createApiClient,
  exchangePairingCredential,
  fetchBrowserSession,
  type PickDirectoryResult,
} from "./api/client.js";
import {
  createHttpM8Client,
  type UpdateCommitMessageResult,
} from "./api/m8-client.js";
import {
  getUnsavedCommitMessageTaskIds,
  type CommitMessageDraft,
} from "./state/commit-message.js";
import type { ActiveLineMerge } from "./state/merge-line.js";
import { createM8StubRuntime, type DemoConfig } from "./api/m8-stub.js";
import {
  connectSocketController,
  type ConnectionStatus,
  type SocketController,
  type WebServerMessage,
} from "./api/socket.js";
import { STRINGS } from "./i18n/strings.js";
import {
  createAddProjectFlowController,
  createInitialAddProjectFlowState,
  getAddProjectBusyLabel,
  isAddProjectBusy,
  type AddProjectFlowController,
  type AddProjectFlowState,
  type AddProjectOptions,
} from "./state/add-project.js";
import { initialBoardNav, type BoardAnchorSelection, type BoardNavState } from "./state/board.js";
import {
  boardNavEquals,
  isApprovalJumpReady,
  planApprovalNavigation,
} from "./state/approval-navigation.js";
import {
  buildDecisionsTrayViewModel,
  resolveDemoClockMs,
  resolveTaskRowClockIntervalMs,
} from "./state/m8-legibility.js";
import {
  advanceScopedDemoClock,
  DEMO_CLOCK_TICK_MS,
  demoClockAnchorEquals,
  type ScopedDemoClockAnchor,
} from "./state/demo-clock.js";
import {
  executePairingExchange,
  resolveStartupAuth,
  type AuthState,
} from "./state/browser-auth.js";
import { isConnectionDisconnected } from "./state/reconnect.js";
import {
  formatCoordinatorHeaderLabel,
  readCachedModelDisplayNames,
  refreshProjectAfterAppDefaultsSave,
  resolveCoordinatorHeaderModelId,
  resolveEffectiveCoordinatorChoice,
  formatProfileShortName,
  type AgentsSettingsScope,
} from "./state/agent-settings.js";
import type {
  CoordinatorAgentInfo,
  SelectCoordinatorOutcome,
} from "./state/m8-coordinator.js";
import {
  addComposerAnchor,
  buildConversationMessagePayload,
  removeComposerAnchor,
  type ComposerAnchorChip,
} from "./state/m8-anchors.js";
import { findWorkItemIdsNeedingFalsificationDiff } from "./state/m8-checks.js";
import { createDraftStore } from "./state/draft-store.js";
import { createUnreadRepliesStore, latestCoordinatorReplySeq } from "./state/unread-replies.js";
import {
  browserNotificationEnv,
  createTabPresence,
  createWaitingNotifier,
  notificationSetting,
  type WaitingNotice,
} from "./state/notifications.js";
import { tabTitle, totalWaiting } from "./state/waiting.js";
import { WaitingClockContext } from "./views/WaitingTime.js";
import {
  BOARD_FOCUS_FALLBACKS,
  computeShellLayout,
  CONVERSATION_FOCUS_FALLBACKS,
  resolveDrawerTabWrapIndex,
  resolveRightPanelWideForModeSwitch,
  RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR,
  shouldCloseRightPanelOnEscape,
  updateTaskMessageDraft,
} from "./state/m8-layout.js";
import {
  applyConversationOlderPage,
  applyConversationRefresh,
  applyCoordinatorSessionStatus,
  applyM8Frame,
  applyRestConversationEntry,
  applyCoordinatorStart,
  applyRestWorkItem,
  applySettingsSnapshot,
  applyTaskDetailSuccess,
  applyWorkItemsSnapshot,
  createInitialM8ProjectState,
  createInitialTaskDetailState,
  derivePendingDecisionsFromEntries,
  executeM8ProjectSync,
  executeTaskDetailLoad,
  executeTaskOutcomesRefresh,
  makeTaskDetailKey,
  selectTaskDetail,
  shouldRefetchTaskOutcomes,
  shouldRefetchWorkItemDetail,
  type M8ProjectState,
  type TaskDetailState,
} from "./state/m8-store.js";
import { groupWorkItemsForSidebar } from "./state/m8-tasks.js";
import { reviewLimitText } from "./state/review-limit.js";
import {
  applyTaskActivitySignal,
  clearAllTaskActivities,
  computeDiffTabRefetchDelayMs,
  createTaskActivityCoalescer,
  EMPTY_TASK_ACTIVITIES,
  getProjectTaskActivities,
  getTaskDiffRefreshFingerprint,
  type TaskActivityByProject,
  type TaskDiffFetchRecord,
} from "./state/task-activity.js";
import { deriveProjectRuns } from "./state/orchestration.js";
import {
  getProjectBoardView,
  getProjectMode,
  loadPreferences,
  resolveSelectedProjectId,
  savePreferences,
  setProjectBoardView,
  setProjectMode,
  type UiPreferences,
  type ViewMode,
} from "./state/preferences.js";
import { deriveProjectSessions } from "./state/viewModels.js";
import { initialWorkspace, reduceWorkspace } from "./state/workspace.js";
import { foldSessionEnvelopes } from "./state/events.js";
import { AddProjectDialog, GitInitOfferDialog } from "./views/AddProjectDialog.js";
import {
  CheckingSessionScreen,
  PairingScreen,
  ServerUnreachableScreen,
  SignInScreen,
} from "./views/AuthScreen.js";
import { jumpToApprovalCard } from "./views/approval-jump.js";
import { BoardView } from "./views/BoardView.js";
import { createCoordinatorRequestStore } from "./state/board-truth.js";
import { createCoordinatorStartStore } from "./state/coordinator-trouble.js";
import { AFTER_SETTINGS, restoreFocus } from "./state/focus.js";
import { createRepeatClickHandlers } from "./state/repeat-click.js";
import { confirmSameCoordinator, createCoordinatorConfirmStore, watchChangedCoordinator } from "./state/coordinator-confirm.js";
import { CoordinatorConfirmContext } from "./views/ConfirmChangedCoordinator.js";
import {
  createBoardM8IntentHandlersFromClient,
  shouldRefreshBoardForM8Update,
  type CachedBoardProjectState,
} from "./state/board-m8.js";
import { ConnectionBanner } from "./views/ConnectionBanner.js";
import type { CardActionCallbacks, TaskPanelTab } from "./views/ConversationCardView.js";
import { ConversationView } from "./views/ConversationView.js";
import { useUiLocale } from "./views/LanguageSwitcher.js";
import { MiddleHeader } from "./views/MiddleHeader.js";
import { ProjectSettingsDialog, type SettingsTab } from "./views/ProjectSettingsDialog.js";
import { Sidebar } from "./views/Sidebar.js";
import { TaskPanel, type TaskPanelProps } from "./views/TaskPanel.js";

/**
 * Renders the TaskPanel keyed by `workItem.id` so local draft, error, nudge, and busy state
 * reset cleanly whenever the user switches to a different Task.
 */
export function renderTaskPanelElement(props: TaskPanelProps): ReactElement {
  return <TaskPanel key={props.workItem.id} {...props} />;
}

function readBrowserStorage() {
  return typeof window !== "undefined" ? window.localStorage : undefined;
}

const NO_ANCHORS: readonly ComposerAnchorChip[] = [];

type RightPanelSelection =
  | { kind: "task"; taskId: string; tab: TaskPanelTab }
  | null;

function isM8ServerUpdate(message: unknown): message is M8ServerUpdate {
  if (typeof message !== "object" || message === null) return false;
  const type = (message as { type?: unknown }).type;
  return (
    type === "m8_ready" ||
    type === "m8_project_settings" ||
    type === "m8_conversation" ||
    type === "m8_conversation_entry" ||
    type === "m8_work_item"
  );
}

export function App({
  token,
  demoConfig = null,
  initialPairMode = false,
  initialPairingCredential = null,
}: {
  token: string | null;
  demoConfig?: DemoConfig | null;
  initialPairMode?: boolean;
  initialPairingCredential?: string | null;
}) {
  const uiLocale = useUiLocale();
  const [demoEnabled, setDemoEnabled] = useState(Boolean(demoConfig));
  const stubRuntime = useMemo(() => (demoEnabled ? createM8StubRuntime(demoConfig?.board) : null), [demoEnabled]);
  const [authState, setAuthState] = useState<AuthState>(() => {
    if (demoConfig) {
      return { kind: "authenticated", session: null, authMode: "cookie" };
    }
    if (initialPairMode) {
      return { kind: "pairing" };
    }
    return { kind: "checking" };
  });

  const [workspace, dispatch] = useReducer(reduceWorkspace, initialWorkspace);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    demoEnabled ? "Connected" : "Connecting",
  );
  const [preferences, setPreferences] = useState<UiPreferences>(() => {
    const loaded = loadPreferences(readBrowserStorage());
    if (!demoConfig) return loaded;
    let next = loaded;
    if (demoConfig.projectId) {
      next = { ...next, selectedProjectId: demoConfig.projectId };
      if (demoConfig.view) {
        next = setProjectMode(next, demoConfig.projectId, demoConfig.view);
      }
    } else if (demoConfig.view) {
      next = setProjectMode(next, loaded.selectedProjectId ?? "records", demoConfig.view);
    }
    return next;
  });

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const [sidebarCollapsedInChat, setSidebarCollapsedInChat] = useState(false);
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);
  const [taskDraftsById, setTaskDraftsById] = useState<Readonly<Record<string, string>>>({});
  const [commitDraftsById, setCommitDraftsById] = useState<
    Readonly<Record<string, CommitMessageDraft>>
  >({});
  const [commitRecheckingById, setCommitRecheckingById] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [activeLineMergeByProject, setActiveLineMergeByProject] = useState<
    Readonly<Record<string, ActiveLineMerge | null>>
  >({});

  const [agents, setAgents] = useState<readonly CoordinatorAgentInfo[]>([]);
  const [profiles, setProfiles] = useState<readonly (Profile | PublicProfile)[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [agentsUnavailable, setAgentsUnavailable] = useState(false);
  const [profilesUnavailable, setProfilesUnavailable] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [, setPresets] = useState<readonly Preset[]>([]);

  const [m8States, setM8States] = useState<ReadonlyMap<string, M8ProjectState>>(() => new Map());
  const [taskActivities, setTaskActivities] = useState<TaskActivityByProject>(
    () => EMPTY_TASK_ACTIVITIES,
  );
  const [m8LoadingByProject, setM8LoadingByProject] = useState<Readonly<Record<string, boolean>>>({});
  const [m8UnavailableByProject, setM8UnavailableByProject] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [m8ErrorByProject, setM8ErrorByProject] = useState<Readonly<Record<string, string | null>>>(
    {},
  );
  const [loadingOlderByProject, setLoadingOlderByProject] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [historyErrorByProject, setHistoryErrorByProject] = useState<
    Readonly<Record<string, string | null>>
  >({});

  const [rightPanel, setRightPanel] = useState<RightPanelSelection>(() =>
    demoConfig?.taskId ? { kind: "task", taskId: demoConfig.taskId, tab: "thread" } : null,
  );
  const [rightPanelWide, setRightPanelWide] = useState(false);
  const [taskDetailState, setTaskDetailState] = useState<TaskDetailState>(
    createInitialTaskDetailState,
  );
  const [fetchedWorkerEvents, setFetchedWorkerEvents] = useState<
    ReadonlyMap<string, readonly AgentEvent[]>
  >(() => new Map());
  const [fetchedWorkerEventTimestamps, setFetchedWorkerEventTimestamps] = useState<
    ReadonlyMap<string, readonly (string | undefined)[]>
  >(() => new Map());

  const draftStore = useMemo(
    () => createDraftStore(readBrowserStorage(), demoEnabled ? "demo." : ""),
    [demoEnabled],
  );
  const unreadRepliesStore = useMemo(
    () => createUnreadRepliesStore(readBrowserStorage(), demoEnabled ? "demo." : ""),
    [demoEnabled],
  );
  const [boardScenesByProject, setBoardScenesByProject] = useState<
    Readonly<Record<string, BoardScene | null>>
  >({});
  const [boardCacheByProject, setBoardCacheByProject] = useState<
    Readonly<Record<string, CachedBoardProjectState>>
  >({});
  const [m8BoardRefreshTick, setM8BoardRefreshTick] = useState(0);
  const [targetBoardAnchor, setTargetBoardAnchor] = useState<{
    featureId: string;
    sampleId?: string;
    nonce: number;
  } | null>(null);
  const anchorNonceRef = useRef(0);
  const [activeBoardNav, setActiveBoardNav] = useState<BoardNavState>(initialBoardNav);
  const [targetBoardNav, setTargetBoardNav] = useState<{
    nav: BoardNavState;
    nonce: number;
  } | null>(null);
  const boardNavNonceRef = useRef(0);
  const [boardComposerFocusNonce, setBoardComposerFocusNonce] = useState(0);
  const [decisionsTrayShowAll, setDecisionsTrayShowAll] = useState(false);
  const [pendingApprovalJump, setPendingApprovalJump] = useState<{
    cardId: string;
    nonce: number;
    closeRightPanel: boolean;
    expectedBoardNav: BoardNavState | null;
    expandTray: boolean;
  } | null>(null);
  const approvalJumpNonceRef = useRef(0);

  const [addProjectState, setAddProjectState] = useState<AddProjectFlowState>(
    createInitialAddProjectFlowState,
  );
  const addProjectControllerRef = useRef<AddProjectFlowController | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>("agents");
  const [settingsInitialAgentsScope, setSettingsInitialAgentsScope] =
    useState<AgentsSettingsScope>("project");
  const [settingsInitialHistorySessionId, setSettingsInitialHistorySessionId] =
    useState<string | null>(null);
  const [appAgentSettings, setAppAgentSettings] = useState<AgentSettings | null>(null);
  const [profileChecksByProfileId, setProfileChecksByProfileId] = useState<
    ReadonlyMap<string, ProfileCheckResult>
  >(() =>
    stubRuntime
      ? new Map(stubRuntime.initialProfileChecks.map(check => [check.profileId, check]))
      : new Map(),
  );
  const [pendingProviderChange, setPendingProviderChange] =
    useState<ProviderChangeConfirmationRequired | null>(null);
  const [pendingProviderChangeModel, setPendingProviderChangeModel] = useState<string | null>(null);

  // Read again after each check, whose names the settings keep.
  const cachedModelNames = useMemo(() => readCachedModelDisplayNames(), [profileChecksByProfileId]);
  const [repeatClickHandlers] = useState(createRepeatClickHandlers);
  useEffect(() => {
    if (!settingsOpen) return;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    return () => restoreFocus(opener, AFTER_SETTINGS);
  }, [settingsOpen]);

  const socketControllerRef = useRef<SocketController | null>(null);
  const handleUnauthorized = useCallback(() => {
    socketControllerRef.current?.notifyUnauthorized();
  }, []);

  const handleSignedOut = useCallback(() => {
    socketControllerRef.current?.stop();
    socketControllerRef.current = null;
    addProjectControllerRef.current?.closeFallbackDialog();
    addProjectControllerRef.current?.declineGitInit();
    addProjectControllerRef.current?.dismissError();
    setSettingsOpen(false);
    setPendingProviderChange(null);
    setPendingProviderChangeModel(null);
    setConnectionStatus("Connecting");
    setAuthState({ kind: "signed_out" });
  }, []);

  const pairAttemptedRef = useRef(false);
  useEffect(() => {
    if (demoEnabled || !initialPairMode || pairAttemptedRef.current) return;
    pairAttemptedRef.current = true;
    let cancelled = false;
    void executePairingExchange({
      credential: initialPairingCredential,
      exchange: exchangePairingCredential,
      onSuccessNavigate: () => {
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", "/");
        }
      },
    }).then(result => {
      if (cancelled) return;
      if (result.status === "ok") {
        setAuthState({ kind: "authenticated", session: result.session, authMode: "cookie" });
      } else {
        setAuthState({ kind: "pair_failed", failure: result.failure });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [demoEnabled, initialPairMode, initialPairingCredential]);

  const checkStartupSession = useCallback(async () => {
    setAuthState({ kind: "checking" });
    const next = await resolveStartupAuth({
      checkSession: fetchBrowserSession,
      legacyToken: token,
    });
    setAuthState(next);
  }, [token]);

  const startupCheckedRef = useRef(false);
  useEffect(() => {
    if (demoEnabled || initialPairMode || startupCheckedRef.current) return;
    startupCheckedRef.current = true;
    void checkStartupSession();
  }, [checkStartupSession, demoEnabled, initialPairMode]);

  useEffect(() => {
    if (demoEnabled || authState.kind !== "unreachable") return;
    const timer = setTimeout(() => {
      void checkStartupSession();
    }, 2000);
    return () => clearTimeout(timer);
  }, [authState.kind, checkStartupSession, demoEnabled]);

  const isAuthenticated = demoEnabled || authState.kind === "authenticated";
  const currentBrowserSession = authState.kind === "authenticated" ? authState.session : null;
  const effectiveBearerToken =
    authState.kind === "authenticated" && authState.authMode === "legacy_token" ? token : null;

  const api = useMemo(
    () =>
      stubRuntime
        ? stubRuntime.api
        : isAuthenticated
          ? createApiClient(effectiveBearerToken, { onUnauthorized: handleUnauthorized })
          : null,
    [effectiveBearerToken, handleUnauthorized, isAuthenticated, stubRuntime],
  );
  const m8Client = useMemo(
    () =>
      stubRuntime
        ? stubRuntime.m8
        : isAuthenticated
          ? createHttpM8Client(effectiveBearerToken, { onUnauthorized: handleUnauthorized })
          : null,
    [effectiveBearerToken, handleUnauthorized, isAuthenticated, stubRuntime],
  );
  // Confirming a changed profile is selecting the coordinator the project already has.
  const confirmCoordinatorRef = useRef<(projectId: string) => Promise<void>>(async () => {});
  const coordinatorConfirms = useMemo(
    () => createCoordinatorConfirmStore(projectId => confirmCoordinatorRef.current(projectId)),
    [m8Client],
  );
  const m8 = useMemo(
    () => m8Client && watchChangedCoordinator(m8Client, coordinatorConfirms.refused),
    [m8Client, coordinatorConfirms],
  );

  const selectedProjectId = useMemo(
    () => resolveSelectedProjectId(workspace.projects, preferences.selectedProjectId),
    [workspace.projects, preferences.selectedProjectId],
  );

  const selectedProject = useMemo(
    () => workspace.projects.find(project => project.id === selectedProjectId) ?? null,
    [workspace.projects, selectedProjectId],
  );

  const selectedProjectIdRef = useRef<string | null>(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const activeAnchors = useSyncExternalStore(
    draftStore.subscribe,
    () => (selectedProjectId ? draftStore.get(selectedProjectId).anchors : NO_ANCHORS),
    () => NO_ANCHORS,
  );

  const rightPanelRef = useRef<RightPanelSelection>(rightPanel);
  rightPanelRef.current = rightPanel;
  const rightPanelOpenerRef = useRef<HTMLElement | null>(null);
  const rightPanelContainerRef = useRef<HTMLElement | null>(null);
  const wasRightPanelOpenRef = useRef(false);
  const closedRightPanelByEscapeRef = useRef(false);
  const lastRequestedTaskKeyRef = useRef<string | null>(null);
  const syncSeqRef = useRef(0);
  const activeSyncIdByProjectRef = useRef<Map<string, number>>(new Map());
  const taskDetailReqSeqRef = useRef(0);
  const taskDetailLatestReqRef = useRef<Map<string, number>>(new Map());
  const taskDetailAcceptedRevRef = useRef<Map<string, number>>(new Map());
  const diffFetchRecordByTaskKeyRef = useRef<Map<string, TaskDiffFetchRecord>>(new Map());
  const m8StatesRef = useRef(m8States);
  m8StatesRef.current = m8States;
  const taskActivitiesRef = useRef(taskActivities);
  taskActivitiesRef.current = taskActivities;
  const taskOutcomesReqSeqRef = useRef(0);
  const taskOutcomesLatestReqRef = useRef<Map<string, number>>(new Map());
  const prefetchedFalsificationKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    savePreferences(readBrowserStorage(), preferences);
  }, [preferences]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const updateProjectM8State = useCallback(
    (projectId: string, updater: (prev: M8ProjectState) => M8ProjectState) => {
      setM8States(prev => {
        const next = new Map(prev);
        const current = next.get(projectId) ?? createInitialM8ProjectState(projectId);
        next.set(projectId, updater(current));
        return next;
      });
    },
    [],
  );

  const loadTaskDetail = useCallback(
    async (projectId: string, taskId: string, showLoading: boolean) => {
      if (!m8 || !api) return;
      const key = makeTaskDetailKey(projectId, taskId);
      const requestId = ++taskDetailReqSeqRef.current;
      taskDetailLatestReqRef.current.set(key, requestId);
      lastRequestedTaskKeyRef.current = key;
      const liveItem = m8StatesRef.current
        .get(projectId)
        ?.workItems.find(item => item.id === taskId);
      const liveFingerprint = getTaskDiffRefreshFingerprint(
        getProjectTaskActivities(taskActivitiesRef.current, projectId)?.get(taskId),
      );
      diffFetchRecordByTaskKeyRef.current.set(key, {
        requestedFingerprint: liveFingerprint,
        requestedWorkState: liveItem?.state ?? null,
        requestedCandidateSha: liveItem?.candidateSha ?? null,
        lastFetchAtMs: Date.now(),
      });

      await executeTaskDetailLoad({
        projectId,
        taskId,
        requestId,
        showLoading,
        isLatestRequest: (taskKey, reqId) => taskDetailLatestReqRef.current.get(taskKey) === reqId,
        getAcceptedRevision: taskKey => taskDetailAcceptedRevRef.current.get(taskKey) ?? -1,
        recordAcceptedRevision: (taskKey, revision) => {
          taskDetailAcceptedRevRef.current.set(taskKey, revision);
        },
        fetchDetail: (projId, id) => m8.getWorkItemDetail(projId, id),
        fetchSessionEvents: async sessionId => {
          const envelopes = await api.getSessionEvents(sessionId);
          const folded = foldSessionEnvelopes(envelopes);
          if (taskDetailLatestReqRef.current.get(key) === requestId) {
            setFetchedWorkerEventTimestamps(prev => {
              const next = new Map(prev);
              next.set(sessionId, folded.timestamps);
              return next;
            });
          }
          return folded.events;
        },
        updateDetailState: updater => setTaskDetailState(updater),
        onWorkItem: (projId, workItem, revision) => {
          updateProjectM8State(projId, state => applyRestWorkItem(state, workItem, revision));
        },
        onSessionEvents: (sessionId, events) => {
          setFetchedWorkerEvents(prev => {
            const next = new Map(prev);
            next.set(sessionId, events);
            return next;
          });
        },
      });
    },
    [api, m8, updateProjectM8State],
  );

  const refreshTaskOutcomes = useCallback(
    async (projectId: string) => {
      if (!m8) return;
      const requestId = ++taskOutcomesReqSeqRef.current;
      taskOutcomesLatestReqRef.current.set(projectId, requestId);

      await executeTaskOutcomesRefresh({
        projectId,
        requestId,
        isLatestRequest: (projId, reqId) => taskOutcomesLatestReqRef.current.get(projId) === reqId,
        fetchOutcomes: projId => m8.listTaskOutcomes(projId),
        updateState: updateProjectM8State,
        onSuccess: projId => setM8ErrorByProject(prev => ({ ...prev, [projId]: null })),
        onError: (projId, error) => setM8ErrorByProject(prev => ({ ...prev, [projId]: error })),
      });
    },
    [m8, updateProjectM8State],
  );

  const syncProjectM8 = useCallback(
    async (projectId: string) => {
      if (!m8) return;
      const syncId = ++syncSeqRef.current;
      activeSyncIdByProjectRef.current.set(projectId, syncId);
      taskOutcomesLatestReqRef.current.set(projectId, ++taskOutcomesReqSeqRef.current);
      setHistoryErrorByProject(prev => ({ ...prev, [projectId]: null }));

      await executeM8ProjectSync({
        projectId,
        syncId,
        isCurrentSync: (projId, id) => activeSyncIdByProjectRef.current.get(projId) === id,
        fetchSnapshots: async projId => {
          const [conversation, settings, workItems, taskOutcomes] = await Promise.all([
            m8.getConversation(projId),
            m8.getProjectSettings(projId),
            m8.listWorkItems(projId),
            m8.listTaskOutcomes(projId).catch(err => {
              if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
                return [] as TaskOutcome[];
              }
              throw err;
            }),
          ]);
          return { conversation, settings, workItems, taskOutcomes };
        },
        updateState: updateProjectM8State,
        setLoading: (projId, loading) =>
          setM8LoadingByProject(prev => ({ ...prev, [projId]: loading })),
        setUnavailable: (projId, unavailable) =>
          setM8UnavailableByProject(prev => ({ ...prev, [projId]: unavailable })),
        setError: (projId, error) => setM8ErrorByProject(prev => ({ ...prev, [projId]: error })),
      });
    },
    [m8, updateProjectM8State],
  );

  const refreshCatalog = useCallback(async () => {
    if (!api) return;
    setCatalogLoading(true);
    setCatalogError(null);
    const [agentsResult, profilesResult, presetsResult, runsResult] = await Promise.all([
      api.listAgents(),
      api.listProfiles(),
      api.listPresets(),
      api.listRuns(),
    ]);
    setAgents(agentsResult.data as CoordinatorAgentInfo[]);
    setProfiles(profilesResult.data);
    setAgentsUnavailable(agentsResult.notImplemented);
    setProfilesUnavailable(profilesResult.notImplemented);
    setPresets(presetsResult.data);
    if (!runsResult.notImplemented && !runsResult.error) {
      dispatch({ type: "runs_loaded", runs: runsResult.data });
    }
    const errors = [agentsResult.error, profilesResult.error].filter(Boolean);
    setCatalogError(errors.length > 0 ? errors.join("; ") : null);
    setCatalogLoading(false);
  }, [api]);

  useEffect(() => {
    if (!api) return;
    void refreshCatalog();
  }, [api, refreshCatalog]);

  useEffect(() => {
    const activityCoalescer = createTaskActivityCoalescer({
      onCommit: signal => setTaskActivities(prev => applyTaskActivitySignal(prev, signal)),
    });

    const handleMessage = (message: WebServerMessage) => {
      if (message.type === "board_m8") {
        if (shouldRefreshBoardForM8Update(message, selectedProjectIdRef.current)) {
          setM8BoardRefreshTick(tick => tick + 1);
        }
        return;
      }

      if (isM8ServerUpdate(message)) {
        if (message.type === "m8_ready") {
          activityCoalescer.clearAll();
          setTaskActivities(clearAllTaskActivities());
          const activeId = selectedProjectIdRef.current;
          if (activeId) {
            void syncProjectM8(activeId);
            if (shouldRefreshBoardForM8Update(message, activeId)) {
              setM8BoardRefreshTick(tick => tick + 1);
            }
          }
          const openPanel = rightPanelRef.current;
          if (activeId && openPanel?.kind === "task") {
            void loadTaskDetail(activeId, openPanel.taskId, false);
          }
          return;
        }

        const frameProjectId =
          message.type === "m8_project_settings"
            ? message.settings.projectId
            : message.type === "m8_conversation"
              ? message.conversation.projectId
              : message.type === "m8_conversation_entry"
                ? message.entry.projectId
                : message.workItem.projectId;

        updateProjectM8State(frameProjectId, state => applyM8Frame(state, message));

        if (shouldRefreshBoardForM8Update(message, selectedProjectIdRef.current)) {
          setM8BoardRefreshTick(tick => tick + 1);
        }

        if (frameProjectId === selectedProjectIdRef.current && shouldRefetchTaskOutcomes(message)) {
          void refreshTaskOutcomes(frameProjectId);
        }

        const openPanel = rightPanelRef.current;
        if (
          frameProjectId === selectedProjectIdRef.current &&
          openPanel?.kind === "task" &&
          shouldRefetchWorkItemDetail(openPanel.taskId, message)
        ) {
          void loadTaskDetail(frameProjectId, openPanel.taskId, false);
        }
        return;
      }

      if (message.type === "project_waiting") {
        dispatch(message);
        return;
      }

      if (message.type === "m8_task_activity") {
        activityCoalescer.push(message);
        return;
      }

      if (message.type === "session") {
        setM8States(prev => {
          let changed = false;
          const next = new Map(prev);
          for (const [projectId, projectState] of prev) {
            const updated = applyCoordinatorSessionStatus(projectState, message.session);
            if (updated !== projectState) {
              next.set(projectId, updated);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }

      dispatch(message);
    };

    if (stubRuntime) {
      socketControllerRef.current = null;
      const disconnect = stubRuntime.connect(handleMessage, status => setConnectionStatus(status));
      return () => {
        activityCoalescer.dispose();
        disconnect();
      };
    }
    if (!isAuthenticated) {
      return () => {
        activityCoalescer.dispose();
      };
    }
    const controller = connectSocketController(effectiveBearerToken, handleMessage, status =>
      setConnectionStatus(status),
    );
    socketControllerRef.current = controller;
    return () => {
      activityCoalescer.dispose();
      if (socketControllerRef.current === controller) {
        socketControllerRef.current = null;
      }
      controller.stop();
    };
  }, [effectiveBearerToken, isAuthenticated, loadTaskDetail, refreshTaskOutcomes, stubRuntime, syncProjectM8, updateProjectM8State]);

  useEffect(() => {
    if (!selectedProjectId || !m8) return;
    void syncProjectM8(selectedProjectId);
  }, [m8, selectedProjectId, syncProjectM8]);

  useEffect(() => {
    if (!selectedProjectId || !m8 || rightPanel?.kind !== "task") {
      lastRequestedTaskKeyRef.current = null;
      setTaskDetailState(prev => selectTaskDetail(prev, null, null));
      return;
    }
    setTaskDetailState(prev => selectTaskDetail(prev, selectedProjectId, rightPanel.taskId));
    const requestKey = makeTaskDetailKey(selectedProjectId, rightPanel.taskId);
    if (
      taskDetailState.detailsByTaskKey.has(requestKey) ||
      lastRequestedTaskKeyRef.current === requestKey
    ) {
      return;
    }
    lastRequestedTaskKeyRef.current = requestKey;
    void loadTaskDetail(selectedProjectId, rightPanel.taskId, true);
  }, [loadTaskDetail, m8, rightPanel, selectedProjectId, taskDetailState.detailsByTaskKey]);

  const activeM8State = selectedProjectId
    ? (m8States.get(selectedProjectId) ?? createInitialM8ProjectState(selectedProjectId))
    : null;
  const activeTaskActivities = getProjectTaskActivities(taskActivities, selectedProjectId);
  const taskOutcomes = activeM8State?.taskOutcomes;

  // Refetch a Task's detail when entering the Diff tab with a stale detail (older than the
  // latest known step or changed-file count), throttled while running, and once after the
  // worker has ended — without requesting on every render or looping on lagging answers.
  const openDiffTaskId = rightPanel?.kind === "task" && rightPanel.tab === "diff" ? rightPanel.taskId : null;
  const openDiffWorkItem = openDiffTaskId
    ? activeM8State?.workItems.find(item => item.id === openDiffTaskId)
    : undefined;
  const openDiffDetail =
    selectedProjectId && openDiffTaskId
      ? taskDetailState.detailsByTaskKey.get(makeTaskDetailKey(selectedProjectId, openDiffTaskId))
      : undefined;
  const openDiffFingerprint = openDiffTaskId
    ? getTaskDiffRefreshFingerprint(activeTaskActivities?.get(openDiffTaskId))
    : null;
  const activeDiffTabKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedProjectId || !m8 || !openDiffTaskId) {
      activeDiffTabKeyRef.current = null;
      return;
    }
    const taskKey = makeTaskDetailKey(selectedProjectId, openDiffTaskId);
    const enteringDiffTab = activeDiffTabKeyRef.current !== taskKey;
    activeDiffTabKeyRef.current = taskKey;

    const nowMs = Date.now();
    const delayMs = computeDiffTabRefetchDelayMs({
      isDiffTabOpen: true,
      hasDetail: openDiffDetail !== undefined,
      detailUnfinished: Boolean(openDiffDetail?.unfinished),
      detailWorkState: openDiffDetail?.workItem.state ?? null,
      detailCandidateSha: openDiffDetail?.workItem.candidateSha ?? null,
      liveWorkState: openDiffWorkItem?.state ?? null,
      liveCandidateSha: openDiffWorkItem?.candidateSha ?? null,
      liveFingerprint: openDiffFingerprint,
      lastRequest: diffFetchRecordByTaskKeyRef.current.get(taskKey) ?? null,
      enteringDiffTab,
      nowMs,
    });
    if (delayMs === null) return;

    let cancelled = false;
    const triggerFetch = () => {
      if (cancelled) return;
      void loadTaskDetail(selectedProjectId, openDiffTaskId, false);
    };

    if (delayMs === 0) {
      triggerFetch();
      return () => {
        cancelled = true;
      };
    }

    const timerId = window.setTimeout(triggerFetch, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [
    loadTaskDetail,
    m8,
    openDiffDetail,
    openDiffFingerprint,
    openDiffTaskId,
    openDiffWorkItem?.candidateSha,
    openDiffWorkItem?.state,
    selectedProjectId,
  ]);

  const projectTaskDetailsByWorkItemId = useMemo(() => {
    const map = new Map<string, WorkItemDetailResponse>();
    if (!selectedProjectId) return map;
    for (const detail of taskDetailState.detailsByTaskKey.values()) {
      if (detail.workItem.projectId === selectedProjectId) {
        map.set(detail.workItem.id, detail);
      }
    }
    return map;
  }, [selectedProjectId, taskDetailState.detailsByTaskKey]);

  useEffect(() => {
    if (!selectedProjectId || !m8 || !activeM8State) return;
    const needed = findWorkItemIdsNeedingFalsificationDiff({
      projectId: selectedProjectId,
      entries: activeM8State.entries,
      workItems: activeM8State.workItems,
      detailsByTaskKey: taskDetailState.detailsByTaskKey,
      openTaskId: rightPanel?.kind === "task" ? rightPanel.taskId : null,
    });
    if (needed.length === 0) return;

    let cancelled = false;
    for (const { workItemId, candidateSha } of needed) {
      const fetchKey = `${selectedProjectId}:${workItemId}:${candidateSha}`;
      if (prefetchedFalsificationKeysRef.current.has(fetchKey)) continue;
      prefetchedFalsificationKeysRef.current.add(fetchKey);
      void m8
        .getWorkItemDetail(selectedProjectId, workItemId)
        .then(detail => {
          if (cancelled) return;
          setTaskDetailState(
            prev => applyTaskDetailSuccess(prev, selectedProjectId, workItemId, 0, detail).state,
          );
        })
        .catch(() => {
          // Best-effort background diff lookup for Task-scoped Ready card falsification.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [
    activeM8State,
    m8,
    rightPanel,
    selectedProjectId,
    taskDetailState.detailsByTaskKey,
  ]);

  const activePendingDecisions = useMemo(
    () =>
      activeM8State?.pendingDecisions ??
      derivePendingDecisionsFromEntries(activeM8State?.entries ?? []),
    [activeM8State?.pendingDecisions, activeM8State?.entries],
  );
  const taskGroups = useMemo(
    () => groupWorkItemsForSidebar(activeM8State?.workItems ?? [], activePendingDecisions),
    [activeM8State?.workItems, activePendingDecisions],
  );
  const unsavedCommitTaskIds = useMemo(
    () => getUnsavedCommitMessageTaskIds(activeM8State?.workItems ?? [], commitDraftsById),
    [activeM8State?.workItems, commitDraftsById],
  );

  const activeConvLoaded = (activeM8State?.conversationSnapshotRev ?? -1) >= 0;
  const activeEntries = activeM8State?.entries ?? [];

  // One shared live clock for Sidebar, ConversationTaskRow, and ConversationLiveBar so
  // every surface reads the exact same start time and ticks together.
  const isDisconnected = isConnectionDisconnected(connectionStatus, demoEnabled);
  const [sharedRealClockMs, setSharedRealClockMs] = useState(() => Date.now());
  const sharedClockIntervalMs = useMemo(
    () =>
      demoEnabled
        ? DEMO_CLOCK_TICK_MS
        : isDisconnected
          ? null
          : resolveTaskRowClockIntervalMs({
              workItems: activeM8State?.workItems ?? [],
              pendingDecisions: activePendingDecisions,
              acceptanceChecks: activeM8State?.conversation?.acceptanceChecks,
              coordinator: activeM8State?.conversation?.coordinator ?? null,
              taskActivities: activeTaskActivities,
              nowMs: sharedRealClockMs,
            }),
    [
      demoEnabled,
      isDisconnected,
      activeM8State?.workItems,
      activePendingDecisions,
      activeM8State?.conversation?.acceptanceChecks,
      activeM8State?.conversation?.coordinator,
      activeTaskActivities,
      sharedRealClockMs,
    ],
  );
  useEffect(() => {
    if (sharedClockIntervalMs === null) return;
    setSharedRealClockMs(Date.now());
    const id = window.setInterval(() => setSharedRealClockMs(Date.now()), sharedClockIntervalMs);
    return () => window.clearInterval(id);
  }, [sharedClockIntervalMs, selectedProjectId]);

  const [sharedDemoClockAnchor, setSharedDemoClockAnchor] =
    useState<ScopedDemoClockAnchor | null>(null);
  const stableDemoClockMs = useMemo(
    () =>
      demoEnabled
        ? resolveDemoClockMs(
            activeM8State?.workItems ?? [],
            activeEntries,
            stubRuntime?.now() ?? sharedRealClockMs,
            activeM8State?.conversation?.acceptanceChecks,
          )
        : sharedRealClockMs,
    [
      demoEnabled,
      activeM8State?.workItems,
      activeEntries,
      stubRuntime,
      sharedRealClockMs,
      activeM8State?.conversation?.acceptanceChecks,
    ],
  );
  const sharedDemoClockStep = useMemo(
    () =>
      advanceScopedDemoClock(sharedDemoClockAnchor, {
        enabled: demoEnabled,
        scopeKey: activeConvLoaded ? selectedProjectId : null,
        stableDemoMs: stableDemoClockMs,
        realNowMs: sharedRealClockMs,
      }),
    [
      sharedDemoClockAnchor,
      demoEnabled,
      activeConvLoaded,
      selectedProjectId,
      stableDemoClockMs,
      sharedRealClockMs,
    ],
  );
  useEffect(() => {
    if (!demoClockAnchorEquals(sharedDemoClockAnchor, sharedDemoClockStep.anchor)) {
      setSharedDemoClockAnchor(sharedDemoClockStep.anchor);
    }
  }, [sharedDemoClockAnchor, sharedDemoClockStep.anchor]);
  const sharedNowMs = sharedDemoClockStep.nowMs;

  // A later run of the same Task is not a recheck of the edited message.
  useEffect(() => {
    const finished = (activeM8State?.workItems ?? []).filter(
      item => commitRecheckingById[item.id] && item.state !== "working" && item.state !== "queued",
    );
    if (finished.length === 0) return;
    setCommitRecheckingById(prev => {
      const next = { ...prev };
      for (const item of finished) delete next[item.id];
      return next;
    });
  }, [activeM8State?.workItems, commitRecheckingById]);

  const mode = getProjectMode(preferences, selectedProjectId);

  const seenReplySeq = useSyncExternalStore(
    unreadRepliesStore.subscribe,
    () => (selectedProjectId ? unreadRepliesStore.getSeenSeq(selectedProjectId) : 0),
    () => 0,
  );
  useEffect(() => {
    if (!selectedProjectId || mode !== "chat" || !activeConvLoaded) return;
    const latestSeq = latestCoordinatorReplySeq(activeEntries);
    if (latestSeq > 0) unreadRepliesStore.markSeen(selectedProjectId, latestSeq);
  }, [activeConvLoaded, activeEntries, mode, selectedProjectId, unreadRepliesStore]);
  const hasUnreadReplies =
    mode === "board" &&
    Boolean(selectedProjectId) &&
    latestCoordinatorReplySeq(activeEntries) > seenReplySeq;

  const agentNames = useMemo(
    () => new Map(agents.map(agent => [agent.id, agent.name])),
    [agents],
  );
  const profileNames = useMemo(
    () => new Map(profiles.map(profile => [profile.id, profile.name])),
    [profiles],
  );

  const sessionVms = useMemo(
    () => deriveProjectSessions(workspace, selectedProjectId, { agentNames, profileNames }),
    [workspace, selectedProjectId, agentNames, profileNames, uiLocale],
  );

  const legacyRuns = useMemo(
    () => deriveProjectRuns(workspace, selectedProjectId),
    [workspace, selectedProjectId],
  );

  const shellLayout = useMemo(
    () =>
      computeShellLayout(viewportWidth, mode, rightPanel !== null, {
        sidebarCollapsedInChat,
      }),
    [viewportWidth, mode, rightPanel, sidebarCollapsedInChat],
  );

  const captureRightPanelOpener = useCallback(() => {
    if (rightPanelRef.current !== null || typeof document === "undefined") return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      rightPanelOpenerRef.current = active;
    }
  }, []);

  const handleCloseRightPanel = useCallback(() => {
    setRightPanel(null);
    setRightPanelWide(false);
  }, []);

  const handleChangeTaskDraft = useCallback((taskId: string, draft: string) => {
    setTaskDraftsById(prev => updateTaskMessageDraft(prev, taskId, draft));
  }, []);

  const handleChangeCommitMessageDraft = useCallback(
    (taskId: string, draft: CommitMessageDraft | null) => {
      setCommitDraftsById(prev => {
        if (!draft) {
          if (!(taskId in prev)) return prev;
          const { [taskId]: _removed, ...rest } = prev;
          return rest;
        }
        return { ...prev, [taskId]: draft };
      });
    },
    [],
  );

  const handleBoardNavChange = useCallback((nextNav: BoardNavState) => {
    setActiveBoardNav(prev => (boardNavEquals(prev, nextNav) ? prev : nextNav));
  }, []);

  function handleSelectProject(projectId: string) {
    setPreferences(prev => ({ ...prev, selectedProjectId: projectId || null }));
    rightPanelOpenerRef.current = null;
    setRightPanel(null);
    setRightPanelWide(false);
    setActiveBoardNav(initialBoardNav);
    setTargetBoardNav(null);
    setDecisionsTrayShowAll(false);
    setPendingApprovalJump(null);
    setTaskDetailState(prev => selectTaskDetail(prev, null, null));
    setPendingProviderChange(null);
    setPendingProviderChangeModel(null);
  }

  function handleChangeMode(nextMode: ViewMode) {
    setPendingApprovalJump(null);
    setRightPanelWide(prev => resolveRightPanelWideForModeSwitch(prev, nextMode));
    setPreferences(prev => setProjectMode(prev, selectedProjectId, nextMode));
  }

  function handleOpenTask(taskId: string, tab: TaskPanelTab = "thread") {
    captureRightPanelOpener();
    setRightPanel({ kind: "task", taskId, tab });
    if (selectedProjectId) {
      setTaskDetailState(prev => selectTaskDetail(prev, selectedProjectId, taskId));
      void loadTaskDetail(selectedProjectId, taskId, true);
    }
    if (tab === "land" && commitDraftsById[taskId]?.editing && typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        const editor = document.querySelector<HTMLElement>('[data-commit-editor="true"]');
        editor?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const input = document.querySelector<HTMLInputElement>('[data-commit-input="subject"]');
        input?.focus();
      });
    }
  }

  async function handleAddProject(path: string, options?: AddProjectOptions) {
    if (!api) return;
    const project = await api.addProject(path, options);
    dispatch({ type: "project_added", project });
    setPreferences(prev =>
      setProjectMode({ ...prev, selectedProjectId: project.id }, project.id, "chat"),
    );
    setRightPanel(null);
    setRightPanelWide(false);
  }

  async function handlePickDirectory(): Promise<PickDirectoryResult> {
    if (!api) return { status: "error" };
    return api.pickDirectory();
  }

  const handleAddProjectRef = useRef(handleAddProject);
  handleAddProjectRef.current = handleAddProject;
  const handlePickDirectoryRef = useRef(handlePickDirectory);
  handlePickDirectoryRef.current = handlePickDirectory;

  useEffect(() => {
    const initial = createInitialAddProjectFlowState();
    setAddProjectState(initial);
    const controller = createAddProjectFlowController({
      initialState: initial,
      onAdd: (path, options) => handleAddProjectRef.current(path, options),
      onPickDirectory: () => handlePickDirectoryRef.current(),
      onStateChange: setAddProjectState,
    });
    addProjectControllerRef.current = controller;
    return () => {
      controller.dispose();
      if (addProjectControllerRef.current === controller) {
        addProjectControllerRef.current = null;
      }
    };
  }, [demoEnabled]);

  const handleStartAddProject = useCallback(() => {
    void addProjectControllerRef.current?.startAddProject();
  }, []);

  const handleAcceptGitInit = useCallback(() => {
    void addProjectControllerRef.current?.acceptGitInit();
  }, []);

  const handleDeclineGitInit = useCallback(() => {
    addProjectControllerRef.current?.declineGitInit();
  }, []);

  const handleDismissAddProjectError = useCallback(() => {
    addProjectControllerRef.current?.dismissError();
  }, []);

  const handleCloseAddProjectFallback = useCallback(() => {
    addProjectControllerRef.current?.closeFallbackDialog();
  }, []);

  function applySelectedCoordinator(projectId: string, data: SelectCoordinatorResponse) {
    updateProjectM8State(projectId, state => {
      const next = applySettingsSnapshot(state, { revision: data.revision, settings: data.settings });
      return {
        ...next,
        conversation: data.conversation,
        conversationMetaRev: Math.max(next.conversationMetaRev, data.revision),
      };
    });
  }

  async function handleSelectCoordinator(
    choice: AgentChoice,
    confirmationToken?: string,
  ): Promise<SelectCoordinatorOutcome> {
    if (!m8 || !selectedProjectId) return "noop";
    const res = await m8.selectCoordinator(selectedProjectId, {
      profileId: choice.profileId,
      ...(choice.model ? { model: choice.model } : {}),
      ...(confirmationToken ? { providerChangeConfirmation: confirmationToken } : {}),
    });
    if (res.status === "confirmation_required") {
      setPendingProviderChange(res.confirmation);
      setPendingProviderChangeModel(choice.model ?? null);
      setSettingsInitialTab("agents");
      setSettingsInitialAgentsScope("project");
      setSettingsOpen(true);
      return "confirmation_required";
    }
    setPendingProviderChange(null);
    setPendingProviderChangeModel(null);
    applySelectedCoordinator(selectedProjectId, res.data);
    return "updated";
  }

  async function handleUpdateSettings(payload: UpdateProjectSettingsRequest) {
    if (!m8 || !selectedProjectId) return;
    const res = await m8.updateProjectSettings(selectedProjectId, payload);
    updateProjectM8State(selectedProjectId, state => applySettingsSnapshot(state, res));
  }

  const handleGetAgentSettings = useMemo(
    () => (api ? () => api.getAgentSettings() : undefined),
    [api],
  );
  const handleUpdateAgentSettings = useMemo(
    () =>
      api
        ? async (payload: UpdateAgentSettingsRequest) => {
            const response = await api.updateAgentSettings(payload);
            setAppAgentSettings(response.settings);
            const activeProjectId = selectedProjectIdRef.current;
            if (activeProjectId && m8) {
              await refreshProjectAfterAppDefaultsSave({
                projectId: activeProjectId,
                getProjectSettings: projId => m8.getProjectSettings(projId),
                getConversation: projId => m8.getConversation(projId),
                updateProjectState: updateProjectM8State,
              });
            }
            return response;
          }
        : undefined,
    [api, m8, updateProjectM8State],
  );
  const handleListProfileChecks = useMemo(
    () =>
      api
        ? async () => {
            const checks = await api.listProfileChecks();
            setProfileChecksByProfileId(
              new Map(checks.map(check => [check.profileId, check])),
            );
            return checks;
          }
        : undefined,
    [api],
  );
  const handleRefreshProfiles = useCallback(async () => {
    if (!api) return;
    const profilesResult = await api.listProfiles();
    if (!profilesResult.notImplemented && !profilesResult.error) {
      setProfiles(profilesResult.data);
    }
  }, [api]);
  const handleAddAntigravityAccount = useCallback(
    async (name: string) => {
      if (!api) throw new Error("API unavailable");
      const created = await api.createProfile({
        name,
        agentId: "antigravity",
        env: [],
        ownSignIn: true,
      });
      setProfiles(prev => [...prev, created]);
      return created;
    },
    [api],
  );
  const antigravitySignInApi = useMemo(
    () =>
      api
        ? {
            getProfileSignIn: (id: string) => api.getProfileSignIn(id),
            startProfileSignIn: (id: string) => api.startProfileSignIn(id),
            answerProfileSignIn: (id: string, payload: Parameters<typeof api.answerProfileSignIn>[1]) =>
              api.answerProfileSignIn(id, payload),
            cancelProfileSignIn: (id: string) => api.cancelProfileSignIn(id),
            signOutProfile: (id: string) => api.signOutProfile(id),
            deleteProfile: (id: string) => handleDeleteProfile(id),
          }
        : undefined,
    [api],
  );
  const handleCheckProfile = useMemo(
    () =>
      api
        ? async (profileId: string, payload?: CheckProfileRequest) => {
            const result = await api.checkProfile(profileId, payload);
            setProfileChecksByProfileId(prev => {
              const next = new Map(prev);
              next.set(result.profileId, result);
              return next;
            });
            return result;
          }
        : undefined,
    [api],
  );

  async function handleCreateProfile(payload: CreateProfileRequest) {
    if (!api) throw new Error("API unavailable");
    const created = await api.createProfile(payload);
    setProfiles(prev => [...prev, created]);
    return created;
  }

  async function handleUpdateProfile(id: string, payload: UpdateProfileRequest) {
    if (!api) throw new Error("API unavailable");
    const updated = await api.updateProfile(id, payload);
    setProfiles(prev => prev.map(p => (p.id === id ? updated : p)));
    setProfileChecksByProfileId(prev => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    return updated;
  }

  async function handleDeleteProfile(id: string) {
    if (!api) throw new Error("API unavailable");
    await api.deleteProfile(id);
    setProfiles(prev => prev.filter(p => p.id !== id));
    setProfileChecksByProfileId(prev => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }

  async function handleLoadEarlier() {
    if (!m8 || !selectedProjectId || !activeM8State?.nextBeforeSeq) return;
    const projectId = selectedProjectId;
    const beforeSeq = activeM8State.nextBeforeSeq;
    setLoadingOlderByProject(prev => ({ ...prev, [projectId]: true }));
    setHistoryErrorByProject(prev => ({ ...prev, [projectId]: null }));
    try {
      const page = await m8.getConversation(projectId, { beforeSeq });
      updateProjectM8State(projectId, state => applyConversationOlderPage(state, page));
    } catch (err) {
      setHistoryErrorByProject(prev => ({
        ...prev,
        [projectId]:
          err instanceof Error ? err.message : STRINGS.conversation.loadEarlierFailed,
      }));
    } finally {
      setLoadingOlderByProject(prev => ({ ...prev, [projectId]: false }));
    }
  }

  async function handleSendConversationMessage(
    text: string,
    anchors: readonly ComposerAnchorChip[],
    options?: { route?: SendConversationMessageRequest["route"] },
  ) {
    if (!m8 || !selectedProjectId) return;
    const payload = buildConversationMessagePayload(text, anchors, options);
    const entry = await m8.sendConversationMessage(selectedProjectId, payload);
    updateProjectM8State(selectedProjectId, state => applyRestConversationEntry(state, entry));
  }

  // One store per client, so a request sent from the Board stays sent while the person moves around.
  const sendToCoordinatorRef = useRef<(projectId: string, text: string) => Promise<string | void>>(async () => {});
  sendToCoordinatorRef.current = async (projectId, text) => {
    if (!m8) throw new Error(STRINGS.board.m8.actionFailedFallback);
    // Not through the composer: what the person has drafted and anchored stays as it is.
    const payload = buildConversationMessagePayload(text, [], { route: "coordinator" });
    const entry = await m8.sendConversationMessage(projectId, payload);
    updateProjectM8State(projectId, state => applyRestConversationEntry(state, entry));
    // Before the button says "Sent": whether this message still waits. The live update may be late.
    await m8.getConversation(projectId).then(
      response => updateProjectM8State(projectId, state => applyCoordinatorStart(state, response)),
      () => {}, // The request is sent all the same, and the live update follows.
    );
    return entry.id;
  };
  const coordinatorRequests = useMemo(
    () => createCoordinatorRequestStore((projectId, text) => sendToCoordinatorRef.current(projectId, text)),
    [m8],
  );
  const chosenCoordinator = resolveEffectiveCoordinatorChoice(activeM8State?.settings, activeM8State?.conversation);
  const chosenCoordinatorKey = chosenCoordinator && `${chosenCoordinator.profileId}\n${chosenCoordinator.model ?? ""}`;
  useEffect(() => {
    if (selectedProjectId && chosenCoordinatorKey) coordinatorRequests.clearNoCoordinator(selectedProjectId);
  }, [chosenCoordinatorKey, coordinatorRequests, selectedProjectId]);

  confirmCoordinatorRef.current = async projectId => {
    if (!m8) throw new Error(STRINGS.board.m8.actionFailedFallback);
    const settings = (projectId === selectedProjectId ? activeM8State?.settings : null) ??
      (await m8.getProjectSettings(projectId)).settings;
    applySelectedCoordinator(projectId, await confirmSameCoordinator(m8, settings));
  };
  const chosenProfile = profiles.find(profile => profile.id === chosenCoordinator?.profileId);
  const chosenProfileName = chosenProfile
    ? formatProfileShortName(chosenProfile, agents.find(agent => agent.id === chosenProfile.agentId))
    : chosenCoordinator?.profileId ?? "";
  const reportedCoordinator = activeM8State?.conversation?.coordinator;
  const coordinatorConfirm = useMemo(
    () => selectedProjectId
      ? {
          store: coordinatorConfirms, projectId: selectedProjectId, profileName: chosenProfileName,
          coordinator: reportedCoordinator,
        }
      : null,
    [coordinatorConfirms, selectedProjectId, chosenProfileName, reportedCoordinator],
  );

  const startCoordinatorRef = useRef<(projectId: string) => Promise<void>>(async () => {});
  startCoordinatorRef.current = async projectId => {
    if (!m8) throw new Error(STRINGS.board.m8.actionFailedFallback);
    const response = await m8.startCoordinator(projectId);
    updateProjectM8State(projectId, state => applyCoordinatorStart(state, response));
  };
  const coordinatorStarts = useMemo(
    () => createCoordinatorStartStore(projectId => startCoordinatorRef.current(projectId)),
    [m8],
  );

  async function handleStopCoordinatorTurn(turnId: string) {
    if (!m8 || !selectedProjectId) {
      throw new Error("M8 API unavailable");
    }
    const projectId = selectedProjectId;
    try {
      const response = await m8.stopCoordinatorTurn(projectId, { turnId });
      void m8
        .getConversation(projectId)
        .then(convRes =>
          updateProjectM8State(projectId, state => applyConversationRefresh(state, convRes)),
        )
        .catch(() => {});
      return response;
    } catch (err) {
      void m8
        .getConversation(projectId)
        .then(convRes =>
          updateProjectM8State(projectId, state => applyConversationRefresh(state, convRes)),
        )
        .catch(() => {});
      throw err;
    }
  }

  const cardCallbacks: CardActionCallbacks = {
    onOpenTask: handleOpenTask,

    async onResolveApproval(cardId, optionId) {
      if (!m8 || !selectedProjectId) return;
      const updatedEntry = await m8.resolveApprovalCard(selectedProjectId, cardId, { optionId });
      updateProjectM8State(selectedProjectId, state =>
        applyRestConversationEntry(state, updatedEntry),
      );
      if (rightPanel?.kind === "task") {
        void loadTaskDetail(selectedProjectId, rightPanel.taskId, false);
      }
      setM8BoardRefreshTick(tick => tick + 1);
    },

    async onAnswerQuestion(cardId, text) {
      if (!m8 || !selectedProjectId) return;
      const projectId = selectedProjectId;
      const answerEntry = await m8.answerQuestionCard(projectId, cardId, { text });
      updateProjectM8State(projectId, state => applyRestConversationEntry(state, answerEntry));
      try {
        const [convRes, workItemsRes] = await Promise.all([
          m8.getConversation(projectId),
          m8.listWorkItems(projectId),
        ]);
        updateProjectM8State(projectId, state => {
          let next = applyConversationRefresh(state, convRes);
          next = applyWorkItemsSnapshot(next, workItemsRes, { onlyWhenNotSyncing: true });
          return next;
        });
      } catch (err) {
        setM8ErrorByProject(prev => ({
          ...prev,
          [projectId]: err instanceof Error ? err.message : "Failed to load project conversation",
        }));
      }
      if (rightPanel?.kind === "task") {
        void loadTaskDetail(projectId, rightPanel.taskId, false);
      }
      setM8BoardRefreshTick(tick => tick + 1);
    },

    async onReassignRoute(currentWorkItemId, routeCardId, target) {
      if (!m8 || !selectedProjectId) return;
      const projectId = selectedProjectId;
      const updatedCard = await m8.reassignWorkItem(
        projectId,
        currentWorkItemId,
        "target" in target
          ? { routeCardId, target: target.target }
          : { routeCardId, targetWorkItemId: target.targetWorkItemId },
      );
      updateProjectM8State(projectId, state => applyRestConversationEntry(state, updatedCard));
      if ("target" in target) {
        void m8
          .getConversation(projectId)
          .then(convRes =>
            updateProjectM8State(projectId, state => applyConversationRefresh(state, convRes)),
          )
          .catch(() => {});
      }
      if (rightPanel?.kind === "task") {
        void loadTaskDetail(projectId, rightPanel.taskId, false);
      }
    },

    async onLandTask(taskId, candidateSha, confirm) {
      if (!m8 || !selectedProjectId) {
        throw new Error("M8 API unavailable");
      }
      const res = await m8.landWorkItem(selectedProjectId, taskId, {
        candidateSha,
        ...(confirm?.confirmChecksUnavailable ? { confirmChecksUnavailable: true } : {}),
        ...(confirm?.confirmPartialChecks ? { confirmPartialChecks: true } : {}),
        ...(confirm?.confirmUnreviewed ? { confirmUnreviewed: true } : {}),
        ...(confirm?.confirmAcceptanceFailed ? { confirmAcceptanceFailed: true } : {}),
      });
      if (res.status === "confirmation_required") {
        if (res.confirmation.candidateSha !== candidateSha) {
          void m8
            .listWorkItems(selectedProjectId)
            .then(list =>
              updateProjectM8State(selectedProjectId, state =>
                applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
              ),
            )
            .catch(() => {});
          if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
            void loadTaskDetail(selectedProjectId, taskId, false);
          }
        }
        return { status: "confirmation_required", confirmation: res.confirmation };
      }
      if (res.status === "candidate_changed") {
        const list = await m8.listWorkItems(selectedProjectId);
        updateProjectM8State(selectedProjectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        );
        if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
          void loadTaskDetail(selectedProjectId, taskId, false);
        }
        throw new Error(STRINGS.task.candidateChangedNotice);
      }
      updateProjectM8State(selectedProjectId, state => applyRestWorkItem(state, res.workItem));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(selectedProjectId, taskId, false);
      }
      setM8BoardRefreshTick(tick => tick + 1);
      return { status: "accepted" };
    },

    async onLandLine(taskId, candidates) {
      if (!m8 || !selectedProjectId) {
        throw new Error("M8 API unavailable");
      }
      const projectId = selectedProjectId;
      const activeMerge: ActiveLineMerge = { taskIds: candidates.map(c => c.workItemId) };
      setActiveLineMergeByProject(prev => ({ ...prev, [projectId]: activeMerge }));
      try {
        const result = await m8.landLine(projectId, taskId, { candidates });
        const list = await m8.listWorkItems(projectId);
        updateProjectM8State(projectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        );
        void refreshTaskOutcomes(projectId);
        if (rightPanel?.kind === "task") {
          void loadTaskDetail(projectId, rightPanel.taskId, false);
        }
        setM8BoardRefreshTick(tick => tick + 1);
        return result;
      } finally {
        setActiveLineMergeByProject(prev =>
          prev[projectId] === activeMerge ? { ...prev, [projectId]: null } : prev,
        );
      }
    },

    async onTakeBackMerge(taskId) {
      if (!m8 || !selectedProjectId) {
        throw new Error("M8 API unavailable");
      }
      const projectId = selectedProjectId;
      try {
        const workItem = await m8.takeBackMerge(projectId, taskId);
        updateProjectM8State(projectId, state => applyRestWorkItem(state, workItem));
      } catch (err) {
        const code = err instanceof ApiClientError ? err.code : undefined;
        if (code !== "merge_started" && code !== "no_pending_merge") throw err;
        const list = await m8.listWorkItems(projectId);
        updateProjectM8State(projectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        );
        // With nothing left to take back, the refreshed Task says the rest.
        if (code === "merge_started") throw new Error(STRINGS.mergeWait.alreadyStarted);
      }
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(projectId, taskId, false);
      }
      setM8BoardRefreshTick(tick => tick + 1);
    },

    async onRunHostCheckTask(taskId, candidateSha) {
      if (!m8 || !selectedProjectId) {
        throw new Error("M8 API unavailable");
      }
      const res = await m8.runHostCheckWorkItem(selectedProjectId, taskId, { candidateSha });
      if (res.status === "candidate_changed") {
        const list = await m8.listWorkItems(selectedProjectId);
        updateProjectM8State(selectedProjectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        );
        if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
          void loadTaskDetail(selectedProjectId, taskId, false);
        }
        throw new Error(res.error.error || STRINGS.task.candidateChangedNotice);
      }
      updateProjectM8State(selectedProjectId, state => applyRestWorkItem(state, res.workItem));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(selectedProjectId, taskId, false);
      }
    },

    async onRebaseRetestTask(taskId, candidateSha) {
      if (!m8 || !selectedProjectId) return;
      const res = await m8.rebaseRetestWorkItem(selectedProjectId, taskId, { candidateSha });
      if (res.status === "candidate_changed") {
        const list = await m8.listWorkItems(selectedProjectId);
        updateProjectM8State(selectedProjectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        );
        if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
          void loadTaskDetail(selectedProjectId, taskId, false);
        }
        throw new Error(STRINGS.task.candidateChangedNotice);
      }
      updateProjectM8State(selectedProjectId, state => applyRestWorkItem(state, res.workItem));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(selectedProjectId, taskId, false);
      }
    },

    async onCancelTask(taskId) {
      if (!m8 || !selectedProjectId) return;
      const updated = await m8.cancelWorkItem(selectedProjectId, taskId);
      updateProjectM8State(selectedProjectId, state => applyRestWorkItem(state, updated));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(selectedProjectId, taskId, false);
      }
    },

    async onDiscardTask(taskId) {
      if (!m8 || !selectedProjectId) return;
      const updated = await m8.discardWorkItem(selectedProjectId, taskId);
      updateProjectM8State(selectedProjectId, state => applyRestWorkItem(state, updated));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(selectedProjectId, taskId, false);
      }
    },
  };

  const boardM8Handlers = m8
    ? createBoardM8IntentHandlersFromClient(m8, {
        onOpenTask: (workItemId, tab) => handleOpenTask(workItemId, tab),
        onApprovalResolved: updatedEntry => {
          updateProjectM8State(updatedEntry.projectId, state =>
            applyRestConversationEntry(state, updatedEntry),
          );
          if (rightPanel?.kind === "task") {
            void loadTaskDetail(updatedEntry.projectId, rightPanel.taskId, false);
          }
        },
        onQuestionAnswered: (projectId, _cardId, answerEntry) => {
          updateProjectM8State(projectId, state => applyRestConversationEntry(state, answerEntry));
          void Promise.all([m8.getConversation(projectId), m8.listWorkItems(projectId)])
            .then(([convRes, workItemsRes]) => {
              updateProjectM8State(projectId, state => {
                let next = applyConversationRefresh(state, convRes);
                next = applyWorkItemsSnapshot(next, workItemsRes, { onlyWhenNotSyncing: true });
                return next;
              });
            })
            .catch(err => {
              setM8ErrorByProject(prev => ({
                ...prev,
                [projectId]:
                  err instanceof Error ? err.message : "Failed to load project conversation",
              }));
            });
          if (rightPanel?.kind === "task") {
            void loadTaskDetail(projectId, rightPanel.taskId, false);
          }
        },
        onLandAccepted: workItem => {
          updateProjectM8State(workItem.projectId, state => applyRestWorkItem(state, workItem));
          void refreshTaskOutcomes(workItem.projectId);
          if (rightPanel?.kind === "task" && rightPanel.taskId === workItem.id) {
            void loadTaskDetail(workItem.projectId, workItem.id, false);
          }
        },
      })
    : undefined;

  async function handleMessageTask(taskId: string, text: string) {
    if (!m8 || !selectedProjectId) return;
    await m8.messageWorkItem(selectedProjectId, taskId, { text });
    await Promise.all([
      loadTaskDetail(selectedProjectId, taskId, false),
      m8.listWorkItems(selectedProjectId).then(res =>
        updateProjectM8State(selectedProjectId, state =>
          applyWorkItemsSnapshot(state, res, { onlyWhenNotSyncing: true }),
        ),
      ),
    ]);
    setM8BoardRefreshTick(tick => tick + 1);
  }

  async function handleUpdateCommitMessage(
    taskId: string,
    payload: { candidateSha: string; subject: string; body?: string },
  ): Promise<UpdateCommitMessageResult> {
    if (!m8 || !selectedProjectId) {
      return { status: "refused", code: "other", message: "M8 API unavailable" };
    }
    const projectId = selectedProjectId;
    const res = await m8.updateWorkItemCommitMessage(projectId, taskId, payload);
    if (res.status === "accepted") {
      setCommitRecheckingById(prev => ({ ...prev, [taskId]: true }));
      updateProjectM8State(projectId, state => applyRestWorkItem(state, res.workItem));
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(projectId, taskId, false);
      }
      setM8BoardRefreshTick(tick => tick + 1);
      return res;
    }
    if (
      res.code === "candidate_changed" ||
      res.code === "task_not_ready" ||
      res.code === "queued_follow_up" ||
      res.code === "host_check_running"
    ) {
      void m8.listWorkItems(projectId).then(list =>
        updateProjectM8State(projectId, state =>
          applyWorkItemsSnapshot(state, list, { onlyWhenNotSyncing: true }),
        ),
      ).catch(() => {});
      if (rightPanel?.kind === "task" && rightPanel.taskId === taskId) {
        void loadTaskDetail(projectId, taskId, false);
      }
    }
    return res;
  }

  function handleAskAgentFromBoard(_promptText: string, anchor?: BoardAnchorSelection) {
    if (!selectedProjectId) return;
    if (anchor) {
      draftStore.setAnchors(
        selectedProjectId,
        addComposerAnchor(draftStore.get(selectedProjectId).anchors, anchor),
      );
    }
    setBoardComposerFocusNonce(nonce => nonce + 1);
  }

  function handleJumpToSessionFromBoard(sessionId: string) {
    const task = activeM8State?.workItems.find(item => item.sessionId === sessionId);
    if (task) {
      handleOpenTask(task.id, "thread");
      return;
    }
    setSettingsInitialTab("history");
    setSettingsInitialHistorySessionId(sessionId);
    setSettingsOpen(true);
  }

  function handleOpenBoardAnchor(target: { featureId: string; sampleId?: string }) {
    if (!selectedProjectId) return;
    anchorNonceRef.current += 1;
    setTargetBoardAnchor({ ...target, nonce: anchorNonceRef.current });
    setRightPanelWide(prev => resolveRightPanelWideForModeSwitch(prev, "board"));
    setPreferences(prev => setProjectMode(prev, selectedProjectId, "board"));
  }

  function renderRightPanelContent(onBoardMode: boolean): ReactNode {
    if (!rightPanel) return null;

    const workItem = activeM8State?.workItems.find(item => item.id === rightPanel.taskId);
    if (!workItem) return null;

    const liveEvents = workItem.sessionId ? workspace.timelines.get(workItem.sessionId) : undefined;
    const liveTimestamps = workItem.sessionId
      ? workspace.timelineTimestamps.get(workItem.sessionId)
      : undefined;
    const initialEvents = workItem.sessionId ? fetchedWorkerEvents.get(workItem.sessionId) : undefined;
    const initialTimestamps = workItem.sessionId
      ? fetchedWorkerEventTimestamps.get(workItem.sessionId)
      : undefined;
    const useLiveEvents = Boolean(liveEvents && liveEvents.length > 0);
    const workerEvents = useLiveEvents ? liveEvents! : (initialEvents ?? []);
    const workerEventTimestamps = useLiveEvents ? liveTimestamps : initialTimestamps;

    const detailKey = makeTaskDetailKey(workItem.projectId, workItem.id);
    return renderTaskPanelElement({
      workItem,
      boardScene: activeBoardScene,
      taskOutcomes,
      detail: taskDetailState.detailsByTaskKey.get(detailKey) ?? null,
      detailLoading: taskDetailState.loading,
      detailError: taskDetailState.error,
      workerEvents,
      workerEventTimestamps,
      workItems: activeM8State?.workItems ?? [],
      conversationEntries: activeM8State?.entries ?? [],
      reviewLimit: reviewLimitText(activeM8State?.conversation?.coordinator, { brief: true }),
      profiles,
      agents,
      profileChecksByProfileId,
      activeTab: rightPanel.tab,
      onChangeTab: tab => setRightPanel({ kind: "task", taskId: workItem.id, tab }),
      onBoardMode,
      onClose: handleCloseRightPanel,
      onShowApproval: handleShowApproval,
      onSendMessage: handleMessageTask,
      onCancel: cardCallbacks.onCancelTask,
      onDiscard: cardCallbacks.onDiscardTask,
      onRebaseRetest: cardCallbacks.onRebaseRetestTask,
      onLand: cardCallbacks.onLandTask,
      onLandLine: cardCallbacks.onLandLine,
      onRunHostCheck: cardCallbacks.onRunHostCheckTask,
      unsavedCommitTaskIds,
      onUpdateCommitMessage: handleUpdateCommitMessage,
      cardCallbacks,
      connectionStatus,
      isDemoMode: demoEnabled,
      messageDraft: taskDraftsById[workItem.id] ?? "",
      onChangeMessageDraft: handleChangeTaskDraft,
      commitMessageDraft: commitDraftsById[workItem.id] ?? null,
      onChangeCommitMessageDraft: handleChangeCommitMessageDraft,
      commitMessageRechecking: Boolean(
        commitRecheckingById[workItem.id] &&
          (workItem.state === "working" || workItem.state === "queued"),
      ),
      panelWide: rightPanelWide,
      onTogglePanelWide: () => setRightPanelWide(prev => !prev),
    });
  }

  const modalOpen =
    addProjectState.fallbackDialogOpen || Boolean(addProjectState.pendingGitInit) || settingsOpen;
  const hasOpenRightPanelItem =
    rightPanel !== null &&
    Boolean(activeM8State?.workItems.some(item => item.id === rightPanel.taskId));
  const isStandaloneRightPanelOpen = mode === "chat" && hasOpenRightPanelItem;
  const isRightPanelDrawer = shellLayout.rightPanelIsDrawer && isStandaloneRightPanelOpen;
  const activeBoardScene = selectedProjectId ? (boardScenesByProject[selectedProjectId] ?? null) : null;
  const activeDecisionsTray = useMemo(
    () =>
      buildDecisionsTrayViewModel({
        pendingDecisions: activePendingDecisions,
        workItems: activeM8State?.workItems ?? [],
      }),
    [activePendingDecisions, activeM8State?.workItems, uiLocale],
  );

  const handleShowApproval = useCallback(
    (cardId: string) => {
      const plan = planApprovalNavigation({
        mode,
        cardId,
        rightPanelOpen: hasOpenRightPanelItem,
        rightPanelIsDrawer: isRightPanelDrawer,
        boardNav: activeBoardNav,
        boardScene: activeBoardScene,
        tray: activeDecisionsTray,
      });
      if (plan.closeRightPanel) {
        rightPanelOpenerRef.current = null;
        setRightPanel(null);
      }
      if (plan.boardTargetNav) {
        boardNavNonceRef.current += 1;
        setTargetBoardNav({ nav: plan.boardTargetNav, nonce: boardNavNonceRef.current });
      }
      if (plan.expandTray) {
        setDecisionsTrayShowAll(true);
      }
      approvalJumpNonceRef.current += 1;
      setPendingApprovalJump({
        cardId: plan.focusCardId,
        nonce: approvalJumpNonceRef.current,
        closeRightPanel: plan.closeRightPanel,
        expectedBoardNav: plan.boardTargetNav,
        expandTray: plan.expandTray,
      });
    },
    [
      activeBoardNav,
      activeBoardScene,
      activeDecisionsTray,
      hasOpenRightPanelItem,
      isRightPanelDrawer,
      mode,
    ],
  );

  useEffect(() => {
    if (!pendingApprovalJump) return;
    const ready = isApprovalJumpReady({
      mode,
      rightPanelOpen: hasOpenRightPanelItem,
      rightPanelIsDrawer: isRightPanelDrawer,
      activeBoardNav,
      expectedBoardNav: pendingApprovalJump.expectedBoardNav,
      closeRightPanel: pendingApprovalJump.closeRightPanel,
      expandTray: pendingApprovalJump.expandTray,
      trayShowAll: decisionsTrayShowAll,
    });
    if (!ready) return;
    jumpToApprovalCard(pendingApprovalJump.cardId);
    setPendingApprovalJump(null);
  }, [
    activeBoardNav,
    decisionsTrayShowAll,
    hasOpenRightPanelItem,
    isRightPanelDrawer,
    mode,
    pendingApprovalJump,
  ]);

  useEffect(() => {
    const wasOpen = wasRightPanelOpenRef.current;
    wasRightPanelOpenRef.current = hasOpenRightPanelItem;

    if (isRightPanelDrawer && !modalOpen && !sidebarDrawerOpen) {
      const panelEl = rightPanelContainerRef.current;
      if (panelEl && typeof document !== "undefined" && !panelEl.contains(document.activeElement)) {
        panelEl.focus({ preventScroll: true });
      }
      return;
    }

    if (wasOpen && !hasOpenRightPanelItem) {
      const closedByEscape = closedRightPanelByEscapeRef.current;
      closedRightPanelByEscapeRef.current = false;
      const opener = rightPanelOpenerRef.current;
      rightPanelOpenerRef.current = null;
      if (mode === "chat") {
        const openerInConversation = Boolean(
          opener && opener.isConnected && opener.closest(".m8-conversation"),
        );
        if (closedByEscape) {
          if (openerInConversation && opener) {
            opener.focus({ preventScroll: true });
          } else {
            for (const selector of CONVERSATION_FOCUS_FALLBACKS) {
              const target = document.querySelector<HTMLElement>(selector);
              if (target) {
                target.focus({ preventScroll: true });
                break;
              }
            }
          }
        } else if (opener && opener.isConnected) {
          opener.focus({ preventScroll: true });
        } else {
          restoreFocus(null, CONVERSATION_FOCUS_FALLBACKS);
        }
      } else if (closedByEscape) {
        restoreFocus(opener, BOARD_FOCUS_FALLBACKS);
      }
    }
  }, [hasOpenRightPanelItem, isRightPanelDrawer, modalOpen, mode, sidebarDrawerOpen]);

  useEffect(() => {
    if (!hasOpenRightPanelItem || typeof window === "undefined") return;

    function hasOverlayAbovePanel(): boolean {
      const panelEl = rightPanelContainerRef.current;
      const overlays = document.querySelectorAll(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR);
      for (const el of overlays) {
        if (el !== panelEl) return true;
      }
      return false;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        const target = event.target as HTMLElement | null;
        if (
          shouldCloseRightPanelOnEscape({
            rightPanelIsDrawer: isRightPanelDrawer,
            rightPanelOpen: true,
            eventKey: event.key,
            eventDefaultPrevented: event.defaultPrevented,
            eventIsComposing: event.isComposing,
            modalOpen,
            sidebarDrawerOpen,
            hasOpenOverlayAbove: hasOverlayAbovePanel(),
            targetTagName: target?.tagName ?? null,
          })
        ) {
          event.preventDefault();
          closedRightPanelByEscapeRef.current = true;
          handleCloseRightPanel();
        }
        return;
      }

      if (event.key === "Tab" && isRightPanelDrawer) {
        if (modalOpen || sidebarDrawerOpen || hasOverlayAbovePanel()) return;
        const panelEl = rightPanelContainerRef.current;
        if (!panelEl) return;
        const candidates = Array.from(
          panelEl.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter(el => el.getClientRects().length > 0 && !el.closest("[inert]"));

        if (candidates.length === 0) {
          event.preventDefault();
          panelEl.focus({ preventScroll: true });
          return;
        }
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const currentIndex = active ? candidates.indexOf(active) : -1;
        const nextIndex = resolveDrawerTabWrapIndex({
          count: candidates.length,
          currentIndex,
          shiftKey: event.shiftKey,
        });
        if (nextIndex !== null) {
          event.preventDefault();
          candidates[nextIndex]?.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleCloseRightPanel, hasOpenRightPanelItem, isRightPanelDrawer, modalOpen, sidebarDrawerOpen]);

  const waitingTotal = isAuthenticated ? totalWaiting(workspace.projects) : null;
  useEffect(() => {
    document.title = tabTitle(waitingTotal);
  }, [waitingTotal]);

  // System notifications: the server's numbers say what is new; one tab speaks for the browser.
  const openProjectRef = useRef(handleSelectProject);
  openProjectRef.current = handleSelectProject;
  const notifierRef = useRef<ReturnType<typeof createWaitingNotifier> | null>(null);
  const presenceRef = useRef<ReturnType<typeof createTabPresence> | null>(null);
  const hearsServer = isAuthenticated && connectionStatus === "Connected";
  const hearsServerRef = useRef(hearsServer);
  hearsServerRef.current = hearsServer;
  useEffect(() => {
    if (typeof document === "undefined") return;
    const env = browserNotificationEnv();
    const presence = createTabPresence(globalThis.navigator?.locks, demoEnabled ? "demo" : "live");
    const notifier = createWaitingNotifier({
      enabled: () => notificationSetting(env) === "on",
      pageHidden: () => document.visibilityState === "hidden",
      claim: presence.claim,
      show: ({ projectId, title, body }: WaitingNotice) => {
        try {
          const shown = new Notification(title, { body });
          shown.onclick = () => {
            window.focus();
            openProjectRef.current(projectId);
            shown.close();
          };
        } catch {
          // Some browsers only notify through a service worker.
        }
      },
    });
    const followVisibility = () => presence.setVisible(document.visibilityState !== "hidden");
    followVisibility();
    document.addEventListener("visibilitychange", followVisibility);
    // The back/forward cache keeps a left page with its locks: let another tab speak until the person comes back.
    const leave = () => presence.dispose();
    const comeBack = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      followVisibility();
      presence.setListening(hearsServerRef.current);
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", comeBack);
    notifierRef.current = notifier;
    presenceRef.current = presence;
    return () => {
      document.removeEventListener("visibilitychange", followVisibility);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", comeBack);
      notifier.dispose();
      presence.dispose();
    };
  }, [demoEnabled]);
  useEffect(() => {
    presenceRef.current?.setListening(hearsServer);
  }, [demoEnabled, hearsServer]);
  useEffect(() => {
    notifierRef.current?.update(workspace.projects);
  }, [demoEnabled, workspace.projects]);

  if (!demoEnabled) {
    if (authState.kind === "checking") {
      return <CheckingSessionScreen />;
    }
    if (authState.kind === "pairing") {
      return <PairingScreen failure={null} />;
    }
    if (authState.kind === "pair_failed") {
      return <PairingScreen failure={authState.failure} />;
    }
    if (authState.kind === "unreachable") {
      return (
        <ServerUnreachableScreen
          detail={authState.message}
          onRetry={() => void checkStartupSession()}
        />
      );
    }
    if (authState.kind === "signed_out") {
      return <SignInScreen onOpenDemo={() => setDemoEnabled(true)} />;
    }
  }

  const effectiveCoordinator = resolveEffectiveCoordinatorChoice(
    activeM8State?.settings,
    activeM8State?.conversation,
  );
  const coordinatorProfileName = effectiveCoordinator
    ? (profileNames.get(effectiveCoordinator.profileId) ?? effectiveCoordinator.profileId)
    : null;
  const coordinatorHeaderLabel = formatCoordinatorHeaderLabel({
    choice: effectiveCoordinator,
    profiles,
    agents,
    checksByProfileId: profileChecksByProfileId,
    cachedModelNames,
    fallbackProfileName: coordinatorProfileName,
  });
  const coordinatorHeaderModelId = resolveCoordinatorHeaderModelId({
    choice: effectiveCoordinator,
    profiles,
  });
  const openAgentSettings = (scope: AgentsSettingsScope = selectedProject ? "project" : "app") => {
    setSettingsInitialTab("agents");
    setSettingsInitialAgentsScope(scope);
    setSettingsInitialHistorySessionId(null);
    setSettingsOpen(true);
    void refreshCatalog();
  };
  const isM8Loading = selectedProjectId ? Boolean(m8LoadingByProject[selectedProjectId]) : false;
  const isM8Unavailable = selectedProjectId
    ? Boolean(m8UnavailableByProject[selectedProjectId])
    : false;
  const m8LoadError = selectedProjectId ? (m8ErrorByProject[selectedProjectId] ?? null) : null;
  const historyLoadError = selectedProjectId
    ? (historyErrorByProject[selectedProjectId] ?? null)
    : null;
  const standaloneRightPanel = mode === "chat" ? renderRightPanelContent(false) : null;
  const addProjectBusy = isAddProjectBusy(addProjectState);
  const addProjectBusyLabel = getAddProjectBusyLabel(addProjectState);

  return (
    <WaitingClockContext.Provider value={stubRuntime?.now ?? Date.now}>
    <CoordinatorConfirmContext.Provider value={coordinatorConfirm}>
    <div
      className="m8-app-shell"
      {...repeatClickHandlers}
      data-mode={mode}
      data-connection-status={demoEnabled ? "demo" : connectionStatus.toLowerCase()}
      data-disconnected={isDisconnected ? "true" : "false"}
    >
      <Sidebar
        projects={workspace.projects}
        selectedProjectId={selectedProjectId}
        selectedProjectWaitingCount={
          activeConvLoaded ? taskGroups.attentionCount + taskGroups.readyCount : undefined
        }
        taskGroups={taskGroups}
        taskActivities={activeTaskActivities}
        conversationEntries={activeM8State?.entries ?? []}
        reviewLimit={reviewLimitText(activeM8State?.conversation?.coordinator, { brief: true })}
        nowMs={sharedNowMs}
        selectedTaskId={rightPanel?.kind === "task" ? rightPanel.taskId : null}
        sidebarMode={shellLayout.sidebarMode}
        canToggleExpandInPlace={mode === "chat" && viewportWidth >= 1100}
        onToggleExpandInPlace={() => setSidebarCollapsedInChat(prev => !prev)}
        onSelectProject={handleSelectProject}
        onOpenAddProject={handleStartAddProject}
        addProjectBusy={addProjectBusy}
        addProjectBusyLabel={addProjectBusyLabel}
        addProjectError={addProjectState.error}
        onDismissAddProjectError={handleDismissAddProjectError}
        onSelectTask={taskId => handleOpenTask(taskId, "thread")}
        onShowApproval={handleShowApproval}
        onOpenSettings={() => openAgentSettings(selectedProject ? "project" : "app")}
        connectionStatus={connectionStatus}
        isDemoMode={demoEnabled}
        modalOpen={modalOpen}
        onDrawerOpenChange={setSidebarDrawerOpen}
      />

      <div className="m8-middle-column">
        <MiddleHeader
          project={selectedProject}
          coordinator={activeM8State?.conversation?.coordinator ?? null}
          coordinatorChoice={effectiveCoordinator}
          coordinatorLabel={coordinatorHeaderLabel}
          coordinatorModelId={coordinatorHeaderModelId}
          coordinatorProfileName={coordinatorProfileName}
          mode={mode}
          hasUnreadReplies={hasUnreadReplies}
          onChangeMode={handleChangeMode}
          onOpenCoordinatorSettings={() => openAgentSettings("project")}
          isDemoMode={demoEnabled}
          disconnected={isDisconnected}
          rightPanelOpen={standaloneRightPanel !== null}
          onToggleRightPanel={() => {
            if (standaloneRightPanel) {
              handleCloseRightPanel();
            } else {
              const firstTask =
                taskGroups.needsYou[0] ??
                taskGroups.working[0] ??
                taskGroups.upNext[0] ??
                taskGroups.ready[0] ??
                taskGroups.done[0] ??
                taskGroups.closed[0];
              if (firstTask) handleOpenTask(firstTask.id, "thread");
            }
          }}
          canToggleRightPanel={Boolean(standaloneRightPanel || (activeM8State?.workItems.length ?? 0) > 0)}
        />

        <ConnectionBanner connectionStatus={connectionStatus} isDemoMode={demoEnabled} />

        <div className="m8-middle-body">
          <main
            className="m8-center-pane"
            inert={isRightPanelDrawer}
            aria-hidden={isRightPanelDrawer || undefined}
          >
            {!selectedProject ? (
              <div className="m8-empty-state">
                <h2>{STRINGS.shell.noProjectTitle}</h2>
                <p>{STRINGS.shell.noProjectBody}</p>
                <div className="m8-empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={addProjectBusy}
                    aria-busy={addProjectBusy || undefined}
                    onClick={handleStartAddProject}
                  >
                    {addProjectBusy ? addProjectBusyLabel : STRINGS.shell.addProjectCta}
                  </button>
                </div>
                {addProjectState.error && shellLayout.sidebarMode !== "expanded" && (
                  <div className="inline-error m8-empty-state-error" role="alert">
                    <span>{addProjectState.error}</span>
                    <button
                      type="button"
                      className="btn-icon m8-inline-error-dismiss"
                      onClick={handleDismissAddProjectError}
                      aria-label={STRINGS.addProject.dismissError}
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            ) : mode === "board" && api ? (
              <BoardView
                view={getProjectBoardView(preferences, selectedProjectId)}
                onSetView={view =>
                  setPreferences(prev => setProjectBoardView(prev, selectedProjectId, view))
                }
                api={api}
                project={selectedProject}
                lastSeq={workspace.lastSeq}
                profiles={profiles}
                agents={agents}
                effectiveCoordinator={effectiveCoordinator}
                profileChecksByProfileId={profileChecksByProfileId}
                cachedModelNames={cachedModelNames}
                sessions={sessionVms}
                workItems={activeM8State?.workItems ?? []}
                taskActivities={activeTaskActivities}
                conversationEntries={activeM8State?.entries ?? []}
                pendingDecisions={activeM8State?.pendingDecisions}
                boardSignal={workspace.boardSignal}
                modalOpen={modalOpen}
                onOpenAddProject={handleStartAddProject}
                addProjectBusy={addProjectBusy}
                addProjectBusyLabel={addProjectBusyLabel}
                addProjectError={addProjectState.error}
                onDismissAddProjectError={handleDismissAddProjectError}
                onAskAgent={handleAskAgentFromBoard}
                onJumpToSession={handleJumpToSessionFromBoard}
                onOpenTask={handleOpenTask}
                onShowApproval={handleShowApproval}
                onTakeBackMerge={cardCallbacks?.onTakeBackMerge}
                onLandLine={cardCallbacks?.onLandLine}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
                rightPanelOverride={renderRightPanelContent(true)}
                rightPanelWide={hasOpenRightPanelItem && rightPanelWide}
                targetAnchor={targetBoardAnchor}
                targetNav={targetBoardNav}
                onNavChange={handleBoardNavChange}
                m8Handlers={boardM8Handlers}
                m8RefreshTick={m8BoardRefreshTick}
                disconnected={isDisconnected}
                coordinatorRequests={coordinatorRequests}
                coordinatorStarts={coordinatorStarts}
                conversation={activeM8State?.conversation}
                onOpenAgentSettings={() => openAgentSettings("project")}
                draftStore={draftStore}
                composerAnchors={activeAnchors}
                composerFocusNonce={boardComposerFocusNonce}
                connectionStatus={connectionStatus}
                isDemoMode={demoEnabled}
                onSendMessage={handleSendConversationMessage}
                onMessageTask={handleMessageTask}
                onOpenConversation={() => handleChangeMode("chat")}
                onRemoveAnchor={target => {
                  if (!selectedProjectId) return;
                  draftStore.setAnchors(
                    selectedProjectId,
                    removeComposerAnchor(draftStore.get(selectedProjectId).anchors, target),
                  );
                }}
                onSceneLoaded={scene => {
                  if (!selectedProjectId) return;
                  setBoardScenesByProject(prev =>
                    prev[selectedProjectId] === scene
                      ? prev
                      : { ...prev, [selectedProjectId]: scene },
                  );
                }}
                cachedBoardState={selectedProjectId ? (boardCacheByProject[selectedProjectId] ?? null) : null}
                onBoardCacheChange={(projId, state) => {
                  setBoardCacheByProject(prev =>
                    prev[projId] === state ? prev : { ...prev, [projId]: state },
                  );
                }}
              />
            ) : isM8Unavailable ? (
              <div className="m8-empty-state">
                <h2>{STRINGS.shell.m8BackendUnavailableTitle}</h2>
                <p>{STRINGS.shell.m8BackendUnavailableBody}</p>
                <div className="m8-empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setDemoEnabled(true)}
                  >
                    {STRINGS.shell.openDemoPreview}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => {
                      setSettingsInitialTab("history");
                      setSettingsInitialHistorySessionId(null);
                      setSettingsOpen(true);
                    }}
                  >
                    {STRINGS.settings.tabs.history}
                  </button>
                </div>
              </div>
            ) : m8LoadError &&
              (!activeM8State?.conversation || activeM8State.conversationSnapshotRev === -1) ? (
              <div className="m8-empty-state">
                <h2>Could not load project conversation</h2>
                <p>{m8LoadError}</p>
                <div className="m8-empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (selectedProjectId) void syncProjectM8(selectedProjectId);
                    }}
                  >
                    {STRINGS.shell.retry}
                  </button>
                </div>
              </div>
            ) : !activeM8State?.conversation && activeM8State?.conversationSnapshotRev === -1 ? (
              <div className="m8-empty-state" aria-busy={isM8Loading}>
                <p>{STRINGS.shell.loadingProject}</p>
              </div>
            ) : (
              <ConversationView
                key={selectedProject.id}
                draftStore={draftStore}
                draftProjectId={selectedProject.id}
                conversation={activeM8State?.conversation ?? null}
                effectiveCoordinator={effectiveCoordinator}
                entries={activeM8State?.entries ?? []}
                pendingDecisions={activeM8State?.pendingDecisions}
                nextBeforeSeq={activeM8State?.nextBeforeSeq ?? null}
                loadingHistory={
                  selectedProjectId ? Boolean(loadingOlderByProject[selectedProjectId]) : false
                }
                historyError={historyLoadError}
                syncError={m8LoadError}
                onRetrySync={() => {
                  if (selectedProjectId) void syncProjectM8(selectedProjectId);
                }}
                connectionStatus={connectionStatus}
                isDemoMode={demoEnabled}
                workItems={activeM8State?.workItems ?? []}
                taskActivities={activeTaskActivities}
                taskDetailsByWorkItemId={projectTaskDetailsByWorkItemId}
                taskOutcomes={taskOutcomes}
                boardScene={activeBoardScene}
                profiles={profiles}
                agents={agents}
                profileChecksByProfileId={profileChecksByProfileId}
                composerAnchors={activeAnchors}
                coordinatorStarts={coordinatorStarts}
                onOpenAgentSettings={() => openAgentSettings("project")}
                onLoadEarlier={handleLoadEarlier}
                onSendMessage={handleSendConversationMessage}
                onMessageTask={handleMessageTask}
                onStopCoordinatorTurn={handleStopCoordinatorTurn}
                onRemoveAnchor={target => {
                  if (!selectedProjectId) return;
                  draftStore.setAnchors(
                    selectedProjectId,
                    removeComposerAnchor(draftStore.get(selectedProjectId).anchors, target),
                  );
                }}
                onOpenBoardAnchor={handleOpenBoardAnchor}
                onShowApproval={handleShowApproval}
                decisionsTrayShowAll={decisionsTrayShowAll}
                onDecisionsTrayShowAllChange={setDecisionsTrayShowAll}
                unsavedCommitTaskIds={unsavedCommitTaskIds}
                activeLineMerge={
                  selectedProjectId ? (activeLineMergeByProject[selectedProjectId] ?? null) : null
                }
                cardCallbacks={cardCallbacks}
                nowMs={sharedNowMs}
              />
            )}
          </main>

          {isRightPanelDrawer && (
            <div
              className="m8-right-panel-backdrop"
              data-right-panel-backdrop="true"
              aria-hidden="true"
              onMouseDown={event => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={event => {
                event.preventDefault();
                event.stopPropagation();
                handleCloseRightPanel();
              }}
            />
          )}

          {standaloneRightPanel && (
            <aside
              ref={rightPanelContainerRef}
              className={`m8-right-panel ${isRightPanelDrawer ? "is-drawer" : ""} ${
                rightPanelWide ? "is-wide" : ""
              }`}
              data-right-panel-drawer={isRightPanelDrawer ? "true" : "false"}
              data-panel-wide={rightPanelWide ? "true" : "false"}
              role={isRightPanelDrawer ? "dialog" : undefined}
              aria-modal={isRightPanelDrawer ? true : undefined}
              aria-label={STRINGS.shell.inspectorPanelLabel}
              tabIndex={isRightPanelDrawer ? -1 : undefined}
            >
              {standaloneRightPanel}
            </aside>
          )}
        </div>
      </div>

      {settingsOpen && (
        <ProjectSettingsDialog
          initialTab={settingsInitialTab}
          initialAgentsScope={settingsInitialAgentsScope}
          initialHistorySessionId={settingsInitialHistorySessionId}
          project={selectedProject}
          settings={activeM8State?.settings ?? null}
          conversation={activeM8State?.conversation ?? null}
          appAgentSettings={appAgentSettings}
          initialProfileChecks={[...profileChecksByProfileId.values()]}
          profiles={profiles}
          agents={agents}
          catalogLoading={catalogLoading}
          profilesUnavailable={profilesUnavailable}
          agentsUnavailable={agentsUnavailable}
          catalogError={catalogError}
          legacySessions={sessionVms}
          legacyRuns={legacyRuns}
          timelines={workspace.timelines}
          workItems={activeM8State?.workItems ?? []}
          pendingProviderChange={pendingProviderChange}
          pendingProviderChangeModel={pendingProviderChangeModel}
          currentBrowserSessionId={currentBrowserSession?.id ?? null}
          onListBrowserSessions={api ? () => api.listBrowserSessions() : undefined}
          onRevokeBrowserSession={api ? id => api.revokeBrowserSession(id) : undefined}
          onSignOutBrowser={api ? () => api.logoutBrowserSession() : undefined}
          onCreatePairingLink={api ? () => api.createPairingLink() : undefined}
          onSignedOut={handleSignedOut}
          onRefreshCatalog={() => void refreshCatalog()}
          onGetAgentSettings={handleGetAgentSettings}
          onUpdateAgentSettings={handleUpdateAgentSettings}
          onListProfileChecks={handleListProfileChecks}
          onCheckProfile={handleCheckProfile}
          antigravitySignInApi={antigravitySignInApi}
          onAddAntigravityAccount={handleAddAntigravityAccount}
          onRefreshProfiles={handleRefreshProfiles}
          onAppAgentSettingsLoaded={setAppAgentSettings}
          onSelectCoordinator={handleSelectCoordinator}
          onCancelProviderChange={() => {
            setPendingProviderChange(null);
            setPendingProviderChangeModel(null);
          }}
          onUpdateSettings={handleUpdateSettings}
          onCreateProfile={handleCreateProfile}
          onUpdateProfile={handleUpdateProfile}
          onDeleteProfile={handleDeleteProfile}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsInitialHistorySessionId(null);
            setPendingProviderChange(null);
            setPendingProviderChangeModel(null);
          }}
        />
      )}

      {addProjectState.fallbackDialogOpen && (
        <AddProjectDialog
          onAdd={handleAddProject}
          onClose={handleCloseAddProjectFallback}
        />
      )}

      {addProjectState.pendingGitInit && (
        <GitInitOfferDialog
          offer={addProjectState.pendingGitInit}
          submitting={addProjectState.phase === "adding"}
          onAccept={handleAcceptGitInit}
          onDecline={handleDeclineGitInit}
        />
      )}
    </div>
    </CoordinatorConfirmContext.Provider>
    </WaitingClockContext.Provider>
  );
}
