import { expect } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { carrying, failTurns, harness, recoverTurns, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const hour = 60 * 60_000;
const limit = "You've hit your usage limit";
/** The fake agent's next turns fail as Claude's adapter reports a limit that resets then. */
async function limitUntil(h: Harness, ms: number) {
  const seconds = Math.floor((Date.now() + ms) / 1000);
  await failTurns(h, limit, { errorKind: "rate_limit", rateLimit: { status: "rejected", resetsAt: seconds } });
  return new Date(seconds * 1000).toISOString();
}
const sessions = (h: Harness) => h.store.listSessions(h.project.id).filter(session => session.role === "coordinator").length;
const queuedWake = (h: Harness) => h.store.m8.turns.list(h.project.id).find(turn => turn.kind === "wake" && turn.state === "queued");
async function limited(h: Harness, reset?: number) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  const resetsAt = reset === undefined ? await failTurns(h, limit) : await limitUntil(h, reset);
  const sent = await h.send("Plan the export");
  return { sent, resetsAt, failed: await h.status("error") };
}

sandboxTest("a limit with a reset time holds queued Task work across a restart, and then starts it once", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send(`M8 ${JSON.stringify([
      { name: "create_task", args: { title: "Finish later", brief: "gate:note.txt", profileId: "default:codex" } },
    ])}`);
    await until("working Task", () => h.store.m8.tasks.list(h.project.id).find(({ item }) => item.state === "working"));
    await h.status("idle");
    const resetsAt = await limitUntil(h, 2 * hour);
    const sent = await h.send("Plan the export");
    const failed = await h.status("error");
    expect(failed).toMatchObject({ coordinator: { detail: "quota", quotaError: { model: "small", resetsAt } }, waitingMessageIds: [sent.id] });
    expect(Math.abs(Date.parse(failed.coordinator!.quotaError!.since!) - Date.now())).toBeLessThan(10_000);

    await writeFile(`${h.project.path}.release`, "");
    await until("queued Task update", () => queuedWake(h));
    const before = sessions(h);
    h.advance(hour);
    expect(await h.conversation()).toEqual(failed);
    await h.restart();
    h.advance(hour - 60_000);
    expect(await h.conversation()).toEqual(failed);
    expect(sessions(h)).toBe(before);

    // Still limited at that moment, so the next error waits for its own time.
    const second = await limitUntil(h, 4 * hour);
    h.advance(60_000);
    expect((await h.conversation()).coordinator?.quotaError?.resetsAt).not.toBe(resetsAt);
    const again = await h.status("error");
    expect(again).toMatchObject({ coordinator: { status: "error", quotaError: { resetsAt: second } }, waitingMessageIds: [sent.id] });
    expect(sessions(h)).toBe(before + 1);
    expect(queuedWake(h)).toBeDefined();
    h.advance(hour);
    await h.restart();
    h.advance(60_000);
    expect(await h.conversation()).toEqual(again);
    expect(sessions(h)).toBe(before + 1);

    await recoverTurns(h);
    const prompts = h.prompts().length;
    h.advance(hour);
    await until("delivered Task update", () => !queuedWake(h) || undefined);
    const done = await h.status("idle");
    expect(done.waitingMessageIds).toEqual([]);
    expect(done.coordinator?.quotaError).toBeUndefined();
    h.advance(1000);
    expect(sessions(h)).toBe(before + 2);
    // The briefing carries the message, and the Task update follows it.
    const delivered = h.prompts().slice(prompts);
    expect(delivered.filter(({ text }) => text.includes(`Person message ${sent.seq}\n`))).toHaveLength(1);
    expect(delivered.filter(({ text }) => text.startsWith("Server Task update."))).toHaveLength(1);
  } finally {
    await rm(`${h.project.path}.release`, { force: true });
    await h.close();
  }
});

sandboxTest("at the reset time an open page sees a coordinator that isn't running, and the message still waits for the person", async () => {
  const h = await harness();
  try {
    const { sent, failed } = await limited(h, hour);
    const before = sessions(h);
    await h.listen();
    h.advance(hour + 1000);
    const ended = await until("pushed end", () => h.conversations().at(-1));
    expect(ended).toMatchObject({ coordinator: { status: "closed", sessionId: null, model: "small" }, waitingMessageIds: [sent.id] });
    expect(ended.coordinator?.quotaError).toBeUndefined();
    expect(ended.coordinator?.detail).not.toBe("quota");
    await until("closed session", () => h.store.getSession(failed.coordinator!.sessionId!)?.status === "closed" || undefined);
    h.advance(1000);
    expect(await h.conversation()).toEqual(ended);
    expect(sessions(h)).toBe(before);
    await recoverTurns(h);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a reset time that passes while the server is off ends the error at the start", async () => {
  const h = await harness();
  try {
    const { sent } = await limited(h, hour);
    const before = sessions(h);
    // The scheduler doesn't run before the restart.
    h.engine.coordinator.stop();
    h.advance(hour + 1000);
    await h.restart();
    const ended = await h.conversation();
    expect(ended).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: [sent.id] });
    expect(ended.coordinator?.quotaError).toBeUndefined();
    expect(sessions(h)).toBe(before);
  } finally { await h.close(); }
});

sandboxTest("a limit without a reset time stands until a start, another choice or a restart, but not until a time", async () => {
  const h = await harness();
  try {
    const { sent, failed } = await limited(h);
    expect(failed.coordinator?.detail).toBe("quota");
    expect(failed.coordinator?.quotaError?.since).toBeDefined();
    expect(failed.coordinator?.quotaError?.resetsAt).toBeUndefined();
    h.advance(30 * 24 * hour);
    expect(await h.conversation()).toEqual(failed);

    // A start ends it, and the next failure says since when it stands.
    await h.start();
    const again = await h.status("error");
    expect(Date.parse(again.coordinator!.quotaError!.since!)).toBeGreaterThan(Date.parse(failed.coordinator!.quotaError!.since!) + 29 * 24 * hour);

    const { conversation } = await h.select("large");
    expect(conversation.coordinator).toMatchObject({ status: "closed", model: "large" });
    expect(conversation.coordinator.quotaError).toBeUndefined();
    await h.start();
    await h.status("error");
    const before = sessions(h);
    await h.restart();
    const restarted = await h.conversation();
    expect(restarted).toMatchObject({ coordinator: { status: "closed", model: "large" }, waitingMessageIds: [sent.id] });
    expect(restarted.coordinator?.quotaError).toBeUndefined();
    h.advance(1000);
    expect(sessions(h)).toBe(before);
  } finally { await h.close(); }
});
