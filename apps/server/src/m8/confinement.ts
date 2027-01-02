import { lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { createReportFolder } from "../board/reports.js";
import { tmpdir, userInfo } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { containerEndpoints, type ContainerEndpoints } from "../acceptance/docker-sockets.js";
import { antigravityRoot } from "../agents/antigravity-folders.js";
import { within } from "../board/files.js";
import { openRepository } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { anyLegacyCheckout, checkoutsRoot, isCheckoutPlace, legacyCheckouts } from "../orchestration/checkout-place.js";
import { listWorktrees } from "../orchestration/worktrees.js";
import { workerPackageEnvironment } from "../package-managers.js";
import { coordinatorReadEnvironment } from "./coordinator-reads.js";
import { registerSandbox } from "./sandbox-processes.js";
import { workerAdapter } from "./worker-adapter.js";
import { workerCodexLaunch } from "./worker-codex.js";
import { canonicalPath, regexQuote, workerState } from "./worker-state.js";
import { workerGitEnvironment } from "./worker-git.js";
import { registerWorkerTemp, releaseWorkerTemp, workerTempMarker } from "./worker-temp.js";

export const sandbox = "/usr/bin/sandbox-exec";
const protectedPaths = [".git", ".yggdrasill"];
const coordinatorScratchDir = "coordinator-scratch";
const testNetworkPolicy = [
  "(deny network-outbound)",
  '(allow network-outbound (remote ip "localhost:*") (remote unix-socket))',
].join("\n");
const processAccess = "process-info* mach-priv-task-port mach-task-read mach-task-inspect";
export type ManagedRole = "coordinator" | "task-worker";

const serverFiles = ["agents.json", "secrets.json", "ygg.db", "ygg.db-wal", "ygg.db-shm", "ygg.db-journal"];
export const homeReadDenied = [
  ".ssh", ".aws", ".gnupg", ".config/gh", ".kube", ".netrc", ".npmrc", ".pypirc", ".docker/config.json",
  ".local/share/uv/credentials",
];
const workerWriteDenied = [".zshrc", ".bashrc", ".profile", ".zprofile", ".gitconfig", "Library/LaunchAgents"];
/** The folder agy gets for one session, or the folder of an account for its sign-in, sign-out and check. */
export type AntigravityState = {
  folder: string;
  /** It uses a sign-in of its own, so the Keychain stays out of reach. */
  account: boolean;
  /** The account's sign-in file, which a session of the account reads through a link. */
  signIn?: string;
};
type WorkerOptions = {
  agentId?: string; command?: string; args?: string[]; env?: NodeJS.ProcessEnv; fixtureHome?: string; accountHome?: string;
  antigravity?: AntigravityState;
};
type WorkerPaths = Awaited<ReturnType<typeof workerState>> & { scratch: string; writeDenied: string[] };
// Workers and checks both run code that nobody has reviewed, so one list covers both.
type UnreviewedDenies = { readDenied: string[]; privatePaths: string[]; containers: ContainerEndpoints; checkouts: string[] };
/** The folders that hold checkouts, and the repository this agent works for. */
type Checkouts = { folders: string[]; repository?: { root: string; commonDir: string } };

function privateScratchPaths(serverData: string) {
  // Cover scratch left at Claude's default locations by an older coordinator.
  return withCanonicalPaths([join(serverData, coordinatorScratchDir), "/tmp/claude", `/tmp/claude-${userInfo().uid}`]);
}

// A scratch root that holds the repository itself (for example a clone in Claude's scratchpad) cannot be denied.
function outsideRepository(paths: string[], repositoryPaths: string[]) {
  return paths.filter(path => !repositoryPaths.some(repository => within(path, repository)));
}

export async function privateDataPaths(serverData: string) {
  return [...await privateScratchPaths(serverData), ...await withCanonicalPaths([join(serverData, "acceptance")])];
}

export function pathRules(paths: Iterable<string>, predicate: "literal" | "subpath") {
  return [...new Set(paths)].map(path => `(${predicate} ${JSON.stringify(path)})`).join(" ");
}

function regexRules(patterns: string[]) {
  return patterns.map(pattern => `(regex ${JSON.stringify(pattern)})`).join(" ");
}

export async function withCanonicalPaths(paths: string[]) {
  return [...paths, ...await Promise.all(paths.map(canonicalPath))];
}

export function homePaths(homes: string[], paths: string[]) {
  return withCanonicalPaths(homes.flatMap(home => paths.map(path => join(home, path))));
}

async function unreviewedDenies(serverData: string, repositoryPaths: string[], homes: string[],
  env: NodeJS.ProcessEnv, cwd: string): Promise<Omit<UnreviewedDenies, "checkouts">> {
  const [readDenied, privatePaths, containers] = await Promise.all([
    homePaths(homes, homeReadDenied), privateDataPaths(serverData), containerEndpoints(homes, [process.env, env], cwd),
  ]);
  return { readDenied, privatePaths: outsideRepository(privatePaths, repositoryPaths), containers };
}

export async function privateServerPaths(serverData: string) {
  const files = serverFiles.map(file => join(serverData, file));
  return [...files, ...await Promise.all(files.map(canonicalPath))];
}

export async function workerProbeDeniedPaths(serverData: string): Promise<string[]> {
  const [home, privateFiles] = await Promise.all([
    homePaths([userInfo().homedir], [...homeReadDenied, ...workerWriteDenied]), privateServerPaths(serverData),
  ]);
  return [serverData, ...privateFiles, ...await privateDataPaths(serverData), ...home];
}

// Add this after any network rules, because the last matching rule wins. Seatbelt
// matches addresses only as localhost or any host. Ports 80 and 443 are denied on
// this host alone, so a remote engine there does not cut off the web.
function containerNetworkPolicy({ sockets, directories, ports }: ContainerEndpoints) {
  return `(deny network-outbound ${[
    ...sockets.map(path => `(remote unix-socket (path-literal ${JSON.stringify(path)}))`),
    ...directories.map(path => `(remote unix-socket (subpath ${JSON.stringify(path)}))`),
    ...ports.map(port => `(remote tcp "${port === 80 || port === 443 ? "localhost" : "*"}:${port}")`),
  ].join(" ")})`;
}

function policy(repositoryPaths: string[], dataDir: string, privateFiles: string[], worktree?: string,
  checkScratch?: string, worker?: WorkerPaths, coordinatorScratch?: string, denied?: UnreviewedDenies): string {
  const scratch = checkScratch ?? worker?.scratch;
  // A managed worktree lies in a folder that is closed as a whole. Reapply denies
  // below the exception, including any other checkout nested inside it.
  const reserved = [
    dataDir, ...privateFiles, ...(worker?.writeDenied ?? []),
    ...(denied ? [...denied.readDenied, ...denied.containers.sockets, ...denied.privatePaths] : []),
    ...(scratch ? [join(scratch, workerTempMarker)] : []),
    ...(worktree ? [
      ...(checkScratch ? [".git"] : protectedPaths).map(path => join(worktree, path)),
      ...repositoryPaths.filter(path => within(worktree, path)),
    ] : []),
  ];
  const parents = new Set<string>();
  for (const path of [...repositoryPaths, ...reserved, ...(coordinatorScratch ? [coordinatorScratch] : [])]) {
    // Moving an ancestor would otherwise move protected files out of the policy.
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) parents.add(parent);
  }
  return [
    "(version 1)",
    "(allow default)",
    // Cover both CLI helpers and native LaunchServices calls, including from descendants.
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
    "(deny lsopen)",
    '(deny mach-lookup (global-name "com.apple.lsd.open") (global-name "com.apple.lsd.openurl"))',
    "(deny appleevent-send)",
    // Kills by name or pattern would otherwise reach the person's own processes.
    "(deny signal)",
    "(allow signal (target same-sandbox))",
    // The environment of this server, another agent or the person's programs can hold keys. The sysctl rule and
    // the first operation close it together, and either one alone does not. A task port gives access to the memory.
    `(deny ${processAccess})`,
    `(allow ${processAccess} (target same-sandbox))`,
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    ...(worker ? [
      "(deny file-write*)",
      `(allow file-write* ${pathRules([worker.scratch, ...worker.subpaths], "subpath")} ${pathRules(worker.literals, "literal")} ${regexRules(worker.patterns)})`,
    ] : []),
    ...(checkScratch ? [
      "(deny file-write*)",
      `(allow file-write* (subpath ${JSON.stringify(checkScratch)}) (literal "/dev/null"))`,
    ] : []),
    `(deny file-write* ${pathRules(repositoryPaths, "subpath")})`,
    ...(worktree ? [`(allow file-write* ${pathRules([worktree], "subpath")})`] : []),
    `(deny file-write* ${pathRules(reserved, "subpath")})`,
    ...(coordinatorScratch ? [`(allow file-write* ${pathRules([coordinatorScratch], "subpath")})`] : []),
    `(deny file-write-unlink ${pathRules(parents, "literal")})`,
    `(deny file-read-data ${pathRules(privateFiles, "literal")})`,
    // Unreviewed code reads no checkout but its own. It can list the folders above it, as tools that search upwards do.
    ...(denied && worktree ? [
      `(deny file-read-data ${pathRules(denied.checkouts, "subpath")})`,
      `(allow file-read-data ${pathRules([...denied.checkouts, dirname(worktree)], "literal")} ${pathRules([worktree], "subpath")})`,
    ] : []),
    ...(worker ? [`(deny file-write* ${regexRules(worker.protectedPatterns)})`] : []),
    ...(denied ? [
      `(deny file-read* ${pathRules([dataDir, ...denied.privatePaths], "subpath")} ${pathRules([...privateFiles, ...denied.containers.sockets], "literal")})`,
      `(deny file-read* (require-all (vnode-type SOCKET) (require-any ${pathRules(denied.containers.directories, "subpath")})))`,
      `(deny file-read-data ${pathRules(denied.readDenied, "subpath")})`,
      `(deny file-write-unlink ${pathRules(denied.readDenied, "subpath")})`,
    ] : []),
    "(deny file-write-setugid)",
  ].join("\n");
}

