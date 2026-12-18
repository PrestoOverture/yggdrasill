import { randomUUID } from "node:crypto";
import { access, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { boardSchema } from "@ygg/protocol";
import { boardFile, boardPath, isMissing } from "./files.js";
import { BoardError, gitBytes, gitLine, isCommitId, repositoryEnv } from "./git.js";

const progressMarkers = ["rebase-merge", "rebase-apply", "MERGE_HEAD"];

// Every Board write runs this twice, so its independent Git reads share one round of processes.
async function checkBranch(root: string): Promise<string> {
  const [branch, markerPaths, unmerged] = await Promise.all([
    gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(() => ""),
    gitLine(root, "rev-parse", "--path-format=absolute", ...progressMarkers.flatMap(marker => ["--git-path", marker])),
    gitLine(root, "ls-files", "--unmerged", "--", boardFile),
  ]);
  const paths = markerPaths.split("\n");
  if (paths.length !== progressMarkers.length) throw new BoardError(409, "Git could not report the repository state");
  for (const [index, marker] of progressMarkers.entries()) {
    if (await access(paths[index]).then(() => true, error => {
      if (!isMissing(error)) throw error;
      return false;
    })) throw new BoardError(409, `Cannot commit the Board while a ${marker === "MERGE_HEAD" ? "merge" : "rebase"} is in progress`);
  }
  if (!branch.startsWith("refs/heads/")) throw new BoardError(409, "Cannot commit the Board on a detached HEAD");
  if (unmerged) {
    throw new BoardError(409, "Cannot commit a conflicted board.json");
  }
  const entry = await lstat(join(root, boardFile)).catch(error => {
    if (!isMissing(error)) throw error;
  });
  if (entry && !entry.isFile()) throw new BoardError(409, "board.json must be a regular file");
  return branch;
}

function readCheckout(path: string) {
  return readFile(path).catch(error => {
    if (!isMissing(error)) throw error;
    return null;
  });
}

function sameBoardFile(expected: Buffer | null, actual: Buffer | null) {
  return expected === null ? actual === null : actual !== null && expected.equals(actual);
}

async function boardBlob(root: string, commit: string) {
  if (!commit) return "";
  return /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(await gitLine(root, "ls-tree", commit, "--", boardFile))?.[1] ?? "";
}

// Keeps `git status` and Land's clean-checkout check quiet after a Board commit: the person's index entry
// for board.json follows the branch only while it still holds the previous committed Board.
async function followBoardInIndex(root: string, previous: string, next: string) {
  try {
    const [entry, before, after] = await Promise.all([
      gitLine(root, "ls-files", "--stage", "--", boardFile), boardBlob(root, previous), boardBlob(root, next),
    ]);
    const staged = /^100(?:644|755) ([a-f0-9]+) 0\t/.exec(entry)?.[1] ?? "";
    if (staged !== before || !after) return;
    await gitLine(root, "update-index", "--add", "--cacheinfo", `100644,${after},${boardFile}`);
  } catch {
    // A locked or unreadable index stays as it is; Git status then shows the older staged Board.
  }
}

export async function beginBoardCommit(root: string, path: string, beforeRefUpdate?: () => void | Promise<void>) {
  if (path !== join(root, boardFile)) throw new BoardError(409, "Cannot commit a symlinked Board path");
  const branch = await checkBranch(root);
  const before = await readCheckout(path);
  const parent = await gitLine(root, "rev-parse", "--verify", branch).catch(() => "");
  return async (temporary: string, summary: string) => {
    const directory = await mkdtemp(join(tmpdir(), "ygg-board-index-"));
    try {
      const env = { ...repositoryEnv(), GIT_INDEX_FILE: join(directory, "index") };
      async function git(...args: string[]): Promise<string> {
        const process = Bun.spawn(["git", "-C", root, "-c", "core.hooksPath=/dev/null",
          "-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost", ...args], {
          env, stdin: "ignore", stdout: "pipe", stderr: "ignore",
        });
        const result = await new Response(process.stdout).text();
        if (await process.exited) throw new BoardError(409, "Git could not commit the Board. Check the branch and Git settings");
        return result.trim();
      }
      const [, blob] = await Promise.all([
        git("read-tree", ...(parent ? [parent] : ["--empty"])),
        git("hash-object", "-w", "--no-filters", "--", temporary),
      ]);
      await git("update-index", "--add", "--cacheinfo", `100644,${blob},${boardFile}`);
      const tree = await git("write-tree");
      const commit = await git("commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `ygg board: ${summary}`);
      if (await checkBranch(root) !== branch) throw new BoardError(409, "The checkout changed branches during the Board write");
      if (await boardPath(root, boardFile) !== path) throw new BoardError(409, "The Board path changed during the write");
      if (!sameBoardFile(before, await readCheckout(path))) {
        throw new BoardError(409, "board.json changed during the Board write");
      }
      const old = parent || "0".repeat(commit.length);
      const pending = beforeRefUpdate?.();
      if (pending) await pending;
      await git("update-ref", "-m", "ygg board", branch, commit, old);
      try {
        await rename(temporary, path);
      } catch (error) {
        await git("update-ref", "-m", "restore branch after failed Board write", branch, old, commit);
        throw error;
      }
      await followBoardInIndex(root, parent, commit);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
}

async function committedBoard(root: string, commit: string) {
  if (!commit) return { bytes: null, rev: 0 };
  const entry = await gitLine(root, "ls-tree", commit, "--", boardFile);
  if (!entry) return { bytes: null, rev: 0 };
  const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
  if (!blob) return;
  const bytes = await gitBytes(root, "cat-file", "blob", blob);
  try {
    return { bytes, rev: boardSchema.parse(JSON.parse(bytes.toString("utf8"))).rev };
  } catch {
    return;
  }
}

export async function repairBoardCheckout(root: string): Promise<void> {
  const head = await gitLine(root, "rev-parse", "--verify", "HEAD").catch(() => "");
  if (!isCommitId(head)) return;
  const [parent, subject] = (await gitLine(root, "show", "--no-show-signature", "-s", "--format=%P%x00%s", head)).split("\0");
  if (!subject?.startsWith("ygg board: ") || (parent && !isCommitId(parent))) return;
  if (await gitLine(root, "diff-tree", "--root", "--no-commit-id", "--name-only", "-r", head) !== boardFile) return;
  const path = join(root, boardFile);
  const eligibleBranch = async () => {
    try {
      if (await boardPath(root, boardFile) === path) return await checkBranch(root);
    } catch (error) {
      if (!(error instanceof BoardError)) throw error;
    }
  };
  const branch = await eligibleBranch();
  if (!branch) return;
  const [current, previous] = await Promise.all([committedBoard(root, head), committedBoard(root, parent)]);
  if (!current?.bytes || !previous || current.rev <= previous.rev ||
      !sameBoardFile(previous.bytes, await readCheckout(path))) return;
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporary = join(directory, `board-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, current.bytes, { flag: "wx", mode: 0o600 });
    if (await eligibleBranch() === branch && await gitLine(root, "rev-parse", "--verify", branch) === head &&
        sameBoardFile(previous.bytes, await readCheckout(path))) {
      await rename(temporary, path);
      await followBoardInIndex(root, parent ?? "", head);
    }
  } finally {
    await rm(temporary, { force: true });
  }
}
