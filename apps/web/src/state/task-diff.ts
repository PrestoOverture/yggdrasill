import { stripControlCodes } from "./terminal-text.js";

export type DiffFileStatus = "modified" | "added" | "deleted" | "renamed" | "copied";

export type DiffFoldReason = "lock" | "board";

export type DiffLineKind = "hunk" | "add" | "del" | "ctx" | "meta";

export type ParsedDiffLine = {
  kind: DiffLineKind;
  text: string;
};

export type ParsedDiffFile = {
  id: string;
  path: string;
  previousPath?: string;
  status: DiffFileStatus;
  binary: boolean;
  additions: number;
  deletions: number;
  foldReason: DiffFoldReason | null;
  defaultFolded: boolean;
  modeLines: string[];
  lines: ParsedDiffLine[];
};

export type ParsedTaskDiff = {
  files: ParsedDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
};

const LOCK_FILE_NAMES = new Set([
  "bun.lock",
  "bun.lockb",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "cargo.lock",
  "poetry.lock",
  "uv.lock",
  "pipfile.lock",
  "gemfile.lock",
  "composer.lock",
  "go.sum",
  "go.work.sum",
  "packages.lock.json",
  "package.resolved",
  "deno.lock",
  "flake.lock",
  "mix.lock",
  "pubspec.lock",
  "podfile.lock",
  "gradle.lockfile",
]);

function normalizeRepoPath(raw: string): string {
  return raw.trim().replaceAll("\\", "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (!(trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2)) {
    return trimmed;
  }
  const inner = trimmed.slice(1, -1);
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1]!;
      if (next >= "0" && next <= "7") {
        const oct = inner.slice(i + 1, i + 4);
        if (/^[0-7]{3}$/.test(oct)) {
          bytes.push(Number.parseInt(oct, 8));
          i += 3;
          continue;
        }
      }
      const escaped =
        next === "n"
          ? "\n"
          : next === "t"
            ? "\t"
            : next === "r"
              ? "\r"
              : next === "\\"
                ? "\\"
                : next === '"'
                  ? '"'
                  : next;
      bytes.push(...encoder.encode(escaped));
      i += 1;
      continue;
    }
    bytes.push(...encoder.encode(ch));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function stripDiffPrefix(raw: string, expectedPrefix: "a/" | "b/"): string {
  const unquoted = unquoteGitPath(raw);
  const cleaned = unquoted.replace(/\t+$/, "");
  if (cleaned === "/dev/null") return "";
  const stripped = cleaned.startsWith(expectedPrefix)
    ? cleaned.slice(expectedPrefix.length)
    : cleaned;
  return normalizeRepoPath(stripped);
}

function parseDiffGitHeaderPaths(line: string): { oldPath: string; newPath: string } {
  const rest = line.slice("diff --git ".length).trim();
  if (!rest) return { oldPath: "", newPath: "" };

  if (rest.startsWith('"') || rest.includes(' "b/')) {
    const tokens: string[] = [];
    let i = 0;
    while (i < rest.length && tokens.length < 2) {
      while (i < rest.length && rest[i] === " ") i += 1;
      if (i >= rest.length) break;
      if (rest[i] === '"') {
        let end = i + 1;
        while (end < rest.length) {
          if (rest[end] === "\\" && end + 1 < rest.length) {
            end += 2;
            continue;
          }
          if (rest[end] === '"') break;
          end += 1;
        }
        tokens.push(rest.slice(i, end + 1));
        i = end + 1;
      } else {
        const nextSpace = rest.indexOf(" ", i);
        if (nextSpace === -1) {
          tokens.push(rest.slice(i));
          break;
        }
        tokens.push(rest.slice(i, nextSpace));
        i = nextSpace + 1;
      }
    }
    return {
      oldPath: tokens[0] ? stripDiffPrefix(tokens[0], "a/") : "",
      newPath: tokens[1] ? stripDiffPrefix(tokens[1], "b/") : "",
    };
  }

  // Symmetric unquoted path: `a/<path> b/<path>` (safe even when <path> contains spaces).
  if (rest.length % 2 === 1) {
    const mid = (rest.length - 1) / 2;
    if (rest[mid] === " ") {
      const left = rest.slice(0, mid);
      const right = rest.slice(mid + 1);
      if (left.startsWith("a/") && right.startsWith("b/") && left.slice(2) === right.slice(2)) {
        const p = normalizeRepoPath(right.slice(2));
        return { oldPath: p, newPath: p };
      }
    }
  }

  const splitIdx = rest.indexOf(" b/");
  if (splitIdx !== -1 && rest.startsWith("a/")) {
    return {
      oldPath: normalizeRepoPath(rest.slice(2, splitIdx)),
      newPath: normalizeRepoPath(rest.slice(splitIdx + 3)),
    };
  }
  return { oldPath: "", newPath: "" };
}

