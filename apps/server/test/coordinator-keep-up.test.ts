import { expect } from "bun:test";
import { writeFile } from "node:fs/promises";
import { unreviewedConfirmationRequiredSchema, type WorkItem } from "@ygg/protocol";
import type { ProjectStateWrite } from "../src/m8/project-state.js";
import { carrying, harness, holdStartup, releaseStartup, sandboxTest, startupEntered, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const task = (brief: string, extra = {}) =>
  ({ name: "create_task", args: { title: `Work ${brief}`, brief, profileId: "default:codex", ...extra } });
const calls = (...list: { name: string; args: object }[]) => `M8 ${JSON.stringify(list)}`;
const records = (h: Harness) => h.store.m8.tasks.list(h.project.id);
const item = (h: Harness, number: number, done: (item: WorkItem) => boolean) => until(`Task #${number}`, () => {
  h.engine.tick();
  const found = records(h)[number - 1]?.item;
  return found && done(found) ? found : undefined;
}, 15_000);
const sessions = (h: Harness) => h.store.listSessions(h.project.id).filter(session => session.role === "coordinator").length;
const approval = (h: Harness) => until("approval", async () => (await h.history()).pendingDecisions?.[0]);
const allow = (h: Harness, cardId: string) => h.api("POST", `${h.path}/cards/${cardId}/approval`, 200, { optionId: "allow-current" });
const stop = async (h: Harness) => h.api("POST", `${h.path}/stop`, 200, { turnId: (await h.conversation()).coordinator?.activeTurnId });
const reviews = (h: Harness) => h.prompts().filter(({ text }) => text.startsWith("Server candidate review"));
async function ready(h: Harness) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
}
/** Task #1 whose review is running and holds. */
async function heldReview() {
  const h = await harness();
  await h.restart({ FAKE_M8_REVIEW_MODE: "stall" });
  await ready(h);
  await h.send(calls(task("file:alpha.txt")));
  const reviewing = await item(h, 1, ({ state }) => state === "reviewing");
  await until("running review", () => h.store.m8.project(h.project.id).turn?.review);
  return { h, reviewing };
}
function expectWaiting(h: Harness, reviewing: WorkItem) {
  h.advance(3 * 60_000 + 1);
  expect(records(h)[0].item).toMatchObject({ state: "reviewing", candidateSha: reviewing.candidateSha, reviewStopped: true });
  expect(records(h)[0].item.reviewVerdict).toBeUndefined();
}

for (const by of ["a message", "other work"] as const) {
  sandboxTest(`a review the person stopped waits, also after a restart, until ${by} starts the coordinator`, async () => {
    const { h, reviewing } = await heldReview();
    try {
      const before = sessions(h);
      await stop(h);
      expectWaiting(h, reviewing);
      expect(sessions(h)).toBe(before);
      // The next session approves.
      await h.restart();
      expectWaiting(h, reviewing);
      expect(sessions(h)).toBe(before);
      const land = `/projects/${h.project.id}/tasks/${reviewing.id}/land`;
      unreviewedConfirmationRequiredSchema.parse(await h.api("POST", land, 409, { candidateSha: reviewing.candidateSha, confirmChecksUnavailable: true }));

      if (by === "a message") await h.send("What is left?");
      else h.engine.coordinator.wake(undefined as unknown as ProjectStateWrite, records(h)[0], "Other work");
      const done = await item(h, 1, ({ state }) => {
        if (by === "other work") h.advance(3000);
        return state === "ready";
      });
      expect(done).toMatchObject({ candidateSha: reviewing.candidateSha, reviewVerdict: { outcome: "approved" } });
      expect(done).not.toHaveProperty("reviewStopped", true);
      expect(sessions(h)).toBe(before + 1);
      expect(reviews(h)).toHaveLength(2);
    } finally { await h.close(); }
  });
}

sandboxTest("a stopped review stays waiting when the next start of the coordinator fails", async () => {
  const { h, reviewing } = await heldReview();
  try {
    await stop(h);
    await h.restart();
    await holdStartup(h);
    await writeFile(`${h.startupGate}.fail`, "");
    await h.send("What is left?");
    await startupEntered(h);
    await releaseStartup(h);
    await h.status("error");
    expectWaiting(h, reviewing);
  } finally { await h.close(); }
});

sandboxTest("Stop also holds a review that waits behind the stopped turn", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.send(calls(task("gate:worker.txt")));
    await item(h, 1, ({ state, sessionId }) => state === "working" && Boolean(sessionId));
    await h.status("idle");
    await h.send("hold coordinator");
    await until("held turn", async () => (await h.conversation()).coordinator?.status === "running" || undefined);
    await writeFile(`${h.project.path}.release`, "");
    const reviewing = await item(h, 1, ({ state }) => state === "reviewing");
    const before = sessions(h);
    await stop(h);
    expectWaiting(h, reviewing);
    expect(sessions(h)).toBe(before);
    await h.send("Continue");
    expect((await item(h, 1, ({ state }) => state === "ready")).reviewVerdict?.outcome).toBe("approved");
    expect(reviews(h)).toHaveLength(1);
    const briefing = h.prompts().filter(({ text }) => text.startsWith("You are this project's coordinator.")).at(-1)!.text;
    expect(briefing).toContain("the server has you review #1,");
  } finally { await h.close(); }
});

