import { expect } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { coordinatorConfigurationChangedSchema, selectCoordinatorResponseSchema, type AgentSettings, type CoordinatorConfigurationChange } from "@ygg/protocol";
import {
  carrying, failTurns, harness, holdStartup, refusedModel, releaseStartup, sandboxTest, startupEntered, until, type Harness,
} from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const code = "coordinator_configuration_changed";
const changes: CoordinatorConfigurationChange[] = [{ kind: "address", name: "FIXTURE_ENDPOINT", change: "changed" }];
const reported = { errorCode: code, configurationChanges: changes } as const;
const workers = [{ profileId: "default:codex" }];
const endpoint = (host: string) => [{ key: "FIXTURE_ENDPOINT", value: `https://person:hunter2@${host}.test`, secret: false }];

async function createProfile(h: Harness) {
  const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: endpoint("first") }) as { id: string };
  return id;
}
/** A live coordinator that already has the project's context from an earlier message. */
async function configured(h: Harness) {
  const id = await createProfile(h);
  await h.select("small", id);
  await h.send("Hello");
  await h.status("idle");
  return id;
}
const edit = (h: Harness, id: string, host = "second") => h.api("PATCH", `/profiles/${id}`, 200, { env: endpoint(host) });
const saveAgents = (h: Harness, orchestration: AgentSettings["orchestration"]) =>
  h.api("PATCH", `/projects/${h.project.id}/settings`, 200, { agents: { orchestration } });
const refused = async (h: Harness, path = `${h.path}/messages`, body: unknown = { text: "Refused context" }) =>
  coordinatorConfigurationChangedSchema.parse(await h.api("POST", path, 409, body));
const coordinatorSessions = (h: Harness) => h.store.listSessions().filter(session => session.role === "coordinator");
/** Everything a request could leave behind in the project. */
function stored(h: Harness) {
  const { m8 } = h.store;
  const { id } = h.project;
  return structuredClone({
    project: m8.project(id), events: h.store.replayEvents().length,
    ...Object.fromEntries((["entries", "turns", "messages", "decisions", "coordinatorQuestions", "tasks"] as const)
      .map(name => [name, m8[name].list(id)])),
  });
}

sandboxTest("a settings save that keeps the coordinator choice doesn't confirm an edited profile", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    const { coordinator } = await h.conversation();
    const choice = { profileId, model: "small" };
    await edit(h, profileId);
    for (const orchestration of [{ coordinator: choice, workers }, { coordinator: choice }]) {
      expect(await saveAgents(h, orchestration)).toMatchObject({ settings: { agents: { orchestration }, coordinatorProfileId: profileId } });
      await refused(h);
      expect((await h.conversation()).coordinator).toEqual(coordinator);
      expect(h.store.getSession(coordinator!.sessionId!)?.status).toBe("idle");
    }
    // The app defaults don't reach a project that already has its own coordinator.
    await h.api("PATCH", "/settings/agents", 200, { orchestration: { coordinator: choice, workers } });
    await refused(h);
    await h.restart();
    await saveAgents(h, { coordinator: choice, workers });
    await refused(h);
    expect(h.prompts()).toHaveLength(1);
    expect(coordinatorSessions(h)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a worker-list save keeps a running turn and needs no new check of the coordinator", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.send("hold at coordinator approval");
    const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    await h.api("PATCH", `/profiles/${profileId}`, 200, { env: [{ key: "FAKE_AUTH_STATE", value: "unauthenticated", secret: false }] });
    await h.api("POST", `/profiles/${profileId}/check`, 200);
    const { coordinator } = await h.conversation();
    await saveAgents(h, { coordinator: { profileId, model: "small" }, workers });
    expect((await h.conversation()).coordinator).toEqual(coordinator);
    await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
    await h.status("idle");
    // Selecting it is about the coordinator, so that still needs a signed-in profile.
    expect(await h.api("PUT", `${h.path}/coordinator`, 409, { profileId, model: "small" }))
      .toEqual({ error: expect.stringContaining("Sign in") });
    await refused(h);
  } finally { await h.close(); }
});

sandboxTest("selecting the same coordinator confirms its new configuration, and the message is sent once", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    const before = await h.conversation();
    await edit(h, profileId);
    expect(await refused(h, undefined, { text: "Send this", anchors: [{ featureId: "one", boardRev: 1 }] }))
      .toEqual({ code, changes, error: expect.stringContaining("configuration changed") });
    const confirmed = selectCoordinatorResponseSchema.parse(await h.select("small", profileId));
    expect(confirmed.conversation.coordinator).toMatchObject({ profileId, model: "small", sessionId: null, status: "closed" });
    const sent = await h.send("Send this");
    expect((await h.status("idle")).coordinator?.sessionId).not.toBe(before.coordinator?.sessionId);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    expect(coordinatorSessions(h)).toHaveLength(2);
    // A second edit needs its own confirmation.
    await edit(h, profileId, "third");
    await refused(h);
  } finally { await h.close(); }
});

