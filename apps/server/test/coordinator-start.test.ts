import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_MESSAGE_TEXT_LENGTH } from "@ygg/protocol";
import {
  carrying, failTurns, harness, holdStartup, profileId, recoverTurns, refusedModel, releaseStartup, sandboxTest, startupEntered, until,
  type Harness,
} from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

sandboxTest("a refused model keeps the message waiting with its reason, and one start delivers it once with a working model", async () => {
  const h = await harness();
  try {
    const waiting = await h.listen();
    await h.select(refusedModel);
    const sent = await h.send("Plan the export");
    const failed = await h.status("error");
    expect(failed.waitingMessageIds).toEqual([sent.id]);
    expect(failed.coordinator?.detail).toContain("verify the requested model");
    expect(h.prompts()).toEqual([]);

    // Starting again with the same model fails in the same way and still keeps one copy.
    expect(await h.start()).toMatchObject({ coordinator: { status: "starting" }, waitingMessageIds: [sent.id] });
    expect(await h.status("error")).toMatchObject({ coordinator: { detail: failed.coordinator?.detail }, waitingMessageIds: [sent.id] });

    const selected = await h.select("small");
    expect(selected.conversation).toMatchObject({ coordinator: { status: "closed", sessionId: null }, waitingMessageIds: [sent.id] });
    expect(waiting()).toEqual([[], [sent.id]]);
    const started = await h.start();
    expect(started).toMatchObject({ coordinator: { status: "starting", model: "small" }, waitingMessageIds: [sent.id] });
    expect(started.coordinator?.detail).toBeUndefined();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(waiting()).toEqual([[], [sent.id], []]);
    expect(h.prompts().map(prompt => prompt.coordinatorTurnKind)).toEqual(["briefing"]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    const { entries } = await h.history();
    expect(entries.map(entry => entry.kind === "message" && entry.message.text)).toEqual(["Plan the export", "Acknowledged"]);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
  } finally { await h.close(); }
});

sandboxTest("a start is refused with nothing waiting, while starting or active, and after a provider change", async () => {
  const h = await harness();
  try {
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    const profile = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Edited", env: [] }) as { id: string };
    await h.select(refusedModel, profile.id);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    const sent = await h.send("Hello");
    await h.status("error");

    await h.api("PATCH", `/profiles/${profile.id}`, 200, { env: [{ key: "FIXTURE_ENDPOINT", value: "https://other.test", secret: false }] });
    const refusal = await h.api("POST", `${h.path}/start`, 409);
    expect(refusal).toEqual({ code: "coordinator_configuration_changed",
      changes: [{ kind: "address", name: "FIXTURE_ENDPOINT", change: "added" }], error: expect.stringContaining("configuration changed") });
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "error" }, waitingMessageIds: [sent.id] });
    expect(h.store.listSessions().filter(session => session.status !== "error")).toEqual([]);

    // Selecting the coordinator again confirms its new configuration.
    await h.select("small", profile.id);
    await holdStartup(h);
    await h.start();
    await startupEntered(h);
    expect(await h.refusedStart()).toBe("coordinator_active");
    await writeFile(h.briefingGate, "");
    await releaseStartup(h);
    await h.status("running");
    expect(await h.refusedStart()).toBe("coordinator_active");
    const later = await h.send("Queued behind the running turn");
    expect((await h.conversation()).waitingMessageIds).toEqual([later.id]);
    expect(await h.refusedStart()).toBe("coordinator_active");
  } finally { await h.close(); }
});

