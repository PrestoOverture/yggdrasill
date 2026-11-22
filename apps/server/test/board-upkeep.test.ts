import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { boardViewSchema, serverMessageSchema, sessionInfoSchema, type Board, type ServerMessage } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { createWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const board: Board = {
  version: 1, rev: 7, testCommand: `printf '%s' '<testsuite name="example"/>' > "$YGG_JUNIT_PATH"`,
  features: ["a", "b"].map((id, col) => ({
    id, title: id.toUpperCase(), slot: { row: 0, col }, confirmed: false,
    paths: id === "a" ? [":(glob)src/a/*.ts"] : ["src/b"], behaviours: [], samples: [],
  })),
};

async function until(predicate: () => boolean) {
  const deadline = performance.now() + 2500;
  while (!predicate()) {
    if (performance.now() >= deadline) throw new Error("Timed out waiting for board fixture");
    await Bun.sleep(10);
  }
}

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-board-upkeep-")));
  const root = join(dir, "repo");
  const promptFile = join(dir, "prompt.txt");
  const configFile = join(dir, "mcp.json");
  await mkdir(join(root, ".yggdrasill"), { recursive: true });
  await writeFile(join(root, ".yggdrasill/board.json"), JSON.stringify(board));
  for (const area of ["a", "b"]) {
    await mkdir(join(root, "src", area), { recursive: true });
    await writeFile(join(root, "src", area, "track.ts"), "export {};\n");
  }
  await writeFile(join(dir, "agents.json"), JSON.stringify([
    { id: "fake", args: [fixture] },
    { id: "stdio", args: [fixture, "--stdio-mcp"] },
    { id: "no-mcp", args: [fixture, "--no-mcp"] },
  ].map(agent => ({
    ...agent, name: agent.id, command: process.execPath,
    env: { FAKE_PROMPT_FILE: promptFile, FAKE_MCP_CONFIG_FILE: configFile },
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
  const { server, token } = startServer({ store, dataDir: dir, port: 0 });

  function api(method: string, path: string, body?: object) {
    return fetch(new URL(`/api${path}`, server.url), {
      method,
      headers: { Authorization: `Bearer ${token}`, Origin: server.url.origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const boardAPI = (method: string, suffix = "", body?: object) => api(method, `/projects/${project.id}/board${suffix}`, body);
  return {
    api, boardAPI, commit, configFile, head, project, promptFile, root, store,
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

test("human verdicts confirm, swap occupied slots, delete, and return the current view on stale revisions", async () => {
  const h = await harness();
  try {
    expect((await h.view()).features[0].confirmed).toBe(false);
    expect((await h.boardAPI("POST", "/features/a/confirm", { expectedRev: 7 })).status).toBe(200);
    expect(await h.view()).toMatchObject({ boardRev: 8, features: [{ id: "a", confirmed: true }, { id: "b" }] });
    const stale = await h.boardAPI("DELETE", "/features/b", { expectedRev: 7 });
    expect(stale.status).toBe(409);
    expect(boardViewSchema.parse(await stale.json())).toEqual(await h.view());

    const move = await h.boardAPI("POST", "/features/a/move", { expectedRev: 8, slot: { row: 0, col: 1 } });
    expect(move.status).toBe(200);
    const movedView = boardViewSchema.parse(await move.json());
    expect(movedView).toMatchObject({ boardRev: 9, features: [
      { id: "a", slot: { row: 0, col: 1 } }, { id: "b", slot: { row: 0, col: 0 } },
    ] });
    expect(await h.view()).toEqual(movedView);

    expect((await h.boardAPI("DELETE", "/features/b", { expectedRev: 9 })).status).toBe(200);
    expect(await h.view()).toMatchObject({ boardRev: 10, features: [{ id: "a" }] });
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

test("draft launches a titled session and sends the draft prompt only with MCP support", async () => {
  const h = await harness();
  try {
    const unsupported = await h.boardAPI("POST", "/draft", { profileId: "default:no-mcp" });
    expect(unsupported.status).toBe(409);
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
      expect(JSON.parse(await readFile(h.configFile, "utf8"))).toHaveLength(1);
    }
  } finally {
    await h.close();
  }
});

test("WebSocket publishes board revisions after MCP writes, verdicts, test runs and seen updates", async () => {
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
    expect((await h.view()).features.at(-1)).toMatchObject({ id: "draft", confirmed: false });
    expect((await h.boardAPI("POST", "/features/draft/confirm", { expectedRev: 8 })).status).toBe(200);
    expect((await h.boardAPI("POST", "/test-run")).status).toBe(200);
    expect((await h.boardAPI("POST", "/seen", { eventSeq: 0, commit: h.head })).status).toBe(204);
    const boardMessages = () => messages.filter(message => message.type === "board");
    await until(() => boardMessages().length >= 4);
    expect(boardMessages()).toEqual([8, 9, 9, 9].map(rev => ({ type: "board", projectId: h.project.id, rev })));
  } finally {
    socket.close();
    await client.close();
    await h.close();
  }
});

test("draft board prompt instructs batching with apply_board_changes and configuring the test command", async () => {
  const { draftBoardPrompt } = await import("../src/board/draft-prompt.js");
  expect(draftBoardPrompt).toMatch(/read this repository/i);
  expect(draftBoardPrompt).toContain("apply_board_changes");
  expect(draftBoardPrompt).toMatch(/1[–-]3/);
  expect(draftBoardPrompt).toContain("set_test_command");
  expect(draftBoardPrompt).toContain("testCommand");
  expect(draftBoardPrompt).toContain("testCwd");
  expect(draftBoardPrompt).toMatch(/instead of.*\bcd\b/i);
  expect(draftBoardPrompt).toMatch(/repository-relative/i);
  expect(draftBoardPrompt).toContain("JUnit");
  expect(draftBoardPrompt).toContain("unset");
});