// Add after the other rules. The last matching rule wins, so these open one folder inside denied server data.
async function antigravityRules(serverData: string, homes: string[], state?: AntigravityState) {
  const root = antigravityRoot(serverData);
  const rules = [`(deny file-read* file-write* ${pathRules([root], "subpath")})`];
  if (!state) return rules;
  const { folder, account, signIn } = state;
  // SQLite, which holds agy's conversations, asks about every folder above a database. This allows
  // that and no listing. An account's folder and its sign-in are opened to its own sessions alone.
  const above = [serverData, root, dirname(folder),
    ...(signIn ? [dirname(signIn), dirname(dirname(signIn)), dirname(dirname(dirname(signIn)))] : [])];
  rules.push(
    `(allow file-read* file-write* ${pathRules([folder], "subpath")})`,
    `(allow file-read-metadata ${pathRules(above, "literal")})`,
    // The server writes into these. A link in their place would send that write elsewhere.
    `(deny file-write* ${pathRules([folder, join(folder, "antigravity-cli"), join(folder, "config")], "literal")})`,
    "(deny file-write-setugid file-write-flags file-write-acl)",
  );
  if (signIn) rules.push(`(allow file-read* ${pathRules([signIn], "literal")})`);
  return account ? [...rules, ...await antigravityKeychainRules(homes)] : rules;
}

