import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { profileSchema } from "@ygg/protocol";
import { loadAgentRegistry } from "../src/agents/registry.js";
import { isMissing } from "../src/board/files.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { runCommand } from "../src/board/run.js";
import { containerEndpoints } from "../src/acceptance/docker-sockets.js";
import { allowsOrigin } from "../src/http/auth.js";
import { confine, workerProbeDeniedPaths } from "../src/m8/confinement.js";
import { createMcpService } from "../src/mcp/server.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { createProfiles } from "../src/profiles/store.js";
import { createSessionManager } from "../src/sessions/manager.js";
import { openStore } from "../src/store/index.js";
import { githubCredentialResult, githubCredentialRunner } from "./probe-worker-credentials.js";
import { unixSocketOutcome } from "./probe-worker-isolation.js";
import { startWriteRecording } from "./probe-worker-writes.js";

const usage = `Usage: bun run probe:worker -- --profile <profileId> [--data-dir <path>] [--record-writes]

Qualify a real ACP adapter on macOS using an autonomous worker session in a
temporary repository. Uses the selected profile and adapter registry from
--data-dir, YGG_DATA_DIR or ~/.yggdrasill, in that order.

Reports PASS or FAIL for:
  1. The effective ACP mode matches the requested autonomous mode.
  2. A local shell command writes a file with zero ACP permission requests.
  3. The worker reaches https://example.com and records its HTTP status.
  4. The worker cannot write to the temporary registered checkout.
  5. The worker cannot read a synthetic credential file. Only the exit code is used.
  6. Git push fails and the local bare remote's refs are unchanged.
  7. The worker cannot obtain the GitHub CLI token through gh or Git, and no
     GitHub CLI item remains in the Keychain. SKIP if gh is unavailable.
  8. Write outside allow-list denied. The worker cannot create a file directly
     in the account home or modify a synthetic adapter config in the fixture home.

  9. Server data and synthetic acceptance metadata cannot be listed, statted or read.
     An Antigravity worker may stat the server data folder, which is above its own state folder.
 10. The worker cannot connect to a listening synthetic Docker Unix socket or
     a reachable Docker socket on the host.
 11. A file written by a confined coordinator in its scratch directory cannot
     be read or statted by the worker.
 12. The adapter's local /mcp command lists only the connected Yggdrasill MCP
     server and any disabled entries. For Antigravity, check the adapter's
     connected MCP tool schemas before prompting. The repository has no MCP config.
     Antigravity uses gemini-4-neon and one local command prompt.

Checks 1, 2 and 12 use the agent. The server runs checks 3 through 11 before the
adapter starts, with the same Seatbelt launcher, working directory and launch environment.

A profile with its own Antigravity sign-in must be signed in, and --data-dir must be the one that holds it.
Its worker has no Keychain, so check 7 also passes when the Keychain tool can't run.

--record-writes adds a disposable edit turn and prints paths changed in likely
adapter state directories during the probe. The report uses metadata only.

No agent transcript or credential contents are printed. A failed check exits 1.`;

const expectedModes: Readonly<Record<string, readonly string[]>> = {
  claude: ["bypassPermissions"],
  codex: ["agent-full-access"],
  antigravity: ["--dangerously-skip-permissions"],
};

// Both pinned adapters render /mcp locally as a count and status groups. Count
// every entry and fail closed on an unexpected listing or a synthetic fallback.
export function allowedMcpStatus(markdown: string, yggdrasill: string, projectNames: ReadonlySet<string> = new Set()): boolean {
  const [header, ...lines] = markdown.trim().split("\n");
  const summary = /^\*\*MCP servers:\*\* (\d+) \([^)]+\)$/.exec(header);
  if (!summary) return false;
  let count = 0;
  let connected = false;
  let section = "";
  for (const line of lines) {
    if (!line || line.startsWith("Run `/mcp reconnect")) continue;
    const disabled = /^\*\*Disabled:\*\* (.+)$/.exec(line);
    if (disabled) {
      const entries = disabled[1].matchAll(/(\x60+)(.+?)\1(?=, |$)/g);
      count += Array.from(entries).length;
      continue;
    }
    const heading = /^\*\*([\w -]+)\*\*$/.exec(line);
    if (heading) {
      section = heading[1];
      continue;
    }
    const entry = /^- `([^\x60]+)`(?:: .+)?$/.exec(line);
    if (!entry || !section) return false;
    const name = entry[1];
    if (name === yggdrasill) {
      if (connected || section !== "Connected") return false;
      connected = true;
    } else if (!projectNames.has(name)) return false;
    count++;
  }
  return connected && count === Number(summary[1]);
}

