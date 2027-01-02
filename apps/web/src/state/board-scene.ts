import {
  compileBoardScene,
  type AcceptanceConcern,
  type BoardIntent,
  type BoardM8Intent,
  type BoardM8Merged,
  type BoardM8WithoutFeature,
  type BoardM8Working,
  type BoardPosition,
  type BoardSampleScene,
  type BoardScene,
  type BoardVerifyRequest,
  type BoardView,
  type Layer,
  type MarkBoardSeenRequest,
  type RunningBoardVerify,
  type SampleStatus,
  type SampleVerification,
  type TestCounts,
  type TestGroup,
  type TestResultFailureKind,
  type WorkItem,
} from "@ygg/protocol";
import {
  buildBoardFilterHud,
  deriveBoardFeatureWorkStatus,
  deriveBoardNodeMarks,
  doesFeatureMatchBoardFilter,
  featureFilter,
  isFeatureActivelyWorking,
  isWorkingRefRunning,
  type BoardFeatureWorkStatus,
  type BoardFilterKey,
  type BoardFilterPillItem,
  type BoardNodeEvidenceMark,
  type BoardNodeMarksViewModel,
  type BoardNodeNeedsYouMark,
  type BoardNodeWorkMark,
} from "./board-filters.js";
import {
  BOARD_MAX_PX_PER_GU,
  boardHasNotRunYet,
  computeCubicEdgeGeometry,
  formatBoardTally,
  formatPlannedSampleLabel,
  formatSampleGroupCounts,
  formatSampleGroupDescription,
  getEdgeKey,
  getEdgeStrokeWidthPx,
  getSampleDotVisual,
  getStatusVisual,
  hasRecordedBoardRun,
  isFeatureNoTest,
  isFeatureNotRunYet,
  isSampleNoTest,
  isSampleNotRunYet,
  resolveSampleMetadata,
  type BoardPoint,
  type CubicEdgeGeometry,
  type SampleDotVisual,
  type SceneStatusCode,
  type StatusVisual,
  type TreeNodeId,
} from "./board-tree.js";
import {
  buildFeatureMarkersViewModel,
  buildL0AttentionEntries,
  buildL0ReadyGroup,
  buildL1ComingUp,
  buildL1WaitingForYou,
  dedupeWorkingTasks,
  localizeBoardDisabledReason,
  sortMergedTasksNewestFirst,
  type BoardFeatureMarkersViewModel,
  type L0AttentionEntry,
  type L0ReadyGroupViewModel,
  type L1ComingUpViewModel,
  type L1WaitingForYouViewModel,
} from "./board-m8.js";

import type { BoardViewMode } from "./preferences.js";
import { stripCheckOutput } from "./terminal-text.js";
import { createAnchorChipFromBoard, type ComposerAnchorChip } from "./m8-anchors.js";

import { getStrings, getUiLocale, STRINGS, type UiLocale } from "../i18n/strings.js";

export * from "./board-tree.js";
export * from "./board-m8.js";
export {
  deriveBoardNodeMarks,
  type BoardNodeEvidenceMark,
  type BoardNodeMarksViewModel,
  type BoardNodeNeedsYouMark,
  type BoardNodeWorkMark,
};
export type BoardAnchorSelection = ComposerAnchorChip;

export type BoardLevel = "L0" | "branch" | "L1" | "L2";
export type BoardLens = "all" | "attention";
export type BoardSlot = BoardPosition;

export const BOARD_RAIL_WIDTH_PX = 340;
export const BOARD_STACK_MAX_WIDTH_PX = 820;
export const BOARD_COMPACT_HEADER_MAX_WIDTH_PX = 1080;
export const BOARD_MAP_PADDING_X_PX = 12;
export const BOARD_MAP_PADDING_Y_PX = 10;
export const BOARD_TRUNK_LINE_HEIGHT_PX = 28;
export const BOARD_TOPBAR_HEIGHT_PX = 44;

export const BOARD_HEADER_NAV_ROW_HEIGHT_PX = 30;
export const BOARD_HEADER_HUD_ROW_HEIGHT_PX = 26;
export const BOARD_HEADER_ROW_GAP_PX = 6;
export const BOARD_HEADER_PADDING_Y_PX = 8;
export const BOARD_HEADER_BORDER_BOTTOM_PX = 1;
export const BOARD_HEADER_HEIGHT_PX =
  BOARD_HEADER_PADDING_Y_PX * 2 +
  BOARD_HEADER_NAV_ROW_HEIGHT_PX +
  BOARD_HEADER_ROW_GAP_PX +
  BOARD_HEADER_HUD_ROW_HEIGHT_PX +
  BOARD_HEADER_BORDER_BOTTOM_PX;

export const BOARD_SCENE_CONFLICT_NOTICE = "Board changed, try again.";

export type BoardSceneNavState =
  | { level: "L0" }
  | { level: "branch"; branchId: string }
  | { level: "L1"; featureId: string }
  | { level: "L2"; featureId: string; sampleId: string };

export type BoardGuRect = BoardScene["map"]["bounds"];
export type BoardPxRect = { left: number; top: number; width: number; height: number };

export type BoardAreaRect = { x: number; y: number; width: number };

export type BoardAreasLayout = {
  headerArea: { x: number; y: number; width: number; height: number };
  mapArea: BoardAreaRect & { clientWidth: number };
  railArea: BoardAreaRect;
  railVisible: true;
  railOverlaysMap: false;
  stacked: boolean;
};

export type LayoutBoardSceneOptions = {
  mapClientWidthPx?: number;
  scrollbarGutterPx?: number;
};

export type BoardViewportMeasurement = {
  containerWidthPx: number;
  mapClientWidthPx: number;
};

export type BoardLayoutInput = {
  containerWidthPx: number;
  mapClientWidthPx: number;
};

export type PositionedTrunkNode = {
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
};

export type PositionedBranch = {
  branchId: string;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
};

export type PositionedTwig = {
  guFrom: BoardPoint;
  guTo: BoardPoint;
  pxFrom: BoardPoint;
  pxTo: BoardPoint;
};

export type PositionedSample = {
  featureId: string;
  sampleId: string;
  place: number;
  guPoint: BoardPoint;
  pxPoint: BoardPoint;
  alignedPoint: BoardPoint;
};

export type PositionedFeature = {
  featureId: string;
  branchId: string;
  place: number;
  slot: BoardSlot;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
  twigBridge: PositionedTwig | null;
  twigs: readonly PositionedTwig[];
  samples: readonly PositionedSample[];
};

export type PositionedEdge = {
  key: string;
  kind: BoardScene["map"]["edges"][number]["kind"];
  branchId: string;
  featureId?: string;
  weightClass: 1 | 2 | 3 | 4;
  strokeWidthPx: number;
  gu: CubicEdgeGeometry;
  px: CubicEdgeGeometry;
};

export type PositionedFreeSlot = {
  slot: BoardSlot;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
};

export type BoardSceneLayout = {
  areas: BoardAreasLayout;
  pxPerGu: number;
  origin: BoardPoint;
  canvas: { widthPx: number; heightPx: number };
  trunkNode: PositionedTrunkNode;
  branches: readonly PositionedBranch[];
  features: readonly PositionedFeature[];
  edges: readonly PositionedEdge[];
  freePlaces: readonly PositionedFreeSlot[];
};

export type LayerVisual = {
  code: Layer;
  visibleLabel: string | null;
  railStyle: "none" | "solid" | "dotted" | "dashed" | "strong";
};

export type SalienceCode = BoardScene["map"]["features"][number]["salience"];

export type HudCountKey = keyof BoardScene["hud"]["counts"];

export type HudCountItem = {
  key: HudCountKey;
  label: string;
  count: number;
  emphasized: boolean;
  statusCode: SceneStatusCode | null;
};

export type HudActionControl = {
  label: string;
  tone: "primary" | "subtle";
  intent: BoardIntent;
};

export type HudLensControl = {
  lens: BoardLens;
  label: string;
  active: boolean;
  intent: Extract<BoardIntent, { code: "set_lens" }>;
};

export type FormatBoardTimestampOptions = {
  locale?: string;
  timeZone?: string;
};

export type HudViewModel = {
  counts: readonly HudCountItem[];
  primaryFilters: readonly BoardFilterPillItem[];
  moreFilters: readonly BoardFilterPillItem[];
  activeFilter: BoardFilterKey | null;
  activeMoreFilter: BoardFilterPillItem | null;
  head: string;
  running: boolean;
  runningVerify: RunningBoardVerify | null;
  coverageGap: number;
  tally: string | null;
  lastRun: { text: string; startedAt: string; isFailure: boolean } | null;
  lensControls: readonly HudLensControl[];
  actionControls: readonly HudActionControl[];
};

export type BoardBreadcrumbRole = "root" | "middle" | "current";

export type BoardBreadcrumbSegment = {
  kind: "root" | "branch" | "feature" | "sample";
  role: BoardBreadcrumbRole;
  text: string;
  title: string;
  ellipsize: boolean;
  isCurrent: boolean;
  intent: BoardIntent | null;
};

export type BoardHeaderViewModel = {
  breadcrumbLineCount: 1;
  rowCount: 2;
  heightPx: number;
  breadcrumbs: readonly BoardBreadcrumbSegment[];
  showEscHint: boolean;
  hud: HudViewModel;
};

export type BoardIntentOf<C extends BoardIntent["code"]> = BoardIntent & { code: C };

export type TrunkNodeControl = {
  role: "select";
  intent: BoardIntentOf<"zoom_to_map">;
};

export type TrunkNodeViewModel = {
  label: string;
  status: {
    token: { code: SceneStatusCode; text: string };
    visual: StatusVisual;
    dotVisual: SampleDotVisual;
  };
  hasOutgoingEdges: boolean;
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  selectIntent: BoardIntentOf<"zoom_to_map"> | null;
  controls: readonly TrunkNodeControl[];
  ariaLabel: string;
};

export type BranchNodeControl = {
  role: "select";
  intent: Extract<BoardIntent, { code: "zoom_to_branch" }>;
};

export type BranchNodeViewModel = {
  branchId: string;
  name: string;
  fullName: string;
  statusLine: string;
  sampleCount: number;
  hasOutgoingEdges: boolean;
  status: {
    token: { code: SceneStatusCode; text: string };
    visual: StatusVisual;
    dotVisual: SampleDotVisual;
  };
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  selectIntent: Extract<BoardIntent, { code: "zoom_to_branch" }> | null;
  controls: readonly BranchNodeControl[];
  ariaLabel: string;
};

export type FeatureVisibleLine =
  | {
      line: 1;
      kind: "title_status";
      title: string;
      status: {
        token: { code: SceneStatusCode; text: string };
        visual: StatusVisual;
        dotVisual: SampleDotVisual;
        display: "symbol_only";
        visibleText: null;
        accessibleLabel: string;
      };
    }
  | {
      line: 2;
      kind: "signal";
      signal: NonNullable<BoardScene["map"]["features"][number]["signal"]>;
    };

export type SampleNodeControl = {
  role: "select";
  intent: Extract<BoardIntent, { code: "zoom_to_sample" }>;
};

export type SampleNodeViewModel = {
  featureId: string;
  sampleId: string;
  place: number;
  text: string;
  planned?: boolean;
  primaryReason: string | null;
  detailLine: string | null;
  status: {
    token: { code: SceneStatusCode; text: string };
    label?: string;
    visual: StatusVisual;
  };
  dotVisual: SampleDotVisual;
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  selectIntent: Extract<BoardIntent, { code: "zoom_to_sample" }> | null;
  controls: readonly SampleNodeControl[];
  ariaLabel: string;
};

export type FeatureNodeControl = {
  role: "select" | "move";
  intent: BoardIntent;
};

export type BoardConcernViewModel = {
  code: AcceptanceConcern["code"];
  label: string;
  emphasized: boolean;
};

export function getBoardConcern(
  attention: BoardScene["rail"]["attention"],
  featureId: string,
  concern?: AcceptanceConcern,
): BoardConcernViewModel | undefined {
  if (!concern) return;
  return {
    code: concern.code,
    label: STRINGS.acceptance.concern(
      concern.taskNumber,
      concern.failingCount > 0 ? concern.failingCount : undefined,
    ),
    emphasized: attention.some(item => item.code === concern.code && item.featureId === featureId),
  };
}

export type FeatureNodeViewModel = {
  concern?: BoardConcernViewModel;
  markers?: BoardFeatureMarkersViewModel;
  featureId: string;
  branchId: string;
  place: number;
  name: string;
  fullTitle: string;
  tally: string | null;
  sampleCount: number;
  hasOutgoingTwig: boolean;
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  workStatus: BoardFeatureWorkStatus;
  nodeMarks: BoardNodeMarksViewModel;
  filterDimmed: boolean;
  /** A filter is on and this feature is in it: full strength, however quiet it is. */
  filterMatch: boolean;
  visibleLines: readonly FeatureVisibleLine[];
  signal: BoardScene["map"]["features"][number]["signal"];
  samples: readonly SampleNodeViewModel[];
  selectIntent: Extract<BoardIntent, { code: "zoom_to_feature" }> | null;
  moveIntent: Extract<BoardIntent, { code: "move_feature" }> | null;
  controls: readonly FeatureNodeControl[];
  ariaLabel: string;
};

export type EdgeViewModel = {
  key: string;
  kind: BoardScene["map"]["edges"][number]["kind"];
  branchId: string;
  featureId?: string;
  weightClass: 1 | 2 | 3 | 4;
  strokeWidthPx: number;
  status: {
    token: { code: SceneStatusCode; text: string };
    visual: StatusVisual;
  };
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
};

export type L0RailViewModel = {
  level: "L0";
  boardLocale: UiLocale;
  lastRunLine: string;
  title: string;
  m8Titles: NonNullable<BoardScene["m8"]>["titles"] | null;
  attention: Readonly<BoardScene["rail"]["attention"]>;
  attentionEntries: readonly L0AttentionEntry[];
  readyToMerge: L0ReadyGroupViewModel | null;
  withoutFeature: readonly BoardM8WithoutFeature[];
  empty: { text: string; lastRunLine: string } | null;
};

export type BranchRailLeafViewModel = {
  concern?: BoardConcernViewModel;
  featureId: string;
  name: string;
  place: number;
  status: { token: { code: SceneStatusCode; text: string }; label?: string; visual: StatusVisual };
  tally: string | null;
  line: string | null;
  intent: BoardIntent;
};

export type BranchSampleCounts = {
  failed: number;
  stale: number;
  untested: number;
  passed_verified: number;
  passed_unfalsified: number;
};

export type BranchRailViewModel = {
  level: "branch";
  branchId: string;
  name: string;
  summary: string | null;
  statusLine: string;
  status: { token: { code: SceneStatusCode; text: string }; label?: string; visual: StatusVisual };
  sampleCounts: readonly L1SampleCountItem[];
  sampleCountTotals: BranchSampleCounts;
  leaves: readonly BranchRailLeafViewModel[];
  backIntent: BoardIntent | null;
  zoomOutIntent: BoardIntent | null;
};

export type L1ActionControl = {
  label: string;
  tone: "primary" | "subtle";
  intent: BoardIntent;
};

export type L1BehaviourViewModel = {
  id: string;
  text: string;
  layer: LayerVisual;
};

