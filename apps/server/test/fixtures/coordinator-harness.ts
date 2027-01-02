import { test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  conversationMessageEntrySchema, m8ServerMessageSchema, projectConversationResponseSchema, projectSchema, startCoordinatorRefusedSchema,
  startCoordinatorResponseSchema, type M8ServerMessage, type ProjectConversation,
} from "@ygg/protocol";
import { loadAgentRegistry } from "../../src/agents/registry.js";
import { gitLine } from "../../src/board/git.js";
import { startServer } from "../../src/index.js";
import { openStore } from "../../src/store/index.js";
import type { CoordinatorTurn } from "../../src/store/m8.js";
import { FakePackageEngine } from "./fake-package-engine.js";
import { testAgentEnvironment } from "./server-env.js";

const fixture = fileURLToPath(new URL("./fake-acp-agent.ts", import.meta.url));
const testTimeout = 20_000;
export const usageLimit = "You've hit your usage limit";
export const profileId = "default:claude";
export const refusedModel = "wrong-model";
const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;
export function sandboxTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run, testTimeout);
  else test(name, run, testTimeout);
}

export async function until<T>(name: string, read: () => T | undefined | Promise<T | undefined>, timeoutMs = 8000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(12);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

/** With `builtInCommands`, Claude and Codex keep the command they ship with, and a stand-in `npx` runs the fake agent. */
export async function harness({ builtInCommands = false } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-start-")));
  const [root, dataDir, home, bin] = ["project", "data", "home", "bin"].map(name => join(dir, name));
  const logs = join(home, ".npm", "_logs");
  const startupGate = join(logs, "startup");
  const briefingGate = join(logs, "hold-briefing");
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(logs, { recursive: true })]);
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await writeFile(join(root, "tracked.txt"), "main checkout\n");
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
  const env = { FAKE_COORDINATOR_STARTUP_GATE: startupGate, FAKE_COORDINATOR_BRIEFING_GATE: briefingGate, FAKE_REFUSED_MODEL: refusedModel };
  if (builtInCommands) {
    await mkdir(bin);
    await writeFile(join(bin, "npx"), `#!/bin/sh
case "$2" in
  @agentclientprotocol/claude-agent-acp@*) modes="--modes" ;;
  @agentclientprotocol/codex-acp@*) modes="--config-modes --codex-modes" ;;
  *) exit 99 ;;
esac
exec "${process.execPath}" "${fixture}" --m8-role=coordinator --models $modes
`, { mode: 0o700 });
  }
  await writeFile(join(dataDir, "agents.json"), JSON.stringify(builtInCommands ? [{ id: "claude", env }, { id: "codex", env }] : [
    { id: "claude", name: "Coordinator", args: ["--m8-role=coordinator", "--modes"],
      env },
    { id: "codex", name: "Worker", args: ["--m8-role=worker", "--config-modes", "--codex-modes"], env: { FAKE_M8_CHECKOUT: root } },
  ].map(agent => ({ ...agent, command: process.execPath, args: [fixture, ...agent.args, "--models"] }))));

  let store: ReturnType<typeof openStore>;
  let running: ReturnType<typeof startServer>;
  let socket: WebSocket | undefined;
  const frames: M8ServerMessage[] = [];
  const received: string[] = [];
  let clock = 0;
  const conversations = () => frames.flatMap(frame => frame.type === "m8_conversation" ? [frame.conversation] : []);
  function boot(inherited: Record<string, string> = {}) {
    store = openStore(join(dataDir, "ygg.db"));
    const previousPath = process.env.PATH;
    // The registry looks its commands up on the server's own PATH while it starts.
    if (builtInCommands) process.env.PATH = `${bin}:/usr/bin:/bin`;
    try {
      if (builtInCommands && !["claude", "codex"].every(id => loadAgentRegistry(dataDir).get(id)?.resolvedCommand === join(bin, "npx"))) {
        throw new Error("The stand-in npx was not found, so a session would download and start the real adapter");
      }
      running = startServer({ store, agentEnvironment: { ...testAgentEnvironment, HOME: home, ...inherited }, dataDir, port: 0,
        containerEngine: new FakePackageEngine(), acceptanceOptions: { minFreeGb: 0 }, m8Timings: { tickMs: 0, now: () => Date.now() + clock } });
    } finally {
      if (builtInCommands) process.env.PATH = previousPath;
    }
  }
  async function stop() {
    socket?.close();
    await running.server.stop(true);
    store.close();
  }
  boot();

  async function api(method: string, path: string, status: number, body?: unknown) {
    const { origin } = running.server.url;
    const response = await fetch(`${origin}/api${path}`, {
      method, headers: { Authorization: `Bearer ${running.token}`, Origin: origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(6000),
    });
    const text = await response.text();
    received.push(text);
    const data = response.status !== 204 ? JSON.parse(text) : undefined;
    if (response.status !== status) throw new Error(`${method} ${path} returned ${response.status}, expected ${status}: ${JSON.stringify(data)}`);
    return data;
  }
  const project = projectSchema.parse(await api("POST", "/projects", 201, { path: root }));
  const path = `/projects/${project.id}/conversation`;
  const history = async () => projectConversationResponseSchema.parse(await api("GET", path, 200));
  const conversation = async () => (await history()).conversation;

  return {
    project, path, dataDir, startupGate, briefingGate, api, history, conversation,
    get store() { return store; },
    get engine() { return running.m8; },
    async select(model?: string, id = profileId) {
      const first = !store.m8.project(project.id).settings.coordinatorProfileId;
      const saved = await api("PUT", `${path}/coordinator`, 200, { profileId: id, model });
      // The first coordinator also becomes the only worker. These tests dispatch to another agent.
      if (first) await api("PATCH", `/projects/${project.id}/settings`, 200, { agents: { orchestration: { coordinator: { profileId: id, model } } } });
      return saved;
    },
    /** Hands the coordinator's turns to the server as wakes, which the person did not start, until the result is called. */
    treatTurnsAsWakes(extra: Partial<CoordinatorTurn> = {}) {
      const { m8 } = store;
      const read = m8.project;
      m8.project = id => {
        const state = read(id);
        return state.turn ? { ...state, turn: { ...state.turn, kind: "wake", ...extra } } : state;
      };
      return () => { m8.project = read; };
    },
    send: async (text: string) => conversationMessageEntrySchema.parse(await api("POST", `${path}/messages`, 202, { text })),
    start: async () => startCoordinatorResponseSchema.parse(await api("POST", `${path}/start`, 202)).conversation,
    refusedStart: async () => startCoordinatorRefusedSchema.parse(await api("POST", `${path}/start`, 409)).code,
    status: (status: string) => until(`coordinator status ${status}`, async () => {
      const current = await conversation();
      return current.coordinator?.status === status ? current : undefined;
    }),
    /** Every prompt any coordinator session received. */
    prompts: () => store.listSessions(project.id).filter(session => session.role === "coordinator").flatMap(session =>
      store.replayEvents(0, session.id).flatMap(({ event }) => event.kind === "user_message" ? [event] : [])),
    /** Every response and frame as the server sent it. */
    received,
    /** Moves the project's clock, which a restart keeps, and runs the scheduler. */
    advance(ms: number) { clock += ms; running.m8.tick(); },
    /** The conversation updates the client saw since `listen`. */
    conversations,
    async listen() {
      const url = new URL("/ws", running.server.url);
      url.protocol = "ws:";
      url.searchParams.set("token", running.token);
      socket = new WebSocket(url);
      socket.addEventListener("message", ({ data }) => {
        received.push(String(data));
        const frame = m8ServerMessageSchema.safeParse(JSON.parse(data));
        if (frame.success) frames.push(frame.data);
      });
      socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello", m8: true })));
      await until("M8 subscription", () => frames.find(frame => frame.type === "m8_ready"));
      /** The distinct waiting lists in the order the client saw them. */
      return () => conversations().reduce<ProjectConversation["waitingMessageIds"][]>((seen, { waitingMessageIds }) =>
        Bun.deepEquals(seen.at(-1), waitingMessageIds) && seen.length ? seen : [...seen, waitingMessageIds], []);
    },
    /** Starts the server again on the same data, with only these variables next to the usual ones. */
    async restart(inherited?: Record<string, string>) { await stop(); boot(inherited); await running.m8.ready; },
    async close() { await stop(); await rm(dir, { force: true, recursive: true }); },
  };
}

