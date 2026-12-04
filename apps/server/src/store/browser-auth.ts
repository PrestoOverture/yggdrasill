import type { Database } from "bun:sqlite";
import type { PairingFailureReason } from "@ygg/protocol";

type PairingRow = {
  launch_id: string;
  consumed_at: number | null;
  revoked_at: number | null;
};

export type BrowserSessionRow = {
  id: string;
  created_at: number;
  last_used_at: number;
  expires_at: number;
  user_agent: string | null;
};

export function openBrowserAuthStore(db: Database, instanceId: string) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pairing_links (
      credential_hash TEXT PRIMARY KEY NOT NULL,
      launch_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      consumed_at INTEGER,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS pairing_links_by_launch ON pairing_links(launch_id);
    CREATE TABLE IF NOT EXISTS browser_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      user_agent TEXT
    );
  `);

  const exchange = db.transaction((
    credentialHash: string, launchId: string, now: number, id: string, tokenHash: string, expiresAt: number,
    userAgent: string | null,
  ): BrowserSessionRow | Exclude<PairingFailureReason, "rate_limited"> => {
    const consumed = db.run(`
      UPDATE pairing_links SET consumed_at = ?
      WHERE credential_hash = ? AND launch_id = ? AND consumed_at IS NULL AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
    `, [now, credentialHash, launchId, now]);
    if (!consumed.changes) {
      const link = db.query<PairingRow, [string]>(`
        SELECT launch_id, consumed_at, revoked_at FROM pairing_links WHERE credential_hash = ?
      `).get(credentialHash);
      if (!link) return "invalid";
      if (link.consumed_at !== null) return "consumed";
      if (link.revoked_at !== null || link.launch_id !== launchId) return "revoked";
      return "expired";
    }

    const session = db.query<BrowserSessionRow, [string, string, number, number, number, string | null]>(`
      INSERT INTO browser_sessions (id, token_hash, created_at, last_used_at, expires_at, user_agent)
      VALUES (?, ?, ?, ?, ?, ?)
      RETURNING id, created_at, last_used_at, expires_at, user_agent
    `).get(id, tokenHash, now, now, expiresAt, userAgent);
    if (!session) throw new Error("Could not create browser session");
    return session;
  });

  return {
    instanceId,
    exchange,
    addPairingLink(credentialHash: string, launchId: string, now: number, expiresAt: number | null): void {
      db.run(`
        INSERT INTO pairing_links (credential_hash, launch_id, created_at, expires_at) VALUES (?, ?, ?, ?)
      `, [credentialHash, launchId, now, expiresAt]);
    },
    revokePairingLinks(launchId: string, now: number): void {
      db.run(`
        UPDATE pairing_links SET revoked_at = ?
        WHERE launch_id = ? AND consumed_at IS NULL AND revoked_at IS NULL
      `, [now, launchId]);
    },
    renewSession(tokenHash: string, now: number, expiresAt: number): BrowserSessionRow | null {
      return db.query<BrowserSessionRow, [number, number, string, number]>(`
        UPDATE browser_sessions
        SET last_used_at = max(last_used_at, ?), expires_at = max(expires_at, ?)
        WHERE token_hash = ? AND expires_at > ? AND revoked_at IS NULL
        RETURNING id, created_at, last_used_at, expires_at, user_agent
      `).get(now, expiresAt, tokenHash, now);
    },
    sessionIsActive(id: string, now: number): boolean {
      return db.query(`
        SELECT 1 FROM browser_sessions WHERE id = ? AND expires_at > ? AND revoked_at IS NULL
      `).get(id, now) !== null;
    },
    listSessions(now: number): BrowserSessionRow[] {
      return db.query<BrowserSessionRow, [number]>(`
        SELECT id, created_at, last_used_at, expires_at, user_agent FROM browser_sessions
        WHERE expires_at > ? AND revoked_at IS NULL ORDER BY last_used_at DESC, id
      `).all(now);
    },
    revokeSession(id: string, now: number): void {
      db.run("UPDATE browser_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [now, id]);
    },
  };
}

export type BrowserAuthStore = ReturnType<typeof openBrowserAuthStore>;
