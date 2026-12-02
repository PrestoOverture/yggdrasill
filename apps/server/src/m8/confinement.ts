import { lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { within } from "../board/files.js";
import { ApiError } from "../http/errors.js";

const sandbox = "/usr/bin/sandbox-exec";
const protectedPaths = [".git", ".yggdrasill"];
export type ManagedRole = "coordinator" | "task-worker";

function policy(scratch: string, dataDir: string, worktree?: string): string {
  const allowed = [scratch, ...(worktree ? [worktree] : [])];
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    "(deny file-write-setugid)",
    `(deny file-read-data ${["agents.json", "secrets.json", "ygg.db", "ygg.db-wal", "ygg.db-shm", "ygg.db-journal"]
      .map(file => `(literal ${JSON.stringify(join(dataDir, file))})`).join(" ")})`,
    `(allow file-write* (literal "/dev/null") ${allowed.map(path => `(subpath ${JSON.stringify(path)})`).join(" ")})`,
    ...(worktree ? protectedPaths.map(path => `(deny file-write* (subpath ${JSON.stringify(join(worktree, path))}))`) : []),
  ].join("\n");
}

let supported: boolean | undefined;
function supportsConfinement(): boolean {
  return supported ??= process.platform === "darwin" &&
    Bun.spawnSync([sandbox, "-p", "(version 1) (allow default) (deny file-write*)", "/usr/bin/true"], {
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    }).exitCode === 0;
}

export async function confine(role: ManagedRole, cwd: string, projectPath: string, dataDir: string, sessionId: string) {
  if (!supportsConfinement()) {
    if (role === "coordinator") throw new ApiError(409, "Coordinator requires the macOS filesystem sandbox");
    return;
  }
  // Scratch is outside both the registered checkout and the managed worktree.
  // The data directory can be configured inside a repository, so never allowlist it.
  const serverData = await realpath(dataDir);
  const scratch = await realpath(await mkdtemp(join(tmpdir(), `ygg-${sessionId}-`)));
  if (within(projectPath, scratch) || within(cwd, scratch) || within(serverData, scratch)) {
    await rm(scratch, { recursive: true });
    throw new ApiError(409, "The agent needs a temporary directory outside the repository and server data");
  }
  await Promise.all(["cache", "state"].map(path => mkdir(join(scratch, path))));
  return {
    command: sandbox,
    args: ["-p", policy(scratch, serverData, role === "task-worker" ? cwd : undefined)],
    env: { TMPDIR: scratch, TMP: scratch, TEMP: scratch, XDG_CACHE_HOME: join(scratch, "cache"), XDG_STATE_HOME: join(scratch, "state") },
    dispose: () => rm(scratch, { recursive: true, force: true }).catch(() => {}),
  };
}

export async function isWorkerEditLocation(root: string, location: string): Promise<boolean> {
  if (!location || location.includes("\0") || location.split("/").includes("..")) return false;
  const permitted = (path: string) => path !== root && within(root, path) &&
    protectedPaths.every(prefix => !within(join(root, prefix), path));
  let path = isAbsolute(location) ? resolve(location) : resolve(root, location);
  if (!permitted(path)) return false;
  while (path !== root) {
    try {
      const entry = await lstat(path);
      if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink !== 1)) return false;
      return (await realpath(path)) === path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      path = resolve(path, "..");
      if (path !== root && !permitted(path)) return false;
    }
  }
  return true;
}
