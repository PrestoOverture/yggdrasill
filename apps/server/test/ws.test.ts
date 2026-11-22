import { expect, test } from "bun:test";
import { serverMessageSchema, type ServerMessage, type SessionInfo } from "@ygg/protocol";
import { openStore } from "../src/store/index.js";
import { createWebSocketHub } from "../src/ws/hub.js";

test("hello sends a snapshot, only missed events in sequence, then stored live events", () => {
  const store = openStore(":memory:");
  try {
    const { project } = store.addProject("/repository");
    const session: SessionInfo = {
      id: "session",
      projectId: project.id,
      profileId: "profile",
      agentId: "agent",
      title: "Session",
      cwd: project.path,
      status: "idle",
      createdAt: "2026-11-22T00:00:00.000Z",
    };
    store.saveSession(session);
    const hub = createWebSocketHub(store);
    const received: ServerMessage[] = [];
    const peer = {
      send(frame: string) {
        const message = serverMessageSchema.parse(JSON.parse(frame));
        if (message.type === "event") {
          expect(store.replayEvents(message.envelope.seq - 1)).toContainEqual(message.envelope);
        }
        received.push(message);
      },
      close(code: number, reason: string) {
        throw new Error(`Unexpected close ${code}: ${reason}`);
      },
    };

    hub.appendEvent(session.id, { kind: "status", status: "starting" });
    const cursor = hub.appendEvent(session.id, { kind: "status", status: "idle" });
    const missedOne = hub.appendEvent(session.id, { kind: "user_message", text: "Hello" });
    const missedTwo = hub.appendEvent(session.id, { kind: "status", status: "running" });
    expect(received).toEqual([]);

    hub.websocket.message(peer, JSON.stringify({ type: "hello", afterSeq: cursor.seq }));
    const replay: ServerMessage[] = [
      { type: "snapshot", sessions: [session], projects: [project] },
      { type: "event", envelope: missedOne },
      { type: "event", envelope: missedTwo },
    ];
    expect(received).toEqual(replay);

    const live = hub.appendEvent(session.id, { kind: "turn_end", stopReason: "end_turn" });
    const expected: ServerMessage[] = [...replay, { type: "event", envelope: live }];
    expect(received).toEqual(expected);

    hub.websocket.close(peer);
    hub.appendEvent(session.id, { kind: "status", status: "idle" });
    expect(received).toEqual(expected);
  } finally {
    store.close();
  }
});
