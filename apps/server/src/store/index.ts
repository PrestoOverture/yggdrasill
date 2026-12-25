import { Database } from "bun:sqlite";
import { basename } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import {
  agentEventSchema,
  presetSchema,
  profileSchema,
  runSchema,
  sessionInfoSchema,
  type AgentEvent,
  type EventEnvelope,
  type Preset,
  type Profile,
  type Project,
  type Run,
  type SessionInfo,
} from "@ygg/protocol";
import { builtInPresets } from "../orchestration/presets.js";

import { openBoardPublicationStore } from "./board-publications.js";
import { projectIdentity } from "./project-identity.js";
import { openM8Store } from "./m8.js";
import { openBrowserAuthStore } from "./browser-auth.js";

export function openStore(filename: string) {
  const db = new Database(filename, { strict: true });
  // Cookies span loopback ports. The canonical database path names this instance across launches.
  const instanceId = filename === ":memory:" || !filename
    ? randomUUID()
    : createHash("sha256").update(realpathSync(filename)).digest("hex").slice(0, 32);
  const browserAuth = openBrowserAuthStore(db, instanceId);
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
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      info TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      sessionId TEXT NOT NULL,
      ts TEXT NOT NULL,
      event TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_by_session ON events(sessionId, seq);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      info TEXT NOT NULL
    );
  `);

  const m8 = openM8Store(db);
  const identity = projectIdentity(db, m8);

  function getProject(id: string): Project | null {
    const project = db.query<Project, [string]>("SELECT * FROM projects WHERE id = ?").get(id);
    return project && identity.resolve(project);
  }

  function getSession(id: string): SessionInfo | undefined {
    const row = db.query<{ info: string }, [string]>("SELECT info FROM sessions WHERE id = ?").get(id);
    return row ? sessionInfoSchema.parse(JSON.parse(row.info)) : undefined;
  }

  function projectIds(id: string): string[] {
    identity.refresh();
    const project = getProject(id);
    return project ? identity.ids(project) : [id];
  }

  function savePreset(preset: Preset): void {
    db.run(`
      INSERT INTO presets (id, info) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET info = excluded.info
    `, [preset.id, JSON.stringify(preset)]);
  }

  db.transaction(() => {
    if (db.query("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'presets'").get()) return;
    db.exec("CREATE TABLE presets (id TEXT PRIMARY KEY, info TEXT NOT NULL)");
    for (const preset of builtInPresets) savePreset(preset);
  }).immediate();

  return {
    transaction<T>(action: () => T): T {
      return db.transaction(action)();
    },

    m8,
    browserAuth,
    boardPublications: openBoardPublicationStore(db),

    listProjects(): Project[] {
      identity.refresh();
      const canonical = new Map<string, Project>();
      for (const project of db.query<Project, []>("SELECT * FROM projects ORDER BY rowid").all()) {
        const resolved = identity.resolve(project);
        canonical.set(resolved.id, resolved);
      }
      return [...canonical.values()];
    },

    /** The projects as clients see them, each with what waits for the person. */
    listProjectsWaiting(): Project[] {
      return this.listProjects().map(project => ({ ...project, waiting: m8.waiting(project.id) }));
    },

    getProject,

    projectIds,

    addProject(path: string, commonDir?: string): { project: Project; created: boolean } {
      if (commonDir) {
        identity.refresh();
        const project = identity.find(commonDir);
        if (project) return { project, created: false };
      }
      const project = db.query<Project, [string, string, string, string]>(`
        INSERT INTO projects (id, name, path, addedAt) VALUES (?, ?, ?, ?)
        ON CONFLICT(path) DO NOTHING RETURNING *
      `).get(randomUUID(), basename(path) || path, path, new Date().toISOString());
      if (project) {
        if (commonDir) identity.remember(project.id, commonDir);
        return { project, created: true };
      }

      const existing = db.query<Project, [string]>(
        "SELECT * FROM projects WHERE path = ?",
      ).get(path);
      if (!existing) throw new Error("Could not read the added project");
      return { project: identity.resolve(existing, commonDir), created: false };
    },

    listProfiles(): Profile[] {
      return db.query<{ info: string }, []>("SELECT info FROM profiles ORDER BY rowid").all()
        .map(({ info }) => profileSchema.parse(JSON.parse(info)));
    },

    getProfile(id: string): Profile | undefined {
      const row = db.query<{ info: string }, [string]>("SELECT info FROM profiles WHERE id = ?").get(id);
      return row ? profileSchema.parse(JSON.parse(row.info)) : undefined;
    },

    saveProfile(profile: Profile): void {
      db.run(`
        INSERT INTO profiles (id, info) VALUES (?, ?)
        ON CONFLICT(id) DO UPDATE SET info = excluded.info
      `, [profile.id, JSON.stringify(profile)]);
    },

    deleteProfile(id: string): void {
      db.run("DELETE FROM profiles WHERE id = ?", [id]);
    },

    listPresets(): Preset[] {
      return db.query<{ info: string }, []>("SELECT info FROM presets ORDER BY rowid").all()
        .map(({ info }) => presetSchema.parse(JSON.parse(info)));
    },

    getPreset(id: string): Preset | undefined {
      const row = db.query<{ info: string }, [string]>("SELECT info FROM presets WHERE id = ?").get(id);
      return row ? presetSchema.parse(JSON.parse(row.info)) : undefined;
    },

    savePreset,

    deletePreset(id: string): boolean {
      return db.run("DELETE FROM presets WHERE id = ?", [id]).changes > 0;
    },

    listRuns(): Run[] {
      return db.query<{ info: string }, []>("SELECT info FROM runs ORDER BY rowid").all()
        .map(({ info }) => runSchema.parse(JSON.parse(info)));
    },

    getRun(id: string): Run | undefined {
      const row = db.query<{ info: string }, [string]>("SELECT info FROM runs WHERE id = ?").get(id);
      return row ? runSchema.parse(JSON.parse(row.info)) : undefined;
    },

    saveRun(run: Run): void {
      db.run(`
        INSERT INTO runs (id, info) VALUES (?, ?)
        ON CONFLICT(id) DO UPDATE SET info = excluded.info
      `, [run.id, JSON.stringify(run)]);
    },

    saveSession(session: SessionInfo): void {
      db.run(`
        INSERT INTO sessions (id, projectId, info) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET projectId = excluded.projectId, info = excluded.info
      `, [session.id, session.projectId, JSON.stringify(session)]);
    },

    getSession,

    listSessions(projectId?: string): SessionInfo[] {
      const rows = projectId === undefined
        ? db.query<{ info: string }, []>("SELECT info FROM sessions ORDER BY rowid").all()
        : db.query<{ info: string }, [string]>(
          "SELECT info FROM sessions WHERE projectId IN (SELECT value FROM json_each(?)) ORDER BY rowid",
        ).all(JSON.stringify(projectIds(projectId)));
      return rows.map(({ info }) => sessionInfoSchema.parse(JSON.parse(info)));
    },

    appendEvent(sessionId: string, event: AgentEvent): EventEnvelope {
      if (event.kind === "user_message") {
        const session = getSession(sessionId);
        if (session?.role === "coordinator") {
          // Prompt acceptance stages the active M8 turn in this same transaction.
          const { turn, conversation } = m8.project(session.projectId);
          if (turn && conversation.coordinator?.sessionId === sessionId) {
            event = { ...event, coordinatorTurnKind: turn.review ? "review_wake" : turn.kind };
          }
        }
      }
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
