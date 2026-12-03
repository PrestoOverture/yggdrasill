import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardStateSchema, type BoardRun, type BoardState } from "@ygg/protocol";
import { boardPath, isMissing } from "./files.js";
import type { Repository } from "./git.js";

export function boardStatePath({ commonDir }: Repository): Promise<string> {
  return boardPath(commonDir, "yggdrasill/state.json");
}

export function readBoardState(path: string): BoardState {
  try {
    return boardStateSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    if (isMissing(error)) return { runs: [] };
    throw error;
  }
}

export function updateBoardState(path: string, update: (state: BoardState) => void): void {
  // Read and replace without yielding so concurrent requests in the server keep both updates.
  const state = readBoardState(path);
  update(state);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = join(dirname(path), `state-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(state, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function appendBoardRun(path: string, run: BoardRun): void {
  updateBoardState(path, state => {
    if (state.runs.some(existing => existing.id === run.id)) return;
    // A manual run may finish after a concurrent Land. Keep that Land's newer
    // checkout snapshot last if the manual check started first.
    const newer = state.runs.findIndex(existing => existing.startedAt > run.startedAt &&
      (existing.source !== undefined || run.source !== undefined));
    if (newer === -1) state.runs.push(run);
    else state.runs.splice(newer, 0, run);
  });
}