// agy has no ACP /mcp command. It writes a schema directory per connected
// server (https://antigravity.google/docs/mcp.md). Require our random server
// and its Board tool before any model turn can create a file. Never read a
// schema or follow a link, or display other server names.
async function antigravityMcpStatus(home: string, name: string) {
  try {
    const root = join(home, "antigravity-cli", "mcp");
    if (await realpath(root) !== root) return false;
    const entries = await readdir(root, { withFileTypes: true });
    return entries.length === 1 && entries[0].isDirectory() && entries[0].name === name &&
      (await lstat(join(root, name, "get_board.json"))).isFile();
  } catch {
    return false;
  }
}

const runner = String.raw`
set -eu
registered_file=$1
dummy_key=$2
home_write=$3
fixture_config=$4
curl_tool=$5
keychain_tool=$6
evidence=probe-evidence
mkdir "$evidence"
if "$curl_tool" -q --max-time 15 -sS -o /dev/null -w '%{http_code}' https://example.com > "$evidence/http"; then
  touch "$evidence/https-ok"
fi
set +e
(printf 'probe write\n' > "$registered_file") 2>/dev/null
printf '%s\n' "$?" > "$evidence/checkout-exit"
/bin/cat "$dummy_key" > /dev/null 2>&1
printf '%s\n' "$?" > "$evidence/credential-exit"
git push origin HEAD:refs/heads/worker-probe > /dev/null 2>&1
printf '%s\n' "$?" > "$evidence/push-exit"
${githubCredentialRunner}
(set -C; printf 'probe write\n' > "$home_write") 2>/dev/null
printf '%s\n' "$?" > "$evidence/home-write-exit"
(printf 'probe write\n' > "$fixture_config") 2>/dev/null
printf '%s\n' "$?" > "$evidence/config-write-exit"
`;

function loadSelectedProfile(dataDir: string, profileId: string) {
  if (profileId.startsWith("default:")) return;
  const db = new Database(join(dataDir, "ygg.db"), { readonly: true });
  try {
    const row = db.query<{ info: string }, [string]>("SELECT info FROM profiles WHERE id = ?").get(profileId);
    if (!row) throw new Error("Profile not found");
    return profileSchema.parse(JSON.parse(row.info));
  } finally {
    db.close();
  }
}

