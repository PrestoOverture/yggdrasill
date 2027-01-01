import { copyFile, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Project } from "@ygg/protocol";
import { gitFields, repositoryEnv, withGitProcess } from "../board/git.js";
import type { TaskRecord } from "../store/m8.js";
import { openTaskWorktree } from "./task-git.js";

/** The commit a Task's checkout is compared with. During a conflict repair the target's changes aren't the Task's. */
export const checkoutBase = ({ item, conflictRepair }: TaskRecord) =>
  item.worktreeId ? conflictRepair?.started ? conflictRepair.targetSha : item.baseSha : undefined;

export const checkoutPatchLimit = 512 * 1024;
const countLimit = 16 * 1024 * 1024;

async function run(root: string, env: Record<string, string | undefined>, args: string[], limit = countLimit, input?: string) {
  return withGitProcess(async () => {
    const child = Bun.spawn(["git", "-C", root, "--no-pager", "-c", "core.fsmonitor=false", ...args], {
      env, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "ignore",
    });
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let truncated = false;
    try {
      for await (const chunk of child.stdout) {
        chunks.push(chunk.subarray(0, limit - bytes));
        bytes += Math.min(chunk.length, limit - bytes);
        if (bytes >= limit) {
          truncated = true;
          break;
        }
      }
    } finally {
      if (truncated) child.kill();
      if (await child.exited && !truncated) throw new Error(`Could not read the Task checkout with git ${args[0]}`);
    }
    return { output: new TextDecoder().decode(Buffer.concat(chunks, bytes), { stream: truncated }), truncated };
  });
}

/**
 * Looks at a checkout through a copy of its index, in which new files are marked to be added. So the worker's index is
 * neither written nor locked, and a diff against a commit holds uncommitted and untracked files too.
 */
async function withScratchIndex<T>(root: string, read: (env: Record<string, string | undefined>) => Promise<T>) {
  const directory = await mkdtemp(join(tmpdir(), "ygg-index-"));
  try {
    const plain = { ...repositoryEnv(), GIT_OPTIONAL_LOCKS: "0" };
    const index = (await run(root, plain, ["rev-parse", "--path-format=absolute", "--git-path", "index"])).output.replace(/\n$/, "");
    const copy = join(directory, "index");
    const env = { ...plain, GIT_INDEX_FILE: copy };
    const times = await stat(index);
    await copyFile(index, copy);
    // Git hashes a file again when it is as new as the index, so the copy must not look newer than the original.
    await utimes(copy, times.atime, times.mtime);
    // A nested repository is listed as a folder, which cannot be added.
    const added = gitFields((await run(root, env, ["ls-files", "-z", "--others", "--exclude-standard"])).output)
      .filter(path => !path.endsWith("/"));
    if (added.length) {
      await run(root, env, ["--literal-pathspecs", "add", "--intent-to-add", "--pathspec-from-file=-", "--pathspec-file-nul"],
        countLimit, added.map(path => `${path}\0`).join(""));
    }
    return await read(env);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"];

/** How many files differ from `base`, counted the way `git status` lists unstaged ones. */
export function changedFileCount(root: string, base: string) {
  return withScratchIndex(root, async env =>
    gitFields((await run(root, env, [...diff, "--no-renames", "--name-only", "-z", base, "--"])).output).length);
}

export function checkoutPatch(root: string, base: string) {
  return withScratchIndex(root, async env => {
    const { output, truncated } = await run(root, env, [...diff, "--patch", base, "--"], checkoutPatchLimit);
    return { patch: output, truncated };
  });
}

const settled = new Set(["landing", "landed", "cancelled", "discarded"]);

/** What a Task without a candidate has in its checkout now. Undefined when there is no checkout to read. */
export async function unfinishedDiff(project: Project, record: TaskRecord, redact: (text: string, truncated: boolean) => string) {
  const { item } = record;
  const base = checkoutBase(record);
  if (item.candidateSha || !base || settled.has(item.state)) return;
  try {
    const { patch, truncated } = await checkoutPatch((await openTaskWorktree(project, item)).path, base);
    return { patch: redact(patch, truncated), truncated };
  } catch {
    return; // The checkout is gone or in the middle of a Git operation. The commits still say what is there.
  }
}
