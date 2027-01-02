import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep, win32 } from "node:path";
import {
  boardSchema, placeBoardFeatures, placeBoardSamples, resolveBoardRowSpans, resolveGraphPlaces, validBoardRelations, type Board,
} from "@ygg/protocol";
import { BoardError, git } from "./git.js";
import { boardBlob, boardFile, currentBoardRef } from "./ref.js";
export { boardFile } from "./ref.js";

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
async function safeRealpath(root: string, path: string, attempts = 20): Promise<string> {
  const resolved = await realpath(path).catch(error => {
    if (!isMissing(error)) throw error;
    return undefined;
  });
  if (resolved !== undefined) {
    if (!within(root, resolved)) throw new BoardError(400, "Board path escapes the repository");
    return resolved;
  }
  const entry = await lstat(path).catch(error => {
    if (!isMissing(error)) throw error;
    return undefined;
  });
  // A file can also have been created since. Only a link stays unresolved.
  if (entry && !entry.isSymbolicLink() && attempts > 1) return safeRealpath(root, path, attempts - 1);
  if (entry) throw new BoardError(400, "Board path has an unresolved symlink");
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

export async function committedBoard(root: string, commit: string): Promise<Board | undefined> {
  const blob = await boardBlob(root, commit);
  if (!blob) return;
  const source = await git(root, "cat-file", "blob", blob);
  try {
    return boardSchema.parse(JSON.parse(source));
  } catch {
    throw new BoardError(409, "The commit has an invalid board.json");
  }
}

export async function readBoardSource(root: string, sha?: string) {
  sha ??= (await currentBoardRef(root)).sha;
  if (sha) {
    const blob = await boardBlob(root, sha);
    if (!blob) throw new BoardError(404, "Board not found");
    return git(root, "cat-file", "blob", blob);
  }
  const path = await boardPath(root, boardFile);
  return readFile(path, "utf8").catch(error => {
    if (isMissing(error)) throw new BoardError(404, "Board not found");
    throw error;
  });
}

export async function loadBoard(root: string, { checkSamplePaths = true, sha }: { checkSamplePaths?: boolean; sha?: string } = {}): Promise<Board> {
  const source = await readBoardSource(root, sha);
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
    if (board.graphPlaces) board.graphPlaces = resolveGraphPlaces(board);
  } catch {
    throw new BoardError(400, "Invalid board.json");
  }

  if (board.junitPath !== undefined) await boardPath(root, board.junitPath);
  if (board.testCwd !== undefined) await boardDir(root, board.testCwd);
  await Promise.all((board.coverageIgnore ?? []).map(pathspec => validatePathspec(root, pathspec)));
  for (const feature of board.features) {
    await Promise.all(feature.paths.map(pathspec => validatePathspec(root, pathspec)));
    if (checkSamplePaths) await Promise.all(feature.samples.map(async ({ test, covers }) => {
      if (test) await boardPath(root, test.file);
      if (covers) await boardPath(root, covers.file);
    }));
  }
  return board;
}