/**
 * Returns true for `.yggdrasill/board.json` and any file under `.yggdrasill/`.
 */
export function isBoardDiffPath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  return normalized === ".yggdrasill" || normalized.startsWith(".yggdrasill/");
}

/**
 * Returns true for common package/dependency lock files (at repo root or nested).
 */
export function isLockFilePath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  if (!normalized) return false;
  const slash = normalized.lastIndexOf("/");
  const base = (slash >= 0 ? normalized.slice(slash + 1) : normalized).toLowerCase();
  return base.endsWith(".lock") || base.endsWith(".lockb") || LOCK_FILE_NAMES.has(base);
}

/**
 * Returns why a diff file should be placed last and folded by default, or `null` for regular files.
 */
export function getDiffFoldReason(path: string): DiffFoldReason | null {
  if (isBoardDiffPath(path)) return "board";
  if (isLockFilePath(path)) return "lock";
  return null;
}

type RawDiffFileDraft = Omit<ParsedDiffFile, "id">;

function parseFileChunk(chunkLines: readonly string[]): RawDiffFileDraft | null {
  if (chunkLines.length === 0) return null;

  let headerOld = "";
  let headerNew = "";
  let oldPath = "";
  let newPath = "";
  let status: DiffFileStatus = "modified";
  let binary = false;
  let inHunk = false;
  let inGitBinaryPatch = false;
  const modeLines: string[] = [];
  const lines: ParsedDiffLine[] = [];
  let additions = 0;
  let deletions = 0;

  for (const rawLine of chunkLines) {
    const line = stripControlCodes(rawLine);

    if (!inHunk) {
      if (line.startsWith("diff --git ")) {
        const parsed = parseDiffGitHeaderPaths(line);
        headerOld = parsed.oldPath;
        headerNew = parsed.newPath;
        continue;
      }
      if (line.startsWith("new file mode ")) {
        status = "added";
        continue;
      }
      if (line.startsWith("deleted file mode ")) {
        status = "deleted";
        continue;
      }
      if (line.startsWith("old mode ") || line.startsWith("new mode ")) {
        modeLines.push(line);
        continue;
      }
      if (line.startsWith("rename from ")) {
        status = "renamed";
        oldPath = normalizeRepoPath(unquoteGitPath(line.slice("rename from ".length)));
        continue;
      }
      if (line.startsWith("rename to ")) {
        status = "renamed";
        newPath = normalizeRepoPath(unquoteGitPath(line.slice("rename to ".length)));
        continue;
      }
      if (line.startsWith("copy from ")) {
        status = "copied";
        oldPath = normalizeRepoPath(unquoteGitPath(line.slice("copy from ".length)));
        continue;
      }
      if (line.startsWith("copy to ")) {
        status = "copied";
        newPath = normalizeRepoPath(unquoteGitPath(line.slice("copy to ".length)));
        continue;
      }
      if (line.startsWith("Binary files ") && line.endsWith(" differ")) {
        binary = true;
        continue;
      }
      if (line === "GIT binary patch") {
        binary = true;
        inGitBinaryPatch = true;
        continue;
      }
      if (inGitBinaryPatch) {
        continue;
      }
      if (line.startsWith("--- ")) {
        const target = line.slice(4).trim();
        if (target === "/dev/null") {
          if (status === "modified") status = "added";
        } else {
          const parsed = stripDiffPrefix(target, "a/");
          if (parsed && !oldPath) oldPath = parsed;
        }
        continue;
      }
      if (line.startsWith("+++ ")) {
        const target = line.slice(4).trim();
        if (target === "/dev/null") {
          if (status === "modified") status = "deleted";
        } else {
          const parsed = stripDiffPrefix(target, "b/");
          if (parsed) newPath = parsed;
        }
        continue;
      }
      if (line.startsWith("@@")) {
        inHunk = true;
        lines.push({ kind: "hunk", text: line });
        continue;
      }
      // Skip git metadata lines such as `index ...`, `similarity index ...`, `dissimilarity index ...`.
      continue;
    }

    if (line.startsWith("@@")) {
      lines.push({ kind: "hunk", text: line });
    } else if (line.startsWith("+")) {
      lines.push({ kind: "add", text: line });
      additions += 1;
    } else if (line.startsWith("-")) {
      lines.push({ kind: "del", text: line });
      deletions += 1;
    } else if (line.startsWith("\\")) {
      lines.push({ kind: "meta", text: line });
    } else {
      lines.push({ kind: "ctx", text: line });
    }
  }

  let displayPath = "";
  let previousPath: string | undefined;

  if (status === "deleted") {
    displayPath = oldPath || headerOld || headerNew || newPath;
  } else if (status === "renamed" || status === "copied") {
    displayPath = newPath || headerNew || oldPath || headerOld;
    const prev = oldPath || headerOld;
    if (prev && prev !== displayPath) previousPath = prev;
  } else {
    displayPath = newPath || headerNew || oldPath || headerOld;
    const prev = oldPath || headerOld;
    if (status === "modified" && prev && displayPath && prev !== displayPath) {
      status = "renamed";
      previousPath = prev;
    }
  }

  if (!displayPath && lines.length === 0 && !binary && modeLines.length === 0) {
    return null;
  }

  const finalPath = displayPath || "(diff)";
  const foldReason = getDiffFoldReason(finalPath);

  return {
    path: finalPath,
    ...(previousPath ? { previousPath } : {}),
    status,
    binary,
    additions,
    deletions,
    foldReason,
    defaultFolded: foldReason !== null,
    modeLines,
    lines,
  };
}

