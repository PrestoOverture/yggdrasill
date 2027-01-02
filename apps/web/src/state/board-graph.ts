import type { BoardScene, WorkItem } from "@ygg/protocol";
import { getStrings, getUiLocale } from "../i18n/strings.js";
import {
  deriveBoardFeatureWorkStatus,
  deriveBoardNodeMarks,
  doesFeatureMatchBoardFilter,
  featureFilter,
  type BoardFilterKey,
} from "./board-filters.js";
import {
  buildFeatureMarkersViewModel,
  getBoardConcern,
  getSampleDotVisual,
  hasRecordedBoardRun,
  isFeatureNoTest,
  isFeatureNotRunYet,
  localizeBoardSignal,
  localizeBoardStatusText,
  localizeBranchName,
  projectBoardGeometry,
  resolveSalience,
  type BoardLens,
  type BoardPoint,
  type BoardPxRect,
  type BoardSceneNavState,
  type SalienceCode,
} from "./board-scene.js";

type GraphNode = BoardScene["graph"]["nodes"][number];
type GraphEdge = BoardScene["graph"]["edges"][number];

export type GraphInteraction = {
  hoveredFeatureId?: string | null;
  focusedFeatureId?: string | null;
  activeFilter?: BoardFilterKey | null;
  disconnected?: boolean;
  workItemsById?: ReadonlyMap<string, WorkItem>;
};

export function graphEdgeKey(edge: Pick<GraphEdge, "from" | "to">): string {
  return JSON.stringify([edge.from, edge.to]);
}

export function isIncidentTo(edge: GraphEdge, featureId: string): boolean {
  return edge.from === featureId || edge.to === featureId;
}

/** Round only the corners. Keep the scene endpoints and the direction of the last segment. */
export function roundGraphPath(points: readonly BoardPoint[]): string {
  const first = points[0]!;
  let path = `M ${first.x} ${first.y}`;
  for (let index = 1; index < points.length - 1; index++) {
    const before = points[index - 1]!;
    const corner = points[index]!;
    const after = points[index + 1]!;
    const incoming = Math.hypot(before.x - corner.x, before.y - corner.y);
    const outgoing = Math.hypot(after.x - corner.x, after.y - corner.y);
    const radius = Math.min(4, incoming / 2, outgoing / 2);
    if (!radius) {
      path += ` L ${corner.x} ${corner.y}`;
      continue;
    }
    const enterX = corner.x + (before.x - corner.x) * radius / incoming;
    const enterY = corner.y + (before.y - corner.y) * radius / incoming;
    const exitX = corner.x + (after.x - corner.x) * radius / outgoing;
    const exitY = corner.y + (after.y - corner.y) * radius / outgoing;
    path += ` L ${enterX} ${enterY} Q ${corner.x} ${corner.y} ${exitX} ${exitY}`;
  }
  const last = points.at(-1)!;
  return `${path} L ${last.x} ${last.y}`;
}

export function layoutBoardGraph(graph: BoardScene["graph"], mapClientWidthPx: number) {
  const { canvas, pxPerGu, toPxPoint, toPxRect } = projectBoardGeometry(graph.bounds, mapClientWidthPx);
  return {
    canvas,
    pxPerGu,
    nodes: graph.nodes.map(node => ({ ...node, pxRect: toPxRect(node.rect) })),
    edges: graph.edges.map(edge => {
      const pxPoints = edge.points.map(toPxPoint);
      return { ...edge, key: graphEdgeKey(edge), pxPoints, path: roundGraphPath(pxPoints) };
    }),
  };
}

