import { expect, test } from "bun:test";
import { chineseButtons, dispatchGuidance, personWords } from "../src/m8/alignment.js";
import { harness, sandboxTest, until } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

test("the button names the coordinator is given are the ones the web shows", async () => {
  const strings = await Bun.file(new URL("../../web/src/i18n/strings.ts", import.meta.url)).text();
  const keys: Record<keyof typeof chineseButtons, string> = {
    Merge: "landButton", Diff: "diffButton", Discard: "discardButton",
    Continue: "continue", "Run tests": "runTests",
  };
  for (const [english, key] of Object.entries(keys) as [keyof typeof chineseButtons, string][]) {
    expect(strings).toContain(`${key}: "${english}",`);
    expect(strings).toContain(`${key}: "${chineseButtons[english]}",`);
  }
});

sandboxTest("every kind of coordinator prompt carries the person's button names and keeps tool notes from them", async () => {
  expect(personWords).toContain('Merge is "合并"');
  expect(personWords).toContain('Diff is "改动"');
  expect(personWords).not.toContain("变基重测");
  expect(personWords).toContain("Never tell the person about your own tool calls");
  expect(personWords).toContain("what they can now do, what a phase leaves out and what happens next");
  expect(personWords).toContain("Name functions, Board ids, environment variables or report files only when they ask about the code");
  expect(personWords).toContain("Discard is in the Task's panel, not next to Merge");
  expect(personWords).toContain("a file as its plain path, never a file:// link");
  expect(dispatchGuidance).toContain("call one running only if its tool result's schedule says so");
  expect(dispatchGuidance).toContain("have each brief ask that nothing the person can click leads nowhere");
  const h = await harness();
  try {
    await h.select("small");
    await h.send("做个小工具");
    await h.status("idle");
    await h.send(`M8 ${JSON.stringify([{ name: "create_task",
      args: { title: "写一个文件", brief: "file:alpha.txt", profileId: "default:codex" } }])}`);
    const prompt = (start: string) => until(start, () => {
      h.advance(3000);
      return h.prompts().find(({ text }) => text.startsWith(start))?.text;
    });
    for (const start of ["You are this project's coordinator.", "Server candidate review for Task #1", "Server Task update."]) {
      expect(await prompt(start), start).toContain(personWords);
    }
    expect(await prompt("Server Task update.")).toContain("never confirm a Merge a second time");
  } finally { await h.close(); }
});