// agy asks the Keychain even with file storage. A sign-in, sign-out or session of an account must
// never read, replace or delete the sign-in of this computer, so the Keychain is closed to it.
async function antigravityKeychainRules(homes: string[]) {
  const stores = await homePaths(homes, ["Library/Keychains", "Library/Application Support/Antigravity"]);
  return [
    '(deny process-exec (literal "/usr/bin/security"))',
    '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.secd"))',
    `(deny file-read* file-write* ${pathRules(stores, "subpath")})`,
  ];
}

// Keep the installed binary usable while excluding personal customizations, including via an alias.
async function antigravitySettingsRules(homes: string[]) {
  const roots = await homePaths(homes, [".gemini", ".antigravity"]);
  const settings = await homePaths(homes, [
    // The files in config too: a link among them, as a dotfile manager makes, leads out of the folder.
    ".gemini/config", ".gemini/config/mcp_config.json", ".gemini/config/hooks.json",
    ".gemini/GEMINI.md", ".gemini/antigravity-cli/settings.json",
    ".gemini/antigravity/mcp_config.json", ".antigravity/config", ".antigravity/settings.json",
  ]);
  return [`(deny file-write* ${pathRules([...roots, ...settings], "subpath")})`,
    `(deny file-read-data ${pathRules(settings, "subpath")})`];
}

/** Only a free session on an account has a sandbox, protecting other state and personal settings. */
export async function confineFreeAntigravity(dataDir: string, state: AntigravityState, home: string | undefined) {
  if (!supportsConfinement()) throw new ApiError(409, "Antigravity accounts require the macOS sandbox");
  const serverData = await realpath(dataDir);
  const homes = [userInfo().homedir, ...(home ? [resolve(home)] : [])];
  return { command: sandbox, args: ["-p", [
    "(version 1)", "(allow default)",
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
    "(deny lsopen)", "(deny appleevent-send)",
    ...await antigravityRules(serverData, homes, state),
    ...await antigravitySettingsRules(homes),
  ].join("\n")] };
}

let supported: boolean | undefined;
export function supportsConfinement(): boolean {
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
    // zsh writes here-documents to this prefix, by default in /tmp, which the sandbox denies.
    TMPPREFIX: join(scratch, "zsh"),
  };
}

