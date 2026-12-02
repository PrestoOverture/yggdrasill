import { access, lstat, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { boardFile, boardPath, isMissing } from "./files.js";
import { BoardError, gitLine, repositoryEnv } from "./git.js";

async function checkBranch(root: string): Promise<string> {
  const branch = await gitLine(root, "symbolic-ref", "--quiet", "HEAD").catch(() => "");
  for (const marker of ["rebase-merge", "rebase-apply", "MERGE_HEAD"]) {
    const path = await gitLine(root, "rev-parse", "--path-format=absolute", "--git-path", marker);
    if (await access(path).then(() => true, error => {
      if (!isMissing(error)) throw error;
      return false;
    })) throw new BoardError(409, `Cannot commit the Board while a ${marker === "MERGE_HEAD" ? "merge" : "rebase"} is in progress`);
  }
  if (!branch.startsWith("refs/heads/")) throw new BoardError(409, "Cannot commit the Board on a detached HEAD");
  if (await gitLine(root, "ls-files", "--unmerged", "--", boardFile)) {
    throw new BoardError(409, "Cannot commit a conflicted board.json");
  }
  const entry = await lstat(join(root, boardFile)).catch(error => {
    if (!isMissing(error)) throw error;
  });
  if (entry && !entry.isFile()) throw new BoardError(409, "board.json must be a regular file");
  return branch;
}

export async function beginBoardCommit(root: string, path: string) {
  if (path !== join(root, boardFile)) throw new BoardError(409, "Cannot commit a symlinked Board path");
  const branch = await checkBranch(root);
  const read = () => readFile(path).catch(error => {
    if (!isMissing(error)) throw error;
    return null;
  });
  const before = await read();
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
      await git("read-tree", ...(parent ? [parent] : ["--empty"]));
      const blob = await git("hash-object", "-w", "--no-filters", "--", temporary);
      await git("update-index", "--add", "--cacheinfo", `100644,${blob},${boardFile}`);
      const tree = await git("write-tree");
      const commit = await git("commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `ygg board: ${summary}`);
      if (await checkBranch(root) !== branch) throw new BoardError(409, "The checkout changed branches during the Board write");
      if (await boardPath(root, boardFile) !== path) throw new BoardError(409, "The Board path changed during the write");
      const current = await read();
      if (before ? !current?.equals(before) : current !== null) {
        throw new BoardError(409, "board.json changed during the Board write");
      }
      const old = parent || "0".repeat(commit.length);
      await git("update-ref", "-m", "ygg board", branch, commit, old);
      try {
        await rename(temporary, path);
      } catch (error) {
        await git("update-ref", "-m", "restore branch after failed Board write", branch, old, commit);
        throw error;
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
}