sandboxTest("a project without its own coordinator takes the current configuration once, with its first message", async () => {
  const h = await harness();
  try {
    const profileId = await createProfile(h);
    const orchestration = { coordinator: { profileId, model: "small" }, workers };
    await h.api("PATCH", "/settings/agents", 200, { orchestration });
    await edit(h, profileId);
    const sent = await h.send("First message");
    await h.status("idle");
    expect(carrying(h, sent.seq)).toHaveLength(1);
    await edit(h, profileId, "third");
    await saveAgents(h, orchestration);
    await refused(h);
  } finally { await h.close(); }
});

sandboxTest("a changed coordinator choice in the settings keeps its behaviour after an edited profile", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    const other = await createProfile(h);
    await edit(h, other, "elsewhere");
    await edit(h, profileId);
    // Another profile with another configuration still asks first.
    expect(await h.api("PATCH", `/projects/${h.project.id}/settings`, 409, { agents: { orchestration: { coordinator: { profileId: other } } } }))
      .toMatchObject({ code: "provider_change_confirmation_required", fromProfileId: profileId, toProfileId: other });
    await refused(h);
    // Another model on the same profile is a choice about the coordinator and confirms it.
    await saveAgents(h, { coordinator: { profileId, model: "large" }, workers });
    expect((await h.conversation()).coordinator).toMatchObject({ model: "large", sessionId: null, status: "closed" });
    await h.send("Use the other model");
    expect((await h.status("idle")).coordinator?.model).toBe("large");
  } finally { await h.close(); }
});

sandboxTest("a refused message, answer or redirect leaves nothing behind, and each works after the confirmation", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.api("PATCH", `/projects/${h.project.id}/settings`, 200, { maxConcurrentTasks: 1 });
    const task = (title: string) => ({ name: "create_task", args: { title, brief: "hold", profileId: "default:codex" } });
    const stopWakes = h.treatTurnsAsWakes();
    await h.send(`M8 ${JSON.stringify([
      { name: "ask_question", args: { text: "Which format?" } }, task("Working"), task("Queued"), task("Third"),
    ])}`);
    const [question, decision] = await until("question and Task confirmation", async () => {
      const cards = (await h.history()).pendingDecisions;
      return cards?.length === 2 ? cards : undefined;
    });
    await h.status("idle");
    stopWakes();
    const working = () => h.store.m8.tasks.list(h.project.id).find(({ item }) => item.number === 1 && item.state === "working" && item.sessionId);
    await until("working Task", working);
    const routed = await h.send("#2 this is for the coordinator");
    const { entries } = await h.history();
    const route = entries.find(entry => entry.kind === "card" && entry.card.kind === "task_routed" && entry.card.messageId === routed.id)!;
    const queued = h.store.m8.tasks.list(h.project.id).find(({ item }) => item.number === 2)!.item;
    const reassign = `/projects/${h.project.id}/tasks/${queued.id}/reassign`;
    const redirect = { routeCardId: route.id, target: "coordinator" };

    await edit(h, profileId);
    const waiting = await h.listen();
    const before = stored(h);
    const requests: [string, unknown][] = [
      [`${h.path}/messages`, { text: "Use CSV", anchors: [{ featureId: "one", boardRev: 1 }] }],
      [`${h.path}/messages`, { text: "#2 stays with the coordinator", route: "coordinator" }],
      [`${h.path}/cards/${question.id}/answer`, { text: "CSV" }],
      [`${h.path}/cards/${decision.id}/answer`, { text: "confirm" }],
      [`${h.path}/cards/${decision.id}/answer`, { text: "decline" }],
      [reassign, redirect],
    ];
    for (const [path, body] of requests) await refused(h, path, body);
    expect(stored(h)).toEqual(before);
    expect(waiting()).toEqual([]);

    await h.select("small", profileId);
    const answer = await h.api("POST", `${h.path}/cards/${question.id}/answer`, 202, { text: "CSV" });
    await h.status("idle");
    expect(carrying(h, answer.seq)).toHaveLength(1);
    await h.api("POST", reassign, 200, redirect);
    await until("redirected message", () => h.prompts().find(({ text }) => text === "#2 this is for the coordinator"));
    await h.api("POST", `${h.path}/cards/${decision.id}/answer`, 202, { text: "confirm" });
    expect(h.store.m8.tasks.list(h.project.id)).toHaveLength(3);
  } finally { await h.close(); }
});

