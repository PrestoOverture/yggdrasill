import { expect, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { MAX_MESSAGE_TEXT_LENGTH, type ConversationMessage } from "@ygg/protocol";
import { readableFailure, repeatsFailure } from "../src/agents/failure-text.js";
import {
  carrying, failTurns, harness, holdStartup, profileId, recoverTurns, releaseStartup, sandboxTest, startupEntered, until, type Harness,
} from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const messages = async (h: Harness) => (await h.history()).entries.flatMap(entry => entry.kind === "message" ? [entry.message] : []);
const stoppedTexts = async (h: Harness) => (await messages(h)).flatMap(message => message.role === "user" && message.stopped ? [message.text] : []);
const failures = (list: ConversationMessage[]) => list.flatMap(message => message.role === "coordinator" && message.failure ? [message.text] : []);
const stop = async (h: Harness) => h.api("POST", `${h.path}/stop`, 200, { turnId: (await h.conversation()).coordinator?.activeTurnId });
async function ready(h: Harness) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
}

sandboxTest("Stop marks the message of the stopped turn and not the one queued behind it, also after a restart", async () => {
  const h = await harness();
  try {
    await ready(h);
    await h.send("hold at coordinator approval");
    await until("running turn", async () => (await h.history()).pendingDecisions?.[0]);
    await h.send("Queued behind it");
    await holdStartup(h);
    await stop(h);
    expect(await stoppedTexts(h)).toEqual(["hold at coordinator approval"]);
    await releaseStartup(h);
    await h.status("idle");
    await h.restart();
    expect(await stoppedTexts(h)).toEqual(["hold at coordinator approval"]);
  } finally { await h.close(); }
});

sandboxTest("Stop marks every message that a briefing carried, and before delivery only the one that started it", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await holdStartup(h);
    await h.send("Started it");
    await startupEntered(h);
    await h.send("Came later");
    await stop(h);
    expect(await stoppedTexts(h)).toEqual(["Started it"]);
    await writeFile(h.briefingGate, "");
    await h.send("Came last");
    await releaseStartup(h);
    await until("running briefing", () => h.store.m8.project(h.project.id).turn?.carried);
    await stop(h);
    await rm(h.briefingGate);
    expect(await stoppedTexts(h)).toEqual(["Started it", "Came later", "Came last"]);
  } finally { await h.close(); }
});

sandboxTest("a stopped message that is delivered again loses its mark", async () => {
  const h = await harness();
  try {
    await ready(h);
    const held = await h.send("hold at coordinator approval");
    await until("running turn", async () => (await h.history()).pendingDecisions?.[0]);
    await stop(h);
    const { turns } = h.store.m8;
    const turn = turns.list(h.project.id).find(({ conversationMessageId }) => conversationMessageId === held.id)!;
    turns.set(h.project.id, turn.id, { ...turn, state: "queued" });
    await until("start after Stop settled", () => h.start().catch(() => undefined));
    await h.status("idle");
    expect(carrying(h, held.seq)).toHaveLength(1);
    expect(await stoppedTexts(h)).toEqual([]);
  } finally { await h.close(); }
});

const errorKind = { errorKind: "unknown" };
for (const [name, reason, data, reply, failure, detail] of [
  ["the error text as a reply", "Internal error: API Error: 400 rejected", errorKind, "API Error: 400 rejected", true, "API Error: 400 rejected"],
  ["the error text with its own data", "Internal error: API Error: 400 rejected", errorKind, 'API Error: 400 rejected {"type":"error"}', true, "API Error: 400 rejected"],
  ["half an answer", "Internal error: API Error: 400 rejected", errorKind, "The export has three", false, "API Error: 400 rejected"],
  ["the start of a word of the error", "API Error: 400 rejected", undefined, "API", false, "API Error: 400 rejected"],
  // Without a text of its own the error says nothing about the reply, which can be half an answer.
  ["half an answer before a bare error", "Internal error", undefined, "The export has three", false, "The export has three"],
] as const) {
  sandboxTest(`a turn that fails after ${name} ${failure ? "marks" : "doesn't mark"} it`, async () => {
    const h = await harness();
    try {
      await ready(h);
      await failTurns(h, reason, data, undefined, reply);
      await h.send("Plan the export");
      expect((await h.status("error")).coordinator?.detail).toBe(detail);
      expect((await messages(h)).at(-1)).toMatchObject({ role: "coordinator", text: reply });
      expect(failures(await messages(h))).toEqual(failure ? [reply] : []);
      await h.restart();
      expect(failures(await messages(h))).toEqual(failure ? [reply] : []);
    } finally { await h.close(); }
  });
}

sandboxTest("the conversation's reason is short while History keeps the whole error", async () => {
  const h = await harness();
  try {
    await ready(h);
    await failTurns(h, "Internal error: API Error: 400 rejected", errorKind);
    await h.send("Plan the export");
    const { coordinator } = await h.status("error");
    expect(coordinator?.detail).toBe("API Error: 400 rejected");
    expect(h.store.replayEvents(0, coordinator!.sessionId!).flatMap(({ event }) => event.kind === "error" ? [event.message] : []))
      .toEqual(['Agent prompt failed: Internal error: API Error: 400 rejected: {"errorKind":"unknown"}']);
  } finally { await h.close(); }
});

