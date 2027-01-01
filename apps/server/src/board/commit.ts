import { access, lstat, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { boardFile, boardPath, isMissing } from "./files.js";
import { BoardError, repositoryEnv, gitLine, withGitProcess } from "./git.js";
import { boardPosition, boardRef, checkoutBranch, optionalTip } from "./ref.js";
import { commitIdentity } from "../m8/candidate-record.js";

const progressMarkers = ["rebase-merge", "rebase-apply", "MERGE_HEAD"];

// Every Board write runs this twice, so its independent Git reads share one round of processes.
async function checkBranch(root: string): Promise<string> {
  const [branch, markerPaths, unmerged] = await Promise.all([
    checkoutBranch(root),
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
  if (!branch) throw new BoardError(409, "Cannot commit the Board on a detached HEAD");
  if (unmerged) {
    throw new BoardError(409, "Cannot commit a conflicted board.json");
  }
  if (await boardPath(root, boardFile) !== join(root, boardFile)) throw new BoardError(409, "Cannot commit a symlinked Board path");
  const entry = await lstat(join(root, boardFile)).catch(error => {
    if (!isMissing(error)) throw error;
  });
  if (entry && !entry.isFile()) throw new BoardError(409, "board.json must be a regular file");
  return branch;
}

async function plumbing(root: string, args: string[], stdin?: string, index?: string, authorize?: () => void,
  identity?: Record<string, string>) {
  return withGitProcess(async () => {
    authorize?.();
    const child = Bun.spawn(["git", "-C", root, "-c", "core.hooksPath=/dev/null",
      "-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost", ...args], {
      env: { ...repositoryEnv(), ...(index && { GIT_INDEX_FILE: index }), ...identity },
      stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "ignore",
    });
    const result = await new Response(child.stdout).text();
    if (await child.exited) throw new BoardError(409, "Git could not save the Board. Refresh the Board and check the branch");
    return result.trim();
  });
}

// Construct a tree without ever borrowing or refreshing the registered index.
async function withBoard(root: string, parent: string, blob: string) {
  const directory = await mkdtemp(join(tmpdir(), "ygg-board-index-"));
  try {
    const index = join(directory, "index");
    const git = (...args: string[]) => plumbing(root, args, undefined, index);
    await git("read-tree", parent || "--empty");
    await git("update-index", "--add", "--cacheinfo", `100644,${blob},${boardFile}`);
    return await git("write-tree");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function startBoardWrite(root: string) {
  const branch = await checkBranch(root);
  return boardTarget(root, branch);
}

export async function boardTarget(root: string, branch: string) {
  const ref = boardRef(branch);
  const [head, sha] = await Promise.all([optionalTip(root, "refs/heads/" + branch), optionalTip(root, ref)]);
  const position = await boardPosition(root, head, sha);
  return { root, branch, ref, head, sha, position };
}

type Write = Awaited<ReturnType<typeof startBoardWrite>>;

export async function saveBoard(write: Write, edit: { source: string; summary: string } | "keep_board" | "use_branch",
  authorize?: () => void) {
  const { root, branch, ref, head, sha, position } = write;
  const resolving = typeof edit === "string";
  const parent = sha || head;
  const tree = resolving ? (edit === "keep_board" ? sha : head) + "^{tree}" :
    await withBoard(root, parent, await plumbing(root, ["hash-object", "-w", "--stdin"], edit.source));
  const base = !resolving && position.state === "diverged" ? position.previous : position.base;
  const pending = edit === "use_branch" ? 0 : edit === "keep_board" ? 1 : position.pending + 1;
  const summary = resolving ? (edit === "keep_board" ? "Keep Board edits" : "Use branch Board") : edit.summary;
  const commit = await plumbing(root, ["commit-tree", tree, ...(parent ? ["-p", parent] : []),
    ...(resolving && head ? ["-p", head] : []), "-m", summary,
    "-m", `Ygg-Board-Base: ${base || "none"}\nYgg-Board-Pending: ${pending}`]);
  if (await checkBranch(root) !== branch) throw new BoardError(409, "The checkout changed branches during the Board write");
  const zero = "0".repeat(commit.length);
  // Verify the branch and the exact ref read before applying the edit, including
  // first creation. A crash leaves either the previous commit or its successor.
  await plumbing(root, ["update-ref", "--stdin", "-m", "Save local Board"],
    `verify refs/heads/${branch} ${head || zero}\noption no-deref\nupdate ${ref} ${commit} ${sha || zero}\n`, undefined, authorize);
}

export async function publicationCommit({ root, head, position }: Write) {
  const [tree, { author, committer }] = await Promise.all([withBoard(root, head, position.refBlob), commitIdentity(root)]);
  // This commit is public, so it carries the person's identity like a Merge does.
  return plumbing(root, ["commit-tree", tree, "-p", head, "-m", "Publish Board edits"], undefined, undefined, undefined, {
    GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email,
  });
}