export type L1SampleViewModel = {
  id: string;
  text: string;
  planned?: boolean;
  input?: string;
  output?: string;
  covers?: TestGroup;
  tests?: TestCounts;
  testsLine: string | null;
  layer: LayerVisual;
  status: { token: { code: SceneStatusCode; text: string }; label?: string; visual: StatusVisual };
  reasons: readonly { code: string; text: string }[];
  summary: string | null;
  intent: Extract<BoardIntent, { code: "zoom_to_sample" }> | null;
};

export type L1SampleStatusChangeViewModel = {
  sampleId: string;
  text: string;
  before: { code: SceneStatusCode; text: string };
  beforeVisual: StatusVisual;
  now: { code: SceneStatusCode; text: string };
  nowVisual: StatusVisual;
  intent: BoardIntent;
};

export type L1SampleCountItem = {
  code: SampleStatus;
  count: number;
  label?: string;
  visual: StatusVisual;
};

export type L1WorkingTaskViewModel = BoardM8Working;

export type L1MergedTaskViewModel = BoardM8Merged;

export type L1RelationItemViewModel =
  BoardScene["rail"]["features"][number]["relations"]["checkNext"]["items"][number] & {
    statusLabel?: string;
  };

export type L1RelationGroupViewModel = {
  count: number;
  visibleCount: number;
  items: readonly L1RelationItemViewModel[];
};

export type L1RailViewModel = {
  level: "L1";
  boardLocale: UiLocale;
  featureId: string;
  titles: BoardScene["rail"]["titles"];
  header: {
    title: string;
    concern?: BoardConcernViewModel;
    branch: { text: string; intent: BoardIntent };
    summary: string | null;
    status: { token: { code: SceneStatusCode; text: string }; label?: string; visual: StatusVisual };
    tally: string | null;
    sampleCounts: readonly L1SampleCountItem[];
    sampleCountTotals: BoardScene["rail"]["features"][number]["sampleCounts"];
    primaryReason: { code: string; text: string } | null;
    /** `null` without samples: the empty list says so. */
    statusSentence: string | null;
    backIntent: BoardIntent | null;
    zoomOutIntent: BoardIntent | null;
    actionControls: readonly L1ActionControl[];
  };
  sinceLastSeen: {
    commits: readonly { sha: string; subject: string }[];
    remainingCommits: number;
    sampleStatusChanges: readonly L1SampleStatusChangeViewModel[];
  } | null;
  workingNow: readonly { sessionId: string; title: string }[];
  workingTasks: readonly L1WorkingTaskViewModel[];
  mergedTasks: readonly L1MergedTaskViewModel[];
  touchedTasks: readonly L1MergedTaskViewModel[];
  waitingForYou: L1WaitingForYouViewModel | null;
  comingUp: L1ComingUpViewModel | null;
  relations: {
    checkNext: L1RelationGroupViewModel;
    dependsOn: L1RelationGroupViewModel;
  };
  behaviours: {
    count: number;
    visibleCount: number;
    items: readonly L1BehaviourViewModel[];
  };
  samples: {
    count: number;
    visibleCount: number;
    items: readonly L1SampleViewModel[];
  };
  paths: {
    count: number;
    visibleCount: number;
    items: readonly string[];
  };
};

export type L2SourceViewModel =
  | {
      code: "found";
      file: string;
      startLine: number;
      endLine: number;
      commit: string;
      lines: readonly { lineNumber: number; text: string }[];
    }
  | {
      code: "not_found";
      text: string;
    };

export type L2FailureKindMeta = {
  kind: TestResultFailureKind;
  label: string;
  description: string;
};

export type L2VerificationViewModel = {
  state: SampleVerification["state"];
  acceptance?: {
    version?: number;
    inProcess: boolean;
    proofKind?: "structure";
    proofLabel?: string;
  };
  referenceLabel?: string;
  headline: string;
  taskNumber: number | null;
  taskLabel: string | null;
  workItemId: string | null;
  fullText: string;
  detail: string | null;
};

export type BoardVerifyIntent = NonNullable<BoardSampleScene["verifyIntent"]>;

export type L2VerifyState = "idle" | "running" | "disabled";

export type L2VerifyControlViewModel = {
  state: L2VerifyState;
  enabled: boolean;
  label: string;
  disabledReason: string | null;
  statusNote: string | null;
  error: string | null;
  intent: BoardVerifyIntent | null;
};

export type L2RailOptions = {
  taskNumberById?: ReadonlyMap<string, number>;
  acceptanceTasksById?: ReadonlyMap<string, WorkItem>;
  verifySubmitting?: boolean;
  verifyError?: string | null;
};

export type L2HistoryEntryViewModel = {
  commit: string;
  startedAt: string;
  startedAtLabel: string;
  result: {
    code: "passed" | "failed" | "skipped";
    text: string;
    failureKind?: TestResultFailureKind;
  };
  durationLabel: string;
};

export type L2GroupTestItem = {
  name: string;
  status: "failed" | "skipped" | "passed";
  message?: string;
};

export type L2GroupTestsViewModel = {
  attention: readonly L2GroupTestItem[];
  passed: readonly L2GroupTestItem[];
  passedTotal: number;
  remaining: number;
  remainingInPassed: boolean;
};

export type L2RailViewModel = {
  level: "L2";
  boardLocale: UiLocale;
  featureId: string;
  sampleId: string;
  frozenBindingRev?: number;
  featureTitle: string;
  concern?: BoardConcernViewModel;
  text: string;
  planned?: boolean;
  input?: string;
  output?: string;
  covers?: TestGroup;
  tests?: TestCounts;
  groupDescription: string | null;
  groupTests: L2GroupTestsViewModel | null;
  testsLine: string | null;
  layer: LayerVisual;
  boundBy: string | null;
  acceptanceOnly?: boolean;
  status: { token: { code: SceneStatusCode; text: string }; label?: string; visual: StatusVisual };
  reasons: readonly { code: string; text: string }[];
  verification: L2VerificationViewModel | null;
  verify: L2VerifyControlViewModel | null;
  failureKind: L2FailureKindMeta | null;
  failureMessage: string | null;
  source: L2SourceViewModel;
  history: readonly L2HistoryEntryViewModel[];
  backIntent: BoardIntent | null;
  zoomOutIntent: BoardIntent | null;
  askAgentIntent: BoardIntent | null;
};

export type RailViewModel = L0RailViewModel | BranchRailViewModel | L1RailViewModel | L2RailViewModel;

export type MovePlaceKind = "current" | "occupied" | "gap" | "next";

export type MovePlaceOption = {
  slot: BoardSlot;
  branchId: string;
  branchName: string;
  colIndex: number;
  rowIndex: number;
  kind: MovePlaceKind;
  featureId: string | null;
  label: string;
  disabled: boolean;
};

export type MoveBranchColumn = {
  branchId: string;
  branchName: string;
  options: readonly MovePlaceOption[];
};

export type MoveSlotGrid = {
  featureTitle: string;
  columns: readonly MoveBranchColumn[];
  options: readonly MovePlaceOption[];
};

const LAYER_RAIL_STYLE: Readonly<Record<Layer, LayerVisual["railStyle"]>> = {
  intent: "none",
  fact: "solid",
  inference: "dotted",
  hypothesis: "dashed",
  verdict: "strong",
};

export function formatBoardTimestamp(
  iso: string,
  options: FormatBoardTimestampOptions = {},
): string {
  const trimmed = iso.trim();
  if (!trimmed) return iso;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return iso;

  const rawLocale = options.locale ?? getUiLocale();
  const isZh = /^zh(?:-|$)/i.test(rawLocale.trim());
  const timeZoneOpt = options.timeZone !== undefined ? { timeZone: options.timeZone } : {};

  if (isZh) {
    const zhFormatter = new Intl.DateTimeFormat("en-US", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...timeZoneOpt,
    });
    const parts = zhFormatter.formatToParts(date);
    const month = parts.find(part => part.type === "month")?.value;
    const day = parts.find(part => part.type === "day")?.value;
    const hour = parts.find(part => part.type === "hour")?.value;
    const minute = parts.find(part => part.type === "minute")?.value;
    if (month && day && hour && minute) {
      return `${month}月${day}日 ${hour}:${minute}`;
    }
    return zhFormatter.format(date);
  }

  const localeTag = rawLocale.trim().toLowerCase() === "en" ? "en-US" : rawLocale;
  const formatter = new Intl.DateTimeFormat(localeTag, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...timeZoneOpt,
  });

  const parts = formatter.formatToParts(date);
  const month = parts.find(part => part.type === "month")?.value;
  const day = parts.find(part => part.type === "day")?.value;
  const hour = parts.find(part => part.type === "hour")?.value;
  const minute = parts.find(part => part.type === "minute")?.value;

  if (month && day && hour && minute) {
    return `${month} ${day}, ${hour}:${minute}`;
  }
  return formatter.format(date);
}

export function formatSceneLastRunText(
  sceneText: string,
  startedAt: string,
  options?: FormatBoardTimestampOptions,
): string {
  if (!startedAt || !sceneText.includes(startedAt)) return sceneText;
  return sceneText.replaceAll(startedAt, formatBoardTimestamp(startedAt, options));
}

function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "—";
  if (durationMs === 0) return "0 ms";
  if (durationMs < 0.1) return "< 0.1 ms";
  if (durationMs < 100) return `${Math.round(durationMs * 10) / 10} ms`;
  if (durationMs < 1000) {
    const rounded = Math.round(durationMs);
    if (rounded < 1000) return `${rounded} ms`;
  }
  const seconds = durationMs / 1000;
  if (seconds < 60) {
    const rounded = Math.round(seconds * 10) / 10;
    if (rounded < 60) return `${rounded} s`;
  }
  const totalSeconds = Math.round(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remSeconds = totalSeconds % 60;
  return remSeconds === 0 ? `${minutes}m` : `${minutes}m ${remSeconds}s`;
}

export function isBoardHeaderCompact(containerWidthPx: number): boolean {
  return containerWidthPx > 0 && Math.floor(containerWidthPx) <= BOARD_COMPACT_HEADER_MAX_WIDTH_PX;
}

/**
 * Computes the fixed two-area split (§3.1): map on the left, rail on the right at desktop widths,
 * and stacked vertically (map above rail) at narrow widths so the rail never covers the map.
 * Both header height and rail width stay constant across L0, branch, L1, and L2.
 */
export function computeBoardAreas(
  containerWidthPx: number,
  _level: BoardLevel,
  options: LayoutBoardSceneOptions = {},
): BoardAreasLayout {
  const safeWidth = Math.max(0, Math.floor(containerWidthPx));
  const stacked = safeWidth > 0 && safeWidth <= BOARD_STACK_MAX_WIDTH_PX;
  const railWidth = stacked ? safeWidth : Math.min(BOARD_RAIL_WIDTH_PX, Math.floor(safeWidth / 2));
  const mapWidth = stacked ? safeWidth : Math.max(0, safeWidth - railWidth);
  const gutterPx = Math.max(0, Math.floor(options.scrollbarGutterPx ?? 0));
  const clientWidth =
    options.mapClientWidthPx !== undefined
      ? Math.min(mapWidth, Math.max(0, Math.floor(options.mapClientWidthPx)))
      : Math.max(0, mapWidth - gutterPx);
  return {
    headerArea: { x: 0, y: 0, width: safeWidth, height: BOARD_HEADER_HEIGHT_PX },
    mapArea: { x: 0, y: BOARD_HEADER_HEIGHT_PX, width: mapWidth, clientWidth },
    railArea: { x: stacked ? 0 : mapWidth, y: BOARD_HEADER_HEIGHT_PX, width: railWidth },
    railVisible: true,
    railOverlaysMap: false,
    stacked,
  };
}

