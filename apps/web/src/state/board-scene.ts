import {
  boardSampleSceneSchema,
  compileBoardScene,
  testResultFailureKindSchema,
  type BoardIntent,
  type BoardPosition,
  type BoardSampleScene,
  type BoardScene,
  type BoardView,
  type Layer,
  type MarkBoardSeenRequest,
  type SampleStatus,
  type TestResultFailureKind,
} from "@ygg/protocol";
import {
  BOARD_MAX_PX_PER_GU,
  computeCubicEdgeGeometry,
  getEdgeKey,
  getEdgeStrokeWidthPx,
  getSampleDotVisual,
  getStatusVisual,
  resolveSampleMetadata,
  type BoardPoint,
  type CubicEdgeGeometry,
  type SampleDotVisual,
  type SceneStatusCode,
  type StatusVisual,
} from "./board-tree.js";

import type { BoardViewMode } from "./preferences.js";
import { createAnchorChipFromBoard, type ComposerAnchorChip } from "./m8-anchors.js";

export * from "./board-tree.js";
export type BoardAnchorSelection = ComposerAnchorChip;

export type BoardLevel = "L0" | "branch" | "L1" | "L2";
export type BoardLens = "all" | "attention";
export type BoardSlot = BoardPosition;

export const BOARD_RAIL_WIDTH_PX = 340;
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
  head: string;
  running: boolean;
  coverageGap: number;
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
  primaryReason: string | null;
  detailLine: string | null;
  status: {
    token: { code: SceneStatusCode; text: string };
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

export type FeatureNodeViewModel = {
  featureId: string;
  branchId: string;
  place: number;
  name: string;
  fullTitle: string;
  sampleCount: number;
  hasOutgoingTwig: boolean;
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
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
  title: string;
  attention: Readonly<BoardScene["rail"]["attention"]>;
  empty: { text: string; lastRunLine: string } | null;
};

export type BranchRailLeafViewModel = {
  featureId: string;
  name: string;
  place: number;
  status: { token: { code: SceneStatusCode; text: string }; visual: StatusVisual };
  line: string | null;
  intent: BoardIntent;
};

export type BranchRailViewModel = {
  level: "branch";
  branchId: string;
  name: string;
  summary: string | null;
  statusLine: string;
  status: { token: { code: SceneStatusCode; text: string }; visual: StatusVisual };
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
  input?: string;
  output?: string;
  layer: LayerVisual;
  status: { token: { code: SceneStatusCode; text: string }; visual: StatusVisual };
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
  visual: StatusVisual;
};

export type L1RailViewModel = {
  level: "L1";
  featureId: string;
  titles: BoardScene["rail"]["titles"];
  header: {
    title: string;
    branch: { text: string; intent: BoardIntent };
    summary: string | null;
    status: { token: { code: SceneStatusCode; text: string }; visual: StatusVisual };
    sampleCounts: readonly L1SampleCountItem[];
    sampleCountTotals: BoardScene["rail"]["features"][number]["sampleCounts"];
    primaryReason: { code: string; text: string } | null;
    statusSentence: string;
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
  relations: BoardScene["rail"]["features"][number]["relations"];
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

export type BoardSampleSceneHistoryResult = BoardSampleScene["history"][number]["result"] & {
  failureKind?: TestResultFailureKind;
};

export type BoardSampleSceneWithFailureKind = Omit<BoardSampleScene, "history"> & {
  failureKind?: TestResultFailureKind | null;
  history: (Omit<BoardSampleScene["history"][number], "result"> & {
    result: BoardSampleSceneHistoryResult;
  })[];
};

export type L2FailureKindMeta = {
  kind: TestResultFailureKind;
  label: string;
  description: string;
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

export type L2RailViewModel = {
  level: "L2";
  featureId: string;
  sampleId: string;
  featureTitle: string;
  text: string;
  input?: string;
  output?: string;
  layer: LayerVisual;
  boundBy: string | null;
  status: { token: { code: SceneStatusCode; text: string }; visual: StatusVisual };
  reasons: readonly { code: string; text: string }[];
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

  const formatter = new Intl.DateTimeFormat(options.locale ?? "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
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

/**
 * Computes the fixed two-area split (§3.1): map on the left, rail on the right.
 * Both header height and rail width stay constant across L0, branch, L1, and L2.
 */
export function computeBoardAreas(
  containerWidthPx: number,
  _level: BoardLevel,
  options: LayoutBoardSceneOptions = {},
): BoardAreasLayout {
  const safeWidth = Math.max(0, Math.floor(containerWidthPx));
  const railWidth = Math.min(BOARD_RAIL_WIDTH_PX, Math.floor(safeWidth / 2));
  const mapWidth = Math.max(0, safeWidth - railWidth);
  const gutterPx = Math.max(0, Math.floor(options.scrollbarGutterPx ?? 0));
  const clientWidth =
    options.mapClientWidthPx !== undefined
      ? Math.min(mapWidth, Math.max(0, Math.floor(options.mapClientWidthPx)))
      : Math.max(0, mapWidth - gutterPx);
  return {
    headerArea: { x: 0, y: 0, width: safeWidth, height: BOARD_HEADER_HEIGHT_PX },
    mapArea: { x: 0, y: BOARD_HEADER_HEIGHT_PX, width: mapWidth, clientWidth },
    railArea: { x: mapWidth, y: BOARD_HEADER_HEIGHT_PX, width: railWidth },
    railVisible: true,
    railOverlaysMap: false,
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

export function getLayerVisual(layer: { code: Layer; text: string | null }): LayerVisual {
  return {
    code: layer.code,
    visibleLabel: layer.text,
    railStyle: LAYER_RAIL_STYLE[layer.code],
  };
}

export function resolveSalience(salience: SalienceCode, lens: BoardLens): SalienceCode {
  if (lens === "all") return salience;
  return salience === "urgent" || salience === "active" || salience === "changed"
    ? salience
    : "quiet";
}

function formatHudActionLabel(intent: BoardIntent, running: boolean): {
  label: string;
  tone: HudActionControl["tone"];
} {
  switch (intent.code) {
    case "run_tests":
      return { label: running ? "Running tests…" : "Run tests", tone: "primary" };
    case "mark_seen":
      return { label: "Mark as read", tone: "subtle" };
    case "draft_board":
      return { label: "Draft board", tone: "subtle" };
    default:
      return { label: intent.code, tone: "subtle" };
  }
}

export function buildHudViewModel(
  scene: BoardScene,
  lens: BoardLens,
  timestampOptions?: FormatBoardTimestampOptions,
): HudViewModel {
  const rawCounts = scene.hud.counts;
  const counts: HudCountItem[] = [
    {
      key: "failed",
      label: "Failed",
      count: rawCounts.failed,
      emphasized: rawCounts.failed > 0,
      statusCode: "failed",
    },
    {
      key: "stale",
      label: "Stale",
      count: rawCounts.stale,
      emphasized: false,
      statusCode: "stale",
    },
    {
      key: "untested",
      label: "Untested",
      count: rawCounts.untested,
      emphasized: false,
      statusCode: "untested",
    },
    {
      key: "passed",
      label: "Passed",
      count: rawCounts.passed,
      emphasized: false,
      statusCode: "passed_unfalsified",
    },
    {
      key: "changed",
      label: "Changed",
      count: rawCounts.changed,
      emphasized: false,
      statusCode: null,
    },
    {
      key: "active",
      label: "Active",
      count: rawCounts.active,
      emphasized: false,
      statusCode: null,
    },
  ];

  const lensControls: HudLensControl[] = [];
  for (const intent of scene.map.intents) {
    if (intent.code !== "set_lens") continue;
    lensControls.push({
      lens: intent.params.lens,
      label: intent.params.lens === "all" ? "All" : "Attention",
      active: intent.params.lens === lens,
      intent,
    });
  }

  const actionControls: HudActionControl[] = scene.hud.intents.map(intent => {
    const formatted = formatHudActionLabel(intent, scene.hud.running);
    return { ...formatted, intent };
  });

  const lastRun = scene.hud.lastRun
    ? {
        text: formatSceneLastRunText(
          scene.hud.lastRun.text,
          scene.hud.lastRun.startedAt,
          timestampOptions,
        ),
        startedAt: scene.hud.lastRun.startedAt,
        isFailure: Boolean(
          scene.hud.lastRun.timedOut ||
            scene.hud.lastRun.error ||
            scene.hud.lastRun.exitCode !== 0,
        ),
      }
    : null;

  return {
    counts,
    head: scene.hud.head,
    running: scene.hud.running,
    coverageGap: scene.hud.coverageGap,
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
): BoardHeaderViewModel {
  const hud = buildHudViewModel(scene, lens, timestampOptions);

  const rootSegment = (isCurrent: boolean, intent: BoardIntent | null): BoardBreadcrumbSegment => ({
    kind: "root",
    role: "root",
    text: "Board",
    title: "Board",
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
    return {
      breadcrumbLineCount: 1,
      rowCount: 2,
      heightPx: BOARD_HEADER_HEIGHT_PX,
      breadcrumbs: [
        rootSegment(false, branchToMap),
        {
          kind: "branch",
          role: "current",
          text: branch.name,
          title: branch.name,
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
    return {
      breadcrumbLineCount: 1,
      rowCount: 2,
      heightPx: BOARD_HEADER_HEIGHT_PX,
      breadcrumbs: [
        rootSegment(false, zoomToMapIntent),
        {
          kind: "branch",
          role: "middle",
          text: feature.branch.text,
          title: feature.branch.text,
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

  return {
    breadcrumbLineCount: 1,
    rowCount: 2,
    heightPx: BOARD_HEADER_HEIGHT_PX,
    breadcrumbs: [
      rootSegment(false, zoomToMapIntent),
      {
        kind: "branch",
        role: "middle",
        text: feature.branch.text,
        title: feature.branch.text,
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
): TrunkNodeViewModel {
  const label = projectName?.trim() || "Board";
  const node = scene.map.trunkNode;
  const selectIntent =
    node.intents.find(
      (intent): intent is BoardIntentOf<"zoom_to_map"> => intent.code === "zoom_to_map",
    ) ?? null;
  const controls: TrunkNodeControl[] = [];
  if (selectIntent) controls.push({ role: "select", intent: selectIntent });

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
    ariaLabel: `${label} — ${node.status.text}`,
  };
}

export function buildBranchNodeViewModels(
  scene: BoardScene,
  lens: BoardLens,
): readonly BranchNodeViewModel[] {
  const railNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  const branchesWithEdges = new Set(
    scene.map.edges
      .filter(edge => edge.kind === "branch_feature")
      .map(edge => edge.branchId),
  );
  return scene.map.branches.map(branch => {
    const fullName = railNames.get(branch.branchId) ?? branch.name;
    const selectIntent =
      branch.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "zoom_to_branch" }> =>
          intent.code === "zoom_to_branch",
      ) ?? null;
    const controls: BranchNodeControl[] = [];
    if (selectIntent) controls.push({ role: "select", intent: selectIntent });
    return {
      branchId: branch.branchId,
      name: branch.name,
      fullName,
      statusLine: branch.statusLine,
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
      ariaLabel: `${fullName} — ${branch.statusLine} (${branch.status.text})`,
    };
  });
}

export function buildFeatureNodeViewModels(
  scene: BoardScene,
  lens: BoardLens,
): readonly FeatureNodeViewModel[] {
  const railTitles = new Map(scene.rail.features.map(feature => [feature.featureId, feature.title]));
  return scene.map.features.map(feature => {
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
          accessibleLabel: feature.status.text,
        },
      },
    ];
    if (feature.signal) {
      visibleLines.push({ line: 2, kind: "signal", signal: feature.signal });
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
      const meta = resolveSampleMetadata(scene, feature.featureId, sample.sampleId);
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
        primaryReason,
        detailLine,
        status: {
          token: sample.status,
          visual: getStatusVisual(sample.status.code),
        },
        dotVisual: meta!.status.dotVisual,
        rawSalience: sample.salience,
        effectiveSalience: resolveSalience(sample.salience, lens),
        selectIntent: sampleSelectIntent,
        controls: sampleControls,
        ariaLabel: meta?.ariaLabel ?? `${text} — ${sample.status.text}`,
      };
    });

    const fullTitle = railTitles.get(feature.featureId) ?? feature.name;
    const ariaLabel = feature.signal
      ? `${fullTitle} — ${feature.status.text} — ${feature.signal.text}`
      : `${fullTitle} — ${feature.status.text}`;

    return {
      featureId: feature.featureId,
      branchId: feature.branchId,
      place: feature.place,
      name: feature.name,
      fullTitle,
      sampleCount: feature.sampleCount,
      hasOutgoingTwig: feature.twigs.length > 0,
      rawSalience: feature.salience,
      effectiveSalience: resolveSalience(feature.salience, lens),
      visibleLines,
      signal: feature.signal,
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
): L0RailViewModel {
  return {
    level: "L0",
    title: scene.rail.titles.attention,
    attention: scene.rail.attention,
    empty: scene.rail.empty
      ? {
          text: scene.rail.empty.text,
          lastRunLine: scene.hud.lastRun
            ? formatSceneLastRunText(
                scene.rail.empty.lastRunLine,
                scene.hud.lastRun.startedAt,
                timestampOptions,
              )
            : scene.rail.empty.lastRunLine,
        }
      : null,
  };
}

export function buildBranchRailViewModel(
  scene: BoardScene,
  branchId: string,
): BranchRailViewModel | null {
  const branch = scene.rail.branches.find(entry => entry.branchId === branchId);
  if (!branch) return null;

  const summary = branch.summary?.trim()
    ? branch.summary.trim().replace(/\s+/gu, " ")
    : null;
  const placeByFeature = new Map(
    scene.map.features.map(feature => [feature.featureId, feature.place] as const),
  );
  const leaves: BranchRailLeafViewModel[] = branch.leaves
    .map((leaf, index) => ({
      leaf,
      index,
      place: placeByFeature.get(leaf.featureId) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.place - b.place || a.index - b.index)
    .map(({ leaf, place }) => ({
      featureId: leaf.featureId,
      name: leaf.name,
      place,
      status: { token: leaf.status, visual: getStatusVisual(leaf.status.code) },
      line: leaf.line,
      intent: leaf.intent,
    }));

  const backIntent = branch.intents.find(intent => intent.code === "zoom_to_map") ?? null;
  const zoomOutIntent = branch.intents.find(intent => intent.code === "zoom_out") ?? null;

  return {
    level: "branch",
    branchId: branch.branchId,
    name: branch.name,
    summary,
    statusLine: branch.statusLine,
    status: { token: branch.status, visual: getStatusVisual(branch.status.code) },
    leaves,
    backIntent,
    zoomOutIntent,
  };
}

function formatL1Action(intent: BoardIntent, running: boolean): L1ActionControl {
  switch (intent.code) {
    case "ask_agent":
      return { label: "Ask an agent", tone: "primary", intent };
    case "run_tests":
      return { label: running ? "Running tests…" : "Run tests", tone: "subtle", intent };
    default:
      return { label: intent.code, tone: "subtle", intent };
  }
}

export function buildL1RailViewModel(
  scene: BoardScene,
  featureId: string,
): L1RailViewModel | null {
  const feature = scene.rail.features.find(entry => entry.featureId === featureId);
  if (!feature) return null;

  const backIntent = feature.intents.find(intent => intent.code === "zoom_to_map") ?? null;
  const zoomOutIntent = feature.intents.find(intent => intent.code === "zoom_out") ?? null;
  const actionControls = feature.intents
    .filter(intent => intent.code !== "zoom_out" && intent.code !== "zoom_to_map")
    .map(intent => formatL1Action(intent, scene.hud.running));

  const summary = feature.summary?.trim()
    ? feature.summary.trim().replace(/\s+/gu, " ")
    : null;

  const sampleCounts: L1SampleCountItem[] = (
    ["failed", "stale", "untested", "passed_unfalsified"] as const
  )
    .filter(code => feature.sampleCounts[code] > 0)
    .map(code => ({
      code,
      count: feature.sampleCounts[code],
      visual: getStatusVisual(code),
    }));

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

  return {
    level: "L1",
    featureId: feature.featureId,
    titles: scene.rail.titles,
    header: {
      title: feature.title,
      branch: feature.branch,
      summary,
      status: { token: feature.status, visual: getStatusVisual(feature.status.code) },
      sampleCounts,
      sampleCountTotals: feature.sampleCounts,
      primaryReason: feature.primaryReason,
      statusSentence: feature.statusSentence,
      backIntent,
      zoomOutIntent,
      actionControls,
    },
    sinceLastSeen,
    workingNow: feature.workingNow,
    relations: feature.relations,
    behaviours: {
      count: feature.behaviours.count,
      visibleCount: feature.behaviours.visibleCount,
      items: feature.behaviours.items.map(item => ({
        id: item.id,
        text: item.text,
        layer: getLayerVisual(item.layer),
      })),
    },
    samples: {
      count: feature.samples.count,
      visibleCount: feature.samples.visibleCount,
      items: feature.samples.items.map(sample => ({
        id: sample.id,
        text: sample.text,
        ...(sample.input !== undefined && { input: sample.input }),
        ...(sample.output !== undefined && { output: sample.output }),
        layer: getLayerVisual(sample.layer),
        status: { token: sample.status, visual: getStatusVisual(sample.status.code) },
        reasons: sample.reasons,
        summary: sample.summary ?? sample.reasons[0]?.text ?? null,
        intent:
          sample.intents.find(
            (intent): intent is Extract<BoardIntent, { code: "zoom_to_sample" }> =>
              intent.code === "zoom_to_sample",
          ) ?? null,
      })),
    },
    paths: feature.paths,
  };
}

export function describeL2FailureKind(
  failureKind: TestResultFailureKind | null | undefined,
): L2FailureKindMeta | null {
  if (failureKind === "error") {
    return {
      kind: "error",
      label: "Error (did not reach assertion)",
      description: "Error — the test threw an error and did not reach its assertion.",
    };
  }
  if (failureKind === "assertion") {
    return {
      kind: "assertion",
      label: "Assertion failure",
      description: "Assertion failure — the test reached its assertion and failed.",
    };
  }
  return null;
}

export function formatL2HistoryResultText(result: BoardSampleSceneHistoryResult): string {
  if (result.code !== "failed") return result.text;
  if (result.failureKind === "error") {
    return "error (did not reach assertion)";
  }
  if (result.failureKind === "assertion") {
    return "assertion failure";
  }
  return result.text;
}

/**
 * Parses a BoardSampleScene payload via the protocol schema and preserves optional M9.1
 * `failureKind` fields on failed samples and failed history entries (until `boardSampleSceneSchema`
 * carries them directly in `@ygg/protocol`).
 */
export function parseBoardSampleScenePayload(
  raw: unknown,
): BoardSampleSceneWithFailureKind | null {
  const parsed = boardSampleSceneSchema.safeParse(raw);
  if (!parsed.success) return null;

  const sample = parsed.data;
  const rawObj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
  const parsedTopFailureKind =
    sample.status.code === "failed" && rawObj && "failureKind" in rawObj
      ? testResultFailureKindSchema.safeParse(rawObj.failureKind)
      : null;
  const topFailureKind = parsedTopFailureKind?.success ? parsedTopFailureKind.data : undefined;

  const rawHistory = rawObj && Array.isArray(rawObj.history) ? rawObj.history : [];
  const history = sample.history.map((entry, idx) => {
    const rawEntry = rawHistory[idx];
    const rawResult =
      typeof rawEntry === "object" && rawEntry !== null && "result" in rawEntry
        ? (rawEntry as { result?: unknown }).result
        : null;
    const parsedEntryKind =
      entry.result.code === "failed" &&
      typeof rawResult === "object" &&
      rawResult !== null &&
      "failureKind" in rawResult
        ? testResultFailureKindSchema.safeParse((rawResult as { failureKind?: unknown }).failureKind)
        : null;
    const failureKind = parsedEntryKind?.success ? parsedEntryKind.data : undefined;
    return {
      ...entry,
      result: {
        ...entry.result,
        ...(failureKind !== undefined ? { failureKind } : {}),
      },
    };
  });

  return {
    ...sample,
    ...(topFailureKind !== undefined ? { failureKind: topFailureKind } : {}),
    history,
  };
}

export function buildL2RailViewModel(
  sample: BoardSampleSceneWithFailureKind,
  scene: BoardScene | null = null,
  timestampOptions?: FormatBoardTimestampOptions,
): L2RailViewModel {
  const featureTitle =
    scene?.rail.features.find(feature => feature.featureId === sample.featureId)?.title ??
    sample.featureId;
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
          text: rawSource.text,
        };

  const failureKind =
    sample.status.code === "failed" ? describeL2FailureKind(sample.failureKind) : null;

  return {
    level: "L2",
    featureId: sample.featureId,
    sampleId: sample.id,
    featureTitle,
    text: sample.text,
    ...(sample.input !== undefined && { input: sample.input }),
    ...(sample.output !== undefined && { output: sample.output }),
    layer: getLayerVisual(sample.layer),
    boundBy: sample.boundBy,
    status: { token: sample.status, visual: getStatusVisual(sample.status.code) },
    reasons: sample.reasons,
    failureKind,
    failureMessage: sample.failureMessage,
    source,
    history: sample.history.map(entry => {
      const entryFailureKind =
        entry.result.code === "failed" ? entry.result.failureKind : undefined;
      return {
        commit: entry.commit,
        startedAt: entry.startedAt,
        startedAtLabel: formatBoardTimestamp(entry.startedAt, timestampOptions),
        result: {
          code: entry.result.code,
          text: formatL2HistoryResultText(entry.result),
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

export function buildRailViewModel(
  scene: BoardScene,
  nav: BoardSceneNavState,
  sampleScene: BoardSampleSceneWithFailureKind | null = null,
  timestampOptions?: FormatBoardTimestampOptions,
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
    return buildL2RailViewModel(sampleScene, scene, timestampOptions);
  }
  return null;
}

/**
 * Builds one column per branch listing occupied places, retained gaps, and the next place (§3.2 & §7).
 */
export function buildMoveSlotOptions(scene: BoardScene, featureId: string): MoveSlotGrid {
  const branchNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  const columns: MoveBranchColumn[] = [];
  const options: MovePlaceOption[] = [];

  scene.map.branches.forEach(({ branchId, name }, colIndex) => {
    const branchName = branchNames.get(branchId) ?? name;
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

      const label = isCurrent
        ? `Current · ${occupant!.name}`
        : occupant
          ? `Swap with ${occupant.name}`
          : kind === "next"
            ? "Next place"
            : "Empty space";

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

  const featureTitle =
    scene.map.features.find(feature => feature.featureId === featureId)?.name ?? featureId;

  return {
    featureTitle,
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

export type BoardIntentApi = {
  runBoardTests(projectId: string): Promise<{ status: "started" | "already_running"; runId: string }>;
  markBoardSeen(projectId: string, payload: MarkBoardSeenRequest): Promise<void>;
  draftBoard(projectId: string, profileId: string): Promise<{ sessionId: string }>;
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
  openDraftDialog: () => void;
  onDraftStarted: (sessionId: string) => void;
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
      if (intent.params.profileId) {
        try {
          const { sessionId } = await context.api.draftBoard(
            context.projectId,
            intent.params.profileId,
          );
          context.onDraftStarted(sessionId);
          return { ok: true };
        } catch (error) {
          const message = error instanceof Error ? error.message : "Failed to start board draft";
          context.onError(message);
          return { ok: false, error: message };
        }
      }
      context.openDraftDialog();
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

export function collectAllSceneIntents(
  scene: BoardScene,
  sampleScene?: BoardSampleScene | null,
): readonly BoardIntent[] {
  const intents: BoardIntent[] = [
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
  if (sampleScene) {
    intents.push(...sampleScene.intents);
  }
  return intents;
}

export function collectRenderedControlIntents(
  scene: BoardScene,
  nav: BoardSceneNavState,
  lens: BoardLens,
  sampleScene?: BoardSampleScene | null,
  projectName?: string | null,
): readonly BoardIntent[] {
  const header = buildBoardHeaderViewModel(scene, nav, lens, sampleScene);
  const hud = header.hud;
  const trunkNode = buildTrunkNodeViewModel(scene, lens, projectName);
  const branches = buildBranchNodeViewModels(scene, lens);
  const features = buildFeatureNodeViewModels(scene, lens);
  const rail = buildRailViewModel(scene, nav, sampleScene);

  const intents: BoardIntent[] = [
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
    for (const item of rail.attention) {
      intents.push(item.intent);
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
  }

  return intents;
}