export async function confine(role: ManagedRole | "integration-check", cwd: string, projectPath: string, dataDir: string,
  sessionId: string, options: WorkerOptions = {}) {
  if (!supportsConfinement()) {
    if (role === "coordinator") throw new ApiError(409, "Coordinator requires the macOS filesystem sandbox");
    if (role === "integration-check") throw new ApiError(409, "Integration checks require the macOS filesystem sandbox");
    throw new ApiError(409, "Task workers require the macOS filesystem sandbox");
  }
  const repo = await openRepository(projectPath);
  const serverData = await realpath(dataDir);
  const checkoutPaths = await Promise.all((await listWorktrees(repo)).map(({ path }) => canonicalPath(path)));
  const checkouts = await checkoutsRoot();
  if (within(serverData, checkouts) || within(checkouts, serverData) || within(checkouts, repo.root)) {
    throw new ApiError(409, "The checkout folder (YGG_WORKTREE_DIR) must be separate from the server data and the repository");
  }
  const worker = role !== "coordinator" ? await realpath(cwd) : undefined;
  if (worker && (worker !== cwd || worker === repo.root || !checkoutPaths.includes(worker) ||
      !isCheckoutPlace(checkouts, repo.commonDir, worker))) {
    throw new ApiError(409, "Task filesystem confinement requires a managed worktree");
  }
  // The whole folder too: it covers the checkouts of other projects and those made after this launch.
  const repositoryPaths = [repo.root, repo.commonDir, checkouts, ...checkoutPaths.filter(path => path !== worker)];
  const boundary = await launchBoundary(role, cwd, serverData, repositoryPaths,
    { folders: [checkouts, legacyCheckouts(repo.commonDir)], repository: repo }, sessionId, options);
  return { ...boundary, commonDir: repo.commonDir };
}

// The check has no checkout. Allocate its cwd here so this path can never grant
// the worker write exception to a caller-supplied directory.
export async function confineProfileCheck(dataDir: string, sessionId: string, options: WorkerOptions) {
  if (!supportsConfinement()) throw new ApiError(409, "Profile checks require the macOS filesystem sandbox");
  const serverData = await realpath(dataDir);
  const cwd = await mkdtemp(join(await realpath(tmpdir()), "ygg-check-"));
  const remove = () => rm(cwd, { recursive: true, force: true });
  try {
    const checkouts = await checkoutsRoot();
    // HOME can lie in a checkout, and the caches below HOME are writable.
    const boundary = await launchBoundary("task-worker", cwd, serverData, [serverData, checkouts],
      { folders: [checkouts] }, sessionId, options);
    // Gemini --acp refreshes the selected Google login before initialize. Even
    // with NO_BROWSER it can prompt for a manual code on the protocol stream.
    if (options.agentId === "gemini") boundary.env.GEMINI_CLI_HOME = boundary.env.TMPDIR;
    return { ...boundary, cwd, dispose: async () => { await boundary.dispose(); await remove(); } };
  } catch (error) {
    await remove();
    throw error;
  }
}

