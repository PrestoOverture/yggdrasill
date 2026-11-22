import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Feature } from "@ygg/protocol";
import { boardFile, boardPath, loadBoard } from "./files.js";
import { BoardError } from "./git.js";

const pendingWrites = new Map<string, Promise<void>>();
const columns = 4;

export function nextFeatureSlot(features: Feature[]): Feature["slot"] {
  const used = new Set(features.map(({ slot }) => `${slot.row},${slot.col}`));
  let index = 0;
  while (used.has(`${Math.floor(index / columns)},${index % columns}`)) index++;
  return { row: Math.floor(index / columns), col: index % columns };
}

export async function updateBoard(
  root: string,
  { featureId, expectedRev }: { featureId: string; expectedRev: number },
  update: (feature: Feature | undefined, features: Feature[]) => Feature | Promise<Feature>,
) {
  const path = await boardPath(root, boardFile);
  // Serialize the check and rename across sessions targeting the same board file.
  const result = (pendingWrites.get(path) ?? Promise.resolve()).then(async () => {
    const board = await loadBoard(root).catch(error => {
      if (error instanceof BoardError && error.status === 404) {
        return { version: 1 as const, rev: 0, features: [] as Feature[] };
      }
      throw error;
    });
    const index = board.features.findIndex(feature => feature.id === featureId);
    const current = board.features[index];
    if (board.rev !== expectedRev) {
      return { error: "Revision mismatch", rev: board.rev, feature: current ?? null };
    }
    const feature = await update(current, board.features);
    if (index === -1) board.features.push(feature);
    else board.features[index] = feature;
    board.rev++;

    const directory = dirname(path);
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `board-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(board, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
    return { rev: board.rev, feature };
  });
  const tail = result.then(() => {}, () => {});
  pendingWrites.set(path, tail);
  try {
    return await result;
  } finally {
    if (pendingWrites.get(path) === tail) pendingWrites.delete(path);
  }
}
