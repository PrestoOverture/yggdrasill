import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { boardSceneSchema, boardSyncIntentSchema, workItemListResponseSchema, workItemSchema } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { boardSceneCounters } from "../src/board/scene-cache.js";
import { BRANCH_LOOK_MS, movingBranch, watchBranches } from "../src/board/watch.js";
import { updateBoard } from "../src/board/write.js";
import { startServer } from "../src/index.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";
import { createWebSocketHub } from "../src/ws/hub.js";
import { FakePackageEngine } from "./fixtures/fake-package-engine.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const testTimeout = 30_000;
const boardFile = ".yggdrasill/board.json";
const person = ["-c", "user.name=Person", "-c", "user.email=person@example.test", "-c", "commit.gpgsign=false"];
const board = (rev: number, title = "One") => JSON.stringify({
  version: 1, rev, branches: [{ id: "main", name: "Main" }],
  features: [{ id: "one", title, branchId: "main", place: 0, paths: ["one.txt"], behaviours: [], samples: [] }],
});

async function until<T>(name: string, read: () => T | undefined | Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(10);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

async function repository({ refFormat, linked }: { refFormat?: string; linked?: boolean } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-branch-")));
  const main = join(dir, "project");
  const root = linked ? join(dir, "linked") : main;
  await mkdir(main);
  await gitLine(main, "init", "--quiet", "--template=", "--initial-branch=main", ...(refFormat ? [`--ref-format=${refFormat}`] : []));
  const git = (...args: string[]) => gitLine(root, ...person, ...args);
  async function commit(files: Record<string, string>, at = root) {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(dirname(join(at, file)), { recursive: true });
      await writeFile(join(at, file), text);
    }
    await gitLine(at, "add", "-A");
    await gitLine(at, ...person, "commit", "--quiet", "--allow-empty", "-m", "Change");
    return gitLine(at, "rev-parse", "HEAD");
  }
  await commit({ [boardFile]: board(1), "one.txt": "one\n" }, main);
  if (linked) await gitLine(main, "worktree", "add", "--quiet", "-b", "side", root);
  return { dir, main, root, git, commit, close: () => rm(dir, { recursive: true, force: true }) };
}
type Repository = Awaited<ReturnType<typeof repository>>;

/** The watch on one repository, with clients that only collect Board notices. Every look is a direct call. */
async function watched(repo: Repository, run: (h: ReturnType<typeof watch>) => Promise<void>) {
  const h = watch(repo);
  try {
    await run(h);
  } finally {
    await h.branches.stop();
    h.store.close();
    await repo.close();
  }
}
function watch({ root, main }: Repository) {
  const store = openStore(":memory:");
  const { project } = store.addProject(root, join(main, ".git"));
  let connecting: Promise<void> | undefined;
  const hub = createWebSocketHub(store, () => { connecting = branches.connect(); });
  const branches = watchBranches({ projects: store.listProjects, connected: hub.connected, publish: hub.publishBoard, intervalMs: 0 });
  const notices: number[] = [];
  return {
    store, branches, notices,
    async connect() {
      const peer = {
        send(frame: string) {
          const message = JSON.parse(frame);
          if (message.type !== "board") return;
          expect(message.projectId).toBe(project.id);
          notices.push(message.rev);
        },
        close() { throw new Error("Unexpected close"); },
      };
      hub.websocket.message(peer, JSON.stringify({ type: "hello" }));
      await connecting;
      return () => hub.websocket.close(peer);
    },
    /** The Board revisions announced by the next few looks. */
    async look() {
      notices.length = 0;
      for (let i = 0; i < 3; i++) await branches.look();
      return [...notices];
    },
  };
}