test("a readable failure has no technical prefix and no trailing data, unless nothing else is left", () => {
  for (const [text, readable] of [
    ["Agent prompt failed: API Error: 400 rejected", "API Error: 400 rejected"],
    ['Agent prompt failed: Internal error: API Error: 400 rejected: {"errorKind":"unknown"}', "API Error: 400 rejected"],
    ['Internal error: API Error: 400 {"type":"error","error":{"message":"x"}}: {"errorKind":"unknown"}', "API Error: 400"],
    // The recorded error is cut at its limit, so its data can be incomplete.
    ['Agent prompt failed: Internal error: Rejected: {"errorKind":"unknown","trace":"ab…', "Rejected"],
    ["Agent prompt failed: Internal error", "Internal error"],
    ['Agent prompt failed: Internal error: {"errorKind":"unknown"}', "Internal error"],
    ['Agent prompt failed: {"errorKind":"unknown"}', '{"errorKind":"unknown"}'],
    ["Agent prompt failed", "Agent prompt failed"],
    ["Unexpected token { in config [1]", "Unexpected token { in config [1]"],
    ['Field {"a":1} is not allowed', 'Field {"a":1} is not allowed'],
    ["Internal errors happened", "Internal errors happened"],
  ]) expect(readableFailure(text!)).toBe(readable!);
});

test("only a reply that is the error text repeats a failure", () => {
  const reason = 'Internal error: Request rejected: Overloaded: {"errorKind":"unknown"}';
  for (const reply of ["Overloaded", "Request rejected", " Request rejected:\nOverloaded\n"]) expect(repeatsFailure(reply, reason)).toBeTrue();
  for (const reply of ["", "Re", "The export has three parts", "The API answered: Request rejected: Overloaded"]) {
    expect(repeatsFailure(reply, reason)).toBeFalse();
  }
});

sandboxTest("a briefing contains a waiting message once, and its answered neighbours in the recent turns", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Answered question");
    await h.status("idle");
    await failTurns(h);
    const sent = await h.send("Waiting question");
    await h.status("error");
    await recoverTurns(h);
    await h.start();
    await h.status("idle");
    const [prompt] = carrying(h, sent.seq);
    expect(prompt!.text.split("Waiting question")).toHaveLength(2);
    const recent = prompt!.text.split("Recent conversation turns:\n")[1]!.split("\n\n")[0]!;
    expect(recent).toContain("Answered question");
    expect(recent).not.toContain("Waiting question");
  } finally { await h.close(); }
});

sandboxTest("a waiting message that doesn't fit the briefing stays in its recent turns", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await failTurns(h);
    await holdStartup(h);
    const older = await h.send("Older".padEnd(MAX_MESSAGE_TEXT_LENGTH, "."));
    await startupEntered(h);
    const newer = await h.send("Newer".padEnd(MAX_MESSAGE_TEXT_LENGTH, "."));
    await releaseStartup(h);
    await h.status("error");
    const briefing = h.prompts().at(-1)!.text;
    expect(briefing).toContain(`Person message ${newer.seq}\n`);
    expect(briefing).not.toContain(`Person message ${older.seq}\n`);
    const recent = briefing.split("Recent conversation turns:\n")[1]!.split("\n\n")[0]!;
    expect(recent).toContain("Older.");
    expect(recent).not.toContain("Newer.");
  } finally { await h.close(); }
});

sandboxTest("an empty model removes a profile's model, and an invalid one is still refused", async () => {
  const h = await harness();
  try {
    const create = (model: string, status = 201) => h.api("POST", "/profiles", status, { agentId: "claude", name: "Mine", model, env: [] });
    expect(await create("")).not.toHaveProperty("model");
    const { id, model } = await create("small") as { id: string; model: string };
    expect(model).toBe("small");
    await h.api("PATCH", `/profiles/${id}`, 400, { model: "not a model" });
    expect(await h.api("GET", `/profiles/${id}`, 200)).toMatchObject({ model: "small" });
    expect(await h.api("PATCH", `/profiles/${id}`, 200, { model: "" })).not.toHaveProperty("model");
    await h.restart();
    expect(await h.api("GET", `/profiles/${id}`, 200)).not.toHaveProperty("model");
    await h.select(undefined, id);
    await h.send("Hello");
    // The fixture's own default, as without a profile model.
    expect((await h.status("idle")).coordinator?.model).toBeUndefined();
  } finally { await h.close(); }
});

sandboxTest("a check with another model doesn't report it as the agent's default", async () => {
  const h = await harness();
  try {
    const check = (id: string, body?: unknown) => h.api("POST", `/profiles/${id}/check`, 200, body);
    // Claude Code is launched with the model. Codex gets it later, so its check still sees the default.
    const [claude, codex] = await Promise.all([check(profileId, { model: "large" }), check("default:codex", { model: "large" })]);
    expect(claude.models).toHaveLength(3);
    expect(claude).not.toHaveProperty("currentModel");
    expect(codex.currentModel).toBe("fixture-default");
    expect((await check(profileId)).currentModel).toBe("fixture-default");
    // Once known, it stays known.
    expect((await check(profileId, { model: "large" })).currentModel).toBe("fixture-default");
  } finally { await h.close(); }
});
