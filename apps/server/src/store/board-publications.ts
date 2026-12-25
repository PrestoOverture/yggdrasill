import type { Database } from "bun:sqlite";
import type { CheckoutUpdate } from "../m8/land.js";

/** Board publications that have started to change a checkout and are not known to have ended, by checkout root. */
export function openBoardPublicationStore(db: Database) {
  db.exec("CREATE TABLE IF NOT EXISTS board_publications (root TEXT PRIMARY KEY, body TEXT NOT NULL)");
  const get = db.query<{ body: string }, [string]>("SELECT body FROM board_publications WHERE root = ?");
  const roots = db.query<{ root: string }, []>("SELECT root FROM board_publications ORDER BY rowid");
  const save = db.query(`
    INSERT INTO board_publications (root, body) VALUES (?, ?)
    ON CONFLICT(root) DO UPDATE SET body = excluded.body
  `);
  const remove = db.query("DELETE FROM board_publications WHERE root = ?");
  return {
    roots: () => roots.all().map(row => row.root),
    get(root: string): CheckoutUpdate | undefined {
      const row = get.get(root);
      return row ? JSON.parse(row.body) : undefined;
    },
    save: (root: string, { targetBranch, targetSha, candidateSha }: CheckoutUpdate) =>
      save.run(root, JSON.stringify({ targetBranch, targetSha, candidateSha })),
    remove: (root: string) => remove.run(root),
  };
}