/** Runs an action with a `git` on the PATH that records each call. */
async function gitCalls(dir: string, action: () => Promise<unknown>) {
  const bin = join(dir, "bin");
  const log = join(bin, "calls");
  await mkdir(bin, { recursive: true });
  await writeFile(log, "");
  await writeFile(join(bin, "git"), `#!/bin/sh\necho "$*" >> '${log}'\nexec '${Bun.which("git")}' "$@"\n`);
  await chmod(join(bin, "git"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try { await action(); } finally { process.env.PATH = path; }
  return (await readFile(log, "utf8")).split("\n").filter(Boolean);
}

test.each<[string, Parameters<typeof repository>[0]]>([
  ["a checkout", {}], ["a linked worktree", { linked: true }],
  ["a reftable repository", { refFormat: "reftable" }], ["a linked worktree of a reftable repository", { refFormat: "reftable", linked: true }],
])("a commit, a branch switch and a Board commit made outside the app are each announced once in %s", async (_, options) => {
  const repo = await repository(options);
  await watched(repo, async h => {
    await h.connect();
    expect(await h.look()).toEqual([]);
    await repo.commit({ "one.txt": "two\n" });
    expect(await h.look()).toEqual([1]);
    await repo.git("switch", "--quiet", "-c", "feature");
    expect(await h.look()).toEqual([1]);
    await repo.commit({ [boardFile]: board(7, "Renamed") });
    expect(await h.look()).toEqual([7]);
    await repo.git("switch", "--quiet", options?.linked ? "side" : "main");
    expect(await h.look()).toEqual([1]);
    await repo.git("switch", "--quiet", "--detach");
    expect(await h.look()).toEqual([1]);
    await repo.commit({ "one.txt": "three\n" });
    expect(await h.look()).toEqual([1]);
  });
}, testTimeout);

test("packed refs count as no change, and a commit on a packed branch as one", async () => {
  const repo = await repository();
  await watched(repo, async h => {
    await h.connect();
    await repo.git("pack-refs", "--all");
    expect(await Bun.file(join(repo.root, ".git/refs/heads/main")).exists()).toBeFalse();
    expect(await h.look()).toEqual([]);
    await repo.commit({ "one.txt": "two\n" });
    expect(await h.look()).toEqual([1]);
    await repo.git("pack-refs", "--all");
    // The tip moves in packed-refs alone.
    const parent = await repo.git("rev-parse", "HEAD^");
    const packed = join(repo.root, ".git/packed-refs");
    await writeFile(packed, (await readFile(packed, "utf8")).replace(await repo.git("rev-parse", "HEAD"), parent));
    expect(await h.look()).toEqual([1]);
  });
}, testTimeout);

test("no Git process runs while nothing changes, and nothing is looked at without a client", async () => {
  const repo = await repository();
  await watched(repo, async h => {
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);
    const disconnect = await h.connect();
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);
    // Commits on other branches and edits in the checkout are not looked at.
    await repo.git("branch", "other");
    await writeFile(join(repo.root, "one.txt"), "edited\n");
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);

    disconnect();
    await repo.commit({ "one.txt": "two\n" });
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);
    // The page that connects loads the scene itself.
    await h.connect();
    expect(await h.look()).toEqual([]);
    await repo.commit({ "one.txt": "three\n" });
    expect(await h.look()).toEqual([1]);
  });
}, testTimeout);

test("a folder that goes away is skipped, and a commit made meanwhile is announced when it is back", async () => {
  const repo = await repository();
  await watched(repo, async h => {
    const gone = join(repo.dir, "gone");
    await rename(repo.root, gone);
    await h.connect();
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);
    await rename(gone, repo.root);
    expect(await h.look()).toEqual([]);
    await rename(repo.root, gone);
    expect(await h.look()).toEqual([]);
    await repo.commit({ "one.txt": "two\n" }, gone);
    await rename(gone, repo.root);
    expect(await h.look()).toEqual([1]);

    // Not a repository any more: Git is asked once, not on every look.
    const broken = await repository();
    await h.store.addProject(broken.root);
    await rm(join(broken.root, ".git"), { recursive: true });
    await writeFile(join(broken.root, ".git"), "gitdir: /nowhere\n");
    await h.look();
    expect(await gitCalls(repo.dir, () => h.look())).toEqual([]);
    await broken.close();
  });
}, testTimeout);

test("the app's own move is not announced a second time, but going back to its commit later is", async () => {
  const repo = await repository();
  await watched(repo, async h => {
    const before = await repo.git("rev-parse", "HEAD");
    const own = await repo.commit({ "one.txt": "own\n" });
    await repo.git("reset", "--quiet", "--hard", before);
    await h.connect();
    await movingBranch(repo.root, before, own, async () => {
      expect(await h.look()).toEqual([]);
      await repo.git("reset", "--quiet", "--hard", own);
      expect(await h.look()).toEqual([]);
    });
    expect(await h.look()).toEqual([]);
    await repo.commit({ "one.txt": "person\n" });
    expect(await h.look()).toEqual([1]);
    await repo.git("reset", "--quiet", "--hard", own);
    expect(await h.look()).toEqual([1]);

    // A refused move leaves nothing behind.
    await repo.git("reset", "--quiet", "--hard", before);
    expect(await h.look()).toEqual([1]);
    await expect(movingBranch(repo.root, before, own, async () => { throw new Error("refused"); })).rejects.toThrow("refused");
    await repo.git("reset", "--quiet", "--hard", own);
    expect(await h.look()).toEqual([1]);
  });
}, testTimeout);