sandboxTest("two start requests at once start one session", async () => {
  const h = await harness();
  try {
    await h.select(refusedModel);
    const sent = await h.send("Only once");
    await h.status("error");
    await h.select("small");
    const before = h.store.listSessions().length;
    const responses = await Promise.allSettled([h.start(), h.start()]);
    expect(responses.map(response => response.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String(responses.flatMap(response => response.status === "rejected" ? [response.reason] : [])[0])).toContain("coordinator_active");
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(h.store.listSessions()).toHaveLength(before + 1);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("the waiting messages survive a restart and leave out wakes and Task messages", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello"); // The first message arrives in the briefing, where the fixture calls no tools.
    await h.status("idle");
    await h.send('M8 [{"name":"create_task","args":{"title":"Held","brief":"hold","profileId":"default:codex"}}]');
    await until("held Task", () => h.store.m8.tasks.list(h.project.id).find(({ item }) => item.sessionId && item.state === "working"));
    await h.status("idle");
    await h.send("#1 a message to the Task");
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    expect(await h.refusedStart()).toBe("no_waiting_messages");

    await h.select(refusedModel);
    const sent = await h.send("Still waiting after the restart");
    await h.status("error");
    await h.select("small");
    const id = randomUUID();
    h.store.m8.turns.set(h.project.id, id, { id, chainId: id, kind: "wake", state: "queued", availableAt: 0, text: "" });
    expect((await h.conversation()).waitingMessageIds).toEqual([sent.id]);
    await h.restart();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: [sent.id] });
    await h.start();
    await until("delivery", async () => !(await h.conversation()).waitingMessageIds?.length || undefined);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("Stop discards the waiting message it started with and keeps later ones, live", async () => {
  const h = await harness();
  try {
    const waiting = await h.listen();
    await h.select("small");
    await holdStartup(h);
    const first = await h.send("Discard this");
    await startupEntered(h);
    const second = await h.send("Keep this");
    const { coordinator, waitingMessageIds } = await h.conversation();
    expect(waitingMessageIds).toEqual([first.id, second.id]);
    await h.api("POST", `${h.path}/stop`, 200, { turnId: coordinator?.activeTurnId });
    expect((await h.conversation()).waitingMessageIds).toEqual([second.id]);
    await releaseStartup(h);
    // The later message waits for the next start, here the person's.
    await until("start after Stop settled", () => h.start().catch(() => undefined));
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, first.seq)).toEqual([]);
    expect(carrying(h, second.seq)).toHaveLength(1);
    // A message to a live session leaves the list when its own turn starts.
    const third = await h.send("Delivered to the live session");
    await until("third delivery", () => h.prompts().find(({ text }) => text === "Delivered to the live session"));
    await h.status("idle");
    expect(waiting()).toEqual([[], [first.id], [first.id, second.id], [second.id], [], [third.id], []]);
  } finally { await h.close(); }
});

sandboxTest("an answer restored after an interrupted briefing waits again", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send('M8 [{"name":"ask_question","args":{"text":"Which format?"}}]');
    const card = await until("question", async () => (await h.history()).pendingDecisions?.[0]);
    await h.status("idle");
    await writeFile(h.briefingGate, "");
    await h.restart();
    const answer = await h.api("POST", `${h.path}/cards/${card.id}/answer`, 202, { text: "CSV" });
    await until("carried answer", () => h.store.m8.project(h.project.id).turn?.carried);
    // The turn starts before the agent has seen the gate. Removing it earlier would let the briefing finish.
    await until("held briefing", () => h.store.listSessions(h.project.id).some(({ id }) =>
      h.store.replayEvents(0, id).some(({ event }) => event.kind === "agent_message" && event.text.startsWith("Acknowledging the briefing"))) || undefined);
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    await rm(h.briefingGate);
    await holdStartup(h);
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual([answer.id]);
    await releaseStartup(h);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
  } finally { await h.close(); }
});

const label = "fixture-gateway-label";
const token = "fixture-secret-token";
const environment = [
  { key: "FAKE_AGENT_LABEL", value: label, secret: false }, { key: "FAKE_AGENT_TOKEN", value: token, secret: true },
];

sandboxTest("startup reasons are short and hide secrets and environment values, also after the profile changed", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway",
      env: [...environment, { key: "FAKE_LONG_STARTUP_ERROR", value: "enabled", secret: false }] }) as { id: string };
    await h.select(undefined, id);
    await holdStartup(h);
    const sent = await h.send("Hello");
    await startupEntered(h);
    // The held launch still has the old values, although a refused message has read the new ones since.
    await h.api("PATCH", `/profiles/${id}`, 200, { env: [] });
    await h.api("POST", `${h.path}/messages`, 409, { text: "Refused by the provider check" });
    await releaseStartup(h);
    const { coordinator, waitingMessageIds } = await h.status("error");
    expect(waitingMessageIds).toEqual([sent.id]);
    expect(coordinator?.detail).toMatch(/^Gateway •••• refused •••• detail .* … .*account is disabled$/);
    expect(coordinator?.detail?.length).toBeLessThanOrEqual(500);
    expect(JSON.stringify(await h.history())).not.toMatch(new RegExp(`${label}|${token}|hunter2`));
  } finally { await h.close(); }
});

