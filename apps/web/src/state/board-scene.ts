import type {
  BoardIntent,
  BoardPosition,
  BoardSampleScene,
  BoardScene,
  Layer,
  MarkBoardSeenRequest,
  SampleStatus,
} from "@ygg/protocol";

export type BoardLevel = "L0" | "branch" | "L1" | "L2";
export type BoardLens = "all" | "attention";
export type BoardSlot = BoardPosition;

export const BOARD_RAIL_WIDTH_PX = 380;
export const BOARD_MAP_PADDING_PX = 16;
export const BOARD_TRUNK_BAR_WIDTH_PX = 14;
export const BOARD_TRUNK_BAR_GAP_PX = 10;
export const BOARD_BRANCH_CONNECTOR_WIDTH_PX = 16;
export const BOARD_BRANCH_INSET_Y_PX = 4;
export const BOARD_LEAF_GUTTER_X_PX = 6;
export const BOARD_LEAF_GUTTER_Y_PX = 8;
export const BOARD_CARD_GUTTER_PX = BOARD_LEAF_GUTTER_X_PX;
export const BOARD_MAX_PX_PER_GU = 48;
export const BOARD_MAP_CHROME_X_PX =
  BOARD_MAP_PADDING_PX * 2 +
  BOARD_TRUNK_BAR_WIDTH_PX +
  BOARD_TRUNK_BAR_GAP_PX +
  BOARD_BRANCH_CONNECTOR_WIDTH_PX;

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

export type PositionedBranch = {
  branchId: string;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
  connector: {
    left: number;
    top: number;
    width: number;
    height: number;
    rowCenterOffsets: readonly number[];
  };
};

export type BoardTrunkBar = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type BoardRowDivider = {
  branchId: string;
  left: number;
  top: number;
  width: number;
};

export type PositionedCard = {
  featureId: string;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
  slot: BoardSlot;
};

export type PositionedFreeSlot = {
  slot: BoardSlot;
  guRect: BoardGuRect;
  pxRect: BoardPxRect;
};

export type BoardSceneLayout = {
  areas: BoardAreasLayout;
  pxPerGu: number;
  canvas: { widthPx: number; heightPx: number };
  trunkBar: BoardTrunkBar | null;
  dividers: readonly BoardRowDivider[];
  branches: readonly PositionedBranch[];
  cards: readonly PositionedCard[];
  leaves: readonly PositionedCard[];
  freeSlots: readonly PositionedFreeSlot[];
  freePlaces: readonly PositionedFreeSlot[];
};

export type SceneStatusCode = SampleStatus | "passed_verified";

export type StatusVisual = {
  code: SceneStatusCode;
  tone: "danger" | "positive" | "warning" | "neutral";
  symbol: "cross" | "hollow-tick" | "clock" | "hollow-circle" | "solid-tick";
  filled: boolean;
  borderStyle: "solid" | "dashed";
};

export type LayerVisual = {
  code: Layer;
  visibleLabel: string | null;
  railStyle: "none" | "solid" | "dotted" | "dashed" | "strong";
};

export type SalienceCode = BoardScene["map"]["leaves"][number]["salience"];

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

export type TrunkViewModel = {
  projectName: string | null;
  sentence: string;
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
  status: {
    token: { code: SceneStatusCode; text: string };
    visual: StatusVisual;
  };
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  selectIntent: Extract<BoardIntent, { code: "zoom_to_branch" }> | null;
  controls: readonly BranchNodeControl[];
};

export type CardVisibleLine =
  | {
      line: 1;
      kind: "title_status";
      title: string;
      status: {
        token: { code: SceneStatusCode; text: string };
        visual: StatusVisual;
        display: "symbol_only";
        visibleText: null;
        accessibleLabel: string;
      };
    }
  | { line: 2; kind: "signal"; signal: NonNullable<BoardScene["map"]["leaves"][number]["signal"]> };

export type CardControl = {
  role: "select" | "move";
  intent: BoardIntent;
};

