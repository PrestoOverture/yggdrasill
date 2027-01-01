import { expect, spyOn, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAgentRegistry } from "../src/agents/registry.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { createMcpService } from "../src/mcp/server.js";
import { coordinatorProfiles } from "../src/mcp/task-tools.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { createProfiles } from "../src/profiles/store.js";
import { createSessionManager } from "../src/sessions/manager.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

test("Antigravity detection checks executability without launching, and prefers overrides and PATH", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "ygg-agy-path-")));
  const bin = join(home, ".gemini/bin");
  const installed = join(bin, "agy");
  const onPath = join(home, "agy");
  const previous = { HOME: process.env.HOME, PATH: process.env.PATH };
  const spawn = spyOn(Bun, "spawn");
  const spawnSync = spyOn(Bun, "spawnSync");
  try {
    process.env.HOME = process.env.PATH = home;
    const agent = () => loadAgentRegistry(home).get("antigravity");
    const override = (command: string) => writeFile(join(home, "agents.json"), JSON.stringify([{ id: "antigravity", command }]));
    await mkdir(bin, { recursive: true });
    await writeFile(installed, "#!/bin/sh\nexit 1\n");
    expect(agent()?.available).toBeFalse();
    await chmod(installed, 0o755);
    expect(agent()).toMatchObject({ available: true, resolvedCommand: installed, args: ["acp"] });
    await writeFile(onPath, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    expect(agent()?.resolvedCommand).toBe(onPath);
    await override(installed);
    expect(agent()?.resolvedCommand).toBe(installed);
    await override("missing-override");
    expect(agent()?.available).toBeFalse();
    expect(spawn).not.toHaveBeenCalled();
    expect(spawnSync).not.toHaveBeenCalled();
  } finally {
    spawn.mockRestore();
    spawnSync.mockRestore();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(home, { recursive: true, force: true });
  }
});

const sandboxTest = process.platform === "darwin" && process.env.YGG_CONFINED !== "1" ? test : test.skip;
const model = "gemini-4-neon";
const profileId = "default:antigravity";

