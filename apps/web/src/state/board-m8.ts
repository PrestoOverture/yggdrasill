import {
  boardM8SignalSchema,
  compileBoardSceneM8,
  isCleanCheck,
  type BoardIntent,
  type BoardM8Decision,
  type BoardM8Intent,
  type BoardM8Markers,
  type BoardM8Ready,
  type BoardM8Signal,
  type BoardM8Upcoming,
  type BoardM8WithoutFeature,
  type BoardM8Working,
  type BoardScene,
  type BoardSceneBase,
  type BoardSceneM8RefreshResponse,
  type ConversationMessageEntry,
  type M8ServerUpdate,
  type PendingDecisionEntry,
  type ResolveApprovalCardResponse,
  type WorkItem,
  type WorkItemCandidateChanged,
} from "@ygg/protocol";
import { isCoordinatorChanged } from "./coordinator-confirm.js";
import { localizeServerMessage } from "./server-messages.js";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  ApiClientError,
  type BoardSceneFetchResult,
  type BoardSceneM8RefreshResult,
} from "../api/client.js";
import type { LandConfirmationRequired, M8Client } from "../api/m8-client.js";
import type { LandConfirmOptions } from "./m8-checks.js";
import { isCoordinatorHandledWorkItem } from "./m8-tasks.js";
import { isFeatureActivelyWorking, isWorkingRefRunning } from "./board-filters.js";
import { formatLocalizedDateTime, formatRelativeTimeAgo } from "./m8-legibility.js";
import { computeBackoffMs } from "./reconnect.js";

export const BOARD_M8_RETRY_BASE_DELAY_MS = 1_000;
export const BOARD_M8_RETRY_MAX_DELAY_MS = 15_000;
export const BOARD_M8_RETRY_FACTOR = 2;
export const BOARD_M8_MAX_RETRY_ATTEMPTS = 5;

export type BoardM8MergeIntent = Extract<BoardM8Intent, { code: "merge_task" }>;
export type BoardM8OpenTaskIntent = Extract<BoardM8Intent, { code: "open_task" }>;
export type BoardM8ConfirmationFlag = BoardM8Ready["requiredConfirmations"][number]["flag"];

export type BoardFeatureMarkersViewModel = {
  needsYou: { count: number; text: string } | null;
  upcoming: { count: number; text: string } | null;
};

export type BoardFeatureLinkViewModel = {
  featureId: string;
  label: string;
  intent: Extract<BoardIntent, { code: "zoom_to_feature" }> | null;
};

export const L0_WORKING_TASK_MAX_FEATURES = 3;

export type MergedTimeDisplay = {
  relative: string;
  exact: string | null;
};

export type L0WorkingTaskViewModel = {
  workItemId: string;
  number: number;
  label: string;
  title: string;
  stateCode: "working" | "reviewing" | "landing";
  stateText: string;
  executing: boolean;
  openIntent: BoardM8OpenTaskIntent;
  features: readonly BoardFeatureLinkViewModel[];
  visibleFeatures: readonly BoardFeatureLinkViewModel[];
  moreFeaturesCount: number;
  blockedBy?: BoardM8Working["blockedBy"];
};

export type L0AttentionEntry =
  | {
      kind: "attention";
      item: BoardScene["rail"]["attention"][number];
    }
  | {
      kind: "decision";
      item: Extract<BoardScene["rail"]["attention"][number], { code: "pending_decision" }> | null;
      decision: BoardM8Decision;
      features: readonly BoardFeatureLinkViewModel[];
    }
  | {
      kind: "working_task";
      task: L0WorkingTaskViewModel;
    };

export type L0ReadyGroupViewModel = {
  title: string;
  items: readonly (BoardM8Ready & { features: readonly BoardFeatureLinkViewModel[] })[];
};

export type L1WaitingDecisionViewModel = BoardM8Decision & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1WaitingReadyViewModel = BoardM8Ready & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1WaitingForYouEntryViewModel =
  | {
      kind: "decision";
      decision: L1WaitingDecisionViewModel;
    }
  | {
      kind: "ready";
      ready: L1WaitingReadyViewModel;
    };

export type L1WaitingForYouViewModel = {
  title: string;
  needsYouTitle: string;
  alsoAffectsTitle: string;
  coordinatorTitle?: string;
  items: readonly L1WaitingForYouEntryViewModel[];
  decisions: readonly L1WaitingDecisionViewModel[];
  ready: readonly L1WaitingReadyViewModel[];
};

export type L1ComingUpItemViewModel = BoardM8Upcoming & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1ComingUpViewModel = {
  title: string;
  alsoAffectsTitle: string;
  items: readonly L1ComingUpItemViewModel[];
};

export type BoardSceneM8State = {
  scene: BoardScene;
  /** Server-provided base compile sequence (`Ygg-Board-Base-Seq` header or `/board/scene/m8` `base.seq`). */
  baseSeq: number | null;
  /** Server-provided M8 revision (`response.revision` or `scene.m8?.revision`). */
  m8Revision: number | null;
  /** Full server base identity when last refreshed via `/board/scene/m8`. */
  base?: BoardSceneBase;
  /** Client-derived fallback key used only when no server `baseSeq` is available (e.g. demo stub or local preview). */
  fallbackBaseKey: string;
};

export type BoardSceneM8RefreshPayload =
  | {
      kind: "full_scene";
      scene: BoardScene;
      baseSeq?: number | null;
    }
  | {
      kind: "m8_refresh";
      response: BoardSceneM8RefreshResponse;
    };

export type BoardWsRefreshKind = "full" | "m8" | "none";

export type BoardSceneSyncApi = {
  getBoardScene: (projectId: string) => Promise<BoardSceneFetchResult>;
  getBoardSceneM8: (
    projectId: string,
    options?: { fresh?: boolean },
  ) => Promise<BoardSceneM8RefreshResult>;
};

export type BoardPostMergeState = {
  /** True from a completed Merge until the Board of the new commit is loaded. */
  updating: boolean;
  /** The Board HEAD SHA shown when the Merge completed. */
  preMergeHead: string | null;
  /** Incremented on each completed Merge so earlier in-flight fetches cannot clear it. */
  generation: number;
};

export const IDLE_BOARD_POST_MERGE: BoardPostMergeState = {
  updating: false,
  preMergeHead: null,
  generation: 0,
};

export function beginPostMergeUpdate(
  current: BoardPostMergeState,
  preMergeHead: string | null,
): BoardPostMergeState {
  return {
    updating: true,
    preMergeHead: current.updating && current.preMergeHead !== null ? current.preMergeHead : preMergeHead,
    generation: current.generation + 1,
  };
}

export function reconcilePostMergeUpdate(
  current: BoardPostMergeState,
  result: {
    kind: "full_scene" | "m8_refresh";
    head: string;
    startedAtGeneration: number;
  },
): BoardPostMergeState {
  if (!current.updating) return current;
  if (result.kind === "full_scene" && result.startedAtGeneration >= current.generation) {
    return { updating: false, preMergeHead: null, generation: current.generation };
  }
  return current;
}

/**
 * Returns IDs of landed Tasks that completed after the currently displayed Board scene was built.
 * - On an update while mounted (`prevWorkItems !== null`): any Task that transitioned into `"landed"`.
 * - On initial mount with a cached scene (`prevWorkItems === null`): any landed Task still listed as
 *   Ready, Working, or without-feature in the cached scene.
 */
