import {
  GRAPH_COLS, MAX_GRAPH_ROWS, UNSORTED_BRANCH_ID, placeBoardFeatures, validBoardRelations,
  type Board, type GraphCell, type GraphPlaces,
} from "./board.js";

type GraphBoard = Pick<Board, "branches" | "features" | "relations" | "graphPlaces">;

export function compareGraphIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const cellAt = (index: number): GraphCell => ({ col: index % GRAPH_COLS, row: Math.floor(index / GRAPH_COLS) });
const indexOf = ({ col, row }: GraphCell) => row * GRAPH_COLS + col;
const distance = (a: GraphCell, b: GraphCell) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);

function treeOrder({ branches, features }: GraphBoard) {
  const branchIndex = new Map(branches?.map(({ id }, index) => [id, index]));
  branchIndex.set(UNSORTED_BRANCH_ID, branches?.length ?? 0);
  return placeBoardFeatures(features, branches).sort((a, b) =>
    branchIndex.get(a.branchId)! - branchIndex.get(b.branchId)! || a.place - b.place || compareGraphIds(a.id, b.id));
}

function treeCells(features: ReturnType<typeof treeOrder>): GraphPlaces {
  return Object.fromEntries(features.map(({ id }, index) => [id, cellAt(index)]));
}

function relationNeighbours(board: GraphBoard): Map<string, string[]> {
  const neighbours = new Map(board.features.map(({ id }) => [id, [] as string[]]));
  for (const { featureId, reliesOn } of validBoardRelations(board)) {
    neighbours.get(featureId)!.push(reliesOn);
    neighbours.get(reliesOn)!.push(featureId);
  }
  return neighbours;
}

/** Turn weights at each coordinate into an array of weighted distances to them. */
function axisCosts(weights: Int32Array): Int32Array {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cost = weights.reduce((sum, weight, at) => sum + at * weight, 0);
  let left = 0;
  return Int32Array.from(weights, weight => {
    const current = cost;
    left += weight;
    cost += 2 * left - total;
    return current;
  });
}

/** Start in tree order and improve the weighted distance with moves and swaps. */
export function arrangeGraphPlaces(board: GraphBoard): GraphPlaces {
  const features = treeOrder(board);
  const count = features.length;
  const capacity = GRAPH_COLS * MAX_GRAPH_ROWS;
  // A legacy board can contain more features than the tracked Graph grid can hold.
  if (count > capacity) return treeCells(features);

  const rowCount = Math.min(MAX_GRAPH_ROWS, Math.ceil((count + 2) / GRAPH_COLS));
  const size = GRAPH_COLS * rowCount;
  const cells = Array.from({ length: size }, (_, index) => cellAt(index));
  const indexById = new Map(features.map(({ id }, index) => [id, index]));
  const relations = relationNeighbours(board);
  const weights = features.map(({ id, branchId }) => {
    const row = Uint8Array.from(features, feature => feature.id !== id && feature.branchId === branchId ? 3 : 0);
    for (const other of relations.get(id)!) row[indexById.get(other)!] += 10;
    return row;
  });
  const neighbours = weights.map(row => Array.from(row.keys()).filter(index => row[index] > 0));
  const positions = features.map((_, index) => index);
  const occupants = new Int32Array(size).fill(-1);
  positions.forEach((cell, index) => { occupants[cell] = index; });

  // Manhattan costs split by axis, so a move affects only the rows and columns of its neighbours' costs.
  const costs = weights.map((weightsFromA, a) => {
    const columns = new Int32Array(GRAPH_COLS);
    const rows = new Int32Array(rowCount);
    for (const b of neighbours[a]) {
      const { col, row } = cells[positions[b]];
      columns[col] += weightsFromA[b];
      rows[row] += weightsFromA[b];
    }
    return { columns: axisCosts(columns), rows: axisCosts(rows) };
  });
  const lowerBound = weights.reduce((sum, row) => sum + row.reduce((total, weight) => total + weight, 0), 0) / 2;
  let score = positions.reduce((sum, cell, a) => {
    const { col, row } = cells[cell];
    return sum + costs[a].columns[col] + costs[a].rows[row];
  }, 0) / 2;
  let bestScore = score;
  let best = [...positions];

  function shiftAxis(cost: Int32Array, from: number, to: number, weight: number) {
    if (from === to) return;
    for (let index = 0; index < cost.length; index++) {
      cost[index] += weight * (Math.abs(index - to) - Math.abs(index - from));
    }
  }

  function move(a: number, from: number, to: number) {
    const before = cells[from], after = cells[to];
    for (const other of neighbours[a]) {
      const { columns, rows } = costs[other], weight = weights[a][other];
      shiftAxis(columns, before.col, after.col, weight);
      shiftAxis(rows, before.row, after.row, weight);
    }
    positions[a] = to;
  }

  function swap(a: number, to: number) {
    const from = positions[a], b = occupants[to];
    score += delta(a, from, b, to);
    move(a, from, to);
    if (b >= 0) move(b, to, from);
    occupants[from] = b;
    occupants[to] = a;
    if (score < bestScore) {
      bestScore = score;
      best = [...positions];
    }
  }

  function delta(a: number, from: number, b: number, to: number) {
    const before = cells[from], after = cells[to];
    const first = costs[a];
    const cost = first.columns[after.col] - first.columns[before.col] + first.rows[after.row] - first.rows[before.row];
    if (b < 0) return cost;
    // The edge between swapped features keeps its length.
    const second = costs[b];
    return cost + second.columns[before.col] - second.columns[after.col] + second.rows[before.row] - second.rows[after.row]
      + 2 * weights[a][b] * distance(before, after);
  }

  // Boards of ordinary size can afford deterministic perturbations to escape local minima.
  // Bound the number of candidates by board size, so machines agree on the result.
  const rounds = count <= 60 ? 64 : 1;
  const candidatesPerStep = Math.max(1, count * size);
  const steps = Math.min(3 * count, 256, Math.floor(8_000_000 / candidatesPerStep));
  let seed = 1;
  function nextIndex(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % limit;
  }
  for (let round = 0; round < rounds && bestScore > lowerBound; round++) {
    for (let step = 0; step < steps && bestScore > lowerBound; step++) {
      let improvement = 0, feature = -1, destination = -1;
      for (let a = 0; a < count; a++) {
        const from = positions[a];
        for (let to = 0; to < size; to++) {
          const b = occupants[to];
          if (b >= 0 && b <= a) continue;
          const change = delta(a, from, b, to);
          if (change < improvement) {
            improvement = change;
            feature = a;
            destination = to;
          }
        }
      }
      if (feature < 0) break;
      swap(feature, destination);
    }
    if (round + 1 < rounds && bestScore > lowerBound) {
      const target = best;
      for (let a = 0; a < count; a++) {
        if (positions[a] !== target[a]) swap(a, target[a]);
      }
      const kicks = [2, 3, 4, count][round % 4];
      for (let kick = 0; kick < kicks; kick++) {
        const a = nextIndex(count);
        const to = nextIndex(size);
        if (positions[a] !== to) swap(a, to);
      }
    }
  }
  return Object.fromEntries(features.map(({ id }, index) => [id, cells[best[index]]]));
}