sandboxTest("an unexpected error before a turn keeps its reason, and the message still waits", async () => {
  const h = await harness();
  try {
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: environment }) as { id: string };
    const { recentMessages } = h.store.m8;
    h.store.m8.recentMessages = () => { throw new Error(`disk I/O error near ${label} ${token}`); };
    await h.select(undefined, id);
    const first = await h.send("Hello");
    const failed = await h.status("error");
    expect(failed).toMatchObject({ waitingMessageIds: [first.id],
      coordinator: { detail: "Coordinator could not start a turn: disk I/O error near •••• ••••" } });
    h.store.m8.recentMessages = recentMessages;
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);

    // The same on a live session, before the agent accepts the person's own turn.
    const { get } = h.store.m8.entries;
    h.store.m8.entries.get = () => {
      h.store.m8.entries.get = get;
      throw new Error("database is locked");
    };
    const second = await h.send("Deliver me later");
    expect(await h.status("error")).toMatchObject({ waitingMessageIds: [second.id],
      coordinator: { detail: "Coordinator could not start a turn: database is locked" } });
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, second.seq)).toHaveLength(1);
    expect(h.prompts().some(({ text }) => text === "Deliver me later")).toBeFalse();
  } finally { await h.close(); }
});

for (const [text, detail] of [
  ["fail coordinator turn", "Gateway •••• rejected ••••"],
  ["exit coordinator", "Agent process exited (7): Lost ••••"],
] as const) {
  sandboxTest(`a turn that ends with an error keeps its reason, its message and the messages behind it: ${text}`, async () => {
    const h = await harness();
    try {
      const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: environment }) as { id: string };
      await h.select(undefined, id);
      await h.send("Hello");
      await h.status("idle");
      await h.send("hold at coordinator approval");
      const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
      const failing = await h.send(text);
      const behind = await h.send("Behind the failing turn");
      expect((await h.conversation()).waitingMessageIds).toEqual([failing.id, behind.id]);
      await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
      const failed = await h.status("error");
      expect(failed).toMatchObject({ coordinator: { detail }, waitingMessageIds: [failing.id, behind.id] });
      await h.start();
      expect((await h.status("idle")).waitingMessageIds).toEqual([]);
      // Both waited when the turn began, so the failed one took both, and one start delivers both once more.
      expect(carrying(h, failing.seq)).toHaveLength(2);
      expect(carrying(h, behind.seq)).toEqual(carrying(h, failing.seq));
    } finally { await h.close(); }
  });
}

const sessions = (h: Harness) => h.store.listSessions(h.project.id).length;
/** A live coordinator that answered one message. The next one fails in its own turn. */
async function failedTurn(h: Harness, reason?: string) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await failTurns(h, reason);
  const sent = await h.send("Plan the export");
  return { sent, failed: await h.status("error") };
}
/** One briefing that carried two messages and failed. */
async function failedBriefing(h: Harness, texts = ["First request", "Second request"]) {
  await h.select("small");
  await failTurns(h);
  await holdStartup(h);
  const first = await h.send(texts[0]!);
  await startupEntered(h);
  const second = await h.send(texts[1]!);
  await releaseStartup(h);
  return { first, second, failed: await h.status("error") };
}

sandboxTest("a message whose turn failed waits again, a restart leaves it alone, and one start delivers it once", async () => {
  const h = await harness();
  try {
    const waiting = await h.listen();
    const { sent, failed } = await failedTurn(h);
    expect(failed).toMatchObject({ coordinator: { detail: "API Error: 400 rejected" }, waitingMessageIds: [sent.id] });
    expect(waiting().at(-1)).toEqual([sent.id]);
    // The error text is in the conversation as a failure, and it answers nothing.
    expect((await h.history()).entries.at(-1)).toMatchObject({ message: { role: "coordinator", text: "API Error: 400 rejected", failure: true } });
    const before = sessions(h);
    await h.restart();
    h.engine.tick();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "error", detail: failed.coordinator?.detail }, waitingMessageIds: [sent.id] });
    expect(sessions(h)).toBe(before);

    // A second failure in the briefing keeps it waiting as well.
    await h.start();
    expect((await h.status("error")).waitingMessageIds).toEqual([sent.id]);
    await recoverTurns(h);
    expect((await h.start()).waitingMessageIds).toEqual([sent.id]);
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(2);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    await h.restart();
    await h.send("Something else");
    await h.status("idle");
    expect(carrying(h, sent.seq)).toHaveLength(2);
  } finally { await h.close(); }
});