function isPositiveFiniteWidth(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * Reads integer `clientWidth` values from the mounted board body and map pane.
 * Returns `null` until both containers are mounted with positive widths.
 */
export function readBoardViewportMeasurement(
  body: { clientWidth: number } | null,
  mapPane: { clientWidth: number } | null,
): BoardViewportMeasurement | null {
  if (!body || !mapPane) return null;
  if (!isPositiveFiniteWidth(body.clientWidth) || !isPositiveFiniteWidth(mapPane.clientWidth)) {
    return null;
  }
  const containerWidthPx = Math.floor(body.clientWidth);
  const mapClientWidthPx = Math.floor(mapPane.clientWidth);
  if (containerWidthPx <= 0 || mapClientWidthPx <= 0) return null;
  return { containerWidthPx, mapClientWidthPx };
}

/**
 * Merges a new viewport measurement while preserving referential identity when
 * dimensions are unchanged so React state updates can bail out cleanly.
 */
export function mergeBoardViewportMeasurement(
  prev: BoardViewportMeasurement | null,
  next: BoardViewportMeasurement | null,
): BoardViewportMeasurement | null {
  if (next === null) return prev;
  if (
    prev !== null &&
    prev.containerWidthPx === next.containerWidthPx &&
    prev.mapClientWidthPx === next.mapClientWidthPx
  ) {
    return prev;
  }
  return next;
}

/**
 * Resolves layout inputs exclusively from a live DOM measurement.
 * Never falls back to an assumed width when no valid measurement exists.
 */
export function resolveBoardLayoutInput(
  measurement: BoardViewportMeasurement | null,
): BoardLayoutInput | null {
  if (!measurement) return null;
  if (
    !isPositiveFiniteWidth(measurement.containerWidthPx) ||
    !isPositiveFiniteWidth(measurement.mapClientWidthPx)
  ) {
    return null;
  }
  const containerWidthPx = Math.floor(measurement.containerWidthPx);
  const mapClientWidthPx = Math.floor(measurement.mapClientWidthPx);
  if (containerWidthPx <= 0 || mapClientWidthPx <= 0) return null;
  return { containerWidthPx, mapClientWidthPx };
}

export function projectBoardGeometry(bounds: BoardGuRect, clientWidth: number) {
  const innerWidth = Math.max(1, clientWidth - BOARD_MAP_PADDING_X_PX * 2);
  const boundsW = Math.max(1, bounds.w);
  const pxPerGu = Math.min(BOARD_MAX_PX_PER_GU, Math.max(1, innerWidth / boundsW));
  const rawCanvasWidth = BOARD_MAP_PADDING_X_PX * 2 + bounds.w * pxPerGu;
  const widthPx = clientWidth > 0 && innerWidth >= boundsW
    ? Math.min(clientWidth, Math.floor(rawCanvasWidth))
    : Math.ceil(rawCanvasWidth);
  const heightPx = Math.ceil(BOARD_MAP_PADDING_Y_PX * 2 + bounds.h * pxPerGu);
  const origin: BoardPoint = { x: BOARD_MAP_PADDING_X_PX, y: BOARD_MAP_PADDING_Y_PX };
  const toPxPoint = (point: BoardPoint): BoardPoint => ({
    x: origin.x + (point.x - bounds.x) * pxPerGu,
    y: origin.y + (point.y - bounds.y) * pxPerGu,
  });
  const toPxRect = (rect: BoardGuRect): BoardPxRect => {
    const { x, y } = toPxPoint(rect);
    return {
      left: x,
      top: y,
      width: Math.max(0, rect.w * pxPerGu),
      height: Math.max(0, rect.h * pxPerGu),
    };
  };
  return { origin, pxPerGu, canvas: { widthPx, heightPx }, toPxPoint, toPxRect };
}

/**
 * Projects gu tree coordinates into pixels at a scale independent of level and lens.
 */
export function layoutBoardScene(
  scene: BoardScene,
  containerWidthPx: number,
  level: BoardLevel,
  _lens: BoardLens = "all",
  options: LayoutBoardSceneOptions = {},
): BoardSceneLayout {
  const areas = computeBoardAreas(containerWidthPx, level, options);
  const { origin, pxPerGu, canvas, toPxPoint, toPxRect } = projectBoardGeometry(
    scene.map.bounds, areas.mapArea.clientWidth,
  );

  const trunkNode: PositionedTrunkNode = {
    guRect: scene.map.trunkNode.rect,
    pxRect: toPxRect(scene.map.trunkNode.rect),
  };

  const branches: PositionedBranch[] = scene.map.branches.map(branch => ({
    branchId: branch.branchId,
    guRect: branch.rect,
    pxRect: toPxRect(branch.rect),
  }));

  const features: PositionedFeature[] = scene.map.features.map(feature => {
    const firstTwig = feature.twigs[0];
    const centerYGu = feature.rect.y + feature.rect.h / 2;
    const bridgeFromGu: BoardPoint = { x: feature.rect.x + feature.rect.w, y: centerYGu };
    const twigBridge: PositionedTwig | null = firstTwig
      ? {
          guFrom: bridgeFromGu,
          guTo: { x: firstTwig.from.x, y: centerYGu },
          pxFrom: toPxPoint(bridgeFromGu),
          pxTo: toPxPoint({ x: firstTwig.from.x, y: centerYGu }),
        }
      : null;

    return {
      featureId: feature.featureId,
      branchId: feature.branchId,
      place: feature.place,
      slot: { branchId: feature.branchId, place: feature.place },
      guRect: feature.rect,
      pxRect: toPxRect(feature.rect),
      twigBridge,
      twigs: feature.twigs.map(twig => ({
        guFrom: twig.from,
        guTo: twig.to,
        pxFrom: toPxPoint(twig.from),
        pxTo: toPxPoint(twig.to),
      })),
      samples: feature.samples.map(sample => {
        const pxPoint = toPxPoint(sample.point);
        return {
          featureId: feature.featureId,
          sampleId: sample.sampleId,
          place: sample.place,
          guPoint: sample.point,
          pxPoint,
          alignedPoint: {
            x: Math.round(pxPoint.x),
            y: Math.round(pxPoint.y),
          },
        };
      }),
    };
  });

  const edges: PositionedEdge[] = scene.map.edges.map(edge => ({
    key: getEdgeKey(edge),
    kind: edge.kind,
    branchId: edge.branchId,
    ...(edge.kind === "branch_feature" ? { featureId: edge.featureId } : {}),
    weightClass: edge.weightClass,
    strokeWidthPx: getEdgeStrokeWidthPx(edge.weightClass),
    gu: computeCubicEdgeGeometry(edge.from, edge.to),
    px: computeCubicEdgeGeometry(toPxPoint(edge.from), toPxPoint(edge.to)),
  }));

  const freePlaces: PositionedFreeSlot[] = scene.map.freePlaces.map(entry => ({
    slot: { branchId: entry.branchId, place: entry.place },
    guRect: entry.rect,
    pxRect: toPxRect(entry.rect),
  }));

  return {
    areas,
    pxPerGu,
    origin,
    canvas,
    trunkNode,
    branches,
    features,
    edges,
    freePlaces,
  };
}

export function getLayerVisual(
  layer: { code: Layer; text: string | null },
  locale: UiLocale = getUiLocale(),
): LayerVisual {
  const strings = getStrings(locale);
  const visibleLabel =
    layer.code === "fact"
      ? strings.board.layers.fact
      : layer.code === "hypothesis"
        ? strings.board.layers.hypothesis
        : layer.code === "verdict"
          ? strings.board.layers.verdict
          : null;
  return {
    code: layer.code,
    visibleLabel,
    railStyle: LAYER_RAIL_STYLE[layer.code],
  };
}

export function localizeBoardReason(
  reason: { code: string; text: string },
  locale: UiLocale = getUiLocale(),
): { code: string; text: string } {
  const table: Readonly<Record<string, string>> = getStrings(locale).board.reasons;
  if (Object.hasOwn(table, reason.code)) {
    return { code: reason.code, text: table[reason.code]! };
  }
  return reason;
}

export function localizeBoardSignal(
  signal: BoardScene["map"]["features"][number]["signal"],
  locale: UiLocale = getUiLocale(),
): BoardScene["map"]["features"][number]["signal"] {
  if (!signal) return null;
  const strings = getStrings(locale);
  switch (signal.code) {
    case "failed_since_seen":
      return { ...signal, text: strings.board.failedSinceSeen };
    case "active":
      return { ...signal, text: strings.board.railTitles.workingNow };
    case "changed_since_seen":
      return {
        ...signal,
        text:
          signal.commitCount > 0
            ? strings.board.commits(signal.commitCount)
            : strings.board.changedSinceSeen,
      };
  }
}

export function localizeBoardStatusText(
  code: SceneStatusCode,
  locale: UiLocale = getUiLocale(),
): string {
  const strings = getStrings(locale);
  switch (code) {
    case "failed":
      return strings.boardStatus.failed;
    case "stale":
      return strings.boardStatus.recheck;
    case "untested":
      return strings.boardStatus.untested;
    case "passed_unfalsified":
      return strings.boardStatus.passedUnfalsified;
    case "passed_verified":
      return strings.boardStatus.passedVerified;
  }
}

export function localizeBranchName(branchId: string, name: string, locale: UiLocale = getUiLocale()): string {
  return branchId === "_unsorted" ? getStrings(locale).board.unsortedBranch : name;
}

/**
 * Avoids server-side character-count truncation (ending with "…") when the full title is known,
 * so CSS only truncates a feature or branch name when its rendered box truly has no room.
 */
export function resolveFeatureDisplayName(mapName: string, fullTitle: string): string {
  const trimmedFull = fullTitle.trim();
  if (!trimmedFull) return mapName;
  return mapName.endsWith("…") ? trimmedFull : mapName;
}

/**
 * Computes inline box sizing for a positioned Tree feature node.
 * When sample twigs/dots are not shown to its right, the node may grow into the open canvas space
 * to the right instead of clipping long titles inside `FEATURE_W`.
 */
export function resolveFeatureNodeBox(
  pxRect: BoardPxRect,
  options: { canvasWidthPx?: number; constrainWidth: boolean },
): {
  left: number;
  top: number;
  height: number;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
} {
  if (options.constrainWidth) {
    return {
      left: pxRect.left,
      top: pxRect.top,
      width: pxRect.width,
      height: pxRect.height,
    };
  }
  const available =
    options.canvasWidthPx !== undefined
      ? Math.max(pxRect.width, options.canvasWidthPx - pxRect.left - BOARD_MAP_PADDING_X_PX)
      : undefined;
  return {
    left: pxRect.left,
    top: pxRect.top,
    height: pxRect.height,
    minWidth: pxRect.width,
    ...(available !== undefined ? { maxWidth: available } : {}),
  };
}

export function formatLocalizedBranchStatusLine(
  featureCount: number,
  featureStatusCounts: Readonly<Record<SampleStatus, number>>,
  verifiedSamples: number,
  unfalsifiedSamples: number,
  locale: UiLocale = getUiLocale(),
  testsOrSkipped: { passed: number; failed: number; skipped: number } | number = 0,
  untestedBreakdown?: { notRunYet: number; noTest: number },
): string {
  const strings = getStrings(locale);
  const parts: string[] = [strings.board.featureCount(featureCount)];
  for (const status of ["failed", "stale", "untested"] as const) {
    if (featureStatusCounts[status] > 0) {
      if (status === "untested" && untestedBreakdown && untestedBreakdown.notRunYet > 0) {
        parts.push(strings.board.branchNotRunYet(untestedBreakdown.notRunYet));
        const noTest = Math.max(
          untestedBreakdown.noTest,
          featureStatusCounts.untested - untestedBreakdown.notRunYet,
        );
        if (noTest > 0) {
          parts.push(strings.board.branchNoTest(noTest));
        }
      } else {
        parts.push(strings.board.branchStatusCount(featureStatusCounts[status], status));
      }
    }
  }
  const hasTestCounts =
    typeof testsOrSkipped === "object" &&
    testsOrSkipped !== null &&
    (testsOrSkipped.passed > 0 || testsOrSkipped.failed > 0 || testsOrSkipped.skipped > 0);
  if (hasTestCounts) {
    if (testsOrSkipped.passed > 0) {
      parts.push(strings.board.sampleGroup.passedCount(testsOrSkipped.passed));
    }
    if (testsOrSkipped.skipped > 0) {
      parts.push(strings.board.sampleGroup.skippedCount(testsOrSkipped.skipped));
    }
    return parts.join(" · ");
  }
  const skippedTests = typeof testsOrSkipped === "number" ? testsOrSkipped : 0;
  if (skippedTests > 0) {
    parts.push(strings.board.sampleGroup.skippedCount(skippedTests));
  }
  const passedSamples = verifiedSamples + unfalsifiedSamples;
  if (passedSamples > 0) {
    parts.push(strings.board.branchPassedSamples(passedSamples));
  }
  if (verifiedSamples > 0) {
    parts.push(strings.board.branchVerifiedSamples(verifiedSamples));
  }
  return parts.join(" · ");
}

function lastRunHasCounts(
  lastRun: BoardScene["hud"]["lastRun"],
): lastRun is NonNullable<BoardScene["hud"]["lastRun"]> & { counts: TestCounts } {
  return Boolean(
    lastRun?.counts &&
      lastRun.counts.passed + lastRun.counts.failed + lastRun.counts.skipped > 0,
  );
}

function localizeBoardLastRunText(
  run: NonNullable<BoardScene["hud"]["lastRun"]>,
  timestampOptions: FormatBoardTimestampOptions,
  locale: UiLocale = getUiLocale(),
  options?: { omitResultCount?: boolean; omitError?: boolean },
): string {
  const strings = getStrings(locale);
  const startedAtLabel = formatBoardTimestamp(run.startedAt, timestampOptions);
  return strings.board.lastRun({
    commit: run.commit,
    startedAtLabel,
    exitCode: run.exitCode,
    timedOut: run.timedOut,
    timeoutSec: run.timeoutSec,
    ...(options?.omitError ? {} : { error: run.error }),
    resultCount: run.resultCount,
    ...(options?.omitResultCount ? { omitResultCount: true } : {}),
  });
}

export function resolveSalience(salience: SalienceCode, lens: BoardLens): SalienceCode {
  if (lens === "all") return salience;
  return salience === "urgent" ||
    salience === "active" ||
    salience === "changed" ||
    salience === "needs_you"
    ? salience
    : "quiet";
}

function formatHudActionLabel(intent: BoardIntent, running: boolean): {
  label: string;
  tone: HudActionControl["tone"];
} {
  switch (intent.code) {
    case "run_tests":
      return {
        label: running ? STRINGS.board.actions.runningTests : STRINGS.board.actions.runTests,
        tone: "primary",
      };
    case "mark_seen":
      return { label: STRINGS.board.actions.markAsRead, tone: "subtle" };
    case "draft_board":
      return { label: STRINGS.board.actions.draftBoard, tone: "subtle" };
    default:
      return { label: intent.code, tone: "subtle" };
  }
}

export function buildHudViewModel(
  scene: BoardScene,
  lens: BoardLens,
  timestampOptions?: FormatBoardTimestampOptions,
  activeFilter: BoardFilterKey | null = null,
  drafting: boolean = false,
): HudViewModel {
  const rawCounts = scene.hud.counts;
  const verifiedCount = rawCounts.passed_verified ?? 0;
  const unfalsifiedCount =
    rawCounts.passed_unfalsified ?? Math.max(0, rawCounts.passed - verifiedCount);
  const counts: HudCountItem[] = [
    {
      key: "failed",
      label: STRINGS.board.counts.failed,
      count: rawCounts.failed,
      emphasized: rawCounts.failed > 0,
      statusCode: "failed",
    },
    {
      key: "stale",
      label: STRINGS.board.counts.stale,
      count: rawCounts.stale,
      emphasized: false,
      statusCode: "stale",
    },
    {
      key: "untested",
      label: boardHasNotRunYet(scene) ? STRINGS.board.counts.notRunYet : STRINGS.board.counts.untested,
      count: rawCounts.untested,
      emphasized: false,
      statusCode: "untested",
    },
    {
      key: "passed_verified",
      label: STRINGS.board.counts.passed_verified,
      count: verifiedCount,
      emphasized: false,
      statusCode: "passed_verified",
    },
    {
      key: "passed_unfalsified",
      label: STRINGS.board.counts.passed_unfalsified,
      count: unfalsifiedCount,
      emphasized: false,
      statusCode: "passed_unfalsified",
    },
    {
      key: "changed",
      label: STRINGS.board.counts.changed,
      count: rawCounts.changed,
      emphasized: false,
      statusCode: null,
    },
    {
      key: "active",
      label: STRINGS.board.counts.active,
      count: rawCounts.active,
      emphasized: false,
      statusCode: null,
    },
    ...((rawCounts.deferred ?? 0) > 0
      ? [
          {
            key: "deferred" as const,
            label: STRINGS.board.counts.deferred,
            count: rawCounts.deferred!,
            emphasized: false,
            statusCode: null,
          },
        ]
      : []),
  ];

  const lensControls: HudLensControl[] = [];
  for (const intent of scene.map.intents) {
    if (intent.code !== "set_lens") continue;
    lensControls.push({
      lens: intent.params.lens,
      label: intent.params.lens === "all" ? STRINGS.board.lenses.all : STRINGS.board.lenses.attention,
      active: intent.params.lens === lens,
      intent,
    });
  }

  const runningVerify = scene.hud.runningVerify ?? null;
  const runningTests = scene.hud.running && !runningVerify;
  const actionControls: HudActionControl[] = scene.hud.intents
    .filter(intent => !(drafting && intent.code === "run_tests"))
    .map(intent => {
      const formatted = formatHudActionLabel(intent, runningTests);
      return { ...formatted, intent };
    });

  const uiLocale = getUiLocale();
  const effectiveTimestampOptions: FormatBoardTimestampOptions =
    timestampOptions?.locale !== undefined
      ? timestampOptions
      : { ...timestampOptions, locale: uiLocale };

  const hasRunCounts = lastRunHasCounts(scene.hud.lastRun);
  const checkHealthShowsError = Boolean(
    scene.hud.checkHealth && scene.hud.checkHealth.state !== "not_set_up",
  );
  const lastRun = scene.hud.lastRun
    ? {
        text: localizeBoardLastRunText(
          scene.hud.lastRun,
          effectiveTimestampOptions,
          uiLocale,
          { omitResultCount: hasRunCounts, omitError: checkHealthShowsError },
        ),
        startedAt: scene.hud.lastRun.startedAt,
        isFailure: Boolean(
          scene.hud.lastRun.timedOut ||
            scene.hud.lastRun.error ||
            scene.hud.lastRun.exitCode !== 0,
        ),
      }
    : null;

  const filterHud = buildBoardFilterHud(scene, activeFilter, STRINGS, drafting);
  const tally = hasRunCounts
    ? formatBoardTally(
        {
          tests: scene.hud.lastRun!.counts,
          withoutTest: drafting ? undefined : scene.hud.withoutTest,
          unlinked: scene.hud.lastRun!.unlinkedCount,
        },
        uiLocale,
      )
    : drafting
      ? null
      : formatBoardTally({ withoutTest: scene.hud.withoutTest }, uiLocale);

  return {
    counts,
    primaryFilters: filterHud.primaryFilters,
    moreFilters: filterHud.moreFilters,
    activeFilter: filterHud.activeFilter,
    activeMoreFilter: filterHud.activeMoreFilter,
    head: scene.hud.head,
    running: scene.hud.running,
    runningVerify,
    coverageGap: scene.hud.coverageGap,
    tally,
    lastRun,
    lensControls,
    actionControls,
  };
}

/**
 * Builds the fixed-height header view-model (§3.1): a single-line breadcrumb row
 * (middle segments ellipsized, full text in `title`) plus a fixed single-line HUD row.
 */
export function buildBoardHeaderViewModel(
  scene: BoardScene,
  nav: BoardSceneNavState,
  lens: BoardLens,
  sampleScene: BoardSampleScene | null = null,
  timestampOptions?: FormatBoardTimestampOptions,
  activeFilter: BoardFilterKey | null = null,
  drafting: boolean = false,
): BoardHeaderViewModel {
  const hud = buildHudViewModel(scene, lens, timestampOptions, activeFilter, drafting);

  const rootSegment = (isCurrent: boolean, intent: BoardIntent | null): BoardBreadcrumbSegment => ({
    kind: "root",
    role: "root",
    text: STRINGS.board.rootBreadcrumb,
    title: STRINGS.board.rootBreadcrumb,
    ellipsize: false,
    isCurrent,
    intent,
  });

  if (nav.level === "branch") {
    const branch = scene.rail.branches.find(entry => entry.branchId === nav.branchId) ?? null;
    if (!branch) {
      return {
        breadcrumbLineCount: 1,
        rowCount: 2,
        heightPx: BOARD_HEADER_HEIGHT_PX,
        breadcrumbs: [rootSegment(true, null)],
        showEscHint: false,
        hud,
      };
    }
    const branchToMap = branch.intents.find(intent => intent.code === "zoom_to_map") ?? null;
    const branchLabel = localizeBranchName(branch.branchId, branch.name);
    return {
      breadcrumbLineCount: 1,
      rowCount: 2,
      heightPx: BOARD_HEADER_HEIGHT_PX,
      breadcrumbs: [
        rootSegment(false, branchToMap),
        {
          kind: "branch",
          role: "current",
          text: branchLabel,
          title: branchLabel,
          ellipsize: true,
          isCurrent: true,
          intent: null,
        },
      ],
      showEscHint: true,
      hud,
    };
  }

  const feature =
    nav.level === "L0"
      ? null
      : (scene.rail.features.find(entry => entry.featureId === nav.featureId) ?? null);
  const mapFeature =
    nav.level === "L0"
      ? null
      : (scene.map.features.find(entry => entry.featureId === nav.featureId) ?? null);
  const zoomToMapIntent =
    feature?.intents.find(intent => intent.code === "zoom_to_map") ?? null;

  if (nav.level === "L0" || !feature) {
    return {
      breadcrumbLineCount: 1,
      rowCount: 2,
      heightPx: BOARD_HEADER_HEIGHT_PX,
      breadcrumbs: [rootSegment(true, null)],
      showEscHint: false,
      hud,
    };
  }

  if (nav.level === "L1") {
    const branchId =
      feature.branch.intent.code === "zoom_to_branch" ? feature.branch.intent.params.branchId : "";
    const branchLabel = localizeBranchName(branchId, feature.branch.text);
    return {
      breadcrumbLineCount: 1,
      rowCount: 2,
      heightPx: BOARD_HEADER_HEIGHT_PX,
      breadcrumbs: [
        rootSegment(false, zoomToMapIntent),
        {
          kind: "branch",
          role: "middle",
          text: branchLabel,
          title: branchLabel,
          ellipsize: true,
          isCurrent: false,
          intent: feature.branch.intent,
        },
        {
          kind: "feature",
          role: "current",
          text: feature.title,
          title: feature.title,
          ellipsize: true,
          isCurrent: true,
          intent: null,
        },
      ],
      showEscHint: true,
      hud,
    };
  }

  const matchedSampleScene =
    sampleScene &&
    sampleScene.featureId === nav.featureId &&
    sampleScene.id === nav.sampleId
      ? sampleScene
      : null;
  const railSample = feature.samples.items.find(item => item.id === nav.sampleId) ?? null;
  const sampleText = matchedSampleScene?.text ?? railSample?.text ?? nav.sampleId;
  const zoomToFeatureIntent =
    matchedSampleScene?.intents.find(intent => intent.code === "zoom_to_feature") ??
    mapFeature?.intents.find(intent => intent.code === "zoom_to_feature") ??
    null;

  const l2BranchId =
    feature.branch.intent.code === "zoom_to_branch" ? feature.branch.intent.params.branchId : "";
  const l2BranchLabel = localizeBranchName(l2BranchId, feature.branch.text);

  return {
    breadcrumbLineCount: 1,
    rowCount: 2,
    heightPx: BOARD_HEADER_HEIGHT_PX,
    breadcrumbs: [
      rootSegment(false, zoomToMapIntent),
      {
        kind: "branch",
        role: "middle",
        text: l2BranchLabel,
        title: l2BranchLabel,
        ellipsize: true,
        isCurrent: false,
        intent: feature.branch.intent,
      },
      {
        kind: "feature",
        role: "middle",
        text: feature.title,
        title: feature.title,
        ellipsize: true,
        isCurrent: false,
        intent: zoomToFeatureIntent,
      },
      {
        kind: "sample",
        role: "current",
        text: sampleText,
        title: sampleText,
        ellipsize: true,
        isCurrent: true,
        intent: null,
      },
    ],
    showEscHint: true,
    hud,
  };
}

export function buildTrunkSentence(scene: BoardScene): string | null {
  const sentence = scene.map.trunk.trim();
  return sentence ? sentence : null;
}

export function buildTrunkNodeViewModel(
  scene: BoardScene,
  lens: BoardLens,
  projectName?: string | null,
  drafting: boolean = false,
): TrunkNodeViewModel {
  const label = projectName?.trim() || "Board";
  const node = scene.map.trunkNode;
  const selectIntent =
    node.intents.find(
      (intent): intent is BoardIntentOf<"zoom_to_map"> => intent.code === "zoom_to_map",
    ) ?? null;
  const controls: TrunkNodeControl[] = [];
  if (selectIntent) controls.push({ role: "select", intent: selectIntent });

  const uiLocale = getUiLocale();
  const trunkStatusText =
    drafting && node.status.code === "untested"
      ? getStrings(uiLocale).boardStatus.drafting
      : node.status.code === "untested" && boardHasNotRunYet(scene)
        ? getStrings(uiLocale).boardStatus.notRunYet
        : localizeBoardStatusText(node.status.code, uiLocale);
  return {
    label,
    status: {
      token: node.status,
      visual: getStatusVisual(node.status.code),
      dotVisual: getSampleDotVisual(node.status.code),
    },
    hasOutgoingEdges: scene.map.edges.some(edge => edge.kind === "trunk_branch"),
    rawSalience: node.salience,
    effectiveSalience: resolveSalience(node.salience, lens),
    selectIntent,
    controls,
    ariaLabel: `${label} — ${trunkStatusText}`,
  };
}

export function buildBranchNodeViewModels(
  scene: BoardScene,
  lens: BoardLens,
  drafting: boolean = false,
): readonly BranchNodeViewModel[] {
  const uiLocale = getUiLocale();
  const strings = getStrings(uiLocale);
  const hasRun = hasRecordedBoardRun(scene);
  const railNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  const railFeaturesById = new Map(scene.rail.features.map(f => [f.featureId, f] as const));
  const branchesWithEdges = new Set(
    scene.map.edges
      .filter(edge => edge.kind === "branch_feature")
      .map(edge => edge.branchId),
  );
  return scene.map.branches.map(branch => {
    const localizedName = localizeBranchName(branch.branchId, branch.name, uiLocale);
    const fullName = localizeBranchName(
      branch.branchId,
      railNames.get(branch.branchId) ?? branch.name,
      uiLocale,
    );
    const branchFeatures = scene.map.features.filter(f => f.branchId === branch.branchId);
    const featureStatusCounts: Record<SampleStatus, number> = {
      failed: 0,
      stale: 0,
      untested: 0,
      passed_verified: 0,
      passed_unfalsified: 0,
    };
    let verifiedSamples = 0;
    let unfalsifiedSamples = 0;
    let notRunYetFeatures = 0;
    let noTestFeatures = 0;
    for (const f of branchFeatures) {
      if (f.scope?.state === "deferred") continue;
      const detail = railFeaturesById.get(f.featureId);
      const draftingUntested = drafting && f.status.code === "untested";
      if (!draftingUntested) {
        featureStatusCounts[f.status.code] += 1;
      }
      if (detail) {
        verifiedSamples += detail.sampleCounts.passed_verified ?? 0;
        unfalsifiedSamples += detail.sampleCounts.passed_unfalsified;
        if (!hasRun && !draftingUntested && f.status.code === "untested") {
          if (isFeatureNotRunYet(detail, false)) notRunYetFeatures += 1;
          else if (isFeatureNoTest(detail, false)) noTestFeatures += 1;
        }
      }
    }
    const statusLine = formatLocalizedBranchStatusLine(
      branchFeatures.length,
      featureStatusCounts,
      verifiedSamples,
      unfalsifiedSamples,
      uiLocale,
      branch.tests,
      !hasRun ? { notRunYet: notRunYetFeatures, noTest: noTestFeatures } : undefined,
    );
    const branchStatusText =
      drafting && branch.status.code === "untested"
        ? strings.boardStatus.drafting
        : !hasRun && branch.status.code === "untested"
          ? notRunYetFeatures > 0
            ? strings.boardStatus.notRunYet
            : noTestFeatures > 0
              ? strings.boardStatus.noTest
              : localizeBoardStatusText(branch.status.code, uiLocale)
          : localizeBoardStatusText(branch.status.code, uiLocale);
    const selectIntent =
      branch.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "zoom_to_branch" }> =>
          intent.code === "zoom_to_branch",
      ) ?? null;
    const controls: BranchNodeControl[] = [];
    if (selectIntent) controls.push({ role: "select", intent: selectIntent });
    return {
      branchId: branch.branchId,
      name: localizedName,
      fullName,
      statusLine,
      sampleCount: branch.sampleCount,
      hasOutgoingEdges: branchesWithEdges.has(branch.branchId),
      status: {
        token: branch.status,
        visual: getStatusVisual(branch.status.code),
        dotVisual: getSampleDotVisual(branch.status.code),
      },
      rawSalience: branch.salience,
      effectiveSalience: resolveSalience(branch.salience, lens),
      selectIntent,
      controls,
      ariaLabel: `${fullName} — ${statusLine} (${branchStatusText})`,
    };
  });
}