sandboxTest("a wake that meets an edited profile sends nothing and reports the code until the person confirms", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.send(`M8 ${JSON.stringify([
      { name: "create_task", args: { title: "Finish later", brief: "gate:note.txt", profileId: "default:codex" } },
    ])}`);
    await until("working Task", () => h.store.m8.tasks.list(h.project.id).find(({ item }) => item.state === "working"));
    await h.status("idle");
    await h.listen();
    const prompts = h.prompts();
    await edit(h, profileId);
    await writeFile(`${h.project.path}.release`, "");
    const failed = await h.status("error");
    expect(failed).toMatchObject({ coordinator: { errorCode: code, detail: expect.stringContaining("configuration changed") }, waitingMessageIds: [] });
    expect(JSON.stringify(failed)).not.toContain("hunter2");
    expect(h.conversations().at(-1)?.coordinator).toEqual(failed.coordinator);
    expect(h.prompts()).toEqual(prompts);
    expect(coordinatorSessions(h)).toHaveLength(1);
    // Late news from the old session must not replace the reason.
    for (const event of [{ kind: "status", status: "idle", detail: "background" }, { kind: "error", message: "Late failure" },
      { kind: "status", status: "error", detail: "Agent process exited (1)" }] as const) {
      h.engine.coordinator.event(h.project, failed.coordinator!.sessionId!, event);
    }
    expect((await h.conversation()).coordinator).toEqual(failed.coordinator);

    // Neither a restart, another wake nor a worker-list save delivers it or hides the reason.
    await h.restart();
    await saveAgents(h, { coordinator: { profileId, model: "small" }, workers });
    h.engine.tick();
    expect((await h.conversation()).coordinator).toMatchObject({ status: "error", errorCode: code });
    expect(await h.refusedStart()).toBe("no_waiting_messages");
    expect(h.prompts()).toEqual(prompts);

    const { conversation } = await h.select("small", profileId);
    expect(conversation.coordinator).toMatchObject({ status: "closed", sessionId: null });
    expect(conversation.coordinator.errorCode).toBeUndefined();
    await h.send("Go on");
    expect((await h.status("idle")).coordinator?.errorCode).toBeUndefined();
  } finally {
    await rm(`${h.project.path}.release`, { force: true });
    await h.close();
  }
});

sandboxTest("a message that already waits is delivered once after a restart, the same selection and a start", async () => {
  const h = await harness();
  try {
    const profileId = await createProfile(h);
    await h.select(refusedModel, profileId);
    const sent = await h.send("Waiting");
    const failed = await h.status("error");
    expect(failed.coordinator?.errorCode).toBeUndefined();
    await h.select("small", profileId);
    await edit(h, profileId);
    expect(await h.refusedStart()).toBe(code);
    // The refused start changed nothing, so a new session still waits for the person after the restart.
    await h.restart();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed", errorCode: code }, waitingMessageIds: [sent.id] });

    await h.select("small", profileId);
    const started = await h.start();
    expect(started.coordinator?.errorCode).toBeUndefined();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    expect(await h.refusedStart()).toBe("no_waiting_messages");
  } finally { await h.close(); }
});

