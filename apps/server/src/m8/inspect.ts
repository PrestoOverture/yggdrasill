import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readlink, realpath } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { within } from "../board/files.js";
import { openRepository } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import { noBrowserEnv } from "../no-browser.js";
import { checkoutsRoot, isCheckoutPlace } from "../orchestration/checkout-place.js";
import { listWorktrees } from "../orchestration/worktrees.js";
import {
  homePaths, homeReadDenied, pathRules, privateDataPaths, privateServerPaths, sandbox, scratchEnvironment, supportsConfinement,
  withCanonicalPaths,
} from "./confinement.js";
import { coordinatorReadEnvironment } from "./coordinator-reads.js";
import { killSandbox, processIds, registerSandbox } from "./sandbox-processes.js";
import { registerWorkerTemp, releaseWorkerTemp, workerTempMarker } from "./worker-temp.js";

export const inspectTimeoutMs = 30_000;
export const inspectOutputLimit = 60_000;

// The command runs without an approval, so everything not named here is denied. That includes the rest of the
// home folder and other temporary files: what a command prints goes to the model provider.
const systemPaths = [
  "/usr", "/bin", "/sbin", "/System/Library", "/System/Cryptexes", "/System/Volumes/Preboot/Cryptexes", "/System/iOSSupport",
  "/Library/Apple", "/Library/Developer", "/Library/Frameworks", "/Library/Java", "/Applications/Xcode.app",
  "/opt/homebrew", "/opt/local", "/nix/store",
  "/private/etc", "/private/var/select", "/private/var/db/dyld", "/private/var/db/timezone", "/private/var/db/xcode_select_link",
];
// Databases and other service data of package managers.
const systemData = ["/usr/local/var", "/opt/homebrew/var", "/opt/local/var"];
const devices = ["/", "/dev/null", "/dev/zero", "/dev/random", "/dev/urandom"];
// Language runtimes that people install in their home. Folders that also hold logins are named more narrowly.
const homeTools = [
  ".bun/bin", ".cargo/bin", ".rustup/toolchains", ".deno/bin", ".nvm/versions", ".volta/bin", ".volta/tools", ".asdf/installs", ".asdf/shims",
  ".pyenv/shims", ".pyenv/versions", ".rbenv/shims", ".rbenv/versions", ".local/bin", ".local/share/mise/installs", ".local/share/mise/shims",
  ".local/share/fnm/node-versions", ".local/state/fnm_multishells", ".local/share/uv/python", "Library/Application Support/fnm/node-versions",
];
// These matter only where a project holds one of them, for example a folder of dotfiles that the home links to.
const homeLogins = [
  ...homeReadDenied, ".git-credentials", ".config/git/credentials", ".config/gcloud", ".azure", ".claude", ".claude.json", ".codex", ".gemini",
  ".qwen", ".kimi", ".config/opencode", ".local/share/opencode", ".cursor", ".grok", "Library/Keychains",
];
// Everything a runtime asks for at startup. The rest includes the process list.
const sysctlNames = [
  "kern.argmax", "kern.bootargs", "kern.hostname", "kern.hv_vmm_present", "kern.iossupportversion", "kern.maxfilesperproc", "kern.maxproc",
  "kern.ngroups", "kern.secure_kernel", "kern.stackguard", "kern.usrstack64", "kern.version", "kern.willshutdown",
  "security.mac.lockdown_mode_state", "sysctl.name2oid", "sysctl.proc_translated", "vm.loadavg", "vm.malloc_ranges",
];

