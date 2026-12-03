import { lstat, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { isMissing, within } from "../src/board/files.js";

const stateDirs = [
  ".claude", ".codex", ".gemini", ".antigravity", ".npm", ".config", ".cache", ".local/share", ".local/state",
  "Library/Application Support", "Library/Caches", "Library/Logs", "Library/Preferences",
];
const configuredStateDirs = [
  "CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_CLI_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME",
  "npm_config_cache", "NPM_CONFIG_CACHE",
];
type WatchRoots = { shallow: string[]; recursive: string[] };
type Snapshot = { entries: Map<string, string>; unreadable: number };

export function adapterWriteRoots(home: string, env: NodeJS.ProcessEnv): WatchRoots {
  const absolute = (path: string | undefined): path is string => path !== undefined && isAbsolute(path);
  const shallow = [...new Set([home, env.HOME].filter(absolute))];
  return {
    shallow,
    recursive: [...shallow.flatMap(root => stateDirs.map(path => join(root, path))),
      ...configuredStateDirs.map(key => env[key]).filter(absolute)],
  };
}

function excludedPath(path: string, excluded: readonly string[]): boolean {
  return excluded.some(root => within(root, path));
}

export async function snapshotWrites(roots: WatchRoots, excluded: readonly string[]): Promise<Snapshot> {
  const entries = new Map<string, string>();
  const visited = new Set<string>();
  let unreadable = 0;

  function recordError(error: unknown) {
    if (!isMissing(error) && (error as NodeJS.ErrnoException).code !== "ENOTDIR") unreadable++;
  }

  async function visit(path: string, depth: number): Promise<void> {
    if (excludedPath(path, excluded) || visited.has(path)) return;
    if (depth === Infinity) visited.add(path);
    try {
      const info = await lstat(path, { bigint: true });
      const identity = `${info.dev}:${info.ino}:${info.mode}:${info.birthtimeNs}`;
      // Directory timestamps churn on child creation and deletion. Report the
      // child or a new/replaced directory instead of its existing ancestors.
      entries.set(path, info.isDirectory() ? identity : `${identity}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`);
      if (depth > 0 && info.isDirectory()) {
        for (const name of await readdir(path)) await visit(join(path, name), depth - 1);
      }
    } catch (error) {
      recordError(error);
    }
  }

  async function visitRoot(path: string, depth: number) {
    if (excludedPath(path, excluded)) return;
    try {
      const resolved = await realpath(path);
      if (dirname(resolved) !== resolved) await visit(resolved, depth);
    } catch (error) {
      recordError(error);
    }
  }

  for (const path of roots.shallow) await visitRoot(path, 1);
  for (const path of roots.recursive) await visitRoot(path, Infinity);
  return { entries, unreadable };
}

export function formatWritePaths(paths: Iterable<string>, home: string, excluded: readonly string[]): string[] {
  const rendered = new Set<string>();
  for (const path of paths) {
    if (excludedPath(path, excluded)) continue;
    const display = path === home ? "~" : within(home, path) ? `~/${relative(home, path)}` : path;
    // Keep control characters in filenames from altering the terminal output.
    rendered.add(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(display)
      ? display.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, char => `\\u{${char.codePointAt(0)!.toString(16)}}`)
      : display);
  }
  return [...rendered].sort();
}

export function changedWritePaths(before: Snapshot, after: Snapshot) {
  return [...after.entries].filter(([path, metadata]) => before.entries.get(path) !== metadata)
    .map(([path]) => path);
}

export async function startWriteRecording(home: string, env: NodeJS.ProcessEnv, excluded: readonly string[]) {
  const roots = adapterWriteRoots(home, env);
  const before = await snapshotWrites(roots, excluded);
  return async () => {
    const after = await snapshotWrites(roots, excluded);
    return {
      paths: formatWritePaths(changedWritePaths(before, after), home, excluded),
      unreadable: before.unreadable + after.unreadable,
    };
  };
}
