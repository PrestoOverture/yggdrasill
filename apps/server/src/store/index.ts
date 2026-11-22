import { Database } from "bun:sqlite";
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import {
  agentEventSchema,
  sessionInfoSchema,
  type AgentEvent,
  type EventEnvelope,
  type Project,
  type SessionInfo,
} from "@ygg/protocol";

export function openStore(filename: string) {
  const db = new Database(filename, { strict: true });
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      addedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL,
      info TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_by_project ON sessions(projectId);
    CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      sessionId TEXT NOT NULL,
      ts TEXT NOT NULL,
      event TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_by_session ON events(sessionId, seq);
  `);

  return {
    listProjects(): Project[] {
      return db.query<Project, []>("SELECT * FROM projects ORDER BY rowid").all();
    },

    addProject(path: string): { project: Project; created: boolean } {
      const project = db.query<Project, [string, string, string, string]>(`
        INSERT INTO projects (id, name, path, addedAt) VALUES (?, ?, ?, ?)
        ON CONFLICT(path) DO NOTHING RETURNING *
      `).get(randomUUID(), basename(path) || path, path, new Date().toISOString());
      if (project) return { project, created: true };

      const existing = db.query<Project, [string]>(
        "SELECT * FROM projects WHERE path = ?",
      ).get(path);
      if (!existing) throw new Error("Could not read the added project");
      return { project: existing, created: false };
    },

    saveSession(session: SessionInfo): void {
      db.run(`
        INSERT INTO sessions (id, projectId, info) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET projectId = excluded.projectId, info = excluded.info
      `, [session.id, session.projectId, JSON.stringify(session)]);
    },

    listSessions(projectId?: string): SessionInfo[] {
      const rows = projectId === undefined
        ? db.query<{ info: string }, []>("SELECT info FROM sessions ORDER BY rowid").all()
        : db.query<{ info: string }, [string]>(
          "SELECT info FROM sessions WHERE projectId = ? ORDER BY rowid",
        ).all(projectId);
      return rows.map(({ info }) => sessionInfoSchema.parse(JSON.parse(info)));
    },

    appendEvent(sessionId: string, event: AgentEvent): EventEnvelope {
      const ts = new Date().toISOString();
      const inserted = db.query<{ seq: number }, [string, string, string]>(`
        INSERT INTO events (sessionId, ts, event) VALUES (?, ?, ?) RETURNING seq
      `).get(sessionId, ts, JSON.stringify(event));
      if (!inserted) throw new Error("Could not append event");
      return { seq: inserted.seq, sessionId, ts, event };
    },

    replayEvents(afterSeq = 0, sessionId?: string): EventEnvelope[] {
      type EventRow = Omit<EventEnvelope, "event"> & { event: string };
      const rows = sessionId === undefined
        ? db.query<EventRow, [number]>("SELECT * FROM events WHERE seq > ? ORDER BY seq").all(afterSeq)
        : db.query<EventRow, [number, string]>(
          "SELECT * FROM events WHERE seq > ? AND sessionId = ? ORDER BY seq",
        ).all(afterSeq, sessionId);
      return rows.map(row => ({ ...row, event: agentEventSchema.parse(JSON.parse(row.event)) }));
    },

    close(): void {
      db.close();
    },
  };
}

export type Store = ReturnType<typeof openStore>;
