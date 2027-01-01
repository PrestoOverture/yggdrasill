import { expect, test } from "bun:test";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { taskActivitySignalSchema, workItemDetailResponseSchema, type TaskActivitySignal } from "@ygg/protocol";
import { git, gitFields, gitLine } from "../src/board/git.js";
import { createCoordinatorSteps } from "../src/m8/coordinator-steps.js";
import { openTaskWorktree } from "../src/m8/task-git.js";
import { harness, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

/** A Task whose worker does only what the test writes. */
async function watchedTask(h: Harness) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify([{ name: "create_task",
    args: { title: "Task to watch", brief: "activity steps", profileId: "default:codex" } }])}`);
  const item = await until("the worker", () => {
    const task = h.store.m8.tasks.list(h.project.id)[0]?.item;
    return task?.worktreeId && task.sessionId ? task : undefined;
  });
  const checkout = (await openTaskWorktree(h.project, item)).path;
  let steps = 0;
  return {
    item, checkout,
    async step(next: object | "end") {
      const file = `${h.project.path}.step-${++steps}`;
      await writeFile(`${file}.part`, JSON.stringify(next));
      await rename(`${file}.part`, file);
    },
    detail: async () => workItemDetailResponseSchema.parse(await h.api("GET", `/projects/${h.project.id}/tasks/${item.id}`, 200)),
  };
}

const signals = (h: Harness) => h.received.flatMap(text => {
  const parsed = taskActivitySignalSchema.safeParse(JSON.parse(text));
  return parsed.success ? [JSON.parse(text) as TaskActivitySignal] : [];
});

sandboxTest("a silent worker's Task says what it finished last and how many files changed, and shows them", async () => {
  const h = await harness();
  try {
    await h.listen();
    const { step, checkout, detail, item } = await watchedTask(h);
    await step({ sessionUpdate: "tool_call", toolCallId: "write", kind: "edit", status: "in_progress", title: "SECRET" });
    await writeFile(join(checkout, "tracked.txt"), "edited\n");
    await writeFile(join(checkout, "one.txt"), "one\n");
    await writeFile(join(checkout, "two words.txt"), "two\n");
    await writeFile(join(checkout, "three.txt"), "three\n");
    await step({ sessionUpdate: "tool_call_update", toolCallId: "write", status: "completed" });
    const silent = await until("the count", () => signals(h).findLast(signal => signal.changedFiles === 4));
    expect(silent).toMatchObject({ activity: "thinking", lastStep: { kind: "edit" } });
    expect(Date.parse(silent.lastStep!.at)).toBeGreaterThan(Date.now() - 60_000);
    expect(gitFields(await git(checkout, "status", "--porcelain=v1", "-z", "--untracked-files=all"))).toHaveLength(4);
    expect(JSON.stringify(signals(h))).not.toContain("SECRET");

    await rm(join(checkout, "three.txt"));
    const index = await gitLine(checkout, "rev-parse", "--path-format=absolute", "--git-path", "index");
    const before = [await readFile(index), (await stat(index)).mtimeMs];
    const running = await detail();
    expect(running.unfinished).toBeTrue();
    for (const file of ["tracked.txt", "one.txt", "two words.txt"]) expect(running.diff).toContain(`b/${file}`);
    expect(running.diff).toContain("+edited");
    expect(running.diff).not.toContain("three.txt");
    await rm(join(checkout, "tracked.txt"));
    expect((await detail()).diff).toContain("deleted file mode");
    expect([await readFile(index), (await stat(index)).mtimeMs]).toEqual(before);
    await writeFile(join(checkout, "tracked.txt"), "edited\n");

    await step("end");
    await until("the candidate", () => h.store.m8.tasks.get(h.project.id, item.id)!.item.candidateSha);
    const finished = await detail();
    expect(finished).not.toHaveProperty("unfinished");
    expect(finished.diff).toContain("b/one.txt");
  } finally { await h.close(); }
});

test("the coordinator's last step comes from the server's tools, or from a look with the agent's own", () => {
  let time = 0;
  const steps = createCoordinatorSteps(() => new Date(++time * 1000).toISOString());
  steps.start("s");
  expect(steps.activity("s")).toEqual({ kind: "thinking", turnStartedAt: new Date(1000).toISOString() });
  const call = (toolCallId: string, toolKind: string, status: "in_progress" | "completed", title = "secret") =>
    steps.toolCall("s", { kind: "tool_call", toolCallId, toolKind, status, title });
  call("1", "read", "in_progress");
  expect(steps.activity("s")).toMatchObject({ kind: "tool", toolKind: "read" });
  call("1", "read", "completed");
  expect(steps.activity("s")).toMatchObject({ kind: "thinking", lastStep: { kind: "looked" } });
  // A server tool that an agent reports as a command stays what the server says it was.
  call("2", "execute", "in_progress");
  expect(steps.served("s", "upsert_feature")).toBeTrue();
  call("2", "execute", "completed");
  expect(steps.activity("s")).toMatchObject({ kind: "thinking", lastStep: { kind: "board" } });
  call("3", "execute", "completed", "mcp__yggdrasill_ab__create_task");
  expect(steps.activity("s")).toMatchObject({ lastStep: { kind: "board" } });
  expect(steps.served("s", "set_commit_message")).toBeFalse();
  expect(JSON.stringify(steps.activity("s"))).not.toContain("secret");
  steps.start("s");
  expect(steps.activity("s")).not.toHaveProperty("lastStep");
});