sandboxTest("a failed briefing returns both messages it carried, and one start delivers both once", async () => {
  const h = await harness();
  try {
    const { first, second, failed } = await failedBriefing(h);
    expect(failed.waitingMessageIds).toEqual([first.id, second.id]);
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual([first.id, second.id]);
    await recoverTurns(h);
    const before = h.prompts().length;
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    const prompts = h.prompts().slice(before);
    expect(prompts).toHaveLength(1);
    for (const { seq } of [first, second]) expect(prompts[0]?.text).toContain(`Person message ${seq}\n`);
  } finally { await h.close(); }
});

sandboxTest("a new message after a failed turn delivers the failed one with it", async () => {
  const h = await harness();
  try {
    const { sent } = await failedTurn(h);
    await recoverTurns(h);
    const next = await h.send("Use CSV");
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    expect(carrying(h, sent.seq)).toEqual(carrying(h, next.seq));
    expect(await h.refusedStart()).toBe("no_waiting_messages");
  } finally { await h.close(); }
});

sandboxTest("Stop drops the messages of a repeated start, and before delivery only the message that started it", async () => {
  const h = await harness();
  try {
    const stop = async () => h.api("POST", `${h.path}/stop`, 200, { turnId: (await h.conversation()).coordinator?.activeTurnId });
    const { sent } = await failedTurn(h);
    await recoverTurns(h);
    await holdStartup(h);
    const next = await h.send("Stop only this one");
    await startupEntered(h);
    await stop();
    await releaseStartup(h);
    // The failed message is still the person's to start. It doesn't start a session by itself.
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: [sent.id] });

    await writeFile(h.briefingGate, "");
    await until("start after Stop settled", () => h.start().catch(() => undefined));
    await until("running briefing", () => h.store.m8.project(h.project.id).turn?.carried);
    await stop();
    await rm(h.briefingGate);
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed" }, waitingMessageIds: [] });
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    await h.restart();
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    const later = await h.send("Only the new request");
    await h.status("idle");
    const [prompt] = carrying(h, later.seq);
    expect(prompt?.text).not.toContain(`Person message ${sent.seq}\n`);
    expect(prompt?.text).not.toContain(`Person message ${next.seq}\n`);
  } finally { await h.close(); }
});