sandboxTest("an automatic start after a restart reports the code and keeps the message waiting", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.send("hold at coordinator approval");
    await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    const behind = await h.send("Behind the running turn");
    await edit(h, profileId);
    const prompts = h.prompts();
    await h.restart();
    expect(await h.status("error")).toMatchObject({ coordinator: { errorCode: code }, waitingMessageIds: [behind.id] });
    expect(h.prompts()).toEqual(prompts);
    expect(await h.refusedStart()).toBe(code);
    await h.select("small", profileId);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, behind.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a profile edited while the coordinator starts gets no context and reports the code", async () => {
  const h = await harness();
  try {
    const profileId = await createProfile(h);
    await h.select("small", profileId);
    await holdStartup(h);
    const sent = await h.send("Sent before the edit");
    await startupEntered(h);
    await edit(h, profileId);
    await saveAgents(h, { coordinator: { profileId, model: "small" }, workers });
    await releaseStartup(h);
    expect(await h.status("error")).toMatchObject({ coordinator: { errorCode: code }, waitingMessageIds: [sent.id] });
    expect(h.prompts()).toEqual([]);
    expect(await h.refusedStart()).toBe(code);
    await h.select("small", profileId);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("selecting the coordinator clears the reported code when the profile got its old configuration back", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.send("hold at coordinator approval");
    const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    const behind = await h.send("Behind the running turn");
    await edit(h, profileId);
    await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
    expect(await h.status("error")).toMatchObject({ coordinator: { errorCode: code }, waitingMessageIds: [behind.id] });
    await edit(h, profileId, "first");
    const { conversation } = await h.select("small", profileId);
    expect(conversation.coordinator.status).toBe("closed");
    expect(conversation.coordinator.errorCode).toBeUndefined();
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, behind.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("an edited profile is reported while a message waits, without a start, until it is undone or confirmed", async () => {
  const h = await harness();
  try {
    const profileId = await createProfile(h);
    await h.select(refusedModel, profileId);
    const sent = await h.send("Waiting");
    const failed = await h.status("error");
    await h.listen();
    const last = () => h.conversations().at(-1);
    const reports = async (coordinator: object) => {
      const current = await h.conversation();
      expect(current.coordinator).toEqual(coordinator as typeof current.coordinator);
      expect(current.waitingMessageIds).toEqual([sent.id]);
    };

    // An error keeps its own reason next to the code. Open pages get both when the profile is saved.
    await edit(h, profileId);
    await reports({ ...failed.coordinator, ...reported });
    await until("pushed change", () => last()?.coordinator?.errorCode);
    expect(last()?.coordinator).toEqual({ ...failed.coordinator!, ...reported });
    await edit(h, profileId, "first");
    await reports(failed.coordinator!);
    await until("pushed undo", () => !last()?.coordinator?.errorCode || undefined);
    expect(last()?.coordinator).toEqual(failed.coordinator!);

    // The same for a coordinator that is only closed.
    const { conversation: { coordinator: closed } } = await h.select("small", profileId);
    await edit(h, profileId);
    await reports({ ...closed, ...reported });
    await h.restart();
    await h.listen();
    await reports({ ...closed, ...reported });
    // A save that is not about the coordinator answers with it as well.
    await saveAgents(h, { coordinator: { profileId, model: "small" }, workers });
    await reports({ ...closed, ...reported });
    expect(await h.refusedStart()).toBe(code);
    expect(h.prompts()).toEqual([]);
    expect(JSON.stringify([await h.history(), h.conversations()])).not.toMatch(/hunter2|second\.test/);

    const { conversation } = await h.select("small", profileId);
    expect(conversation.coordinator).toEqual(closed);
    expect((await h.start()).coordinator?.errorCode).toBeUndefined();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, sent.seq)).toHaveLength(1);
    // With nothing waiting it is reported once the coordinator isn't running, because the next message won't start it.
    await edit(h, profileId, "third");
    expect((await h.conversation()).coordinator?.errorCode).toBeUndefined();
    await h.restart();
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "closed", ...reported }, waitingMessageIds: [] });
    await edit(h, profileId);
    expect((await h.conversation()).coordinator?.errorCode).toBeUndefined();
  } finally { await h.close(); }
});

sandboxTest("undoing an edit that an automatic start met clears the code and its reason, and a start delivers the message", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await h.send("hold at coordinator approval");
    const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    const behind = await h.send("Behind the running turn");
    await edit(h, profileId);
    // A running coordinator is not in trouble yet.
    expect((await h.conversation()).coordinator).toMatchObject({ status: "awaiting_approval" });
    expect((await h.conversation()).coordinator?.errorCode).toBeUndefined();
    await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
    expect((await h.status("error")).coordinator?.errorCode).toBe(code);
    await edit(h, profileId, "first");
    const undone = await h.conversation();
    expect(undone).toMatchObject({ coordinator: { status: "closed", detail: expect.not.stringContaining("changed") }, waitingMessageIds: [behind.id] });
    expect(undone.coordinator?.errorCode).toBeUndefined();
    await edit(h, profileId, "third");
    expect((await h.conversation()).coordinator).toMatchObject({ status: "error", errorCode: code, detail: expect.stringContaining("configuration changed") });
    await edit(h, profileId, "first");
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    expect(carrying(h, behind.seq)).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a failed turn's message is reported with an edited profile, and a deleted profile doesn't break the conversation", async () => {
  const h = await harness();
  try {
    const profileId = await configured(h);
    await failTurns(h);
    const sent = await h.send("Failing");
    const failed = await h.status("error");
    expect(failed.waitingMessageIds).toEqual([sent.id]);
    await edit(h, profileId);
    expect((await h.conversation()).coordinator).toEqual({ ...failed.coordinator!, ...reported });
    await h.api("DELETE", `/profiles/${profileId}`, 204);
    expect(await h.conversation()).toMatchObject({ coordinator: { status: "error" }, waitingMessageIds: [sent.id] });
  } finally { await h.close(); }
});
