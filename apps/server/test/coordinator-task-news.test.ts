import { expect } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Board, WorkItem } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { failTurns, harness, recoverTurns, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const heard = "the person did this to Tasks themselves";
const records = (h: Harness) => h.store.m8.tasks.list(h.project.id);
const item = (h: Harness, number: number, state: WorkItem["state"]) => until(`Task #${number} ${state}`, () =>
  records(h).map(record => record.item).find(item => item.number === number && item.state === state));

async function tasks(h: Harness, count: number, featureIds?: string[]) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify(Array.from({ length: count }, () =>
    ({ name: "create_task", args: { title: "Draw the border", brief: "hold", profileId: "default:codex", featureIds } })))}`);
  await until("created Tasks", () => records(h).length === count || undefined);
  await h.status("idle");
}
const act = (h: Harness, task: WorkItem, action: "cancel" | "discard") =>
  h.api("POST", `/projects/${h.project.id}/tasks/${task.id}/${action}`, 200);
const direct = (h: Harness, task: WorkItem, text: string) =>
  h.api("POST", `/projects/${h.project.id}/tasks/${task.id}/message`, 202, { text });

/** Sends a message and returns what the coordinator got with it. */
async function ask(h: Harness, text: string) {
  await h.send(text);
  const prompt = await until(`prompt with ${text}`, () => h.prompts().find(prompt => prompt.text.includes(text)));
  await h.status("idle");
  await until("complete turn", () =>
    !h.store.m8.turns.list(h.project.id).some(turn => turn.state === "queued" || turn.state === "running") || undefined);
  return prompt.text;
}

async function board(h: Harness) {
  const sample = { layer: "intent" as const, text: "The border lines up" };
  await mkdir(join(h.project.path, ".yggdrasill"));
  await writeFile(join(h.project.path, ".yggdrasill/board.json"), JSON.stringify({ version: 1, rev: 1, features: [{
    id: "grid", title: "Grid", paths: [], behaviours: [],
    samples: [{ id: "border", ...sample }, { id: "bound", ...sample, covers: { file: "tracked.txt" } },
      { id: "seen", ...sample, layer: "inference" }],
  }] } satisfies Board));
  await gitLine(h.project.path, "add", "-A");
  await gitLine(h.project.path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Board");
}

sandboxTest("the next turn says once that the person cancelled a Task, and asks about behaviours without a test", async () => {
  const h = await harness();
  try {
    await board(h);
    await tasks(h, 1, ["grid"]);
    const task = await item(h, 1, "working");
    const before = h.prompts().length;
    await act(h, task, "cancel");
    await item(h, 1, "cancelled");
    // The click alone starts no turn.
    h.advance(60_000);
    expect(h.prompts()).toHaveLength(before);
    const first = await ask(h, "What is running?");
    expect(first).toContain(heard);
    expect(first).toContain(`#1 "Draw the border": cancelled. Its state is cancelled.`);
    expect(first).toContain("grid (border)");
    expect(first).toContain(`scope {state: "planned"}`);
    expect(await ask(h, "And now?")).not.toContain(heard);
  } finally { await h.close(); }
});

sandboxTest("after a restart the next turn still says it, and the one after it doesn't", async () => {
  const h = await harness();
  try {
    await tasks(h, 2);
    await act(h, await item(h, 1, "working"), "cancel");
    await act(h, await item(h, 2, "working"), "cancel");
    await act(h, await item(h, 2, "cancelled"), "discard");
    await h.restart();
    const first = await ask(h, "What is running?");
    expect(first).toStartWith("You are this project's coordinator.");
    expect(first).toContain(`#1 "Draw the border": cancelled.`);
    expect(first).toContain(`#2 "Draw the border": discarded.`);
    // Only the latest step of each Task, and no question where the Board has nothing to settle.
    expect(first).not.toContain(`#2 "Draw the border": cancelled`);
    expect(first).not.toContain("without a test on features");
    expect(await ask(h, "And now?")).not.toContain(heard);
  } finally { await h.close(); }
});

sandboxTest("a Task that the person continued is said, one that the coordinator messaged or cancelled isn't", async () => {
  const h = await harness();
  try {
    await tasks(h, 3);
    for (const number of [1, 2]) await item(h, number, "working");
    await h.restart();
    // Only two run at once, so the third still waits for its turn.
    const [first, second] = [await item(h, 1, "interrupted"), await item(h, 2, "interrupted")];
    const third = records(h).map(record => record.item).find(item => item.number === 3)!;
    await direct(h, first, "Continue");
    await item(h, 1, "working");
    const told = await ask(h, "What is running?");
    expect(told).toContain(`#1 "Draw the border": told to continue after it had stopped.`);
    expect(told).not.toContain(`- #2 "`);

    await ask(h, `M8 ${JSON.stringify([
      { name: "message_task", args: { workItemId: second.id, text: "Go on" } },
      { name: "cancel_task", args: { workItemId: third.id } },
    ])}`);
    await item(h, 2, "working");
    await item(h, 3, "cancelled");
    expect(await ask(h, "And now?")).not.toContain(heard);
  } finally { await h.close(); }
});

sandboxTest("a turn that fails keeps what the person did for the next one", async () => {
  const h = await harness();
  try {
    await tasks(h, 1);
    await act(h, await item(h, 1, "working"), "cancel");
    await failTurns(h);
    await h.send("What is running?");
    await h.status("error");
    await recoverTurns(h);
    await h.send("Try again");
    await h.status("idle");
    await until("delivered messages", () =>
      !h.store.m8.turns.list(h.project.id).some(turn => turn.state === "queued" || turn.state === "running") || undefined);
    const told = h.prompts().filter(prompt => prompt.text.includes(heard));
    expect(told).toHaveLength(2);
    expect(told[1].text).toContain("Try again");
    expect(await ask(h, "And now?")).not.toContain(heard);
  } finally { await h.close(); }
});