export function detectNewlyLandedWorkItemIds(
  prevWorkItems: readonly WorkItem[] | null,
  nextWorkItems: readonly WorkItem[] | undefined,
  scene: BoardScene | null,
): string[] {
  if (!nextWorkItems || nextWorkItems.length === 0) return [];
  const staleActiveIds = new Set<string>();
  if (scene?.m8) {
    for (const r of scene.m8.ready) staleActiveIds.add(r.workItemId);
    for (const w of scene.m8.working ?? []) staleActiveIds.add(w.task.workItemId);
    for (const w of scene.m8.withoutFeature ?? []) staleActiveIds.add(w.workItemId);
  }

  if (prevWorkItems !== null) {
    const prevStateById = new Map(prevWorkItems.map(item => [item.id, item.state] as const));
    const landed: string[] = [];
    for (const item of nextWorkItems) {
      if (item.state !== "landed") continue;
      const prevState = prevStateById.get(item.id);
      if (prevState !== undefined) {
        if (prevState !== "landed") landed.push(item.id);
      } else if (staleActiveIds.has(item.id)) {
        landed.push(item.id);
      }
    }
    return landed;
  }

  if (staleActiveIds.size === 0) return [];
  return nextWorkItems
    .filter(item => item.state === "landed" && staleActiveIds.has(item.id))
    .map(item => item.id);
}

export type BoardSceneSyncCallbacks = {
  onLoading?: (projectId: string) => void;
  onState: (projectId: string, state: BoardSceneM8State, meta: { baseChanged: boolean }) => void;
  onNotFound: (projectId: string, message: string) => void;
  onError: (projectId: string, message: string) => void;
  onUpdatingChange?: (projectId: string, updating: boolean) => void;
};

export type BoardSceneSyncTimers<Handle = ReturnType<typeof setTimeout>> = {
  schedule: (cb: () => void, delayMs: number) => Handle;
  cancel: (handle: Handle) => void;
};

export type BoardSceneSyncOptions<Handle = ReturnType<typeof setTimeout>> = {
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  retryFactor?: number;
  maxRetryAttempts?: number;
  timers?: BoardSceneSyncTimers<Handle>;
};

export type CachedBoardProjectState =
  | { kind: "ready"; m8State: BoardSceneM8State }
  | { kind: "not_found"; message: string };

export type EmptyBoardM8ViewModel = {
  boardLocale: UiLocale;
  title: string;
  needsYouTitle: string;
  projectWideTitle: string;
  coordinatorTitle: string;
  readyTitle: string;
  decisions: readonly BoardM8Decision[];
  ready: readonly BoardM8Ready[];
  withoutFeature: readonly BoardM8WithoutFeature[];
};

const EMPTY_BOARD_MAP: Pick<BoardScene, "map"> = {
  map: {
    trunk: "",
    trunkNode: {
      rect: { x: 0, y: 0, w: 0, h: 0 },
      status: { code: "untested", text: "" },
      salience: "normal",
      intents: [],
    },
    bounds: { x: 0, y: 0, w: 0, h: 0 },
    branches: [],
    features: [],
    edges: [],
    freePlaces: [],
    intents: [],
  },
};

/**
 * Builds the M8 waiting items (open approvals/questions, Ready Tasks, and running/waiting Tasks)
 * when a project has no Board file yet, using the protocol's M8 compiler on an empty map.
 */
export function buildEmptyBoardM8(
  workItems: readonly WorkItem[],
  pendingDecisions: readonly PendingDecisionEntry[],
  locale: UiLocale = getUiLocale(),
): EmptyBoardM8ViewModel {
  const strings = getStrings(locale);
  const compiled = compileBoardSceneM8(
    EMPTY_BOARD_MAP,
    {
      revision: 0,
      workItems,
      cards: pendingDecisions,
      includeWorkStatus: true,
    },
    locale,
  );
  return {
    boardLocale: locale,
    title: strings.board.railTitles.attention,
    needsYouTitle: strings.board.m8.titles.needsYou,
    projectWideTitle: strings.board.m8.titles.projectWide,
    coordinatorTitle: strings.board.m8.titles.coordinator,
    readyTitle: strings.board.m8.titles.readyToMerge,
    decisions: compiled.decisions.map(decision => localizeBoardM8Decision(decision, locale)),
    ready: compiled.ready.map(entry => localizeBoardM8Ready(entry, locale)),
    withoutFeature: compiled.withoutFeature ?? [],
  };
}

export type BoardSceneSyncController = {
  getState: () => BoardSceneM8State | null;
  isPostMergeUpdating: () => boolean;
  markPostMergeUpdating: (projectId: string, preMergeHead?: string | null) => void;
  setActiveProject: (projectId: string | null) => void;
  seedState: (projectId: string, state: BoardSceneM8State) => void;
  applyLocalScene: (projectId: string, scene: BoardScene) => void;
  fetchFullScene: (projectId: string, options?: { showLoading?: boolean }) => Promise<void>;
  refreshM8: (projectId: string, options?: { fresh?: boolean }) => Promise<void>;
  cancelRetry: () => void;
  handleWsMessage: (message: { type: string; projectId?: string }) => Promise<BoardWsRefreshKind>;
};

export type BoardM8LandResult =
  | { status: "accepted"; workItem: WorkItem }
  | { status: "confirmation_required"; confirmation: LandConfirmationRequired }
  | { status: "candidate_changed"; error: WorkItemCandidateChanged };

export type BoardM8IntentHandlers = {
  resolveApproval: (
    projectId: string,
    cardId: string,
    optionId: string,
  ) => Promise<ResolveApprovalCardResponse>;
  answerQuestion: (
    projectId: string,
    cardId: string,
    text: string,
  ) => Promise<ConversationMessageEntry>;
  mergeTask: (
    projectId: string,
    workItemId: string,
    candidateSha: string,
    confirm?: LandConfirmOptions,
  ) => Promise<BoardM8LandResult>;
  openTask: (workItemId: string, tab?: "diff") => void;
};

export type DispatchBoardM8IntentResult =
  | { ok: true; kind: "resolved" | "answered" | "merged" | "opened" }
  | {
      ok: false;
      error: string;
      conflict?: boolean;
      /** Refused because the coordinator's profile changed. */
      coordinatorChanged?: boolean;
      confirmation?: LandConfirmationRequired;
      candidateChanged?: WorkItemCandidateChanged;
    };

/**
 * Use the compiler's locale, falling back to headings for scenes without `language`.
 */
export function deriveBoardSceneLocale(scene: BoardScene): UiLocale {
  if (scene.language !== undefined) return scene.language;
  const compilerTitles = [
    scene.m8?.titles.needsYou,
    scene.m8?.titles.readyToMerge,
    scene.m8?.titles.waitingForYou,
    scene.m8?.titles.comingUp,
    scene.m8?.titles.alsoAffects,
    scene.m8?.titles.coordinator,
    scene.rail.titles.attention,
    scene.rail.titles.sinceLastSeen,
    scene.rail.titles.behaviours,
  ];
  for (const title of compilerTitles) {
    if (title && /[\u4e00-\u9fff]/u.test(title)) {
      return "zh";
    }
  }
  return "en";
}

/**
 * Translate known compiler-generated disabled reasons into the active UI locale
 * while preserving custom/unknown reasons verbatim.
 */