function isStoredCell(cell: GraphCell | undefined): cell is GraphCell {
  return !!cell && Number.isInteger(cell.col) && cell.col >= 0 && cell.col < GRAPH_COLS
    && Number.isInteger(cell.row) && cell.row >= 0 && cell.row < MAX_GRAPH_ROWS;
}

/** Preserve claims in board array order, then fill missing cells in feature ID order. */
export function resolveGraphPlaces(board: GraphBoard): GraphPlaces {
  const { graphPlaces } = board;
  if (!graphPlaces) {
    return validBoardRelations(board).length ? arrangeGraphPlaces(board) : treeCells(treeOrder(board));
  }

  const occupied = new Set<number>();
  const placed = new Map<string, GraphCell>();
  let bottom = -1;
  for (const { id } of board.features) {
    const cell = Object.hasOwn(graphPlaces, id) ? graphPlaces[id] : undefined;
    if (!isStoredCell(cell) || occupied.has(indexOf(cell))) continue;
    occupied.add(indexOf(cell));
    placed.set(id, cell);
    bottom = Math.max(bottom, cell.row);
  }

  const missing = board.features.filter(({ id }) => !placed.has(id)).sort((a, b) => compareGraphIds(a.id, b.id));
  if (!missing.length) return Object.fromEntries(placed);
  const byBranch = new Map<string, string[]>();
  const branchById = new Map<string, string>();
  for (const feature of treeOrder(board)) {
    const ids = byBranch.get(feature.branchId) ?? [];
    ids.push(feature.id);
    byBranch.set(feature.branchId, ids);
    branchById.set(feature.id, feature.branchId);
  }
  const relations = relationNeighbours(board);
  for (const { id } of missing) {
    const relationCells = relations.get(id)!.flatMap(other => placed.get(other) ?? []);
    const branchCells = byBranch.get(branchById.get(id)!)!.flatMap(other => placed.get(other) ?? []);
    const rows = Math.min(MAX_GRAPH_ROWS, bottom + 2);
    let best: GraphCell | undefined;
    let bestCost = Infinity;
    for (let index = 0; index < rows * GRAPH_COLS; index++) {
      if (occupied.has(index)) continue;
      const cell = cellAt(index);
      const cost = relationCells.reduce((sum, other) => sum + 10 * distance(cell, other), 0)
        + branchCells.reduce((sum, other) => sum + 3 * distance(cell, other), 0);
      if (cost < bestCost) {
        best = cell;
        bestCost = cost;
      }
    }
    // Keep oversized hand-edited boards readable even after exhausting tracked cells.
    best ??= cellAt(occupied.size);
    placed.set(id, best);
    occupied.add(indexOf(best));
    bottom = Math.max(bottom, best.row);
  }
  return Object.fromEntries(placed);
}
