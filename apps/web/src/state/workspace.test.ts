import { expect, test } from "bun:test";
import type { AgentEvent } from "@ygg/protocol";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";

test("folds chunks with one messageId into one final message per session", () => {
  const firstChunk: AgentEvent = {
    kind: "agent_message", messageId: "answer", text: "Hello", final: false,
  };
  let state = initialWorkspace;

  function receive(seq: number, sessionId: string, event: AgentEvent) {
    state = reduceWorkspace(state, {
      type: "event",
      envelope: { seq, sessionId, ts: "2026-11-22T00:00:00.000Z", event },
    });
  }

  receive(1, "first", firstChunk);
  const firstState = state;
  receive(2, "second", { ...firstChunk, text: "Other", final: true });
  receive(3, "first", { ...firstChunk, messageId: "separate", text: "Separate", final: true });
  receive(4, "first", { ...firstChunk, text: " world", final: true });
  receive(4, "first", { ...firstChunk, text: " world", final: true });

  expect(state.timelines.get("first")).toEqual([
    { ...firstChunk, text: "Hello world", final: true },
    { ...firstChunk, messageId: "separate", text: "Separate", final: true },
  ]);
  expect(state.timelines.get("second")).toEqual([{ ...firstChunk, text: "Other", final: true }]);
  expect(firstState.timelines.get("first")).toEqual([firstChunk]);
  expect(initialWorkspace.timelines.size).toBe(0);
});
