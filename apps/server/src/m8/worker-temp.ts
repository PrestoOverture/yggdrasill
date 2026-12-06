import { lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

/**
 * Task worker and integration-check temp directories live directly under the OS temp directory as
 * `ygg-<owner id>-<mkdtemp suffix>`, where the owner is the worker session id or the integration attempt id.
 * Each one is recorded in `<server data>/worker-temp/<name>` when it is created, so a server only ever
 * removes directories its own data directory created (or, for directories made before the registry,
 * directories whose owner id is a session or attempt recorded in its own SQLite store).
 */
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const tempName = new RegExp(`^ygg-(${uuid})-[A-Za-z0-9]{6}$`);
export const workerTempRegistry = "worker-temp";

/** Temp directories created by this process and not yet disposed; never swept. */
const live = new Set<string>();

export function workerTempOwner(name: string) {
  return tempName.exec(name)?.[1];
}

function registryPath(serverData: string, name?: string) {
  return name ? join(serverData, workerTempRegistry, name) : join(serverData, workerTempRegistry);
}

/** Marks a freshly created temp directory live and records this server as its creator. */
export async function registerWorkerTemp(serverData: string, path: string) {
  live.add(path);
  const owner = workerTempOwner(basename(path));
  if (!owner) return;
  await mkdir(registryPath(serverData), { recursive: true, mode: 0o700 });
  await writeFile(registryPath(serverData, basename(path)), JSON.stringify({ path, owner }), { mode: 0o600 });
}

/** Removes a temp directory this process created, then its registry record. */
export async function releaseWorkerTemp(serverData: string, path: string) {
  try {
    await rm(path, { recursive: true, force: true });
  } finally {
    live.delete(path);
    await rm(registryPath(serverData, basename(path)), { force: true });
  }
}

export type WorkerTempSweep = {
  /** True when the owner id is a session or integration attempt recorded in this server's SQLite store. */
  recorded(owner: string): boolean;
  /** True when this owner's directories may go (it maps to no non-terminal Task, or to the Task being retired). */
  removable(owner: string): boolean;
  /** Defaults to the OS temp directory. */
  tempRoot?: string;
};

async function registered(serverData: string) {
  const entries = new Map<string, string>();
  const names = await readdir(registryPath(serverData)).catch(() => [] as string[]);
  for (const name of names) {
    if (!workerTempOwner(name)) continue;
    try {
      const { path } = JSON.parse(await readFile(registryPath(serverData, name), "utf8")) as { path?: unknown };
      if (typeof path === "string" && isAbsolute(path) && resolve(path) === path && basename(path) === name) {
        entries.set(path, name);
      }
    } catch {
      // A torn or foreign record names nothing this server can prove it created.
    }
  }
  return entries;
}

/**
 * Removes non-live temp directories this server created whose owners are removable. Symlinks, non-directories
 * and directories owned by another account are never followed or removed. Returns the removed paths.
 */
export async function sweepWorkerTemp(dataDir: string, sweep: WorkerTempSweep): Promise<string[]> {
  const serverData = await realpath(dataDir);
  const tempRoot = await realpath(sweep.tempRoot ?? tmpdir());
  const records = await registered(serverData);
  const candidates = new Map<string, string | undefined>([...records].map(([path, name]) => [path, name]));
  const names = await readdir(tempRoot).catch(() => [] as string[]);
  for (const name of names) {
    const owner = workerTempOwner(name);
    const path = join(tempRoot, name);
    if (owner && !candidates.has(path) && sweep.recorded(owner)) candidates.set(path, undefined);
  }
  const uid = process.getuid?.();
  const removed: string[] = [];
  for (const [path, record] of candidates) {
    const owner = workerTempOwner(basename(path))!;
    if (live.has(path) || !sweep.removable(owner)) continue;
    // A registry record may only name a directory directly under the temp root being swept.
    if (await realpath(dirname(path)).catch(() => undefined) !== tempRoot) continue;
    let entry: Stats | undefined;
    try {
      entry = await lstat(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") continue;
    }
    if (entry && entry.isDirectory() && !entry.isSymbolicLink() && (uid === undefined || entry.uid === uid)) {
      // rm removes symlinks inside the tree as links; it never descends into their targets.
      if (live.has(path)) continue;
      const ok = await rm(path, { recursive: true, force: true }).then(() => true, () => false);
      if (!ok) continue;
      removed.push(path);
    }
    if (record) await rm(registryPath(serverData, record), { force: true }).catch(() => {});
  }
  return removed;
}
