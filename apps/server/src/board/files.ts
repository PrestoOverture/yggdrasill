import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep, win32 } from "node:path";
import { boardSchema, placeBoardFeatures, placeBoardSamples, resolveBoardRowSpans, type Board, type Relation } from "@ygg/protocol";
import { BoardError } from "./git.js";

export function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

export function within(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
}

export function validateRelativeBoardPath(path: string): void {
  if (!path || isAbsolute(path) || win32.isAbsolute(path) || /^[a-z]:/i.test(path)
      || path.includes("\0") || path.split(/[\\/]/).includes("..")) {
    throw new BoardError(400, "Board paths must stay inside the repository");
  }
}

// Validate existing ancestors too, so a missing file below a symlink cannot escape.
async function safeRealpath(root: string, path: string): Promise<string> {
  const resolved = await realpath(path).catch(error => {
    if (!isMissing(error)) throw error;
    return undefined;
  });
  if (resolved !== undefined) {
    if (!within(root, resolved)) throw new BoardError(400, "Board path escapes the repository");
    return resolved;
  }
  if (await lstat(path).then(() => true, error => {
    if (isMissing(error)) return false;
    throw error;
  })) {
    throw new BoardError(400, "Board path has an unresolved symlink");
  }
  const parent = dirname(path);
  return resolve(await safeRealpath(root, parent), relative(parent, path));
}

export async function boardPath(root: string, path: string): Promise<string> {
  validateRelativeBoardPath(path);
  return safeRealpath(root, resolve(root, path));
}

export async function readTestSource(root: string, file: string) {
  return readFile(await boardPath(root, file), "utf8").catch(error => {
    if (!isMissing(error) && error.code !== "EISDIR") throw error;
    return undefined;
  });
}

export async function boardDir(root: string, path: string): Promise<string> {
  if (!path.trim() || /[\r\n\0]/.test(path)) {
    throw new BoardError(400, "Board testCwd must stay inside the repository");
  }
  let resolved: string;
  try {
    resolved = await boardPath(root, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOTDIR") {
      throw new BoardError(400, `Board testCwd is not a directory: ${path}`);
    }
    throw error;
  }
  const info = await stat(resolved).catch(error => {
    if (isMissing(error)) throw new BoardError(400, `Board testCwd does not exist: ${path}`);
    if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOTDIR") {
      throw new BoardError(400, `Board testCwd is not a directory: ${path}`);
    }
    throw error;
  });
  if (!info.isDirectory()) {
    throw new BoardError(400, `Board testCwd is not a directory: ${path}`);
  }
  return resolved;
}

export function reportFile(root: string, file: string, cwd = root): string | undefined {
  if (!file || (win32.isAbsolute(file) && !isAbsolute(file))) return undefined;
  const normalized = file.replace(/\\/g, "/");
  const resolved = resolve(cwd, normalized);
  const path = relative(root, resolved);
  if (path && within(root, resolved)) return path.split(sep).join("/");
}

export async function validatePathspec(root: string, pathspec: string): Promise<void> {
  // Git pathspec magic precedes the path. Match with Git itself, including exclusions.
  const path = pathspec.startsWith(":(")
    ? pathspec.replace(/^:\([^)]*\)/, "")
    : pathspec.replace(/^:[/!^]+:?/, "");
  if (!path || path.startsWith(":")) throw new BoardError(400, "Invalid board pathspec");
  await boardPath(root, path);
}

export const boardFile = ".yggdrasill/board.json";

export function validBoardRelations({ features, relations }: Board): Relation[] {
  if (!relations?.length) return [];
  const ids = new Set(features.map(feature => feature.id));
  const seen = new Set<string>();
  return relations.filter(({ featureId, reliesOn }) => {
    if (featureId === reliesOn || !ids.has(featureId) || !ids.has(reliesOn)) return false;
    const pair = JSON.stringify([featureId, reliesOn]);
    if (seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });
}

export async function loadBoard(root: string, { checkSamplePaths = true } = {}): Promise<Board> {
  const path = await boardPath(root, boardFile);
  const source = await readFile(path, "utf8").catch(error => {
    if (isMissing(error)) throw new BoardError(404, "Board not found");
    throw error;
  });
  let board: Board;
  try {
    board = boardSchema.parse(JSON.parse(source));
    board.branches ??= [];
    board.features = placeBoardFeatures(board.features, board.branches).map(feature => ({
      ...feature, samples: placeBoardSamples(feature.samples),
    }));
    const relations = validBoardRelations(board);
    if (relations.length) board.relations = relations;
    else delete board.relations;
    board.rowSpans = resolveBoardRowSpans(board);
  } catch {
    throw new BoardError(400, "Invalid board.json");
  }

  if (board.junitPath !== undefined) await boardPath(root, board.junitPath);
  if (board.testCwd !== undefined) await boardDir(root, board.testCwd);
  await Promise.all((board.coverageIgnore ?? []).map(pathspec => validatePathspec(root, pathspec)));
  for (const feature of board.features) {
    await Promise.all(feature.paths.map(pathspec => validatePathspec(root, pathspec)));
    if (checkSamplePaths) await Promise.all(feature.samples.map(async ({ test }) => {
      if (test) await boardPath(root, test.file);
    }));
  }
  return board;
}