export function getRevealedSampleFeatureIds(params: {
  selectedNode: TreeNodeId | null;
  hoveredNode: TreeNodeId | null;
  focusedNode: TreeNodeId | null;
}): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const node of [params.selectedNode, params.hoveredNode, params.focusedNode]) {
    if (node && (node.kind === "feature" || node.kind === "sample")) {
      ids.add(node.featureId);
    }
  }
  return ids;
}

export function buildFeatureNodeViewModels(
  scene: BoardScene,
  lens: BoardLens,
  activeFilter: BoardFilterKey | null = null,
  disconnected: boolean = false,
  revealedSampleFeatureIds?: ReadonlySet<string>,
  workItemsById?: ReadonlyMap<string, WorkItem>,
  drafting: boolean = false,
): readonly FeatureNodeViewModel[] {
  const uiLocale = getUiLocale();
  const hasRun = hasRecordedBoardRun(scene);
  const railFeaturesById = new Map(scene.rail.features.map(feature => [feature.featureId, feature]));
  const railTitles = new Map(scene.rail.features.map(feature => [feature.featureId, feature.title]));
  const boardStrings = getStrings(uiLocale);
  return scene.map.features.map(feature => {
    const railFeature = railFeaturesById.get(feature.featureId);
    const workStatus = deriveBoardFeatureWorkStatus(
      scene,
      feature.featureId,
      disconnected,
      workItemsById,
    );
    const rawLocalizedSignal = localizeBoardSignal(feature.signal, uiLocale);
    const localizedSignal =
      rawLocalizedSignal?.code === "active" && !workStatus.isWorking
        ? null
        : rawLocalizedSignal;
    const localizedStatusText =
      drafting && feature.status.code === "untested"
        ? boardStrings.boardStatus.drafting
        : isFeatureNotRunYet(railFeature, hasRun)
          ? boardStrings.boardStatus.notRunYet
          : isFeatureNoTest(railFeature, hasRun)
            ? boardStrings.boardStatus.noTest
            : localizeBoardStatusText(feature.status.code, uiLocale);
    const visibleLines: FeatureVisibleLine[] = [
      {
        line: 1,
        kind: "title_status",
        title: feature.name,
        status: {
          token: feature.status,
          visual: getStatusVisual(feature.status.code),
          dotVisual: getSampleDotVisual(feature.status.code),
          display: "symbol_only",
          visibleText: null,
          accessibleLabel: localizedStatusText,
        },
      },
    ];
    if (localizedSignal) {
      visibleLines.push({ line: 2, kind: "signal", signal: localizedSignal });
    }

    const selectIntent =
      feature.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "zoom_to_feature" }> =>
          intent.code === "zoom_to_feature",
      ) ?? null;
    const moveIntent =
      feature.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "move_feature" }> =>
          intent.code === "move_feature",
      ) ?? null;

    const controls: FeatureNodeControl[] = [];
    if (selectIntent) controls.push({ role: "select", intent: selectIntent });
    if (moveIntent) controls.push({ role: "move", intent: moveIntent });

    const samples: SampleNodeViewModel[] = feature.samples.map(sample => {
      const meta = resolveSampleMetadata(scene, feature.featureId, sample.sampleId, uiLocale, drafting);
      const sampleSelectIntent =
        sample.intents.find(
          (intent): intent is Extract<BoardIntent, { code: "zoom_to_sample" }> =>
            intent.code === "zoom_to_sample",
        ) ?? null;
      const sampleControls: SampleNodeControl[] = [];
      if (sampleSelectIntent) sampleControls.push({ role: "select", intent: sampleSelectIntent });
      const text = meta?.text ?? sample.sampleId;
      const primaryReason = meta?.primaryReason ?? null;
      const detailLine = meta?.detailLine ?? null;
      return {
        featureId: feature.featureId,
        sampleId: sample.sampleId,
        place: sample.place,
        text,
        ...(sample.planned || meta?.planned ? { planned: true } : {}),
        primaryReason,
        detailLine,
        status: {
          token: sample.status,
          ...(meta?.status.label ? { label: meta.status.label } : {}),
          visual: getStatusVisual(sample.status.code),
        },
        dotVisual: meta!.status.dotVisual,
        rawSalience: sample.salience,
        effectiveSalience: resolveSalience(sample.salience, lens),
        selectIntent: sampleSelectIntent,
        controls: sampleControls,
        ariaLabel:
          meta?.ariaLabel ??
          `${text} — ${
            sample.planned
              ? formatPlannedSampleLabel(sample.planned, uiLocale)
              : localizeBoardStatusText(sample.status.code, uiLocale)
          }`,
      };
    });

    const fullTitle = railTitles.get(feature.featureId) ?? feature.name;
    const tally =
      feature.scope?.state === "deferred"
        ? null
        : drafting
          ? formatBoardTally({ tests: feature.tests }, uiLocale)
          : formatBoardTally(feature, uiLocale);
    const concern = getBoardConcern(scene.rail.attention, feature.featureId, feature.concern);
    const markers = buildFeatureMarkersViewModel(feature.markers, uiLocale);
    const showSamples = Boolean(
      feature.samples.length > 0 && revealedSampleFeatureIds?.has(feature.featureId),
    );
    const nodeMarks = deriveBoardNodeMarks({
      status: {
        code: feature.status.code,
        text: localizedStatusText,
        dotVisual: getSampleDotVisual(feature.status.code),
      },
      concern,
      workStatus,
      markers,
      showSamples,
      strings: boardStrings,
    });
    const mapFilter = featureFilter(activeFilter);
    const filterDimmed =
      mapFilter !== null &&
      !doesFeatureMatchBoardFilter(scene, feature.featureId, mapFilter, drafting);
    const filterMatch = mapFilter !== null && !filterDimmed;
    const adjustedRawSalience: SalienceCode =
      feature.salience === "active" && !workStatus.isWorking ? "normal" : feature.salience;
    const salience = resolveSalience(adjustedRawSalience, lens);
    const ariaLabel = [
      fullTitle,
      localizedStatusText,
      tally,
      concern?.label,
      markers?.needsYou?.text,
      markers?.upcoming?.text,
      localizedSignal?.text,
    ]
      .filter(Boolean).join(" — ");

    return {
      featureId: feature.featureId,
      branchId: feature.branchId,
      place: feature.place,
      name: feature.name,
      fullTitle,
      tally,
      sampleCount: feature.sampleCount,
      hasOutgoingTwig: feature.twigs.length > 0,
      rawSalience: adjustedRawSalience,
      effectiveSalience:
        lens === "attention" && concern?.emphasized && salience === "quiet" ? "normal" : salience,
      workStatus,
      nodeMarks,
      filterDimmed,
      filterMatch,
      visibleLines,
      concern,
      ...(markers ? { markers } : {}),
      signal: localizedSignal,
      samples,
      selectIntent,
      moveIntent,
      controls,
      ariaLabel,
      // No layer labels, coordinates, paths, or test names on the map.
    };
  });
}

