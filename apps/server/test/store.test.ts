import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store/index.js";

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
