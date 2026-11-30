import { GRAPH_COLS, type GraphPlaces } from "./board.js";
import { compareGraphIds } from "./board-graph-places.js";

export const GRAPH_CELL_W = 6;
export const GRAPH_CELL_H = 3;
export const GRAPH_NODE_W = 4.6;
export const GRAPH_NODE_H = 1.5;

type Point = { x: number; y: number };
type Edge = { from: string; to: string };
type Slot = { edge: Edge; value: number };
type AxisSlots = Map<number, Slot[]>;

export function compareGraphEdges(a: Edge, b: Edge): number {
  return compareGraphIds(a.from, b.from) || compareGraphIds(a.to, b.to);
}

export function routeGraphEdges<T extends Edge>(places: GraphPlaces, edges: readonly T[]): (T & { points: Point[] })[] {
  const verticalPorts: AxisSlots = new Map();
  const sidePorts: AxisSlots = new Map();
  const columnLanes: AxisSlots = new Map();
  const rowLanes: AxisSlots = new Map();

  function claim(groups: AxisSlots, key: number, edge: Edge): Slot {
    const slot = { edge, value: 0 };
    const group = groups.get(key) ?? [];
    group.push(slot);
    groups.set(key, group);
    return slot;
  }

  const cellKey = (col: number, row: number) => row * GRAPH_COLS + col;
  const ordered = [...edges].sort(compareGraphEdges);
  const pointPlans = ordered.map(edge => {
    const a = places[edge.from], b = places[edge.to];
    const ay = a.row * GRAPH_CELL_H, by = b.row * GRAPH_CELL_H;
    if (a.col === b.col && Math.abs(a.row - b.row) === 1) {
      const x = claim(verticalPorts, cellKey(a.col, Math.min(a.row, b.row)), edge);
      const down = a.row < b.row;
      return () => [{ x: x.value, y: down ? ay + GRAPH_NODE_H : ay },
        { x: x.value, y: down ? by : by + GRAPH_NODE_H }];
    }

    const sameColumn = a.col === b.col;
    const aRight = sameColumn || a.col < b.col;
    const bRight = sameColumn || !aRight;
    const aGutter = a.col - Number(!aRight), bGutter = b.col - Number(!bRight);
    const aPort = claim(sidePorts, cellKey(aGutter, a.row), edge);
    const bPort = aGutter === bGutter && a.row === b.row ? aPort
      : claim(sidePorts, cellKey(bGutter, b.row), edge);
    const aSide = a.col * GRAPH_CELL_W + (aRight ? GRAPH_NODE_W : 0);
    const bSide = b.col * GRAPH_CELL_W + (bRight ? GRAPH_NODE_W : 0);
    const start = () => ({ x: aSide, y: aPort.value });
    const end = () => ({ x: bSide, y: bPort.value });
    if (aPort === bPort) return () => [start(), end()];

    const x1 = claim(columnLanes, aGutter, edge);
    if (aGutter === bGutter) {
      return () => [start(), { x: x1.value, y: aPort.value }, { x: x1.value, y: bPort.value }, end()];
    }

    const x2 = claim(columnLanes, bGutter, edge);
    const y = claim(rowLanes, a.row - Number(b.row < a.row), edge);
    return () => [start(), { x: x1.value, y: aPort.value }, { x: x1.value, y: y.value },
      { x: x2.value, y: y.value }, { x: x2.value, y: bPort.value }, end()];
  });

  const compareCells = (a: string, b: string) => places[a].row - places[b].row || places[a].col - places[b].col;
  function assign(groups: AxisSlots, centre: (key: number) => number, span: number) {
    for (const [key, slots] of groups) {
      slots.sort(({ edge: a }, { edge: b }) =>
        compareCells(a.from, b.from) || compareCells(a.to, b.to) || compareGraphEdges(a, b));
      slots.forEach((slot, index) => {
        slot.value = centre(key) + ((index + 0.5) / slots.length - 0.5) * 0.7 * span;
      });
    }
  }
  assign(verticalPorts, key => (key % GRAPH_COLS) * GRAPH_CELL_W + GRAPH_NODE_W / 2, GRAPH_NODE_W);
  assign(sidePorts, key => Math.floor(key / GRAPH_COLS) * GRAPH_CELL_H + GRAPH_NODE_H / 2, GRAPH_NODE_H);
  assign(columnLanes, col => col * GRAPH_CELL_W + (GRAPH_NODE_W + GRAPH_CELL_W) / 2, GRAPH_CELL_W - GRAPH_NODE_W);
  assign(rowLanes, row => row * GRAPH_CELL_H + (GRAPH_NODE_H + GRAPH_CELL_H) / 2, GRAPH_CELL_H - GRAPH_NODE_H);

  return ordered.map((edge, index) => ({ ...edge, points: pointPlans[index]() }));
}