export type Harness = Awaited<ReturnType<typeof harness>>;
export const holdStartup = async (h: Harness) => {
  await rm(`${h.startupGate}.entered`, { force: true });
  await writeFile(`${h.startupGate}.hold`, "");
};
export const startupEntered = (h: Harness) => until("held startup", async () => await Bun.file(`${h.startupGate}.entered`).exists() || undefined);
export const releaseStartup = (h: Harness) => rm(`${h.startupGate}.hold`);
/** Every coordinator prompt fails with this API error, which also arrives as a reply unless `reply` is given, until `recoverTurns`. */
export async function failTurns(h: Harness, reason = "API Error: 400 rejected", data?: unknown, code?: number, reply?: string) {
  if (reply === undefined) await rm(`${h.briefingGate}.fail-reply`, { force: true });
  else await writeFile(`${h.briefingGate}.fail-reply`, reply);
  if (code === undefined) await rm(`${h.briefingGate}.fail-code`, { force: true });
  else await writeFile(`${h.briefingGate}.fail-code`, String(code));
  if (data === undefined) await rm(`${h.briefingGate}.fail-data`, { force: true });
  else await writeFile(`${h.briefingGate}.fail-data`, JSON.stringify(data));
  await writeFile(`${h.briefingGate}.fail`, reason);
}
/** The next turns fail as Claude's adapter reports a limit that resets then. Returns that time. */
export async function limitUntil(h: Harness, ms: number) {
  const seconds = Math.floor((Date.now() + ms) / 1000);
  await failTurns(h, usageLimit, { errorKind: "rate_limit", rateLimit: { status: "rejected", resetsAt: seconds } });
  return new Date(seconds * 1000).toISOString();
}
/** Only prompts that start with this text can fail. */
export const failOnly = (h: Harness, prefix: string) => writeFile(`${h.briefingGate}.fail-only`, prefix);
export const recoverTurns = (h: Harness) => rm(`${h.briefingGate}.fail`);
export const carrying = (h: Harness, seq: number) => h.prompts().filter(({ text }) => text.includes(`Person message ${seq}\n`));
