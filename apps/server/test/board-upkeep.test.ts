import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  arrangeGraphPlaces, boardSceneSchema, boardTestRunResponseSchema, boardViewSchema, draftBoardErrorSchema, draftBoardResponseSchema,
  eventEnvelopeSchema, serverMessageSchema, sessionInfoSchema,
  type Board, type ServerMessage,
} from "@ygg/protocol";
import { loadBoard } from "../src/board/files.js";
import { gitLine } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { createWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const board: Board = {
  version: 1, rev: 7, testCommand: `printf '%s' '<testsuite name="example"/>' > "$YGG_JUNIT_PATH"`,
  features: ["a", "b"].map((id, col) => ({
    id, title: id.toUpperCase(), slot: { row: 0, col },
    paths: id === "a" ? [":(glob)src/a/*.ts"] : ["src/b"], behaviours: [], samples: [],
  })),
};

async function until(predicate: () => boolean | Promise<boolean>, timeoutMs = 2500) {
  const deadline = performance.now() + timeoutMs;
  while (!(await predicate())) {
    if (performance.now() >= deadline) throw new Error("Timed out waiting for board fixture");
    await Bun.sleep(10);
  }
}

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-board-upkeep-")));
  const root = join(dir, "repo");
  const promptFile = join(dir, "prompt.txt");
  const configFile = join(dir, "mcp.json");
  const trace = join(dir, "trace");
  const reset = Math.floor(Date.now() / 1000) + 3600;
  await mkdir(join(root, ".yggdrasill"), { recursive: true });
  await writeFile(join(root, ".yggdrasill/board.json"), JSON.stringify(board));
  for (const area of ["a", "b"]) {
    await mkdir(join(root, "src", area), { recursive: true });
    await writeFile(join(root, "src", area, "track.ts"), "export {};\n");
  }
  await writeFile(join(dir, "agents.json"), JSON.stringify([
    { id: "fake", args: [fixture, "--draft-feature"] },
    { id: "codex", args: [fixture, "--models"] },
    { id: "limited", args: [fixture, "--models", "--quota"] },
    { id: "stdio", args: [fixture, "--stdio-mcp"] },
    { id: "no-mcp", args: [fixture, "--no-mcp"] },
  ].map(agent => ({
    ...agent, name: agent.id, command: process.execPath,
    env: { FAKE_DRAFT_PID: promptFile + ".pid", FAKE_PROMPT_FILE: promptFile, FAKE_MCP_CONFIG_FILE: configFile,
      FAKE_MODE_TRACE: trace, FAKE_REFUSED_MODEL: "wrong-model", FAKE_RESETS_AT: String(reset) },
  }))));
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await gitLine(root, "config", "user.name", "Board fixture");
  await gitLine(root, "config", "user.email", "board@example.test");
  await gitLine(root, "config", "commit.gpgsign", "false");
  const commit = async (path: string, message: string) => {
    await gitLine(path, "add", "-A");
    await gitLine(path, "commit", "--quiet", "-m", message);
    return gitLine(path, "rev-parse", "HEAD");
  };
  const head = await commit(root, "Initial board");
  const store = openStore(":memory:");
  const { project } = store.addProject(root);
  // Tests commit on their own and count the notices of the app, so nothing looks for outside commits.
  const { server, token } = startServer({ store, agentEnvironment: testAgentEnvironment, dataDir: dir, port: 0, branchLookMs: 0 });

  function api(method: string, path: string, body?: object, headers?: Record<string, string>) {
    return fetch(new URL(`/api${path}`, server.url), {
      method,
      headers: { Authorization: `Bearer ${token}`, Origin: server.url.origin, "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const boardAPI = (method: string, suffix = "", body?: object, headers?: Record<string, string>) =>
    api(method, `/projects/${project.id}/board${suffix}`, body, headers);
  return {
    api, boardAPI, commit, configFile, head, project, promptFile, root, store, trace, reset,
    async view() {
      const response = await boardAPI("GET");
      expect(response.status).toBe(200);
      return boardViewSchema.parse(await response.json());
    },
    async session() {
      const response = await api("POST", "/sessions", { projectId: project.id, profileId: "default:fake" });
      expect(response.status).toBe(201);
      return sessionInfoSchema.parse(await response.json());
    },
    subscribe() {
      const url = new URL(`/ws?token=${token}`, server.url);
      url.protocol = "ws:";
      const socket = new WebSocket(url);
      const messages: ServerMessage[] = [];
      socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello" })));
      socket.addEventListener("message", ({ data }) => messages.push(serverMessageSchema.parse(JSON.parse(data))));
      return { socket, messages };
    },
    async close() {
      try {
        for (const { id } of store.listSessions()) await api("DELETE", `/sessions/${id}`);
      } finally {
        await server.stop(true);
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

test("HTTP move swaps occupied places, keeps the larger spans, and rejects stale revisions", async () => {
  const h = await harness();
  try {
    const first = { id: "first-sample", text: "First", layer: "intent", place: 96 } as const;
    const second = { id: "second-sample", text: "Second", layer: "intent" } as const;
    const short = { ...first, place: 4 };
    const tree: Board = {
      ...board, branches: [{ id: "first", name: "First" }, { id: "second", name: "Second" }],
      rowSpans: { second: [1, 2] },
      graphPlaces: { a: { col: 3, row: 2 }, b: { col: 0, row: 0 } },
      features: board.features.map(({ slot, ...feature }, i) => ({
        ...feature, branchId: i ? "second" : "first", place: i, samples: i ? [short] : [first, second],
      })),
    };
    const boardFile = join(h.root, ".yggdrasill/board.json");
    await writeFile(boardFile, JSON.stringify(tree));
    await h.commit(h.root, "Seed tree placements");
    const moveFeature = (expectedRev: number) =>
      h.boardAPI("POST", "/features/a/move", {
        expectedRev, branchId: "second", place: 1, samples: [{ ...first, place: 99 }],
        rowSpans: { first: [99], second: [99, 99] }, graphPlaces: { a: { col: 0, row: 99 } },
      });
    const stale = await moveFeature(6);
    expect(stale.status).toBe(409);
    expect(boardViewSchema.parse(await stale.json())).toEqual(await h.view());
    expect((await h.view()).rowSpans).toEqual({ first: [3], second: [1, 2], _unsorted: [] });
    const invalid = await h.boardAPI("POST", "/features/a/move", {
      expectedRev: 7, branchId: "second", place: Number.MAX_SAFE_INTEGER,
    });
    expect(invalid.status).toBe(400);
    expect(await Bun.file(boardFile).json()).toEqual(tree);

    const move = await moveFeature(7);
    expect(move.status).toBe(200);
    const expectedSamples = [[first, { ...second, place: 97 }], [short]];
    const stored = await loadBoard(h.root);
    expect(stored.features.map(feature => feature.samples)).toEqual(expectedSamples);
    expect(stored.rowSpans).toEqual({ first: [3], second: [1, 3], _unsorted: [] });
    expect(stored.graphPlaces).toEqual(tree.graphPlaces);
    const movedView = boardViewSchema.parse(await move.json());
    expect(movedView).toMatchObject({ boardRev: 8, features: [
      { id: "a", branchId: "second", place: 1, samples: expectedSamples[0] },
      { id: "b", branchId: "first", place: 0, samples: expectedSamples[1] },
    ] });
    expect(await h.view()).toEqual(movedView);
  } finally {
    await h.close();
  }
});

test("HTTP rearrange follows move authorization, returns conflicts and atomically replaces all Graph cells", async () => {
  const h = await harness();
  try {
    const file = Bun.file(join(h.root, ".yggdrasill/board.json"));
    const rearrange = (expectedRev: number) => h.boardAPI("POST", "/graph/rearrange", { expectedRev });
    const before = await file.text();
    expect((await rearrange(7)).status).toBe(400);
    expect(await file.text()).toBe(before);

    const withRelation: Board = {
      ...board, graphPlaces: { a: { col: 3, row: 12 }, b: { col: 1, row: 6 } },
      relations: [{ reliesOn: "a", featureId: "b", text: "B uses A.", evidence: [{ path: "src/a/track.ts", quote: "export {};" }] }],
    };
    await Bun.write(file, JSON.stringify(withRelation));
    await h.commit(h.root, "Seed graph placements");
    for (const [headers, status] of [
      [{ Authorization: "" }, 401], [{ Origin: "https://other.example" }, 403],
    ] as const) {
      expect((await h.boardAPI("POST", "/features/a/move", { expectedRev: 7, branchId: "_unsorted", place: 1 }, headers)).status).toBe(status);
      expect((await h.boardAPI("POST", "/graph/rearrange", { expectedRev: 7 }, headers)).status).toBe(status);
    }
    expect((await h.boardAPI("POST", "/graph/rearrange", { expectedRev: 7, graphPlaces: {} })).status).toBe(400);
    expect(await file.json()).toEqual(withRelation);
    const scene = boardSceneSchema.parse(await (await h.boardAPI("GET", "/scene")).json());
    expect(scene.graph.nodes.map(({ cell }) => cell)).toEqual(Object.values(withRelation.graphPlaces!));
    expect(scene.graph.edges).toMatchObject([{ from: "a", to: "b", verified: true }]);
    expect(scene.graph.intents).toEqual([
      { code: "rearrange_graph", enabled: true, disabledReason: null, params: { expectedRev: 7 } },
    ]);

    const { socket, messages } = h.subscribe();
    try {
      await until(() => messages.some(message => message.type === "snapshot"));
      const attempts = await Promise.all([rearrange(7), rearrange(7)]);
      expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409]);
      const arranged = await h.view();
      for (const attempt of attempts) expect(boardViewSchema.parse(await attempt.json())).toEqual(arranged);
      expect(arranged.boardRev).toBe(8);
      expect(arranged.graphPlaces).toEqual(arrangeGraphPlaces(withRelation));
      expect(arranged.graphPlaces).not.toEqual(withRelation.graphPlaces);
      expect(await loadBoard(h.root)).toMatchObject({ rev: 8, graphPlaces: arranged.graphPlaces });
      const boardMessages = () => messages.filter(message => message.type === "board");
      await until(() => boardMessages().length > 0);
      expect(boardMessages()).toEqual([{ type: "board", projectId: h.project.id, rev: 8 }]);
    } finally {
      socket.close();
    }
  } finally {
    await h.close();
  }
});

test("board activity follows current-turn tool locations and clears at turn end", async () => {
  const h = await harness();
  try {
    const session = await h.session();
    expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text: "touch feature" })).status).toBe(202);
    const hasEvent = (kind: string) => h.store.replayEvents(0, session.id).some(({ event }) => event.kind === kind);
    await until(() => hasEvent("tool_call"));
    expect(h.store.getSession(session.id)?.status).toBe("running");
    expect((await h.view()).features).toMatchObject([
      { id: "a", active: true, activeBy: [{ sessionId: session.id, title: session.title }] },
      { id: "b", active: false },
    ]);

    expect((await h.api("POST", `/sessions/${session.id}/cancel`)).status).toBe(204);
    await until(() => hasEvent("turn_end"));
    const after = (await h.view()).features[0];
    expect(after.active).toBe(false);
    expect(after.activeBy).toBeUndefined();
    expect((await h.api("POST", `/sessions/${session.id}/prompt`, { text: "approve" })).status).toBe(202);
    await until(() => hasEvent("approval_request"));
    expect(h.store.getSession(session.id)?.status).toBe("awaiting_approval");
    expect((await h.view()).features[0].active).toBe(false);
  } finally {
    await h.close();
  }
});

test("board activity includes untracked and committed changes in an unmerged run worktree", async () => {
  const h = await harness();
  try {
    const worktree = await createWorktree(h.root, "worker");
    const session = {
      id: "worker-session", runId: "run", title: "Worker", status: "idle" as const,
      projectId: h.project.id, profileId: "default:fake", agentId: "fake",
      cwd: worktree.path, createdAt: new Date().toISOString(),
    };
    h.store.saveSession(session);
    h.store.saveRun({
      id: "run", projectId: h.project.id, presetId: h.store.listPresets()[0].id, topology: "lead_workers",
      prompt: "Change feature A", status: "done", sessionIds: [session.id], createdAt: session.createdAt,
    });
    await writeFile(join(h.root, "src/b/track.ts"), "export const mainChange = true;\n");
    await h.commit(h.root, "Update feature B on main");
    expect((await h.view()).features.map(feature => feature.active)).toEqual([false, false]);

    await writeFile(join(worktree.path, "src/a/new.ts"), "export const worktreeChange = true;\n");
    const active = { id: "a", active: true, activeBy: [{ sessionId: session.id, title: session.title }] };
    expect((await h.view()).features).toMatchObject([active, { id: "b", active: false }]);
    await h.commit(worktree.path, "Update feature A in the run");
    expect((await h.view()).features).toMatchObject([active, { id: "b", active: false }]);

    const merge = await h.api("POST", "/worktrees/worker/merge");
    expect(merge.status).toBe(200);
    expect((await h.view()).features.map(feature => feature.active)).toEqual([false, false]);
  } finally {
    await h.close();
  }
});

test("draft requires a coordinator, applies its project model and identifies failed startup in History", async () => {
  const h = await harness();
  try {
    const missing = await h.boardAPI("POST", "/draft", {});
    expect(missing.status).toBe(409);
    expect(await missing.json()).toEqual({ code: "coordinator_required", error: "Select a coordinator in agent settings first" });
    expect((await h.boardAPI("POST", "/draft", { profileId: "" })).status).toBe(400);
    expect(h.store.listSessions()).toEqual([]);

    const profileId = "default:codex";
    const select = async (model: string) => {
      const response = await h.api("PUT", `/projects/${h.project.id}/conversation/coordinator`, { profileId, model });
      expect(response.status).toBe(200);
    };
    await select("large");
    h.store.m8.saveAgentSettings({ orchestration: { coordinator: { profileId: "default:fake" } } });
    const response = await h.boardAPI("POST", "/draft", {});
    expect(response.status).toBe(201);
    const draft = draftBoardResponseSchema.parse(await response.json());
    expect(draft).toMatchObject({ profileId, agentId: "codex", model: "large" });
    expect(h.store.getSession(draft.sessionId)).toMatchObject({ title: "Draft board", profileId, model: "large" });
    await until(() => h.store.replayEvents(0, draft.sessionId).some(({ event }) => event.kind === "turn_end"));
    expect(await readFile(h.trace, "utf8")).toContain(JSON.stringify({ method: "model", mode: "large" }));
    expect(h.store.m8.project(h.project.id).conversation.coordinator?.sessionId).toBeNull();

    const legacy = await h.boardAPI("POST", "/draft", { profileId: "default:fake" });
    expect(legacy.status).toBe(201);
    expect(await legacy.json()).toEqual({
      sessionId: expect.any(String), profileId: "default:fake", agentId: "fake",
    });

    await select("wrong-model");
    const refused = await h.boardAPI("POST", "/draft", {});
    expect(refused.status).toBe(409);
    const failure = draftBoardErrorSchema.parse(await refused.json());
    expect(failure).toMatchObject({ profileId, agentId: "codex", model: "wrong-model" });
    expect(failure.error).toContain("requested model");
    expect(failure.sessionId).toBeTruthy();
    expect(h.store.getSession(failure.sessionId!)?.status).toBe("error");
    expect(h.store.replayEvents(0, failure.sessionId).at(-1)?.event)
      .toMatchObject({ kind: "status", status: "error", detail: failure.error });
  } finally { await h.close(); }
});

test("a draft using the app default reports a later usage limit and reset through session events", async () => {
  const h = await harness();
  try {
    h.store.m8.saveAgentSettings({ orchestration: { coordinator: { profileId: "default:limited", model: "small" } } });
    const response = await h.boardAPI("POST", "/draft", {});
    expect(response.status).toBe(201);
    const draft = draftBoardResponseSchema.parse(await response.json());
    expect(draft).toMatchObject({ profileId: "default:limited", agentId: "limited", model: "small" });
    await until(() => h.store.getSession(draft.sessionId)?.status === "error");
    const events = await h.api("GET", `/sessions/${draft.sessionId}/events`);
    const history = eventEnvelopeSchema.array().parse(await events.json());
    expect(history.find(({ event }) => event.kind === "error")?.event).toMatchObject({
      message: expect.stringContaining("usage limit"),
      quota: { model: "small", code: "choose_another_model", resetsAt: new Date(h.reset * 1000).toISOString() },
    });
  } finally { await h.close(); }
});

test("draft launches a titled session and sends the draft prompt only with MCP support", async () => {
  const h = await harness();
  try {
    const unsupported = await h.boardAPI("POST", "/draft", { profileId: "default:no-mcp" });
    expect(unsupported.status).toBe(409);
    expect(await unsupported.json()).toEqual({
      error: "Draft agent requires HTTP or stdio MCP support", profileId: "default:no-mcp", agentId: "no-mcp",
    });
    expect(h.store.listSessions()).toEqual([]);
    expect(await Bun.file(h.promptFile).exists()).toBe(false);

    for (const agent of ["fake", "stdio"]) {
      const draft = await h.boardAPI("POST", "/draft", { profileId: `default:${agent}` });
      expect(draft.status).toBe(201);
      const { sessionId } = await draft.json();
      expect(h.store.getSession(sessionId)).toMatchObject({ title: "Draft board", profileId: `default:${agent}` });
      await until(() => h.store.replayEvents(0, sessionId).some(({ event }) => event.kind === "turn_end"));
      const { draftBoardPrompt } = await import("../src/board/draft-prompt.js");
      const events = h.store.replayEvents(0, sessionId).map(({ event }) => event);
      expect(events.filter(event => event.kind === "user_message")).toEqual([{ kind: "user_message", text: draftBoardPrompt }]);
      expect(await readFile(h.promptFile, "utf8")).toBe(draftBoardPrompt);
      const pid = Number(await readFile(h.promptFile + ".pid", "utf8"));
      expect(pid).toBeGreaterThan(1);
      await until(() => {
        try { process.kill(pid, 0); return false; }
        catch (error) { return (error as NodeJS.ErrnoException).code === "ESRCH"; }
      });
      const mcp = JSON.parse(await readFile(h.configFile, "utf8"));
      expect(mcp).toHaveLength(1);
      if (agent === "fake") {
        const overview = await h.boardAPI("GET", "/scene");
        expect(overview.status).toBe(200);
        const scene = boardSceneSchema.parse(await overview.json());
        const card = scene.map.features.find(card => card.featureId === "drafted");
        expect(card?.signal).toBeNull();
        expect(scene.rail.attention).toEqual([]);
        expect((await fetch(mcp[0].url)).ok).toBeFalse();
      }
    }
  } finally {
    await h.close();
  }
});

test("WebSocket publishes board revisions after MCP writes, moves, test runs and seen updates", async () => {
  const h = await harness();
  const { socket, messages } = h.subscribe();
  const client = new Client({ name: "board-upkeep-test", version: "1.0.0" });
  try {
    await until(() => messages.some(message => message.type === "snapshot"));
    await h.session();
    const [{ url }] = JSON.parse(await readFile(h.configFile, "utf8"));
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    const written = await client.callTool({
      name: "upsert_feature", arguments: { featureId: "draft", title: "Draft", expectedRev: 7 },
    });
    expect(written.isError).toBe(false);
    expect((await h.view()).features.at(-1)).toMatchObject({ id: "draft" });
    expect((await h.boardAPI("POST", "/features/draft/move", { expectedRev: 8, branchId: "_unsorted", place: 3 })).status).toBe(200);
    const runResponse = await h.boardAPI("POST", "/test-run");
    expect(runResponse.status).toBe(202);
    const { runId } = boardTestRunResponseSchema.parse(await runResponse.json());
    const boardMessages = () => messages.filter(message => message.type === "board");
    await until(() => boardMessages().length >= 3);
    expect((await h.view()).lastRun?.id).toBe(runId);
    expect((await h.boardAPI("POST", "/seen", { eventSeq: 0, commit: h.head })).status).toBe(204);
    await until(() => boardMessages().length >= 4);
    expect(boardMessages()).toEqual([8, 9, 9, 9].map(rev => ({ type: "board", projectId: h.project.id, rev })));
  } finally {
    socket.close();
    await client.close();
    await h.close();
  }
});

test("POST /board/test-run returns 202 before a slow command finishes, returns 409 while running, then updates BoardView and broadcasts WS board message", async () => {
  const h = await harness();
  const { socket, messages } = h.subscribe();
  try {
    await until(() => messages.some(message => message.type === "snapshot"));
    const slowTestFile = "slow.test.ts";
    await writeFile(join(h.root, slowTestFile), 'import { describe, test } from "bun:test";\ndescribe("Slow", () => { test("passes", () => {}); });\n');
    const slowBoard: Board = {
      version: 1,
      rev: 1,
      testCommand: `bun -e 'await Bun.sleep(2000)' && printf '%s' '<testsuite file="${slowTestFile}" name="${slowTestFile}"><testsuite name="Slow"><testcase name="passes"/></testsuite></testsuite>' > "$YGG_JUNIT_PATH"`,
      features: [{
        id: "slow",
        title: "Slow",
        slot: { row: 0, col: 0 },
        paths: [slowTestFile],
        behaviours: [],
        samples: [{ id: "s1", text: "Slow test passes", layer: "fact", test: { file: slowTestFile, name: "Slow > passes" } }],
      }],
    };
    await writeFile(join(h.root, ".yggdrasill/board.json"), JSON.stringify(slowBoard));
    await h.commit(h.root, "Configure slow board test command");

    const startedAt = performance.now();
    const first = await h.boardAPI("POST", "/test-run");
    const responseElapsed = performance.now() - startedAt;
    expect(first.status).toBe(202);
    expect(responseElapsed).toBeLessThan(1500);
    const { runId } = boardTestRunResponseSchema.parse(await first.json());

    const whileRunning = await h.view();
    expect(whileRunning.runningRun).toMatchObject({ id: runId, startedAt: expect.any(String) });
    expect(whileRunning.lastRun).toBeUndefined();

    const concurrent = await h.boardAPI("POST", "/test-run");
    expect(concurrent.status).toBe(409);
    expect(boardTestRunResponseSchema.parse(await concurrent.json())).toEqual({ runId });

    const boardMessages = () => messages.filter(message => message.type === "board");
    await until(() => boardMessages().length >= 1, 10_000);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(1800);
    expect(boardMessages()).toEqual([{ type: "board", projectId: h.project.id, rev: 1 }]);

    const after = await h.view();
    expect(after.runningRun).toBeUndefined();
    expect(after.lastRun).toMatchObject({ id: runId, exitCode: 0, resultCount: 1 });
    expect(after.features[0].samples[0].status).toBe("passed_unfalsified");
  } finally {
    socket.close();
    await h.close();
  }
}, 15_000);

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

test("board testTimeoutSec is honoured, records timedOut with partial JUnit, kills the process group, and broadcasts WS board", async () => {
  const h = await harness();
  const { socket, messages } = h.subscribe();
  let grandchildPid: number | undefined;
  try {
    await until(() => messages.some(message => message.type === "snapshot"));
    const partialTestFile = "partial.test.ts";
    await writeFile(join(h.root, partialTestFile), [
      'import { describe, test } from "bun:test";',
      'describe("Partial", () => {',
      '  test("passed", () => {});',
      '  test("hung", () => {});',
      '});',
    ].join("\n") + "\n");

    const pidFile = join(h.root, "..", "grandchild.pid");
    const runnerScript = join(h.root, "..", "partial-runner.mjs");
    await writeFile(runnerScript, [
      'import { renameSync, writeFileSync } from "node:fs";',
      'import { spawn } from "node:child_process";',
      `writeFileSync(process.env.YGG_JUNIT_PATH, '<testsuite file="${partialTestFile}" name="${partialTestFile}"><testsuite name="Partial"><testcase name="passed"/></testsuite></testsuite>');`,
      'const child = spawn(process.execPath, ["-e", "await Bun.sleep(60000)"], { stdio: "ignore" });',
      'writeFileSync(process.argv[2] + ".tmp", String(child.pid));',
      'renameSync(process.argv[2] + ".tmp", process.argv[2]);',
      'await Bun.sleep(60000);',
    ].join("\n"));

    const timeoutBoard: Board = {
      version: 1,
      rev: 1,
      testTimeoutSec: 10,
      testCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(runnerScript)} ${JSON.stringify(pidFile)}`,
      features: [{
        id: "partial",
        title: "Partial",
        slot: { row: 0, col: 0 },
        paths: [partialTestFile],
        behaviours: [],
        samples: [
          { id: "p-pass", text: "Passed before hang", layer: "fact", test: { file: partialTestFile, name: "Partial > passed" } },
          { id: "p-hung", text: "Hung before finish", layer: "fact", test: { file: partialTestFile, name: "Partial > hung" } },
        ],
      }],
    };
    await writeFile(join(h.root, ".yggdrasill/board.json"), JSON.stringify(timeoutBoard));
    await h.commit(h.root, "Configure timed-out partial JUnit board");

    const startedAt = performance.now();
    const res = await h.boardAPI("POST", "/test-run");
    expect(res.status).toBe(202);
    expect(performance.now() - startedAt).toBeLessThan(1500);
    const { runId } = boardTestRunResponseSchema.parse(await res.json());

    await until(() => Bun.file(pidFile).exists(), 5000);
    grandchildPid = Number((await readFile(pidFile, "utf8")).trim());
    expect(Number.isInteger(grandchildPid) && grandchildPid > 0).toBe(true);
    expect(pidAlive(grandchildPid)).toBe(true);

    const boardMessages = () => messages.filter(message => message.type === "board");
    await until(() => boardMessages().length >= 1, 15_000);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(9500);
    expect(boardMessages()).toEqual([{ type: "board", projectId: h.project.id, rev: 1 }]);

    const after = await h.view();
    expect(after.runningRun).toBeUndefined();
    expect(after.lastRun).toMatchObject({
      id: runId,
      exitCode: null,
      timedOut: true,
      timeoutSec: 10,
      resultCount: 1,
    });
    expect(after.features[0].samples.map(sample => sample.status)).toEqual(["passed_unfalsified", "untested"]);

    await until(() => !pidAlive(grandchildPid!), 1500);
    expect(pidAlive(grandchildPid)).toBe(false);
  } finally {
    if (grandchildPid && pidAlive(grandchildPid)) {
      try {
        process.kill(grandchildPid, "SIGKILL");
      } catch {
        // Ignore cleanup errors.
      }
    }
    socket.close();
    await h.close();
  }
}, 25_000);

test("draft board prompt instructs using get_board, batching changes, and configuring the test command", async () => {
  const { draftBoardPrompt } = await import("../src/board/draft-prompt.js");
  expect(draftBoardPrompt).toContain('get_board({ detail: "summary" }) first, then get_board({ featureIds: [...] })');
  expect(draftBoardPrompt).toContain("Use the returned feature and sample IDs and rev");
  expect(draftBoardPrompt).toMatch(/read this repository/i);
  expect(draftBoardPrompt).toContain("apply_board_changes");
  expect(draftBoardPrompt).toMatch(/1[–-]3/);
  expect(draftBoardPrompt).toContain("set_test_command");
  expect(draftBoardPrompt).toContain("testCommand");
  expect(draftBoardPrompt).toContain("project's own test command (for example the test script in package.json)");
  expect(draftBoardPrompt).toContain("Preserve its flags, working directory, file patterns and exclusions");
  expect(draftBoardPrompt).toContain("do not add src/adapters/*.test.ts or use recursive discovery");
  expect(draftBoardPrompt).toContain("testCwd");
  expect(draftBoardPrompt).toMatch(/instead of.*\bcd\b/i);
  expect(draftBoardPrompt).toMatch(/repository-relative/i);
  expect(draftBoardPrompt).toContain("JUnit");
  expect(draftBoardPrompt).toContain("unset");
  expect(draftBoardPrompt).toMatch(/about one per feature.*cross-branch relations first/i);
  expect(draftBoardPrompt).toContain("featureId relies on reliesOn");
  expect(draftBoardPrompt).toMatch(/quotes copied verbatim from tracked working-tree files/i);
  expect(draftBoardPrompt).toMatch(/repair unverified relations.*get_board.*upsert_relation.*remove_relation/i);
});