export function buildEdgeViewModels(
  scene: BoardScene,
  lens: BoardLens,
): readonly EdgeViewModel[] {
  return scene.map.edges.map(edge => ({
    key: getEdgeKey(edge),
    kind: edge.kind,
    branchId: edge.branchId,
    ...(edge.kind === "branch_feature" ? { featureId: edge.featureId } : {}),
    weightClass: edge.weightClass,
    strokeWidthPx: getEdgeStrokeWidthPx(edge.weightClass),
    status: {
      token: edge.status,
      visual: getStatusVisual(edge.status.code),
    },
    rawSalience: edge.salience,
    effectiveSalience: resolveSalience(edge.salience, lens),
  }));
}

export function buildL0RailViewModel(
  scene: BoardScene,
  timestampOptions?: FormatBoardTimestampOptions,
  workItemsById?: ReadonlyMap<string, WorkItem>,
  drafting: boolean = false,
): L0RailViewModel {
  const uiLocale = getUiLocale();
  const strings = getStrings(uiLocale);
  const effectiveTimestampOptions: FormatBoardTimestampOptions =
    timestampOptions?.locale !== undefined
      ? timestampOptions
      : { ...timestampOptions, locale: uiLocale };
  const checkHealthShowsError = Boolean(
    scene.hud.checkHealth && scene.hud.checkHealth.state !== "not_set_up",
  );
  const lastRunLine = scene.hud.lastRun
    ? localizeBoardLastRunText(scene.hud.lastRun, effectiveTimestampOptions, uiLocale, {
        omitResultCount: lastRunHasCounts(scene.hud.lastRun),
        omitError: checkHealthShowsError,
      })
    : drafting
      ? strings.board.empty.draftBranchesProgress
      : strings.board.noRunsYet;
  return {
    level: "L0",
    boardLocale: uiLocale,
    lastRunLine,
    title: strings.board.railTitles.attention,
    m8Titles: scene.m8 ? { ...strings.board.m8.titles } : null,
    attention: scene.rail.attention,
    attentionEntries: buildL0AttentionEntries(scene, uiLocale, workItemsById),
    readyToMerge: buildL0ReadyGroup(scene, uiLocale),
    withoutFeature: scene.m8?.withoutFeature ?? [],
    empty: scene.rail.empty
      ? {
          text: strings.board.railEmpty.nothingNeedsYou,
          lastRunLine,
        }
      : null,
  };
}