sandboxTest("a turn that failed on quota offers the same start", async () => {
  const h = await harness();
  try {
    const { sent, failed } = await failedTurn(h, "You're out of usage credits");
    expect(failed).toMatchObject({ coordinator: { detail: "quota", quotaError: { code: "choose_another_model" } }, waitingMessageIds: [sent.id] });
    await recoverTurns(h);
    await h.start();
    expect(await h.status("idle")).toMatchObject({ waitingMessageIds: [] });
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("failed messages that don't fit one briefing are each delivered once", async () => {
  const h = await harness();
  try {
    const large = (name: string) => name.padEnd(MAX_MESSAGE_TEXT_LENGTH, ".");
    const { first, second, failed } = await failedBriefing(h, [large("Older"), large("Newer")]);
    expect(failed.waitingMessageIds).toEqual([first.id, second.id]);
    // The omitted older message follows in its own turn once the newer one was answered.
    await recoverTurns(h);
    const before = h.prompts().length;
    await h.start();
    await until("both delivered", async () => (await h.conversation()).waitingMessageIds?.length === 0 && h.prompts().length === before + 2 || undefined);
    await h.status("idle");
    const [briefing, turn] = h.prompts().slice(before);
    expect(briefing?.text).toContain(`Person message ${second.seq}\n`);
    expect(briefing?.text).not.toContain(`Person message ${first.seq}\n`);
    expect(turn?.text).toStartWith("Older.");
  } finally { await h.close(); }
});

sandboxTest("an older message that fails in its own turn after a newer answer is still delivered", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await holdStartup(h);
    const older = await h.send("fail coordinator turn");
    await startupEntered(h);
    const omitted = await h.send("x".repeat(MAX_MESSAGE_TEXT_LENGTH));
    const newest = await h.send("y".repeat(MAX_MESSAGE_TEXT_LENGTH));
    await releaseStartup(h);
    expect((await h.status("error")).waitingMessageIds).toEqual([older.id, omitted.id]);
    await h.start();
    // It is older than the last answer, so it follows the briefing again, together with the message left out of it.
    await until("second failure", () => carrying(h, omitted.seq).length === 2 || undefined);
    expect((await h.status("error")).waitingMessageIds).toEqual([older.id, omitted.id]);
    expect(carrying(h, newest.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("an answer whose turn failed waits for the person after a restart, unlike one a crash interrupted", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send('M8 [{"name":"ask_question","args":{"text":"Which format?"}}]');
    const card = await until("question", async () => (await h.history()).pendingDecisions?.[0]);
    await h.status("idle");
    await h.restart();
    await failTurns(h);
    const answer = await h.api("POST", `${h.path}/cards/${card.id}/answer`, 202, { text: "CSV" });
    expect((await h.status("error")).waitingMessageIds).toEqual([answer.id]);
    const before = sessions(h);
    await recoverTurns(h);
    await h.restart();
    h.engine.tick();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "error" }, waitingMessageIds: [answer.id] });
    expect(sessions(h)).toBe(before);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, answer.seq).at(-1)?.text).toContain("Coordinator question answered:\nWhich format?");
  } finally { await h.close(); }
});

sandboxTest("a message behind a failed turn starts by itself after a restart, and its briefing carries both", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    const failing = await h.send("fail after coordinator approval");
    const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    const behind = await h.send("Behind the failing turn");
    await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
    expect((await h.status("error")).waitingMessageIds).toEqual([failing.id, behind.id]);
    await h.restart();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, failing.seq)).toHaveLength(1);
    expect(carrying(h, failing.seq)).toEqual(carrying(h, behind.seq));
  } finally { await h.close(); }
});

sandboxTest("Claude Code and Codex can be chosen as coordinator after a failed check, and one of them starts", async () => {
  const h = await harness();
  try {
    const profiles: string[] = [];
    await writeFile(`${h.startupGate}.fail`, "");
    for (const agentId of ["claude", "codex"]) {
      const { id } = await h.api("POST", "/profiles", 201, { agentId, name: `Unchecked ${agentId}`,
        env: [{ key: "FAKE_COORDINATOR_STARTUP_GATE", value: h.startupGate, secret: false }] });
      profiles.push(id);
      await holdStartup(h);
      const check = h.api("POST", `/profiles/${id}/check`, 200);
      await startupEntered(h);
      await releaseStartup(h);
      expect(await check).toMatchObject({ mcp: false, error: expect.any(String) });
    }
    expect((await h.api("GET", "/profiles/checks", 200)).checks).toHaveLength(2);
    for (const id of profiles) {
      const { settings } = await h.api("PATCH", "/settings/agents", 200, { orchestration: { coordinator: { profileId: id } } });
      expect(settings.orchestration.coordinator).toMatchObject({ profileId: id });
    }
    await h.select(undefined, profiles[0]);
    const sent = await h.send("Plan the export");
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("the briefing of a uv project says that its packages are installed and names pytest", async () => {
  if (!Bun.which("uv")) return;
  const h = await harness();
  try {
    await writeFile(join(h.project.path, "pyproject.toml"),
      '[project]\nname = "demo"\nversion = "0.1"\n[dependency-groups]\ndev = ["pytest"]\n');
    await writeFile(join(h.project.path, "uv.lock"), "version = 1\n");
    await h.select();
    await h.send("Hello");
    await h.status("idle");
    const briefing = h.prompts().find(prompt => prompt.coordinatorTurnKind === "briefing")!.text;
    expect(briefing).toContain("installs the packages of uv.lock");
    expect(briefing).toContain('pytest --junitxml=\\"$YGG_JUNIT_PATH\\"');
  } finally { await h.close(); }
});
