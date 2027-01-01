import { access, lstat, mkdir, realpath, rmdir } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { within } from "../board/files.js";
import { git, gitFields, gitLine, openRepository, type Repository } from "../board/git.js";
import { checkoutsRoot, isCheckoutPlace, legacyCheckouts, projectFolder } from "./checkout-place.js";

export class WorktreeError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Worktree = { path: string; branch?: string; detached: boolean };
type ManagedWorktree = { id: string; path: string; branch: string | null };
export type MergeResult =
  | { status: "merged" }
  | { status: "nothing_to_merge" }
  | { status: "conflict"; files: string[] };

const busyRepositories = new Map<string, Promise<void>>();

export async function mutateWorktrees<T>(projectPath: string, action: (repo: Repository) => Promise<T>, wait = false): Promise<T> {
  const repo = await openRepository(projectPath);
  let busy: Promise<void> | undefined;
  while ((busy = busyRepositories.get(repo.commonDir))) {
    if (!wait) throw new WorktreeError(409, "Repository is busy");
    await busy;
  }
  const { promise, resolve } = Promise.withResolvers<void>();
  busyRepositories.set(repo.commonDir, promise);
  try {
    return await action(repo);
  } finally {
    busyRepositories.delete(repo.commonDir);
    resolve();
  }
}

const lockWaitMs = 3000;

/** Waits briefly for the Git command that holds these locks. Returns the lock files that remain. */
export async function waitForLocks(root: string, names: string[]): Promise<string[]> {
  const locks = await Promise.all(names.map(name =>
    gitLine(root, "rev-parse", "--path-format=absolute", "--git-path", `${name}.lock`)));
  const end = Date.now() + lockWaitMs;
  while (true) {
    const present = await Promise.all(locks.map(lock => access(lock).then(() => true, () => false)));
    const held = locks.filter((_, index) => present[index]);
    if (!held.length || Date.now() >= end) return held;
    await Bun.sleep(25);
  }
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function validateId(id: string): void {
  if (!idPattern.test(id)) throw new WorktreeError(400, "Invalid worktree ID");
}

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/** Where a new checkout of this repository goes. */
async function newCheckoutPath(repo: Repository, mainRoot: string, id: string): Promise<string> {
  validateId(id);
  const root = await checkoutsRoot();
  // The sandbox closes the whole folder, so it may neither lie in the project nor hold it.
  if (root.split(sep).includes(".git") ||
      [repo.root, mainRoot, repo.commonDir].some(path => within(path, root) || within(root, path))) {
    throw new WorktreeError(409, "The checkout folder (YGG_WORKTREE_DIR) must be outside the project and every .git folder");
  }
  const folder = join(root, projectFolder(repo.commonDir));
  await mkdir(folder).catch(error => {
    if (error.code !== "EEXIST") throw error;
  });
  if (!(await lstat(folder)).isDirectory()) throw new WorktreeError(409, "Invalid worktrees directory");
  return join(folder, id);
}

export async function listWorktrees(repo: Repository): Promise<Worktree[]> {
  const output = await git(repo.root, "worktree", "list", "--porcelain", "-z");
  return output.split("\0\0").filter(Boolean).map(block => {
    const [path, ...fields] = block.split("\0");
    return {
      path: path.slice("worktree ".length),
      branch: fields.find(field => field.startsWith("branch "))?.slice("branch ".length),
      detached: fields.includes("detached"),
    };
  });
}

/** Git's entry for the server's checkout with this ID, in the present place or the earlier one. */
function findCheckout(worktrees: Worktree[], root: string, commonDir: string, id: string): Worktree | undefined {
  // The first porcelain entry represents the repository's main worktree.
  const matches = worktrees.slice(1).filter(entry => basename(entry.path) === id && isCheckoutPlace(root, commonDir, entry.path));
  if (matches.length > 1) throw new WorktreeError(409, "Worktree ID matches more than one checkout");
  return matches[0];
}

function managedWorktree(worktree: Worktree | undefined): ManagedWorktree | undefined {
  if (!worktree) return;
  const id = basename(worktree.path);
  if (worktree.branch === `refs/heads/ygg/${id}`) return { id, path: worktree.path, branch: `ygg/${id}` };
  if (worktree.detached) return { id, path: worktree.path, branch: null };
}

export async function requireManagedWorktree(repo: Repository, worktrees: Worktree[], id: string) {
  validateId(id);
  const root = await checkoutsRoot();
  const worktree = managedWorktree(findCheckout(worktrees, root, repo.commonDir, id));
  if (!worktree) throw new WorktreeError(404, "Worktree not found");
  // A link on the way could lead a commit or a removal elsewhere.
  const from = within(repo.commonDir, worktree.path) ? repo.commonDir : root;
  for (let path = worktree.path; path !== from; path = dirname(path)) {
    const entry = await statIfPresent(path);
    if (entry && !entry.isDirectory()) throw new WorktreeError(409, "Invalid worktree directory");
  }
  return worktree;
}

/** Removes a checkout, and the project's folder for checkouts once it is empty. */
async function removeCheckout(repo: Repository, path: string, force: boolean): Promise<void> {
  await git(repo.root, "worktree", "remove", ...(force ? ["--force"] : []), "--", path);
  if (!within(repo.commonDir, path)) await rmdir(dirname(path)).catch(() => {});
}

export function worktreeStatus(path: string) {
  return git(path, "--no-optional-locks", "status",
    "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none");
}

async function gitConfigValue(path: string, key: string): Promise<string | undefined> {
  try {
    const value = (await gitLine(path, "config", "--get", key)).trim();
    return value || undefined;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 1) return undefined;
    throw error;
  }
}

