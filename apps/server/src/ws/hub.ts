import {
  clientMessageSchema,
  type AgentEvent,
  type EventEnvelope,
  type Run,
  type ServerMessage,
  type SessionInfo,
} from "@ygg/protocol";
import type { Store } from "../store/index.js";

type Peer = {
  send(message: string): unknown;
  close(code: number, reason: string): void;
};

export function createWebSocketHub(store: Store) {
  const livePeers = new Set<Peer>();

  function broadcast(message: ServerMessage): void {
    const encoded = JSON.stringify(message);
    for (const peer of livePeers) peer.send(encoded);
  }

  return {
    websocket: {
      closeOnBackpressureLimit: true,

      message(peer: Peer, raw: string | Buffer): void {
        if (livePeers.has(peer)) return;
        let json: unknown;
        try {
          if (typeof raw === "string") json = JSON.parse(raw);
        } catch {
          // Use the same close code as for an invalid hello shape.
        }
        const hello = clientMessageSchema.safeParse(json);
        if (!hello.success) {
          peer.close(1008, "Expected hello");
          return;
        }

        const snapshot: ServerMessage = {
          type: "snapshot",
          sessions: store.listSessions(),
          projects: store.listProjects(),
        };
        peer.send(JSON.stringify(snapshot));
        for (const envelope of store.replayEvents(hello.data.afterSeq)) {
          const message: ServerMessage = { type: "event", envelope };
          peer.send(JSON.stringify(message));
        }
        // The handshake is synchronous, so live appends cannot overtake replay.
        livePeers.add(peer);
      },

      close(peer: Peer): void {
        livePeers.delete(peer);
      },
    },

    appendEvent(sessionId: string, event: AgentEvent): EventEnvelope {
      const envelope = store.appendEvent(sessionId, event);
      broadcast({ type: "event", envelope });
      return envelope;
    },

    publishEvent(envelope: EventEnvelope): void {
      broadcast({ type: "event", envelope });
    },

    publishSession(session: SessionInfo): void {
      broadcast({ type: "session", session });
    },

    publishRun(run: Run): void {
      broadcast({ type: "run", run });
    },

    publishBoard(projectId: string, rev: number): void {
      broadcast({ type: "board", projectId, rev });
    },
  };
}
