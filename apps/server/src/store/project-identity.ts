import type { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import type { Project } from "@ygg/protocol";
import { repositoryEnv } from "../board/git.js";

export function gitCommonDir(path: string): string | undefined {
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", path, "rev-parse", ...args], {
      encoding: "utf8", env: repositoryEnv(), stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\n$/, "");
    if (realpathSync(git("--show-toplevel")) !== realpathSync(path)) return;
    return realpathSync(git("--path-format=absolute", "--git-common-dir"));
  } catch {
    return undefined;
  }
}

export function projectIdentity(db: Database, m8: {
  hasActivity(id: string): boolean;
  moveAlias(from: string, to: string): void;
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_identity (
      projectId TEXT PRIMARY KEY,
      commonDir TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_identity_common_dir ON project_identity(commonDir);
  `);
  // Persist membership, including aliases whose checkouts are subsequently unavailable.
  const group = db.query<Project, [string]>(`
    SELECT p.* FROM projects p JOIN project_identity k ON k.projectId = p.id
    WHERE k.commonDir = ? ORDER BY p.addedAt, p.id
  `);
  const key = db.query<{ commonDir: string }, [string]>("SELECT commonDir FROM project_identity WHERE projectId = ?");
  const insert = db.query("INSERT OR IGNORE INTO project_identity VALUES (?, ?)");
  let starting = true;

  function remember(project: Project, dir: string): boolean {
    const past = group.get(dir);
    const preferred = !past || project.addedAt < past.addedAt || (project.addedAt === past.addedAt && project.id < past.id)
      ? project : past;
    // Preserve running engines keyed by the old ID until the next startup.
    if (past && !starting && preferred.id !== past.id && m8.hasActivity(past.id)) return false;
    db.transaction(() => {
      insert.run(project.id, dir);
      if (past && past.id !== preferred.id) m8.moveAlias(past.id, preferred.id);
      if (project.id !== preferred.id) m8.moveAlias(project.id, preferred.id);
    })();
    return true;
  }
  function resolve(project: Project): Project {
    let dir = key.get(project.id)?.commonDir;
    if (!dir) {
      dir = gitCommonDir(project.path);
      if (dir && !remember(project, dir)) return project;
    }
    return dir ? group.get(dir) ?? project : project;
  }

  function refresh(): void {
    for (const project of db.query<Project, []>(`
      SELECT p.* FROM projects p WHERE NOT EXISTS (SELECT 1 FROM project_identity k WHERE k.projectId = p.id)
    `).all()) resolve(project);
  }

  refresh();
  starting = false;
  return {
    refresh, resolve,
    find: (dir: string) => group.get(dir),
    ids(project: Project): string[] {
      const dir = key.get(project.id)?.commonDir;
      return dir ? group.all(dir).map(row => row.id) : [project.id];
    },
    remember: (id: string, dir: string) => insert.run(id, dir),
  };
}
