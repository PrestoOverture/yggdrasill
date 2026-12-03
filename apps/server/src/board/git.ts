import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);

export const gitProcessLimit = 4;
let activeGitProcesses = 0;
const waitingForGit: (() => void)[] = [];

export async function withGitProcess<T>(run: () => Promise<T>): Promise<T> {
  if (activeGitProcesses < gitProcessLimit) activeGitProcesses++;
  else await new Promise<void>(resolve => waitingForGit.push(resolve));

  try {
    return await run();
  } finally {
    // Hand off the slot before a new caller can take it.
    const next = waitingForGit.shift();
    if (next) next();
    else activeGitProcesses--;
  }
}

export function repositoryEnv() {
  // The server may have been started from a different Git worktree.
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
}

export async function gitBytes(root: string, ...args: string[]): Promise<Buffer> {
  const { stdout } = await withGitProcess(() => exec("git", ["-C", root, ...args], {
    env: repositoryEnv(), maxBuffer: 16 * 1024 * 1024, encoding: "buffer",
  }));
  return stdout;
}

export async function git(root: string, ...args: string[]): Promise<string> {
  return (await gitBytes(root, ...args)).toString("utf8");
}

export async function gitLine(root: string, ...args: string[]): Promise<string> {
  return (await git(root, ...args)).replace(/\n$/, "");
}

export async function readCommittedSource(root: string, commit: string, file: string): Promise<string | undefined> {
  const entry = await git(root, "--literal-pathspecs", "ls-tree", "-z", commit, "--", file);
  const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
  if (blob) return git(root, "cat-file", "blob", blob);
}

export function createGitReader(root: string) {
  const reads = new Map<string, Promise<string>>();
  return (...args: string[]): Promise<string> => {
    const key = JSON.stringify(args);
    let read = reads.get(key);
    if (!read) {
      read = git(root, ...args);
      reads.set(key, read);
    }
    return read;
  };
}

export function gitFields(output: string): string[] {
  return output ? output.slice(0, -1).split("\0") : [];
}

export function isBoardMetadataPath(path: string): boolean {
  return path === ".yggdrasill" || path.startsWith(".yggdrasill/");
}

export function parsePorcelainDirtyFiles(status: string): string[] {
  const entries = gitFields(status);
  const files = new Set<string>();
  const addPath = (raw: string | undefined) => {
    if (!raw) return;
    const normalized = raw.replace(/\/+$/, "");
    if (!normalized || isBoardMetadataPath(normalized)) return;
    files.add(normalized);
  };
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    const x = entry[0];
    const y = entry[1];
    addPath(entry.slice(3));
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      addPath(entries[++i]);
    }
  }
  return [...files].sort();
}

export function isCommitId(commit: string): boolean {
  return /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit);
}

export async function openRepository(path: string) {
  const root = await realpath(path);
  if (root !== await realpath(await gitLine(root, "rev-parse", "--show-toplevel"))) {
    throw new BoardError(400, "Project must be a Git repository root");
  }
  const commonDir = await realpath(await gitLine(root, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  return { root, commonDir };
}

export type Repository = Awaited<ReturnType<typeof openRepository>>;

export class BoardError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