/** The whole server in this process, with a page that loads the scene after each Board notice. */
async function served(repo: Repository, branchLookMs: number, prepare: (store: ReturnType<typeof openStore>, projectId: string) => Promise<void> | void = () => {}) {
  const dataDir = join(repo.dir, "data");
  const home = join(repo.dir, "home");
  await Promise.all([mkdir(dataDir), mkdir(home)]);
  const store = openStore(join(dataDir, "ygg.db"));
  const { project } = store.addProject(repo.root, join(repo.main, ".git"));
  await prepare(store, project.id);
  const running = startServer({
    store, dataDir, port: 0, branchLookMs, directoryPicker: null, agentEnvironment: { ...testAgentEnvironment, HOME: home },
    containerEngine: new FakePackageEngine(), m8Timings: { tickMs: 0 },
  });
  const { origin } = running.server.url;
  async function api(method: string, path: string, status: number, body?: unknown) {
    const response = await fetch(`${origin}/api/projects/${project.id}${path}`, {
      method, headers: { Authorization: `Bearer ${running.token}`, Origin: origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    if (response.status !== status) throw new Error(`${method} ${path} returned ${response.status}: ${JSON.stringify(data)}`);
    return data;
  }
  const scene = async () => boardSceneSchema.parse(await api("GET", "/board/scene", 200));
  const loads: ReturnType<typeof scene>[] = [];
  const url = new URL("/ws", running.server.url);
  url.protocol = "ws:";
  url.searchParams.set("token", running.token);
  const socket = new WebSocket(url);
  const connected = new Promise<void>(resolve => socket.addEventListener("message", ({ data }) => {
    const { type } = JSON.parse(String(data));
    if (type === "snapshot") resolve();
    if (type === "board") loads.push(scene());
  }));
  socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello" })));
  await connected;
  await running.branches.look();
  await running.branches.look();
  return {
    api, scene, loads, look: running.branches.look,
    /** Looks all the time while the app works, also between the move of the branch and the app's own notice. */
    async lookWhile(action: () => Promise<unknown>) {
      let done = false;
      const work = action().finally(() => { done = true; });
      while (!done) {
        await running.branches.look();
        await Bun.sleep(1);
      }
      await work;
      await until("the app's own notice", () => loads.length || undefined);
      await running.branches.look();
      await running.branches.look();
      await Promise.all(loads);
    },
    async close() {
      socket.close();
      await running.server.stop(true);
      store.close();
      await repo.close();
    },
  };
}

test("the server looks by itself, often enough to show a commit within three seconds", async () => {
  expect(BRANCH_LOOK_MS).toBeLessThan(2500);
  const repo = await repository();
  const h = await served(repo, 20);
  try {
    const head = await repo.commit({ [boardFile]: board(2, "Renamed") });
    const [scene] = await Promise.all(await until("a notice", () => h.loads.length ? h.loads : undefined));
    expect(scene.hud.head).toBe(head);
    expect(scene.map.features[0].name).toBe("Renamed");
  } finally { await h.close(); }
}, testTimeout);

test("publishing the Board costs one scene compile, however often the server looks", async () => {
  const repo = await repository();
  const h = await served(repo, 0);
  try {
    await updateBoard(repo.root, 1, board => { board.trunk = "Local"; });
    const { hud } = await h.scene();
    const intent = boardSyncIntentSchema.array().parse(hud.boardSyncIntents).find(({ code }) => code === "commit_board")!;
    const compiled = boardSceneCounters.base;
    await h.lookWhile(() => h.api("POST", "/board/commit", 200, intent.params));
    expect(h.loads).toHaveLength(1);
    expect(boardSceneCounters.base).toBe(compiled + 1);
    expect((await h.loads[0]).hud).toMatchObject({ head: await repo.git("rev-parse", "HEAD"), boardSync: { state: "in_sync" } });
  } finally { await h.close(); }
}, testTimeout);

test("a Merge costs one scene compile, however often the server looks", async () => {
  const repo = await repository();
  const id = randomUUID();
  const baseSha = await repo.git("rev-parse", "HEAD");
  const worker = await createTaskWorktree(repo.root, id, baseSha);
  const tipSha = await repo.commit({ "two.txt": "two\n" }, worker.path);
  const h = await served(repo, 0, (store, projectId) => {
    store.m8.saveProject(store.m8.project(projectId));
    const at = new Date().toISOString();
    // A finished and approved Task. The server builds its candidate without any agent.
    store.m8.tasks.set(projectId, id, {
      chainId: randomUUID(), started: true, workerFinished: true, approval: { tipSha, summary: "Done" },
      item: workItemSchema.parse({
        id, projectId, number: 1, title: "Add two", brief: "Add two", profileId: "default:codex", branch: `ygg/${id}`, targetBranch: "main",
        featureIds: [], dependsOn: [], overlappingWorkItemIds: [], createdAt: at, updatedAt: at, state: "working", worktreeId: id, baseSha, tipSha,
      }),
    });
  });
  const task = async (state: string) => until(`the Task to be ${state}`, async () => {
    const [item] = workItemListResponseSchema.parse(await h.api("GET", "/tasks", 200)).workItems;
    return item.state === state ? item : undefined;
  });
  try {
    const { candidateSha } = await task("ready");
    const compiled = boardSceneCounters.base;
    expect(h.loads).toHaveLength(0);
    await h.lookWhile(async () => {
      await h.api("POST", `/tasks/${id}/land`, 202, { candidateSha, confirmChecksUnavailable: true });
      await task("landed");
    });
    expect(h.loads).toHaveLength(1);
    expect(boardSceneCounters.base).toBe(compiled + 1);
    expect((await h.loads[0]).hud.head).toBe(candidateSha!);
    expect(await repo.git("rev-parse", "HEAD")).toBe(candidateSha!);
  } finally { await h.close(); }
}, testTimeout);