function firstTaskLine(task: string | undefined): string {
  const line = task?.split(/\r?\n/).map(part => part.trim()).find(Boolean);
  return line || "uncommitted changes";
}

type WorkerCommit = {
  subject: string;
  serverManaged?: boolean;
  /** Commits the merge the server opened here, as the worker left the files. */
  merging?: boolean;
};
const runSubject = (id: string, task: string | undefined) => `ygg worker ${id}: ${firstTaskLine(task)}`;

export async function commitPendingChanges(
  repo: Repository,
  worktrees: Worktree[],
  worktree: ManagedWorktree,
  { subject, serverManaged = false, merging = false }: WorkerCommit,
): Promise<string> {
  const { id, path, branch } = worktree;
  if (!branch || branch !== `ygg/${id}`) {
    throw new WorktreeError(409, "Snapshot worktrees cannot be committed");
  }
  const worker = await openRepository(path);
  const mainRoot = await realpath(worktrees[0].path);
  const workerGitDir = await realpath(await gitLine(worker.root, "rev-parse", "--absolute-git-dir"));
  if (
    worker.commonDir !== repo.commonDir ||
    worker.root === mainRoot ||
    worker.root === repo.root ||
    workerGitDir === repo.commonDir ||
    await gitLine(worker.root, "symbolic-ref", "HEAD").catch(() => undefined) !== `refs/heads/${branch}`
  ) {
    throw new WorktreeError(409, "Worker worktree has changed");
  }
  // A merge is committed even if its result equals the branch, because it records the target.
  if (!merging && !await worktreeStatus(worker.root)) return branch;
  if (!merging && await git(worker.root, "diff", "--name-only", "--diff-filter=U", "-z")) {
    throw new WorktreeError(409, "Worker worktree has unresolved conflicts");
  }
  await git(worker.root, "add", "--all");
  if (!merging && !await git(worker.root, "diff", "--cached", "--name-only", "-z")) return branch;

  const [userName, userEmail] = await Promise.all([
    gitConfigValue(worker.root, "user.name"),
    gitConfigValue(worker.root, "user.email"),
  ]);
  const commitArgs = ["-c", "commit.gpgsign=false"];
  if (serverManaged) commitArgs.push("-c", "core.hooksPath=/dev/null");
  if (!userName) commitArgs.push("-c", "user.name=Yggdrasill");
  if (!userEmail) commitArgs.push("-c", "user.email=ygg@localhost");

  await git(worker.root, ...commitArgs, "commit", "--cleanup=whitespace", "-m", subject);
  return branch;
}

