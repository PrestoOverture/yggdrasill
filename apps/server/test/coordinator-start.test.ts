import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  conversationMessageEntrySchema, m8ServerMessageSchema, projectConversationResponseSchema, projectSchema, startCoordinatorRefusedSchema,
  startCoordinatorResponseSchema, type M8ServerMessage, type ProjectConversation,
} from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { openStore } from "../src/store/index.js";
import { FakePackageEngine } from "./fixtures/fake-package-engine.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const testTimeout = 20_000;
const profileId = "default:claude";
const refusedModel = "wrong-model";
const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;
function sandboxTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run, testTimeout);
  else test(name, run, testTimeout);
}

async function until<T>(name: string, read: () => T | undefined | Promise<T | undefined>, timeoutMs = 8000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(12);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-start-")));
  const [root, dataDir, home] = ["project", "data", "home"].map(name => join(dir, name));
  const logs = join(home, ".npm", "_logs");
  const startupGate = join(logs, "startup");
  const briefingGate = join(logs, "hold-briefing");
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(logs, { recursive: true })]);
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await writeFile(join(root, "tracked.txt"), "main checkout\n");
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
  await writeFile(join(dataDir, "agents.json"), JSON.stringify([
    { id: "claude", name: "Coordinator", args: ["--m8-role=coordinator", "--modes"],
      env: { FAKE_COORDINATOR_STARTUP_GATE: startupGate, FAKE_COORDINATOR_BRIEFING_GATE: briefingGate, FAKE_REFUSED_MODEL: refusedModel } },
    { id: "codex", name: "Worker", args: ["--m8-role=worker", "--config-modes", "--codex-modes"], env: { FAKE_M8_CHECKOUT: root } },
  ].map(agent => ({ ...agent, command: process.execPath, args: [fixture, ...agent.args, "--models"] }))));

  let store: ReturnType<typeof openStore>;
  let running: ReturnType<typeof startServer>;
  let socket: WebSocket | undefined;
  function boot() {
    store = openStore(join(dataDir, "ygg.db"));
    running = startServer({ store, agentEnvironment: { ...testAgentEnvironment, HOME: home }, dataDir, port: 0,
      containerEngine: new FakePackageEngine(), acceptanceOptions: { minFreeGb: 0 }, m8Timings: { tickMs: 0 } });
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
    const data = response.status !== 204 ? await response.json() : undefined;
    if (response.status !== status) throw new Error(`${method} ${path} returned ${response.status}, expected ${status}: ${JSON.stringify(data)}`);
    return data;
  }
  const project = projectSchema.parse(await api("POST", "/projects", 201, { path: root }));
  const path = `/projects/${project.id}/conversation`;
  const history = async () => projectConversationResponseSchema.parse(await api("GET", path, 200));
  const conversation = async () => (await history()).conversation;

  return {
    project, path, startupGate, briefingGate, api, history, conversation,
    get store() { return store; },
    get engine() { return running.m8; },
    select: (model?: string, id = profileId) => api("PUT", `${path}/coordinator`, 200, { profileId: id, model }),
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
    async listen() {
      const url = new URL("/ws", running.server.url);
      url.protocol = "ws:";
      url.searchParams.set("token", running.token);
      const frames: M8ServerMessage[] = [];
      socket = new WebSocket(url);
      socket.addEventListener("message", ({ data }) => {
        const frame = m8ServerMessageSchema.safeParse(JSON.parse(data));
        if (frame.success) frames.push(frame.data);
      });
      socket.addEventListener("open", () => socket!.send(JSON.stringify({ type: "hello", m8: true })));
      await until("M8 subscription", () => frames.find(frame => frame.type === "m8_ready"));
      /** The distinct waiting lists in the order the client saw them. */
      return () => frames.flatMap(frame => frame.type === "m8_conversation" ? [frame.conversation] : [])
        .reduce<ProjectConversation["waitingMessageIds"][]>((seen, { waitingMessageIds }) =>
          Bun.deepEquals(seen.at(-1), waitingMessageIds) && seen.length ? seen : [...seen, waitingMessageIds], []);
    },
    async restart() { await stop(); boot(); await running.m8.ready; },
    async close() { await stop(); await rm(dir, { force: true, recursive: true }); },
  };
}

type Harness = Awaited<ReturnType<typeof harness>>;
const holdStartup = async (h: Harness) => {
  await rm(`${h.startupGate}.entered`, { force: true });
  await writeFile(`${h.startupGate}.hold`, "");
};
const startupEntered = (h: Harness) => until("held startup", async () => await Bun.file(`${h.startupGate}.entered`).exists() || undefined);
const releaseStartup = (h: Harness) => rm(`${h.startupGate}.hold`);
const carrying = (h: Harness, seq: number) => h.prompts().filter(({ text }) => text.includes(`Person message ${seq}\n`));

