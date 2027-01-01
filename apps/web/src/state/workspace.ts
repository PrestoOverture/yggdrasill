import type { AgentEvent, Project, ProjectWaitingSignal, Run, ServerMessage, SessionInfo } from "@ygg/protocol";
import type { BoardWsMessage } from "./board.js";
import { foldSessionEventWithTs } from "./events.js";

export type BoardSignal = {
  projectId: string;
  rev: number;
  tick: number;
};

export type WorkspaceState = {
  projects: readonly Project[];
  sessions: readonly SessionInfo[];
  runs: readonly Run[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  timelineTimestamps: ReadonlyMap<string, readonly (string | undefined)[]>;
  approvalSeqs: ReadonlyMap<string, number>;
  lastSeq: number;
  boardSignal: BoardSignal | null;
};

export type WorkspaceAction =
  | ServerMessage
  | BoardWsMessage
  | ProjectWaitingSignal
  | { type: "project_added"; project: Project }
  | { type: "projects_loaded"; projects: readonly Project[] }
  | { type: "sessions_loaded"; sessions: readonly SessionInfo[] }
  | { type: "runs_loaded"; runs: readonly Run[] };

export const initialWorkspace: WorkspaceState = {
  projects: [],
  sessions: [],
  runs: [],
  timelines: new Map(),
  timelineTimestamps: new Map(),
  approvalSeqs: new Map(),
  lastSeq: 0,
  boardSignal: null,
};

function upsertById<T extends { id: string }>(items: readonly T[], next: T): readonly T[] {
  const index = items.findIndex(item => item.id === next.id);
  const copy = [...items];
  copy[index < 0 ? copy.length : index] = next;
  return copy;
}

export function reduceWorkspace(state: WorkspaceState, message: WorkspaceAction): WorkspaceState {
  switch (message.type) {
    case "snapshot":
      return { ...state, projects: message.projects, sessions: message.sessions };
    case "event": {
      const { seq, sessionId, ts, event } = message.envelope;
      if (seq <= state.lastSeq) return state;
      const timelines = new Map(state.timelines);
      const timelineTimestamps = new Map(state.timelineTimestamps);
      const folded = foldSessionEventWithTs(
        timelines.get(sessionId) ?? [],
        timelineTimestamps.get(sessionId) ?? [],
        event,
        ts,
      );
      timelines.set(sessionId, folded.events);
      timelineTimestamps.set(sessionId, folded.timestamps);
      let approvalSeqs = state.approvalSeqs;
      if (event.kind === "approval_request") {
        const nextApprovalSeqs = new Map(state.approvalSeqs);
        nextApprovalSeqs.set(`${sessionId}:${event.requestId}`, seq);
        approvalSeqs = nextApprovalSeqs;
      } else if (event.kind === "approval_resolved") {
        const key = `${sessionId}:${event.requestId}`;
        if (state.approvalSeqs.has(key)) {
          const nextApprovalSeqs = new Map(state.approvalSeqs);
          nextApprovalSeqs.delete(key);
          approvalSeqs = nextApprovalSeqs;
        }
      }
      return { ...state, lastSeq: seq, timelines, timelineTimestamps, approvalSeqs };
    }
    case "session":
      return { ...state, sessions: upsertById(state.sessions, message.session) };
    case "project_added":
      return { ...state, projects: upsertById(state.projects, message.project) };
    case "project_waiting":
      return {
        ...state,
        projects: state.projects.map(project =>
          project.id === message.projectId ? { ...project, waiting: message.waiting } : project),
      };
    case "projects_loaded":
      return { ...state, projects: message.projects };
    case "sessions_loaded":
      return { ...state, sessions: message.sessions };
    case "runs_loaded":
      return { ...state, runs: message.runs };
    case "run":
      return { ...state, runs: upsertById(state.runs, message.run) };
    case "board":
      return {
        ...state,
        boardSignal: {
          projectId: message.projectId,
          rev: message.rev,
          tick: (state.boardSignal?.tick ?? 0) + 1,
        },
      };
  }
}