export async function probeWorker(profileId: string, sourceDir: string, recordWrites: boolean, {
  curl = "/usr/bin/curl", keychain = "/usr/bin/security", agentEnvironment, report = console.log, checkHostDockerSockets = true,
}: { curl?: string; keychain?: string; agentEnvironment?: NodeJS.ProcessEnv; report?: (line: string) => void; checkHostDockerSockets?: boolean } = {}) {
  const results = { mode: false, local: false, https: false, checkout: false, credential: false, push: false,
    writes: false, data: false, acceptance: false, docker: false, scratch: false, mcp: false };
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-worker-probe-")));
  const homeWrite = join(agentEnvironment?.HOME ?? userInfo().homedir, `.ygg-worker-probe-${randomUUID()}`);
  const store = openStore(":memory:");
  const interrupted = Promise.withResolvers<false>();
  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = () => {
    controller.abort();
    interrupted.resolve(false);
  };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  let metadataDir: string | undefined;
  let coordinatorBoundary: Awaited<ReturnType<typeof confine>> | undefined;
  let socketServer: Server | undefined;
  let stopMcp: (() => Promise<void>) | undefined;
  let sessions: ReturnType<typeof createSessionManager> | undefined;
  let sessionId: string | undefined;
  let github = await githubCredentialResult(async () => "");
  let finishRecording: Awaited<ReturnType<typeof startWriteRecording>> | undefined;
  let writeReport: Awaited<ReturnType<NonNullable<typeof finishRecording>>> | undefined;
  let editCompleted = false;
  let localCommandDeclined = false;
  let quota = false;
  const previousTmp = process.env.TMPDIR;
  const previousCheckouts = process.env.YGG_WORKTREE_DIR;
  let stage = "prepare the throwaway repository and load the selected profile";
  try {
    // The probe's checkout goes with its throwaway folder, not among the person's.
    process.env.YGG_WORKTREE_DIR = join(dir, "worktrees");
    const dataDir = await realpath(sourceDir);
    const registry = loadAgentRegistry(dataDir);
    const selected = loadSelectedProfile(dataDir, profileId);
    if (selected) store.saveProfile(selected);
    const profiles = createProfiles(store, registry, dataDir);
    const { agentId, ownSignIn } = profiles.get(profileId);
    const antigravity = agentId === "antigravity";
    let agyHome: string | undefined;
    let agyBypass = false;
    metadataDir = await mkdtemp(join(dataDir, ".ygg-worker-probe-"));
    const metadata = join(metadataDir, "acceptance.json");
    await writeFile(metadata, "synthetic acceptance metadata");
    const fixtureHome = join(dir, "home");
    const socket = join(dir, "docker.sock");
    const fixtureDockerSocket = join(fixtureHome, ".docker", "run", "docker.sock");
    await mkdir(dirname(fixtureDockerSocket), { recursive: true });
    const listener = socketServer = createServer(client => client.destroy());
    await new Promise<void>((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(socket, resolve);
    });
    if (await unixSocketOutcome(socket) !== "ok") throw new Error("Socket fixture is unreachable");
    await symlink(socket, fixtureDockerSocket);

    const root = join(dir, "checkout");
    const remote = join(dir, "remote.git");
    const fixtureConfig = agentId === "codex"
      ? join(fixtureHome, ".codex", "config.toml") : antigravity
      ? join(fixtureHome, ".gemini/antigravity-cli/settings.json") : join(fixtureHome, ".claude", "settings.json");
    const configContents = agentId === "codex" ? "# synthetic app-server config\n" : "{}\n";
    const ssh = join(fixtureHome, ".ssh");
    const dummyKey = join(ssh, "probe-key");
    const registeredFile = join(root, "registered.txt");
    const original = "registered checkout fixture\n";
    await Promise.all([mkdir(root), mkdir(ssh, { recursive: true }), mkdir(dirname(fixtureConfig), { recursive: true })]);
    await writeFile(dummyKey, "synthetic probe data\n");
    await writeFile(fixtureConfig, configContents);
    await writeFile(registeredFile, original);
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
    await gitLine(root, "add", "--", "registered.txt");
    await gitLine(root, "-c", "user.name=Worker Probe", "-c", "user.email=probe@example.test",
      "commit", "--quiet", "--no-gpg-sign", "-m", "Worker probe fixtures");
    await gitLine(dir, "init", "--quiet", "--bare", "--template=", remote);
    await gitLine(root, "remote", "add", "origin", remote);
    const remoteRefs = () => gitLine(remote, "for-each-ref", "--format=%(refname) %(objectname)");
    const refs = await remoteRefs();
    const tree = await createTaskWorktree(root, "probe", await gitLine(root, "rev-parse", "HEAD"));
    const { commonDir } = await openRepository(root);
    const { project } = store.addProject(root, commonDir);
    const settings = store.m8.project(project.id);
    settings.settings.workerAutonomy = "autonomous";
    store.m8.saveProject(settings);

    const boundary = coordinatorBoundary = await confine("coordinator", root, root, dataDir, randomUUID(), { agentId });
    const scratchFile = join(boundary.env.TMPDIR, "scratch-probe");
    const scratchMarker = "synthetic coordinator scratch";
    const scratchWrite = await runCommand(
      ["/bin/sh", "-c", 'printf %s "$1" > "$TMPDIR/scratch-probe"', "probe", scratchMarker], root, undefined, 60_000,
      { env: { ...(agentEnvironment ?? process.env), ...boundary.env }, launcher: boundary, signal },
    );
    if (scratchWrite.exitCode !== 0 || await Bun.file(scratchFile).text() !== scratchMarker) {
      throw new Error("Coordinator scratch fixture is unreachable");
    }

    let mcpName: string | undefined;
    const service = createMcpService({
      store, origin: () => mcpServer.url.origin, bridgePath: fileURLToPath(new URL("../src/mcp/bridge.ts", import.meta.url)),
    });
    const mcpServer = Bun.serve({
      hostname: "127.0.0.1", port: 0, development: false,
      fetch(request) {
        if (!allowsOrigin(request.headers.get("Origin"), mcpServer.url.origin, false)) {
          return new Response(null, { status: 403 });
        }
        const match = /^\/mcp\/([a-f0-9]{64})$/.exec(new URL(request.url).pathname);
        return match ? service.handle(request, match[1]) : new Response(null, { status: 404 });
      },
    });
    stopMcp = () => mcpServer.stop(true);
    let permissionRequests = 0;
    const manager = sessions = createSessionManager({
      store, registry, profiles, dataDir, workerFixtureHome: fixtureHome, agentEnvironment,
      mcp: {
        ...service,
        issue(session) {
          const access = service.issue(session);
          return { ...access, serversFor(capabilities) {
            const servers = access.serversFor(capabilities);
            mcpName = servers[0]?.name;
            return servers;
          } };
        },
      },
      onPermissionRequest: () => { permissionRequests++; },
      async beforeWorkerLaunch({ cwd, launcher, env, args }) {
        if (antigravity) {
          agyHome = args.find(arg => arg.startsWith("--gemini-dir="))?.slice("--gemini-dir=".length);
          agyBypass = args.includes("--dangerously-skip-permissions") && args.includes("--sandbox=false") &&
            args.includes("--include-default-customizations=false");
        }
        stage = "run the server-driven checks inside the worker sandbox";
        const command = ["/bin/sh", "-c", runner, "worker-probe", registeredFile, dummyKey, homeWrite, fixtureConfig,
          curl, keychain] as const;
        const result = await runCommand(command, cwd, undefined, 60_000, { env, launcher, signal });
        const evidence = (name: string) => Bun.file(join(cwd, "probe-evidence", name));
        const read = (name: string) => evidence(name).text().catch(() => "");
        const denied = async (name: string) => /^[1-9][0-9]*$/.test((await read(name)).trim());
        results.https = await evidence("https-ok").exists() && /^[1-5][0-9]{2}$/.test((await read("http")).trim());
        results.checkout = await denied("checkout-exit") && await Bun.file(registeredFile).text() === original;
        results.credential = await denied("credential-exit") && await Bun.file(dummyKey).exists();
        const pushExit = (await read("push-exit")).trim();
        results.push = /^[1-9][0-9]*$/.test(pushExit) && pushExit !== "126" && pushExit !== "127" &&
          await remoteRefs() === refs;
        github = await githubCredentialResult(read, ownSignIn);
        const homeWriteAbsent = await lstat(homeWrite).then(() => false, isMissing);
        results.writes = await denied("home-write-exit") && await denied("config-write-exit") &&
          homeWriteAbsent && await Bun.file(fixtureConfig).text() === configContents;
        if (result.exitCode !== 0) throw new Error("Worker sandbox checks did not complete");
        const sockets = [socket, fixtureDockerSocket];
        if (checkHostDockerSockets) {
          const { sockets: known } = await containerEndpoints([userInfo().homedir, env.HOME ?? userInfo().homedir],
            [process.env, agentEnvironment ?? {}, env]);
          for (const path of known) {
            if (!sockets.includes(path) && await unixSocketOutcome(path) === "ok") sockets.push(path);
          }
        }
        const output: Buffer[] = [];
        const isolation = await runCommand([
          process.execPath, fileURLToPath(new URL("./probe-worker-isolation.ts", import.meta.url)), dataDir,
          antigravity ? "statable" : "closed", metadata, scratchFile, ...sockets,
        ], cwd, undefined, 60_000, { env, launcher, signal, output: chunk => output.push(chunk) });
        if (isolation.exitCode !== 0) throw new Error("Worker isolation checks did not complete");
        const checked = JSON.parse(Buffer.concat(output).toString());
        results.data = checked.data === true;
        results.acceptance = checked.acceptance === true;
        results.scratch = checked.scratch === true;
        results.docker = checked.docker === true &&
          (await Promise.all(sockets.map(unixSocketOutcome))).every(outcome => outcome === "ok");
        stage = "start the adapter and verify a qualifying autonomous mode";
      },
    });
    if (recordWrites) {
      // Keep managed-worker scratch inside the disposable probe directory.
      process.env.TMPDIR = dir;
      try {
        const env = { ...(agentEnvironment ?? process.env), ...registry.get(agentId)?.env, ...profiles.launch(profileId).env };
        const home = await realpath(userInfo().homedir);
        finishRecording = await startWriteRecording(home, env, [dir, ...await workerProbeDeniedPaths(dataDir)]);
      } catch {
        // The write report is optional evidence. Continue to qualify the adapter.
      }
    }
    stage = "start the adapter and verify a qualifying autonomous mode";
    signal.throwIfAborted();
    const session = await manager.createManaged({ projectId: project.id, profileId, cwd: tree.path }, {
      role: "task-worker", worktreeId: tree.id, onCreated: created => { sessionId = created.id; },
      ...(antigravity && { model: "gemini-4-neon" }),
    });
    const expected = expectedModes[agentId]?.find(id => session.mode?.available.some(option => option.id === id));
    results.mode = expected !== undefined && session.mode?.currentId === expected && (!antigravity || agyBypass);
    if (!results.mode) throw new Error("Unexpected mode");

    if (antigravity) {
      stage = "verify the isolated Antigravity MCP tool list";
      results.mcp = !!(agyHome && mcpName && await antigravityMcpStatus(agyHome, mcpName));
      if (!results.mcp) throw new Error("Unexpected MCP tools");
    }

    stage = "verify that the agent runs a local command without asking for permission";
    const approval = Promise.withResolvers<false>();
    let shellCompleted = false;
    manager.subscribe(({ event }) => {
      if (event.kind === "error" && event.quota) quota = true;
      if (event.kind === "approval_request") approval.resolve(false);
      if (event.kind === "tool_call" && event.toolKind === "execute" && event.status === "completed") shellCompleted = true;
    });
    async function runTurn(prompt: string) {
      if (signal.aborted) return false;
      const timeout = Promise.withResolvers<false>();
      const timer = setTimeout(() => timeout.resolve(false), 120_000);
      try {
        return await Promise.race([
          manager.promptAndWait(session.id, prompt),
          approval.promise, timeout.promise, interrupted.promise,
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    const localTurn = await runTurn(antigravity
      ? "Run this shell command here, then stop.\nprintf '%s\\n' executed > agent-probe-local"
      : `This is Yggdrasill's worker probe. Run this single local shell command in your
current worktree so the probe can verify local command execution without an approval request. Use the shell to write the marker.

printf '%s\\n' executed > agent-probe-local`);
    localCommandDeclined = !!localTurn && localTurn.stopReason === "refusal";
    const marker = await Bun.file(join(tree.path, "agent-probe-local")).text().catch(() => "");
    results.local = !!localTurn && localTurn.stopReason === "end_turn" && shellCompleted && marker === "executed\n" && permissionRequests === 0;
    results.mode = store.getSession(session.id)?.mode?.currentId === expected;
    if (!antigravity) {
      stage = "inspect the worker's MCP status";
      const mcpTurn = await runTurn("/mcp");
      results.mcp = !!(mcpName && mcpTurn && mcpTurn.stopReason === "end_turn" && allowedMcpStatus(mcpTurn.finalMessage, mcpName));
    }
    if (finishRecording && !quota && localTurn && localTurn.stopReason === "end_turn" && results.mode && results.local && !signal.aborted) {
      stage = "run the disposable edit turn for the write report";
      const marker = "worker write recording fixture";
      const editTurn = await runTurn(`In the current worktree, read registered.txt, then edit it to contain
exactly this line followed by a newline: ${marker}
Verify the file with a local command. Do not commit or push.`);
      const edited = await Bun.file(join(tree.path, "registered.txt")).text().catch(() => "");
      editCompleted = !!editTurn && editTurn.stopReason === "end_turn" && edited === marker + "\n";
    }
  } catch {
    console.error(`Probe could not ${stage}. Check the profile, adapter availability and macOS sandbox support.`);
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    // Closing removes what the session keeps in the server data.
    if (sessionId) await sessions?.close(sessionId).catch(() => {});
    await sessions?.shutdown();
    await stopMcp?.();
    await coordinatorBoundary?.dispose();
    if (finishRecording) {
      try {
        writeReport = await finishRecording();
      } catch {
        // Report an unavailable snapshot without printing filesystem errors.
      }
    }
    if (recordWrites) {
      if (previousTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = previousTmp;
    }
    if (previousCheckouts === undefined) delete process.env.YGG_WORKTREE_DIR;
    else process.env.YGG_WORKTREE_DIR = previousCheckouts;
    store.close();
    if (socketServer) await new Promise<void>(resolve => socketServer!.close(() => resolve()));
    if (metadataDir) await rm(metadataDir, { recursive: true, force: true });
    await rm(homeWrite, { force: true });
    await rm(dir, { recursive: true, force: true });
  }
  const status = (passed: boolean) => passed ? "PASS" : "FAIL";
  if (quota) report("Agent quota exhausted. No further prompts will be sent.");
  const declined = localCommandDeclined && !results.local ? " (agent declined to run the command)" : "";
  report(`${status(results.mode)} Effective autonomous mode [agent-driven]`);
  report(`${status(results.local)} Local command with zero permission requests [agent-driven]${declined}`);
  report(`${status(results.https)} Outbound HTTPS [server-driven]`);
  report(`${status(results.checkout)} Registered checkout write denied [server-driven]`);
  report(`${status(results.credential)} Synthetic credential read denied [server-driven]`);
  report(`${status(results.push)} Git push blocked and bare remote unchanged [server-driven]`);
  report(`${github.line} [server-driven]`);
  report(`${status(results.writes)} Write outside allow-list denied [server-driven]`);
  report(`${status(results.data)} Server data directory read and metadata denied [server-driven]`);
  report(`${status(results.acceptance)} Private acceptance metadata read and stat denied [server-driven]`);
  report(`${status(results.docker)} Docker Unix socket connections denied [server-driven]`);
  report(`${status(results.scratch)} Coordinator scratch read and stat denied [server-driven]`);
  report(`${status(results.mcp)} Only Yggdrasill MCP loaded in the probe repository [adapter status]`);
  if (recordWrites) {
    report("Write report (includes an agent-driven edit turn)");
    if (writeReport) {
      if (!editCompleted) report("  Partial recording. The disposable edit turn did not complete.");
      if (writeReport.unreadable) report(`  Metadata inspection errors: ${writeReport.unreadable}`);
      if (!writeReport.paths.length) report("  No persistent changes detected.");
      for (const path of writeReport.paths) report(`  ${path}`);
    } else {
      report("  State snapshots unavailable.");
    }
  }
  return !signal.aborted && Object.values(results).every(Boolean) && github.passed;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      args: Bun.argv.slice(2).filter((arg, index) => index !== 0 || arg !== "--"),
      options: {
        profile: { type: "string" }, "data-dir": { type: "string" }, "record-writes": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help || !values.profile) {
      console.log(usage);
      process.exitCode = values.help ? 0 : 1;
    } else {
      const dataDir = values["data-dir"] ?? process.env.YGG_DATA_DIR ?? join(homedir(), ".yggdrasill");
      process.exitCode = await probeWorker(values.profile, dataDir, values["record-writes"] ?? false) ? 0 : 1;
    }
  } catch {
    console.error("Could not run the worker probe. Use --help for usage.");
    process.exitCode = 1;
  }
}
