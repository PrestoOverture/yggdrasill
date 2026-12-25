import {
  arrangeGraphPlaces, MAX_GRAPH_ROWS, resolveBoardRowSpans, resolveGraphPlaces, UNSORTED_BRANCH_ID,
  type Board,
} from "@ygg/protocol";
import { loadBoard } from "./files.js";
import { saveBoard, startBoardWrite } from "./commit.js";
import { BoardError } from "./git.js";
import { publicationRecovery } from "./publication.js";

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
  // Serialize writers in this server. The ref CAS also covers other processes.
  const result = (pendingWrites.get(root) ?? Promise.resolve()).then(async () => {
    await publicationRecovery(root);
    const write = await startBoardWrite(root);
    // Start from the tracked version even if the person has staged their own
    // changes. A legacy checkout without a tracked Board may have a local draft.
    const sha = write.sha || (write.position.branchBlob ? write.head : "");
    const board: Board = await loadBoard(root, { sha }).catch(error => {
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

    await saveBoard(write, {
      source: JSON.stringify(board, null, 2) + "\n",
      summary: update === "rearrangeGraph" ? "rearrange graph" : summary,
    }, authorize);
    onWrite?.(board.rev);
    return { board, conflict: false };
  });
  const tail = result.then(() => {}, () => {});
  pendingWrites.set(root, tail);
  try {
    return await result;
  } finally {
    if (pendingWrites.get(root) === tail) pendingWrites.delete(root);
  }
}