sandboxTest("a refused model keeps the message waiting with its reason, and one start delivers it once with a working model", async () => {
  const h = await harness();
  try {
    const waiting = await h.listen();
    await h.select(refusedModel);
    const sent = await h.send("Plan the export");
    const failed = await h.status("error");
    expect(failed.waitingMessageIds).toEqual([sent.id]);
    expect(failed.coordinator?.detail).toContain("verify the requested model");
    expect(h.prompts()).toEqual([]);

    // Starting again with the same model fails in the same way and still keeps one copy.
    expect(await h.start()).toMatchObject({ coordinator: { status: "starting" }, waitingMessageIds: [sent.id] });
    expect(await h.status("error")).toMatchObject({ coordinator: { detail: failed.coordinator?.detail }, waitingMessageIds: [sent.id] });

    const selected = await h.select("small");
    expect(selected.conversation).toMatchObject({ coordinator: { status: "closed", sessionId: null }, waitingMessageIds: [sent.id] });
    expect(waiting()).toEqual([[], [sent.id]]);
    const started = await h.start();
    expect(started).toMatchObject({ coordinator: { status: "starting", model: "small" }, waitingMessageIds: [sent.id] });
    expect(started.coordinator?.detail).toBeUndefined();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(waiting()).toEqual([[], [sent.id], []]);
    expect(h.prompts().map(prompt => prompt.coordinatorTurnKind)).toEqual(["briefing"]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    const { entries } = await h.history();
    expect(entries.map(entry => entry.kind === "message" && entry.message.text)).toEqual(["Plan the export", "Acknowledged"]);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
  } finally { await h.close(); }
});

sandboxTest("a start is refused with nothing waiting, while starting or active, and after a provider change", async () => {
  const h = await harness();
  try {
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    const profile = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Edited", env: [] }) as { id: string };
    await h.select(refusedModel, profile.id);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    const sent = await h.send("Hello");
    await h.status("error");

    await h.api("PATCH", `/profiles/${profile.id}`, 200, { env: [{ key: "FIXTURE_ENDPOINT", value: "https://other.test", secret: false }] });
    const refusal = await h.api("POST", `${h.path}/start`, 409);
    expect(refusal).toEqual({ code: "coordinator_configuration_changed", error: expect.stringContaining("configuration changed") });
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "error" }, waitingMessageIds: [sent.id] });
    expect(h.store.listSessions().filter(session => session.status !== "error")).toEqual([]);

    // Selecting the coordinator again confirms its new configuration.
    await h.select("small", profile.id);
    await holdStartup(h);
    await h.start();
    await startupEntered(h);
    expect(await h.refusedStart()).toBe("coordinator_active");
    await writeFile(h.briefingGate, "");
    await releaseStartup(h);
    await h.status("running");
    expect(await h.refusedStart()).toBe("coordinator_active");
    const later = await h.send("Queued behind the running turn");
    expect((await h.conversation()).waitingMessageIds).toEqual([later.id]);
    expect(await h.refusedStart()).toBe("coordinator_active");
  } finally { await h.close(); }
});

sandboxTest("two start requests at once start one session", async () => {
  const h = await harness();
  try {
    await h.select(refusedModel);
    const sent = await h.send("Only once");
    await h.status("error");
    await h.select("small");
    const before = h.store.listSessions().length;
    const responses = await Promise.allSettled([h.start(), h.start()]);
    expect(responses.map(response => response.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String(responses.flatMap(response => response.status === "rejected" ? [response.reason] : [])[0])).toContain("coordinator_active");
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(h.store.listSessions()).toHaveLength(before + 1);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("the waiting messages survive a restart and leave out wakes and Task messages", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello"); // The first message arrives in the briefing, where the fixture calls no tools.
    await h.status("idle");
    await h.send('M8 [{"name":"create_task","args":{"title":"Held","brief":"hold","profileId":"default:codex"}}]');
    await until("held Task", () => h.store.m8.tasks.list(h.project.id).find(({ item }) => item.sessionId && item.state === "working"));
    await h.status("idle");
    await h.send("#1 a message to the Task");
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    expect(await h.refusedStart()).toBe("no_waiting_messages");

    await h.select(refusedModel);
    const sent = await h.send("Still waiting after the restart");
    await h.status("error");
    await h.select("small");
    const id = randomUUID();
    h.store.m8.turns.set(h.project.id, id, { id, chainId: id, kind: "wake", state: "queued", availableAt: 0, text: "" });
    expect((await h.conversation()).waitingMessageIds).toEqual([sent.id]);
    await h.restart();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: [sent.id] });
    await h.start();
    await until("delivery", async () => !(await h.conversation()).waitingMessageIds?.length || undefined);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("Stop discards the waiting message it started with and keeps later ones, live", async () => {
  const h = await harness();
  try {
    const waiting = await h.listen();
    await h.select("small");
    await holdStartup(h);
    const first = await h.send("Discard this");
    await startupEntered(h);
    const second = await h.send("Keep this");
    const { coordinator, waitingMessageIds } = await h.conversation();
    expect(waitingMessageIds).toEqual([first.id, second.id]);
    await h.api("POST", `${h.path}/stop`, 200, { turnId: coordinator?.activeTurnId });
    expect((await h.conversation()).waitingMessageIds).toEqual([second.id]);
    await releaseStartup(h);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, first.seq)).toEqual([]);
    expect(carrying(h, second.seq)).toHaveLength(1);
    // A message to a live session leaves the list when its own turn starts.
    const third = await h.send("Delivered to the live session");
    await until("third delivery", () => h.prompts().find(({ text }) => text === "Delivered to the live session"));
    await h.status("idle");
    expect(waiting()).toEqual([[], [first.id], [first.id, second.id], [second.id], [], [third.id], []]);
  } finally { await h.close(); }
});

sandboxTest("an answer restored after an interrupted briefing waits again", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send('M8 [{"name":"ask_question","args":{"text":"Which format?"}}]');
    const card = await until("question", async () => (await h.history()).pendingDecisions?.[0]);
    await h.status("idle");
    await writeFile(h.briefingGate, "");
    await h.restart();
    const answer = await h.api("POST", `${h.path}/cards/${card.id}/answer`, 202, { text: "CSV" });
    await until("carried answer", () => h.store.m8.project(h.project.id).turn?.carried);
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    await rm(h.briefingGate);
    await holdStartup(h);
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual([answer.id]);
    await releaseStartup(h);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
  } finally { await h.close(); }
});

