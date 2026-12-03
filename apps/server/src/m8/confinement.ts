import { lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { isMissing, within } from "../board/files.js";
import { openRepository } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { listWorktrees } from "../orchestration/worktrees.js";
import { workerGitEnvironment } from "./worker-git.js";

const sandbox = "/usr/bin/sandbox-exec";
const protectedPaths = [".git", ".yggdrasill"];
const testNetworkPolicy = [
  "(deny network-outbound)",
  '(allow network-outbound (remote ip "localhost:*") (remote unix-socket))',
].join("\n");
export type ManagedRole = "coordinator" | "task-worker";

const serverFiles = ["agents.json", "secrets.json", "ygg.db", "ygg.db-wal", "ygg.db-shm", "ygg.db-journal"];
const workerReadDenied = [
  ".ssh", ".aws", ".gnupg", ".config/gh", ".kube", ".netrc", ".npmrc", ".pypirc", ".docker/config.json",
];
const workerWriteDenied = [".zshrc", ".bashrc", ".profile", ".zprofile", ".gitconfig", "Library/LaunchAgents"];
type WorkerPaths = { readDenied: string[]; writeDenied: string[] };

async function canonicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error) || dirname(path) === path) throw error;
    return join(await canonicalPath(dirname(path)), basename(path));
  }
}

function pathRules(paths: Iterable<string>, predicate: "literal" | "subpath") {
  return [...new Set(paths)].map(path => `(${predicate} ${JSON.stringify(path)})`).join(" ");
}

async function workerHomePaths(fixtureHome?: string): Promise<WorkerPaths> {
  const homes = [userInfo().homedir, ...(fixtureHome ? [fixtureHome] : [])];
  async function resolvePaths(relative: string[]) {
    const paths = homes.flatMap(home => relative.map(path => join(home, path)));
    return [...paths, ...await Promise.all(paths.map(canonicalPath))];
  }
  const [readDenied, writeDenied] = await Promise.all([
    resolvePaths(workerReadDenied), resolvePaths(workerWriteDenied),
  ]);
  return { readDenied, writeDenied };
}

async function privateServerPaths(serverData: string) {
  const files = serverFiles.map(file => join(serverData, file));
  return [...files, ...await Promise.all(files.map(canonicalPath))];
}

export async function workerProbeDeniedPaths(serverData: string): Promise<string[]> {
  const [home, privateFiles] = await Promise.all([workerHomePaths(), privateServerPaths(serverData)]);
  return [serverData, ...privateFiles, ...home.readDenied, ...home.writeDenied];
}

function policy(repositoryPaths: string[], dataDir: string, privateFiles: string[], worktree?: string,
  checkScratch?: string, worker?: WorkerPaths): string {
  // A managed worktree lives inside the common Git directory. Reapply denies
  // below the exception, including any other checkout nested inside it.
  const reserved = [
    dataDir, ...privateFiles, ...(worker?.writeDenied ?? []),
    ...(worktree ? [
      ...(checkScratch ? [".git"] : protectedPaths).map(path => join(worktree, path)),
      ...repositoryPaths.filter(path => within(worktree, path)),
    ] : []),
  ];
  const parents = new Set<string>();
  for (const path of [...repositoryPaths, ...reserved, ...(worker?.readDenied ?? [])]) {
    // Moving an ancestor would otherwise move protected files out of the policy.
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) parents.add(parent);
  }
  return [
    "(version 1)",
    "(allow default)",
    ...(checkScratch ? [
      "(deny file-write*)",
      `(allow file-write* (subpath ${JSON.stringify(checkScratch)}) (literal "/dev/null"))`,
    ] : []),
    `(deny file-write* ${pathRules(repositoryPaths, "subpath")})`,
    ...(worktree ? [`(allow file-write* ${pathRules([worktree], "subpath")})`] : []),
    `(deny file-write* ${pathRules(reserved, "subpath")})`,
    `(deny file-write-unlink ${pathRules(parents, "literal")})`,
    `(deny file-read-data ${pathRules(privateFiles, "literal")})`,
    ...(worker ? [
      `(deny file-read-data ${pathRules(worker.readDenied, "subpath")})`,
      `(deny file-write-unlink ${pathRules(worker.readDenied, "subpath")})`,
    ] : []),
    "(deny file-write-setugid)",
  ].join("\n");
}

