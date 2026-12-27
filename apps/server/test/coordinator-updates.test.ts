import { expect } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import type { WorkItem } from "@ygg/protocol";
import type { PackageWake } from "../src/acceptance/packages.js";
import type { BoardUpkeep } from "../src/board/upkeep.js";
import type { ProjectStateWrite } from "../src/m8/project-state.js";
import { carrying, failOnly, failTurns, harness, limitUntil, profileId, recoverTurns, refusedModel, sandboxTest, until, usageLimit, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const hour = 60 * 60_000;
const batch = 3000;
const again = "Part of it may already be done";
const sessions = (h: Harness) => h.store.listSessions(h.project.id).filter(session => session.role === "coordinator").length;
const updates = (h: Harness) => h.prompts().flatMap(({ text }) => text.startsWith("Server Task update.") ? [text] : []);
const reviews = (h: Harness) => h.prompts().flatMap(({ text }) => text.startsWith("Server candidate review for Task #") ? [text] : []);
const queued = (h: Harness) => h.store.m8.turns.list(h.project.id).filter(turn => turn.state === "queued");
const records = (h: Harness) => h.store.m8.tasks.list(h.project.id);
const item = (h: Harness, number: number, ready: (item: WorkItem) => boolean) => until(`Task #${number}`, () =>
  records(h).map(record => record.item).find(item => item.number === number && ready(item)));
const create = async (h: Harness, ...briefs: string[]) => {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify(briefs.map(brief =>
    ({ name: "create_task", args: { title: `Task for ${brief}`, brief, profileId: "default:codex" } })))}`);
  await until("created Tasks", () => records(h).length === briefs.length || undefined);
  await h.status("idle");
};

const upkeep: BoardUpkeep = { merges: [{ taskNumber: 1, candidateSha: "a".repeat(40) }], changedPaths: ["merged.ts"], publicTests: [], coverageGap: { count: 0, paths: [] }, recipes: [] };
const base = (packageId: string): PackageWake => ({ packageId, version: 1, state: "frozen" });
const kinds = {
  signal: { held: { signals: [{ detail: "Signal 1" }] }, add: (h: Harness) => signal(h, "Signal 1") },
  upkeep: { held: { upkeep }, add: (h: Harness) => h.engine.coordinator.upkeepWake(records(h)[0], upkeep) },
  // Its reports are private, so the recorded prompt leaves them out.
  acceptance: { held: { acceptanceSignals: [base("acc_first")] }, add: (h: Harness) => h.engine.coordinator.acceptanceWake(h.project, base("acc_first"), records(h)[0].chainId) },
};
const signal = (h: Harness, detail: string) =>
  h.engine.coordinator.wake(undefined as unknown as ProjectStateWrite, records(h)[0], detail);

/** An idle coordinator, and a cancelled Task that produces no updates of its own. */
async function idle(h: Harness) {
  await create(h, "hold");
  const task = await item(h, 1, ({ state }) => state === "working");
  await h.api("POST", `/projects/${h.project.id}/tasks/${task.id}/cancel`, 200);
  await item(h, 1, ({ state }) => state === "cancelled");
}
/** Delivers what is queued to a coordinator whose turns fail. */
async function failDelivery(h: Harness) {
  h.advance(batch);
  await until("taken update", () => updates(h).length || undefined);
  return h.status("error");
}

for (const [kind, { held, add }] of Object.entries(kinds)) {
  sandboxTest(`a limit with a reset time keeps the ${kind} that a turn took, and then delivers it once`, async () => {
    const h = await harness();
    try {
      await idle(h);
      await limitUntil(h, 2 * hour);
      add(h);
      await failDelivery(h);
      const before = sessions(h);
      expect(updates(h)).toHaveLength(1);
      expect(updates(h)[0]).not.toContain(again);
      expect(queued(h)).toMatchObject([held]);
      await recoverTurns(h);
      h.advance(hour);
      expect(sessions(h)).toBe(before);

      h.advance(hour);
      await until("delivered update", () => !queued(h).length || undefined);
      await h.status("idle");
      h.advance(hour);
      expect(sessions(h)).toBe(before + 1);
      expect(updates(h)).toHaveLength(2);
      expect(h.store.m8.turns.list(h.project.id).filter(({ kind, state }) => kind === "wake" && state === "complete")).toMatchObject([held]);
      expect(updates(h)[1]).toContain(again);
    } finally { await h.close(); }
  });
}

for (const restart of ["none", "before", "after"] as const) {
  sandboxTest(`a second limit waits for its own time (restart: ${restart})`, async () => {
    const h = await harness();
    try {
      await idle(h);
      await limitUntil(h, 2 * hour);
      signal(h, "Signal 1");
      await failDelivery(h);
      const before = sessions(h);
      const second = await limitUntil(h, 4 * hour);
      if (restart === "before") await h.restart();
      if (restart === "after") h.engine.coordinator.stop();
      h.advance(2 * hour);
      if (restart === "after") await h.restart();
      await until("second limit", async () => (await h.conversation()).coordinator?.quotaError?.resetsAt === second || undefined);
      await h.status("error");
      expect(sessions(h)).toBe(before + 1);
      if (restart === "before") await h.restart();
      h.advance(hour);
      expect(sessions(h)).toBe(before + 1);
      expect(queued(h)).toHaveLength(1);

      await recoverTurns(h);
      if (restart === "after") h.engine.coordinator.stop();
      h.advance(hour);
      if (restart === "after") await h.restart();
      await until("delivered update", () => !queued(h).length || undefined);
      await h.status("idle");
      h.advance(1000);
      expect(sessions(h)).toBe(before + 2);
      expect(updates(h).at(-1)).toContain("Signal 1");
    } finally { await h.close(); }
  });
}

sandboxTest("an update that fails again after an answered briefing waits for the new time", async () => {
  const h = await harness();
  try {
    await idle(h);
    await failOnly(h, "Server Task update.");
    await limitUntil(h, 2 * hour);
    signal(h, "Signal 1");
    await failDelivery(h);
    const before = sessions(h);
    const second = await limitUntil(h, 4 * hour);
    h.advance(2 * hour);
    await until("second limit", async () => (await h.conversation()).coordinator?.quotaError?.resetsAt === second || undefined);
    await h.status("error");
    expect(updates(h)).toHaveLength(2);
    await h.restart();
    h.advance(hour);
    expect(sessions(h)).toBe(before + 1);
    await recoverTurns(h);
    h.advance(hour);
    await until("delivered update", () => !queued(h).length || undefined);
    await h.status("idle");
    expect(sessions(h)).toBe(before + 2);
    expect(updates(h)).toHaveLength(3);
    expect(updates(h)[2]).toContain("Signal 1");
  } finally { await h.close(); }
});

for (const reason of [usageLimit, undefined]) {
  sandboxTest(`after ${reason ? "a limit without a reset time" : "another error"} an update waits for the person, also across a restart`, async () => {
    const h = await harness();
    try {
      await idle(h);
      await failTurns(h, reason);
      signal(h, "Signal 1");
      await failDelivery(h);
      const before = sessions(h);
      await recoverTurns(h);
      h.advance(30 * 24 * hour);
      await h.restart();
      h.advance(hour);
      expect(sessions(h)).toBe(before);
      expect(queued(h)).toHaveLength(1);

      const sent = await h.send("Go on");
      await until("delivered update", () => !queued(h).length || undefined);
      await h.status("idle");
      expect(sessions(h)).toBe(before + 1);
      expect(carrying(h, sent.seq)).toHaveLength(1);
      expect(updates(h)).toHaveLength(2);
      expect(updates(h)[1]).toContain("Signal 1");
      expect(updates(h)[1]).toContain(again);
    } finally { await h.close(); }
  });
}

sandboxTest("new Task work takes a waiting update along", async () => {
  const h = await harness();
  try {
    await idle(h);
    await failTurns(h);
    signal(h, "Signal 1");
    await failDelivery(h);
    const before = sessions(h);
    await recoverTurns(h);
    await h.restart();
    signal(h, "Signal 2");
    h.advance(batch);
    await until("delivered update", () => !queued(h).length || undefined);
    await h.status("idle");
    expect(sessions(h)).toBe(before + 1);
    expect(updates(h)).toHaveLength(2);
    for (const text of ["Signal 1", "Signal 2", again]) expect(updates(h)[1]).toContain(text);
  } finally { await h.close(); }
});

sandboxTest("updates that arrive during and after the failed turn are delivered with it, at most 12 signals", async () => {
  const h = await harness();
  try {
    await idle(h);
    const { chainId } = records(h)[0];
    await limitUntil(h, 2 * hour);
    for (let n = 1; n <= 8; n++) signal(h, `Signal ${n}.`);
    h.engine.coordinator.upkeepWake(records(h)[0], upkeep);
    h.engine.coordinator.acceptanceWake(h.project, base("acc_first"), chainId);
    // The prompt is written synchronously, so this lands between the delivery and the failure.
    h.advance(batch);
    await until("running update", () => h.store.m8.project(h.project.id).turn?.signals);
    signal(h, "Signal 9.");
    h.engine.coordinator.acceptanceWake(h.project, base("acc_second"), chainId);
    await h.status("error");
    expect(queued(h)).toHaveLength(1);
    for (let n = 10; n <= 14; n++) signal(h, `Signal ${n}.`);
    h.engine.coordinator.upkeepWake(records(h)[0], { ...upkeep, changedPaths: ["later.ts"] });
    expect(queued(h)).toHaveLength(1);
    await recoverTurns(h);
    h.advance(2 * hour);
    await until("delivered update", () => !queued(h).length || undefined);
    await h.status("idle");
    expect(updates(h)).toHaveLength(2);
    expect([...updates(h)[1].matchAll(/^Task #1: Signal (\d+)\.$/gm)].map(match => Number(match[1])))
      .toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(h.store.m8.turns.list(h.project.id).filter(({ kind, state }) => kind === "wake" && state === "complete"))
      .toMatchObject([{ acceptanceSignals: [base("acc_first"), base("acc_second")] }]);
    for (const text of ["merged.ts", "later.ts", again]) expect(updates(h)[1]).toContain(text);
  } finally { await h.close(); }
});

/** A Task whose review has just met this limit, and another whose worker still holds its turn or waits for an answer. */
async function reviewing(h: Harness, reset?: number, other: "hold" | "question" = "hold") {
  await create(h, "gate:note.txt", other);
  await item(h, 2, ({ state }) => state === (other === "hold" ? "working" : "waiting"));
  const resetsAt = reset === undefined ? void await failTurns(h, usageLimit) : await limitUntil(h, reset);
  await writeFile(`${h.project.path}.release`, "");
  await until("review prompt", () => reviews(h).length || undefined);
  return { resetsAt, failed: await h.status("error") };
}
const close = async (h: Harness) => {
  await rm(`${h.project.path}.release`, { force: true });
  await h.close();
};
const verdicts = (h: Harness, number: number) => h.store.m8.entries.list(h.project.id).flatMap(entry =>
  entry.kind === "card" && entry.card.kind === "task_ready" && entry.card.taskNumber === number ? [entry.card.candidate.reviewVerdict?.outcome] : []);

for (const restart of [false, true]) {
  sandboxTest(`a review waits for the reset time in review${restart ? ", across a restart before and after it" : ""}`, async () => {
    const h = await harness();
    try {
      const { failed } = await reviewing(h, 2 * hour);
      const { candidateSha } = await item(h, 1, ({ state }) => state === "reviewing");
      const attempt = records(h)[0].integrationAttempt;
      const before = sessions(h);
      h.advance(60_000);
      if (restart) await h.restart();
      h.advance(60_000);
      expect(await h.conversation()).toEqual(failed);
      expect(records(h)[0]).toMatchObject({ integrationAttempt: attempt, item: { state: "reviewing", candidateSha } });

      // Another candidate is ready for review in the meantime.
      if (restart) {
        await h.send("#2 Finish it");
        await item(h, 2, ({ state }) => state === "reviewing");
        h.advance(60_000);
        expect(records(h)[1].item.state).toBe("reviewing");
      }
      expect(sessions(h)).toBe(before);

      await recoverTurns(h);
      if (restart) h.engine.coordinator.stop();
      h.advance(2 * hour);
      if (restart) await h.restart();
      await item(h, 1, ({ state }) => state === "ready");
      expect(records(h)[0].item).toMatchObject({ candidateSha, reviewVerdict: { outcome: "approved" } });
      expect(verdicts(h, 1)).toEqual(["approved"]);
      if (restart) await item(h, 2, ({ state }) => state === "ready");
      if (restart) expect(verdicts(h, 2)).toEqual(["approved"]);
      expect(reviews(h).filter(text => text.includes(candidateSha!))).toHaveLength(2);
      expect(reviews(h).every(text => text.includes(`"attempt":${attempt}`))).toBeTrue();
      expect(sessions(h)).toBe(before + 1);
    } finally { await close(h); }
  });
}

sandboxTest("a review goes on waiting when the limit still holds at the reset time", async () => {
  const h = await harness();
  try {
    await reviewing(h, 2 * hour);
    const before = sessions(h);
    const second = await limitUntil(h, 4 * hour);
    h.advance(2 * hour);
    await until("second limit", async () => (await h.conversation()).coordinator?.quotaError?.resetsAt === second || undefined);
    await h.status("error");
    h.advance(hour);
    expect(records(h)[0].item.state).toBe("reviewing");
    expect(sessions(h)).toBe(before + 1);
    await recoverTurns(h);
    h.advance(hour);
    await item(h, 1, ({ state }) => state === "ready");
    expect(verdicts(h, 1)).toEqual(["approved"]);
    expect(sessions(h)).toBe(before + 2);
  } finally { await close(h); }
});

sandboxTest("a message that starts the coordinator before the reset time brings the review along", async () => {
  const h = await harness();
  try {
    await reviewing(h, 2 * hour);
    const before = sessions(h);
    await recoverTurns(h);
    const sent = await h.send("Go on");
    await item(h, 1, ({ state }) => state === "ready");
    await h.status("idle");
    h.advance(1000);
    expect(verdicts(h, 1)).toEqual(["approved"]);
    expect(reviews(h)).toHaveLength(2);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    expect(sessions(h)).toBe(before + 1);
  } finally { await close(h); }
});

/** The new coordinator has reviewed the candidate that waited, and the Task was never given out without a review. */
async function reviewedOnce(h: Harness, { candidateSha }: WorkItem, attempt: number | undefined) {
  const { reviewVerdict, candidateSha: ready } = await item(h, 1, ({ state }) => state === "ready");
  expect(ready).toBe(candidateSha);
  expect(reviewVerdict?.outcome).toBe("approved");
  expect(verdicts(h, 1)).toEqual(["approved"]);
  expect(h.received.some(text => text.includes("not_reviewed"))).toBeFalse();
  expect(reviews(h)).toHaveLength(2);
  expect(reviews(h).every(text => text.includes(candidateSha!) && text.includes(`"attempt":${attempt}`))).toBeTrue();
}

for (const passed of [false, true]) {
  sandboxTest(`another model reviews a candidate that waits for the reset time${passed ? ", also when that time has just passed" : ""}`, async () => {
    const h = await harness();
    try {
      await h.listen();
      await reviewing(h, 2 * hour);
      const [{ item: waiting, integrationAttempt }] = records(h);
      expect(waiting.state).toBe("reviewing");
      const before = sessions(h);
      await recoverTurns(h);
      if (passed) {
        // The time passes before the scheduler ends the error.
        const { engine } = h;
        const { tick } = engine;
        engine.tick = () => {};
        h.advance(3 * hour);
        engine.tick = tick;
        expect((await h.conversation()).coordinator?.quotaError).toBeDefined();
      }
      const { conversation } = await h.select("large");
      expect(conversation.coordinator).toMatchObject({ model: "large", status: "starting" });
      expect(conversation.coordinator.quotaError).toBeUndefined();
      await reviewedOnce(h, waiting, integrationAttempt);
      await h.status("idle");
      h.advance(1000);
      expect(sessions(h)).toBe(before + 1);
    } finally { await close(h); }
  });
}

sandboxTest("another provider reviews a waiting candidate only after the confirmation", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201,
      { agentId: "claude", name: "Gateway", env: [{ key: "FIXTURE_ENDPOINT", value: "https://other.test", secret: false }] });
    await h.listen();
    const { failed } = await reviewing(h, 2 * hour);
    const [{ item: waiting, integrationAttempt }] = records(h);
    const before = sessions(h);
    const prompts = h.prompts().length;
    await recoverTurns(h);
    const choose = (status: number, providerChangeConfirmation?: string, profileId = id) =>
      h.api("PUT", `${h.path}/coordinator`, status, { profileId, model: "large", providerChangeConfirmation });
    await choose(404, undefined, "missing");
    await choose(409);
    const { code, confirmationToken } = await choose(409, "0".repeat(64));
    expect(code).toBe("provider_change_confirmation_required");
    h.advance(1000);
    expect(await h.conversation()).toEqual(failed);
    expect(records(h)[0].item).toEqual(waiting);
    expect(sessions(h)).toBe(before);
    expect(h.prompts()).toHaveLength(prompts);

    await choose(200, confirmationToken);
    await reviewedOnce(h, waiting, integrationAttempt);
    await h.status("idle");
    expect(sessions(h)).toBe(before + 1);
  } finally { await close(h); }
});

for (const [kind, { held, add }] of Object.entries(kinds)) {
  sandboxTest(`after a limit without a reset time another model gets the waiting ${kind} once`, async () => {
    const h = await harness();
    try {
      await idle(h);
      await failTurns(h, usageLimit);
      add(h);
      await failDelivery(h);
      const before = sessions(h);
      await recoverTurns(h);
      await h.select("large");
      await until("delivered update", () => !queued(h).length || undefined);
      await h.status("idle");
      h.advance(hour);
      expect(sessions(h)).toBe(before + 1);
      expect(updates(h)).toHaveLength(2);
      expect(updates(h)[1]).toContain(again);
      expect(h.store.m8.turns.list(h.project.id).filter(({ kind, state }) => kind === "wake" && state === "complete")).toMatchObject([held]);
    } finally { await h.close(); }
  });
}

sandboxTest("a review, an update and a message that wait reach another model in one start", async () => {
  const h = await harness();
  try {
    await reviewing(h, 2 * hour);
    const [{ item: waiting, integrationAttempt }] = records(h);
    // This start meets the limit too, so the message waits with the review.
    const sent = await h.send("Plan the export");
    await until("waiting message", () => queued(h).some(({ failed }) => failed) || undefined);
    await h.status("error");
    signal(h, "Signal 1");
    const before = sessions(h);
    await recoverTurns(h);
    const carried = carrying(h, sent.seq).length;
    await h.select("large");
    await reviewedOnce(h, waiting, integrationAttempt);
    h.advance(batch);
    await until("delivered work", () => !queued(h).length || undefined);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(sessions(h)).toBe(before + 1);
    expect(carrying(h, sent.seq)).toHaveLength(carried + 1);
    expect(updates(h).filter(text => text.includes("Signal 1"))).toHaveLength(1);
  } finally { await close(h); }
});

for (const restart of [false, true]) {
  sandboxTest(`another model starts only when a Task is ready for review later${restart ? ", also after a restart" : ""}`, async () => {
    const h = await harness();
    try {
      await reviewing(h, 2 * hour, "question");
      await h.api("POST", `/projects/${h.project.id}/tasks/${records(h)[0].item.id}/cancel`, 200);
      await item(h, 1, ({ state }) => state === "cancelled");
      const before = sessions(h);
      await recoverTurns(h);
      expect((await h.select("large")).conversation.coordinator).toMatchObject({ model: "large", status: "closed" });
      expect(queued(h)).toEqual([]);
      h.advance(batch);
      if (restart) await h.restart();
      h.advance(hour);
      expect(sessions(h)).toBe(before);

      const [question] = (await h.history()).pendingDecisions!;
      await h.api("POST", `${h.path}/cards/${question.id}/answer`, 202, { text: "Use blue" });
      await item(h, 2, ({ state }) => state === "ready");
      expect(verdicts(h, 2)).toEqual(["approved"]);
      await h.status("idle");
      expect(sessions(h)).toBe(before + 1);
    } finally { await close(h); }
  });
}

sandboxTest("messages alone don't start another model, but go along once with Task work", async () => {
  const h = await harness();
  try {
    await idle(h);
    await limitUntil(h, 2 * hour);
    // The second one arrives during the turn that fails, so no turn has taken it.
    const sent = ["Plan the export", "And the import"].map(text => h.engine.send(h.project, { text }));
    const ids = sent.map(({ id }) => id);
    expect((await h.status("error")).waitingMessageIds).toEqual(ids);
    const before = sessions(h);
    const carried = sent.map(({ seq }) => carrying(h, seq).length);
    await recoverTurns(h);
    expect((await h.select("large")).conversation).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: ids });
    h.advance(hour);
    await h.restart();
    h.advance(hour);
    expect((await h.conversation()).waitingMessageIds).toEqual(ids);
    expect(sessions(h)).toBe(before);

    signal(h, "Signal 1");
    h.advance(batch);
    await until("delivered work", () => !queued(h).length || undefined);
    await h.status("idle");
    expect(sessions(h)).toBe(before + 1);
    expect(sent.map(({ seq }) => carrying(h, seq).length)).toEqual(carried.map(count => count + 1));
    expect(updates(h)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a review goes on waiting when another model meets a limit too", async () => {
  const h = await harness();
  try {
    await reviewing(h, 2 * hour);
    const before = sessions(h);
    const second = await limitUntil(h, 4 * hour);
    await h.select("large");
    await until("second limit", async () => (await h.conversation()).coordinator?.quotaError?.resetsAt === second || undefined);
    expect((await h.status("error")).coordinator?.quotaError?.model).toBe("large");
    h.advance(3 * hour);
    expect(records(h)[0].item.state).toBe("reviewing");
    expect(sessions(h)).toBe(before + 1);
    await recoverTurns(h);
    h.advance(hour);
    await item(h, 1, ({ state }) => state === "ready");
    expect(verdicts(h, 1)).toEqual(["approved"]);
    expect(sessions(h)).toBe(before + 2);
  } finally { await close(h); }
});

for (const model of ["large", refusedModel]) {
  sandboxTest(`a review is released once when another model ${model === refusedModel ? "can't start" : "fails for another reason"}`, async () => {
    const h = await harness();
    try {
      await reviewing(h, 2 * hour);
      if (model === refusedModel) await recoverTurns(h);
      else await failTurns(h);
      await h.select(model);
      await item(h, 1, ({ state }) => state === "ready");
      expect((await h.status("error")).coordinator?.quotaError).toBeUndefined();
      const after = sessions(h);
      h.advance(batch);
      h.advance(hour);
      await h.status("error");
      expect(sessions(h)).toBe(after);
      expect(reviews(h)).toHaveLength(1);
      expect(verdicts(h, 1)).toEqual(["not_reviewed"]);
    } finally { await close(h); }
  });
}

sandboxTest("the same choice again, or another worker list, leaves the limit and the review as they are", async () => {
  const h = await harness();
  try {
    const { failed } = await reviewing(h, 2 * hour);
    const [record] = records(h);
    const before = sessions(h);
    await recoverTurns(h);
    const coordinator = { profileId, model: "small" };
    await h.select("small");
    for (const workers of [[{ profileId: "default:codex" }], []]) {
      await h.api("PATCH", `/projects/${h.project.id}/settings`, 200, { agents: { orchestration: { coordinator, workers } } });
    }
    h.advance(1000);
    expect(await h.conversation()).toEqual(failed);
    expect(records(h)[0]).toEqual(record);
    expect(sessions(h)).toBe(before);
  } finally { await close(h); }
});

for (const fails of [false, true]) {
  sandboxTest(`without a limit another model waits for a message, also across a restart (${fails ? "failed" : "idle"} coordinator)`, async () => {
    const h = await harness();
    try {
      await idle(h);
      if (fails) await failTurns(h);
      signal(h, "Signal 1");
      if (fails) await failDelivery(h);
      const before = sessions(h);
      if (fails) await recoverTurns(h);
      await h.select("large");
      if (fails) signal(h, "Signal 2");
      h.advance(batch);
      await h.restart();
      h.advance(hour);
      expect((await h.conversation()).coordinator).toMatchObject({ model: "large", status: "closed" });
      expect(sessions(h)).toBe(before);
      expect(queued(h)).toHaveLength(1);
      await h.send("Go on");
      await until("delivered update", () => !queued(h).length || undefined);
      await h.status("idle");
      expect(sessions(h)).toBe(before + 1);
    } finally { await h.close(); }
  });
}

sandboxTest("a lost process of the limited session doesn't end the wait", async () => {
  const h = await harness();
  try {
    const { failed } = await reviewing(h, 2 * hour);
    const sessionId = failed.coordinator!.sessionId!;
    h.engine.coordinator.event(h.project, sessionId, { kind: "error", message: "Agent exited" });
    h.engine.coordinator.event(h.project, sessionId, { kind: "status", status: "error", detail: "Agent exited" });
    h.advance(1000);
    expect(await h.conversation()).toEqual(failed);
    expect(records(h)[0].item.state).toBe("reviewing");
  } finally { await close(h); }
});

sandboxTest("a waiting review can be merged after the usual confirmation", async () => {
  const h = await harness();
  try {
    await reviewing(h, 2 * hour);
    const { id, candidateSha } = await item(h, 1, ({ state }) => state === "reviewing");
    const land = `/projects/${h.project.id}/tasks/${id}/land`;
    expect((await h.api("POST", land, 409, { candidateSha, confirmChecksUnavailable: true })).code).toBe("unreviewed_confirmation_required");
    await h.api("POST", land, 202, { candidateSha, confirmUnreviewed: true, confirmChecksUnavailable: true });
    await item(h, 1, ({ state }) => state === "landed");
    await recoverTurns(h);
    h.advance(2 * hour);
    await until("no waiting work", () => !queued(h).length || undefined);
    expect(reviews(h)).toHaveLength(1);
  } finally { await close(h); }
});

sandboxTest("a review that meets a limit without a reset time is released as not reviewed", async () => {
  const h = await harness();
  try {
    await reviewing(h);
    await item(h, 1, ({ state }) => state === "ready");
    expect(verdicts(h, 1)).toEqual(["not_reviewed"]);
  } finally { await close(h); }
});

sandboxTest("a spend limit is a quota error by its code", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await failTurns(h, "Your project has reached its monthly spend limit", undefined, -32003);
    await h.send("Plan the export");
    expect((await h.status("error")).coordinator).toMatchObject({ detail: "quota", quotaError: { model: "small", code: "choose_another_model" } });
  } finally { await h.close(); }
});
