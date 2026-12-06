import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  boardTestRunResponseSchema, boardViewSchema, eventEnvelopeSchema, projectSchema, serverMessageSchema, sessionInfoSchema,
  type AgentEvent, type Board, type EventEnvelope, type ServerMessage,
} from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const testFile = "probe.test.ts";
const testName = "the probe passes";
const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: URL, options: Bun.WebSocketOptions): WebSocket;
};

async function until<T>(description: string, read: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = performance.now() + 3000;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(10);
  } while (performance.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

test("a web client can chat, approve, cancel, replay, and use the board against the real server", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-e2e-"));
  const repo = join(dir, "repo");
  const dataDir = join(dir, "data");
  const store = openStore(":memory:");
  let server: ReturnType<typeof startServer>["server"] | undefined;
  let closeSession: (() => Promise<unknown>) | undefined;
  const sockets: WebSocket[] = [];
  try {
    await mkdir(dataDir);
    await writeFile(join(dataDir, "agents.json"), JSON.stringify([
      { id: "fake", name: "Fake ACP", command: process.execPath, args: [fixture] },
    ]));
    await mkdir(join(repo, ".yggdrasill"), { recursive: true });
    const board: Board = {
      version: 1, rev: 1,
      testCommand: 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"',
      features: [{
        id: "probe", title: "Probe", slot: { row: 0, col: 0 },
        paths: [testFile], behaviours: [],
        samples: [{ id: "passes", text: "Runs the probe", layer: "fact", test: { file: testFile, name: testName } }],
      }],
    };
    await writeFile(join(repo, ".yggdrasill", "board.json"), JSON.stringify(board));
    await writeFile(join(repo, testFile), `import { expect, test } from "bun:test";
test("${testName}", () => expect(2 + 2).toBe(4));\n`);
    await gitLine(repo, "init", "--quiet");
    await gitLine(repo, "add", ".");
    await gitLine(repo, "-c", "user.name=E2E", "-c", "user.email=e2e@example.test", "-c", "core.hooksPath=/dev/null",
      "commit", "--quiet", "--no-gpg-sign", "-m", "Set up board probe");
    const head = await gitLine(repo, "rev-parse", "HEAD");

    const started = startServer({ store, agentEnvironment: testAgentEnvironment, dataDir, port: 0 });
    server = started.server;
    const origin = server.url.origin;
    const token = started.token;
    async function request(method: string, path: string, status: number, body?: unknown): Promise<unknown> {
      const response = await fetch(`${origin}/api${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, Origin: origin, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(3000),
      });
      expect(response.status).toBe(status);
      if (status !== 204) {
        const text = await response.text();
        return text ? JSON.parse(text) : undefined;
      }
    }

    function connect(afterSeq?: number) {
      const url = new URL("/ws", origin);
      url.protocol = "ws:";
      url.searchParams.set("token", token);
      const socket = new BunWebSocket(url, { headers: { Origin: origin } });
      sockets.push(socket);
      const messages: string[] = [];
      socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello", afterSeq })));
      socket.addEventListener("message", ({ data }) => messages.push(data));
      function next(): Promise<ServerMessage> {
        return until("the next WebSocket frame", () => {
          const raw = messages.shift();
          if (raw !== undefined) return serverMessageSchema.parse(JSON.parse(raw));
          if (socket.readyState === WebSocket.CLOSED) throw new Error("WebSocket closed before delivering the frame");
        });
      }
      return { socket, next };
    }

    const project = projectSchema.parse(await request("POST", "/projects", 201, { path: repo }));
    expect(project.path).toBe(await realpath(repo));
    const connected = connect();
    expect(await connected.next()).toEqual({ type: "snapshot", projects: [project], sessions: [] });

    const session = sessionInfoSchema.parse(await request("POST", "/sessions", 201, {
      projectId: project.id, profileId: "default:fake",
    }));
    expect(session.status).toBe("idle");
    const sessionPath = `/sessions/${session.id}`;
    closeSession = () => request("DELETE", sessionPath, 204);
    const isIdle = (event: AgentEvent) => event.kind === "status" && event.status === "idle";
    async function throughEvent(predicate: (event: AgentEvent) => boolean): Promise<EventEnvelope[]> {
      const envelopes: EventEnvelope[] = [];
      for (;;) {
        const frame = await connected.next();
        if (frame.type !== "event") continue;
        expect(frame.envelope.sessionId).toBe(session.id);
        envelopes.push(frame.envelope);
        if (predicate(frame.envelope.event)) return envelopes;
      }
    }
    await throughEvent(isIdle);

    await request("POST", `${sessionPath}/prompt`, 202, { text: "hello" });
    const streamed = (await throughEvent(isIdle)).map(({ event }) => event);
    const chunks = streamed.filter(event => event.kind === "agent_message");
    expect(chunks.map(({ text }) => text).join("")).toBe("Hello world");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map(({ final }) => final)).toEqual(chunks.map((_, index) => index === chunks.length - 1));
    expect(new Set(chunks.map(chunk => chunk.messageId)).size).toBe(1);
    expect(streamed).toContainEqual({ kind: "turn_end", stopReason: "end_turn" });

    await request("POST", `${sessionPath}/prompt`, 202, { text: "approve" });
    const approval = (await throughEvent(event => event.kind === "approval_request")).at(-1)?.event;
    if (approval?.kind !== "approval_request") throw new Error("Expected an approval request");
    const option = approval.options.find(option => option.kind === "allow_once");
    if (!option) throw new Error("Expected an allow-once option");
    const { optionId } = option;
    await request("POST", `${sessionPath}/approval`, 204, { requestId: approval.requestId, optionId });
    const approved = await throughEvent(isIdle);
    expect(approved.map(({ event }) => event)).toContainEqual({
      kind: "approval_resolved", requestId: approval.requestId, optionId,
    });
    const approvalText = approved.flatMap(({ event }) => event.kind === "agent_message" ? [event.text] : []);
    expect(approvalText.join("")).toBe("selected allow-current");
    const afterSeq = approved[approved.length - 1].seq;
    connected.socket.close();
    await until("the first WebSocket to close", () => connected.socket.readyState === WebSocket.CLOSED || undefined);

    async function missedEvents() {
      return eventEnvelopeSchema.array().parse(await request("GET", `${sessionPath}/events?after=${afterSeq}`, 200));
    }
    await request("POST", `${sessionPath}/prompt`, 202, { text: "cancel" });
    await until("the agent to start the cancellable turn", async () => (await missedEvents()).find(({ event }) =>
      event.kind === "agent_message" && event.text.startsWith("Waiting to be ")));
    await request("POST", `${sessionPath}/cancel`, 204);
    const missed = await until("the cancelled turn to finish", async () => {
      const events = await missedEvents();
      const last = events.at(-1);
      if (last && isIdle(last.event)) return events;
    });
    const cancelledText = missed.flatMap(({ event }) => event.kind === "agent_message" ? [event.text] : []);
    expect(cancelledText.join("")).toBe("Waiting to be cancelled");
    expect(missed.map(({ event }) => event)).toContainEqual({ kind: "turn_end", stopReason: "cancelled" });

    const reconnected = connect(afterSeq);
    expect(await reconnected.next()).toEqual({ type: "snapshot", projects: [project], sessions: [session] });
    for (const envelope of missed) {
      expect(envelope.seq).toBeGreaterThan(afterSeq);
      expect(await reconnected.next()).toEqual({ type: "event", envelope });
    }

    const boardPath = `/projects/${project.id}/board`;
    const before = boardViewSchema.parse(await request("GET", boardPath, 200));
    expect(before).toMatchObject({ head, sinceLastSeen: null, features: [{ id: "probe", status: "untested" }] });
    const { runId } = boardTestRunResponseSchema.parse(await request("POST", `${boardPath}/test-run`, 202));
    expect(await reconnected.next()).toEqual({ type: "board", projectId: project.id, rev: before.boardRev });
    const eventSeq = missed[missed.length - 1].seq;
    await request("POST", `${boardPath}/seen`, 204, { eventSeq, commit: head });
    expect(await reconnected.next()).toEqual({ type: "board", projectId: project.id, rev: before.boardRev });
    const seen = boardViewSchema.parse(await request("GET", boardPath, 200));
    expect(seen).toMatchObject({
      lastRun: { id: runId, commit: head, exitCode: 0, resultCount: 1 },
      sinceLastSeen: { commits: [], changedFeatureIds: [] },
      features: [{ id: "probe", status: "passed_unfalsified" }],
    });

    await closeSession();
    closeSession = undefined;
    expect(await reconnected.next()).toMatchObject({
      type: "event", envelope: { seq: eventSeq + 1, sessionId: session.id, event: { kind: "status", status: "closed" } },
    });
  } finally {
    await closeSession?.().catch(() => {});
    for (const socket of sockets) socket.close();
    await server?.stop(true);
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
