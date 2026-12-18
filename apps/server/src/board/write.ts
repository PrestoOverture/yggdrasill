import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  arrangeGraphPlaces, MAX_GRAPH_ROWS, resolveBoardRowSpans, resolveGraphPlaces, UNSORTED_BRANCH_ID,
  type Board,
} from "@ygg/protocol";
import { boardFile, boardPath, loadBoard } from "./files.js";
import { beginBoardCommit } from "./commit.js";
import { BoardError } from "./git.js";

const pendingWrites = new Map<string, Promise<void>>();
export function requireBoardBranch(board: Board, branchId: string): void {
  if (board.branches?.some(branch => branch.id === branchId)) return;
  if (branchId === UNSORTED_BRANCH_ID && board.features.some(feature => feature.branchId === branchId)) return;
  throw new BoardError(400, `Unknown branchId: ${branchId}`);
}

export async function updateBoard(
  root: string,
  expectedRev: number,
  update: "rearrangeGraph" | ((board: Board) => void | Promise<void>),
  onWrite?: (rev: number) => void,
  summary = "update board",
  authorize?: () => void,
): Promise<{ board: Board; conflict: boolean }> {
  const path = await boardPath(root, boardFile);
  // Serialize the check and rename across sessions targeting the same board file.
  const result = (pendingWrites.get(path) ?? Promise.resolve()).then(async () => {
    const commit = await beginBoardCommit(root, path, authorize);
    const board: Board = await loadBoard(root).catch(error => {
      if (error instanceof BoardError && error.status === 404) {
        return { version: 1 as const, rev: 0, branches: [], features: [] };
      }
      throw error;
    });
    if (board.rev !== expectedRev) {
      return { board, conflict: true };
    }
    if (update === "rearrangeGraph") {
      if (!board.relations?.length) throw new BoardError(400, "There are no relations to rearrange");
    } else {
      await update(board);
    }
    if (!board.relations?.length) delete board.relations;
    board.rowSpans = resolveBoardRowSpans(board);
    if (board.graphPlaces || board.relations?.length) {
      const places = update === "rearrangeGraph" ? arrangeGraphPlaces(board) : resolveGraphPlaces(board);
      board.graphPlaces = Object.fromEntries(Object.entries(places).filter(([, cell]) => cell.row < MAX_GRAPH_ROWS));
    }
    board.rev++;

    const directory = dirname(path);
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `board-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(board, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      await commit(temporary, update === "rearrangeGraph" ? "rearrange graph" : summary);
      onWrite?.(board.rev);
    } finally {
      await rm(temporary, { force: true });
    }
    return { board, conflict: false };
  });
  const tail = result.then(() => {}, () => {});
  pendingWrites.set(path, tail);
  try {
    return await result;
  } finally {
    if (pendingWrites.get(path) === tail) pendingWrites.delete(path);
  }
}
