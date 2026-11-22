import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store/index.js";

test("event sequence is global, strictly increasing, and persisted across reopen", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ygg-store-"));
  try {
    const filename = join(folder, "ygg.db");
    const store = openStore(filename);
    const [first, second] = (() => {
      try {
        return [
          store.appendEvent("first-session", { kind: "status", status: "idle" }),
          store.appendEvent("second-session", { kind: "user_message", text: "Hello" }),
        ];
      } finally {
        store.close();
      }
    })();

    expect(first.seq).toBeGreaterThan(0);
    expect(second.seq).toBeGreaterThan(first.seq);

    const reopened = openStore(filename);
    try {
      const third = reopened.appendEvent("first-session", { kind: "turn_end", stopReason: "end_turn" });
      expect(third.seq).toBeGreaterThan(second.seq);
      expect(reopened.replayEvents()).toEqual([first, second, third]);
      expect(reopened.replayEvents(first.seq)).toEqual([second, third]);
      expect(reopened.replayEvents(0, "first-session")).toEqual([first, third]);
    } finally {
      reopened.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
