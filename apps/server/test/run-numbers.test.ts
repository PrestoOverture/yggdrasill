import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compileBoardScene, type Board, type BoardRun, type ConversationEntry, type TestResult, type WorkItem,
} from "@ygg/protocol";
import { git } from "../src/board/git.js";
import { createBoardView } from "../src/board/view.js";
import { openStore } from "../src/store/index.js";
import type { TaskRecord } from "../src/store/m8.js";

const passed = (file: string, name: string): TestResult => ({ file, name, status: "passed" });

test("the numbers of a run add up: what no feature holds and what has no file is not linked", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-numbers-")));
  try {
    await git(root, "init", "-q", "-b", "main");
    await mkdir(join(root, "test"));
    await writeFile(join(root, "test/a.test.ts"), "test('one', () => {});\n");
    await git(root, "add", "--all");
    await git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false",
      "commit", "-qm", "fixture");
    const commit = (await git(root, "rev-parse", "HEAD")).trim();
    const sample = (id: string, test: object) => ({ id, text: id, layer: "inference" as const, ...test });
    const board: Board = {
      version: 1, rev: 1, features: [
        { id: "shown", title: "Shown", paths: [], behaviours: [], samples: [
          sample("bound", { test: { file: "test/a.test.ts", name: "one" } }),
          // The same test again, which still counts once.
          sample("group", { covers: { file: "test/b.test.ts" } }),
          sample("again", { test: { file: "test/a.test.ts", name: "one" } }),
        ] },
        { id: "later", title: "Later", paths: [], behaviours: [], scope: { state: "deferred" }, samples: [
          sample("put-off", { test: { file: "test/a.test.ts", name: "deferred" } }),
        ] },
      ],
    };
    const run: BoardRun = {
      id: "run", commit, dirty: false, startedAt: "2027-01-02T00:00:00.000Z", exitCode: 1,
      results: [passed("test/a.test.ts", "one"), passed("test/a.test.ts", "deferred"), passed("test/a.test.ts", "loose"),
        passed("test/b.test.ts", "grouped[1]"), { ...passed("test/b.test.ts", "grouped[2]"), status: "skipped" }],
      unlocatedResults: [{ name: "nowhere", files: [], status: "failed" }],
    };
    const view = await createBoardView(root, board, { runs: [run] }, new Map());
    expect(view.lastRun).toMatchObject({ resultCount: 6, counts: { passed: 4, failed: 1, skipped: 1 }, unlinkedCount: 2 });
    expect(compileBoardScene(view).hud.lastRun).toMatchObject({ counts: { passed: 4, failed: 1, skipped: 1 }, unlinkedCount: 2 });
    expect((await createBoardView(root, board, { runs: [] }, new Map())).lastRun).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a project's waiting number counts the Tasks without a card that the open project lists", () => {
  const store = openStore(":memory:");
  try {
    const { project } = store.addProject("/repository");
    let number = 0;
    const task = (id: string, state: string, extra: object = {}) => {
      const item = { id, number: ++number, state, ...extra } as unknown as WorkItem;
      store.m8.tasks.set(project.id, id, { item } as TaskRecord);
    };
    const card = (id: string, extra: object) => store.m8.entries.set(project.id, id, {
      id, projectId: project.id, seq: ++number, createdAt: "2027-01-02T00:00:00.000Z", kind: "card",
      card: { kind: "question", sessionId: "s", text: "?", resolution: null, ...extra },
    } as ConversationEntry);
    const count = () => store.m8.waiting(project.id).tasks;
    const wait = (reason: string, owner: string, blocker?: object) => ({ wait: { reason, owner: { kind: owner }, ...(blocker && { blocker }) } });

    // Not the person's: the coordinator's, a dependency, work under way, Ready and done.
    task("handled", "failed", { coordinatorHandles: true });
    task("depends", "waiting", wait("dependency", "work_item"));
    task("working", "working");
    task("reviewing", "reviewing");
    task("ready", "ready");
    task("done", "landed");
    expect(count()).toBe(0);

    task("failed", "failed");
    task("interrupted", "interrupted");
    task("blocked", "waiting", wait("dependency", "coordinator", { kind: "conflict" }));
    task("owned", "waiting", wait("dependency", "user"));
    expect(count()).toBe(4);
    task("asking", "waiting", wait("input", "user"));
    task("review-a", "reviewing", { blockedBy: { kind: "coordinator_approval", cardId: "shared" } });
    task("review-b", "reviewing", { blockedBy: { kind: "coordinator_approval", cardId: "shared" } });
    expect(count()).toBe(7);

    // Its own card stands for a Task. One shared card stands for one of the reviews that wait on it.
    card("question", { workItemId: "asking" });
    card("shared", {});
    expect(count()).toBe(5);
    expect(store.m8.waiting(project.id)).toEqual({ approvals: 0, questions: 2, ready: 1, tasks: 5 });
    card("question", { workItemId: "asking", resolution: { status: "cancelled", resolvedAt: "2027-01-02T00:00:00.000Z" } });
    expect(count()).toBe(6);
  } finally {
    store.close();
  }
});
