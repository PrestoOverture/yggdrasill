import { expect, setSystemTime, test } from "bun:test";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { m8ServerUpdateSchema, taskActivitySignalSchema, type TaskActivity, type TaskActivitySignal } from "@ygg/protocol";
import { createTaskActivity } from "../src/m8/task-activity.js";
import { harness, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const secret = "SECRET-CONTENT";
const tool = (toolCallId: string, kind: string, status = "in_progress") => ({
  sessionUpdate: "tool_call", toolCallId, kind, status, title: `${secret} command`,
  locations: [{ path: `/${secret}/path.ts` }], rawInput: { command: secret },
  content: [{ type: "content", content: { type: "text", text: secret } }],
});
const done = (toolCallId: string) => ({ sessionUpdate: "tool_call_update", toolCallId, status: "completed" });

async function worker(h: Harness) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify([{ name: "create_task",
    args: { title: "Task to watch", brief: "activity steps", profileId: "default:codex" } }])}`);
  const root = h.project.path;
  let steps = 0;
  return {
    /** The next thing the worker does. */
    async step(next: object | "end" | "fail") {
      const file = `${root}.step-${++steps}`;
      await writeFile(`${file}.part`, JSON.stringify(next));
      await rename(`${file}.part`, file);
    },
  };
}

/** Every activity message the client got, as the server sent it. */
const signals = (h: Harness) => h.received.flatMap(text => {
  const parsed = taskActivitySignalSchema.safeParse(JSON.parse(text));
  return parsed.success ? [JSON.parse(text) as TaskActivitySignal] : [];
});
const reached = (h: Harness, activity: TaskActivity | null, after = 0) =>
  until(`activity ${activity}`, () => signals(h).slice(after).some(signal => signal.activity === activity) || undefined);

sandboxTest("a Task says what kind of thing its worker does, without any content, until the turn ends", async () => {
  const h = await harness();
  try {
    await h.listen();
    const { step } = await worker(h);
    await reached(h, "thinking");
    await step(tool("1", "execute"));
    await reached(h, "execute");
    await step(done("1"));
    await until("thinking again", () => signals(h).at(-1)?.activity === "thinking" || undefined);
    await step(tool("2", "edit"));
    await reached(h, "edit");
    await step({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: secret } });
    await until("thinking after the reply", () => signals(h).at(-1)?.activity === "thinking" || undefined);
    await step(tool("3", "no such kind" as string));
    const [task] = h.store.m8.tasks.list(h.project.id);
    await step("end");
    await reached(h, null);

    const sent = signals(h);
    expect(sent.at(-1)).toEqual({ type: "m8_task_activity", projectId: h.project.id, workItemId: task.item.id, activity: null });
    for (const signal of sent) {
      expect(["activity", "changedFiles", "lastSignAt", "lastStep", "projectId", "turnStartedAt", "type", "workItemId"])
        .toEqual(expect.arrayContaining(Object.keys(signal)));
    }
    expect(JSON.stringify(sent)).not.toContain(secret);
    // Older pages don't know the message, and it writes nothing: no revision, nothing on the Task.
    expect(m8ServerUpdateSchema.safeParse(sent[0]).success).toBeFalse();
    const saved = await h.api("GET", `/projects/${h.project.id}/tasks`, 200);
    expect(saved.workItems[0]).not.toHaveProperty("activity");
  } finally { await h.close(); }
});

sandboxTest("the activity reaches a page that connects during the turn and ends after a failure, a stop and a restart", async () => {
  const h = await harness();
  try {
    const { step } = await worker(h);
    await until("the worker", () => h.store.m8.tasks.list(h.project.id)[0]?.item.sessionId);
    await step(tool("1", "search"));
    await until("the tool call", () => h.store.replayEvents(0, h.store.m8.tasks.list(h.project.id)[0].item.sessionId!)
      .some(({ event }) => event.kind === "tool_call") || undefined);
    await h.listen();
    await reached(h, "search");

    await step("fail");
    await reached(h, null);
    const [{ item }] = h.store.m8.tasks.list(h.project.id);
    await until("the failure", () => h.store.m8.tasks.get(h.project.id, item.id)!.item.state === "failed" || undefined);

    // A new connection hears of nothing once the turn is over.
    const before = signals(h).length;
    await h.listen();
    expect(signals(h)).toHaveLength(before);

    // A stopped turn ends it too.
    await h.send(`M8 ${JSON.stringify([{ name: "create_task",
      args: { title: "Task to stop", brief: "hold", profileId: "default:codex" } }])}`);
    await reached(h, "thinking", before);
    const stopped = h.store.m8.tasks.list(h.project.id).find(record => record.item.number === 2)!.item;
    const working = signals(h).length;
    await h.api("POST", `/projects/${h.project.id}/tasks/${stopped.id}/cancel`, 200);
    await reached(h, null, working);

    // After a restart there is none to hear of, also for a turn that the restart cut off.
    await h.send(`M8 ${JSON.stringify([{ name: "create_task",
      args: { title: "Task cut off", brief: "hold", profileId: "default:codex" } }])}`);
    await reached(h, "thinking", signals(h).length);
    await h.restart();
    const restarted = signals(h).length;
    await h.listen();
    await h.api("GET", `/projects/${h.project.id}/tasks`, 200);
    expect(signals(h)).toHaveLength(restarted);
  } finally { await h.close(); }
});

test("quick changes are sent at most once per interval, with the latest kind, and the end at once", async () => {
  const sent: (TaskActivity | null)[] = [];
  const activity = createTaskActivity(signal => sent.push(signal.activity), { intervalMs: 40 });
  const call = (toolCallId: string, toolKind: string, status: "in_progress" | "completed" = "in_progress") =>
    activity.event("p", "t", { kind: "tool_call", toolCallId, toolKind, status, title: secret });
  call("early", "read");
  expect(sent).toEqual([]);
  activity.event("p", "t", { kind: "user_message", text: secret });
  for (let i = 0; i < 20; i++) call(`${i}`, "read");
  call("edit", "edit");
  expect(sent).toEqual(["thinking"]);
  await Bun.sleep(80);
  expect(sent).toEqual(["thinking", "edit"]);
  // The same kind again is no change.
  call("more", "edit");
  await Bun.sleep(80);
  expect(sent).toHaveLength(2);
  // After a quiet time a change goes out at once. The next one waits, and the end of the turn drops it.
  call("run", "execute");
  call("look", "search");
  expect(sent).toEqual(["thinking", "edit", "execute"]);
  activity.event("p", "t", { kind: "turn_end", stopReason: "end_turn" });
  expect(sent).toEqual(["thinking", "edit", "execute", null]);
  // Background work after the turn shows nothing, and no late update follows.
  call("background", "execute");
  await Bun.sleep(80);
  expect(sent).toEqual(["thinking", "edit", "execute", null]);
});

test("thoughts and text move the time of the last sign, by themselves at most once in five seconds", () => {
  const sent: TaskActivitySignal[] = [];
  const activity = createTaskActivity(signal => sent.push(signal), { intervalMs: 0 });
  const start = Date.parse("2027-01-02T10:00:00.000Z");
  const at = (seconds: number) => setSystemTime(new Date(start + seconds * 1000));
  const send = (event: Parameters<typeof activity.event>[2]) => activity.event("p", "t", event);
  const thought = () => send({ kind: "agent_thought", messageId: "m", text: secret });
  const text = () => send({ kind: "agent_message", messageId: "n", text: secret, final: false });
  const signs = () => sent.map(signal => signal.lastSignAt && (Date.parse(signal.lastSignAt) - start) / 1000);
  try {
    at(0);
    send({ kind: "user_message", text: secret });
    // Nothing has arrived from the worker yet.
    expect(sent).toEqual([{ type: "m8_task_activity", projectId: "p", workItemId: "t", activity: "thinking",
      turnStartedAt: new Date(start).toISOString() }]);
    at(1);
    thought();
    expect(signs()).toEqual([undefined, 1]);
    // Three minutes of thoughts, one every second: an update every five seconds, with the latest time.
    for (let second = 2; second <= 181; second++) {
      at(second);
      second % 2 ? thought() : text();
    }
    expect(signs().slice(1)).toEqual(Array.from({ length: 37 }, (_, i) => 1 + i * 5));
    // A tool is as quick as before, and takes the time of its sign with it.
    at(182);
    send({ kind: "tool_call", toolCallId: "1", toolKind: "execute", status: "in_progress", title: secret });
    expect(sent.at(-1)).toMatchObject({ activity: "execute", lastSignAt: new Date(start + 182_000).toISOString() });
    // A tool that keeps reporting, a plan or a subagent's thought is a sign, and no more than that.
    const count = sent.length;
    at(183);
    send({ kind: "tool_call", toolCallId: "1", status: "in_progress", title: secret, output: secret });
    send({ kind: "plan", entries: [] });
    expect(sent).toHaveLength(count);
    at(187);
    send({ kind: "agent_thought", subagentId: "child", messageId: "c", text: secret });
    expect(sent.at(-1)).toMatchObject({ activity: "execute", lastSignAt: new Date(start + 187_000).toISOString() });
    // What only records the session says nothing about the worker.
    at(200);
    send({ kind: "error", message: secret });
    expect(sent).toHaveLength(count + 1);
    expect(JSON.stringify(sent)).not.toContain(secret);
    for (const signal of sent) expect(taskActivitySignalSchema.parse(signal)).toEqual(signal);
  } finally { setSystemTime(); }
});

sandboxTest("a worker's thoughts alone tell the page that it is still there", async () => {
  const h = await harness();
  try {
    await h.listen();
    const { step } = await worker(h);
    await reached(h, "thinking");
    await step({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: secret } });
    const signed = await until("the sign", () => signals(h).find(signal => signal.lastSignAt));
    expect(signed).toMatchObject({ activity: "thinking" });
    expect(Date.parse(signed.lastSignAt!)).toBeGreaterThanOrEqual(Date.parse(signed.turnStartedAt!));
    expect(JSON.stringify(signals(h))).not.toContain(secret);
    await step("end");
    await reached(h, null);
  } finally { await h.close(); }
});