async function worktreeBase(repo: Repository, branch: string): Promise<string | undefined> {
  try {
    const configured = (await gitLine(repo.root, "config", "--local", "--get", `branch.${branch}.ygg-base`)).trim();
    if (configured) return configured;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === 1)) throw error;
  }
  // Earlier worktrees were created from HEAD without a saved base.
  const reflog = await gitLine(repo.root, "reflog", "show", "--format=%H%x00%gs", `refs/heads/${branch}`).catch(() => "");
  const [commit, action] = reflog.split("\n").at(-1)?.split("\0") ?? [];
  return action === "branch: Created from HEAD" && commit ? commit : undefined;
}

export async function readManagedWorktrees(repo: Repository, paths: ReadonlySet<string>) {
  const worktrees = await listWorktrees(repo);
  const root = await checkoutsRoot();
  const managed = [];
  // Activity already has the exact session path, so it needn't resolve an ID.
  for (const entry of worktrees.slice(1)) {
    const { path } = entry;
    if (!paths.has(path) || !isCheckoutPlace(root, repo.commonDir, path)) continue;
    const id = basename(path);
    if (!idPattern.test(id) || await realpath(path).catch(() => undefined) !== path) continue;
    const worktree = managedWorktree(entry);
    if (worktree) managed.push(worktree);
  }
  return { mainPath: worktrees[0].path, managed };
}

export async function findWorktreeProject(projectPaths: string[], id: string): Promise<string> {
  validateId(id);
  const root = await checkoutsRoot();
  let project: string | undefined;
  const visited = new Set<string>();
  for (const path of projectPaths) {
    const repo = await openRepository(path).catch(() => undefined);
    if (!repo || visited.has(repo.commonDir)) continue;
    visited.add(repo.commonDir);

    if (managedWorktree(findCheckout(await listWorktrees(repo), root, repo.commonDir, id))) {
      if (project) throw new WorktreeError(409, "Worktree ID matches more than one repository");
      project = repo.root;
    }
  }
  if (!project) throw new WorktreeError(404, "Worktree not found");
  return project;
}

async function addWorktree(projectPath: string, id: string, snapshot: boolean, commit = "HEAD", serverManaged = false): Promise<ManagedWorktree> {
  return mutateWorktrees(projectPath, async repo => {
    const path = await newCheckoutPath(repo, (await listWorktrees(repo))[0].path, id);
    if (await statIfPresent(path) || await statIfPresent(join(legacyCheckouts(repo.commonDir), id))) {
      throw new WorktreeError(409, "Worktree path already exists");
    }
    const branch = snapshot ? null : `ygg/${id}`;
    const base = branch ? await gitLine(repo.root, "rev-parse", commit) : commit;
    const gitOptions = serverManaged ? ["-c", "core.hooksPath=/dev/null"] : [];
    if (snapshot && serverManaged) gitOptions.push("-c", "core.sparseCheckout=false");
    const existing = serverManaged && branch
      ? await gitLine(repo.root, "rev-parse", "--verify", `refs/heads/${branch}`).catch(() => undefined)
      : undefined;
    if (existing && existing !== base) throw new WorktreeError(409, "Task branch no longer matches its dispatch base");
    const checkout = existing && branch ? [branch] : [base];
    await git(repo.root, ...gitOptions, "worktree", "add", ...(branch ? existing ? [] : ["-b", branch] : ["--detach"]),
      "--", path, ...checkout);
    if (branch) {
      try {
        await git(repo.root, "config", "--local", `branch.${branch}.ygg-base`, base);
      } catch (error) {
        await removeCheckout(repo, path, true).catch(() => {});
        await git(repo.root, "branch", "-D", "--", branch).catch(() => {});
        throw error;
      }
    }
    return { id, path, branch };
  }, true);
}

