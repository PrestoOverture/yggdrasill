import { expect, test } from "bun:test";
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetSchema, runSchema, serverMessageSchema, type Preset, type Run } from "@ygg/protocol";
import { git, gitLine } from "../src/board/git.js";
import { createRequestHandler } from "../src/http/handler.js";
import { createSnapshotWorktree, createWorktree, finishWorkerWorktree } from "../src/orchestration/worktrees.js";
import { openStore, type Store } from "../src/store/index.js";
import { createWebSocketHub } from "../src/ws/hub.js";

const origin = "http://127.0.0.1:4317";
const token = "test-token";

function apiFor(store: Store) {
  const handle = createRequestHandler({ store, token, webRoot: "" });
  return async (method: string, path: string, body?: unknown): Promise<Response> => {
    const response = await handle(new Request(origin + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, Origin: origin, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { origin, upgrade: () => false });
    if (!response) throw new Error("Expected HTTP response");
    return response;
  };
}

const participant = { role: "participant", profileId: "default:claude", access: "rw", isolation: "none" } as const;
const lead = { ...participant, role: "lead" } as const;
const worker = { ...participant, role: "worker", profileId: "default:codex", isolation: "worktree" } as const;
const reader = { ...participant, access: "ro", isolation: "snapshot" } as const;
const codexReader = { ...reader, profileId: "default:codex" };
const synthesizer = { ...reader, role: "synthesizer" } as const;

const solo = { name: "Custom solo", topology: "solo", roles: [participant, participant] } satisfies Omit<Preset, "id">;
const leadWorkers = {
  name: "Custom lead–workers", topology: "lead_workers", roles: [lead, worker, worker],
} satisfies Omit<Preset, "id">;
const roundtable = {
  name: "Custom roundtable", topology: "roundtable", roles: [reader, codexReader, synthesizer], rounds: 5,
} satisfies Omit<Preset, "id">;

const invalidPresets = [
  ["solo without a participant", { ...solo, roles: [lead] }],
  ["lead–workers without a lead", { ...leadWorkers, roles: [worker] }],
  ["lead–workers with two leads", { ...leadWorkers, roles: [lead, lead, worker] }],
  ["lead–workers without a worker", { ...leadWorkers, roles: [lead] }],
  ["roundtable with one participant", { ...roundtable, roles: [reader, synthesizer] }],
  ["roundtable without a synthesizer", { ...roundtable, roles: [reader, codexReader] }],
  ["roundtable with two synthesizers", { ...roundtable, roles: [...roundtable.roles, synthesizer] }],
  ["roundtable without a round count", { ...roundtable, rounds: undefined }],
  ["roundtable with zero rounds", { ...roundtable, rounds: 0 }],
  ["roundtable with six rounds", { ...roundtable, rounds: 6 }],
  ["roundtable with fractional rounds", { ...roundtable, rounds: 1.5 }],
] as const;

test.each(invalidPresets)("preset creation rejects %s", async (_, input) => {
  const store = openStore(":memory:");
  try {
    const response = await apiFor(store)("POST", "/api/presets", input);
    expect(response.status).toBe(400);
    expect(store.listPresets()).toHaveLength(3);
  } finally {
    store.close();
  }
});

test("preset CRUD round-trips each topology and seeds default-profile built-ins in SQLite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-presets-"));
  const filename = join(dir, "store.db");
  let store = openStore(filename);
  try {
    const api = apiFor(store);
    const initial = await api("GET", "/api/presets");
    expect(initial.status).toBe(200);
    const builtIns = presetSchema.array().parse(await initial.json());
    expect(builtIns.map(({ id: _, ...preset }) => preset)).toEqual([
      { name: "Solo", topology: "solo", roles: [participant] },
      { name: "Claude leads, Codex works", topology: "lead_workers", roles: [lead, worker] },
      {
        name: "Roundtable: Claude + Codex, Claude synthesizes",
        topology: "roundtable", roles: [reader, codexReader, synthesizer], rounds: 2,
      },
    ]);

    const customs: Preset[] = [];
    for (const input of [solo, leadWorkers, roundtable]) {
      const response = await api("POST", "/api/presets", input);
      expect(response.status).toBe(201);
      const created = presetSchema.parse(await response.json());
      expect(created).toEqual({ ...input, id: expect.any(String) });
      customs.push(created);
    }
    expect(await (await api("GET", "/api/presets")).json()).toEqual([...builtIns, ...customs]);

    const endpoint = `/api/presets/${customs[2].id}`;
    expect((await api("PATCH", endpoint, { roles: [reader, synthesizer] })).status).toBe(400);
    expect((await api("PATCH", endpoint, { rounds: 6 })).status).toBe(400);
    expect((await api("PATCH", endpoint, { topology: "lead_workers" })).status).toBe(400);
    expect(await (await api("GET", "/api/presets")).json()).toEqual([...builtIns, ...customs]);

    const patch = await api("PATCH", endpoint, { name: "One-round discussion", rounds: 1 });
    expect(patch.status).toBe(200);
    const updated = { ...customs[2], name: "One-round discussion", rounds: 1 };
    expect(await patch.json()).toEqual(updated);

    const deleted = `/api/presets/${customs[1].id}`;
    expect((await api("DELETE", deleted)).status).toBe(204);
    expect((await api("DELETE", deleted)).status).toBe(404);
    store.close();
    store = openStore(filename);
    expect(await (await apiFor(store)("GET", "/api/presets")).json()).toEqual([...builtIns, customs[0], updated]);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("run listing reads stored runs and the hub publishes run frames", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-runs-"));
  const filename = join(dir, "store.db");
  let store = openStore(filename);
  try {
    const { project } = store.addProject(dir);
    const run: Run = {
      id: "run-id", projectId: project.id, presetId: store.listPresets()[0].id, topology: "solo",
      prompt: "Summarize", status: "running", sessionIds: ["session-id"], createdAt: new Date().toISOString(),
    };
    store.saveRun(run);
    const finished: Run = { ...run, status: "done", result: "Summary" };
    store.saveRun(finished);
    store.close();

    store = openStore(filename);
    const api = apiFor(store);
    const result = await api("GET", "/api/runs");
    expect(result.status).toBe(200);
    expect(runSchema.array().parse(await result.json())).toEqual([finished]);
    expect(store.listRuns()).toEqual([finished]);

    const frames: unknown[] = [];
    const hub = createWebSocketHub(store);
    hub.websocket.message({
      send: frame => frames.push(serverMessageSchema.parse(JSON.parse(frame))),
      close: () => { throw new Error("Unexpected WebSocket close"); },
    }, JSON.stringify({ type: "hello" }));
    hub.publishRun(finished);
    expect(frames.at(-1)).toEqual({ type: "run", run: finished });
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

async function repository() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-worktrees-")));
  const store = openStore(":memory:");
  const file = "shared file.txt";
  const close = async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  };

  async function commit(path: string, content: string) {
    await writeFile(join(path, file), content);
    await git(path, "add", "--", file);
    await git(path, "commit", "-m", content.trim());
    return gitLine(path, "rev-parse", "HEAD");
  }

  try {
    await git(root, "init", "--initial-branch=main", "--template=");
    await git(root, "config", "user.name", "Worktree Test");
    await git(root, "config", "user.email", "worktree@example.test");
    await git(root, "config", "commit.gpgsign", "false");
    const base = await commit(root, "base\n");
    store.addProject(root);
    return { root, file, commit, base, close, api: apiFor(store) };
  } catch (error) {
    await close();
    throw error;
  }
}

test("a worktree starts at project HEAD, merges into the current branch with two parents, and discards", async () => {
  const { root, file, commit, base, close, api } = await repository();
  try {
    const worktree = await createWorktree(root, "worker");
    const common = await gitLine(root, "rev-parse", "--path-format=absolute", "--git-common-dir");
    expect(worktree).toEqual({ id: "worker", path: join(common, "yggdrasill/worktrees/worker"), branch: "ygg/worker" });
    expect(await gitLine(worktree.path, "rev-parse", "HEAD")).toBe(base);
    expect(await gitLine(worktree.path, "branch", "--show-current")).toBe("ygg/worker");
    const change = await commit(worktree.path, "worker change\n");
    await git(root, "switch", "-c", "integration");

    const merge = await api("POST", "/api/worktrees/worker/merge");
    expect(merge.status).toBe(200);
    expect(await merge.json()).toEqual({ status: "merged" });
    expect(await gitLine(root, "branch", "--show-current")).toBe("integration");
    expect(await gitLine(root, "rev-parse", "main")).toBe(base);
    expect(await gitLine(root, "rev-list", "--parents", "-1", "HEAD")).toBe(
      `${await gitLine(root, "rev-parse", "HEAD")} ${base} ${change}`,
    );
    expect(await readFile(join(root, file), "utf8")).toBe("worker change\n");

    await writeFile(join(worktree.path, "scratch.txt"), "uncommitted work");
    expect((await api("POST", "/api/worktrees/worker/discard")).status).toBe(204);
    await expect(lstat(worktree.path)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await gitLine(root, "branch", "--list", "ygg/worker")).toBe("");
    expect(await git(root, "worktree", "list", "--porcelain")).not.toContain(worktree.path);
  } finally {
    await close();
  }
});

test("merge reports conflicting paths, aborts cleanly, and refuses a dirty main tree", async () => {
  const { root, file, commit, close, api } = await repository();
  try {
    const worktree = await createWorktree(root, "conflict");
    await commit(worktree.path, "worker change\n");
    const main = await commit(root, "main change\n");

    const endpoint = "/api/worktrees/conflict/merge";
    const merge = await api("POST", endpoint);
    expect(merge.status).toBe(409);
    expect(await merge.json()).toEqual({ status: "conflict", files: [file] });
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(main);
    expect(await git(root, "status", "--porcelain")).toBe("");
    await expect(gitLine(root, "rev-parse", "--verify", "MERGE_HEAD")).rejects.toThrow();
    expect(await readFile(join(root, file), "utf8")).toBe("main change\n");

    await writeFile(join(root, "scratch.txt"), "untracked work");
    const dirty = await api("POST", endpoint);
    expect(dirty.status).toBe(409);
    expect(await dirty.json()).toEqual({ error: "Main worktree is dirty" });
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(main);
    expect(await git(root, "status", "--porcelain")).toBe("?? scratch.txt\n");
    expect(await readFile(join(root, "scratch.txt"), "utf8")).toBe("untracked work");
  } finally {
    await close();
  }
});

test("merge returns nothing_to_merge for a clean branch with no worker commits", async () => {
  const { root, base, commit, close, api } = await repository();
  try {
    const worktreeBase = await commit(root, "new project base\n");
    const worktree = await createWorktree(root, "empty");
    // Reproduce a worktree created before the server saved the base in branch configuration.
    await git(root, "worktree", "add", "-b", "ygg/legacy-empty", "--", join(worktree.path, "..", "legacy-empty"), "HEAD");
    const endpoint = "/api/worktrees/empty/merge";

    const empty = await api("POST", endpoint);
    expect(empty.status).toBe(409);
    expect(await empty.json()).toEqual({ status: "nothing_to_merge" });
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(worktreeBase);

    await git(root, "switch", "-c", "older-target", base);
    const olderTarget = await api("POST", endpoint);
    expect(olderTarget.status).toBe(409);
    expect(await olderTarget.json()).toEqual({ status: "nothing_to_merge" });
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(base);
    expect(await gitLine(worktree.path, "rev-parse", "HEAD")).toBe(worktreeBase);

    const legacy = await api("POST", "/api/worktrees/legacy-empty/merge");
    expect(legacy.status).toBe(409);
    expect(await legacy.json()).toEqual({ status: "nothing_to_merge" });
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(base);
  } finally {
    await close();
  }
});

test("finishWorkerWorktree uses Yggdrasill fallback identity for that commit only when git config has none", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-worktree-fallback-")));
  const emptyHome = await realpath(await mkdtemp(join(tmpdir(), "ygg-empty-home-")));
  const previousHome = process.env.HOME;
  const previousXdg = process.env.XDG_CONFIG_HOME;
  try {
    await git(root, "init", "--initial-branch=main", "--template=");
    await writeFile(join(root, "greet.js"), "export const greet = () => 'hi';\n");
    await git(root, "add", "greet.js");
    await git(root, "-c", "user.name=Init", "-c", "user.email=init@example.test", "-c", "commit.gpgsign=false",
      "commit", "-m", "initial");
    const base = await gitLine(root, "rev-parse", "HEAD");

    const worktree = await createWorktree(root, "fallback-worker");
    await writeFile(join(worktree.path, "greet.js"), "export const greet = (name) => `hi ${name}`;\n");

    process.env.HOME = emptyHome;
    process.env.XDG_CONFIG_HOME = emptyHome;

    const diffStat = await finishWorkerWorktree(root, "fallback-worker", "Add name parameter\nSecond line ignored");
    expect(diffStat).toContain("1 file changed");
    expect(await gitLine(worktree.path, "log", "-1", "--format=%s", "ygg/fallback-worker"))
      .toBe("ygg worker fallback-worker: Add name parameter");
    expect(await gitLine(worktree.path, "log", "-1", "--format=%an <%ae> / %cn <%ce>", "ygg/fallback-worker"))
      .toBe("Yggdrasill <ygg@localhost> / Yggdrasill <ygg@localhost>");
    await expect(gitLine(worktree.path, "config", "--get", "user.name")).rejects.toThrow();
    await expect(gitLine(worktree.path, "config", "--get", "user.email")).rejects.toThrow();
    expect(await gitLine(root, "rev-parse", "HEAD")).toBe(base);
    expect(await git(root, "status", "--porcelain")).toBe("");
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    await rm(root, { recursive: true, force: true });
    await rm(emptyHome, { recursive: true, force: true });
  }
});

test("snapshot worktrees are detached at HEAD and removed on discard", async () => {
  const { root, base, close, api } = await repository();
  try {
    const snapshot = await createSnapshotWorktree(root, "snapshot");
    expect(snapshot.branch).toBeNull();
    expect(await gitLine(snapshot.path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("HEAD");
    expect(await gitLine(snapshot.path, "rev-parse", "HEAD")).toBe(base);
    expect(await gitLine(root, "branch", "--list", "ygg/snapshot")).toBe("");
    expect((await api("POST", "/api/worktrees/snapshot/merge")).status).toBe(409);
    expect((await api("POST", "/api/worktrees/snapshot/discard")).status).toBe(204);
    await expect(lstat(snapshot.path)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await git(root, "worktree", "list", "--porcelain")).not.toContain(snapshot.path);
  } finally {
    await close();
  }
});
