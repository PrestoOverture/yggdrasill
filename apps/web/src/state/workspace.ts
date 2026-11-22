import type { AgentEvent, Project, ServerMessage, SessionInfo } from "@ygg/protocol";
import { foldSessionEvent } from "./events.js";

type WorkspaceState = {
  projects: readonly Project[];
  sessions: readonly SessionInfo[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  lastSeq: number;
};

export const initialWorkspace: WorkspaceState = {
  projects: [],
  sessions: [],
  timelines: new Map(),
  lastSeq: 0,
};

export function reduceWorkspace(state: WorkspaceState, message: ServerMessage): WorkspaceState {
  switch (message.type) {
    case "snapshot":
      return { ...state, projects: message.projects, sessions: message.sessions };
    case "event": {
      const { seq, sessionId, event } = message.envelope;
      if (seq <= state.lastSeq) return state;
      const timelines = new Map(state.timelines);
      timelines.set(sessionId, foldSessionEvent(timelines.get(sessionId) ?? [], event));
      return { ...state, lastSeq: seq, timelines };
    }
    case "session": {
      const session = message.session;
      const index = state.sessions.findIndex(item => item.id === session.id);
      const sessions = [...state.sessions];
      sessions[index < 0 ? sessions.length : index] = session;
      return { ...state, sessions };
    }
    case "run":
      return state;
  }
}