export function createWorktree(projectPath: string, id: string): Promise<ManagedWorktree> {
  return addWorktree(projectPath, id, false);
}

export function createTaskWorktree(projectPath: string, id: string, base: string): Promise<ManagedWorktree> {
  return addWorktree(projectPath, id, false, base, true);
}

export function createSnapshotWorktree(projectPath: string, id: string, commit?: string): Promise<ManagedWorktree> {
  return addWorktree(projectPath, id, true, commit);
}

export function createIntegrationWorktree(projectPath: string, id: string, commit: string): Promise<ManagedWorktree> {
  return addWorktree(projectPath, `integration-${id}`, true, commit, true);
}

export async function findTaskWorktree(projectPath: string, id: string, branch: string) {
  const repo = await openRepository(projectPath);
  const tree = await requireManagedWorktree(repo, await listWorktrees(repo), id);
  if (tree.branch !== branch || await realpath(tree.path).catch(() => undefined) !== tree.path ||
      await gitLine(tree.path, "symbolic-ref", "--quiet", "HEAD").catch(() => "") !== `refs/heads/${branch}` ||
      (await openRepository(tree.path)).commonDir !== repo.commonDir) {
    throw new WorktreeError(409, "Task worktree or branch changed");
  }
  return tree;
}

export function finishWorkerWorktree(projectPath: string, id: string, task: string | undefined,
  managed?: { base: string; subject: string; merging: boolean }): Promise<string> {
  return mutateWorktrees(projectPath, async repo => {
    const worktrees = await listWorktrees(repo);
    const worktree = await requireManagedWorktree(repo, worktrees, id);
    const branch = await commitPendingChanges(repo, worktrees, worktree,
      managed ? { ...managed, serverManaged: true } : { subject: runSubject(id, task) });
    const base = managed?.base ?? await worktreeBase(repo, branch);
    if (!base) throw new WorktreeError(409, "Worker worktree base is missing");
    return (await gitLine(worktree.path, "diff", "--shortstat", "--no-ext-diff", "--no-textconv",
      `${base}..refs/heads/${branch}`, "--")).trim();
  }, true);
}

export function mergeWorktree(projectPath: string, id: string, task?: string): Promise<MergeResult> {
  return mutateWorktrees(projectPath, async repo => {
    const worktrees = await listWorktrees(repo);
    const worktree = await requireManagedWorktree(repo, worktrees, id);
    if (!worktree.branch) throw new WorktreeError(409, "Snapshot worktrees cannot be merged");

    const main = await openRepository(worktrees[0].path);
    if (repo.commonDir !== main.commonDir) throw new WorktreeError(409, "Main worktree has changed");
    if (await worktreeStatus(main.root)) {
      throw new WorktreeError(409, "Main worktree is dirty");
    }
    if (!await gitLine(main.root, "symbolic-ref", "--quiet", "HEAD").catch(() => undefined)) {
      throw new WorktreeError(409, "Main worktree must be on a branch");
    }
    const mergeHead = await gitLine(main.root, "rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD");
    if (await statIfPresent(mergeHead)) throw new WorktreeError(409, "A merge is already in progress");

    await commitPendingChanges(repo, worktrees, worktree, { subject: runSubject(id, task) });
    const branch = `refs/heads/${worktree.branch}`;
    const base = await worktreeBase(repo, worktree.branch);
    if (!await gitLine(main.root, "rev-list", "-1", branch, "--not", "HEAD", ...(base ? [base] : []))) {
      return { status: "nothing_to_merge" };
    }

    try {
      await git(main.root, "-c", "rerere.enabled=false", "merge", "--no-ff", "--no-edit",
        "--no-autostash", "--no-overwrite-ignore", branch);
      return { status: "merged" };
    } catch (error) {
      let files: string[] = [];
      if (await statIfPresent(mergeHead)) {
        try {
          files = gitFields(await git(main.root, "diff", "--name-only", "--diff-filter=U", "-z"));
        } finally {
          await git(main.root, "merge", "--abort");
        }
      }
      if (files.length) return { status: "conflict", files };
      throw error;
    }
  });
}