async function launchBoundary(role: ManagedRole | "integration-check", cwd: string, serverData: string,
  repositoryPaths: string[], { folders, repository }: Checkouts, sessionId: string, options: WorkerOptions) {
  const worker = role === "coordinator" ? undefined : cwd;
  const privateFiles = await privateServerPaths(serverData);
  const coordinator = role === "coordinator";
  const tempRoot = coordinator ? join(serverData, coordinatorScratchDir) : await realpath(tmpdir());
  if (coordinator) {
    await mkdir(tempRoot, { recursive: true, mode: 0o700 });
    if (await realpath(tempRoot) !== tempRoot) throw new ApiError(409, "Coordinator scratch must be inside server data");
  } else if ([...repositoryPaths, serverData].some(path => within(path, tempRoot))) {
    throw new ApiError(409, "The agent needs a temporary directory outside the repository and server data");
  }
  const adapter = role === "task-worker" && options.command
    ? await workerAdapter(options.command, options.args ?? [], [serverData, ...repositoryPaths]) : undefined;
  const scratch = await mkdtemp(join(tempRoot, coordinator ? "session-" : `ygg-${sessionId}-`));
  const dispose = coordinator ? () => rm(scratch, { recursive: true, force: true }).catch(() => {}) :
    () => releaseWorkerTemp(serverData, scratch).catch(() => {});
  try {
    if (!coordinator) await registerWorkerTemp(serverData, scratch);
    const env = await scratchEnvironment(scratch);
    const integration = role === "integration-check";
    const hooks = join(scratch, "git-hooks");
    const accountHome = options.accountHome ?? userInfo().homedir;
    const sourceEnv = options.env ?? process.env;
    const homes = [accountHome, ...(options.fixtureHome ? [options.fixtureHome] : []),
      ...(sourceEnv.HOME ? [resolve(cwd, sourceEnv.HOME)] : [])];
    const denied = coordinator ? undefined :
      { ...await unreviewedDenies(serverData, repositoryPaths, homes, sourceEnv, cwd), checkouts: folders };
    let workerPaths: WorkerPaths | undefined;
    let workerEnv: NodeJS.ProcessEnv | undefined;
    if (denied && role === "task-worker") {
      // A new checkout lies outside the project, so name what was above the earlier ones.
      const state = await workerState(options.agentId, cwd, accountHome, sourceEnv, options.fixtureHome,
        repository && [repository.root, legacyCheckouts(repository.commonDir)]);
      denied.readDenied.push(...await withCanonicalPaths(state.claudeUserSettings));
      workerPaths = {
        ...state, scratch,
        writeDenied: [...await homePaths(homes, workerWriteDenied), ...await withCanonicalPaths(state.protectedEntries), hooks,
          ...(adapter ? [adapter.root] : [])],
      };
      workerEnv = {
        ...await workerGitEnvironment(cwd, hooks),
        ...await workerPackageEnvironment(cwd, scratch, env.XDG_CACHE_HOME),
        // The Board's test command writes its report here. A server run sets its own path.
        YGG_JUNIT_PATH: join(scratch, "junit.xml"),
        YGG_JUNIT_DIR: (await createReportFolder(join(scratch, "junit"))).path,
      };
      if (adapter) {
        workerEnv.PATH = [join(adapter.directory, "node_modules", ".bin"), sourceEnv.PATH].filter(Boolean).join(delimiter);
      }
      if (options.agentId === "codex") {
        const codex = await workerCodexLaunch(cwd, scratch, state.codexHome, sourceEnv);
        workerPaths.writeDenied.push(codex.launcher);
        Object.assign(workerEnv, codex.env);
      }
      if (options.agentId === "claude") {
        Object.assign(workerEnv, {
          ENABLE_CLAUDEAI_MCP_SERVERS: "false",
          // A previously synced cloud plugin can still have a local MCP declaration.
          CLAUDE_CODE_SKIP_PLUGIN_MCP_SERVERS: "1",
          CLAUDE_CODE_SKIP_PLUGIN_MCP_SERVERS_EXCEPT: "",
        });
      }
    }
    const closingRules: string[] = [];
    // A profile check has no checkout and no project, so every repository's earlier checkouts are closed by name.
    if (denied && !repository) closingRules.push(`(deny file-read-data file-write* (regex ${JSON.stringify(anyLegacyCheckout)}))`);
    if (options.agentId === "antigravity" && !integration) {
      closingRules.push(...await antigravitySettingsRules(homes));
    }
    // No session of any agent reaches another's Antigravity state, which can hold a sign-in.
    closingRules.push(...await antigravityRules(serverData, homes, options.antigravity));
    const filesystemPolicy = policy(repositoryPaths, serverData, privateFiles, worker,
      integration ? scratch : undefined, workerPaths, coordinator ? scratch : undefined, denied);
    const processes = await registerSandbox(serverData);
    const launcher = (...rules: string[]) => ({ command: sandbox, stopSandbox: processes.stop, args: ["-p", [
      filesystemPolicy, processes.rules, ...closingRules, ...rules, ...(denied ? [containerNetworkPolicy(denied.containers)] : []),
    ].join("\n")] });
    const launchEnv: typeof env & NodeJS.ProcessEnv = {
      ...env, ...workerEnv, ...(coordinator && coordinatorReadEnvironment),
      // Claude's macOS scratchpad and shell files use /tmp unless overridden separately.
      ...(!integration && options.agentId === "claude" && { CLAUDE_CODE_TMPDIR: scratch }),
      // Go can't use a build cache it can't write: it then misses even standard packages that the person's cache lacks.
      ...(integration && { GOCACHE: join(env.XDG_CACHE_HOME, "go-build"), GOTMPDIR: scratch }),
      YGG_CONFINED: "1",
    };
    return {
      ...(integration ? launcher(testNetworkPolicy) : launcher()),
      setupLauncher: integration ? launcher() : undefined,
      versionLauncher: integration ? launcher(testNetworkPolicy, "(deny file-write*)") : undefined,
      serverData,
      adapter,
      env: launchEnv,
      async dispose() {
        await processes.stop();
        await processes.release();
        await dispose();
      },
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