/** The interface-language text of a server message the web app knows. Others stay as they are. */
export function localizeBoardDisabledReason(
  reason: string | null | undefined,
  locale: UiLocale = getUiLocale(),
): string | null {
  if (!reason) return null;
  const strings = getStrings(locale);
  switch (reason) {
    case "Tests are already running.":
    case "Tests are already running":
    case "Board tests are already running":
    case "Board tests are already running.":
    case "Board tests or verification are already running":
    case "Board tests or verification are already running.":
    case "测试正在运行。":
    case "测试正在运行":
      return strings.board.disabledReasons.testsRunning;
    case "Board verification is already running":
    case "Board verification is already running.":
    case "Verification is already running.":
    case "Verification is already running":
    case "看板验证正在运行。":
    case "看板验证正在运行":
    case "验证正在运行。":
    case "验证正在运行":
      return strings.board.disabledReasons.verifyRunning;
    case "No test command is configured.":
    case "未配置测试命令。":
      return strings.board.disabledReasons.noTestCommand;
    case "There is no project commit to mark.":
    case "项目暂无可标记的提交。":
      return strings.board.disabledReasons.noCommit;
    case "A host check is running.":
    case "主机检查正在运行。":
    case "本机检查正在运行。":
      return strings.board.disabledReasons.hostCheckRunning;
    case "Open the Task to see what blocks Merge.":
    case "打开任务查看阻止合并的原因。":
      return strings.board.disabledReasons.mergeBlocked;
    case "There are no relations on this board yet.":
    case "此看板暂无功能关系。":
      return strings.board.railControls.noRelations;
    case "No first-parent base for this feature. Provide a base commit":
      return strings.board.disabledReasons.noBaseCommit;
    case "A group of tests gets no independent proof":
      return strings.board.disabledReasons.groupNoProof;
    default: {
      const mergeFirstMatch = /^(?:Merge #(\d+) first|请先合并 #(\d+)|先合并 #(\d+))$/.exec(reason);
      if (mergeFirstMatch) {
        const num = Number(mergeFirstMatch[1] ?? mergeFirstMatch[2] ?? mergeFirstMatch[3]);
        if (Number.isInteger(num) && num > 0) {
          return strings.chain.mergeFirst(num);
        }
      }
      return reason;
    }
  }
}

export function localizeBoardM8Ready(
  entry: BoardM8Ready,
  locale: UiLocale = getUiLocale(),
  targetBranch?: string,
): BoardM8Ready {
  const strings = getStrings(locale);
  const skipped = entry.checks.counts?.skipped ?? 0;
  const skips = entry.checks.skips;
  const clean = isCleanCheck({
    outcome: entry.checks.code,
    counts: entry.checks.counts,
    skips,
  });
  const newSkips = skips?.comparison.state === "compared" ? skips.comparison.new : 0;
  const skipNote = !skips
    ? undefined
    : skips.comparison.state === "compared"
      ? newSkips
        ? strings.checks.skips.readyPartialNewSkips(newSkips)
        : undefined
      : skips.comparison.reason === "nothing_passed"
        ? strings.checks.skips.readyPartialNothingPassed
        : strings.checks.skips.readyPartialNotCompared(targetBranch);
  const checksText =
    entry.checks.code === "partial" && clean && entry.checks.counts
      ? strings.checks.skips.cleanPassed(
          entry.checks.counts.passed,
          entry.checks.counts.skipped,
          targetBranch,
        )
      : entry.checks.code === "partial"
        ? [
            skipNote ? strings.checks.outcomes.partial : strings.board.m8.checksPartial(skipped),
            skipNote,
            entry.checks.hostCheckPassed ? strings.board.m8.hostCheckPassed : undefined,
          ]
            .filter(Boolean)
            .join(" · ")
        : strings.checks.outcomes[entry.checks.code];
  return {
    ...entry,
    label: strings.boardEvidence.taskRef(entry.number),
    checks: {
      ...entry.checks,
      text: checksText,
    },
    ...(entry.reviewVerdict
      ? {
          reviewVerdict: {
            ...entry.reviewVerdict,
            text: strings.board.m8.review[entry.reviewVerdict.code],
          },
        }
      : {}),
    ...(entry.acceptance
      ? {
          acceptance: {
            ...entry.acceptance,
            text: strings.board.m8.acceptance(entry.acceptance.outcome, entry.acceptance.counts),
          },
        }
      : {}),
    ...(entry.baseBehind
      ? {
          baseBehind: {
            ...entry.baseBehind,
            text: strings.board.m8.baseBehind(entry.baseBehind.commits),
          },
        }
      : {}),
    ...(entry.overdue
      ? {
          overdue: {
            ...entry.overdue,
            text: strings.board.m8.overdue,
          },
        }
      : {}),
    requiredConfirmations: entry.requiredConfirmations.map(conf => ({
      ...conf,
      text:
        conf.flag === "confirmPartialChecks"
          ? strings.board.m8.confirm.confirmPartialChecks(skipped, newSkips)
          : strings.board.m8.confirm[conf.flag](),
    })),
  };
}

export function localizeBoardM8Decision(
  decision: BoardM8Decision,
  locale: UiLocale = getUiLocale(),
): BoardM8Decision {
  const strings = getStrings(locale);
  const reviewTask = decision.kind === "approval" ? decision.reviewTask : undefined;
  if (!decision.task && !reviewTask) return decision;
  return {
    ...decision,
    ...(decision.task && {
      task: {
        ...decision.task,
        label: strings.boardEvidence.taskRef(decision.task.number),
      },
    }),
    ...(reviewTask && {
      reviewTask: { ...reviewTask, label: strings.boardEvidence.taskRef(reviewTask.number) },
    }),
  } as BoardM8Decision;
}

export function localizeBoardM8Upcoming(
  entry: BoardM8Upcoming,
  locale: UiLocale = getUiLocale(),
): BoardM8Upcoming {
  const strings = getStrings(locale);
  return {
    ...entry,
    label: strings.boardEvidence.taskRef(entry.number),
    state: {
      ...entry.state,
      text: strings.board.m8.upcomingState[entry.state.code],
    },
    ...(entry.blocker
      ? {
          blocker: {
            ...entry.blocker,
            text: strings.board.m8.blocker(entry.blocker.taskNumber, entry.blocker.state),
          },
        }
      : {}),
  };
}

/** Map scene markers with UI-locale chrome labels without deriving status or counts in the renderer. */
export function buildFeatureMarkersViewModel(
  markers?: BoardM8Markers,
  locale: UiLocale = getUiLocale(),
): BoardFeatureMarkersViewModel | undefined {
  if (!markers) return undefined;
  const strings = getStrings(locale);
  const needsYou = markers.needsYou
    ? { ...markers.needsYou, text: strings.board.m8.titles.needsYou }
    : null;
  const upcoming = markers.upcoming
    ? { ...markers.upcoming, text: strings.board.m8.titles.upcomingMarker }
    : null;
  if (!needsYou && !upcoming) return undefined;
  return { needsYou, upcoming };
}

/** Resolve feature labels and existing zoom_to_feature intents from the compiled scene. */
export function resolveBoardFeatureLinks(
  scene: BoardScene,
  featureIds: readonly string[],
  excludeFeatureId?: string,
): readonly BoardFeatureLinkViewModel[] {
  const railTitles = new Map(scene.rail.features.map(f => [f.featureId, f.title] as const));
  const mapById = new Map(scene.map.features.map(f => [f.featureId, f] as const));
  const seen = new Set<string>();
  const links: BoardFeatureLinkViewModel[] = [];

  for (const featureId of featureIds) {
    if (excludeFeatureId && featureId === excludeFeatureId) continue;
    if (seen.has(featureId)) continue;
    seen.add(featureId);
    const mapFeature = mapById.get(featureId);
    const intent =
      mapFeature?.intents.find(
        (item): item is Extract<BoardIntent, { code: "zoom_to_feature" }> =>
          item.code === "zoom_to_feature",
      ) ?? null;
    links.push({
      featureId,
      label: railTitles.get(featureId) ?? mapFeature?.name ?? featureId,
      intent,
    });
  }

  return links;
}

/**
 * Orders merged Tasks newest-first by `mergedAt`, falling back to Task number descending
 * when `mergedAt` is absent (older data) or equal.
 */
export function sortMergedTasksNewestFirst<T extends { number: number; mergedAt?: string }>(
  tasks: readonly T[],
): T[] {
  return [...tasks].sort((a, b) => {
    const aMs = a.mergedAt ? Date.parse(a.mergedAt) : NaN;
    const bMs = b.mergedAt ? Date.parse(b.mergedAt) : NaN;
    const aValid = Number.isFinite(aMs);
    const bValid = Number.isFinite(bMs);
    if (aValid && bValid) {
      if (bMs !== aMs) return bMs - aMs;
      return b.number - a.number;
    }
    if (aValid !== bValid) return aValid ? -1 : 1;
    return b.number - a.number;
  });
}

/**
 * Formats a merged Task's relative time and exact hover timestamp using the app's existing helpers.
 * Returns null when `mergedAt` is absent (older data) or unparseable.
 */
export function formatMergedTimeDisplay(
  mergedAt: string | undefined,
  nowMs: number,
  locale: UiLocale = getUiLocale(),
): MergedTimeDisplay | null {
  if (!mergedAt) return null;
  const relative = formatRelativeTimeAgo(mergedAt, nowMs, getStrings(locale));
  if (!relative) return null;
  const exact = formatLocalizedDateTime(mergedAt, { locale });
  return { relative, exact };
}

function localizeL0AttentionItem(
  scene: BoardScene,
  item: BoardScene["rail"]["attention"][number],
  locale: UiLocale,
): BoardScene["rail"]["attention"][number] {
  const strings = getStrings(locale);
  const featureTitleById = new Map(scene.rail.features.map(f => [f.featureId, f.title] as const));
  if (item.code === "acceptance_overridden") {
    const title = featureTitleById.get(item.featureId);
    if (!title) return item;
    return {
      ...item,
      text: `${title} · ${strings.acceptance.concern(
        item.taskNumber,
        item.failingCount > 0 ? item.failingCount : undefined,
      )}`,
    };
  }
  if (item.code === "active") {
    const featureId = item.intent.code === "zoom_to_feature" ? item.intent.params.featureId : null;
    const title = featureId ? featureTitleById.get(featureId) : null;
    if (!title) return item;
    const workingText = item.sessions.length
      ? `${strings.board.railTitles.workingNow} · ${item.sessions.map(s => s.title).join(", ")}`
      : strings.board.railTitles.workingNow;
    return { ...item, text: `${title} · ${workingText}` };
  }
  if (item.code === "changed_since_seen") {
    const featureId = item.intent.code === "zoom_to_feature" ? item.intent.params.featureId : null;
    const title = featureId ? featureTitleById.get(featureId) : null;
    if (!title) return item;
    const changedText =
      item.commitCount > 0 ? strings.board.commits(item.commitCount) : strings.board.changedSinceSeen;
    return { ...item, text: `${title} · ${changedText}` };
  }
  return item;
}

/**
 * Deduplicate working-task entries for a single feature by `workItemId`, merging scope flags
 * and keeping the strongest execution/blocker state so a feature's rail never repeats a Task.
 */
export function dedupeWorkingTasks(
  entries: readonly BoardM8Working[],
): BoardM8Working[] {
  const byId = new Map<string, BoardM8Working>();
  for (const entry of entries) {
    const existing = byId.get(entry.task.workItemId);
    if (!existing) {
      byId.set(entry.task.workItemId, { ...entry });
      continue;
    }
    byId.set(entry.task.workItemId, {
      ...existing,
      declared: existing.declared || entry.declared,
      observed: existing.observed || entry.observed,
      executing: existing.executing || entry.executing,
      ...((existing.blockedBy ?? entry.blockedBy) ? { blockedBy: existing.blockedBy ?? entry.blockedBy } : {}),
      ...((existing.pendingMerge ?? entry.pendingMerge)
        ? { pendingMerge: existing.pendingMerge ?? entry.pendingMerge }
        : {}),
    });
  }
  return [...byId.values()].sort((a, b) => a.task.number - b.task.number);
}

/**
 * Group `scene.m8.working` by Task so the overview rail renders one entry per working Task
 * with its number, title, state, and affected features (first few names, then "+n").
 */
export function buildL0WorkingTasks(
  scene: BoardScene,
  locale: UiLocale = getUiLocale(),
  workItemsById?: ReadonlyMap<string, WorkItem>,
): readonly L0WorkingTaskViewModel[] {
  const working = scene.m8?.working ?? [];
  const strings = getStrings(locale);

  const grouped = new Map<
    string,
    {
      entry: BoardM8Working;
      featureIds: string[];
      executing: boolean;
      blockedBy?: BoardM8Working["blockedBy"];
    }
  >();

  for (const entry of working) {
    if (!isWorkingRefRunning(entry, workItemsById)) continue;
    const id = entry.task.workItemId;
    const current = grouped.get(id);
    if (!current) {
      grouped.set(id, {
        entry,
        featureIds: [entry.featureId],
        executing: entry.executing,
        ...(entry.blockedBy ? { blockedBy: entry.blockedBy } : {}),
      });
    } else {
      if (!current.featureIds.includes(entry.featureId)) {
        current.featureIds.push(entry.featureId);
      }
      current.executing = current.executing || entry.executing;
      if (!current.blockedBy && entry.blockedBy) {
        current.blockedBy = entry.blockedBy;
      }
    }
  }

  if (workItemsById) {
    for (const item of workItemsById.values()) {
      if (!isCoordinatorHandledWorkItem(item) || grouped.has(item.id)) continue;
      grouped.set(item.id, {
        entry: {
          featureId: item.featureIds[0] ?? "",
          task: {
            workItemId: item.id,
            number: item.number,
            label: strings.boardEvidence.taskRef(item.number),
            title: item.title,
            openIntent: {
              code: "open_task",
              params: { workItemId: item.id },
              enabled: true,
              disabledReason: null,
            },
          },
          declared: item.featureIds.length > 0,
          observed: false,
          executing: true,
        },
        featureIds: [...item.featureIds],
        executing: true,
      });
    }
  }

  if (grouped.size === 0) return [];

  return [...grouped.values()]
    .sort((a, b) => a.entry.task.number - b.entry.task.number)
    .map(({ entry, featureIds, executing, blockedBy }) => {
      const live = workItemsById?.get(entry.task.workItemId);
      const coordinatorHandled = isCoordinatorHandledWorkItem(live);
      const stateCode: L0WorkingTaskViewModel["stateCode"] =
        live?.state === "reviewing"
          ? "reviewing"
          : live?.state === "landing"
            ? "landing"
            : blockedBy
              ? "reviewing"
              : "working";
      const stateText = coordinatorHandled
        ? strings.task.status.coordinatorHandling
        : strings.task.status[stateCode];
      const features = resolveBoardFeatureLinks(scene, featureIds);
      const visibleFeatures = features.slice(0, L0_WORKING_TASK_MAX_FEATURES);
      const moreFeaturesCount = Math.max(0, features.length - visibleFeatures.length);
      return {
        workItemId: entry.task.workItemId,
        number: entry.task.number,
        label: strings.boardEvidence.taskRef(entry.task.number),
        title: entry.task.title,
        stateCode,
        stateText,
        executing,
        openIntent: entry.task.openIntent,
        features,
        visibleFeatures,
        moreFeaturesCount,
        ...(blockedBy ? { blockedBy } : {}),
      };
    });
}

/**
 * Group L0 attention items so `pending_decision` entries render inline controls,
 * deduplicate multi-feature decisions by `cardId`, and show one entry per working Task.
 */
export function buildL0AttentionEntries(
  scene: BoardScene,
  locale: UiLocale = getUiLocale(),
  workItemsById?: ReadonlyMap<string, WorkItem>,
): readonly L0AttentionEntry[] {
  const decisions = scene.m8?.decisions ?? [];
  const decisionsByCardId = new Map(decisions.map(d => [d.cardId, d] as const));
  const seenCardIds = new Set<string>();
  const entries: L0AttentionEntry[] = [];
  const hasM8Working = scene.m8?.working !== undefined;
  let lastDecisionInsertIdx = 0;

  for (const item of scene.rail.attention) {
    if (item.code === "active") {
      if (hasM8Working) {
        // Replaced below by one deduplicated entry per working Task.
        continue;
      }
      const featureId = item.intent.code === "zoom_to_feature" ? item.intent.params.featureId : null;
      if (featureId && !isFeatureActivelyWorking(scene, featureId, workItemsById)) {
        continue;
      }
      entries.push({ kind: "attention", item: localizeL0AttentionItem(scene, item, locale) });
      continue;
    }
    if (item.code !== "pending_decision") {
      entries.push({ kind: "attention", item: localizeL0AttentionItem(scene, item, locale) });
      continue;
    }

    const matchedDecision =
      decisionsByCardId.get(item.cardId) ??
      decisions.find(
        d =>
          !seenCardIds.has(d.cardId) &&
          item.featureIds.some(fid => d.featureIds.includes(fid)),
      );

    if (matchedDecision) {
      if (seenCardIds.has(matchedDecision.cardId)) {
        continue;
      }
      seenCardIds.add(matchedDecision.cardId);
      entries.push({
        kind: "decision",
        item,
        decision: localizeBoardM8Decision(matchedDecision, locale),
        features: resolveBoardFeatureLinks(scene, matchedDecision.featureIds),
      });
      lastDecisionInsertIdx = entries.length;
    } else {
      if (seenCardIds.has(item.cardId)) {
        continue;
      }
      seenCardIds.add(item.cardId);
      entries.push({ kind: "attention", item });
      lastDecisionInsertIdx = entries.length;
    }
  }

  // Append remaining decisions (e.g. unscoped project-wide cards) right after pending decisions.
  const trailingDecisions: L0AttentionEntry[] = [];
  for (const decision of decisions) {
    if (seenCardIds.has(decision.cardId)) continue;
    seenCardIds.add(decision.cardId);
    trailingDecisions.push({
      kind: "decision",
      item: null,
      decision: localizeBoardM8Decision(decision, locale),
      features: resolveBoardFeatureLinks(scene, decision.featureIds),
    });
  }

  if (trailingDecisions.length > 0) {
    entries.splice(lastDecisionInsertIdx, 0, ...trailingDecisions);
  }

  const hasCoordinatorHandled = workItemsById
    ? [...workItemsById.values()].some(isCoordinatorHandledWorkItem)
    : false;
  if (hasM8Working || hasCoordinatorHandled) {
    for (const task of buildL0WorkingTasks(scene, locale, workItemsById)) {
      entries.push({ kind: "working_task", task });
    }
  }

  return entries;
}

/** Build the calm L0 "Ready to merge" group separated from attention items. */
export function buildL0ReadyGroup(
  scene: BoardScene,
  locale: UiLocale = getUiLocale(),
): L0ReadyGroupViewModel | null {
  const ready = scene.m8?.ready ?? [];
  if (ready.length === 0 || !scene.m8) return null;
  const strings = getStrings(locale);

  const seenWorkItemIds = new Set<string>();
  const items: L0ReadyGroupViewModel["items"][number][] = [];
  for (const entry of ready) {
    if (seenWorkItemIds.has(entry.workItemId)) continue;
    seenWorkItemIds.add(entry.workItemId);
    items.push({
      ...localizeBoardM8Ready(entry, locale),
      features: resolveBoardFeatureLinks(scene, entry.featureIds),
    });
  }
  if (items.length === 0) return null;
  return {
    title: strings.board.m8.titles.readyToMerge,
    items,
  };
}

/** Resolve L1 "Waiting for you" decision & ready references against `scene.m8`. */
export function buildL1WaitingForYou(
  scene: BoardScene,
  feature: BoardScene["rail"]["features"][number],
  locale: UiLocale = getUiLocale(),
): L1WaitingForYouViewModel | null {
  const refs = feature.waitingForYou;
  const m8 = scene.m8;
  if (!m8 || !refs || refs.items.length === 0) return null;
  const strings = getStrings(locale);

  const decisionsByCardId = new Map(m8.decisions.map(d => [d.cardId, d] as const));
  const readyByWorkItemId = new Map(m8.ready.map(r => [r.workItemId, r] as const));

  const seenDecisions = new Set<string>();
  const seenReady = new Set<string>();
  const items: L1WaitingForYouEntryViewModel[] = [];
  const decisions: L1WaitingDecisionViewModel[] = [];
  const ready: L1WaitingReadyViewModel[] = [];

  for (const ref of refs.items) {
    if (ref.kind === "decision") {
      if (seenDecisions.has(ref.cardId)) continue;
      seenDecisions.add(ref.cardId);
      const decision = decisionsByCardId.get(ref.cardId);
      if (!decision) continue;
      const otherFeatureIds =
        ref.alsoAffects.length > 0 ? ref.alsoAffects : decision.featureIds;
      const vm: L1WaitingDecisionViewModel = {
        ...localizeBoardM8Decision(decision, locale),
        otherFeatures: resolveBoardFeatureLinks(scene, otherFeatureIds, feature.featureId),
      };
      decisions.push(vm);
      items.push({ kind: "decision", decision: vm });
      continue;
    }

    if (seenReady.has(ref.workItemId)) continue;
    seenReady.add(ref.workItemId);
    const readyEntry = readyByWorkItemId.get(ref.workItemId);
    if (!readyEntry) continue;
    const otherFeatureIds =
      ref.alsoAffects.length > 0 ? ref.alsoAffects : readyEntry.featureIds;
    const vm: L1WaitingReadyViewModel = {
      ...localizeBoardM8Ready(readyEntry, locale),
      otherFeatures: resolveBoardFeatureLinks(scene, otherFeatureIds, feature.featureId),
    };
    ready.push(vm);
    items.push({ kind: "ready", ready: vm });
  }

  if (items.length === 0) return null;
  return {
    title: strings.board.m8.titles.waitingForYou,
    needsYouTitle: strings.board.m8.titles.needsYou,
    alsoAffectsTitle: strings.board.m8.titles.alsoAffects,
    coordinatorTitle: strings.board.m8.titles.coordinator,
    items,
    decisions,
    ready,
  };
}

export type BoardInterruptedTaskViewModel = {
  workItemId: string;
  number: number;
  label: string;
  title: string;
  detail: string | null;
  features: readonly BoardFeatureLinkViewModel[];
  openIntent: BoardM8Intent;
};

/**
 * Collects interrupted Tasks that need the person to continue them on the Board
 * (at L0 across the project, or at L1 for a specific feature), merging live `workItems`
 * and `scene.m8.problems` (`parked_task`) without duplicates.
 */
export function buildBoardInterruptedTasks(params: {
  scene: BoardScene | null;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  featureId?: string;
  locale?: UiLocale;
}): readonly BoardInterruptedTaskViewModel[] {
  const { scene, workItemsById, featureId, locale = getUiLocale() } = params;
  const strings = getStrings(locale);
  const byId = new Map<
    string,
    {
      workItemId: string;
      number: number;
      title: string;
      detail?: string;
      featureIds: string[];
      openIntent: BoardM8Intent;
    }
  >();

  if (workItemsById) {
    for (const item of workItemsById.values()) {
      if (item.state !== "interrupted" || item.hostCheckRunning || item.coordinatorHandles) continue;
      byId.set(item.id, {
        workItemId: item.id,
        number: item.number,
        title: item.title,
        ...(item.detail ? { detail: item.detail } : {}),
        featureIds: [...item.featureIds],
        openIntent: {
          code: "open_task",
          params: { workItemId: item.id },
          enabled: true,
          disabledReason: null,
        },
      });
    }
  }

  for (const problem of scene?.m8?.problems ?? []) {
    if (problem.kind !== "parked_task" || !problem.task) continue;
    const id = problem.task.workItemId;
    const live = workItemsById?.get(id);
    if (live && (live.state !== "interrupted" || live.coordinatorHandles)) continue;
    const existing = byId.get(id);
    if (existing) {
      for (const fid of problem.featureIds) {
        if (!existing.featureIds.includes(fid)) existing.featureIds.push(fid);
      }
      existing.openIntent = problem.task.openIntent;
    } else {
      byId.set(id, {
        workItemId: id,
        number: problem.task.number,
        title: problem.task.title,
        featureIds: [...problem.featureIds],
        openIntent: problem.task.openIntent,
      });
    }
  }

  return [...byId.values()]
    .filter(entry => (!featureId ? true : entry.featureIds.includes(featureId)))
    .sort((a, b) => a.number - b.number)
    .map(entry => ({
      workItemId: entry.workItemId,
      number: entry.number,
      label: strings.boardEvidence.taskRef(entry.number),
      title: entry.title,
      detail: entry.detail ? localizeServerMessage(entry.detail, locale) : null,
      features: scene ? resolveBoardFeatureLinks(scene, entry.featureIds, featureId) : [],
      openIntent: entry.openIntent,
    }));
}

/** Resolve L1 "Coming up" work-item references against `scene.m8.upcoming`. */
export function buildL1ComingUp(
  scene: BoardScene,
  feature: BoardScene["rail"]["features"][number],
  locale: UiLocale = getUiLocale(),
): L1ComingUpViewModel | null {
  const refs = feature.comingUp;
  const m8 = scene.m8;
  if (!m8 || !refs || refs.items.length === 0) return null;
  const strings = getStrings(locale);

  const upcomingByWorkItemId = new Map(m8.upcoming.map(u => [u.workItemId, u] as const));
  const seen = new Set<string>();
  const items: L1ComingUpItemViewModel[] = [];

  for (const ref of refs.items) {
    if (seen.has(ref.workItemId)) continue;
    seen.add(ref.workItemId);
    const entry = upcomingByWorkItemId.get(ref.workItemId);
    if (!entry) continue;
    items.push({
      ...localizeBoardM8Upcoming(entry, locale),
      otherFeatures: resolveBoardFeatureLinks(scene, entry.featureIds, feature.featureId),
    });
  }

  if (items.length === 0) return null;
  return {
    title: strings.board.m8.titles.comingUp,
    alsoAffectsTitle: strings.board.m8.titles.alsoAffects,
    items,
  };
}

/**
 * Parse a coalesced WS `{ type: "board_m8", projectId, revision }` signal using the protocol schema.
 * Kept separate from `serverMessageSchema` / `m8ServerUpdateSchema` by protocol design (18.2).
 */
export function parseBoardM8Signal(raw: unknown): BoardM8Signal | null {
  const parsed = boardM8SignalSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Fallback base-scene identity derived from scene content.
 * Used only when a server `base.seq` / `Ygg-Board-Base-Seq` header is absent (e.g. demo stub or local preview).
 */
export function deriveBoardSceneBaseKey(scene: BoardScene): string {
  const branchSig = scene.map.branches.map(b => `${b.branchId}:${b.name}`).join(",");
  const featureSig = scene.map.features
    .map(f => `${f.featureId}@${f.branchId}#${f.place}:${f.status.code}`)
    .join(",");
  const c = scene.hud.counts;
  const countSig = `${c.failed}/${c.stale}/${c.untested}/${c.passed}/${c.changed}/${c.active}`;
  return `${scene.version}|${scene.map.trunk}|${branchSig}|${featureSig}|${countSig}`;
}

export function createBoardSceneM8State(
  scene: BoardScene,
  baseSeq: number | null = null,
  base?: BoardSceneBase,
): BoardSceneM8State {
  const effectiveBaseSeq = base?.seq ?? baseSeq;
  return {
    scene,
    baseSeq: effectiveBaseSeq,
    m8Revision: scene.m8?.revision ?? null,
    ...(base ? { base } : {}),
    fallbackBaseKey: deriveBoardSceneBaseKey(scene),
  };
}

/**
 * Apply either a full `/board/scene` response (with optional `Ygg-Board-Base-Seq`) or a cheap
 * `/board/scene/m8` response (`{ base, revision, scene }`), dropping any response whose `base.seq`
 * or `revision` is lower than what is currently held.
 */
export function applyBoardSceneM8Refresh(
  current: BoardSceneM8State | null,
  payload: BoardSceneM8RefreshPayload,
): BoardSceneM8State {
  if (payload.kind === "m8_refresh") {
    const { base, revision, scene } = payload.response;
    if (current) {
      if (current.baseSeq !== null && base.seq < current.baseSeq) {
        return current;
      }
      if (current.m8Revision !== null && revision < current.m8Revision) {
        return current;
      }
    }
    return {
      scene,
      baseSeq: base.seq,
      m8Revision: revision,
      base,
      fallbackBaseKey: deriveBoardSceneBaseKey(scene),
    };
  }

  const nextBaseSeq = payload.baseSeq ?? null;
  const nextM8Revision = payload.scene.m8?.revision ?? null;
  const nextFallbackBaseKey = deriveBoardSceneBaseKey(payload.scene);

  if (current) {
    if (current.baseSeq !== null && nextBaseSeq !== null) {
      if (nextBaseSeq < current.baseSeq) {
        return current;
      }
      if (
        current.m8Revision !== null &&
        nextM8Revision !== null &&
        nextM8Revision < current.m8Revision
      ) {
        return current;
      }
    } else if (
      nextFallbackBaseKey === current.fallbackBaseKey &&
      current.m8Revision !== null &&
      nextM8Revision !== null &&
      nextM8Revision < current.m8Revision
    ) {
      return current;
    }
  }

  return {
    scene: payload.scene,
    baseSeq: nextBaseSeq,
    m8Revision: nextM8Revision,
    fallbackBaseKey: nextFallbackBaseKey,
  };
}

/** True when two held Board scene states represent different compiled base scenes. */
export function didBoardSceneBaseChange(
  prev: BoardSceneM8State | null,
  next: BoardSceneM8State,
): boolean {
  if (!prev) return true;
  if (prev.baseSeq !== null && next.baseSeq !== null) {
    return next.baseSeq !== prev.baseSeq;
  }
  return next.fallbackBaseKey !== prev.fallbackBaseKey;
}

/**
 * True when a WebSocket M8 frame or `board_m8` signal should trigger a cheap
 * `GET /api/projects/:id/board/scene/m8` refresh.
 * Ordinary `m8_work_item` / `m8_conversation_entry` / `m8_conversation` frames do not
 * trigger a Board refetch — the server coalesces relevant changes into `board_m8`.
 */
export function shouldRefreshBoardForM8Update(
  message: M8ServerUpdate | BoardM8Signal,
  activeProjectId: string | null,
): boolean {
  if (!activeProjectId) return false;
  switch (message.type) {
    case "m8_ready":
      return true;
    case "board_m8":
      return message.projectId === activeProjectId;
    case "m8_conversation":
    case "m8_conversation_entry":
    case "m8_work_item":
    case "m8_project_settings":
      return false;
  }
}

/** Classify any incoming WS frame into a full `/board/scene` refetch, cheap `/board/scene/m8` refresh, or no-op. */
export function classifyBoardWsRefresh(
  message: { type: string; projectId?: string },
  activeProjectId: string | null,
): BoardWsRefreshKind {
  if (!activeProjectId) return "none";
  if (message.type === "board") {
    return message.projectId === activeProjectId ? "full" : "none";
  }
  if (message.type === "board_m8") {
    return message.projectId === activeProjectId ? "m8" : "none";
  }
  if (message.type === "m8_ready") {
    return "m8";
  }
  return "none";
}

/**
 * Headless Board scene sync controller coordinating full `/board/scene` loads,
 * cheap `/board/scene/m8` refreshes, server-identity staleness checks, and
 * bounded backoff retries after failed `/board/scene/m8` refreshes.
 */
export function createBoardSceneSyncController<Handle = ReturnType<typeof setTimeout>>(
  api: BoardSceneSyncApi,
  callbacks: BoardSceneSyncCallbacks,
  options: BoardSceneSyncOptions<Handle> = {},
): BoardSceneSyncController {
  const retryBaseDelayMs = options.retryBaseDelayMs ?? BOARD_M8_RETRY_BASE_DELAY_MS;
  const retryMaxDelayMs = options.retryMaxDelayMs ?? BOARD_M8_RETRY_MAX_DELAY_MS;
  const retryFactor = options.retryFactor ?? BOARD_M8_RETRY_FACTOR;
  const maxRetryAttempts = options.maxRetryAttempts ?? BOARD_M8_MAX_RETRY_ATTEMPTS;
  const timers: BoardSceneSyncTimers<Handle> = options.timers ?? {
    schedule: (cb, ms) => setTimeout(cb, ms) as unknown as Handle,
    cancel: handle => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
  };

  let activeProjectId: string | null = null;
  let heldState: BoardSceneM8State | null = null;
  let postMerge: BoardPostMergeState = IDLE_BOARD_POST_MERGE;
  // A refresh that came while the Board waited for the scene after a Merge.
  let refreshSkipped = false;
  let fullFetchToken = 0;
  let m8RefreshToken = 0;
  let retryTimer: Handle | null = null;
  let retryAttempt = 0;

  function setPostMerge(projectId: string | null, next: BoardPostMergeState) {
    const changed = postMerge.updating !== next.updating;
    postMerge = next;
    if (changed && projectId) {
      callbacks.onUpdatingChange?.(projectId, next.updating);
    }
  }

  function markPostMergeUpdating(projectId: string, preMergeHead?: string | null) {
    if (activeProjectId !== projectId) return;
    const head = preMergeHead !== undefined ? preMergeHead : (heldState?.scene.hud.head ?? null);
    setPostMerge(projectId, beginPostMergeUpdate(postMerge, head));
  }

  function clearRetryTimerOnly() {
    if (retryTimer !== null) {
      timers.cancel(retryTimer);
      retryTimer = null;
    }
  }

  function cancelRetry() {
    clearRetryTimerOnly();
    retryAttempt = 0;
  }

  function scheduleRetry(projectId: string, refreshOpts?: { fresh?: boolean }) {
    if (activeProjectId !== projectId) return;
    if (retryAttempt >= maxRetryAttempts) return;
    clearRetryTimerOnly();
    retryAttempt += 1;
    const delayMs = computeBackoffMs(retryAttempt, {
      baseDelayMs: retryBaseDelayMs,
      maxDelayMs: retryMaxDelayMs,
      factor: retryFactor,
    });
    retryTimer = timers.schedule(() => {
      retryTimer = null;
      if (activeProjectId !== projectId) return;
      void runRefreshM8(projectId, refreshOpts, true);
    }, delayMs);
  }

  function setActiveProject(projectId: string | null) {
    if (projectId === activeProjectId) return;
    const prevProjectId = activeProjectId;
    cancelRetry();
    setPostMerge(prevProjectId, IDLE_BOARD_POST_MERGE);
    activeProjectId = projectId;
    heldState = null;
    fullFetchToken += 1;
    m8RefreshToken += 1;
  }

  function seedState(projectId: string, state: BoardSceneM8State) {
    cancelRetry();
    setPostMerge(activeProjectId, IDLE_BOARD_POST_MERGE);
    activeProjectId = projectId;
    heldState = state;
    fullFetchToken += 1;
    m8RefreshToken += 1;
  }

  function applyLocalScene(projectId: string, scene: BoardScene) {
    if (activeProjectId !== projectId) return;
    const prev = heldState;
    const next = createBoardSceneM8State(scene, null);
    heldState = next;
    callbacks.onState(projectId, next, { baseChanged: didBoardSceneBaseChange(prev, next) });
  }

  async function fetchFullScene(projectId: string, fetchOptions?: { showLoading?: boolean }) {
    if (activeProjectId !== projectId) {
      setActiveProject(projectId);
    }
    const token = ++fullFetchToken;
    const startedAtGeneration = postMerge.generation;
    if (fetchOptions?.showLoading) {
      callbacks.onLoading?.(projectId);
    }
    const result = await api.getBoardScene(projectId);
    if (activeProjectId !== projectId || token !== fullFetchToken) {
      return;
    }
    if (result.status === "ok") {
      cancelRetry();
      if (postMerge.updating && startedAtGeneration < postMerge.generation) {
        return;
      }
      setPostMerge(
        projectId,
        reconcilePostMergeUpdate(postMerge, {
          kind: "full_scene",
          head: result.scene.hud.head,
          startedAtGeneration,
        }),
      );
      // It can be newer than this scene.
      if (refreshSkipped) {
        refreshSkipped = false;
        void refreshM8(projectId);
      }
      const prev = heldState;
      const next = applyBoardSceneM8Refresh(prev, {
        kind: "full_scene",
        scene: result.scene,
        baseSeq: result.baseSeq,
      });
      if (prev && next === prev) {
        return;
      }
      heldState = next;
      callbacks.onState(projectId, next, { baseChanged: true });
    } else if (result.status === "not_found") {
      cancelRetry();
      setPostMerge(projectId, IDLE_BOARD_POST_MERGE);
      heldState = null;
      callbacks.onNotFound(projectId, result.message);
    } else {
      setPostMerge(projectId, IDLE_BOARD_POST_MERGE);
      heldState = null;
      callbacks.onError(projectId, result.message);
    }
  }

  async function runRefreshM8(
    projectId: string,
    refreshOptions: { fresh?: boolean } | undefined,
    isRetry: boolean,
  ) {
    if (activeProjectId !== projectId) return;
    if (isRetry) {
      clearRetryTimerOnly();
    } else {
      cancelRetry();
    }
    const token = ++m8RefreshToken;
    const startedAtGeneration = postMerge.generation;
    let result: BoardSceneM8RefreshResult;
    try {
      result = await api.getBoardSceneM8(projectId, refreshOptions);
    } catch (err) {
      result = {
        status: "error",
        message: err instanceof Error ? err.message : "Network error",
      };
    }
    if (activeProjectId !== projectId || token !== m8RefreshToken) {
      return;
    }
    if (result.status === "ok") {
      cancelRetry();
      if (postMerge.updating) {
        refreshSkipped = true;
        return;
      }
      const prev = heldState;
      const next = applyBoardSceneM8Refresh(prev, {
        kind: "m8_refresh",
        response: result.data,
      });
      if (prev && next === prev) {
        return;
      }
      heldState = next;
      callbacks.onState(projectId, next, { baseChanged: didBoardSceneBaseChange(prev, next) });
    } else if (result.status === "not_found") {
      cancelRetry();
      setPostMerge(projectId, IDLE_BOARD_POST_MERGE);
      heldState = null;
      callbacks.onNotFound(projectId, result.message);
    } else {
      // On "unavailable" (503) or transient "error", keep the currently held scene intact
      // and retry with bounded exponential backoff until success, next board_m8, or reconnect.
      scheduleRetry(projectId, refreshOptions);
    }
  }

  function refreshM8(projectId: string, refreshOptions?: { fresh?: boolean }) {
    return runRefreshM8(projectId, refreshOptions, false);
  }

  async function handleWsMessage(message: {
    type: string;
    projectId?: string;
  }): Promise<BoardWsRefreshKind> {
    const kind = classifyBoardWsRefresh(message, activeProjectId);
    if (!activeProjectId || kind === "none") return "none";
    if (kind === "full") {
      await fetchFullScene(activeProjectId, { showLoading: false });
    } else {
      await refreshM8(activeProjectId);
    }
    return kind;
  }

  return {
    getState: () => heldState,
    isPostMergeUpdating: () => postMerge.updating,
    markPostMergeUpdating,
    setActiveProject,
    seedState,
    applyLocalScene,
    fetchFullScene,
    refreshM8,
    cancelRetry,
    handleWsMessage,
  };
}

export function hasAcceptedAllBoardConfirmations(
  requiredConfirmations: readonly BoardM8Ready["requiredConfirmations"][number][],
  accepted: Partial<Record<BoardM8ConfirmationFlag, boolean>>,
): boolean {
  return requiredConfirmations.every(item => Boolean(accepted[item.flag]));
}

export function extractBoardMergeConfirmOptions(
  intent: BoardM8MergeIntent,
  accepted?: Partial<Record<BoardM8ConfirmationFlag, boolean>>,
): LandConfirmOptions {
  const opts: LandConfirmOptions = {};
  if (intent.params.confirmAcceptanceFailed && (!accepted || accepted.confirmAcceptanceFailed)) {
    opts.confirmAcceptanceFailed = true;
  }
  if (intent.params.confirmChecksUnavailable && (!accepted || accepted.confirmChecksUnavailable)) {
    opts.confirmChecksUnavailable = true;
  }
  if (intent.params.confirmPartialChecks && (!accepted || accepted.confirmPartialChecks)) {
    opts.confirmPartialChecks = true;
  }
  return opts;
}

export function createBoardM8IntentHandlersFromClient(
  client: Pick<M8Client, "resolveApprovalCard" | "answerQuestionCard" | "landWorkItem">,
  callbacks: {
    onOpenTask: (workItemId: string, tab?: "diff") => void;
    onApprovalResolved?: (response: ResolveApprovalCardResponse) => void;
    onQuestionAnswered?: (projectId: string, cardId: string, entry: ConversationMessageEntry) => void;
    onLandAccepted?: (workItem: WorkItem) => void;
  },
): BoardM8IntentHandlers {
  return {
    resolveApproval: (projectId, cardId, optionId) =>
      client.resolveApprovalCard(projectId, cardId, { optionId }).then(res => {
        callbacks.onApprovalResolved?.(res);
        return res;
      }),
    answerQuestion: (projectId, cardId, text) =>
      client.answerQuestionCard(projectId, cardId, { text }).then(entry => {
        callbacks.onQuestionAnswered?.(projectId, cardId, entry);
        return entry;
      }),
    mergeTask: async (projectId, workItemId, candidateSha, confirm) => {
      const result = await client.landWorkItem(projectId, workItemId, {
        candidateSha,
        ...(confirm?.confirmAcceptanceFailed ? { confirmAcceptanceFailed: true } : {}),
        ...(confirm?.confirmChecksUnavailable ? { confirmChecksUnavailable: true } : {}),
        ...(confirm?.confirmPartialChecks ? { confirmPartialChecks: true } : {}),
        ...(confirm?.confirmUnreviewed ? { confirmUnreviewed: true } : {}),
      });
      if (result.status === "accepted") {
        callbacks.onLandAccepted?.(result.workItem);
      }
      return result;
    },
    openTask: (workItemId, tab) => callbacks.onOpenTask(workItemId, tab),
  };
}

export function isHttpConflictError(err: unknown): boolean {
  if (err instanceof ApiClientError) {
    return err.status === 409;
  }
  if (typeof err === "object" && err !== null) {
    return (err as { status?: unknown }).status === 409;
  }
  return false;
}

export async function dispatchBoardM8Intent(opts: {
  projectId: string;
  intent: BoardM8Intent;
  handlers: BoardM8IntentHandlers;
  answerText?: string;
  acceptedConfirmations?: Partial<Record<BoardM8ConfirmationFlag, boolean>>;
  requiredConfirmations?: readonly BoardM8Ready["requiredConfirmations"][number][];
  extraConfirm?: LandConfirmOptions;
  locale?: UiLocale;
  onRefreshM8?: (projectId: string) => void | Promise<void>;
  onMergeCompleted?: (projectId: string, workItem: WorkItem) => void;
}): Promise<DispatchBoardM8IntentResult> {
  const { projectId, intent, handlers, onRefreshM8 } = opts;
  const strings = getStrings(opts.locale);
  if (!intent.enabled) {
    return {
      ok: false,
      error: intent.disabledReason ?? strings.board.m8.actionFailedFallback,
    };
  }

  try {
    switch (intent.code) {
      case "resolve_approval": {
        await handlers.resolveApproval(projectId, intent.params.cardId, intent.params.optionId);
        void onRefreshM8?.(projectId);
        return { ok: true, kind: "resolved" };
      }
      case "answer_question": {
        const trimmed = opts.answerText?.trim() ?? "";
        if (!trimmed) {
          return { ok: false, error: strings.board.m8.emptyAnswerError };
        }
        await handlers.answerQuestion(projectId, intent.params.cardId, trimmed);
        void onRefreshM8?.(projectId);
        return { ok: true, kind: "answered" };
      }
      case "merge_task": {
        if (
          opts.requiredConfirmations &&
          opts.requiredConfirmations.length > 0 &&
          !hasAcceptedAllBoardConfirmations(
            opts.requiredConfirmations,
            opts.acceptedConfirmations ?? {},
          )
        ) {
          return { ok: false, error: strings.board.m8.acceptConfirmationsHint };
        }
        const confirm: LandConfirmOptions = {
          ...extractBoardMergeConfirmOptions(intent, opts.acceptedConfirmations),
          ...opts.extraConfirm,
        };
        const result = await handlers.mergeTask(
          projectId,
          intent.params.workItemId,
          intent.params.candidateSha,
          confirm,
        );
        if (result.status === "accepted") {
          if (result.workItem.state === "landed" && opts.onMergeCompleted) {
            opts.onMergeCompleted(projectId, result.workItem);
          } else {
            void onRefreshM8?.(projectId);
          }
          return { ok: true, kind: "merged" };
        }
        if (result.status === "confirmation_required") {
          void onRefreshM8?.(projectId);
          return {
            ok: false,
            error: result.confirmation.error,
            conflict: true,
            confirmation: result.confirmation,
          };
        }
        void onRefreshM8?.(projectId);
        return {
          ok: false,
          error: result.error.error,
          conflict: true,
          candidateChanged: result.error,
        };
      }
      case "open_task": {
        handlers.openTask(intent.params.workItemId, intent.params.tab);
        return { ok: true, kind: "opened" };
      }
    }
  } catch (err) {
    const conflict = isHttpConflictError(err);
    if (conflict) {
      void onRefreshM8?.(projectId);
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : strings.board.m8.actionFailedFallback,
      ...(conflict ? { conflict: true } : {}),
      ...(isCoordinatorChanged(err) ? { coordinatorChanged: true } : {}),
    };
  }
}

/**
 * Resolves the `resolve_approval` intent for clicking `optionId` on a Board decision card.
 */
export function resolveBoardDecisionOptionIntent(
  decision: BoardM8Decision,
  optionId: string,
): BoardM8Intent | null {
  if (decision.kind !== "approval") return null;
  const option = decision.options.find(item => item.optionId === optionId);
  return option ? option.intent : null;
}

/**
 * Dispatches an approval option click on a Board decision card, skipping when disabled or missing.
 */
export async function executeBoardDecisionOptionClick(params: {
  decision: BoardM8Decision;
  optionId: string;
  disabled?: boolean;
  dispatch: (opts: { intent: BoardM8Intent }) => Promise<DispatchBoardM8IntentResult>;
}): Promise<{ dispatched: boolean; error: string | null }> {
  if (params.disabled) return { dispatched: false, error: null };
  const intent = resolveBoardDecisionOptionIntent(params.decision, params.optionId);
  if (!intent) return { dispatched: false, error: null };
  const result = await params.dispatch({ intent });
  return { dispatched: true, error: result.ok ? null : result.error };
}

/**
 * Dispatches clicking the "Review of #n is waiting for this approval" pill on a Board decision card.
 */
export async function executeBoardDecisionReviewTaskClick(params: {
  decision: BoardM8Decision;
  disabled?: boolean;
  dispatch: (opts: { intent: BoardM8Intent }) => Promise<DispatchBoardM8IntentResult>;
}): Promise<{ dispatched: boolean; error: string | null }> {
  if (
    params.disabled ||
    params.decision.kind !== "approval" ||
    !params.decision.reviewTask ||
    !params.decision.reviewTask.openIntent.enabled
  ) {
    return { dispatched: false, error: null };
  }
  const result = await params.dispatch({ intent: params.decision.reviewTask.openIntent });
  return { dispatched: true, error: result.ok ? null : result.error };
}
