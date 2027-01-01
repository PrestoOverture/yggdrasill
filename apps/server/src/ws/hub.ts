import {
  clientMessageSchema, m8ClientMessageSchema, type BoardM8Signal, type M8ServerUpdate, type ProjectWaiting, type ProjectWaitingSignal,
  type AgentEvent,
  type EventEnvelope,
  type Run,
  type ServerMessage,
  type TaskActivitySignal,
  type SessionInfo,
} from "@ygg/protocol";
import type { Store } from "../store/index.js";

type Peer = {
  data?: { browserSessionId: string };
  send(message: string): unknown;
  close(code: number, reason: string): void;
};

/** `onFirstClient` runs when a client connects while no other is connected. */
export function createWebSocketHub(store: Store, onFirstClient?: () => void) {
  const livePeers = new Set<Peer>();
  const m8Peers = new Set<Peer>();
  const browserPeers = new Map<Peer, string>();
  // The current activity of each Task, for a client that connects during the turn.
  const taskActivities = new Map<string, string>();

  function removePeer(peer: Peer): void {
    livePeers.delete(peer);
    m8Peers.delete(peer);
    browserPeers.delete(peer);
  }

  function broadcast(message: ServerMessage | BoardM8Signal | ProjectWaitingSignal): void {
    const encoded = JSON.stringify(message);
    for (const peer of livePeers) peer.send(encoded);
  }

  return {
    websocket: {
      closeOnBackpressureLimit: true,

      open(peer: Peer): void {
        const id = peer.data?.browserSessionId;
        if (!id) return;
        if (!store.browserAuth.sessionIsActive(id, Date.now())) {
          peer.close(1008, "Browser session ended");
          return;
        }
        browserPeers.set(peer, id);
      },

      message(peer: Peer, raw: string | Buffer): void {
        if (livePeers.has(peer) || (peer.data?.browserSessionId && !browserPeers.has(peer))) return;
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
          projects: store.listProjectsWaiting(),
        };
        peer.send(JSON.stringify(snapshot));
        for (const envelope of store.replayEvents(hello.data.afterSeq)) {
          const message: ServerMessage = { type: "event", envelope };
          peer.send(JSON.stringify(message));
        }
        if (m8ClientMessageSchema.safeParse(json).success) {
          peer.send(JSON.stringify({ type: "m8_ready" }));
          for (const activity of taskActivities.values()) peer.send(activity);
          m8Peers.add(peer);
        }
        // The handshake is synchronous, so live appends cannot overtake replay.
        livePeers.add(peer);
        if (livePeers.size === 1) onFirstClient?.();
      },

      close: removePeer,
    },

    connected: () => livePeers.size > 0,

    closeBrowserSession(id: string): void {
      for (const [peer, sessionId] of browserPeers) {
        if (sessionId !== id) continue;
        removePeer(peer);
        peer.close(1008, "Browser session ended");
      }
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

    publishM8(message: M8ServerUpdate): void {
      const encoded = JSON.stringify(message);
      for (const peer of m8Peers) peer.send(encoded);
    },

    publishTaskActivity(signal: TaskActivitySignal): void {
      const encoded = JSON.stringify(signal);
      if (signal.activity) taskActivities.set(signal.workItemId, encoded);
      else taskActivities.delete(signal.workItemId);
      for (const peer of m8Peers) peer.send(encoded);
    },

    publishBoard(projectId: string, rev: number): void {
      broadcast({ type: "board", projectId, rev });
    },

    publishBoardM8(projectId: string, revision: number): void {
      broadcast({ type: "board_m8", projectId, revision });
    },

    publishWaiting(projectId: string, waiting: ProjectWaiting): void {
      broadcast({ type: "project_waiting", projectId, waiting });
    },
  };
}
