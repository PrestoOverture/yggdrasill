import { expect, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { conversationMessageEntrySchema, type SendConversationMessageRequest } from "@ygg/protocol";
import { bindTestsPrompt, draftBoardPrompt } from "../src/board/draft-prompt.js";
import { loadBoard } from "../src/board/files.js";
import { carrying, harness, limitUntil, recoverTurns, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const draft = { text: "请起草看板并绑定现有测试。", intent: "draft_board" } as const;
const bind = { text: "Bind the existing tests.", intent: "bind_tests" } as const;
const send = async (h: Harness, request: SendConversationMessageRequest) =>
  conversationMessageEntrySchema.parse(await h.api("POST", `${h.path}/messages`, 202, request));

test("Board actions accept no client instructions and require the coordinator", async () => {
  const h = await harness();
  try {
    const path = `${h.path}/messages`;
    await h.api("POST", path, 400, { ...draft, instructions: "extra" });
    await h.api("POST", path, 400, { ...draft, intent: "something_else" });
    expect(await h.api("POST", path, 409, draft)).toMatchObject({ code: "coordinator_required" });
    const { id } = await h.api("POST", "/profiles", 201, { agentId: "claude", name: "Gateway", env: [] }) as { id: string };
    await h.select("small", id);
    await h.api("PATCH", `/profiles/${id}`, 200, { env: [{ key: "PLAIN", value: "changed", secret: false }] });
    expect(await h.api("POST", path, 409, bind)).toMatchObject({ code: "coordinator_configuration_changed" });
    expect((await h.history()).entries).toEqual([]);
    expect(h.store.listSessions()).toEqual([]);
  } finally { await h.close(); }
});

test("old drafts load as closed with their history and no pending approval, even after another restart", async () => {
  const h = await harness();
  try {
    const base = { projectId: h.project.id, title: "Draft board", agentId: "claude", profileId: "default:claude",
      cwd: h.project.path, createdAt: new Date().toISOString() };
    for (const status of ["starting", "idle", "running", "awaiting_approval", "interrupted", "error"] as const) {
      h.store.saveSession({ ...base, id: status, status });
      if (status !== "starting") h.store.appendEvent(status, {
        kind: "user_message", text: "The live board can have local edits that are absent from the checkout.",
      });
    }
    h.store.appendEvent("awaiting_approval", { kind: "approval_request", requestId: "read", title: "Read", options: [] });
    h.store.saveSession({ ...base, id: "manual", status: "idle" });
    h.store.appendEvent("manual", { kind: "user_message", text: "Summarize the project." });
    await h.restart();
    const sessions = h.store.listSessions(h.project.id);
    expect(sessions.filter(s => s.id !== "manual").map(s => s.status)).toEqual(Array(6).fill("closed"));
    expect(h.store.getSession("manual")?.status).toBe("idle");
    const history = () => h.store.replayEvents(0, "awaiting_approval").map(({ event }) => event);
    const events = history();
    expect(events).toMatchObject([
      { kind: "user_message" }, { kind: "approval_request" },
      { kind: "approval_resolved", requestId: "read", optionId: null }, { kind: "status", status: "closed" },
    ]);
    await h.api("POST", "/sessions/idle/resume", 409);
    await h.restart();
    expect(history()).toEqual(events);
    expect((await h.history()).entries).toEqual([]);
  } finally { await h.close(); }
});

sandboxTest("a draft starts the selected coordinator with one localized line and server guidance", async () => {
  const h = await harness();
  try {
    await h.select("large");
    expect(h.store.listSessions()).toEqual([]);
    const sent = await send(h, draft);
    expect(sent.message).toEqual({ role: "user", anchors: [], ...draft });
    const { coordinator } = await h.status("idle");
    expect(h.store.listSessions()).toMatchObject([{ id: coordinator!.sessionId, role: "coordinator", model: "large" }]);
    const [prompt] = carrying(h, sent.seq);
    expect(prompt.text.split(draft.text)).toHaveLength(2);
    expect(prompt.text).toContain(draftBoardPrompt);
    expect(prompt.text).not.toContain(bindTestsPrompt);
    // What get_board would answer first is there already.
    expect(prompt.text).toContain('{"rev":0,"note":"This project has no Board yet.');
    expect(prompt.text).toContain('"files":["tracked.txt"]');
    const { entries, pendingDecisions } = await h.history();
    expect(entries.filter(entry => entry.kind === "message" && entry.message.role === "user")).toEqual([sent]);
    expect(pendingDecisions).toEqual([]);
    expect(JSON.stringify(entries)).not.toContain("apply_board_changes");

    // The same words typed in the composer have no attached instructions.
    await h.send(draft.text);
    await h.status("idle");
    expect(h.prompts().at(-1)?.text).toBe(draft.text);
    expect(h.store.listSessions()).toHaveLength(1);
  } finally { await h.close(); }
});

sandboxTest("a draft on the live coordinator can inspect and write the Board without an approval", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    const { coordinator } = await h.status("idle");
    const text = "M8 " + JSON.stringify([
      { name: "inspect", args: { command: "cat tracked.txt && git ls-files" } },
      { name: "apply_board_changes", args: { expectedRev: 0, changes: [
        { op: "upsert_feature", featureId: "grid", title: "Draw a grid" },
      ] } },
    ]);
    await send(h, { text, intent: "draft_board" });
    // The turn starts once the Board was looked for.
    await until("the draft", () => h.prompts().at(-1)?.text.startsWith(text) || undefined);
    expect((await h.status("idle")).coordinator?.sessionId).toBe(coordinator!.sessionId);
    expect(h.prompts().at(-1)?.text).toContain(draftBoardPrompt);
    const { entries } = await h.history();
    expect(entries.some(entry => entry.kind === "card")).toBeFalse();
    expect(entries.some(entry => entry.kind === "message" && entry.message.role === "coordinator" &&
      entry.message.text.includes("main checkout"))).toBeTrue();
    expect((await loadBoard(h.project.path)).features[0].id).toBe("grid");
    await send(h, draft);
    await until("another draft", () => h.prompts().at(-1)?.text.startsWith(draft.text) || undefined);
    await h.status("idle");
    expect(h.prompts().at(-1)?.text).not.toContain("This project has no Board yet");
  } finally { await h.close(); }
});