export function buildGraphViewModel(
  scene: BoardScene,
  nav: BoardSceneNavState,
  lens: BoardLens,
  interaction: GraphInteraction = {},
) {
  const selectedId = nav.level === "L1" || nav.level === "L2" ? nav.featureId : null;
  const active = new Set([interaction.hoveredFeatureId, interaction.focusedFeatureId, selectedId]);
  const focus = interaction.hoveredFeatureId ?? interaction.focusedFeatureId ?? selectedId;
  const neighbours = new Set<string>();
  if (focus) {
    for (const edge of scene.graph.edges) {
      if (edge.from === focus) neighbours.add(edge.to);
      if (edge.to === focus) neighbours.add(edge.from);
    }
  }

  const uiLocale = getUiLocale();
  const hasRun = hasRecordedBoardRun(scene);
  const features = new Map(scene.map.features.map(feature => [feature.featureId, feature]));
  const railFeatures = new Map(scene.rail.features.map(feature => [feature.featureId, feature]));
  const titles = new Map(scene.rail.features.map(feature => [feature.featureId, feature.title]));
  const boardStrings = getStrings(uiLocale);
  const nodes = scene.graph.nodes.map(node => {
    const feature = features.get(node.featureId)!;
    const railFeature = railFeatures.get(node.featureId);
    const title = titles.get(node.featureId) ?? feature.name;
    const related = neighbours.has(node.featureId);
    const concern = getBoardConcern(scene.rail.attention, node.featureId, node.concern);
    const markers = buildFeatureMarkersViewModel(node.markers, uiLocale);
    const workStatus = deriveBoardFeatureWorkStatus(
      scene,
      node.featureId,
      Boolean(interaction.disconnected),
      interaction.workItemsById,
    );
    const rawLocalizedSignal = localizeBoardSignal(feature.signal, uiLocale);
    const localizedSignal =
      rawLocalizedSignal?.code === "active" && !workStatus.isWorking
        ? null
        : rawLocalizedSignal;
    const dotVisual = getSampleDotVisual(feature.status.code);
    const localizedStatusText = isFeatureNotRunYet(railFeature, hasRun)
      ? boardStrings.boardStatus.notRunYet
      : isFeatureNoTest(railFeature, hasRun)
        ? boardStrings.boardStatus.noTest
        : localizeBoardStatusText(feature.status.code, uiLocale);
    const nodeMarks = deriveBoardNodeMarks({
      status: {
        code: feature.status.code,
        text: localizedStatusText,
        dotVisual,
      },
      concern,
      workStatus,
      markers,
      showSamples: false,
      strings: boardStrings,
    });
    const activeFilter = featureFilter(interaction.activeFilter);
    const filterDimmed =
      activeFilter !== null &&
      !doesFeatureMatchBoardFilter(scene, node.featureId, activeFilter);
    const rawSalience: SalienceCode =
      feature.salience === "active" && !workStatus.isWorking ? "normal" : feature.salience;
    let salience = resolveSalience(rawSalience, lens);
    if (lens === "attention" && (node.checkNext || concern?.emphasized) && salience === "quiet") {
      salience = "normal";
    }
    if (nav.level === "branch" ? feature.branchId !== nav.branchId : focus && focus !== node.featureId && !related) {
      salience = "quiet";
    }
    return {
      featureId: node.featureId,
      title,
      name: feature.name,
      status: feature.status,
      dotVisual,
      signal: localizedSignal,
      concern,
      ...(markers ? { markers } : {}),
      workStatus,
      nodeMarks,
      filterDimmed,
      branchName: localizeBranchName(feature.branchId, node.branchName, uiLocale),
      salience,
      selected: selectedId === node.featureId,
      related,
      intent: feature.intents.find(intent => intent.code === "zoom_to_feature"),
    };
  });

  const edges = scene.graph.edges.flatMap(edge => {
    const direct = active.has(edge.from) || active.has(edge.to);
    const toCheck = lens === "attention" && edge.checkNext;
    if (!edge.overview && !direct && !toCheck) return [];
    const prominent = focus !== null && isIncidentTo(edge, focus);
    const lensQuiet = lens === "attention" && !edge.checkNext;
    const salience: SalienceCode = lensQuiet || (focus !== null && !prominent) ? "quiet" : "normal";
    return [{
      key: graphEdgeKey(edge),
      salience,
      prominent,
      label: `${features.get(edge.from)!.name} → ${features.get(edge.to)!.name}`,
    }];
  });

  return { nodes, edges };
}

export type GraphNavigationKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End";

function compareRowMajor(a: GraphNode, b: GraphNode): number {
  return a.cell.row - b.cell.row || a.cell.col - b.cell.col;
}

export function getGraphNodeTabIndex(featureId: string, rovingId: string | null, edgeFocused: boolean): 0 | -1 {
  return !edgeFocused && featureId === rovingId ? 0 : -1;
}