const wishes = ["Second wish", "Third wish", "Fourth wish"];
/** A turn runs while four more messages arrive; `first` is the command of the first of the four. */
async function fourBehind(h: Harness, first: string) {
  await ready(h);
  await h.send("hold at coordinator approval");
  const card = await approval(h);
  const sent = [];
  for (const text of [first, ...wishes]) sent.push(await h.send(text));
  await allow(h, card.id);
  const held = await until("the next turn's approval", async () =>
    (await h.history()).pendingDecisions?.find(({ id }) => id !== card.id));
  return { sent, held };
}
const stoppedIds = async (h: Harness) => (await h.history()).entries.flatMap(entry =>
  entry.kind === "message" && entry.message.role === "user" && entry.message.stopped ? [entry.id] : []);

sandboxTest("messages that waited go into one turn, in order and each once, and Stop marks all of them", async () => {
  const h = await harness();
  try {
    const { sent } = await fourBehind(h, "hold at coordinator approval");
    const turn = h.prompts().at(-1)!.text;
    expect(turn).toStartWith("4 messages from the person waited for you.");
    const places = sent.map(({ seq }) => turn.indexOf(`Person message ${seq}\n`));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const { seq } of sent) expect(carrying(h, seq)).toHaveLength(1);
    for (const wish of wishes) expect(turn.split(wish)).toHaveLength(2);
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    await stop(h);
    expect(await stoppedIds(h)).toEqual(sent.map(({ id }) => id));
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    expect(await stoppedIds(h)).toEqual(sent.map(({ id }) => id));
  } finally { await h.close(); }
});

sandboxTest("an error makes every message of the turn wait again", async () => {
  const h = await harness();
  try {
    const { sent, held } = await fourBehind(h, "fail after coordinator approval");
    await allow(h, held.id);
    expect((await h.status("error")).waitingMessageIds).toEqual(sent.map(({ id }) => id));
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    for (const { seq } of sent) expect(carrying(h, seq)).toHaveLength(2);
  } finally { await h.close(); }
});

sandboxTest("a restart makes every message of the turn wait again", async () => {
  const h = await harness();
  try {
    const { sent } = await fourBehind(h, "hold at coordinator approval");
    await holdStartup(h);
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual(sent.map(({ id }) => id));
    await releaseStartup(h);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    for (const { seq } of sent) expect(carrying(h, seq)).toHaveLength(2);
  } finally { await h.close(); }
});