export type CardViewModel = {
  featureId: string;
  title: string;
  rawSalience: SalienceCode;
  effectiveSalience: SalienceCode;
  visibleLines: readonly CardVisibleLine[];
  selectIntent: Extract<BoardIntent, { code: "zoom_to_feature" }> | null;
  moveIntent: Extract<BoardIntent, { code: "move_feature" }> | null;
  controls: readonly CardControl[];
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

export type L2HistoryEntryViewModel = {
  commit: string;
  startedAt: string;
  startedAtLabel: string;
  result: { code: "passed" | "failed" | "skipped"; text: string };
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
  failureMessage: string | null;
  source: L2SourceViewModel;
  history: readonly L2HistoryEntryViewModel[];
  backIntent: BoardIntent | null;
  zoomOutIntent: BoardIntent | null;
  askAgentIntent: BoardIntent | null;
};

export type RailViewModel = L0RailViewModel | BranchRailViewModel | L1RailViewModel | L2RailViewModel;

export type MoveSlotOption = {
  slot: BoardSlot;
  branchName: string;
  gridRow: number;
  gridCol: number;
  kind: "current" | "occupied" | "free" | "unavailable";
  featureId: string | null;
  label: string;
  disabled: boolean;
};

export type MoveSlotBranchGroup = {
  branchId: string;
  branchName: string;
  startIndex: number;
  count: number;
};

export type MoveSlotGrid = {
  rows: number;
  cols: number;
  featureTitle: string;
  branches: readonly MoveSlotBranchGroup[];
  options: readonly MoveSlotOption[];
};

const STATUS_VISUALS: Readonly<Record<SceneStatusCode, StatusVisual>> = {
  failed: {
    code: "failed",
    tone: "danger",
    symbol: "cross",
    filled: false,
    borderStyle: "solid",
  },
  passed_unfalsified: {
    code: "passed_unfalsified",
    tone: "positive",
    symbol: "hollow-tick",
    filled: false,
    borderStyle: "dashed",
  },
  stale: {
    code: "stale",
    tone: "warning",
    symbol: "clock",
    filled: false,
    borderStyle: "solid",
  },
  untested: {
    code: "untested",
    tone: "neutral",
    symbol: "hollow-circle",
    filled: false,
    borderStyle: "solid",
  },
  passed_verified: {
    code: "passed_verified",
    tone: "positive",
    symbol: "solid-tick",
    filled: true,
    borderStyle: "solid",
  },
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
 * Both header height and rail width stay constant across L0, L1, and L2.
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

/**
 * Projects a BoardScene's gu map coordinates into pixel rectangles.
 * Scale and positions depend solely on `containerWidthPx`, `options.mapClientWidthPx`,
 * and `scene.map.bounds`, never on `level` (L0/branch/L1/L2) or `lens` (all/attention).
 */
export function layoutBoardScene(
  scene: BoardScene,
  containerWidthPx: number,
  level: BoardLevel,
  _lens: BoardLens = "all",
  options: LayoutBoardSceneOptions = {},
): BoardSceneLayout {
  const areas = computeBoardAreas(containerWidthPx, level, options);
  const innerWidth = Math.max(1, areas.mapArea.clientWidth - BOARD_MAP_CHROME_X_PX);
  const boundsW = Math.max(1, scene.map.bounds.w);
  const pxPerGu = Math.min(BOARD_MAX_PX_PER_GU, Math.max(1, innerWidth / boundsW));
  const rawCanvasWidth = BOARD_MAP_CHROME_X_PX + scene.map.bounds.w * pxPerGu;
  const canvasWidthPx =
    areas.mapArea.clientWidth > 0 && innerWidth >= boundsW
      ? Math.min(areas.mapArea.clientWidth, Math.floor(rawCanvasWidth))
      : Math.ceil(rawCanvasWidth);

  const treeOriginX =
    BOARD_MAP_PADDING_PX + BOARD_TRUNK_BAR_WIDTH_PX + BOARD_TRUNK_BAR_GAP_PX;

  const toBranchPxRect = (rect: BoardGuRect): BoardPxRect => ({
    left: treeOriginX + (rect.x - scene.map.bounds.x) * pxPerGu,
    top:
      BOARD_MAP_PADDING_PX +
      (rect.y - scene.map.bounds.y) * pxPerGu +
      BOARD_BRANCH_INSET_Y_PX,
    width: Math.max(0, rect.w * pxPerGu),
    height: Math.max(0, rect.h * pxPerGu - BOARD_BRANCH_INSET_Y_PX * 2),
  });

  const toLeafPxRect = (rect: BoardGuRect): BoardPxRect => ({
    left:
      treeOriginX +
      (rect.x - scene.map.bounds.x) * pxPerGu +
      BOARD_BRANCH_CONNECTOR_WIDTH_PX +
      BOARD_LEAF_GUTTER_X_PX / 2,
    top:
      BOARD_MAP_PADDING_PX +
      (rect.y - scene.map.bounds.y) * pxPerGu +
      BOARD_LEAF_GUTTER_Y_PX / 2,
    width: Math.max(0, rect.w * pxPerGu - BOARD_LEAF_GUTTER_X_PX),
    height: Math.max(0, rect.h * pxPerGu - BOARD_LEAF_GUTTER_Y_PX),
  });

  const branches: PositionedBranch[] = scene.map.branches.map(branch => {
    const pxRect = toBranchPxRect(branch.rect);
    const rowCount = Math.max(1, Math.round(branch.rect.h / 2));
    const rowCenterOffsets = Array.from(
      { length: rowCount },
      (_, row) => (row + 0.5) * 2 * pxPerGu,
    );
    return {
      branchId: branch.branchId,
      guRect: branch.rect,
      pxRect,
      connector: {
        left: pxRect.left + pxRect.width,
        top: BOARD_MAP_PADDING_PX + (branch.rect.y - scene.map.bounds.y) * pxPerGu,
        width: BOARD_BRANCH_CONNECTOR_WIDTH_PX + BOARD_LEAF_GUTTER_X_PX / 2,
        height: Math.max(0, branch.rect.h * pxPerGu),
        rowCenterOffsets,
      },
    };
  });

  const firstBranch = branches[0];
  const lastBranch = branches.at(-1);
  const trunkBar: BoardTrunkBar | null =
    firstBranch && lastBranch
      ? {
          left: BOARD_MAP_PADDING_PX,
          top: firstBranch.pxRect.top,
          width: BOARD_TRUNK_BAR_WIDTH_PX,
          height: Math.max(
            0,
            lastBranch.pxRect.top + lastBranch.pxRect.height - firstBranch.pxRect.top,
          ),
        }
      : null;

  const dividers: BoardRowDivider[] = scene.map.branches.slice(1).map(branch => ({
    branchId: branch.branchId,
    left: treeOriginX,
    top: BOARD_MAP_PADDING_PX + (branch.rect.y - scene.map.bounds.y) * pxPerGu,
    width: Math.max(0, canvasWidthPx - BOARD_MAP_PADDING_PX - treeOriginX),
  }));

  const leaves: PositionedCard[] = scene.map.leaves.map(card => ({
    featureId: card.featureId,
    guRect: card.rect,
    pxRect: toLeafPxRect(card.rect),
    slot: { branchId: card.branchId, place: card.place },
  }));

  const freePlaces: PositionedFreeSlot[] = scene.map.freePlaces.map(entry => ({
    slot: { branchId: entry.branchId, place: entry.place },
    guRect: entry.rect,
    pxRect: toLeafPxRect(entry.rect),
  }));

  return {
    areas,
    pxPerGu,
    canvas: {
      widthPx: canvasWidthPx,
      heightPx: Math.ceil(BOARD_MAP_PADDING_PX * 2 + scene.map.bounds.h * pxPerGu),
    },
    trunkBar,
    dividers,
    branches,
    cards: leaves,
    leaves,
    freeSlots: freePlaces,
    freePlaces,
  };
}

export function getStatusVisual(code: SceneStatusCode): StatusVisual {
  return STATUS_VISUALS[code];
}

export function getLayerVisual(layer: { code: Layer; text: string | null }): LayerVisual {
  return {
    code: layer.code,
    visibleLabel: layer.text,
    railStyle: LAYER_RAIL_STYLE[layer.code],
  };
}

export function resolveCardSalience(salience: SalienceCode, lens: BoardLens): SalienceCode {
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
  const card =
    nav.level === "L0"
      ? null
      : (scene.map.leaves.find(entry => entry.featureId === nav.featureId) ?? null);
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
    card?.intents.find(intent => intent.code === "zoom_to_feature") ??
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

export function buildTrunkViewModel(
  scene: BoardScene,
  projectName?: string | null,
): TrunkViewModel | null {
  const sentence = scene.map.trunk.trim();
  if (!sentence) return null;
  const trimmedName = projectName?.trim() || null;
  return {
    projectName: trimmedName,
    sentence,
  };
}

export function buildBranchNodeViewModels(
  scene: BoardScene,
  lens: BoardLens,
): readonly BranchNodeViewModel[] {
  const railNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  return scene.map.branches.map(branch => {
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
      fullName: railNames.get(branch.branchId) ?? branch.name,
      statusLine: branch.statusLine,
      status: {
        token: branch.status,
        visual: getStatusVisual(branch.status.code),
      },
      rawSalience: branch.salience,
      effectiveSalience: resolveCardSalience(branch.salience, lens),
      selectIntent,
      controls,
    };
  });
}

export function buildCardViewModels(scene: BoardScene, lens: BoardLens): readonly CardViewModel[] {
  return scene.map.leaves.map(card => {
    const visibleLines: CardVisibleLine[] = [{
      line: 1,
      kind: "title_status",
      title: card.name,
      status: {
        token: card.status,
        visual: getStatusVisual(card.status.code),
        display: "symbol_only",
        visibleText: null,
        accessibleLabel: card.status.text,
      },
    }];
    if (card.signal) visibleLines.push({ line: 2, kind: "signal", signal: card.signal });

    const selectIntent =
      card.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "zoom_to_feature" }> =>
          intent.code === "zoom_to_feature",
      ) ?? null;
    const moveIntent =
      card.intents.find(
        (intent): intent is Extract<BoardIntent, { code: "move_feature" }> =>
          intent.code === "move_feature",
      ) ?? null;

    const controls: CardControl[] = [];
    if (selectIntent) controls.push({ role: "select", intent: selectIntent });
    if (moveIntent) controls.push({ role: "move", intent: moveIntent });

    return {
      featureId: card.featureId,
      title: card.name,
      rawSalience: card.salience,
      effectiveSalience: resolveCardSalience(card.salience, lens),
      visibleLines,
      selectIntent,
      moveIntent,
      controls,
      // No layer labels, coordinates, paths, or test names on L0.
    };
  });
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
    scene.map.leaves.map(leaf => [leaf.featureId, leaf.place] as const),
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

export function buildL2RailViewModel(
  sample: BoardSampleScene,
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
    failureMessage: sample.failureMessage,
    source,
    history: sample.history.map(entry => ({
      commit: entry.commit,
      startedAt: entry.startedAt,
      startedAtLabel: formatBoardTimestamp(entry.startedAt, timestampOptions),
      result: entry.result,
      durationLabel: entry.durationMs === null ? "—" : formatDuration(entry.durationMs),
    })),
    backIntent,
    zoomOutIntent,
    askAgentIntent,
  };
}

