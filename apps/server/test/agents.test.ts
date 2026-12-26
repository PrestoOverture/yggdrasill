import { expect, spyOn, test } from "bun:test";
import { chmod, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  apiErrorSchema, eventEnvelopeSchema, publicProfileSchema, serverMessageSchema, sessionInfoSchema,
  type AgentDef, type AgentEvent, type ServerMessage, type SessionInfo,
} from "@ygg/protocol";
import { loadAgentRegistry } from "../src/agents/registry.js";
import { RequestError } from "@agentclientprotocol/sdk/unstable";
import { isQuotaFailure, quotaReset, spawnAcp } from "../src/agents/acp/adapter.js";
import type { AgentServices } from "../src/http/agent-routes.js";
import { createRequestHandler } from "../src/http/handler.js";
import { createProfiles } from "../src/profiles/store.js";
import { createSessionManager, withoutUnsavableAlways } from "../src/sessions/manager.js";
import { openStore, type Store } from "../src/store/index.js";
import { createWebSocketHub } from "../src/ws/hub.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const origin = "http://127.0.0.1:4317";
const token = "test-token";
const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const fakeAgent = { id: "fake", name: "Fake ACP", command: process.execPath, args: [fixture] };

function startupClock(sampleCpu: (pid: number) => Promise<Map<number, number>> = async () => new Map()) {
  let now = 0;
  const samples = new Set<() => Promise<void>>();
  return {
    now: () => now,
    sampleCpu,
    scheduleSample(sample: () => Promise<void>) {
      samples.add(sample);
      return () => { samples.delete(sample); };
    },
    get watching() { return samples.size > 0; },
    async advanceTo(time: number) {
      now = time;
      for (const sample of samples) await sample();
      // Let cancellation propagate through the SDK and remove its scheduled check.
      await new Promise<void>(resolve => setImmediate(resolve));
    },
  };
}

function connectStartupAgent(clock: ReturnType<typeof startupClock>, args: string[] = [], env = testAgentEnvironment) {
  return spawnAcp({
    agentId: fakeAgent.id, command: fakeAgent.command, args: [fixture, ...args],
    cwd: tmpdir(), env, secretValues: [],
  }, clock);
}

test("ACP startup allows continued output beyond 30 seconds and detects a silent hang", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-startup-"));
  const progressClock = startupClock();
  const progressing = connectStartupAgent(progressClock, [], { ...testAgentEnvironment, FAKE_STARTUP_PROGRESS_DIR: dir });
  try {
    const initialized = progressing.initialize();
    void initialized.catch(() => {});
    for (const [step, time] of [["first", 20_000], ["second", 50_000]] as const) {
      await progressClock.advanceTo(time);
      const output = Promise.withResolvers<void>();
      const now = progressClock.now;
      // With sampling paused, the next clock read comes from observing the fixture's stderr.
      const observed = spyOn(progressClock, "now").mockImplementationOnce(() => {
        output.resolve();
        return now();
      });
      try {
        await writeFile(join(dir, step), "");
        await Promise.race([output.promise, initialized]);
      } finally {
        observed.mockRestore();
      }
    }
    await progressClock.advanceTo(100_000);
    expect(progressClock.watching).toBeTrue();
    await writeFile(join(dir, "finish"), "");
    await initialized;
    expect(progressing.capabilities.loadSession).toBeTrue();
  } finally {
    await progressing.close();
    await rm(dir, { recursive: true, force: true });
  }

  const silentClock = startupClock();
  const hanging = connectStartupAgent(silentClock, ["--hang-on-start"]);
  try {
    const initialized = hanging.initialize();
    void initialized.catch(() => {});
    await silentClock.advanceTo(59_999);
    expect(silentClock.watching).toBeTrue();
    await silentClock.advanceTo(60_000);
    expect(silentClock.watching).toBeFalse();
    await expect(initialized).rejects.toThrow("Agent startup stalled during initialize");
  } finally {
    await hanging.close();
  }
});

test("ACP startup treats increasing descendant CPU time as progress", async () => {
  let cpu = 0;
  const clock = startupClock(async pid => new Map([[pid, 0], [pid + 1, cpu]]));
  const adapter = connectStartupAgent(clock, ["--hang-on-start"]);
  try {
    const initialized = adapter.initialize();
    void initialized.catch(() => {});
    for (const time of [20_000, 40_000, 60_000, 80_000, 100_000]) {
      cpu++;
      await clock.advanceTo(time);
    }
    await clock.advanceTo(159_999);
    expect(clock.watching).toBeTrue();
    await clock.advanceTo(160_000);
    expect(clock.watching).toBeFalse();
    await expect(initialized).rejects.toThrow("Agent startup stalled during initialize");
  } finally {
    await adapter.close();
  }
});