export function buildBranchRailViewModel(
  scene: BoardScene,
  branchId: string,
  workItemsById?: ReadonlyMap<string, WorkItem>,
  drafting: boolean = false,
): BranchRailViewModel | null {
  const branch = scene.rail.branches.find(entry => entry.branchId === branchId);
  if (!branch) return null;
  const uiLocale = getUiLocale();
  const strings = getStrings(uiLocale);
  const hasRun = hasRecordedBoardRun(scene);

  const summary = branch.summary?.trim()
    ? branch.summary.trim().replace(/\s+/gu, " ")
    : null;
  const placeByFeature = new Map(
    scene.map.features.map(feature => [feature.featureId, feature.place] as const),
  );
  const mapFeatureById = new Map(
    scene.map.features.map(feature => [feature.featureId, feature] as const),
  );
  const railFeatureById = new Map(
    scene.rail.features.map(feature => [feature.featureId, feature] as const),
  );
  const leafStatusCounts: Record<SampleStatus, number> = {
    failed: 0,
    stale: 0,
    untested: 0,
    passed_verified: 0,
    passed_unfalsified: 0,
  };
  let notRunYetFeatures = 0;
  let noTestFeatures = 0;
  const leaves: BranchRailLeafViewModel[] = branch.leaves
    .map((leaf, index) => ({
      leaf,
      index,
      place: placeByFeature.get(leaf.featureId) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.place - b.place || a.index - b.index)
    .map(({ leaf, place }) => {
      const mapFeature = mapFeatureById.get(leaf.featureId);
      const railFeature = railFeatureById.get(leaf.featureId);
      const isDeferred = mapFeature?.scope?.state === "deferred";
      const draftingUntested = drafting && leaf.status.code === "untested";
      if (!isDeferred && !draftingUntested) {
        leafStatusCounts[leaf.status.code] += 1;
        if (!hasRun && leaf.status.code === "untested") {
          if (isFeatureNotRunYet(railFeature, false)) notRunYetFeatures += 1;
          else if (isFeatureNoTest(railFeature, false)) noTestFeatures += 1;
        }
      }
      const rawSignal = mapFeature ? localizeBoardSignal(mapFeature.signal, uiLocale) : null;
      const staleActive =
        rawSignal?.code === "active" && !isFeatureActivelyWorking(scene, leaf.featureId, workItemsById);
      const localizedSignal = staleActive ? null : rawSignal;
      const tally = isDeferred
        ? null
        : drafting
          ? formatBoardTally({ tests: leaf.tests }, uiLocale)
          : formatBoardTally(leaf, uiLocale);
      const localizedReason = railFeature?.primaryReason
        ? localizeBoardReason(railFeature.primaryReason, uiLocale)
        : null;
      const serverLineIsTally = Boolean(
        leaf.line !== null && leaf.tally !== undefined && leaf.line === leaf.tally,
      );
      const line =
        localizedSignal?.text ??
        (draftingUntested
          ? null
          : serverLineIsTally
            ? null
            : localizedReason?.text ?? (staleActive ? null : leaf.line));
      const leafStatusLabel = draftingUntested
        ? strings.boardStatus.drafting
        : isFeatureNotRunYet(railFeature, hasRun)
          ? strings.boardStatus.notRunYet
          : isFeatureNoTest(railFeature, hasRun)
            ? strings.boardStatus.noTest
            : undefined;
      return {
        featureId: leaf.featureId,
        name: leaf.name,
        concern: getBoardConcern(scene.rail.attention, leaf.featureId, leaf.concern),
        place,
        status: {
          token: leaf.status,
          ...(leafStatusLabel ? { label: leafStatusLabel } : {}),
          visual: getStatusVisual(leaf.status.code),
        },
        tally,
        line,
        intent: leaf.intent,
      };
    });

  const leafIds = new Set(branch.leaves.map(leaf => leaf.featureId));
  const sampleCountTotals: BranchSampleCounts = {
    failed: 0,
    stale: 0,
    untested: 0,
    passed_verified: 0,
    passed_unfalsified: 0,
  };
  let notRunYetSamples = 0;
  let noTestSamples = 0;
  for (const feature of scene.rail.features) {
    if (!leafIds.has(feature.featureId)) continue;
    if (mapFeatureById.get(feature.featureId)?.scope?.state === "deferred") continue;
    sampleCountTotals.failed += feature.sampleCounts.failed;
    sampleCountTotals.stale += feature.sampleCounts.stale;
    sampleCountTotals.untested += feature.sampleCounts.untested;
    sampleCountTotals.passed_verified += feature.sampleCounts.passed_verified ?? 0;
    sampleCountTotals.passed_unfalsified += feature.sampleCounts.passed_unfalsified;
    if (!hasRun) {
      for (const sample of feature.samples.items) {
        if (isSampleNotRunYet(sample, false)) notRunYetSamples += 1;
        else if (isSampleNoTest(sample, false)) noTestSamples += 1;
      }
    }
  }
  const sampleCounts: L1SampleCountItem[] = (
    ["failed", "stale", "untested", "passed_verified", "passed_unfalsified"] as const
  )
    .filter(code => sampleCountTotals[code] > 0)
    .map(code => {
      const label =
        code === "untested" && drafting
          ? strings.boardStatus.drafting
          : !hasRun && code === "untested"
            ? notRunYetSamples > 0
              ? strings.board.counts.notRunYet
              : noTestSamples > 0
                ? strings.board.counts.noTest
                : undefined
            : undefined;
      return {
        code,
        count: sampleCountTotals[code],
        ...(label ? { label } : {}),
        visual: getStatusVisual(code),
      };
    });

  const backIntent = branch.intents.find(intent => intent.code === "zoom_to_map") ?? null;
  const zoomOutIntent = branch.intents.find(intent => intent.code === "zoom_out") ?? null;
  const branchStatusLabel =
    drafting && branch.status.code === "untested"
      ? strings.boardStatus.drafting
      : !hasRun && branch.status.code === "untested"
        ? notRunYetFeatures > 0
          ? strings.boardStatus.notRunYet
          : noTestFeatures > 0
            ? strings.boardStatus.noTest
            : undefined
        : undefined;

  return {
    level: "branch",
    branchId: branch.branchId,
    name: localizeBranchName(branch.branchId, branch.name, uiLocale),
    summary,
    statusLine: formatLocalizedBranchStatusLine(
      leaves.length,
      leafStatusCounts,
      sampleCountTotals.passed_verified,
      sampleCountTotals.passed_unfalsified,
      uiLocale,
      branch.tests,
      !hasRun ? { notRunYet: notRunYetFeatures, noTest: noTestFeatures } : undefined,
    ),
    status: {
      token: branch.status,
      ...(branchStatusLabel ? { label: branchStatusLabel } : {}),
      visual: getStatusVisual(branch.status.code),
    },
    sampleCounts,
    sampleCountTotals,
    leaves,
    backIntent,
    zoomOutIntent,
  };
}

function formatL1Action(
  intent: BoardIntent,
  running: boolean,
  locale: UiLocale = getUiLocale(),
): L1ActionControl {
  const strings = getStrings(locale);
  switch (intent.code) {
    case "ask_agent":
      return { label: strings.board.actions.askAgent, tone: "primary", intent };
    case "run_tests":
      return {
        label: running ? strings.board.actions.runningTests : strings.board.actions.runTests,
        tone: "subtle",
        intent,
      };
    default:
      return { label: intent.code, tone: "subtle", intent };
  }
}

export function buildL1RailViewModel(
  scene: BoardScene,
  featureId: string,
  workItemsById?: ReadonlyMap<string, WorkItem>,
  drafting: boolean = false,
): L1RailViewModel | null {
  const feature = scene.rail.features.find(entry => entry.featureId === featureId);
  if (!feature) return null;
  const uiLocale = getUiLocale();
  const strings = getStrings(uiLocale);
  const hasRun = hasRecordedBoardRun(scene);
  const railFeatureById = new Map(scene.rail.features.map(entry => [entry.featureId, entry] as const));

  const backIntent = feature.intents.find(intent => intent.code === "zoom_to_map") ?? null;
  const zoomOutIntent = feature.intents.find(intent => intent.code === "zoom_out") ?? null;
  const runningTests = scene.hud.running && !scene.hud.runningVerify;
  const actionControls = feature.intents
    .filter(
      intent =>
        intent.code !== "zoom_out" &&
        intent.code !== "zoom_to_map" &&
        !(drafting && intent.code === "run_tests"),
    )
    .map(intent => formatL1Action(intent, runningTests, uiLocale));

  const summary = feature.summary?.trim()
    ? feature.summary.trim().replace(/\s+/gu, " ")
    : null;

  const featureDraftingUntested = drafting && feature.status.code === "untested";
  const featureNotRunYet = isFeatureNotRunYet(feature, hasRun);
  const featureNoTest = isFeatureNoTest(feature, hasRun);
  const headerStatusLabel = featureDraftingUntested
    ? strings.boardStatus.drafting
    : featureNotRunYet
      ? strings.boardStatus.notRunYet
      : featureNoTest
        ? strings.boardStatus.noTest
        : undefined;

  const sampleCounts: L1SampleCountItem[] = (
    ["failed", "stale", "untested", "passed_verified", "passed_unfalsified"] as const
  )
    .filter(code => (feature.sampleCounts[code] ?? 0) > 0)
    .map(code => {
      const label =
        code === "untested" && drafting
          ? strings.boardStatus.drafting
          : !hasRun && code === "untested"
            ? featureNotRunYet
              ? strings.board.counts.notRunYet
              : featureNoTest
                ? strings.board.counts.noTest
                : undefined
            : undefined;
      return {
        code,
        count: feature.sampleCounts[code] ?? 0,
        ...(label ? { label } : {}),
        visual: getStatusVisual(code),
      };
    });

  const sinceLastSeen = feature.sinceLastSeen
    ? {
        commits: feature.sinceLastSeen.commits,
        remainingCommits: feature.sinceLastSeen.remainingCommits,
        sampleStatusChanges: feature.sinceLastSeen.sampleStatusChanges.map(change => ({
          sampleId: change.sampleId,
          text: change.text,
          before: change.before,
          beforeVisual: getStatusVisual(change.before.code),
          now: change.now,
          nowVisual: getStatusVisual(change.now.code),
          intent: change.intent,
        })),
      }
    : null;

  const primaryReason =
    !featureDraftingUntested && feature.primaryReason && feature.primaryReason.code !== "no_samples"
      ? localizeBoardReason(feature.primaryReason, uiLocale)
      : null;
  const statusCount = feature.sampleCounts[feature.status.code] ?? 0;
  const presentSampleCount = feature.samples.items.filter(sample => !sample.planned).length;
  const statusTotal = presentSampleCount > 0 ? presentSampleCount : feature.samples.count;
  const statusSentence =
    feature.samples.count > 0 && !featureDraftingUntested
      ? featureNotRunYet
        ? strings.board.statusSentenceNotRunYet(statusCount, statusTotal)
        : featureNoTest
          ? strings.board.statusSentenceNoTest(statusCount, statusTotal)
          : strings.board.statusSentence(
              statusCount,
              statusTotal,
              feature.status.code,
              primaryReason?.text,
            )
      : null;
  const branchId =
    feature.branch.intent.code === "zoom_to_branch" ? feature.branch.intent.params.branchId : "";
  const localizedBranch = {
    ...feature.branch,
    text: localizeBranchName(branchId, feature.branch.text, uiLocale),
  };

  const localizeRelationGroup = (
    group: BoardScene["rail"]["features"][number]["relations"]["checkNext"],
  ): L1RelationGroupViewModel => ({
    ...group,
    items: group.items.map(item => {
      const targetFeature = railFeatureById.get(item.featureId);
      const statusLabel =
        drafting && targetFeature?.status.code === "untested"
          ? strings.boardStatus.drafting
          : isFeatureNotRunYet(targetFeature, hasRun)
            ? strings.boardStatus.notRunYet
            : undefined;
      return {
        ...item,
        ...(statusLabel ? { statusLabel } : {}),
        recheck: item.recheck ? strings.board.railControls.recheckRelation : null,
      };
    }),
  });

  const coordinatorHandledEntries: BoardM8Working[] = [];
  if (workItemsById) {
    for (const item of workItemsById.values()) {
      if (
        (item.state !== "interrupted" && item.state !== "failed") ||
        !item.coordinatorHandles ||
        !item.featureIds.includes(featureId)
      ) {
        continue;
      }
      coordinatorHandledEntries.push({
        featureId,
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
        declared: true,
        observed: false,
        executing: true,
      });
    }
  }
  const workingTasks: L1WorkingTaskViewModel[] = dedupeWorkingTasks([
    ...(scene.m8?.working?.filter(
      entry => entry.featureId === featureId && isWorkingRefRunning(entry, workItemsById),
    ) ?? []),
    ...coordinatorHandledEntries,
  ]).map(entry => ({
    ...entry,
    task: { ...entry.task, label: strings.boardEvidence.taskRef(entry.task.number) },
  }));
  const seenSessions = new Set<string>();
  const workingNow =
    scene.m8?.working !== undefined
      ? []
      : isFeatureActivelyWorking(scene, featureId, workItemsById)
        ? feature.workingNow.filter(s => {
            if (seenSessions.has(s.sessionId)) return false;
            seenSessions.add(s.sessionId);
            return true;
          })
        : [];
  const seenMergedIds = new Set<string>();
  const mergedTasksUnsorted = (scene.m8?.merged?.filter(entry => entry.featureId === featureId) ?? [])
    .filter(entry => {
      if (seenMergedIds.has(entry.task.workItemId)) return false;
      seenMergedIds.add(entry.task.workItemId);
      return true;
    })
    .map(entry => ({
      ...entry,
      task: { ...entry.task, label: strings.boardEvidence.taskRef(entry.task.number) },
    }));
  const mergedTaskOrder = new Map(
    sortMergedTasksNewestFirst(mergedTasksUnsorted.map(entry => entry.task)).map((task, idx) => [
      task.workItemId,
      idx,
    ]),
  );
  const mergedTasks: L1MergedTaskViewModel[] = [...mergedTasksUnsorted].sort(
    (a, b) =>
      (mergedTaskOrder.get(a.task.workItemId) ?? 0) -
      (mergedTaskOrder.get(b.task.workItemId) ?? 0),
  );

  const seenTouchedIds = new Set<string>(seenMergedIds);
  const touchedTasksUnsorted = (scene.m8?.touched?.filter(entry => entry.featureId === featureId) ?? [])
    .filter(entry => {
      if (seenTouchedIds.has(entry.task.workItemId)) return false;
      seenTouchedIds.add(entry.task.workItemId);
      return true;
    })
    .map(entry => ({
      ...entry,
      task: { ...entry.task, label: strings.boardEvidence.taskRef(entry.task.number) },
    }));
  const touchedTaskOrder = new Map(
    sortMergedTasksNewestFirst(touchedTasksUnsorted.map(entry => entry.task)).map((task, idx) => [
      task.workItemId,
      idx,
    ]),
  );
  const touchedTasks: L1MergedTaskViewModel[] = [...touchedTasksUnsorted].sort(
    (a, b) =>
      (touchedTaskOrder.get(a.task.workItemId) ?? 0) -
      (touchedTaskOrder.get(b.task.workItemId) ?? 0),
  );

  return {
    level: "L1",
    boardLocale: uiLocale,
    featureId: feature.featureId,
    titles: { ...strings.board.railTitles },
    header: {
      title: feature.title,
      concern: getBoardConcern(scene.rail.attention, feature.featureId, feature.concern),
      branch: localizedBranch,
      summary,
      status: {
        token: feature.status,
        ...(headerStatusLabel ? { label: headerStatusLabel } : {}),
        visual: getStatusVisual(feature.status.code),
      },
      tally:
        feature.scope?.state === "deferred"
          ? null
          : drafting
            ? formatBoardTally({ tests: feature.tests }, uiLocale)
            : formatBoardTally(feature, uiLocale),
      sampleCounts,
      sampleCountTotals: feature.sampleCounts,
      primaryReason,
      statusSentence,
      backIntent,
      zoomOutIntent,
      actionControls,
    },
    sinceLastSeen,
    workingNow,
    workingTasks,
    mergedTasks,
    touchedTasks,
    waitingForYou: buildL1WaitingForYou(scene, feature, uiLocale),
    comingUp: buildL1ComingUp(scene, feature, uiLocale),
    relations: {
      checkNext: localizeRelationGroup(feature.relations.checkNext),
      dependsOn: localizeRelationGroup(feature.relations.dependsOn),
    },
    behaviours: {
      count: feature.behaviours.count,
      visibleCount: feature.behaviours.visibleCount,
      items: feature.behaviours.items.map(item => ({
        id: item.id,
        text: item.text,
        layer: getLayerVisual(item.layer, uiLocale),
      })),
    },
    samples: {
      count: feature.samples.count,
      visibleCount: feature.samples.visibleCount,
      items: feature.samples.items.map(sample => {
        const sampleDrafting = drafting && !sample.planned && sample.status.code === "untested";
        const visibleReasons = sampleDrafting
          ? []
          : sample.planned
            ? sample.reasons.filter(r => r.code !== "no_test_bound")
            : sample.reasons;
        const localizedReasons = visibleReasons.map(r => localizeBoardReason(r, uiLocale));
        const testTotal = sample.tests
          ? sample.tests.passed + sample.tests.failed + sample.tests.skipped
          : 0;
        const testsLine =
          sample.covers || testTotal > 1 ? formatSampleGroupCounts(sample.tests, uiLocale) : null;
        let summaryText = sampleDrafting ? null : sample.summary && stripCheckOutput(sample.summary);
        if (
          sample.planned &&
          summaryText &&
          sample.reasons[0]?.code === "no_test_bound" &&
          summaryText === sample.reasons[0].text
        ) {
          summaryText = null;
        } else if (summaryText === "The test failed." || summaryText === "测试失败。") {
          summaryText = strings.board.testFailed;
        } else if (
          summaryText &&
          sample.reasons[0] &&
          summaryText === sample.reasons[0].text
        ) {
          summaryText = localizedReasons[0]?.text ?? summaryText;
        }
        const skipOnlyGroup =
          Boolean(testsLine) &&
          sample.status.code !== "failed" &&
          visibleReasons[0]?.code === "skipped" &&
          Boolean(sample.tests && sample.tests.passed === 0 && sample.tests.failed === 0);
        const sampleStatusLabel = sample.planned
          ? formatPlannedSampleLabel(sample.planned, uiLocale)
          : sampleDrafting
            ? strings.boardStatus.drafting
            : isSampleNotRunYet(sample, hasRun)
              ? strings.boardStatus.notRunYet
              : isSampleNoTest(sample, hasRun)
                ? strings.boardStatus.noTest
                : undefined;
        return {
          id: sample.id,
          text: sample.text,
          ...(sample.planned ? { planned: true } : {}),
          ...(sample.input !== undefined && { input: sample.input }),
          ...(sample.output !== undefined && { output: sample.output }),
          ...(sample.covers && { covers: sample.covers }),
          ...(sample.tests && { tests: sample.tests }),
          testsLine,
          layer: getLayerVisual(sample.layer, uiLocale),
          status: {
            token: sample.status,
            ...(sampleStatusLabel ? { label: sampleStatusLabel } : {}),
            visual: getStatusVisual(sample.status.code),
          },
          reasons: localizedReasons,
          summary: skipOnlyGroup ? null : (summaryText ?? localizedReasons[0]?.text ?? null),
          intent:
            sample.intents.find(
              (intent): intent is Extract<BoardIntent, { code: "zoom_to_sample" }> =>
                intent.code === "zoom_to_sample",
            ) ?? null,
        };
      }),
    },
    paths: feature.paths,
  };
}

export function describeL2FailureKind(
  failureKind: TestResultFailureKind | null | undefined,
  locale: UiLocale = getUiLocale(),
): L2FailureKindMeta | null {
  const strings = getStrings(locale).board.l2.failureKinds;
  if (failureKind === "error") {
    return {
      kind: "error",
      label: strings.errorLabel,
      description: strings.errorDescription,
    };
  }
  if (failureKind === "assertion") {
    return {
      kind: "assertion",
      label: strings.assertionLabel,
      description: strings.assertionDescription,
    };
  }
  return null;
}

export function formatL2HistoryResultText(
  result: BoardSampleScene["history"][number]["result"],
  locale: UiLocale = getUiLocale(),
): string {
  const strings = getStrings(locale).board.l2.historyResult;
  if (result.code === "passed") return strings.passed;
  if (result.code === "skipped") return strings.skipped;
  if (result.failureKind === "error") {
    return strings.error;
  }
  if (result.failureKind === "assertion") {
    return strings.assertion;
  }
  return strings.failed;
}

function isInternalGroupNoProofReason(reason: string | null | undefined): boolean {
  if (!reason) return false;
  switch (reason.trim()) {
    case "A group of tests gets no independent proof":
    case "A group of tests gets no independent proof.":
    case "按组绑定的测试不支持独立验收证明。":
    case "按组绑定的测试不支持独立验收证明":
      return true;
    default:
      return false;
  }
}

export function describeL2Verification(
  verification: BoardSampleScene["verification"],
  taskNumberById?: ReadonlyMap<string, number>,
  acceptanceTasksById?: ReadonlyMap<string, WorkItem>,
  _language?: string,
): L2VerificationViewModel | null {
  if (!verification) return null;
  const uiLocale = getUiLocale();
  const uiStrings = getStrings(uiLocale);
  const sha = verification.commit ?? verification.candidateSha;
  const shortSha = sha ? sha.slice(0, 7) : null;
  const rawReason = verification.reason?.trim() || null;
  const reason = isInternalGroupNoProofReason(rawReason) ? null : rawReason;

  if (verification.source === "acceptance") {
    const compilerText = verification.text?.trim() || null;
    const isStructure = verification.proofKind === "structure";
    const verified = verification.state === "verified";
    const label = verified ? uiStrings.acceptance.provenance : uiStrings.acceptance.noProof;
    const isCompilerStructureText = Boolean(
      compilerText &&
        isStructure &&
        /^(?:Acceptance \(structure\)|验收（结构）)\s*@/u.test(compilerText),
    );
    const headline =
      isCompilerStructureText && shortSha
        ? uiStrings.boardEvidence.structureProof(shortSha)
        : compilerText ?? (shortSha ? `${label} @${shortSha}` : label);
    const proofLabel = !compilerText && isStructure ? uiStrings.acceptance.structureProof : undefined;
    const id = verification.workItemId;
    const task = id ? acceptanceTasksById?.get(id) : undefined;
    const taskNumber = id ? task?.number ?? taskNumberById?.get(id) ?? null : null;
    const taskLabel = taskNumber === null ? null : uiStrings.boardEvidence.taskRef(taskNumber);
    const version = task?.state === "landed" && task.candidateSha === (verification.candidateSha ?? verification.commit)
      ? task.acceptance?.version
      : undefined;
    const inProcess = verification.isolation === "in-process";
    const context = taskLabel ? ` (${taskLabel}${version === undefined ? "" : `, v${version}`})` : "";
    const parts = [`${headline}${context}`];
    if (proofLabel) parts.push(proofLabel);
    if (inProcess) parts.push(uiStrings.acceptance.isolation["in-process"]);
    return {
      state: verification.state,
      acceptance: {
        version,
        inProcess,
        ...(isStructure && { proofKind: "structure" as const }),
        ...(proofLabel && { proofLabel }),
      },
      headline,
      taskNumber,
      taskLabel,
      workItemId: taskNumber === null ? null : id ?? null,
      fullText: parts.join(" · "),
      detail: reason,
    };
  }

  const strings = revertEvidenceStrings(uiLocale);
  const { state, workItemId } = verification;
  const headline = strings.headline(shortSha, state === "verified");
  const taskNumber = workItemId ? taskNumberById?.get(workItemId) ?? null : null;
  const taskLabel = taskNumber === null ? null : uiStrings.boardEvidence.viaTaskRef(taskNumber);
  return {
    state,
    referenceLabel: uiStrings.boardEvidence.revertHeading,
    headline,
    taskNumber,
    taskLabel,
    workItemId: taskNumber === null ? null : workItemId ?? null,
    fullText: taskLabel ? `${headline} ${taskLabel}` : headline,
    detail: reason ?? (state === "verified" ? null : strings[state]),
  };
}

function revertEvidenceStrings(language?: string) {
  return STRINGS.boardEvidence.revert[/^zh(?:-|$)/i.test(language ?? "") ? "zh" : "en"];
}

export function deriveL2VerifyControl(
  sample: Pick<BoardSampleScene, "featureId" | "id" | "verifyIntent" | "runningVerify" | "covers">,
  scene: Pick<BoardScene, "hud"> | null = null,
  options: L2RailOptions = {},
): L2VerifyControlViewModel | null {
  const uiLocale = getUiLocale();
  const l2Strings = getStrings(uiLocale).board.l2;
  const runningVerify = sample.runningVerify ?? scene?.hud.runningVerify ?? null;
  const verifyIntent = sample.verifyIntent ?? null;
  const error = localizeBoardDisabledReason(options.verifyError?.trim(), uiLocale);

  if (
    runningVerify !== null &&
    runningVerify.featureId === sample.featureId &&
    runningVerify.sampleId === sample.id
  ) {
    const statusNote = l2Strings.verifyRunningNote(
      runningVerify.head.slice(0, 7),
      runningVerify.baseSha.slice(0, 7),
    );
    return {
      state: "running",
      enabled: false,
      label: l2Strings.verifying,
      disabledReason:
        localizeBoardDisabledReason(verifyIntent?.disabledReason, uiLocale) ??
        l2Strings.verifyAlreadyRunning,
      statusNote,
      error,
      intent: verifyIntent,
    };
  }

  if (!verifyIntent) {
    return null;
  }

  if (sample.covers || (!verifyIntent.enabled && isInternalGroupNoProofReason(verifyIntent.disabledReason))) {
    return null;
  }

  if (options.verifySubmitting) {
    return {
      state: "running",
      enabled: false,
      label: l2Strings.verifying,
      disabledReason: l2Strings.startingVerification,
      statusNote: l2Strings.startingVerification,
      error,
      intent: verifyIntent,
    };
  }

  if (!verifyIntent.enabled) {
    const localizedReason = localizeBoardDisabledReason(verifyIntent.disabledReason, uiLocale);
    return {
      state: "disabled",
      enabled: false,
      label: l2Strings.verify,
      disabledReason: localizedReason,
      statusNote: error ? null : localizedReason,
      error,
      intent: verifyIntent,
    };
  }

  return {
    state: "idle",
    enabled: true,
    label: l2Strings.verify,
    disabledReason: null,
    statusNote: null,
    error,
    intent: verifyIntent,
  };
}

export function buildL2RailViewModel(
  sample: BoardSampleScene,
  scene: BoardScene | null = null,
  timestampOptions?: FormatBoardTimestampOptions,
  options: L2RailOptions = {},
): L2RailViewModel {
  const uiLocale = getUiLocale();
  const l2Strings = getStrings(uiLocale).board.l2;
  const feature = scene?.rail.features.find(feature => feature.featureId === sample.featureId);
  const featureTitle = feature?.title ?? sample.featureId;
  const backIntent = sample.intents.find(intent => intent.code === "zoom_to_feature") ?? null;
  const zoomOutIntent = sample.intents.find(intent => intent.code === "zoom_out") ?? null;
  const askAgentIntent = sample.intents.find(intent => intent.code === "ask_agent") ?? null;

  const rawSource = sample.source;
  const source: L2SourceViewModel =
    rawSource.code === "found"
      ? {
          code: "found",
          file: rawSource.file,
          startLine: rawSource.startLine,
          endLine: rawSource.endLine,
          commit: rawSource.commit,
          lines: rawSource.text.split("\n").map((text, index) => ({
            lineNumber: rawSource.startLine + index,
            text,
          })),
        }
      : {
          code: "not_found",
          text:
            rawSource.text === "Source not found." || rawSource.text === "未找到测试源码。"
              ? l2Strings.sourceNotFound
              : rawSource.text,
        };

  const failureKind =
    sample.status.code === "failed" ? describeL2FailureKind(sample.failureKind, uiLocale) : null;
  const verification = describeL2Verification(
    sample.verification, options.taskNumberById, options.acceptanceTasksById, uiLocale,
  );
  const verify = deriveL2VerifyControl(sample, scene, options);

  const effectiveTimestampOptions: FormatBoardTimestampOptions =
    timestampOptions?.locale !== undefined
      ? timestampOptions
      : { ...timestampOptions, locale: uiLocale };

  const rawBoundBy = sample.boundBy?.trim() || null;
  const boundBy =
    rawBoundBy === null ||
    rawBoundBy === "Binding author unknown." ||
    rawBoundBy === "绑定者未知。"
      ? null
      : rawBoundBy;
  const acceptanceOnly = Boolean(
    verification?.acceptance && rawBoundBy === null && rawSource.code === "not_found",
  );
  const hasRun = scene ? hasRecordedBoardRun(scene) : !sample.reasons.some(r => r.code === "no_run_yet");
  const uiStrings = getStrings(uiLocale);
  const statusLabel = sample.planned
    ? formatPlannedSampleLabel(sample.planned, uiLocale)
    : isSampleNotRunYet(sample, hasRun)
      ? uiStrings.boardStatus.notRunYet
      : isSampleNoTest(sample, hasRun)
        ? uiStrings.boardStatus.noTest
        : undefined;
  const visibleReasons = sample.planned
    ? sample.reasons.filter(r => r.code !== "no_test_bound")
    : sample.reasons;

  const testTotal = sample.tests
    ? sample.tests.passed + sample.tests.failed + sample.tests.skipped
    : 0;
  const sharedFile = Boolean(
    sample.covers &&
      !sample.covers.suite &&
      !sample.covers.prefix &&
      scene?.rail.features.some(f =>
        f.samples.items.some(
          other =>
            other.covers?.file === sample.covers!.file &&
            (f.featureId !== sample.featureId || other.id !== sample.id),
        ),
      ),
  );
  const groupDescription = sample.covers
    ? formatSampleGroupDescription(sample.covers, uiLocale, { sharedFile })
    : null;
  const testsLine =
    sample.covers || testTotal > 1 ? formatSampleGroupCounts(sample.tests, uiLocale) : null;
  const groupTests = buildL2GroupTestsViewModel(sample.groupTests);

  return {
    level: "L2",
    boardLocale: uiLocale,
    featureId: sample.featureId,
    sampleId: sample.id,
    ...(sample.frozenBindingRev !== undefined && { frozenBindingRev: sample.frozenBindingRev }),
    featureTitle,
    concern: scene ? getBoardConcern(scene.rail.attention, sample.featureId, feature?.concern) : undefined,
    text: sample.text,
    ...(sample.planned ? { planned: true } : {}),
    ...(sample.input !== undefined && { input: sample.input }),
    ...(sample.output !== undefined && { output: sample.output }),
    ...(sample.covers && { covers: sample.covers }),
    ...(sample.tests && { tests: sample.tests }),
    groupDescription,
    groupTests,
    testsLine,
    layer: getLayerVisual(sample.layer, uiLocale),
    boundBy,
    acceptanceOnly,
    status: {
      token: sample.status,
      ...(statusLabel ? { label: statusLabel } : {}),
      visual: getStatusVisual(sample.status.code),
    },
    reasons: visibleReasons.map(r => localizeBoardReason(r, uiLocale)),
    verification,
    verify,
    failureKind,
    failureMessage: sample.failureMessage && stripCheckOutput(sample.failureMessage),
    source,
    history: sample.history.map(entry => {
      const entryFailureKind =
        entry.result.code === "failed" ? entry.result.failureKind : undefined;
      return {
        commit: entry.commit,
        startedAt: entry.startedAt,
        startedAtLabel: formatBoardTimestamp(entry.startedAt, effectiveTimestampOptions),
        result: {
          code: entry.result.code,
          text: formatL2HistoryResultText(entry.result, uiLocale),
          ...(entryFailureKind !== undefined ? { failureKind: entryFailureKind } : {}),
        },
        durationLabel: entry.durationMs === null ? "—" : formatDuration(entry.durationMs),
      };
    }),
    backIntent,
    zoomOutIntent,
    askAgentIntent,
  };
}

export function buildL2GroupTestsViewModel(
  groupTests:
    | {
        items: readonly (NonNullable<BoardSampleScene["groupTests"]>["items"][number] & {
          message?: string;
        })[];
        remaining: number;
      }
    | undefined,
): L2GroupTestsViewModel | null {
  if (!groupTests) return null;
  const failed: L2GroupTestItem[] = [];
  const skipped: L2GroupTestItem[] = [];
  const passed: L2GroupTestItem[] = [];
  for (const item of groupTests.items) {
    const rawMessage =
      item.status === "skipped" && typeof item.message === "string"
        ? stripCheckOutput(item.message).replace(/\s+/gu, " ").trim()
        : "";
    const normalized: L2GroupTestItem = {
      name: item.name,
      status: item.status,
      ...(rawMessage ? { message: rawMessage } : {}),
    };
    if (item.status === "failed") failed.push(normalized);
    else if (item.status === "skipped") skipped.push(normalized);
    else passed.push(normalized);
  }
  const attention = [...failed, ...skipped];
  const remaining = Math.max(0, groupTests.remaining);
  if (attention.length === 0 && passed.length === 0 && remaining === 0) return null;
  const remainingInPassed = passed.length > 0 && remaining > 0;
  return {
    attention,
    passed,
    passedTotal: passed.length + (remainingInPassed ? remaining : 0),
    remaining,
    remainingInPassed,
  };
}

export function buildRailViewModel(
  scene: BoardScene,
  nav: BoardSceneNavState,
  sampleScene: BoardSampleScene | null = null,
  timestampOptions?: FormatBoardTimestampOptions,
  l2Options?: L2RailOptions,
): RailViewModel | null {
  if (nav.level === "L0") {
    return buildL0RailViewModel(scene, timestampOptions);
  }
  if (nav.level === "branch") {
    return buildBranchRailViewModel(scene, nav.branchId) ?? buildL0RailViewModel(scene, timestampOptions);
  }
  if (nav.level === "L1") {
    return buildL1RailViewModel(scene, nav.featureId) ?? buildL0RailViewModel(scene, timestampOptions);
  }
  if (
    sampleScene &&
    sampleScene.featureId === nav.featureId &&
    sampleScene.id === nav.sampleId
  ) {
    return buildL2RailViewModel(sampleScene, scene, timestampOptions, l2Options);
  }
  return null;
}

/**
 * Builds one column per branch listing occupied places, retained gaps, and the next place (§3.2 & §7).
 */
export function buildMoveSlotOptions(
  scene: BoardScene,
  featureId: string,
  fullNames: boolean = false,
): MoveSlotGrid {
  const titles = new Map(fullNames ? scene.rail.features.map(feature => [feature.featureId, feature.title]) : []);
  const nameOf = (feature: { featureId: string; name: string }) => titles.get(feature.featureId) ?? feature.name;
  const strings = getStrings(getUiLocale()).board.moveDialog;
  const branchNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  const columns: MoveBranchColumn[] = [];
  const options: MovePlaceOption[] = [];

  scene.map.branches.forEach(({ branchId, name }, colIndex) => {
    const branchName = localizeBranchName(branchId, branchNames.get(branchId) ?? name);
    const features = scene.map.features.filter(feature => feature.branchId === branchId);
    const free = scene.map.freePlaces.filter(place => place.branchId === branchId);
    const maxFreePlace = free.reduce((max, place) => Math.max(max, place.place), -1);
    const maxFeaturePlace = features.reduce((max, feature) => Math.max(max, feature.place), -1);
    const end = Math.max(maxFeaturePlace, maxFreePlace);
    const occupants = new Map(features.map(feature => [feature.place, feature]));
    const freeSet = new Set(free.map(place => place.place));

    const columnOptions: MovePlaceOption[] = [];
    for (let place = 0; place <= end; place += 1) {
      const occupant = occupants.get(place);
      if (!occupant && !freeSet.has(place)) continue;

      const isCurrent = occupant?.featureId === featureId;
      const kind: MovePlaceKind = isCurrent
        ? "current"
        : occupant
          ? "occupied"
          : place === maxFreePlace
            ? "next"
            : "gap";

      const label = occupant ? nameOf(occupant) : kind === "next" ? strings.nextPlace : strings.emptyPlace;

      const option: MovePlaceOption = {
        slot: { branchId, place },
        branchId,
        branchName,
        colIndex,
        rowIndex: columnOptions.length,
        kind,
        featureId: occupant?.featureId ?? null,
        label,
        disabled: isCurrent,
      };
      columnOptions.push(option);
      options.push(option);
    }

    columns.push({
      branchId,
      branchName,
      options: columnOptions,
    });
  });

  const moved = scene.map.features.find(feature => feature.featureId === featureId);

  return {
    featureTitle: moved ? nameOf(moved) : featureId,
    columns,
    options,
  };
}

export function moveDialogFocus(
  grid: MoveSlotGrid,
  current: BoardSlot,
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight",
): BoardSlot {
  const colIndex = grid.columns.findIndex(col => col.branchId === current.branchId);
  if (colIndex < 0) return current;
  const column = grid.columns[colIndex]!;
  const rowIndex = column.options.findIndex(opt => opt.slot.place === current.place);
  if (rowIndex < 0) return current;

  if (key === "ArrowUp" || key === "ArrowDown") {
    const step = key === "ArrowDown" ? 1 : -1;
    let nextRow = rowIndex + step;
    while (nextRow >= 0 && nextRow < column.options.length) {
      const candidate = column.options[nextRow]!;
      if (!candidate.disabled) return candidate.slot;
      nextRow += step;
    }
    return current;
  }

  const colStep = key === "ArrowRight" ? 1 : -1;
  let nextCol = colIndex + colStep;
  while (nextCol >= 0 && nextCol < grid.columns.length) {
    const targetColumn = grid.columns[nextCol]!;
    const enabled = targetColumn.options.filter(opt => !opt.disabled);
    if (enabled.length > 0) {
      const targetRow = Math.min(rowIndex, targetColumn.options.length - 1);
      const direct = targetColumn.options[targetRow];
      if (direct && !direct.disabled) return direct.slot;
      let best = enabled[0]!;
      let bestDist = Math.abs(best.rowIndex - targetRow);
      for (const candidate of enabled.slice(1)) {
        const dist = Math.abs(candidate.rowIndex - targetRow);
        if (dist < bestDist) {
          best = candidate;
          bestDist = dist;
        }
      }
      return best.slot;
    }
    nextCol += colStep;
  }
  return current;
}

export function findFeatureBranchId(
  scene: BoardScene | null,
  featureId: string,
): string | null {
  if (!scene) return null;
  const mapFeature = scene.map.features.find(entry => entry.featureId === featureId);
  if (mapFeature) return mapFeature.branchId;
  const feature = scene.rail.features.find(entry => entry.featureId === featureId);
  if (feature?.branch.intent.code === "zoom_to_branch") {
    return feature.branch.intent.params.branchId;
  }
  return null;
}

export function stepOutBoardNav(
  nav: BoardSceneNavState,
  scene: BoardScene | null,
): BoardSceneNavState {
  switch (nav.level) {
    case "L2":
      return { level: "L1", featureId: nav.featureId };
    case "L1": {
      const branchId = findFeatureBranchId(scene, nav.featureId);
      return branchId ? { level: "branch", branchId } : { level: "L0" };
    }
    case "branch":
    case "L0":
      return { level: "L0" };
  }
}

export function reconcileBoardNavWithScene(
  nav: BoardSceneNavState,
  scene: BoardScene | null,
): BoardSceneNavState {
  if (!scene || nav.level === "L0") {
    return { level: "L0" };
  }
  if (nav.level === "branch") {
    const branchExists =
      scene.rail.branches.some(branch => branch.branchId === nav.branchId) ||
      scene.map.branches.some(branch => branch.branchId === nav.branchId);
    return branchExists ? nav : { level: "L0" };
  }
  const feature = scene.rail.features.find(entry => entry.featureId === nav.featureId);
  if (!feature) {
    return { level: "L0" };
  }
  if (nav.level === "L2") {
    const sampleExists = feature.samples.items.some(sample => sample.id === nav.sampleId);
    if (!sampleExists) {
      return { level: "L1", featureId: feature.featureId };
    }
  }
  return nav;
}

export function buildAskAgentPromptFromScene(
  anchor: { featureId: string; sampleId?: string },
  scene: BoardScene,
  sampleScene?: BoardSampleScene | null,
): string {
  const feature = scene.rail.features.find(entry => entry.featureId === anchor.featureId);
  const featureTitle = feature?.title ?? anchor.featureId;

  if (!anchor.sampleId) {
    const summary = feature?.statusSentence ?? "";
    return summary ? `@${featureTitle}\n${summary}` : `@${featureTitle}`;
  }

  const railSample = feature?.samples.items.find(item => item.id === anchor.sampleId);
  const matchedSampleScene =
    sampleScene &&
    sampleScene.featureId === anchor.featureId &&
    sampleScene.id === anchor.sampleId
      ? sampleScene
      : null;

  const sampleText = matchedSampleScene?.text ?? railSample?.text ?? anchor.sampleId;
  const header = `@${featureTitle} @${sampleText}`;

  if (matchedSampleScene?.source.code === "found") {
    const { file, startLine, endLine } = matchedSampleScene.source;
    return `${header}\n${file}:${startLine}-${endLine}`;
  }

  const statusText = matchedSampleScene?.status.text ?? railSample?.status.text ?? "unknown";
  const reasonText =
    matchedSampleScene?.reasons[0]?.text ?? railSample?.reasons[0]?.text ?? railSample?.summary;
  return reasonText
    ? `${header}\nStatus: ${statusText} — ${reasonText}`
    : `${header}\nStatus: ${statusText}`;
}

export function buildBoardAnchorSelection(
  anchor: { featureId: string; sampleId?: string },
  scene: BoardScene,
  sampleScene?: BoardSampleScene | null,
): BoardAnchorSelection {
  return createAnchorChipFromBoard(anchor, scene, sampleScene);
}

export type BoardIntentMutationResult =
  | { status: "ok"; boardRev: number | null; boardView?: BoardView }
  | { status: "conflict"; message: string; boardView?: BoardView }
  | { status: "error"; message: string };

export type BoardVerifyResult =
  | { status: "started"; verifyId: string }
  | { status: "conflict"; kind?: "run" | "verify"; runId?: string; verifyId?: string; message: string }
  | { status: "error"; httpStatus?: number; message: string };

export type BoardVerifyApi = {
  verifyBoardSample(projectId: string, payload: BoardVerifyRequest): Promise<BoardVerifyResult>;
};

export type BoardVerifyDispatchResult =
  | { ok: true; verifyId: string }
  | { ok: false; conflict?: boolean; error: string };

export async function executeBoardSampleVerify(params: {
  projectId: string;
  featureId: string;
  sampleId: string;
  api: BoardVerifyApi;
  refetchScene: () => Promise<void>;
  onError?: (message: string) => void;
}): Promise<BoardVerifyDispatchResult> {
  const result = await params.api.verifyBoardSample(params.projectId, {
    featureId: params.featureId,
    sampleId: params.sampleId,
  });
  if (result.status === "started") {
    await params.refetchScene();
    return { ok: true, verifyId: result.verifyId };
  }
  params.onError?.(result.message);
  await params.refetchScene();
  if (result.status === "conflict") {
    return { ok: false, conflict: true, error: result.message };
  }
  return { ok: false, error: result.message };
}

export type BoardIntentApi = {
  runBoardTests(projectId: string): Promise<{ status: "started" | "already_running"; runId: string }>;
  markBoardSeen(projectId: string, payload: MarkBoardSeenRequest): Promise<void>;
  rearrangeBoardGraph(projectId: string, expectedRev: number): Promise<BoardIntentMutationResult>;
  moveBoardFeature(
    projectId: string,
    featureId: string,
    slot: BoardSlot,
    expectedRev: number,
  ): Promise<BoardIntentMutationResult>;
};

export type BoardIntentContext = {
  projectId: string;
  scene: BoardScene;
  sampleScene?: BoardSampleScene | null;
  lastSeq: number;
  api: BoardIntentApi;
  navigate: (next: BoardSceneNavState) => void;
  zoomOut: () => void;
  setLens: (lens: BoardLens) => void;
  setView: (view: BoardViewMode) => void;
  confirmGraphRearrange: (retry: boolean) => boolean;
  onDraftBoard?: () => void | Promise<void>;
  openMoveDialog: (featureId: string, expectedRev: number) => void;
  onAskAgent: (promptText: string, anchor?: BoardAnchorSelection) => void;
  onSceneUpdate?: (scene: BoardScene) => void;
  refetchScene: () => Promise<void>;
  onConflict: (message: string) => void;
  onError: (message: string) => void;
};

export type BoardIntentDispatchResult =
  | { ok: true }
  | { ok: false; disabledReason: string }
  | { ok: false; conflict?: boolean; error: string; returnedScene?: BoardScene };

async function finishMutation(
  result: BoardIntentMutationResult,
  context: BoardIntentContext,
): Promise<BoardIntentDispatchResult> {
  if (result.status === "ok") {
    await context.refetchScene();
    return { ok: true };
  }
  if (result.status === "conflict") {
    const returnedScene = result.boardView ? compileBoardScene(result.boardView) : undefined;
    if (returnedScene) {
      context.onSceneUpdate?.(returnedScene);
    }
    const message = result.message || BOARD_SCENE_CONFLICT_NOTICE;
    context.onConflict(message);
    await context.refetchScene();
    return {
      ok: false,
      conflict: true,
      error: message,
      ...(returnedScene ? { returnedScene } : {}),
    };
  }
  context.onError(result.message);
  return { ok: false, error: result.message };
}

/**
 * Single intent dispatcher (§7): maps every BoardIntent emitted by scene controls
 * to its renderer action or REST endpoint.
 */
export async function dispatchBoardIntent(
  intent: BoardIntent,
  context: BoardIntentContext,
): Promise<BoardIntentDispatchResult> {
  if (!intent.enabled) {
    return { ok: false, disabledReason: intent.disabledReason };
  }

  switch (intent.code) {
    case "zoom_to_map":
      context.navigate({ level: "L0" });
      return { ok: true };

    case "zoom_to_branch":
      context.navigate({ level: "branch", branchId: intent.params.branchId });
      return { ok: true };

    case "zoom_to_feature":
      context.navigate({ level: "L1", featureId: intent.params.featureId });
      return { ok: true };

    case "zoom_to_sample":
      context.navigate({
        level: "L2",
        featureId: intent.params.featureId,
        sampleId: intent.params.sampleId,
      });
      return { ok: true };

    case "zoom_out":
      context.zoomOut();
      return { ok: true };

    case "set_lens":
      context.setLens(intent.params.lens);
      return { ok: true };

    case "set_view":
      context.setView(intent.params.view);
      return { ok: true };

    case "rearrange_graph": {
      let request = intent;
      let conflict: BoardIntentDispatchResult | undefined;
      while (context.confirmGraphRearrange(conflict !== undefined)) {
        const result = await finishMutation(
          await context.api.rearrangeBoardGraph(context.projectId, request.params.expectedRev),
          context,
        );
        if (result.ok || !("conflict" in result) || !result.conflict) return result;
        const next = result.returnedScene?.graph.intents.find(entry => entry.code === "rearrange_graph");
        if (!next?.enabled) return result;
        request = next;
        conflict = result;
      }
      return conflict ?? { ok: true };
    }

    case "run_tests":
      try {
        await context.api.runBoardTests(context.projectId);
        await context.refetchScene();
        return { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to run tests";
        context.onError(message);
        return { ok: false, error: message };
      }

    case "mark_seen":
      try {
        await context.api.markBoardSeen(context.projectId, {
          eventSeq: context.lastSeq,
          commit: context.scene.hud.head,
        });
        await context.refetchScene();
        return { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to mark board as read";
        context.onError(message);
        return { ok: false, error: message };
      }

    case "draft_board":
      await context.onDraftBoard?.();
      return { ok: true };

    case "move_feature": {
      const { featureId, branchId, place, expectedRev } = intent.params;
      const feature = context.scene.map.features.find(item => item.featureId === featureId);
      if (feature?.branchId === branchId && feature.place === place) {
        context.openMoveDialog(featureId, expectedRev);
        return { ok: true };
      }
      return finishMutation(
        await context.api.moveBoardFeature(context.projectId, featureId, { branchId, place }, expectedRev),
        context,
      );
    }

    case "ask_agent":
      context.onAskAgent(
        buildAskAgentPromptFromScene(intent.params.anchor, context.scene, context.sampleScene),
        buildBoardAnchorSelection(intent.params.anchor, context.scene, context.sampleScene),
      );
      return { ok: true };

    default: {
      const _exhaustive: never = intent;
      return _exhaustive;
    }
  }
}

export type AnyBoardIntent = BoardIntent | BoardVerifyIntent | BoardM8Intent;

export function collectAllSceneIntents(
  scene: BoardScene,
  sampleScene?: BoardSampleScene | null,
): readonly AnyBoardIntent[] {
  const intents: AnyBoardIntent[] = [
    ...scene.hud.intents,
    ...scene.map.intents,
    ...scene.graph.intents,
    ...scene.map.trunkNode.intents,
  ];
  for (const branch of scene.map.branches) intents.push(...branch.intents);
  for (const feature of scene.map.features) {
    intents.push(...feature.intents);
    for (const sample of feature.samples) {
      intents.push(...sample.intents);
    }
  }
  for (const item of scene.rail.attention) {
    intents.push(item.intent);
  }
  for (const branch of scene.rail.branches) {
    intents.push(...branch.intents, ...branch.leaves.map(leaf => leaf.intent));
  }
  for (const feature of scene.rail.features) {
    intents.push(feature.branch.intent, ...feature.intents);
    for (const list of Object.values(feature.relations)) {
      intents.push(...list.items.map(item => item.intent));
    }
    if (feature.sinceLastSeen) {
      for (const change of feature.sinceLastSeen.sampleStatusChanges) {
        intents.push(change.intent);
      }
    }
    for (const sample of feature.samples.items) {
      intents.push(...sample.intents);
    }
  }
  if (scene.m8) {
    for (const decision of scene.m8.decisions) {
      if (decision.task) intents.push(decision.task.openIntent);
      if (decision.kind === "approval") {
        intents.push(...decision.options.map(option => option.intent));
      } else {
        intents.push(decision.intent);
      }
    }
    for (const ready of scene.m8.ready) {
      intents.push(ready.openIntent, ready.mergeIntent, ready.diffIntent);
    }
    for (const upcoming of scene.m8.upcoming) {
      intents.push(upcoming.openIntent);
    }
  }
  if (sampleScene) {
    intents.push(...sampleScene.intents);
    if (sampleScene.verifyIntent) {
      intents.push(sampleScene.verifyIntent);
    }
  }
  return intents;
}

export function collectRenderedControlIntents(
  scene: BoardScene,
  nav: BoardSceneNavState,
  lens: BoardLens,
  sampleScene?: BoardSampleScene | null,
  projectName?: string | null,
): readonly AnyBoardIntent[] {
  const header = buildBoardHeaderViewModel(scene, nav, lens, sampleScene);
  const hud = header.hud;
  const trunkNode = buildTrunkNodeViewModel(scene, lens, projectName);
  const branches = buildBranchNodeViewModels(scene, lens);
  const features = buildFeatureNodeViewModels(scene, lens);
  const rail = buildRailViewModel(scene, nav, sampleScene);

  const intents: AnyBoardIntent[] = [
    ...header.breadcrumbs.flatMap(crumb => (crumb.intent ? [crumb.intent] : [])),
    ...scene.map.intents.filter(intent => intent.code === "set_view"),
    ...hud.lensControls.map(control => control.intent),
    ...hud.actionControls.map(control => control.intent),
    ...trunkNode.controls.map(control => control.intent),
  ];

  for (const branch of branches) {
    for (const control of branch.controls) {
      intents.push(control.intent);
    }
  }

  for (const feature of features) {
    for (const control of feature.controls) {
      intents.push(control.intent);
    }
    for (const sample of feature.samples) {
      for (const control of sample.controls) {
        intents.push(control.intent);
      }
    }
  }

  if (rail?.level === "L0") {
    for (const entry of rail.attentionEntries) {
      if (entry.kind === "attention") {
        intents.push(entry.item.intent);
        continue;
      }
      if (entry.kind === "working_task") {
        intents.push(entry.task.openIntent);
        continue;
      }
      if (entry.decision.task) intents.push(entry.decision.task.openIntent);
      if (entry.decision.kind === "approval") {
        intents.push(...entry.decision.options.map(option => option.intent));
      } else {
        intents.push(entry.decision.intent);
      }
      for (const feature of entry.features) {
        if (feature.intent) intents.push(feature.intent);
      }
    }
    if (rail.readyToMerge) {
      for (const ready of rail.readyToMerge.items) {
        intents.push(ready.openIntent, ready.mergeIntent, ready.diffIntent);
        for (const feature of ready.features) {
          if (feature.intent) intents.push(feature.intent);
        }
      }
    }
  } else if (rail?.level === "branch") {
    if (rail.backIntent) intents.push(rail.backIntent);
    if (rail.zoomOutIntent) intents.push(rail.zoomOutIntent);
    for (const leaf of rail.leaves) {
      intents.push(leaf.intent);
    }
  } else if (rail?.level === "L1") {
    if (rail.header.backIntent) intents.push(rail.header.backIntent);
    if (rail.header.zoomOutIntent) intents.push(rail.header.zoomOutIntent);
    intents.push(rail.header.branch.intent);
    for (const action of rail.header.actionControls) {
      intents.push(action.intent);
    }
    if (rail.waitingForYou) {
      for (const entry of rail.waitingForYou.items) {
        if (entry.kind === "decision") {
          if (entry.decision.task) intents.push(entry.decision.task.openIntent);
          if (entry.decision.kind === "approval") {
            intents.push(...entry.decision.options.map(option => option.intent));
          } else {
            intents.push(entry.decision.intent);
          }
          for (const feature of entry.decision.otherFeatures) {
            if (feature.intent) intents.push(feature.intent);
          }
        } else {
          intents.push(entry.ready.openIntent, entry.ready.mergeIntent, entry.ready.diffIntent);
          for (const feature of entry.ready.otherFeatures) {
            if (feature.intent) intents.push(feature.intent);
          }
        }
      }
    }
    if (rail.comingUp) {
      for (const upcoming of rail.comingUp.items) {
        intents.push(upcoming.openIntent);
        for (const feature of upcoming.otherFeatures) {
          if (feature.intent) intents.push(feature.intent);
        }
      }
    }
    if (rail.sinceLastSeen) {
      for (const change of rail.sinceLastSeen.sampleStatusChanges) {
        intents.push(change.intent);
      }
    }
    for (const list of Object.values(rail.relations)) {
      intents.push(...list.items.map(item => item.intent));
    }
    for (const sample of rail.samples.items) {
      if (sample.intent) intents.push(sample.intent);
    }
  } else if (rail?.level === "L2") {
    if (rail.backIntent) intents.push(rail.backIntent);
    if (rail.zoomOutIntent) intents.push(rail.zoomOutIntent);
    if (rail.askAgentIntent) intents.push(rail.askAgentIntent);
    if (rail.verify?.intent) intents.push(rail.verify.intent);
  }

  return intents;
}
