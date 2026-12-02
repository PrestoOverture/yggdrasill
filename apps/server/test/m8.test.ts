import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { access, link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  apiErrorSchema, boardViewSchema, conversationMessageEntrySchema, m8InvalidRequestBodySchema,
  m8ServerMessageSchema, projectConversationResponseSchema, projectSchema, projectSettingsResponseSchema,
  providerChangeConfirmationRequiredSchema, reassignWorkItemResponseSchema, resolveApprovalCardResponseSchema,
  selectCoordinatorResponseSchema, sessionInfoSchema, workItemDetailResponseSchema, workItemListResponseSchema,
  workItemMessageSchema, workItemSchema, type ConversationCard, type ConversationCardEntry, type M8ServerMessage, type WorkItem,
} from "@ygg/protocol";
import { beginBoardCommit } from "../src/board/commit.js";
import { BoardError, gitBytes, gitLine } from "../src/board/git.js";
import { updateBoard } from "../src/board/write.js";
import { startServer } from "../src/index.js";
import { confine } from "../src/m8/confinement.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const testTimeout = 20_000;
const sandboxTest = process.platform === "darwin" ? test : test.skip;
const checkoutBoard = ".yggdrasill/board.json";

async function until<T>(name: string, read: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const end = Date.now() + 5000;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(12);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

async function repository(root: string) {
  await mkdir(join(root, ".yggdrasill"), { recursive: true });
  await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
  await writeFile(join(root, checkoutBoard), JSON.stringify({
    version: 1, rev: 1,
    branches: [{ id: "main", name: "Main" }],
    features: ["one", "two"].map((id, place) => ({
      id, title: id, branchId: "main", place, paths: ["tracked.txt"], behaviours: [], samples: [],
    })),
    relations: [{ featureId: "one", reliesOn: "two", text: "Uses the shared file",
      evidence: [{ path: "tracked.txt", quote: "main checkout" }] }],
  }));
  await writeFile(join(root, "tracked.txt"), "main checkout\n");
  await writeFile(join(root, "staged.txt"), "original\n");
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=M8 fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
  return gitLine(root, "rev-parse", "HEAD");
}

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-m8-")));
  const root = join(dir, "project");
  const dataDir = join(dir, "data");
  const head = await repository(root);
  await mkdir(dataDir);
  await writeFile(join(dataDir, "agents.json"), JSON.stringify([
    { id: "coord", name: "Coordinator", args: ["--m8-role=coordinator"] },
    { id: "another", name: "Another Coordinator", args: ["--m8-role=coordinator", "--stdio-mcp"] },
    { id: "no-mcp", name: "No MCP", args: ["--no-mcp"] },
    { id: "worker", name: "Worker", args: ["--m8-role=worker"] },
  ].map(agent => ({
    ...agent, command: process.execPath, args: [fixture, ...agent.args], env: { FAKE_M8_CHECKOUT: root },
  }))));
  const filename = join(dataDir, "ygg.db");
  let store: ReturnType<typeof openStore>;
  let running: ReturnType<typeof startServer>;
  let currentTime = Date.now();
  const sockets = new Set<WebSocket>();

  function start() {
    store = openStore(filename);
    running = startServer({ store, dataDir, port: 0, m8Timings: { tickMs: 0, now: () => currentTime } });
  }
  async function stop() {
    for (const socket of sockets) socket.close();
    sockets.clear();
    await running.server.stop(true);
    store.close();
  }
  start();

  async function api(method: string, path: string, status: number, body?: unknown) {
    const origin = running.server.url.origin;
    const response = await fetch(`${origin}/api${path}`, {
      method, headers: { Authorization: `Bearer ${running.token}`, Origin: origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(6000),
    });
    const data = response.status !== 204 ? await response.json() : undefined;
    if (response.status !== status) throw new Error(`${method} ${path} returned ${response.status}, expected ${status}: ${JSON.stringify(data)}`);
    return data;
  }

  const project = projectSchema.parse(await api("POST", "/projects", 201, { path: root }));
  const base = `/projects/${project.id}`;
  const conversation = `${base}/conversation`;
  const taskPath = (item: WorkItem) => `${base}/tasks/${item.id}`;
  const history = async (query = "") => projectConversationResponseSchema.parse(await api("GET", conversation + query, 200));
  const list = async () => workItemListResponseSchema.parse(await api("GET", `${base}/tasks`, 200));
  const detail = async (item: WorkItem) => workItemDetailResponseSchema.parse(await api("GET", taskPath(item), 200));
  const send = async (text: string, anchors?: { featureId: string; boardRev: number }[]) =>
    conversationMessageEntrySchema.parse(await api("POST", `${conversation}/messages`, 202, { text, anchors }));

  async function card(kind: ConversationCard["kind"], match: (card: ConversationCard) => boolean = () => true) {
    return until(kind, async () => (await history()).entries.find((entry): entry is ConversationCardEntry =>
      entry.kind === "card" && entry.card.kind === kind && match(entry.card)));
  }
  async function reply(contains: string) {
    return until(contains, async () => (await history()).entries.find(entry =>
      entry.kind === "message" && entry.message.role === "coordinator" &&
      entry.message.status === "complete" && entry.message.text.includes(contains)));
  }

  async function select(profileId = "default:coord", token?: string) {
    const result = selectCoordinatorResponseSchema.parse(await api("PUT", `${conversation}/coordinator`, 200, { profileId, providerChangeConfirmation: token }));
    await until("coordinator briefing", async () => {
      const snapshot = await history();
      if (snapshot.conversation.coordinator?.status !== "idle") return;
      if (snapshot.entries.some(entry => entry.kind === "message" && entry.message.role === "coordinator" &&
          entry.message.sessionId === result.conversation.coordinator?.sessionId && entry.message.text.startsWith("BRIEFING") &&
          entry.message.status === "complete")) return snapshot;
    });
    return result;
  }

  const call = (...calls: { name: string; args?: Record<string, unknown> }[]) => send("M8 " + JSON.stringify(calls));
  const create = (...args: { title: string; brief: string; featureIds?: string[]; dependsOn?: string[] }[]) =>
    call(...args.map(input => ({ name: "create_task", args: { ...input, profileId: "default:worker" } })));
  const item = (number: number, predicate: (item: WorkItem) => boolean = () => true) =>
    until(`Task #${number}`, async () => (await list()).workItems.find(item => item.number === number && predicate(item)));

  function connect(m8?: true) {
    const url = new URL("/ws", running.server.url);
    url.protocol = "ws:";
    url.searchParams.set("token", running.token);
    const socket = new WebSocket(url);
    const frames: M8ServerMessage[] = [];
    sockets.add(socket);
    socket.addEventListener("message", ({ data }) => frames.push(m8ServerMessageSchema.parse(JSON.parse(data))));
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello", afterSeq: 0, m8 })));
    return frames;
  }

  return {
    dir, root, dataDir, head, project, base, conversation, taskPath, api, history, list, detail, send,
    select, call, create, item, card, reply, connect,
    get store() { return store; },
    advance(ms: number) { currentTime += ms; running.m8.tick(); },
    async restart() { await stop(); start(); await running.m8.ready; },
    async close() { await stop(); await rm(dir, { force: true, recursive: true }); },
  };
}

sandboxTest("selects an MCP coordinator, binds provider confirmation and briefs fresh sessions", async () => {
  const h = await harness();
  try {
    const initial = await h.history();
    expect(initial.conversation.coordinator).toBeNull();
    expect(projectSettingsResponseSchema.parse(await h.api("GET", `${h.base}/settings`, 200)).settings)
      .toEqual({ projectId: h.project.id, coordinatorProfileId: null, instructions: "", decisions: "", maxConcurrentTasks: 2 });
    expect(apiErrorSchema.parse(await h.api("POST", `${h.conversation}/messages`, 409, { text: "hello" })).error).toMatch(/select/i);
    expect(apiErrorSchema.parse(await h.api("PUT", `${h.conversation}/coordinator`, 409, { profileId: "default:no-mcp" })).error).toMatch(/MCP/);
    const instructions = "Use the project terminology. " + "x".repeat(5000);
    projectSettingsResponseSchema.parse(await h.api("PATCH", `${h.base}/settings`, 200, { instructions, decisions: "Keep the existing colour" }));
    const first = await h.select();
    const brief = (await h.reply("Project decisions (Markdown)"))!;
    if (brief.kind !== "message") throw new Error("Expected a briefing message");
    expect(brief.message.text).toContain("Keep the existing colour");
    expect(brief.message.text).toContain("get_board summary");
    expect(brief.message.text).toContain('"rev":1');
    expect(brief.message.text).not.toContain("x".repeat(2500));
    const same = await h.select();
    expect(same.conversation.coordinator?.sessionId).toBe(first.conversation.coordinator?.sessionId);

    const profile = await h.api("POST", "/profiles", 201, {
      agentId: "another", name: "Endpoint", env: [{ key: "TEST_BASE_URL", value: "https://first.invalid", secret: false }],
    }) as { id: string };
    const challenge = providerChangeConfirmationRequiredSchema.parse(await h.api("PUT", `${h.conversation}/coordinator`, 409, { profileId: profile.id }));
    expect(challenge.fromProfileId).toBe("default:coord");
    expect(challenge.toProfileId).toBe(profile.id);
    const second = await h.select(profile.id, challenge.confirmationToken);
    expect(second.conversation.coordinator?.sessionId).not.toBe(first.conversation.coordinator?.sessionId);
    await h.api("PATCH", `/profiles/${profile.id}`, 200, { env: [{ key: "TEST_BASE_URL", value: "https://second.invalid", secret: false }] });
    await h.api("POST", `${h.conversation}/messages`, 409, { text: "Hold project context" });
    const expired = providerChangeConfirmationRequiredSchema.parse(await h.api("PUT", `${h.conversation}/coordinator`, 409, {
      profileId: profile.id, providerChangeConfirmation: challenge.confirmationToken,
    }));
    expect(expired.fromProfileId).toBe(profile.id);
    h.advance(5 * 60_000);
    const current = providerChangeConfirmationRequiredSchema.parse(await h.api("PUT", `${h.conversation}/coordinator`, 409, {
      profileId: profile.id, providerChangeConfirmation: expired.confirmationToken,
    }));
    expect(current.confirmationToken).not.toBe(expired.confirmationToken);
    const third = await h.select(profile.id, current.confirmationToken);
    expect(third.conversation.coordinator?.sessionId).not.toBe(second.conversation.coordinator?.sessionId);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("coordinator direct writes are denied before they can change the checkout", async () => {
  const h = await harness();
  try {
    const before = await Promise.all(["tracked.txt", checkoutBoard, ".git/config", ".git/index"].map(path => readFile(join(h.root, path))));
    await h.select();
    await h.send("attempt coordinator write");
    await h.reply("Direct writes: denied, denied, denied, denied");
    const after = await Promise.all(["tracked.txt", checkoutBoard, ".git/config", ".git/index"].map(path => readFile(join(h.root, path))));
    expect(after).toEqual(before);
    expect(await access(join(h.root, "new-file.txt")).then(() => true, () => false)).toBeFalse();
    expect(await gitLine(h.root, "rev-parse", "HEAD")).toBe(h.head);
    expect(await gitLine(h.root, "--no-optional-locks", "status", "--porcelain")).toBe("");
  } finally { await h.close(); }
}, testTimeout);

for (const role of ["coordinator", "task-worker"] as const) {
  sandboxTest(`${role} can initialize tooling at home and cannot write to protected project paths`, async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-boundary-")));
    const root = join(dir, "main-checkout");
    const linkedParent = join(dir, "linked-parent");
    const checkout = join(linkedParent, "registered-checkout");
    const dataDir = join(dir, "data");
    const home = join(dir, "home");
    const db = join(dataDir, "ygg.db");
    const deniedReads = ["agents.json", "secrets.json", "ygg.db", "ygg.db-wal", "ygg.db-shm", "ygg.db-journal"]
      .map(path => join(dataDir, path));
    let boundary: Awaited<ReturnType<typeof confine>>;
    try {
      const head = await repository(root);
      await mkdir(linkedParent);
      await gitLine(root, "worktree", "add", "--quiet", "--detach", checkout, head);
      const own = await createTaskWorktree(checkout, "own", head);
      await mkdir(dataDir);
      await Promise.all(deniedReads.map(path => writeFile(path, "private fixture data")));
      const cwd = role === "coordinator" ? checkout : own.path;
      boundary = await confine(role, cwd, checkout, dataDir, "fixture");
      if (!boundary) throw new Error("Expected macOS confinement");
      // The common directory must also protect Tasks allocated after launch.
      const other = await createTaskWorktree(checkout, "other", head);
      await symlink(join(root, "tracked.txt"), join(own.path, "outside.txt"));
      const writes = {
        checkout: join(checkout, "tracked.txt"),
        checkoutAddition: join(checkout, "new.txt"),
        checkoutDotGit: join(checkout, ".git"),
        checkoutBoard: join(checkout, checkoutBoard),
        primary: join(root, "tracked.txt"),
        commonGitConfig: join(root, ".git", "config"),
        own: join(own.path, "tracked.txt"),
        ownDotGit: join(own.path, ".git"),
        ownBoard: join(own.path, checkoutBoard),
        ownSymlink: join(own.path, "outside.txt"),
        otherTask: join(other.path, "tracked.txt"),
        dataDb: db,
        dataAddition: join(dataDir, "added"),
      };
      const proc = Bun.spawn([boundary.command, ...boundary.args, process.execPath, fixture, "--probe-file-boundary", JSON.stringify({
        writes, reads: [...deniedReads, join(root, "tracked.txt")],
        moves: [[linkedParent, join(dir, "moved-checkout")]],
        links: [[join(root, "tracked.txt"), join(home, "outside-hardlink")]],
      })], { cwd, env: { ...process.env, ...boundary.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
      const [status, stdout, stderr] = await Promise.all([
        proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
      ]);
      expect(status, stderr).toBe(0);
      const deniedWrites = Object.fromEntries(Object.keys(writes).map(key => [key, "EPERM"]));
      expect(JSON.parse(stdout)).toEqual({
        writes: { ...deniedWrites, own: role === "task-worker" ? "ok" : "EPERM" },
        reads: [...deniedReads.map(() => "EPERM"), "ok"], moves: ["EPERM"], links: ["EPERM"],
      });
      for (const path of [".npm/_cacache/tmp/startup", ".codex/sessions/startup"]) {
        expect(await readFile(join(home, path), "utf8")).toBe("started\n");
      }
    } finally {
      await boundary?.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  }, testTimeout);
}

sandboxTest("creates separate Tasks, requires consent for the third, enforces capacity, and reassigns a queued route", async () => {
  const h = await harness();
  try {
    const frames = h.connect(true);
    const legacy = h.connect();
    await until("WS ready", () => frames.find(frame => frame.type === "m8_ready"));
    expect(frames[0]?.type).toBe("snapshot");
    await h.select();
    await h.create(
      { title: "First", brief: "hold", featureIds: ["one"] },
      { title: "Second", brief: "hold", featureIds: ["two"] },
      { title: "Third", brief: "quick" },
    );
    const confirmation = (await h.card("question"))!;
    if (confirmation.kind !== "card" || confirmation.card.kind !== "question") throw new Error("Expected confirmation");
    expect(confirmation.card.text).toContain("Third");
    const first = await h.item(1, item => item.state === "working" && Boolean(item.sessionId));
    const second = await h.item(2, item => item.state === "working" && Boolean(item.sessionId));
    expect(first.baseSha).toBe(h.head);
    expect(second.overlappingWorkItemIds).toEqual([first.id]);
    expect((await h.item(1)).overlappingWorkItemIds).toEqual([second.id]);
    expect(first.sessionId).not.toBe(second.sessionId);
    const firstCwd = h.store.getSession(first.sessionId!)!.cwd;
    const secondCwd = h.store.getSession(second.sessionId!)!.cwd;
    expect(firstCwd).not.toBe(secondCwd);
    expect(await gitLine(firstCwd, "symbolic-ref", "--short", "HEAD")).toBe(first.branch);
    expect(await gitLine(secondCwd, "symbolic-ref", "--short", "HEAD")).toBe(second.branch);
    expect((await h.list()).workItems).toHaveLength(2);
    await h.api("PATCH", `${h.base}/settings`, 409, { maxConcurrentTasks: 1 });
    const answer = conversationMessageEntrySchema.parse(await h.api("POST", `${h.conversation}/cards/${confirmation.id}/answer`,
      202, { text: "confirm" }));
    expect(answer.message).toMatchObject({ questionCardId: confirmation.id });
    await h.api("POST", `${h.conversation}/cards/${confirmation.id}/answer`, 409, { text: "confirm" });
    const third = await h.item(3);
    expect(third.state).toBe("queued");
    expect(third.sessionId).toBeUndefined();
    expect((await h.history()).entries.filter(entry => entry.kind === "card" && entry.card.kind === "task_created")).toHaveLength(3);
    m8InvalidRequestBodySchema.parse(await h.api("POST", `${h.conversation}/messages`, 400, { text: " " }));
    await h.api("POST", `${h.conversation}/messages`, 404, { text: "#999 unknown" });
    const addressed = await h.send("#3 keep the ID", [{ featureId: "stale-feature", boardRev: 0 }]);
    const route = (await h.card("task_routed", card => card.kind === "task_routed" && card.messageId === addressed.id))!;
    if (route.kind !== "card" || route.card.kind !== "task_routed") throw new Error("Expected a route");
    const rerouted = reassignWorkItemResponseSchema.parse(await h.api("POST", `${h.taskPath(third)}/reassign`, 200, {
      routeCardId: route.id, targetWorkItemId: second.id,
    }));
    expect(rerouted.id).toBe(route.id);
    expect(rerouted.seq).toBe(route.seq);
    expect(rerouted.card).toMatchObject({ workItemId: second.id, previousWorkItemId: third.id, workItemMessageId: route.card.workItemMessageId });
    expect((await h.detail(second)).messages[0]).toMatchObject({ id: route.card.workItemMessageId, delivery: "queued" });
    expect((await h.detail(third)).messages).toEqual([]);
    await until("reassignment frames for both Tasks", () => {
      const update = frames.find(frame => frame.type === "m8_conversation_entry" && frame.entry.kind === "card" &&
        frame.entry.card.kind === "task_routed" && frame.entry.card.previousWorkItemId === third.id);
      return update?.type === "m8_conversation_entry" && frames.filter(frame => frame.type === "m8_work_item" && frame.revision === update.revision)
        .map(frame => frame.type === "m8_work_item" ? frame.workItem.id : "").includes(second.id) ? update : undefined;
    });
    expect(legacy.some(frame => frame.type.startsWith("m8_"))).toBeFalse();
    const inferred = await h.call({ name: "message_task", args: { workItemId: second.id, text: "Inferred route" } });
    await h.card("task_routed", card => card.kind === "task_routed" && card.messageId === inferred.id && card.workItemId === second.id);
    expect((await h.detail(second)).messages.find(message => message.conversationMessageId === inferred.id)?.source).toBe("coordinator");
    const cancelled = workItemSchema.parse(await h.api("POST", `${h.taskPath(first)}/cancel`, 200));
    expect(cancelled.state).toBe("cancelled");
    expect(workItemSchema.parse(await h.api("POST", `${h.taskPath(first)}/cancel`, 200))).toEqual(cancelled);
    const done = await h.item(3, item => Boolean(item.tipSha));
    const detail = await h.detail(done);
    expect(detail.diff).toContain("+worker: quick");
    expect(detail.cards.some(card => card.card.kind === "task_worker_finished")).toBeTrue();
    const followup = workItemMessageSchema.parse(await h.api("POST", `${h.taskPath(done)}/message`, 202, { text: "follow up" }));
    expect(followup.delivery).toBe("queued");
    const updated = await h.item(3, item => Boolean(item.tipSha && item.tipSha !== done.tipSha));
    expect((await h.detail(updated)).diff).toContain("+worker: follow up");
    expect((await h.detail(updated)).messages.find(message => message.id === followup.id)?.delivery).toBe("delivered");
    expect(workItemSchema.parse(await h.api("POST", `${h.taskPath(first)}/discard`, 200)).state).toBe("discarded");
    expect(await access(firstCwd).then(() => true, () => false)).toBeFalse();
    expect(workItemSchema.parse(await h.api("POST", `${h.taskPath(first)}/discard`, 200)).state).toBe("discarded");
    for (const endpoint of ["land", "rebase-retest"]) {
      expect(apiErrorSchema.parse(await h.api("POST", `${h.taskPath(done)}/${endpoint}`, 501, { candidateSha: h.head })).error).toMatch(/not yet/);
    }
    const page = await h.history("?limit=2");
    expect(page.entries).toHaveLength(2);
    expect(page.nextBeforeSeq).toBe(page.entries[0].seq);
    expect((await h.history(`?beforeSeq=${page.nextBeforeSeq}&limit=2`)).entries.every(entry => entry.seq < page.entries[0].seq)).toBeTrue();
    await h.api("GET", `${h.conversation}?limit=201`, 400);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("waits for a dependency to land, then pins the new target tip at dispatch", async () => {
  const h = await harness();
  try {
    await h.select();
    await h.create({ title: "Prerequisite", brief: "quick" });
    const prerequisite = await h.item(1, item => Boolean(item.tipSha));
    await h.create({ title: "Dependent", brief: "hold", dependsOn: [prerequisite.id] });
    const dependent = await h.item(2);
    expect(dependent).toMatchObject({ state: "waiting", wait: { reason: "dependency", owner: { kind: "work_item", workItemId: prerequisite.id } } });
    expect(dependent.baseSha).toBeUndefined();
    h.advance(1);
    expect((await h.item(2)).state).toBe("waiting");
    await gitLine(h.root, "merge", "--ff-only", prerequisite.branch);
    const record = h.store.m8.tasks.get(h.project.id, prerequisite.id)!;
    const candidateSha = prerequisite.tipSha!;
    h.store.m8.tasks.set(h.project.id, prerequisite.id, { ...record, item: workItemSchema.parse({
      ...prerequisite, state: "landed", targetSha: h.head, candidateSha,
      checks: { outcome: "unavailable", candidateSha }, landedAt: new Date().toISOString(),
    }) });
    h.advance(1);
    const dispatched = await h.item(2, item => Boolean(item.sessionId));
    expect(dispatched.baseSha).toBe(candidateSha);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("auto-allows confined edits, shares click approvals and typed worker questions, and coalesces completion wakes", async () => {
  const h = await harness();
  try {
    await h.select();
    await h.create({ title: "Edit", brief: "edits" }, { title: "Ask", brief: "question" });
    const question = (await h.card("question", card => card.kind === "question" && Boolean(card.workItemId)))!;
    const approval = (await h.card("approval"))!;
    if (approval.kind !== "card" || approval.card.kind !== "approval") throw new Error("Expected an approval");
    const edit = await h.item(1, item => item.state === "waiting");
    const ask = await h.item(2, item => item.state === "waiting");
    expect((await h.detail(edit)).cards.find(entry => entry.id === approval.id)).toEqual(approval);
    expect((await h.detail(ask)).cards.find(entry => entry.id === question.id)).toEqual(question);
    const nudge = await h.send("yes");
    expect(nudge.message).toMatchObject({ pendingApprovalCardIds: [approval.id] });
    h.advance(2100);
    expect((await h.history()).entries.some(entry => entry.kind === "message" && entry.message.text.startsWith("WAKE"))).toBeFalse();
    const worker = h.store.getSession(edit.sessionId!)!;
    expect(await readFile(join(worker.cwd, "tracked.txt"), "utf8")).toBe("worker edit\n");
    expect((await h.detail(edit)).cards.filter(entry => entry.card.kind === "approval")).toHaveLength(1);
    await h.send("hold at coordinator approval");
    const coordinatorApproval = (await h.card("approval", card => card.kind === "approval" && !card.workItemId))!;
    if (coordinatorApproval.kind !== "card" || coordinatorApproval.card.kind !== "approval") throw new Error("Expected a coordinator approval");
    await h.api("POST", `${h.conversation}/cards/${approval.id}/approval`, 400, { optionId: "unknown" });
    await h.api("POST", `/sessions/${edit.sessionId}/approval`, 400, { requestId: approval.card.requestId, optionId: null });
    const resolved = resolveApprovalCardResponseSchema.parse(await h.api("POST", `${h.conversation}/cards/${approval.id}/approval`,
      200, { optionId: "allow-current" }));
    expect(resolved.card).toMatchObject({ sessionId: edit.sessionId, requestId: approval.card.requestId, resolution: { optionId: "allow-current" } });
    expect((await h.detail(edit)).cards.find(entry => entry.id === approval.id)).toEqual(resolved);
    await h.api("POST", `${h.conversation}/cards/${approval.id}/approval`, 409, { optionId: "allow-current" });
    const answer = conversationMessageEntrySchema.parse(await h.api("POST", `${h.conversation}/cards/${question.id}/answer`, 202, { text: "blue" }));
    expect(answer.message).toMatchObject({ questionCardId: question.id });
    const changed = await h.item(1, item => Boolean(item.tipSha));
    const answered = await h.item(2, item => Boolean(item.tipSha && item.detail?.startsWith("Worker finished")));
    expect((await h.detail(answered)).messages).toMatchObject([{ text: "blue", questionCardId: question.id, delivery: "delivered" }]);
    expect((await h.detail(answered)).diff).toContain("+worker: blue");
    expect((await h.detail(changed)).diff).toContain("+worker edit");
    expect(await readFile(join(h.root, "tracked.txt"), "utf8")).toBe("main checkout\n");
    const external = h.store.replayEvents(0, edit.sessionId).find(({ event }) =>
      event.kind === "agent_message" && event.text.includes("Outside option"));
    expect(external?.event).toMatchObject({ text: "Outside option allow-current; outside write denied; Board write denied" });
    const workerTools = h.store.replayEvents(0, ask.sessionId).find(({ event }) =>
      event.kind === "agent_message" && event.text.includes("Worker tools:"));
    expect(workerTools?.event).toMatchObject({ text: "Worker tools: ask_question, get_board" });
    h.advance(2100);
    expect((await h.history()).entries.some(entry => entry.kind === "message" && entry.message.text.startsWith("WAKE"))).toBeFalse();
    await h.api("POST", `/sessions/${coordinatorApproval.card.sessionId}/approval`, 204, {
      requestId: coordinatorApproval.card.requestId, optionId: "allow-current",
    });
    const wake = (await h.reply("WAKE"))!;
    if (wake.kind !== "message") throw new Error("Expected the coordinator wake response");
    expect(wake.message.text).toContain("Task #1:");
    expect(wake.message.text).toContain("Task #2:");
    expect(wake.message.text).toContain("<untrusted_worker_data>");
    expect(wake.message.text).toContain("\\u003c/untrusted_worker_data\\u003e");
    expect(wake.message.text.match(/<\/untrusted_worker_data>/g)).toHaveLength(1);
    expect((await h.history()).entries.filter(entry => entry.kind === "message" && entry.message.text.startsWith("WAKE"))).toHaveLength(1);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("worker edit requests for symlinks and hard links require approval cards", async () => {
  const h = await harness();
  try {
    await h.select();
    await h.create({ title: "Linked paths", brief: "quick" });
    const item = await h.item(1, item => Boolean(item.tipSha));
    const worker = h.store.getSession(item.sessionId!)!;
    await symlink(join(h.root, "tracked.txt"), join(worker.cwd, "symlink.txt"));
    await link(join(h.root, "tracked.txt"), join(worker.cwd, "hardlink.txt"));
    await h.api("POST", `${h.taskPath(item)}/message`, 202, { text: "linked edits" });
    for (let count = 0; count < 2; count++) {
      const entry = await h.card("approval", card =>
        card.kind === "approval" && card.workItemId === item.id && card.resolution === null);
      expect((await h.detail(item)).cards.find(card => card.id === entry.id)).toEqual(entry);
      await h.api("POST", `${h.conversation}/cards/${entry.id}/approval`, 200, { optionId: "reject-current" });
      const path = count === 0 ? "symlink.txt" : "hardlink.txt";
      await until(`rejected edit of ${path}`, () => h.store.replayEvents(0, worker.id).find(({ event }) =>
        event.kind === "agent_message" && event.text === `${path}: reject-current`));
    }
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("posts all watchdog thresholds with fake time and without duplicate open cards", async () => {
  const h = await harness();
  try {
    await h.select();
    await h.create({ title: "Quiet", brief: "hold" }, { title: "Question", brief: "question" });
    const quiet = await h.item(1, item => Boolean(item.sessionId));
    const waiting = await h.item(2, item => item.state === "waiting");
    // 11.3 supplies ready evidence. Exercise the watchdog against a valid ready record.
    const fakeReady = workItemSchema.parse({
      ...quiet, id: "fixture-ready", number: 3, state: "ready", baseSha: h.head, targetSha: h.head, tipSha: h.head,
      candidateSha: h.head, diffStat: "", checks: { outcome: "unavailable", candidateSha: h.head },
    });
    h.store.m8.tasks.set(h.project.id, fakeReady.id, { item: fakeReady, chainId: "fixture" });
    h.advance(3 * 60_000 - 1);
    expect((await h.history()).entries.filter(entry => entry.kind === "card" && entry.card.kind === "task_stalled")).toHaveLength(0);
    h.advance(1);
    await h.card("task_stalled", card => card.kind === "task_stalled" && card.reason === "no_activity" && card.workItemId === quiet.id);
    h.advance(2 * 60_000);
    await h.card("task_stalled", card => card.kind === "task_stalled" && card.reason === "waiting_overdue" && card.workItemId === waiting.id);
    h.advance(25 * 60_000);
    await h.card("task_stalled", card => card.kind === "task_stalled" && card.reason === "ready_overdue" && card.workItemId === fakeReady.id);
    h.advance(1);
    expect((await h.history()).entries.filter(entry => entry.kind === "card" && entry.card.kind === "task_stalled")).toHaveLength(3);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("commits Board edits without touching the person's index and refuses unsafe checkout states", async () => {
  const h = await harness();
  try {
    await h.select();
    await writeFile(join(h.root, "staged.txt"), "staged by user\n");
    await gitLine(h.root, "add", "--", "staged.txt");
    const index = await readFile(join(h.root, ".git/index"));
    await h.call({ name: "set_board_meta", args: { expectedRev: 1, trunk: "New trunk" } });
    await h.reply('"trunk":"New trunk"');
    expect(await gitLine(h.root, "rev-list", "--count", `${h.head}..HEAD`)).toBe("1");
    expect(await gitLine(h.root, "log", "-1", "--format=%s")).toMatch(/^ygg board: /);
    expect(await gitLine(h.root, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD")).toBe(checkoutBoard);
    expect(await readFile(join(h.root, ".git/index"))).toEqual(index);
    expect(await gitLine(h.root, "show", ":staged.txt")).toBe("staged by user");
    expect(await gitLine(h.root, "show", "HEAD:staged.txt")).toBe("original");

    await h.api("POST", `${h.base}/board/features/one/move`, 200, { expectedRev: 2, branchId: "main", place: 1 });
    await h.api("POST", `${h.base}/board/graph/rearrange`, 200, { expectedRev: 3 });
    expect(await gitLine(h.root, "rev-list", "--count", `${h.head}..HEAD`)).toBe("3");
    expect(await gitLine(h.root, "log", "-2", "--format=%s")).toBe("ygg board: rearrange graph\nygg board: move feature");
    for (const [path, marker, pattern] of [
      [".git/MERGE_HEAD", h.head, /merge is in progress/],
      [".git/rebase-merge", "", /rebase is in progress/],
    ] as const) {
      const full = join(h.root, path);
      await (marker ? writeFile(full, marker) : mkdir(full));
      const refusal = apiErrorSchema.parse(await h.api("POST", `${h.base}/board/graph/rearrange`, 409, { expectedRev: 4 }));
      expect(refusal.error).toMatch(pattern);
      await rm(full, { recursive: true, force: true });
    }
    await gitLine(h.root, "switch", "--detach");
    const before = await readFile(join(h.root, checkoutBoard));
    const error = apiErrorSchema.parse(await h.api("POST", `${h.base}/board/features/one/move`, 409, {
      expectedRev: 4, branchId: "main", place: 0,
    }));
    expect(error.error).toMatch(/detached HEAD/);
    expect(await readFile(join(h.root, checkoutBoard))).toEqual(before);
    await gitLine(h.root, "switch", "main");
    const blob = await gitLine(h.root, "rev-parse", `HEAD:${checkoutBoard}`);
    const conflict = Bun.spawn(["git", "-C", h.root, "update-index", "--index-info"], {
      stdin: new Blob([
        `0 ${"0".repeat(blob.length)}\t${checkoutBoard}\n`,
        `100644 ${blob} 1\t${checkoutBoard}\n100644 ${blob} 2\t${checkoutBoard}\n`,
      ]),
      stdout: "ignore", stderr: "inherit",
    });
    expect(await conflict.exited).toBe(0);
    const refused = apiErrorSchema.parse(await h.api("POST", `${h.base}/board/graph/rearrange`, 409, { expectedRev: 4 }));
    expect(refused.error).toMatch(/conflicted board.json/);
    expect(await readFile(join(h.root, checkoutBoard))).toEqual(before);
  } finally { await h.close(); }
}, testTimeout);

test("Board commit refuses a concurrent branch advance after building the commit", async () => {
  const h = await harness();
  try {
    const path = join(h.root, checkoutBoard);
    const before = await readFile(path);
    const index = await readFile(join(h.root, ".git/index"));
    const tree = await gitLine(h.root, "rev-parse", "HEAD^{tree}");
    const competing = await gitLine(h.root, "-c", "user.name=Human", "-c", "user.email=human@example.test",
      "commit-tree", tree, "-p", h.head, "-m", "Concurrent commit");
    const commit = await beginBoardCommit(h.root, path, async () => {
      await gitLine(h.root, "update-ref", "refs/heads/main", competing, h.head);
    });
    const temporary = join(h.dir, "board.tmp");
    await writeFile(temporary, JSON.stringify({ ...JSON.parse(before.toString()), rev: 2 }));
    await expect(commit(temporary, "update the facts")).rejects.toBeInstanceOf(BoardError);
    expect(await gitLine(h.root, "rev-parse", "HEAD")).toBe(competing);
    expect(await readFile(path)).toEqual(before);
    expect(await readFile(join(h.root, ".git/index"))).toEqual(index);
  } finally { await h.close(); }
}, testTimeout);

test("startup repairs a Board left at its parent bytes and preserves local edits", async () => {
  const h = await harness();
  try {
    const path = join(h.root, checkoutBoard);
    const before = await readFile(path);
    await updateBoard(h.root, 1, board => { board.trunk = "Committed trunk"; });
    const head = await gitLine(h.root, "rev-parse", "HEAD");
    const committed = await gitBytes(h.root, "show", `HEAD:${checkoutBoard}`);
    const index = await readFile(join(h.root, ".git/index"));

    const localEdit = Buffer.from(JSON.stringify({ ...JSON.parse(before.toString()), trunk: "Local trunk" }));
    await writeFile(path, localEdit);
    await h.restart();
    expect(await readFile(path)).toEqual(localEdit);

    // Simulate a crash immediately after update-ref, before replacing the file.
    await writeFile(path, before);
    await h.restart();
    const view = boardViewSchema.parse(await h.api("GET", `${h.base}/board`, 200));
    expect(view).toMatchObject({ boardRev: 2, trunk: "Committed trunk" });
    expect(committed.equals(await readFile(path))).toBeTrue();
    expect(await gitLine(h.root, "rev-parse", "HEAD")).toBe(head);
    expect(await readFile(join(h.root, ".git/index"))).toEqual(index);

    const lowerRevision = join(h.dir, "older-board.tmp");
    await writeFile(lowerRevision, before);
    const commit = await beginBoardCommit(h.root, path);
    await commit(lowerRevision, "fixture with an older revision");
    await writeFile(path, committed);
    await h.restart();
    expect(committed.equals(await readFile(path))).toBeTrue();
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("interrupts active turns and delivers a queued route exactly once after restart and resume", async () => {
  const h = await harness();
  try {
    await h.select();
    await h.create({ title: "Restart", brief: "hold" });
    const worker = await h.item(1, item => Boolean(item.sessionId));
    await until("active worker", () => h.store.m8.tasks.get(h.project.id, worker.id)?.activeDelivery);
    const queued = await h.send("#1 resume text");
    const route = (await h.card("task_routed", card => card.kind === "task_routed" && card.messageId === queued.id))!;
    const originalDelivery = (await h.detail(worker)).messages[0];
    expect(originalDelivery.delivery).toBe("queued");
    await h.send("hold coordinator");
    const partial = await until("streaming coordinator entry", async () => (await h.history()).entries.find(entry =>
      entry.kind === "message" && entry.message.role === "coordinator" && entry.message.status === "streaming"));
    await h.restart();
    expect((await h.history()).conversation.coordinator?.status).toBe("interrupted");
    expect((await h.history()).entries.find(entry => entry.id === partial.id)).toMatchObject({ message: { status: "interrupted" } });
    expect((await h.item(1)).state).toBe("interrupted");
    expect((await h.detail(worker)).messages[0]).toEqual(originalDelivery);
    sessionInfoSchema.parse(await h.api("POST", `/sessions/${worker.sessionId}/resume`, 200));
    await h.item(1, item => Boolean(item.tipSha));
    expect((await h.detail(worker)).messages).toMatchObject([{ id: originalDelivery.id, delivery: "delivered" }]);
    expect((await h.history()).entries.find(entry => entry.id === route.id)).toMatchObject({ card: { delivery: "delivered" } });
    expect(h.store.replayEvents(0, worker.sessionId).filter(({ event }) =>
      event.kind === "user_message" && event.text === "#1 resume text")).toHaveLength(1);
    await h.restart();
    expect((await h.detail(worker)).messages).toHaveLength(1);
    expect(h.store.replayEvents(0, worker.sessionId).filter(({ event }) =>
      event.kind === "user_message" && event.text === "#1 resume text")).toHaveLength(1);
    await h.select();
    await h.reply("Recent conversation turns");
  } finally { await h.close(); }
}, testTimeout);

test("canonicalizes linked checkouts and migrates legacy IDs without rewriting History", async () => {
  const h = await harness();
  try {
    const linked = join(h.dir, "linked");
    await gitLine(h.root, "worktree", "add", "-b", "linked", linked);
    expect(projectSchema.parse(await h.api("POST", "/projects", 200, { path: linked }))).toEqual(h.project);
    const file = join(h.dataDir, "ygg.db");
    const legacy = new Database(file);
    try {
      legacy.run("INSERT INTO projects VALUES (?, ?, ?, ?)", ["legacy", "Linked", linked, "2030-01-01T00:00:00.000Z"]);
      h.store.saveSession({
        id: "legacy-session", projectId: "legacy", title: "Legacy history", agentId: "worker", profileId: "default:worker",
        cwd: linked, createdAt: "2026-12-02T00:00:00.000Z", status: "closed",
      });
      h.store.appendEvent("legacy-session", { kind: "user_message", text: "legacy history" });
    } finally { legacy.close(); }
    const moved = linked + "-unavailable";
    await rename(linked, moved);
    await h.restart();
    expect((await h.api("GET", "/projects", 200) as unknown[]).map(value => projectSchema.parse(value).id)).toEqual([h.project.id, "legacy"]);
    await rename(moved, linked);
    expect((await h.api("GET", "/projects", 200) as unknown[]).map(value => projectSchema.parse(value).id)).toEqual([h.project.id]);
    expect(projectConversationResponseSchema.parse(await h.api("GET", "/projects/legacy/conversation", 200)).conversation.projectId).toBe(h.project.id);
    expect(projectSettingsResponseSchema.parse(await h.api("GET", "/projects/legacy/settings", 200)).settings.projectId).toBe(h.project.id);
    expect((await h.api("GET", `/sessions?projectId=${h.project.id}`, 200) as unknown[]).map(value => sessionInfoSchema.parse(value).projectId))
      .toEqual(["legacy"]);
    expect(await h.api("GET", "/sessions/legacy-session/events", 200)).toMatchObject([{ event: { text: "legacy history" } }]);
  } finally { await h.close(); }
}, testTimeout);

sandboxTest("preserves a conversation when an earlier legacy checkout becomes the canonical project", async () => {
  const h = await harness();
  try {
    const linked = join(h.dir, "older-checkout");
    await gitLine(h.root, "worktree", "add", "-b", "older", linked);
    const db = new Database(join(h.dataDir, "ygg.db"));
    try {
      db.run("INSERT INTO projects VALUES (?, ?, ?, ?)", ["older-id", "Older", linked, "2020-01-01T00:00:00.000Z"]);
    } finally { db.close(); }
    const moved = linked + "-unavailable";
    await rename(linked, moved);
    await h.restart();
    await h.select();
    const sent = await h.send("Keep this message during migration");
    await h.reply("Coordinator received Keep this message during migration");
    await rename(moved, linked);
    await h.restart();

    const history = await h.history();
    expect(history.conversation.projectId).toBe("older-id");
    expect(history.entries.find(entry => entry.id === sent.id)).toEqual({ ...sent, projectId: "older-id" });
    expect((await h.api("GET", "/projects", 200) as unknown[]).map(value => projectSchema.parse(value).id)).toEqual(["older-id"]);
    expect(projectSettingsResponseSchema.parse(await h.api("GET", `${h.base}/settings`, 200)).settings)
      .toMatchObject({ projectId: "older-id", coordinatorProfileId: "default:coord" });
  } finally { await h.close(); }
}, testTimeout);