function splitDiffIntoFileChunks(allLines: readonly string[]): string[][] {
  const hasGitHeaders = allLines.some(line => line.startsWith("diff --git "));
  const chunks: string[][] = [];
  let current: string[] = [];

  if (hasGitHeaders) {
    for (const line of allLines) {
      if (line.startsWith("diff --git ")) {
        if (current.length > 0) chunks.push(current);
        current = [line];
      } else if (current.length > 0) {
        current.push(line);
      }
    }
    if (current.length > 0) chunks.push(current);
    return chunks;
  }

  // Fallback for plain unified diffs without `diff --git` headers.
  let inHunk = false;
  for (let i = 0; i < allLines.length; i += 1) {
    const line = allLines[i]!;
    const next = allLines[i + 1];
    if (line.startsWith("--- ") && next?.startsWith("+++ ")) {
      if (current.length > 0) chunks.push(current);
      current = [line];
      inHunk = false;
      continue;
    }
    if (line.startsWith("@@")) inHunk = true;
    if (current.length > 0 || inHunk || line.trim().length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * Parses a unified `git diff` string into per-file sections with line counts,
 * status metadata, and deterministic ordering: regular files first, lock files
 * and the Board file last (starting folded).
 */
export function parseUnifiedDiff(rawDiff: string | null | undefined): ParsedTaskDiff {
  if (!rawDiff || !rawDiff.trim()) {
    return { files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const normalized = rawDiff.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const allLines = normalized.split("\n");
  const chunks = splitDiffIntoFileChunks(allLines);

  const regular: RawDiffFileDraft[] = [];
  const folded: RawDiffFileDraft[] = [];

  for (const chunk of chunks) {
    const parsed = parseFileChunk(chunk);
    if (!parsed) continue;
    if (parsed.defaultFolded) {
      folded.push(parsed);
    } else {
      regular.push(parsed);
    }
  }

  const ordered = [...regular, ...folded];
  let totalAdditions = 0;
  let totalDeletions = 0;
  const files: ParsedDiffFile[] = ordered.map((file, index) => {
    totalAdditions += file.additions;
    totalDeletions += file.deletions;
    return {
      ...file,
      id: `diff-file-${index}`,
    };
  });

  return { files, totalAdditions, totalDeletions };
}

function diffFileFoldKey(file: Pick<ParsedDiffFile, "id"> & { path?: string }): string {
  return file.path ?? file.id;
}

export function isDiffFileFolded(
  file: Pick<ParsedDiffFile, "id" | "defaultFolded"> & { path?: string },
  overrides: Readonly<Record<string, boolean>>,
): boolean {
  const key = diffFileFoldKey(file);
  if (key in overrides) return Boolean(overrides[key]);
  if (file.id in overrides) return Boolean(overrides[file.id]);
  return file.defaultFolded;
}

export function toggleDiffFileFold(
  overrides: Readonly<Record<string, boolean>>,
  file: Pick<ParsedDiffFile, "id" | "defaultFolded"> & { path?: string },
): Record<string, boolean> {
  const key = diffFileFoldKey(file);
  return {
    ...overrides,
    [key]: !isDiffFileFolded(file, overrides),
  };
}

export function expandDiffFile(
  overrides: Readonly<Record<string, boolean>>,
  fileKey: string,
): Record<string, boolean> {
  if (overrides[fileKey] === false) return { ...overrides };
  return { ...overrides, [fileKey]: false };
}
