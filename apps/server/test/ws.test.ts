import { expect, test } from "bun:test";
import {
  projectWaitingSignalSchema, serverMessageSchema, type ConversationCard, type ConversationCardEntry, type ServerMessage, type SessionInfo,
} from "@ygg/protocol";
import { createWaitingSignals } from "../src/m8/board-snapshot.js";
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
      { type: "snapshot", sessions: [session], projects: [{ ...project, waiting: { approvals: 0, questions: 0, ready: 0, tasks: 0 } }] },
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

test("what waits in a project reaches every signed-in page once per change, with numbers only", () => {
  const store = openStore(":memory:");
  try {
    const { project } = store.addProject("/repository");
    const hub = createWebSocketHub(store);
    const frames: unknown[] = [];
    for (const m8 of [true, undefined]) {
      const peer = { send: (frame: string) => { frames.push(JSON.parse(frame)); }, close() { throw new Error("Unexpected close"); } };
      hub.websocket.message(peer, JSON.stringify({ type: "hello", m8 }));
    }
    frames.length = 0;
    const signal = createWaitingSignals(store.m8.waiting, hub.publishWaiting);
    const card = (id: string, card: ConversationCard) => {
      const entry: ConversationCardEntry = { id, projectId: project.id, seq: 1, createdAt: "2026-12-26T10:00:00.000Z", kind: "card", card };
      store.m8.entries.set(project.id, id, entry);
      signal({ type: "m8_conversation_entry", revision: 1, entry });
    };
    const approval = { kind: "approval" as const, sessionId: "s", requestId: "r", title: "rm -rf secret", options: [], resolution: null };
    card("a", approval);
    card("q", { kind: "question", sessionId: "s", text: "Which secret?", resolution: null });
    card("q", { kind: "question", sessionId: "s", text: "Which secret, exactly?", resolution: null });
    card("a", { ...approval, resolution: { optionId: null, resolvedAt: "2026-12-26T10:01:00.000Z" } });
    const expected = [[1, 0], [1, 1], [0, 1]].map(([approvals, questions]) =>
      projectWaitingSignalSchema.parse({ type: "project_waiting", projectId: project.id, waiting: { approvals, questions, ready: 0, tasks: 0 } }));
    expect(frames).toEqual(expected.flatMap(frame => [frame, frame]));
    expect(store.listProjectsWaiting()).toEqual([{ ...project, waiting: { approvals: 0, questions: 1, ready: 0, tasks: 0 } }]);
  } finally {
    store.close();
  }
});