sandboxTest("Board requests wait together for the coordinator even if their text looks like a Task address or approval", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send("hold at coordinator approval");
    const card = await until("approval", async () => (await h.history()).pendingDecisions?.[0]);
    const first = await send(h, { ...draft, text: "#99 Draft the Board." });
    const second = await send(h, { ...bind, text: "Yes" });
    expect((await h.conversation()).waitingMessageIds).toEqual([first.id, second.id]);
    expect((await h.history()).pendingDecisions).toEqual([card]);
    await h.api("POST", `${h.path}/cards/${card.id}/approval`, 200, { optionId: "allow-current" });
    await until("both messages delivered", () => carrying(h, second.seq)[0]);
    await h.status("idle");
    const [turn] = carrying(h, first.seq);
    expect(carrying(h, second.seq)).toEqual([turn]);
    expect(turn.text).toContain(`Person message ${first.seq}\n#99 Draft the Board.`);
    expect(turn.text).toContain(`Person message ${second.seq}\nYes`);
    expect(turn.text.split(draftBoardPrompt)).toHaveLength(2);
    expect(turn.text.split(bindTestsPrompt)).toHaveLength(2);
  } finally { await h.close(); }
});

sandboxTest("Stop ends a draft, keeps it out of the next delivery and allows a fresh request", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await writeFile(h.briefingGate, "");
    const sent = await send(h, draft);
    await until("draft delivered", () => carrying(h, sent.seq)[0]);
    await h.api("POST", `${h.path}/stop`, 200, { turnId: (await h.conversation()).coordinator?.activeTurnId });
    expect((await h.history()).entries[0]).toMatchObject({ id: sent.id, message: { stopped: true, ...draft } });
    expect((await h.conversation()).waitingMessageIds).toEqual([]);
    await rm(h.briefingGate);
    const next = await send(h, draft);
    await h.status("idle");
    expect(carrying(h, sent.seq)).toHaveLength(1);
    expect(carrying(h, next.seq)[0].text.split(draftBoardPrompt)).toHaveLength(2);
  } finally { await h.close(); }
});

sandboxTest("a limit, restart and change of model keep a binding request and its anchors intact", async () => {
  const h = await harness();
  try {
    await h.select("small");
    const resetsAt = await limitUntil(h, 3600_000);
    const anchors = [{ featureId: "grid", boardRev: 3 }];
    const request = { ...bind, anchors, route: "coordinator" as const };
    const sent = await send(h, request);
    expect(await h.status("error")).toMatchObject({ waitingMessageIds: [sent.id], coordinator: { quotaError: { resetsAt } } });
    await h.restart();
    await recoverTurns(h);
    await h.select("large");
    expect((await h.conversation()).waitingMessageIds).toEqual([sent.id]);
    await h.start();
    expect((await h.status("idle")).waitingMessageIds).toEqual([]);
    const prompts = carrying(h, sent.seq);
    expect(prompts).toHaveLength(2);
    for (const { text } of prompts) {
      expect(text).toContain(`${bind.text}\n\nBoard anchors: ${JSON.stringify(anchors)}`);
      expect(text.split(bindTestsPrompt)).toHaveLength(2);
      expect(text).not.toContain(draftBoardPrompt);
    }
    expect((await h.history()).entries[0]).toMatchObject({ id: sent.id, message: { ...bind, anchors } });
  } finally { await h.close(); }
});