sandboxTest("an answer to a question keeps its own turn, and what was sent after it stays behind it", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.send(`M8 gated ${JSON.stringify([{ name: "ask_question", args: { text: "Which format?" } }])}`);
    await allow(h, (await approval(h)).id);
    const pending = (kind: string) => until(kind, async () => (await h.history()).pendingDecisions?.find(({ card }) => card.kind === kind));
    const question = await pending("question");
    const card = await pending("approval");
    await h.api("POST", `${h.path}/cards/${question.id}/answer`, 202, { text: "CSV" });
    const later = [await h.send("Later one"), await h.send("Later two")];
    await allow(h, card.id);
    await h.status("idle");
    await until("both turns", () => h.prompts().find(({ text }) => text.includes("Later two")));
    const answered = h.prompts().find(({ text }) => text.startsWith("CSV"))!;
    expect(answered.text).not.toContain("Later one");
    for (const { seq } of later) expect(carrying(h, seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("create_task and message_task say whether the Task runs, is queued or waits", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.api("PATCH", `/projects/${h.project.id}/settings`, 200, { maxConcurrentTasks: 1 });
    const results = async (text: string) => {
      const before = (await h.history()).entries.length;
      await h.send(text);
      return until("tool results", async () => (await h.history()).entries.slice(before).flatMap(entry =>
        entry.kind === "message" && entry.message.role === "coordinator" && entry.message.status === "complete"
          ? [JSON.parse(entry.message.text).outputs.map((output: { structuredContent: { schedule: string } }) =>
            output.structuredContent.schedule) as string[]]
          : [])[0]);
    };
    const [first, second] = await results(calls(task("hold"), task("hold", { title: "Also hold" })));
    expect(first).toBe("Running.");
    expect(second).toStartWith("Queued, not running: all 1 places");
    await h.status("idle");
    const [third] = await results(calls(task("hold", { title: "After the first", dependsOn: [records(h)[0].item.id] })));
    expect(third).toStartWith("Not running, waiting: Waiting for #1");
    await h.status("idle");
    const [busy, queued] = await results(calls(...records(h).slice(0, 2).map(({ item }) =>
      ({ name: "message_task", args: { workItemId: item.id, text: "One more thing" } }))));
    expect(busy).toBe("Running. It gets the message when its current turn ends.");
    expect(queued).toStartWith("Queued, not running");
  } finally { await h.close(); }
});

const userMarks = async (h: Harness) => (await h.history()).entries.flatMap(entry =>
  entry.kind === "message" && entry.message.role === "user"
    ? [{ text: entry.message.text, stopped: entry.message.stopped, held: entry.message.held }] : []);

sandboxTest("Stop during startup leaves the message behind it for the next one, which is told what was stopped", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await holdStartup(h);
    const first = await h.send("How many tests are there?");
    await startupEntered(h);
    const second = await h.send("Does the export work?");
    await stop(h);
    await releaseStartup(h);
    const marks = [
      { text: "How many tests are there?", stopped: true, held: undefined },
      { text: "Does the export work?", stopped: undefined, held: true },
    ] as const;
    const expectNothing = async () => {
      h.advance(60_000);
      await Bun.sleep(100);
      expect((await h.conversation()).coordinator?.status).toBe("closed");
      expect((await h.conversation()).waitingMessageIds).toEqual([second.id]);
      expect(h.prompts()).toEqual([]);
      expect(await userMarks(h)).toEqual([...marks]);
    };
    await expectNothing();
    await h.restart();
    await expectNothing();
    const third = await h.send("Rename the title");
    await h.status("idle");
    const briefing = h.prompts()[0]!.text;
    expect(carrying(h, second.seq)).toHaveLength(1);
    expect(carrying(h, third.seq)).toHaveLength(1);
    expect(carrying(h, first.seq)).toEqual([]);
    expect(briefing).toContain(`later message asks for it:\n- "How many tests are there?"\n`);
    expect(briefing).not.toContain('- "Does the export work?"');
    expect((await userMarks(h)).slice(1)).toEqual(["Does the export work?", "Rename the title"]
      .map(text => ({ text, stopped: undefined, held: undefined })));
  } finally { await h.close(); }
});

sandboxTest("an update that waited at Stop starts nothing until something new happens", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.send(calls(task("hold")));
    await item(h, 1, ({ state, sessionId }) => state === "working" && Boolean(sessionId));
    await h.status("idle");
    await h.send("hold coordinator");
    await until("held turn", async () => (await h.conversation()).coordinator?.status === "running" || undefined);
    const wake = (detail: string) => h.engine.coordinator.wake(undefined as unknown as ProjectStateWrite, records(h)[0], detail);
    wake("Happened before the Stop");
    const before = sessions(h);
    await stop(h);
    h.advance(60_000);
    await Bun.sleep(100);
    await h.restart();
    h.advance(60_000);
    await Bun.sleep(100);
    expect(sessions(h)).toBe(before);
    wake("Happened after it");
    const update = await until("the update", () => {
      h.advance(3000);
      return h.prompts().find(({ text }) => text.startsWith("Server Task update."));
    });
    expect(update.text).toContain("Happened before the Stop");
    expect(update.text).toContain("Happened after it");
    expect(sessions(h)).toBe(before + 1);
  } finally { await h.close(); }
});

sandboxTest("a user turn with a review queued behind it names that review", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.send(calls(task("gate:worker.txt")));
    await item(h, 1, ({ state, sessionId }) => state === "working" && Boolean(sessionId));
    await h.status("idle");
    await h.send("hold at coordinator approval");
    const card = await approval(h);
    await writeFile(`${h.project.path}.release`, "");
    await item(h, 1, ({ state }) => state === "reviewing");
    await h.send("And what else?");
    await allow(h, card.id);
    await item(h, 1, ({ state }) => state === "ready");
    const turn = h.prompts().find(({ text }) => text.startsWith("And what else?"))!.text;
    expect(turn).toContain("the server has you review #1,");
  } finally { await h.close(); }
});

const replies = async (h: Harness) => (await h.history()).entries.flatMap(entry =>
  entry.kind === "message" && entry.message.role === "coordinator" ? [entry.message] : []);

sandboxTest("a reply of only white space leaves no message, also while it streams", async () => {
  const h = await harness();
  try {
    await ready(h);
    const before = await replies(h);
    await h.send("reply with white space");
    const card = await approval(h);
    expect(await replies(h)).toEqual(before);
    await allow(h, card.id);
    await h.status("idle");
    expect(await replies(h)).toEqual(before);
    await h.send("reply after white space");
    await allow(h, (await approval(h)).id);
    await h.status("idle");
    expect((await replies(h)).slice(before.length)).toMatchObject([{ text: "\n\nThen text", status: "complete" }]);
  } finally { await h.close(); }
});
