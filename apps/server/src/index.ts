import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DockerContainerEngine } from "./acceptance/docker.js";
import { cleanUpAcceptanceContainers, type AcceptanceRunOptions, type ContainerEngine } from "./acceptance/runner.js";
import { loadAgentRegistry } from "./agents/registry.js";
import { createBoardVerifier } from "./board/verify.js";
import { watchBranches } from "./board/watch.js";
import { createBrowserAuth } from "./http/browser-auth.js";
import { createRequestHandler } from "./http/handler.js";
import { defaultDirectoryPicker, pickDirectoryRoute, type NativeDirectoryPicker } from "./http/pick-directory.js";
import { createMcpService } from "./mcp/server.js";
import { registerTaskTools } from "./mcp/task-tools.js";
import { createM8Engine, type M8Timings } from "./m8/index.js";
import { registerRunTools } from "./mcp/run-tools.js";
import { createRunEngine } from "./orchestration/runs.js";
import { createProfiles } from "./profiles/store.js";
import { createSessionManager } from "./sessions/manager.js";
import { openStore, type Store } from "./store/index.js";
import { createWebSocketHub } from "./ws/hub.js";

const webRoot = fileURLToPath(new URL("../../web/dist", import.meta.url));
const boardTestRun = new URLPattern({ pathname: "/api/projects/:id/board/test-run" });
const cancelRun = new URLPattern({ pathname: "/api/runs/:id/cancel" });
const sessionAction = new URLPattern({ pathname: "/api/sessions/:id/:action(prompt|resume|mode)" });
const accountAction = new URLPattern({ pathname: "/api/profiles/:id/:action(sign-in|sign-in/code|sign-out)" });
const profilePath = new URLPattern({ pathname: "/api/profiles/:id" });
const boardDraft = new URLPattern({ pathname: "/api/projects/:id/board/draft" });

export function startServer(options: {
  store: Store; dataDir: string; port: number; dev?: boolean; m8Timings?: Partial<M8Timings>; agentEnvironment?: NodeJS.ProcessEnv;
  containerEngine?: ContainerEngine; acceptanceOptions?: AcceptanceRunOptions;
  checkTimeoutMs?: number;
  signInTimeoutMs?: number;
  /** How often the server looks for commits made outside the app. Zero leaves it to the caller. */
  branchLookMs?: number;
  directoryPicker?: NativeDirectoryPicker | null;
}) {
  const { directoryPicker = defaultDirectoryPicker() } = options;
  const token = randomBytes(32).toString("hex");
  const hub = createWebSocketHub(options.store, () => { void branches.connect(); });
  const branches = watchBranches({
    projects: options.store.listProjects, connected: hub.connected, publish: hub.publishBoard, intervalMs: options.branchLookMs,
  });
  const browserAuth = createBrowserAuth(options.store.browserAuth, hub.closeBrowserSession);
  const registry = loadAgentRegistry(options.dataDir);
  const profiles = createProfiles(options.store, registry, options.dataDir);
  const mcp = createMcpService({
    store: options.store,
    origin: () => server.url.origin,
    bridgePath: fileURLToPath(new URL(`./mcp/bridge${extname(import.meta.path)}`, import.meta.url)),
    publishBoard: hub.publishBoard,
    redact: (sessionId, text): string => sessions.redact(sessionId, text),
  });
  const sessions = createSessionManager({
    store: options.store, registry, profiles, hub, mcp, ownsDataDir: true, dataDir: options.dataDir, agentEnvironment: options.agentEnvironment,
    launchToken: token, checkTimeoutMs: options.checkTimeoutMs, signInTimeoutMs: options.signInTimeoutMs,
  });
  const runs = createRunEngine({ store: options.store, sessions, hub });
  registerRunTools(mcp, runs);
  const m8 = createM8Engine(options.store, sessions, hub, options.dataDir, options.m8Timings,
    options.containerEngine, options.acceptanceOptions);
  profiles.onChange(m8.profileChanged);
  const verifier = createBoardVerifier(options.store, options.dataDir, m8.acceptance);
  registerTaskTools(mcp, m8, profiles);
  const handle = createRequestHandler({
    ...options, token, webRoot, mcp, runs, m8, verifier, browserAuth,
    directoryPicker: directoryPicker?.pick,
    agents: { registry, profiles, sessions }, publishBoard: hub.publishBoard,
  });

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port,
    development: false,
    // Keep Bun's transport limit above the application limit so the handler can
    // send JSON for oversized bodies, including headers sent with Expect.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    fetch(request): Response | Promise<Response> | undefined {
      if (request.method === "POST" && (new URL(request.url).pathname.endsWith("/check") ||
          // It answers once every Task of the line has merged.
          new URL(request.url).pathname.endsWith("/land-line") || boardTestRun.test(request.url) || cancelRun.test(request.url) ||
          sessionAction.test(request.url) || boardDraft.test(request.url) || pickDirectoryRoute.test(request.url) ||
          accountAction.test(request.url) ||
          new URL(request.url).pathname === "/api/sessions" || new URL(request.url).pathname.startsWith("/mcp/")) ||
          request.method === "PUT" && new URL(request.url).pathname.endsWith("/conversation/coordinator") ||
          // Deleting an account signs it out first.
          request.method === "DELETE" && profilePath.test(request.url)) {
        // Tests, worker waits and ACP startup have their own liveness handling.
        // The folder picker waits for the user to dismiss the panel.
        server.timeout(request, 0);
      }
      return handle(request, {
        origin: server.url.origin,
        upgrade: (wsRequest, upgradeOptions) => server.upgrade(wsRequest, upgradeOptions ?? { data: undefined }),
      });
    },
    websocket: hub.websocket,
  });

  const stop = server.stop.bind(server);
  server.stop = async (closeActiveConnections) => {
    browserAuth.stop();
    await Promise.all([branches.stop(), m8.shutdown(), verifier.shutdown(), directoryPicker?.stop()]);
    await stop(closeActiveConnections);
  };
  // The CLI supplies its picker for startup warming. The default starts on first use.
  options.directoryPicker?.warm();
  return { server, token, pairingLink: browserAuth.startupLink(server.url.origin), hub, m8, branches };
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      port: { type: "string" },
      "data-dir": { type: "string" },
      dev: { type: "boolean" },
    },
  });
  const port = Number(values.port ?? process.env.YGG_PORT ?? "4317");
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("Port must be an integer between 0 and 65535");
  }
  const dataDir = values["data-dir"] ?? process.env.YGG_DATA_DIR ?? join(homedir(), ".yggdrasill");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = openStore(join(dataDir, "ygg.db"));

  void cleanUpAcceptanceContainers(new DockerContainerEngine()).catch(() => {
    // Docker is optional until an acceptance package is used.
  });
  const directoryPicker = defaultDirectoryPicker();
  const { server, pairingLink } = startServer({ store, dataDir, port, dev: values.dev, directoryPicker });
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      if (stopping) return;
      stopping = true;
      // Detached ACP groups do not receive the terminal's signal.
      void server.stop(true).finally(() => process.kill(process.pid, signal));
    });
  }
  const openingLink = new URL(pairingLink);
  if (values.dev) openingLink.port = "5173";
  process.stdout.write(`${openingLink.href}\n`);
}