const label = "fixture-gateway-label";
const token = "fixture-secret-token";
const environment = [
  { key: "FAKE_AGENT_LABEL", value: label, secret: false }, { key: "FAKE_AGENT_TOKEN", value: token, secret: true },
];

sandboxTest("startup reasons are short and hide secrets and environment values, also after the profile changed", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway",
      env: [...environment, { key: "FAKE_LONG_STARTUP_ERROR", value: "enabled", secret: false }] }) as { id: string };
    await h.select(undefined, id);
    await holdStartup(h);
    const sent = await h.send("Hello");
    await startupEntered(h);
    // The held launch still has the old values, although a refused message has read the new ones since.
    await h.api("PATCH", `/profiles/${id}`, 200, { env: [] });
    await h.api("POST", `${h.path}/messages`, 409, { text: "Refused by the provider check" });
    await releaseStartup(h);
    const { coordinator, waitingMessageIds } = await h.status("error");
    expect(waitingMessageIds).toEqual([sent.id]);
    expect(coordinator?.detail).toMatch(/^Gateway •••• refused •••• detail .* … .*account is disabled$/);
    expect(coordinator?.detail?.length).toBeLessThanOrEqual(500);
    expect(JSON.stringify(await h.history())).not.toMatch(new RegExp(`${label}|${token}|hunter2`));
  } finally { await h.close(); }
});

sandboxTest("an unexpected error before a turn keeps its reason, and the message still waits", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: environment }) as { id: string };
    const { recentMessages } = h.store.m8;
    h.store.m8.recentMessages = () => { throw new Error(`disk I/O error near ${label} ${token}`); };
    await h.select(undefined, id);
    const first = await h.send("Hello");
    const failed = await h.status("error");
    expect(failed).toMatchObject({ waitingMessageIds: [first.id],
      coordinator: { detail: "Coordinator could not start a turn: disk I/O error near •••• ••••" } });
    h.store.m8.recentMessages = recentMessages;
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);

    // The same on a live session, before the agent accepts the person's own turn.
    const { get } = h.store.m8.entries;
    h.store.m8.entries.get = () => {
      h.store.m8.entries.get = get;
      throw new Error("database is locked");
    };
    const second = await h.send("Deliver me later");
    expect(await h.status("error")).toMatchObject({ waitingMessageIds: [second.id],
      coordinator: { detail: "Coordinator could not start a turn: database is locked" } });
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, second.seq)).toHaveLength(1);
    expect(h.prompts().some(({ text }) => text === "Deliver me later")).toBeFalse();
  } finally { await h.close(); }
});

for (const [text, detail] of [
  ["fail coordinator turn", "Agent prompt failed: Gateway •••• rejected ••••"],
  ["exit coordinator", "Agent process exited (7): Lost ••••"],
] as const) {
  sandboxTest(`a turn that ends with an error keeps its reason and the messages behind it: ${text}`, async () => {
    const h = await harness();
    try {
      const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: environment }) as { id: string };
      await h.select(undefined, id);
      await h.send("Hello");
      await h.status("idle");
      await h.send("hold at coordinator approval");
      const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
      const failing = await h.send(text);
      const behind = await h.send("Behind the failing turn");
      expect((await h.conversation()).waitingMessageIds).toEqual([failing.id, behind.id]);
      await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
      const failed = await h.status("error");
      expect(failed).toMatchObject({ coordinator: { detail }, waitingMessageIds: [behind.id] });
      await h.start();
      expect((await h.status("idle")).waitingMessageIds).toEqual([]);
      expect(carrying(h, behind.seq)).toHaveLength(1);
    } finally { await h.close(); }
  });
}