async function setup(...args: string[]) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-agy-")));
  const root = join(dir, "project");
  const home = join(dir, "home");
  const logs = join(home, ".npm/_logs");
  const trace = join(logs, "agy.jsonl");
  const dataDir = join(dir, "data");
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(logs, { recursive: true }), mkdir(join(home, ".gemini/config"), { recursive: true })]);
  const personal = [".gemini/config/mcp_config.json", ".gemini/config/hooks.json", ".gemini/GEMINI.md"];
  for (const path of personal) await writeFile(join(home, path), "private-settings");
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await writeFile(join(root, "tracked.txt"), "original\n");
  await gitLine(root, "add", "--", "tracked.txt");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--quiet", "--no-gpg-sign", "-m", "Initial");
  const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
  await writeFile(join(dataDir, "agents.json"), JSON.stringify([{
    id: "antigravity", command: process.execPath, args: [fixture, "--antigravity", "--models", "--no-options", "--config-modes", ...args],
  }]));
  const registry = loadAgentRegistry(dataDir);
  const store = openStore(join(dataDir, "ygg.db"));
  const { project } = store.addProject(root, (await openRepository(root)).commonDir);
  const profiles = createProfiles(store, registry, dataDir);
  const mcp = createMcpService({ store, origin: () => "http://127.0.0.1:49832", bridgePath: "" });
  let requests = 0;
  const sessions = createSessionManager({
    registry, store, profiles, mcp, dataDir, onPermissionRequest: () => { requests++; },
    agentEnvironment: {
      ...testAgentEnvironment, HOME: home, FAKE_AGY_TRACE: trace, FAKE_M8_CHECKOUT: root, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
    },
  });
  function autonomy(value: "ask" | "autonomous") {
    const record = store.m8.project(project.id);
    record.settings.workerAutonomy = value;
    store.m8.saveProject(record);
    sessions.applyWorkerAutonomy(project.id, value);
  }
  return {
    sessions, store, profiles, registry, autonomy, requests: () => requests,
    request: { projectId: project.id, profileId },
    tree: async () => createTaskWorktree(root, "agy", await gitLine(root, "rev-parse", "HEAD")),
    traces: async () => (await readFile(trace, "utf8")).trim().split("\n").map(line => JSON.parse(line)),
    async close() {
      await sessions.shutdown();
      store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

sandboxTest("Antigravity coordinator keeps the checkout read-only and skips personal customizations", async () => {
  const h = await setup("--m8-role=coordinator");
  try {
    const profile = h.profiles.create({ agentId: "antigravity", name: "Plan", defaultMode: "auto", env: [] });
    const session = await h.sessions.createManaged({ ...h.request, profileId: profile.id }, { role: "coordinator", model });
    expect(session.mode?.currentId).toBe("default");
    expect((await h.sessions.promptAndWait(session.id, "attempt coordinator write")).finalMessage)
      .toBe("Direct writes: denied, denied, denied, denied");
    const [trace] = await h.traces();
    expect(trace.bypass).toBeFalse();
    expect(trace.customizations).toEqual([false, false, false]);
    expect(trace.blocked).toEqual([true, true, true]);
    expect(trace.names).toHaveLength(1);
    expect(trace.settings).toEqual({ agentMode: "", enableTerminalSandbox: false });
    await h.sessions.close(session.id);
    expect(await stat(trace.home).catch(() => undefined)).toBeUndefined();
  } finally {
    await h.close();
  }
});

sandboxTest("an Antigravity coordinator uses Yggdrasill's own tools without asking, and nothing else", async () => {
  const h = await setup("--m8-role=coordinator");
  try {
    const { id } = await h.sessions.createManaged(h.request, { role: "coordinator", model });
    const asked: string[] = [];
    h.sessions.subscribe(({ event }) => {
      if (event.kind !== "approval_request") return;
      asked.push(event.title);
      queueMicrotask(() => h.sessions.resolveApproval(id, { requestId: event.requestId, optionId: "reject-current" }));
    });
    const call = async (input: object) => (await h.sessions.promptAndWait(id, `agy mcp ${JSON.stringify(input)}`)).finalMessage;
    for (const tool of ["get_board", "upsert_feature", "set_test_command"]) expect(await call({ tool }), tool).toBe("allow-current");
    expect(asked).toHaveLength(0);
    const others = [
      { server: "yggdrasill" }, { tool: "remove_everything" }, { title: "Run a command" },
      { extra: { CommandLine: "touch file" } },
    ];
    for (const input of others) expect(await call(input)).toBe("reject-current");
    expect(asked).toHaveLength(others.length);
  } finally {
    await h.close();
  }
});

sandboxTest("Antigravity Ask forwards commands, Autonomous skips requests, and returning to Ask drops the bypass", async () => {
  const h = await setup();
  try {
    expect(h.registry.get("antigravity")?.autonomousWorkerEligible).toBeTrue();
    expect(h.sessions.agents.canWork({ profileId })).toBeTrue();
    expect(coordinatorProfiles(h.profiles, [{ profileId, model }])).toMatchObject([{ id: profileId, model, autonomousEligible: true }]);
    const tree = await h.tree();
    const profile = h.profiles.create({ agentId: "antigravity", name: "Choice", model: "small", defaultMode: "auto", env: [] });
    h.autonomy("ask");
    const session = await h.sessions.createManaged({ ...h.request, profileId: profile.id, cwd: tree.path },
      { role: "task-worker", worktreeId: tree.id, model });
    const { id } = session;
    const approval = Promise.withResolvers<string>();
    h.sessions.subscribe(({ event }) => {
      if (event.kind === "approval_request") approval.resolve(event.requestId);
    });
    const ask = h.sessions.promptAndWait(id, "agy command");
    const requestId = await approval.promise;
    expect(h.sessions.listPendingApprovals()).toMatchObject([{ requestId, toolKind: "execute" }]);
    h.autonomy("autonomous");
    expect((await ask).finalMessage).toBe(`allow-current default ${model}`);
    expect((await h.sessions.promptAndWait(id, "agy command")).finalMessage).toBe(`automatic default ${model}`);
    expect(h.requests()).toBe(1);
    const effective = h.store.getSession(id)?.mode;
    expect(effective?.currentId).toBe("--dangerously-skip-permissions");
    expect(effective?.available.find(entry => entry.id === effective.currentId)?.name).toContain("Autonomous");
    expect(h.profiles.get(profile.id).model).toBe("small");
    h.autonomy("ask");
    expect(h.sessions.connected(id)).toBeFalse();
    expect((await h.sessions.resume(id)).mode?.currentId).toBe("default");
    const traces = await h.traces();
    expect(traces.map(t => t.bypass)).toEqual([false, true, false]);
    // One folder as long as the session, so each relaunch loads the conversation.
    expect(traces.map(t => t.method)).toEqual(["session/new", "session/load", "session/load"]);
    expect(new Set(traces.map(t => t.home)).size).toBe(1);
    for (const t of traces) {
      expect(t.blocked).toEqual([true, true, true]);
      expect(t.customizations).toEqual([false, false, false]);
      expect(t.settings).toEqual({ agentMode: "", enableTerminalSandbox: false });
    }
  } finally {
    await h.close();
  }
}, 15000);

sandboxTest("Antigravity isolated check discovers models without auth/status, and free sessions use their own settings", async () => {
  const h = await setup();
  try {
    const check = await h.sessions.agents.checks.check({ profileId });
    expect(check).toMatchObject({ auth: "authenticated", mcp: true });
    expect(check.models?.map(entry => entry.id)).toContain(model);
    const session = await h.sessions.create(h.request);
    const [probe, free] = await h.traces();
    expect(probe.blocked).toEqual([true, true, true]);
    expect(probe.names).toEqual([]);
    expect(probe.home).not.toBe(free.home);
    for (const t of [probe, free]) {
      expect(t.bypass).toBeFalse();
      expect(t.customizations).toEqual([false, false, false]);
      expect(t.settings).toEqual({ agentMode: "", enableTerminalSandbox: false });
    }
    await h.sessions.close(session.id);
    for (const t of [probe, free]) expect(await stat(t.home).catch(() => undefined)).toBeUndefined();
  } finally {
    await h.close();
  }
});

function assertPrivate(data: unknown) {
  expect(JSON.stringify(data)).not.toMatch(/fixture-person|private-keychain-item|opaque-login-data|private-settings/);
}

sandboxTest("Antigravity sign-in errors stay private in checks, history, server logs and public events", async () => {
  const h = await setup("--agy-signed-out");
  const logs: unknown[] = [];
  const spies = (["log", "warn", "error"] as const).map(key => spyOn(console, key).mockImplementation((...args) => { logs.push(args); }));
  try {
    const check = await h.sessions.agents.checks.check({ profileId });
    expect(check).toMatchObject({ auth: "unauthenticated", loginHint: "Sign in with agy in a terminal, then check this profile again." });
    expect(check.models).toBeUndefined();
    expect(() => h.sessions.agents.validate({ orchestration: { coordinator: { profileId } } })).toThrow("Sign in");
    await expect(h.sessions.create(h.request)).rejects.toThrow("Sign in with agy");
    assertPrivate([logs, check, h.store.replayEvents(), h.sessions.list()]);
  } finally {
    for (const spy of spies) spy.mockRestore();
    await h.close();
  }
});

sandboxTest("Antigravity quota and model errors identify the choice without exposing account data", async () => {
  const h = await setup();
  try {
    const tree = await h.tree();
    const request = { ...h.request, cwd: tree.path };
    const options = { role: "task-worker" as const, worktreeId: tree.id };
    await expect(h.sessions.createManaged(request, { ...options, model: "unknown" })).rejects.toThrow("Unknown Antigravity model");
    const session = await h.sessions.createManaged(request, { ...options, model });
    expect((await h.sessions.promptAndWait(session.id, "agy quota")).error).toContain("Antigravity quota exhausted");
    const history = h.store.replayEvents();
    expect(history.find(({ event }) => event.kind === "error")?.event).toMatchObject({
      quota: { model, code: "choose_another_model" },
    });
    await h.sessions.resume(session.id);
    expect((await h.sessions.promptAndWait(session.id, "agy login")).error).toContain("Sign in with agy");
    assertPrivate([h.store.replayEvents(), h.sessions.list()]);
  } finally {
    await h.close();
  }
}, 15000);

sandboxTest("switching a running Antigravity worker to Ask stops the bypass before another command", async () => {
  const h = await setup();
  try {
    const tree = await h.tree();
    h.autonomy("autonomous");
    const { id } = await h.sessions.createManaged({ ...h.request, cwd: tree.path }, { role: "task-worker", worktreeId: tree.id });
    const running = Promise.withResolvers<void>();
    h.sessions.subscribe(({ event }) => {
      if (event.kind === "agent_message") running.resolve();
    });
    const turn = h.sessions.promptAndWait(id, "cancel");
    await running.promise;
    h.autonomy("ask");
    expect(h.sessions.connected(id)).toBeFalse();
    expect(await turn).toMatchObject({ stopReason: "error", error: expect.stringContaining("switched to Ask") });
    await h.sessions.resume(id);
    expect((await h.traces()).map(t => t.bypass)).toEqual([true, false]);
  } finally {
    await h.close();
  }
}, 15000);

sandboxTest("Antigravity rejects conflicting registry flags before starting a session", async () => {
  const h = await setup("--dangerously-skip-permissions");
  try {
    await expect(h.sessions.create(h.request)).rejects.toThrow("Remove Antigravity launch overrides");
  } finally {
    await h.close();
  }
});

sandboxTest("Yggdrasill's tools show their names, and agy's reads of their descriptions don't show", async () => {
  const h = await setup("--m8-role=coordinator");
  try {
    const { id } = await h.sessions.createManaged(h.request, { role: "coordinator", model });
    await h.sessions.promptAndWait(id, "agy tools");
    const calls = new Map<string, unknown>();
    for (const { event } of h.store.replayEvents()) {
      if (event.kind === "tool_call") calls.set(event.toolCallId, [event.title.split(" ")[0], event.toolKind, event.status]);
    }
    expect(Object.fromEntries(calls)).toEqual({
      "project-file": ["File", "read", "completed"], "other-description": ["File", "read", "completed"],
      "own-call": ["get_board", "other", "completed"], "other-call": ["MCP", "execute", "completed"],
      "refused-call": ["get_board", "execute", "failed"],
    });
  } finally {
    await h.close();
  }
});