export function moveGraphFocus(
  nodes: readonly GraphNode[],
  currentId: string | null,
  key: GraphNavigationKey,
): string | null {
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  const ordered = [...nodes].sort(vertical
    ? (a, b) => a.cell.col - b.cell.col || a.cell.row - b.cell.row
    : compareRowMajor);
  if (key === "End") return ordered.at(-1)?.featureId ?? null;
  if (key === "Home") return ordered[0]?.featureId ?? null;
  const current = ordered.findIndex(node => node.featureId === currentId);
  if (current === -1) return ordered[0]?.featureId ?? null;
  const step = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return ordered[current + step]?.featureId ?? currentId;
}

type Segment = { left: number; top: number; width: number; height: number };

function segments(points: readonly BoardPoint[]): Segment[] {
  return points.slice(1).map((end, index) => {
    const start = points[index]!;
    return {
      left: Math.min(start.x, end.x),
      top: Math.min(start.y, end.y),
      width: Math.abs(end.x - start.x),
      height: Math.abs(end.y - start.y),
    };
  });
}

function overlaps(a: BoardPxRect, b: BoardPxRect, gap: number): boolean {
  return a.left < b.left + b.width + gap && a.left + a.width > b.left - gap
    && a.top < b.top + b.height + gap && a.top + a.height > b.top - gap;
}

/** Find room beside a route in the visible canvas, leaving the drawing clear. */
export function placeGraphEdgeSentence(
  route: readonly BoardPoint[],
  size: { width: number; height: number },
  viewport: BoardPxRect,
  nodeRects: readonly BoardPxRect[],
  visibleRoutes: readonly (readonly BoardPoint[])[],
  pointer?: BoardPoint,
): BoardPoint | null {
  const gap = 7;
  const right = viewport.left + viewport.width;
  const bottom = viewport.top + viewport.height;
  if (size.width + 2 * gap > viewport.width || size.height + 2 * gap > viewport.height) return null;

  const obstacles = [...nodeRects, ...visibleRoutes.flatMap(segments)]
    .filter(rect => overlaps(rect, viewport, gap));
  let best: { x: number; y: number; distance: number } | null = null;
  for (const segment of segments(route)) {
    const x1 = Math.max(segment.left, viewport.left);
    const x2 = Math.min(segment.left + segment.width, right);
    const y1 = Math.max(segment.top, viewport.top);
    const y2 = Math.min(segment.top + segment.height, bottom);
    if (x1 > x2 || y1 > y2) continue;
    const centerX = pointer ? Math.max(x1, Math.min(pointer.x, x2)) : (x1 + x2) / 2;
    const centerY = pointer ? Math.max(y1, Math.min(pointer.y, y2)) : (y1 + y2) / 2;
    const anchor = pointer ?? { x: centerX, y: centerY };
    for (const offset of [gap, 14, 28, 42, 56, 70, 84, 98]) {
      for (const [x, y] of [
        [centerX - size.width / 2, y1 - offset - size.height],
        [centerX - size.width / 2, y2 + offset],
        [x1 - offset - size.width, centerY - size.height / 2],
        [x2 + offset, centerY - size.height / 2],
      ] as const) {
        const left = Math.max(viewport.left + gap, Math.min(x, right - gap - size.width));
        const top = Math.max(viewport.top + gap, Math.min(y, bottom - gap - size.height));
        const distance = Math.hypot(left + size.width / 2 - anchor.x, top + size.height / 2 - anchor.y);
        if (best && distance >= best.distance) continue;
        if (!obstacles.some(obstacle => overlaps({ left, top, ...size }, obstacle, gap - 1))) {
          best = { x: left, y: top, distance };
        }
      }
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

export function buildRelationGroups<T>(
  rail: Pick<BoardScene["rail"], "titles">,
  relations: Record<"checkNext" | "dependsOn", { count: number; visibleCount: number; items: readonly T[] }>,
) {
  return (["checkNext", "dependsOn"] as const).flatMap(key => {
    const { items, count, visibleCount } = relations[key];
    return count ? [{
      key,
      title: rail.titles[key],
      visible: items.slice(0, visibleCount),
      collapsed: items.slice(visibleCount),
    }] : [];
  });
}