function policy(mark: string, readable: string[], denied: string[], scratch: string) {
  return [
    "(version 1)",
    "(deny default)",
    // The default leaves these open.
    "(deny process-info* mach-bootstrap iokit* nvram* darwin-notification-post)",
    "(allow process-fork process-exec*)",
    '(deny process-exec* (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
    // Without this limit a command could read the environment of another process, such as this server or an agent.
    "(allow process-info* (target same-sandbox))",
    "(allow signal (target same-sandbox))",
    mark,
    `(allow sysctl-read (sysctl-name-prefix "hw.") (sysctl-name-prefix "kern.os") (sysctl-name-prefix "machdep.cpu.") ${
      sysctlNames.map(name => `(sysctl-name ${JSON.stringify(name)})`).join(" ")})`,
    "(allow file-read-metadata file-test-existence)",
    `(allow file-read* ${pathRules([...systemPaths, ...readable], "subpath")} ${pathRules(devices, "literal")})`,
    // Descriptors the command already holds, for /dev/stderr and <(...).
    '(allow file-read* file-write-data (subpath "/dev/fd"))',
    '(allow file-write* (literal "/dev/null"))',
    // Named separately, because a rule for file-read* does not take back the metadata allowed above.
    `(deny file-read* file-read-metadata file-test-existence ${pathRules([...systemData, ...denied], "subpath")})`,
    `(allow file-read* file-write* ${pathRules([scratch], "subpath")})`,
    `(deny file-write* ${pathRules([join(scratch, workerTempMarker)], "literal")})`,
    // These could keep the server from removing the folder.
    "(deny file-write-flags file-write-acl file-write-setugid)",
  ].join("\n");
}

function inspectEnvironment(env: NodeJS.ProcessEnv) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => /^(?:PATH|LANG|LANGUAGE|LC_[A-Z_]+|TZ)$/.test(key)));
}

