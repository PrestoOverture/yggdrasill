import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store/index.js";
import type { TaskRecord } from "../src/store/m8.js";

test("event sequence is global, strictly increasing, and persisted across reopen", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ygg-store-"));
  try {
    const filename = join(folder, "ygg.db");
    const store = openStore(filename);
    const [first, second] = (() => {
      try {
        return [
          store.appendEvent("first-session", { kind: "status", status: "idle" }),
          store.appendEvent("second-session", { kind: "user_message", text: "Hello" }),
        ];
      } finally {
        store.close();
      }
    })();

    expect(first.seq).toBeGreaterThan(0);
    expect(second.seq).toBeGreaterThan(first.seq);

    const reopened = openStore(filename);
    try {
      const third = reopened.appendEvent("first-session", { kind: "turn_end", stopReason: "end_turn" });
      expect(third.seq).toBeGreaterThan(second.seq);
      expect(reopened.replayEvents()).toEqual([first, second, third]);
      expect(reopened.replayEvents(first.seq)).toEqual([second, third]);
      expect(reopened.replayEvents(0, "first-session")).toEqual([first, third]);
    } finally {
      reopened.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a project registered while Ask was the default keeps it, and a new one starts Autonomous", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ygg-store-"));
  const filename = join(folder, "ygg.db");
  const withStore = <T>(use: (store: ReturnType<typeof openStore>) => T) => {
    const store = openStore(filename);
    try { return use(store); } finally { store.close(); }
  };
  const autonomy = (id: string) => withStore(store => store.m8.project(id).settings.workerAutonomy);
  try {
    // No settings were ever saved for this project, so only its age tells what it was registered with.
    const old = withStore(store => store.addProject(join(folder, "old")).project.id);
    const db = new Database(filename);
    db.run("DELETE FROM m8_projects WHERE id = 'worker-autonomy-default'");
    db.close();
    expect(autonomy(old)).toBe("ask");
    const added = withStore(store => store.addProject(join(folder, "new")).project.id);
    expect(autonomy(added)).toBe("autonomous");
    expect(autonomy(old)).toBe("ask");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a Task that became Ready under an earlier version tells clients since when", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-ready-"));
  try {
    const filename = join(dir, "ygg.db");
    const ready = "2026-12-20T10:00:00.000Z";
    const old = openStore(filename);
    const save = (id: string, state: string, readyAt?: string) =>
      old.m8.tasks.set("project", id, { item: { id, state }, readyAt } as unknown as TaskRecord);
    save("ready", "ready", ready);
    save("unknown", "ready");
    save("landing", "landing", ready);
    old.close();
    const store = openStore(filename);
    expect(store.m8.tasks.list("project").map(({ item }) => item.readyAt)).toEqual([ready, undefined, undefined]);
    expect(store.m8.waiting("project")).toEqual({ approvals: 0, questions: 0, ready: 2, tasks: 0 });
    store.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a Ready Task whose Merge click is remembered does not wait for the person", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ygg-remembered-"));
  try {
    const store = openStore(join(dir, "ygg.db"));
    const save = (id: string, pendingMerge?: object) => store.m8.tasks.set("project", id,
      { item: { id, state: "ready", ...(pendingMerge && { pendingMerge }) } } as unknown as TaskRecord);
    save("waits");
    save("clicked", { requestedAt: "2026-12-26T10:00:00.000Z" });
    expect(store.m8.waiting("project").ready).toBe(1);
    save("clicked");
    expect(store.m8.waiting("project").ready).toBe(2);
    store.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