let supported: boolean | undefined;
function supportsConfinement(): boolean {
  return supported ??= process.platform === "darwin" &&
    Bun.spawnSync([sandbox, "-p", "(version 1) (allow default) (deny file-write*)", "/usr/bin/true"], {
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    }).exitCode === 0;
}

export async function scratchEnvironment(scratch: string) {
  const cache = join(scratch, "cache");
  const state = join(scratch, "state");
  await Promise.all([mkdir(cache), mkdir(state)]);
  return {
    TMPDIR: scratch, TMP: scratch, TEMP: scratch, XDG_CACHE_HOME: cache, XDG_STATE_HOME: state,
  };
}

export async function confine(role: ManagedRole | "integration-check", cwd: string, projectPath: string, dataDir: string,
  sessionId: string, fixtureHome?: string) {
  if (!supportsConfinement()) {
    if (role === "coordinator") throw new ApiError(409, "Coordinator requires the macOS filesystem sandbox");
    if (role === "integration-check") throw new ApiError(409, "Integration checks require the macOS filesystem sandbox");
    throw new ApiError(409, "Task workers require the macOS filesystem sandbox");
  }
  const repo = await openRepository(projectPath);
  const serverData = await realpath(dataDir);
  const checkoutPaths = await Promise.all((await listWorktrees(repo)).map(({ path }) => canonicalPath(path)));
  const worker = role !== "coordinator" ? await realpath(cwd) : undefined;
  if (worker && (worker !== cwd || worker === repo.root || !checkoutPaths.includes(worker) ||
      dirname(worker) !== join(repo.commonDir, "yggdrasill", "worktrees"))) {
    throw new ApiError(409, "Task filesystem confinement requires a managed worktree");
  }
  const repositoryPaths = [repo.root, repo.commonDir, ...checkoutPaths.filter(path => path !== worker)];
  const privateFiles = await privateServerPaths(serverData);
  const tempRoot = await realpath(tmpdir());
  if ([...repositoryPaths, serverData].some(path => within(path, tempRoot))) {
    throw new ApiError(409, "The agent needs a temporary directory outside the repository and server data");
  }
  const scratch = await mkdtemp(join(tempRoot, `ygg-${sessionId}-`));
  const dispose = () => rm(scratch, { recursive: true, force: true }).catch(() => {});
  try {
    const env = await scratchEnvironment(scratch);
    const integration = role === "integration-check";
    const hooks = join(scratch, "git-hooks");
    const workerOnly = role === "task-worker" ? {
      paths: await workerHomePaths(fixtureHome), env: await workerGitEnvironment(cwd, hooks),
    } : undefined;
    workerOnly?.paths.writeDenied.push(hooks);
    const filesystemPolicy = policy(repositoryPaths, serverData, privateFiles, worker,
      integration ? scratch : undefined, workerOnly?.paths);
    return {
      command: sandbox,
      args: ["-p", integration ? `${filesystemPolicy}\n${testNetworkPolicy}` : filesystemPolicy],
      setupLauncher: integration ? { command: sandbox, args: ["-p", filesystemPolicy] } : undefined,
      env: { ...env, ...workerOnly?.env, YGG_CONFINED: "1" },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export async function isWorkerEditLocation(root: string, location: string): Promise<boolean> {
  if (!location || location.includes("\0") || location.split("/").includes("..")) return false;
  const permitted = (path: string) => path !== root && within(root, path) &&
    protectedPaths.every(prefix => !within(join(root, prefix), path));
  let path = isAbsolute(location) ? resolve(location) : resolve(root, location);
  if (!permitted(path)) return false;
  while (path !== root) {
    try {
      const entry = await lstat(path);
      if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink !== 1)) return false;
      return (await realpath(path)) === path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      path = resolve(path, "..");
      if (path !== root && !permitted(path)) return false;
    }
  }
  return true;
}