async function removeScratch(serverData: string, scratch: string) {
  try {
    await releaseWorkerTemp(serverData, scratch);
  } catch {
    // The command can have taken away its own access. Nothing in the sandbox runs any more, and chmod -R follows no links.
    await Bun.spawn(["/bin/chmod", "-R", "u+rwx", scratch], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited;
    await releaseWorkerTemp(serverData, scratch).catch(() => {});
  }
}

export type InspectResult = {
  output: string; exitCode: number | null; timedOut: boolean; truncated: boolean;
};
export type InspectOptions = {
  signal?: AbortSignal; timeoutMs?: number; outputLimit?: number; env?: NodeJS.ProcessEnv; accountHome?: string;
};

/** Runs a shell command that can only look at the project. Its sandbox is the only guard, because nobody approves it. */
export async function inspectProject(projectPath: string, dataDir: string, command: string,
  { signal, timeoutMs = inspectTimeoutMs, outputLimit = inspectOutputLimit, env: sourceEnv = process.env, accountHome = userInfo().homedir }:
  InspectOptions = {}): Promise<InspectResult> {
  if (!supportsConfinement()) throw new ApiError(409, "Looking at the project requires the macOS sandbox");
  const repo = await openRepository(projectPath);
  const { root, commonDir } = repo;
  const serverData = await realpath(dataDir);
  const homes = [...new Set([accountHome, ...(sourceEnv.HOME ? [sourceEnv.HOME] : [])])];
  const canonicalHomes = await withCanonicalPaths(homes);
  if (canonicalHomes.some(home => within(root, home) || within(commonDir, home))) {
    throw new ApiError(409, "This tool is unavailable because the project contains the home folder. Use your own shell.");
  }
  const tempRoot = await realpath(tmpdir());
  if ([root, commonDir, serverData].some(path => within(path, tempRoot))) {
    throw new ApiError(409, "Looking at the project needs a temporary directory outside the repository and server data");
  }
  const configured = [sourceEnv.CLAUDE_CONFIG_DIR, sourceEnv.CODEX_HOME].filter((path): path is string => Boolean(path));
  const [tools, logins, privateData, privateFiles, agentHomes, developer] = await Promise.all([
    homePaths(homes, homeTools), homePaths(homes, homeLogins), privateDataPaths(serverData), privateServerPaths(serverData),
    withCanonicalPaths(configured), readlink("/var/db/xcode_select_link").catch(() => undefined),
  ]);
  const xcode = developer && /^\/Applications\/[^/]+\.app(?=\/)/.exec(developer)?.[0];
  const denied = [serverData, ...privateFiles, ...privateData, ...logins, ...agentHomes]
    // A legacy scratch root can hold the project itself.
    .filter(path => path === serverData || !within(path, root));

  // Worker checkouts of this project, which lie outside it.
  const checkoutFolder = await checkoutsRoot();
  const checkouts = (await listWorktrees(repo)).map(({ path }) => path)
    .filter(path => isCheckoutPlace(checkoutFolder, commonDir, path) && !within(commonDir, path));

  const id = randomUUID();
  const scratch = await mkdtemp(join(tempRoot, `ygg-${id}-`));
  try {
    await registerWorkerTemp(serverData, scratch);
    const env: NodeJS.ProcessEnv = {
      ...inspectEnvironment(sourceEnv), ...await scratchEnvironment(scratch), ...coordinatorReadEnvironment,
      HOME: scratch, TERM: "dumb", PAGER: "cat", GIT_PAGER: "cat", GIT_TERMINAL_PROMPT: "0", YGG_CONFINED: "1", ...noBrowserEnv,
    };
    const processes = await registerSandbox(serverData);
    const rules = policy(processes.rules, [...tools, ...(xcode ? [xcode] : []), root, commonDir, ...checkouts], denied, scratch);
    // One file of at most 1 GB, 5 minutes of processor time in case this server dies, and room for 200 more processes.
    const limits = `ulimit -c 0 -f 2097152 -t 300 -u ${processIds().length + 200}; exec "$@"`;
    return await run(processes, ["-p", rules, "/bin/sh", "-c", limits, "--",
      // zsh keeps here-documents in the scratch. Apple's bash wants a shared temporary folder for them.
      // While it emulates sh, -f would turn off wildcards, not the startup files.
      "/bin/zsh", "--emulate", "sh", "-o", "no_rcs", "-o", "no_ignore_braces", "-c", command], root, env, timeoutMs, outputLimit, signal);
  } finally {
    await removeScratch(serverData, scratch);
  }
}

async function run(processes: Awaited<ReturnType<typeof registerSandbox>>, args: string[], cwd: string, env: NodeJS.ProcessEnv,
  timeoutMs: number, outputLimit: number, signal?: AbortSignal): Promise<InspectResult> {
  if (signal?.aborted) {
    await processes.release();
    signal.throwIfAborted();
  }
  const child = spawn(sandbox, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const chunks: Buffer[] = [];
  let size = 0;
  let timedOut = false;
  let truncated = false;
  let stopped: Promise<boolean> | undefined;
  const stop = () => stopped ??= (async () => {
    try {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    } catch { /* The launcher has already exited. */ }
    const gone = await killSandbox(processes.id);
    if (gone) await processes.release();
    // Nobody is left to write, unless that failed. Then keep trying without holding up the answer.
    if (!gone) {
      void killSandbox(processes.id, 5 * 60_000).then(async done => { if (done) await processes.release(); }).catch(() => {});
      child.stdout.destroy();
      child.stderr.destroy();
    }
    return gone;
  })();
  const collect = (chunk: Buffer) => {
    if (truncated) return;
    chunks.push(chunk.subarray(0, outputLimit - size));
    size += chunk.length;
    if (size > outputLimit) {
      truncated = true;
      void stop();
    }
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const timer = setTimeout(() => {
    timedOut = true;
    void stop();
  }, timeoutMs);
  const abort = () => { void stop(); };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      // Background processes can outlive the shell and hold its output open, so end them first.
      child.once("exit", code => { void stop().then(() => resolve(code), reject); });
    });
    if (!await stop()) throw new ApiError(500, "The command left processes that could not be stopped");
    signal?.throwIfAborted();
    if (!child.stdout.readableEnded || !child.stderr.readableEnded) {
      await Promise.race([new Promise(resolve => child.once("close", resolve)), Bun.sleep(1000)]);
    }
    return { output: Buffer.concat(chunks).toString("utf8"), exitCode: timedOut || truncated ? null : exitCode, timedOut, truncated };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