function createApi(store: Store, agents: AgentServices) {
  const handle = createRequestHandler({ store, token, webRoot: "", agents });
  return async function api(method: string, path: string, body?: unknown): Promise<Response> {
    const response = await handle(new Request(`${origin}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Origin: origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { origin, upgrade: () => false });
    if (!response) throw new Error("Expected HTTP response");
    return response;
  };
}

async function harness(extraAgents: AgentDef[] = []) {
  const dir = await mkdtemp(join(tmpdir(), "ygg-agents-"));
  await writeFile(join(dir, "agents.json"), JSON.stringify([
    { ...fakeAgent, modelArg: "--model" },
    { ...fakeAgent, id: "no-load", args: [fixture, "--no-load"] },
    ...extraAgents,
  ]));
  const store = openStore(join(dir, "ygg.db"));
  const registry = loadAgentRegistry(dir);
  const profiles = createProfiles(store, registry, dir);
  const hub = createWebSocketHub(store);
  const sessions = createSessionManager({ store, registry, profiles, hub, dataDir: dir, agentEnvironment: testAgentEnvironment });
  const api = createApi(store, { registry, profiles, sessions });
  const { project } = store.addProject(await realpath(dir));

  return {
    api, store, hub, sessions, project, dir,
    async createSession(profileId = "default:fake", cwd?: string): Promise<SessionInfo> {
      const result = await api("POST", "/sessions", { projectId: project.id, profileId, cwd });
      if (!result.ok) throw new Error(JSON.stringify(store.replayEvents()));
      expect(result.status).toBe(201);
      return sessionInfoSchema.parse(await result.json());
    },
    async waitForEvent<K extends AgentEvent["kind"]>(
      id: string, kind: K, matches: (event: Extract<AgentEvent, { kind: K }>) => boolean = () => true,
    ) {
      for (let attempt = 0; attempt < 450; attempt++) {
        const last = store.replayEvents(0, id).reverse().find(({ event }) =>
          event.kind === kind && matches(event as Extract<AgentEvent, { kind: K }>));
        if (last) return last.event as Extract<AgentEvent, { kind: K }>;
        await Bun.sleep(10);
      }
      throw new Error(`Timed out waiting for ${kind}`);
    },
    async close() {
      for (const session of sessions.list()) await sessions.close(session.id);
      store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

for (const [action, detached] of [["close", false], ["close", true], ["--fail-on-start", false], ["--reject-session", false]] as const) {
  // A descendant outside the group is found through /bin/ps, which Seatbelt denies.
  const skip = process.platform === "win32" || (detached && process.env.YGG_CONFINED === "1");
  test.skipIf(skip)(`session ${action} reaps a ${detached ? "detached " : ""}descendant that ignores SIGTERM`, async () => {
    const h = await harness([{ ...fakeAgent, id: "launcher", args: [fixture, ...(action === "close" ? [] : [action])] }]);
    try {
      const trace = join(h.dir, "descendant");
      const profile = publicProfileSchema.parse(await (await h.api("POST", "/profiles", {
        name: "Launcher", agentId: "launcher", env: [{ key: "FAKE_DESCENDANT_TRACE", value: trace, secret: false },
          ...(detached ? [{ key: "FAKE_DESCENDANT_DETACHED", value: "1", secret: false }] : [])],
      })).json());
      if (action === "close") {
        const session = await h.createSession(profile.id);
        process.kill((await Bun.file(trace).json()).pid, 0);
        await h.sessions.close(session.id);
      } else {
        expect((await h.api("POST", "/sessions", { projectId: h.project.id, profileId: profile.id })).status).toBe(502);
      }
      const { pid } = await Bun.file(trace).json();
      expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    } finally { await h.close(); }
  });
}

test.each([
  ["--modes", "session/set_mode"],
  ["--config-modes", "session/set_config_option"],
])("session modes advertised via %s persist and broadcast through start, switch, update, and load", async (flag, method) => {
  const h = await harness([{ ...fakeAgent, id: "with-modes", args: [fixture, flag] }]);
  const modeRequestFile = join(h.dir, "mode-request.json");
  const modes = [
    { id: "default", name: "Default" },
    { id: "plan", name: "Plan", description: "Plan before making edits" },
    { id: "acceptEdits", name: "Accept edits" },
    { id: "bypassPermissions", name: "Bypass permissions" },
  ];
  try {
    const response = await h.api("POST", "/profiles", {
      agentId: "with-modes", name: "Fake with modes",
      env: [{ key: "FAKE_MODE_REQUEST_FILE", value: modeRequestFile, secret: false }],
    });
    expect(response.status).toBe(201);
    const profile = publicProfileSchema.parse(await response.json());
    const frames: SessionInfo[] = [];
    h.hub.websocket.message({
      send(frame) {
        const message = serverMessageSchema.parse(JSON.parse(frame));
        if (message.type === "session") frames.push(message.session);
      },
      close() { throw new Error("Unexpected WebSocket close"); },
    }, JSON.stringify({ type: "hello" }));

    const session = await h.createSession(profile.id);
    const modePath = `/sessions/${session.id}/mode`;
    expect(session.mode).toEqual({ currentId: "default", available: modes });
    expect(frames.at(-1)?.mode).toEqual(session.mode);
    expect(await Bun.file(modeRequestFile).exists()).toBe(false);

    expect((await h.api("POST", modePath, { modeId: "invalid" })).status).toBe(400);
    expect(await Bun.file(modeRequestFile).exists()).toBe(false);
    expect((await h.api("POST", modePath, { modeId: "plan" })).status).toBe(204);
    expect(await Bun.file(modeRequestFile).json()).toEqual({ method, sessionId: session.agentSessionId, modeId: "plan" });
    expect(h.store.getSession(session.id)?.mode).toEqual({ currentId: "plan", available: modes });
    expect(frames.at(-1)?.mode?.currentId).toBe("plan");

    const beforeUpdate = frames.length;
    await h.sessions.promptAndWait(session.id, "agent changes mode");
    expect(h.store.getSession(session.id)?.mode).toEqual({ currentId: "default", available: modes });
    expect(frames.slice(beforeUpdate).map(({ status, mode }) => [status, mode?.currentId])).toEqual([
      ["running", "plan"], ["running", "default"], ["idle", "default"],
    ]);

    await h.sessions.promptAndWait(session.id, "exit");
    const resumed = await h.api("POST", `/sessions/${session.id}/resume`);
    expect(resumed.status).toBe(200);
    expect(sessionInfoSchema.parse(await resumed.json()).mode).toEqual({ currentId: "acceptEdits", available: modes });
    expect(frames.at(-1)?.mode?.currentId).toBe("acceptEdits");
  } finally {
    await h.close();
  }
});

test("a profile's mode is applied at session start and an unavailable mode is reported", async () => {
  const h = await harness([{ ...fakeAgent, id: "with-modes", args: [fixture, "--modes"] }]);
  try {
    const modeRequestFile = join(h.dir, "default-mode-request.json");
    const created = await h.api("POST", "/profiles", {
      agentId: "with-modes", name: "Start in plan", defaultMode: "plan",
      env: [{ key: "FAKE_MODE_REQUEST_FILE", value: modeRequestFile, secret: false }],
    });
    expect(created.status).toBe(201);
    const profile = publicProfileSchema.parse(await created.json());
    expect(profile.defaultMode).toBe("plan");
    const session = await h.createSession(profile.id);
    expect(session.mode?.currentId).toBe("plan");
    expect(await Bun.file(modeRequestFile).json()).toEqual({
      method: "session/set_mode", sessionId: session.agentSessionId, modeId: "plan",
    });

    await rm(modeRequestFile);
    await h.sessions.promptAndWait(session.id, "exit");
    const resumed = await h.sessions.resume(session.id);
    expect(resumed.mode?.currentId).toBe("acceptEdits");
    expect(await Bun.file(modeRequestFile).exists()).toBe(false);

    const patched = await h.api("PATCH", `/profiles/${profile.id}`, { defaultMode: "missing" });
    expect(publicProfileSchema.parse(await patched.json()).defaultMode).toBe("missing");
    const unsupported = await h.createSession(profile.id);
    expect(unsupported.mode?.currentId).toBe("default");
    expect(await h.waitForEvent(unsupported.id, "status")).toEqual({
      kind: "status", status: "idle", detail: "Profile default mode is unavailable",
    });
    expect(await Bun.file(modeRequestFile).exists()).toBe(false);

    const cleared = await h.api("PATCH", `/profiles/${profile.id}`, { defaultMode: "" });
    expect(publicProfileSchema.parse(await cleared.json()).defaultMode).toBeUndefined();
    const modeless = await h.createSession();
    expect(modeless.mode).toBeUndefined();
    expect((await h.api("POST", `/sessions/${modeless.id}/mode`, { modeId: "plan" })).status).toBe(409);
  } finally {
    await h.close();
  }
});

test("Claude launch env resolves an executable on PATH and omits the default without one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-claude-path-"));
  const previousPath = process.env.PATH;
  const executable = join(dir, "claude");
  try {
    process.env.PATH = dir;
    expect(loadAgentRegistry(dir).get("claude")?.env?.CLAUDE_CODE_EXECUTABLE).toBeUndefined();
    await writeFile(executable, "#!/bin/sh\nexit 0\n");
    expect(loadAgentRegistry(dir).get("claude")?.env?.CLAUDE_CODE_EXECUTABLE).toBeUndefined();
    await chmod(executable, 0o755);
    expect(loadAgentRegistry(dir).get("claude")?.env?.CLAUDE_CODE_EXECUTABLE).toBe(executable);
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await rm(dir, { recursive: true, force: true });
  }
});

test.each([
  ["--fail-on-start", "Agent process exited (1): boom •••• ••••"],
  ["--reject-session", "session refused ••••"],
])("start failure %s returns a redacted diagnostic and persists the error status", async (flag, detail) => {
  const h = await harness([{
    ...fakeAgent, id: "broken", args: [fixture, flag], env: { FAKE_REGISTRY_API_KEY: "registry-demo-secret" },
  }]);
  try {
    const profileResponse = await h.api("POST", "/profiles", {
      agentId: "broken", name: "Broken agent",
      env: [{ key: "FAKE_AGENT_TOKEN", value: "profile-demo-secret", secret: true }],
    });
    const profile = publicProfileSchema.parse(await profileResponse.json());
    const response = await h.api("POST", "/sessions", { projectId: h.project.id, profileId: profile.id });
    expect(response.status).toBe(502);
    expect(apiErrorSchema.parse(await response.json()).error).toBe(detail);

    const list = await h.api("GET", `/sessions?projectId=${h.project.id}`);
    const sessions = sessionInfoSchema.array().parse(await list.json());
    expect(sessions).toHaveLength(1);
    expect(sessions[0].status).toBe("error");
    const events = await h.api("GET", `/sessions/${sessions[0].id}/events`);
    expect(eventEnvelopeSchema.array().parse(await events.json()).map(({ event }) => event)).toEqual([
      { kind: "status", status: "starting" },
      { kind: "status", status: "error", detail },
    ]);
  } finally {
    await h.close();
  }
});

test("fake ACP prompt persists ordered normalized events before WebSocket fan-out", async () => {
  const h = await harness();
  try {
    const link = join(h.dir, "cwd-link");
    await symlink(h.project.path, link);
    expect((await h.api("POST", "/sessions", {
      projectId: h.project.id, profileId: "default:fake", cwd: ".",
    })).status).toBe(400);
    const session = await h.createSession("default:fake", link);
    expect(session.cwd).toBe(h.project.path);

    const live: number[] = [];
    const persistedAtSend: boolean[] = [];
    h.hub.websocket.message({
      send(frame) {
        const message: ServerMessage = JSON.parse(frame);
        if (message.type !== "event") return;
        const { seq, sessionId } = message.envelope;
        live.push(seq);
        persistedAtSend.push(h.store.replayEvents(seq - 1, sessionId)[0]?.seq === seq);
      },
      close() { throw new Error("Unexpected WebSocket close"); },
    }, JSON.stringify({ type: "hello", afterSeq: h.store.replayEvents().at(-1)?.seq }));

    expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text: "hello" })).status).toBe(202);
    await h.waitForEvent(session.id, "turn_end");
    const result = await h.api("GET", `/sessions/${session.id}/events`);
    const envelopes = eventEnvelopeSchema.array().parse(await result.json());
    expect(envelopes).toEqual(h.store.replayEvents(0, session.id));
    expect(envelopes.every((item, i) => i === 0 || item.seq > envelopes[i - 1].seq)).toBe(true);
    expect(live).toEqual(envelopes.slice(2).map(item => item.seq));
    expect(persistedAtSend).toEqual(live.map(() => true));

    const events = envelopes.map(({ event }) => event).filter(event => event.kind !== "status");
    const firstChunk = events[1];
    if (firstChunk.kind !== "agent_message") throw new Error("Expected a text chunk");
    expect(events).toEqual([
      { kind: "user_message", text: "hello" },
      { kind: "agent_message", messageId: firstChunk.messageId, text: "Hello ", final: false },
      { kind: "agent_message", messageId: firstChunk.messageId, text: "world", final: false },
      { kind: "agent_thought", messageId: expect.any(String), text: "Thinking" },
      { kind: "tool_call", toolCallId: "tool-1", title: "Read file", toolKind: "read",
        locations: ["/fake/readme.txt"], status: "pending" },
      { kind: "tool_call", toolCallId: "tool-1", title: "Read file", toolKind: "read",
        locations: ["/fake/readme.txt"], status: "completed", output: "file content" },
      { kind: "plan", entries: [{ content: "Read file", status: "completed", priority: "high" }] },
      { kind: "agent_message", messageId: firstChunk.messageId, text: "", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
    ]);

    const after = envelopes[3].seq;
    const replay = await h.api("GET", `/sessions/${session.id}/events?after=${after}`);
    expect(await replay.json()).toEqual(envelopes.slice(4));
    const filtered = await h.api("GET", `/sessions?projectId=${h.project.id}`);
    expect(await filtered.json()).toEqual([{ ...session, status: "idle" }]);
    expect((await h.api("DELETE", `/sessions/${session.id}`)).status).toBe(204);
    expect(h.store.getSession(session.id)?.status).toBe("closed");
  } finally {
    await h.close();
  }
});

test("POST approval resolves a persisted permission request and sends the chosen ACP option ID", async () => {
  const h = await harness();
  try {
    const { id } = await h.createSession();
    expect((await h.api("POST", `/sessions/${id}/prompt`, { text: "approve" })).status).toBe(202);
    const approval = await h.waitForEvent(id, "approval_request");
    expect(h.store.getSession(id)?.status).toBe("awaiting_approval");
    expect(h.sessions.listPendingApprovals()).toEqual([{
      sessionId: id, requestId: approval.requestId, toolCallId: "tool-approval", title: "Write a file", purpose: "Write a file",
      options: [
        { optionId: "allow-current", name: "Allow", kind: "allow_once" },
        { optionId: "reject-current", name: "Reject", kind: "reject_once" },
      ],
    }]);
    const endpoint = `/sessions/${id}/approval`;
    expect((await h.api("POST", endpoint, { requestId: approval.requestId, optionId: "invalid" })).status).toBe(400);
    expect((await h.api("POST", endpoint, { requestId: approval.requestId, optionId: "reject-current" })).status).toBe(204);
    await h.waitForEvent(id, "turn_end");
    const events = h.store.replayEvents(0, id).map(({ event }) => event);
    expect(events).toContainEqual({
      kind: "approval_resolved", requestId: approval.requestId, optionId: "reject-current",
    });
    expect(events).toContainEqual({
      kind: "agent_message", messageId: expect.any(String), text: "selected reject-current", final: false,
    });
    expect(h.sessions.listPendingApprovals()).toEqual([]);
  } finally {
    await h.close();
  }
});

test("missing ACP description and title leave purpose absent, including on the fallback title", async () => {
  const h = await harness();
  try {
    const { id } = await h.createSession();
    await h.api("POST", `/sessions/${id}/prompt`, { text: "approve without purpose" });
    const approval = await h.waitForEvent(id, "approval_request");
    expect(approval.title).toBe("Tool call");
    expect(approval).not.toHaveProperty("purpose");
    await h.api("POST", `/sessions/${id}/approval`, { requestId: approval.requestId, optionId: "reject-current" });
    await h.waitForEvent(id, "turn_end");
  } finally { await h.close(); }
});

test("announced ACP subagents route nested activity into the parent stream", async () => {
  const h = await harness([{ ...fakeAgent, id: "with-subagents", args: [fixture, "--subagents"] }]);
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const { id } = await h.createSession("default:with-subagents");
    expect(await h.sessions.promptAndWait(id, "subagents")).toEqual({ stopReason: "end_turn", finalMessage: "Parent reply" });
    const response = await h.api("GET", `/sessions/${id}/events`);
    const envelopes = eventEnvelopeSchema.array().parse(await response.json());
    expect(envelopes).toEqual(h.store.replayEvents());
    expect(envelopes.every(event => event.sessionId === id)).toBe(true);
    const events = envelopes.map(({ event }) => event);
    const childId = "fake-acp-child";
    const grandchildId = "fake-acp-grandchild";
    expect(events.filter(event => event.kind === "subagent")).toEqual([
      { kind: "subagent", subagentId: childId, title: "Researcher", description: "Look up the answer", state: "running" },
      { kind: "subagent", subagentId: grandchildId, title: "Reader" },
      { kind: "subagent", subagentId: childId, state: "idle" },
    ]);
    expect(events.filter(event => event.kind === "tool_call")).toEqual([
      expect.objectContaining({ toolCallId: "shared-tool-id", title: "Parent tool" }),
      expect.objectContaining({ toolCallId: "shared-tool-id", title: "Child tool", subagentId: childId }),
      expect.objectContaining({ toolCallId: "shared-tool-id", title: "Child tool", subagentId: childId, status: "completed" }),
    ]);
    const replies = events.filter(event => event.kind === "agent_message");
    for (const [subagentId, text] of [[childId, "Child reply and more"], [grandchildId, "Grandchild reply"]]) {
      const chunks = replies.filter(event => event.subagentId === subagentId);
      expect(chunks.map(event => event.text).join("")).toBe(text);
      expect(new Set(chunks.map(event => event.messageId)).size).toBe(1);
      expect(chunks.at(-1)?.final).toBe(true);
    }
    expect(JSON.stringify(events)).not.toContain("Unannounced reply");
    expect(events.some(event => event.kind === "approval_request")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
    await h.close();
  }
});

test("a background child permission request waits for a choice through the parent approval endpoint", async () => {
  const h = await harness();
  try {
    const { id } = await h.createSession();
    const childId = "fake-acp-child";
    expect(await h.sessions.promptAndWait(id, "approve child in background")).toMatchObject({ stopReason: "end_turn" });
    const approval = await h.waitForEvent(id, "approval_request");
    expect(approval.subagentId).toBe(childId);
    expect(h.store.getSession(id)?.status).toBe("awaiting_approval");
    expect(h.sessions.listPendingApprovals()).toEqual([expect.objectContaining({
      sessionId: id, subagentId: childId, requestId: approval.requestId,
    })]);
    const response = await h.api("POST", `/sessions/${id}/approval`, {
      requestId: approval.requestId, optionId: "allow-current",
    });
    expect(response.status).toBe(204);
    expect(await h.waitForEvent(id, "agent_message", event => event.subagentId === childId)).toMatchObject({
      text: "child selected allow-current",
    });
    expect(await h.waitForEvent(id, "approval_resolved")).toEqual({
      kind: "approval_resolved", subagentId: childId, requestId: approval.requestId, optionId: "allow-current",
    });
    expect(h.sessions.listPendingApprovals()).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a post-turn message streams in the background and finalizes after three seconds of quiet", async () => {
  const h = await harness();
  try {
    const { id } = await h.createSession();
    await h.sessions.promptAndWait(id, "post-turn message");
    const turnEnd = h.store.replayEvents(0, id).find(({ event }) => event.kind === "turn_end");
    expect(turnEnd).toBeDefined();
    expect(await h.waitForEvent(id, "status", event => event.detail === "background")).toEqual({
      kind: "status", status: "running", detail: "background",
    });
    const first = await h.waitForEvent(id, "agent_message", event => event.text === "Background ");
    const second = await h.waitForEvent(id, "agent_message", event => event.text === "answer");
    expect(first.final).toBe(false);
    expect(second).toMatchObject({ messageId: first.messageId, final: false });
    expect(h.store.getSession(id)?.status).toBe("running");
    await h.waitForEvent(id, "agent_message", event => event.messageId === first.messageId && event.final);
    expect(h.store.getSession(id)?.status).toBe("idle");

    const afterTurn = h.store.replayEvents(turnEnd!.seq, id);
    const secondChunk = afterTurn.find(({ event }) => event.kind === "agent_message" && event.text === "answer");
    const idle = afterTurn.at(-1)!;
    expect(idle.event).toEqual({ kind: "status", status: "idle" });
    expect(Date.parse(idle.ts) - Date.parse(secondChunk!.ts)).toBeGreaterThanOrEqual(2_900);
    expect(afterTurn.slice(-2).map(({ event }) => event)).toEqual([
      { kind: "agent_message", messageId: first.messageId, text: "", final: true },
      { kind: "status", status: "idle" },
    ]);
  } finally {
    await h.close();
  }
}, 8_000);

test("end_turn without a message or tool call records no_output and redacted authentication descriptions", async () => {
  const h = await harness([{
    ...fakeAgent, id: "with-auth", args: [fixture, "--auth-methods"], env: { FAKE_AGENT_TOKEN: "login-secret-56789" },
  }]);
  try {
    const { id } = await h.createSession("default:with-auth");
    const latest = () => h.store.replayEvents(0, id).at(-1)?.event;
    for (const prompt of ["empty turn", "thought only"]) {
      expect(await h.sessions.promptAndWait(id, prompt)).toMatchObject({ stopReason: "end_turn" });
      expect(latest()).toEqual({
        kind: "status", status: "idle", detail: "no_output",
        authDescriptions: ["Sign in through your browser.", "Run the CLI login command for ••••."],
      });
    }
    for (const prompt of ["tool only", "resume", "empty refusal"]) {
      await h.sessions.promptAndWait(id, prompt);
      expect(latest()).toEqual({ kind: "status", status: "idle" });
    }
    const withoutAuth = await h.createSession();
    await h.sessions.promptAndWait(withoutAuth.id, "empty turn");
    expect(h.store.replayEvents(0, withoutAuth.id).at(-1)?.event).toEqual({ kind: "status", status: "idle", detail: "no_output" });
  } finally {
    await h.close();
  }
});

test("cancel sends an ACP notification during the prompt and persists a cancelled turn followed by idle", async () => {
  const h = await harness();
  try {
    const { id } = await h.createSession();
    expect((await h.api("POST", `/sessions/${id}/prompt`, { text: "cancel" })).status).toBe(202);
    await h.waitForEvent(id, "agent_message");
    expect(h.store.getSession(id)?.status).toBe("running");
    expect((await h.api("POST", `/sessions/${id}/cancel`)).status).toBe(204);
    expect(await h.waitForEvent(id, "turn_end")).toEqual({ kind: "turn_end", stopReason: "cancelled" });
    expect(h.store.getSession(id)?.status).toBe("idle");
  } finally {
    await h.close();
  }
});

test("a new SessionManager recovers active statuses and stale approvals from the same database", async () => {
  const h = await harness();
  const db = join(h.dir, "ygg.db");
  try {
    const statuses = ["running", "starting", "awaiting_approval", "idle"] as const;
    for (const status of statuses) {
      h.store.saveSession({
        id: status, status, projectId: h.project.id, profileId: "default:fake", agentId: "fake",
        title: status, cwd: h.project.path, createdAt: new Date().toISOString(),
      });
    }
    h.store.appendEvent("awaiting_approval", {
      kind: "approval_request", requestId: "stale", title: "Stale approval", options: [],
    });
    const restart = openStore(db);
    try {
      const registry = loadAgentRegistry(h.dir);
      const manager = createSessionManager({
        store: restart, registry, profiles: createProfiles(restart, registry, h.dir), agentEnvironment: testAgentEnvironment,
      });
      expect(manager.list().map(({ status }) => status)).toEqual(["interrupted", "interrupted", "interrupted", "idle"]);
      for (const id of statuses.slice(0, 3)) {
        expect(restart.replayEvents(0, id).at(-1)?.event).toEqual({ kind: "status", status: "interrupted" });
      }
      expect(manager.listPendingApprovals()).toEqual([]);
      expect(restart.replayEvents(0, "awaiting_approval").map(({ event }) => event)).toContainEqual({
        kind: "approval_resolved", requestId: "stale", optionId: null,
      });
    } finally {
      restart.close();
    }
  } finally {
    await h.close();
  }
});

test("resume loads ACP history when advertised and records when context cannot be restored", async () => {
  const h = await harness();
  try {
    for (const agentId of ["fake", "no-load"]) {
      const original = await h.createSession(`default:${agentId}`);
      await h.sessions.close(original.id);
      h.store.saveSession({ ...original, status: "interrupted" });
      const response = await h.api("POST", `/sessions/${original.id}/resume`);
      expect(response.status).toBe(200);
      expect(sessionInfoSchema.parse(await response.json()).status).toBe("idle");
      expect(h.store.replayEvents(0, original.id).at(-1)?.event).toEqual(agentId === "fake"
        ? { kind: "status", status: "idle" }
        : { kind: "status", status: "idle", detail: "context not restored" });
      await h.api("POST", `/sessions/${original.id}/prompt`, { text: "resume" });
      await h.waitForEvent(original.id, "turn_end");
      const messages = h.store.replayEvents(0, original.id).flatMap(({ event }) =>
        event.kind === "agent_message" && !event.final ? [event.text] : [],
      );
      expect(messages).toEqual([agentId === "fake" ? "restored" : "fresh session"]);
    }
  } finally {
    await h.close();
  }
});

test.each([
  ["fake", "restored", undefined],
  ["no-load", "fresh session", "context not restored"],
])("prompting an idle session after restart automatically starts %s and runs the turn", async (agentId, reply, detail) => {
  const h = await harness();
  try {
    const original = await h.createSession(`default:${agentId}`);
    expect(original.status).toBe("idle");
    await h.sessions.close(original.id);
    // Keep the pre-shutdown status while disposing of the original process.
    h.store.saveSession(original);
    const afterSeq = h.store.replayEvents(0, original.id).at(-1)!.seq;
    const registry = loadAgentRegistry(h.dir);
    const profiles = createProfiles(h.store, registry, h.dir);
    const hub = createWebSocketHub(h.store);
    const sessions = createSessionManager({ store: h.store, registry, profiles, hub, agentEnvironment: testAgentEnvironment });
    const api = createApi(h.store, { registry, profiles, sessions });
    const path = `/sessions/${original.id}/prompt`;

    try {
      let concurrent: Promise<Response> | undefined;
      hub.websocket.message({
        send(raw) {
          const message = JSON.parse(raw) as ServerMessage;
          if (message.type !== "event" || message.envelope.sessionId !== original.id) return;
          const { event } = message.envelope;
          if (event.kind === "status" && event.status === "starting") {
            concurrent ??= api("POST", path, { text: "competing prompt" });
          }
        },
        close() {},
      }, JSON.stringify({ type: "hello", afterSeq }));

      expect((await api("POST", path, { text: "resume" })).status).toBe(202);
      expect((await concurrent)?.status).toBe(409);
      expect(await h.waitForEvent(original.id, "turn_end")).toEqual({ kind: "turn_end", stopReason: "end_turn" });
      const events = h.store.replayEvents(afterSeq, original.id).map(({ event }) => event);
      expect(events.filter(event => event.kind === "status")).toEqual([
        { kind: "status", status: "starting" },
        { kind: "status", status: "idle", ...(detail && { detail }) },
        { kind: "status", status: "running" },
        { kind: "status", status: "idle" },
      ]);
      expect(events.filter(event => event.kind === "user_message")).toEqual([{ kind: "user_message", text: "resume" }]);
      expect(events).toContainEqual(expect.objectContaining({ kind: "agent_message", text: reply }));
    } finally {
      await sessions.close(original.id);
    }
  } finally {
    await h.close();
  }
});

test("prompt auto-resume applies the profile default before running a fresh ACP session", async () => {
  const h = await harness([{ ...fakeAgent, id: "fresh-modes", args: [fixture, "--no-load", "--modes"] }]);
  try {
    const modeRequestFile = join(h.dir, "auto-resume-mode.json");
    const profile = await h.api("POST", "/profiles", {
      agentId: "fresh-modes", name: "Fresh modes",
      env: [{ key: "FAKE_MODE_REQUEST_FILE", value: modeRequestFile, secret: false }],
    });
    expect(profile.status).toBe(201);
    const { id: profileId } = publicProfileSchema.parse(await profile.json());
    const original = await h.createSession(profileId);
    expect(original.mode?.currentId).toBe("default");
    expect((await h.api("PATCH", `/profiles/${profileId}`, { defaultMode: "plan" })).status).toBe(200);
    await h.sessions.close(original.id);
    h.store.saveSession(original);

    const registry = loadAgentRegistry(h.dir);
    const profiles = createProfiles(h.store, registry, h.dir);
    const hub = createWebSocketHub(h.store);
    const sessions = createSessionManager({ store: h.store, registry, profiles, hub, agentEnvironment: testAgentEnvironment });
    const api = createApi(h.store, { registry, profiles, sessions });
    const runningModes: (string | undefined)[] = [];
    hub.websocket.message({
      send(frame) {
        const message = serverMessageSchema.parse(JSON.parse(frame));
        if (message.type === "session" && message.session.status === "running") {
          runningModes.push(message.session.mode?.currentId);
        }
      },
      close() {},
    }, JSON.stringify({ type: "hello" }));
    try {
      expect((await api("POST", `/sessions/${original.id}/prompt`, { text: "resume" })).status).toBe(202);
      expect(await h.waitForEvent(original.id, "turn_end")).toEqual({ kind: "turn_end", stopReason: "end_turn" });
      expect(runningModes).toEqual(["plan"]);
      expect(await Bun.file(modeRequestFile).json()).toEqual({
        method: "session/set_mode", sessionId: original.agentSessionId, modeId: "plan",
      });
    } finally {
      await sessions.close(original.id);
    }
  } finally {
    await h.close();
  }
});

test("POST /api/sessions/:id/mode reports validation issues for a malformed modeId", async () => {
  const h = await harness();
  try {
    const session = await h.createSession();
    const response = await h.api("POST", `/sessions/${session.id}/mode`, { modeId: false });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid request body",
      issues: [{ path: "modeId", message: expect.stringContaining("string") }],
    });
  } finally {
    await h.close();
  }
});

test("POST /api/profiles reports invalid field paths without exposing submitted values", async () => {
  const h = await harness();
  try {
    const secret = "fixture-secret-invalid-profile";
    const response = await h.api("POST", "/profiles", {
      agentId: "fake", name: "Invalid profile",
      env: [
        { key: "FAKE_AGENT_TOKEN", value: secret },
        { key: "FAKE_AGENT_PASSWORD", secret },
      ],
    });
    expect(response.status).toBe(400);
    const body = await response.text();
    expect(body).not.toContain(secret);
    expect(JSON.parse(body)).toEqual({
      error: "Invalid request body",
      issues: [
        { path: "env.0.secret", message: expect.stringContaining("boolean") },
        { path: "env.1.secret", message: expect.stringContaining("boolean") },
      ],
    });
  } finally {
    await h.close();
  }
});

test("profile secrets are write-only, survive masked edits, and reach ACP without leaking to clients", async () => {
  const h = await harness();
  try {
    const secret = "fixture-secret-not-returned";
    expect((await h.api("POST", "/profiles", {
      agentId: "fake", name: "Invalid", model: "model with spaces; $(not-a-shell)", env: [],
    })).status).toBe(400);
    const model = "provider/model-v1.0+latest";
    const create = await h.api("POST", "/profiles", {
      agentId: "fake", name: "Token profile", model,
      env: [
        { key: "FAKE_AGENT_TOKEN", value: secret, secret: true },
        { key: "FAKE_AGENT_LABEL", value: "custom label", secret: false },
        { key: "UNSET_TOKEN", secret: true },
      ],
    });
    expect(create.status).toBe(201);
    const profile = publicProfileSchema.parse(await create.json());
    expect(profile.env).toEqual([
      { key: "FAKE_AGENT_TOKEN", value: "••••", secret: true, hasValue: true },
      { key: "FAKE_AGENT_LABEL", value: "custom label", secret: false },
      { key: "UNSET_TOKEN", value: "••••", secret: true, hasValue: false },
    ]);
    const profilePath = `/profiles/${profile.id}`;
    const updated = await h.api("PATCH", profilePath, { name: "Edited", env: profile.env });
    expect(updated.status).toBe(200);
    expect(publicProfileSchema.parse(await updated.json()).env).toEqual(profile.env);
    const list = await h.api("GET", "/profiles");
    expect(list.status).toBe(200);
    const text = await list.text();
    expect(text).not.toContain(secret);
    expect(publicProfileSchema.array().parse(JSON.parse(text))).toContainEqual({
      id: "default:fake", agentId: "fake", name: "Fake ACP · default", env: [],
    });
    expect(publicProfileSchema.parse(await (await h.api("GET", profilePath)).json()).name).toBe("Edited");
    expect(JSON.stringify(h.store.getProfile(profile.id))).not.toContain(secret);
    const secretsFile = join(h.dir, "secrets.json");
    expect((await stat(secretsFile)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(secretsFile, "utf8"))).toEqual({
      [profile.id]: { FAKE_AGENT_TOKEN: secret },
    });

    const session = await h.createSession(profile.id);
    await h.api("POST", `/sessions/${session.id}/prompt`, { text: "inspect" });
    await h.waitForEvent(session.id, "turn_end");
    const messages = h.store.replayEvents(0, session.id).flatMap(({ event }) =>
      event.kind === "agent_message" ? [event.text] : [],
    ).join("");
    expect(messages).toBe(`•••• | custom label | ${JSON.stringify(["--model", model])}`);

    await h.api("POST", `/sessions/${session.id}/prompt`, { text: "exit" });
    for (let attempt = 0; attempt < 300 && h.store.getSession(session.id)?.status !== "error"; attempt++) {
      await Bun.sleep(10);
    }
    expect(h.store.getSession(session.id)?.status).toBe("error");
    expect(h.store.replayEvents(0, session.id).at(-1)?.event).toEqual({
      kind: "status", status: "error", detail: "Agent process exited (7): simulated failure: ••••",
    });
    expect((await h.api("DELETE", profilePath)).status).toBe(204);
    expect((await h.api("GET", profilePath)).status).toBe(404);
    expect(JSON.parse(await readFile(secretsFile, "utf8"))).toEqual({});
  } finally {
    await h.close();
  }
});

test("registry launch arguments pin Claude and Codex ACP", async () => {
  const h = await harness();
  try {
    const registry = loadAgentRegistry(h.dir);
    expect(registry.get("claude")).toMatchObject({
      command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.114.0"],
    });
    expect(registry.get("codex")).toMatchObject({
      command: "npx", args: ["-y", "@agentclientprotocol/codex-acp@2.14.1"],
    });
  } finally {
    await h.close();
  }
});

test("agents.json replaces a built-in launch command and reports a missing executable through GET /api/agents", async () => {
  const h = await harness();
  try {
    const missing = join(h.dir, "no-such-executable");
    const mimo = Bun.which("mimo");
    expect(loadAgentRegistry(h.dir).get("mimo")).toMatchObject({
      command: "mimo", args: ["acp"], available: mimo !== null,
      reason: mimo ? undefined : "Executable not found on PATH: mimo",
    });
    await writeFile(join(h.dir, "agents.json"), JSON.stringify([
      { id: "codex", command: process.execPath, args: [fixture] },
      { id: "mimo", command: process.execPath, args: [fixture] },
      { id: "missing", name: "Missing", command: missing, args: [] },
    ]));
    const registry = loadAgentRegistry(h.dir);
    const profiles = createProfiles(h.store, registry, h.dir);
    const handle = createRequestHandler({
      store: h.store, token, webRoot: "", agents: { registry, profiles, sessions: h.sessions },
    });
    const result = await handle(new Request(`${origin}/api/agents`, {
      headers: { Origin: origin, Authorization: `Bearer ${token}` },
    }), { origin, upgrade: () => false });
    expect(result?.status).toBe(200);
    const agents = await result?.json();
    expect(agents).toContainEqual(expect.objectContaining({
      id: "codex", command: process.execPath, args: [fixture], available: true,
    }));
    expect(agents).toContainEqual(expect.objectContaining({
      id: "missing", available: false, reason: expect.stringContaining(missing),
    }));
    expect(registry.get("mimo")?.available).toBe(true);
    expect(profiles.list().some(profile => profile.agentId === "missing")).toBe(false);
  } finally {
    await h.close();
  }
});

test.each([
  [
    "fail-acp-quota",
    "Agent prompt failed: You've hit your usage limit — try again at 11:19 PM",
    "quota",
    undefined,
  ],
  [
    "fail-agent-message-quota",
    "Agent prompt failed: You've hit your usage limit — try again at 11:19 PM",
    "quota",
    undefined,
  ],
  [
    "fail-stderr-429",
    "Agent prompt failed: HTTP 429 Too Many Requests for ••••",
    "quota",
    undefined,
  ],
  [
    "fail-acp-credits",
    "Agent prompt failed: You're out of usage credits",
    "quota",
    "fixture-selected-model",
  ],
  [
    "fail-acp-quota-code",
    "Agent prompt failed: Request rejected: Try again later",
    "quota",
    undefined,
  ],
  [
    "fail-codex-quota-code",
    "Agent prompt failed: Request rejected: Try again later",
    "quota",
    undefined,
  ],
  [
    "fail-secret",
    "Agent prompt failed: Upstream auth error with ••••",
    undefined,
    undefined,
  ],
] as const)(
  "prompt failure %s surfaces a redacted reason and model guidance only for quota errors",
  async (promptText, expectedError, expectedDetail, model) => {
    const h = await harness();
    try {
      const secret = "prompt-secret-value-12345";
      const profileResponse = await h.api("POST", "/profiles", {
        agentId: "fake",
        name: "Prompt failure profile",
        model,
        env: [{ key: "FAKE_AGENT_TOKEN", value: secret, secret: true }],
      });
      expect(profileResponse.status).toBe(201);
      const profile = publicProfileSchema.parse(await profileResponse.json());
      const session = await h.createSession(profile.id);

      expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text: promptText })).status).toBe(202);
      for (let attempt = 0; attempt < 300 && h.store.getSession(session.id)?.status !== "error"; attempt++) {
        await Bun.sleep(10);
      }
      expect(h.store.getSession(session.id)?.status).toBe("error");

      const events = h.store.replayEvents(0, session.id).map(({ event }) => event);
      expect(JSON.stringify(events)).not.toContain(secret);
      expect(events).toContainEqual({
        kind: "error", message: expectedError,
        ...(expectedDetail && { quota: {
          model: model ?? "agent default", hint: "Choose another model in the profile", code: "choose_another_model",
        } }),
      });
      expect(events).toContainEqual({ kind: "turn_end", stopReason: "error" });
      expect(events.at(-1)).toEqual(
        expectedDetail
          ? { kind: "status", status: "error", detail: expectedDetail }
          : { kind: "status", status: "error" },
      );
    } finally {
      await h.close();
    }
  },
);

test("a usage limit names the reset time that the pinned adapters report", async () => {
  const h = await harness();
  try {
    const seconds = Math.floor(Date.now() / 1000) + 2 * 60 * 60;
    const { id } = publicProfileSchema.parse(await (await h.api("POST", "/profiles", {
      agentId: "fake", name: "Reset profile", env: [{ key: "FAKE_RESETS_AT", value: String(seconds), secret: false }],
    })).json());
    for (const text of ["fail-claude-reset", "fail-codex-reset"]) {
      const session = await h.createSession(id);
      expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text })).status).toBe(202);
      for (let attempt = 0; attempt < 300 && h.store.getSession(session.id)?.status !== "error"; attempt++) await Bun.sleep(10);
      const events = h.store.replayEvents(0, session.id).map(({ event }) => event);
      expect(events).toContainEqual(expect.objectContaining({ kind: "error", quota: {
        model: "agent default", hint: "Choose another model in the profile", code: "choose_another_model",
        resetsAt: new Date(seconds * 1000).toISOString(),
      } }));
      expect(events.at(-1)).toEqual({ kind: "status", status: "error", detail: "quota" });
    }
  } finally { await h.close(); }
});

test("only a plausible reset time of a limit that is reached is kept", () => {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const hour = 60 * 60_000;
  const reset = (data: unknown) => quotaReset(new RequestError(-32603, "Limit", data), now);
  const claude = (resetsAt: unknown, status?: string) => reset({ errorKind: "rate_limit", rateLimit: { status, resetsAt } });
  const expected = "2026-12-26T14:00:00.000Z";
  for (const status of [undefined, "rejected"]) expect(claude((now + 2 * hour) / 1000, status)).toBe(expected);
  expect(claude(now + 2 * hour)).toBe(expected);
  expect(reset({ poolId: "codex", resetsAt: expected })).toBe(expected);
  expect(claude((now + 8 * 24 * hour) / 1000)).toBeDefined();
  // The plan's window still has room, so its reset doesn't end this failure.
  for (const status of ["allowed", "allowed_warning"]) expect(claude((now + 2 * hour) / 1000, status)).toBeUndefined();
  for (const resetsAt of [undefined, null, "soon", "", NaN, 0, -1, now / 1000, (now - hour) / 1000, (now + 9 * 24 * hour) / 1000, 1e300]) {
    expect({ resetsAt, kept: claude(resetsAt) }).toEqual({ resetsAt, kept: undefined });
  }
  for (const data of [undefined, null, "resetsAt", { errorKind: "rate_limit" }, { rateLimit: "later" }]) expect(reset(data)).toBeUndefined();
  expect(quotaReset(new Error("You've hit your usage limit, resets 11pm"), now)).toBeUndefined();
});

test("the code for an exhausted quota counts whatever the text says, and a text about spending alone doesn't", () => {
  const spend = "Your organization has reached its monthly spend limit";
  expect(isQuotaFailure(spend, new RequestError(-32003, spend))).toBeTrue();
  expect(isQuotaFailure("Request failed", new RequestError(-32003, "Request failed", { resetsAt: null }))).toBeTrue();
  for (const code of [-32000, -32002, -32603]) expect(isQuotaFailure(spend, new RequestError(code, spend))).toBeFalse();
  expect(isQuotaFailure("The test for the spend report failed with -32003", new Error("-32003"))).toBeFalse();
});

test("prompt failure redacts secrets before truncating to 500 characters", async () => {
  const h = await harness();
  try {
    const secret = "long-boundary-secret-98765";
    const profileResponse = await h.api("POST", "/profiles", {
      agentId: "fake",
      name: "Long error profile",
      env: [{ key: "FAKE_AGENT_TOKEN", value: secret, secret: true }],
    });
    expect(profileResponse.status).toBe(201);
    const profile = publicProfileSchema.parse(await profileResponse.json());
    const session = await h.createSession(profile.id);

    expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text: "fail-long" })).status).toBe(202);
    for (let attempt = 0; attempt < 300 && h.store.getSession(session.id)?.status !== "error"; attempt++) {
      await Bun.sleep(10);
    }
    expect(h.store.getSession(session.id)?.status).toBe("error");

    const events = h.store.replayEvents(0, session.id).map(({ event }) => event);
    const errorEvent = events.find((event): event is Extract<AgentEvent, { kind: "error" }> => event.kind === "error");
    expect(errorEvent).toBeDefined();
    expect(errorEvent!.message.startsWith("Agent prompt failed: ")).toBe(true);
    expect(errorEvent!.message.length).toBeLessThanOrEqual(500);
    expect(errorEvent!.message).toContain("••••");
    expect(errorEvent!.message).not.toContain(secret.slice(0, 6));
    expect(JSON.stringify(events)).not.toContain(secret);
    expect(events.at(-1)).toEqual({ kind: "status", status: "error" });
  } finally {
    await h.close();
  }
});

test("only a Claude coordinator loses the always option it cannot save, and only while a once-only allow remains", () => {
  const request = {
    requestId: "r", title: "Run", options: [
      { optionId: "once", name: "Allow", kind: "allow_once" as const },
      { optionId: "always", name: "Always allow", kind: "allow_always" as const },
      { optionId: "no", name: "Reject", kind: "reject_once" as const },
    ],
  };
  expect(withoutUnsavableAlways("coordinator", "claude", request).options.map(option => option.optionId)).toEqual(["once", "no"]);
  expect(withoutUnsavableAlways("task-worker", "claude", request)).toBe(request);
  expect(withoutUnsavableAlways(undefined, "claude", request)).toBe(request);
  expect(withoutUnsavableAlways("coordinator", "codex", request)).toBe(request);
  const alwaysOnly = { ...request, options: request.options.filter(option => option.kind !== "allow_once") };
  expect(withoutUnsavableAlways("coordinator", "claude", alwaysOnly)).toBe(alwaysOnly);
});

test("a Gemini session disables browser login even with conflicting profile overrides", async () => {
  const h = await harness([{ ...fakeAgent, id: "gemini", args: [fixture, "--require-no-browser"] }]);
  try {
    const profile = publicProfileSchema.parse(await (await h.api("POST", "/profiles", {
      name: "Gemini", agentId: "gemini", env: [
        { key: "NO_BROWSER", value: "", secret: false }, { key: "BROWSER", value: "open", secret: false },
      ],
    })).json());
    expect((await h.createSession(profile.id)).status).toBe("idle");
  } finally { await h.close(); }
});

test.skipIf(process.platform !== "darwin" || process.env.YGG_CONFINED === "1")(
  "Gemini without auth/status and logged-out adapters are checked without browser login or session/new", async () => {
    const args = [fixture, "--require-no-browser", "--reject-session"];
    const h = await harness([
      { ...fakeAgent, id: "gemini", args, env: { NO_BROWSER: "", BROWSER: "open" } },
      { ...fakeAgent, id: "logged-out", args, env: { FAKE_AUTH_STATE: "unauthenticated" } },
    ]);
    try {
      for (const [id, auth] of [["gemini", "unknown"], ["logged-out", "unauthenticated"]]) {
        const result = await (await h.api("POST", `/profiles/default:${id}/check`, {})).json();
        expect(result).toMatchObject({ auth, mcp: true });
        expect(result).not.toHaveProperty("error");
      }
    } finally { await h.close(); }
  },
);

test.skipIf(process.platform !== "darwin" || process.env.YGG_CONFINED === "1")(
  "a no_output turn invalidates the profile check without inferring a logout", async () => {
    const h = await harness([{
      ...fakeAgent, id: "cached", args: [fixture, "--models", "--no-options"], env: { FAKE_AUTH_STATE: "not_required" },
    }]);
    try {
      const profileId = "default:cached";
      const response = await h.api("POST", `/profiles/${profileId}/check`, {});
      expect(await response.json()).toMatchObject({ profileId, auth: "not_required", currentModel: "fixture-default" });
      expect(h.sessions.agents.checks.list()).toHaveLength(1);
      const original = await h.createSession(profileId);
      await h.sessions.promptAndWait(original.id, "empty turn");
      expect(h.sessions.agents.checks.list()).toHaveLength(0);
      expect(h.store.getSession(original.id)?.status).toBe("idle");
    } finally { await h.close(); }
  },
);