export function buildRailViewModel(
  scene: BoardScene,
  nav: BoardSceneNavState,
  sampleScene: BoardSampleScene | null = null,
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

/** Builds a keyboard grid from the tree positions offered by the scene. */
export function buildMoveSlotOptions(scene: BoardScene, featureId: string): MoveSlotGrid {
  const cols = 6;
  const options: MoveSlotOption[] = [];
  const branches: MoveSlotBranchGroup[] = [];
  const branchNames = new Map(scene.rail.branches.map(branch => [branch.branchId, branch.name]));
  let rows = 0;
  for (const { branchId, name } of scene.map.branches) {
    const branchName = branchNames.get(branchId) ?? name;
    const leaves = scene.map.leaves.filter(leaf => leaf.branchId === branchId);
    const free = scene.map.freePlaces.filter(place => place.branchId === branchId);
    const end = Math.max(
      leaves.reduce((max, leaf) => Math.max(max, leaf.place), -1),
      free.reduce((max, place) => Math.max(max, place.place), -1),
    );
    const branchRows = Math.max(1, Math.ceil((end + 1) / cols));
    const occupants = new Map(leaves.map(leaf => [leaf.place, leaf]));
    const startIndex = options.length;
    for (let place = 0; place < branchRows * cols; place++) {
      const occupant = occupants.get(place);
      const current = occupant?.featureId === featureId;
      const kind = current ? "current" : occupant ? "occupied" : place <= end ? "free" : "unavailable";
      const label = current ? `Current · ${occupant?.name}` : occupant ? `Swap with ${occupant.name}`
        : kind === "free" ? "Empty space" : "Unavailable space";
      options.push({
        slot: { branchId, place },
        branchName,
        gridRow: rows + Math.floor(place / cols) + 1,
        gridCol: (place % cols) + 1,
        kind,
        featureId: occupant?.featureId ?? null,
        label,
        disabled: current || kind === "unavailable",
      });
    }
    branches.push({
      branchId,
      branchName,
      startIndex,
      count: branchRows * cols,
    });
    rows += branchRows;
  }
  const featureTitle = scene.map.leaves.find(leaf => leaf.featureId === featureId)?.name ?? featureId;
  return { rows, cols, featureTitle, branches, options };
}

export function findFeatureBranchId(
  scene: BoardScene | null,
  featureId: string,
): string | null {
  if (!scene) return null;
  const leaf = scene.map.leaves.find(entry => entry.featureId === featureId);
  if (leaf) return leaf.branchId;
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

export type BoardIntentMutationResult =
  | { status: "ok"; boardRev: number | null }
  | { status: "conflict"; message: string }
  | { status: "error"; message: string };

export type BoardIntentApi = {
  runBoardTests(projectId: string): Promise<{ status: "started" | "already_running"; runId: string }>;
  markBoardSeen(projectId: string, payload: MarkBoardSeenRequest): Promise<void>;
  draftBoard(projectId: string, profileId: string): Promise<{ sessionId: string }>;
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
  openDraftDialog: () => void;
  onDraftStarted: (sessionId: string) => void;
  openMoveDialog: (featureId: string, expectedRev: number) => void;
  onAskAgent: (promptText: string) => void;
  refetchScene: () => Promise<void>;
  onConflict: (message: string) => void;
  onError: (message: string) => void;
};

export type BoardIntentDispatchResult =
  | { ok: true }
  | { ok: false; disabledReason: string }
  | { ok: false; conflict?: boolean; error: string };

async function finishMutation(
  result: BoardIntentMutationResult,
  context: BoardIntentContext,
): Promise<BoardIntentDispatchResult> {
  if (result.status === "ok") {
    await context.refetchScene();
    return { ok: true };
  }
  if (result.status === "conflict") {
    await context.refetchScene();
    const message = result.message || BOARD_SCENE_CONFLICT_NOTICE;
    context.onConflict(message);
    return { ok: false, conflict: true, error: message };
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
      const leaf = context.scene.map.leaves.find(item => item.featureId === featureId);
      if (leaf?.branchId === branchId && leaf.place === place) {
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
  ];
  for (const branch of scene.map.branches) intents.push(...branch.intents);
  for (const card of scene.map.leaves) {
    intents.push(...card.intents);
  }
  for (const item of scene.rail.attention) {
    intents.push(item.intent);
  }
  for (const branch of scene.rail.branches) {
    intents.push(...branch.intents, ...branch.leaves.map(leaf => leaf.intent));
  }
  for (const feature of scene.rail.features) {
    intents.push(feature.branch.intent, ...feature.intents);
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
): readonly BoardIntent[] {
  const header = buildBoardHeaderViewModel(scene, nav, lens, sampleScene);
  const hud = header.hud;
  const branches = buildBranchNodeViewModels(scene, lens);
  const cards = buildCardViewModels(scene, lens);
  const rail = buildRailViewModel(scene, nav, sampleScene);

  const intents: BoardIntent[] = [
    ...header.breadcrumbs.flatMap(crumb => (crumb.intent ? [crumb.intent] : [])),
    ...hud.lensControls.map(control => control.intent),
    ...hud.actionControls.map(control => control.intent),
  ];

  for (const branch of branches) {
    for (const control of branch.controls) {
      intents.push(control.intent);
    }
  }

  for (const card of cards) {
    for (const control of card.controls) {
      intents.push(control.intent);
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