export function discardWorktree(projectPath: string, id: string, wait = false): Promise<void> {
  return mutateWorktrees(projectPath, async repo => {
    const worktree = await requireManagedWorktree(repo, await listWorktrees(repo), id);
    await removeCheckout(repo, worktree.path, true);
    if (worktree.branch) await git(repo.root, "branch", "-D", "--", worktree.branch);
  }, wait);
}

export function removeLandedWorktree(projectPath: string, id: string, tip: string, verifyLanding: () => Promise<void>): Promise<void> {
  return mutateWorktrees(projectPath, async repo => {
    validateId(id);
    const root = await checkoutsRoot();
    const branch = `refs/heads/ygg/${id}`;
    const worktrees = await listWorktrees(repo);
    const registered = findCheckout(worktrees, root, repo.commonDir, id);
    const path = registered?.path;
    if (worktrees.some(entry => entry.branch === branch && entry.path !== path)) {
      throw new WorktreeError(409, "The worker branch is checked out elsewhere");
    }
    // A folder that Git doesn't list, in either place, is not the server's to delete.
    const unlisted = path ? [] : [join(root, projectFolder(repo.commonDir), id), join(legacyCheckouts(repo.commonDir), id)];
    if ((await Promise.all(unlisted.map(statIfPresent))).some(Boolean) ||
        (path && (registered!.branch !== branch || !(await statIfPresent(path))?.isDirectory() ||
          await realpath(path) !== path || (await openRepository(path)).commonDir !== repo.commonDir ||
          await gitLine(path, "symbolic-ref", "--quiet", "HEAD") !== branch))) {
      throw new WorktreeError(409, "The worker checkout could not be verified");
    }
    const current = await gitLine(repo.root, "rev-parse", "--verify", "--quiet", branch).catch(error => {
      if (error.code !== 1) throw error;
    });
    if (!path && !current) return;
    if (current !== tip) throw new WorktreeError(409, "The worker branch moved after the candidate was built");
    await verifyLanding();
    if (path) {
      // Ignored files, such as installed dependencies, go with the checkout.
      if (await git(path, "--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1",
          "--untracked-files=all", "--ignore-submodules=none")) {
        throw new WorktreeError(409, "The worker checkout contains uncommitted files or changes");
      }
      const index = gitFields(await git(path, "ls-files", "-v", "-z"));
      if (index.some(file => /^[a-zS] /.test(file))) {
        throw new WorktreeError(409, "The worker index can hide local changes");
      }
      await removeCheckout(repo, path, false);
    }
    await gitLine(repo.root, "update-ref", "-d", branch, tip);
  }, true);
}

export function discardSnapshotWorktree(projectPath: string, id: string, beforeRemove?: (path: string) => void): Promise<void> {
  return mutateWorktrees(projectPath, async repo => {
    const worktrees = await listWorktrees(repo);
    const worktree = await requireManagedWorktree(repo, worktrees, id).catch(error => {
      if (!(error instanceof WorktreeError) || error.status !== 404) throw error;
    });
    if (!worktree) return;
    if (worktree.branch) throw new WorktreeError(409, "Expected a snapshot worktree");
    if (beforeRemove) {
      // A stale Git entry can outlive the checkout and a new directory can take its place.
      const snapshot = await openRepository(worktree.path);
      if (snapshot.root !== worktree.path || snapshot.root === repo.root || snapshot.commonDir !== repo.commonDir ||
          worktrees.some(other => other.path !== worktree.path && within(worktree.path, other.path))) {
        throw new WorktreeError(409, "The snapshot checkout could not be verified");
      }
      beforeRemove(worktree.path);
    }
    await removeCheckout(repo, worktree.path, true);
  }, true);
}
