import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const tempName = new RegExp(`^ygg-(${uuid})-[A-Za-z0-9]{6}$`);
export const workerTempRegistry = "worker-temp";
export const workerTempMarker = ".ygg-owner";
const orphanGraceMs = 5 * 60_000;
const legacyBackstopMs = 24 * 60 * 60_000;

// Shared by all servers and probes in this process.
const live = new Set<string>();
const exec = promisify(execFile);
let ownStart: Promise<string> | undefined;

export function workerTempOwner(name: string) {
  return tempName.exec(name)?.[1];
}

async function processStart(pid: number) {
  // A stable OS start time lets the sweep distinguish a reused PID from the creator.
  const { stdout } = await exec("/bin/ps", ["-p", String(pid), "-o", "lstart="], {
    env: { LC_ALL: "C", TZ: "UTC" }, timeout: 2000,
  });
  const start = stdout.trim();
  if (!start) throw new Error("Could not read process start time");
  return start;
}

type Creator = { pid: number; startedAt: string; dataDir: string };

function registryPath(serverData: string, name?: string) {
  return name ? join(serverData, workerTempRegistry, name) : join(serverData, workerTempRegistry);
}

/** Marks a freshly created temp directory live and records this server as its creator. */
export async function registerWorkerTemp(serverData: string, path: string) {
  live.add(path);
  const owner = workerTempOwner(basename(path));
  if (!owner) return;
  ownStart ??= processStart(process.pid).catch(error => {
    ownStart = undefined;
    throw error;
  });
  const marker: Creator = { pid: process.pid, startedAt: await ownStart, dataDir: serverData };
  await writeFile(join(path, workerTempMarker), JSON.stringify(marker), { mode: 0o600, flag: "wx" });
  await mkdir(registryPath(serverData), { recursive: true, mode: 0o700 });
  await writeFile(registryPath(serverData, basename(path)), JSON.stringify({ path, owner }), { mode: 0o600 });
}

/** Removes a temp directory this process created, then its registry record. */
export async function releaseWorkerTemp(serverData: string, path: string) {
  try {
    await rm(path, { recursive: true, force: true });
    await rm(registryPath(serverData, basename(path)), { force: true });
  } finally {
    live.delete(path);
  }
}

export type WorkerTempSweep = {
  /** True when the owner id is a session or integration attempt recorded in this server's SQLite store. */
  recorded(owner: string): boolean;
  /** True when this owner's directories may go (it maps to no non-terminal Task, or to the Task being retired). */
  removable(owner: string): boolean;
  /** Task-scoped sweeps leave foreign and legacy orphans for the periodic sweep. */
  reclaimOrphans?: boolean;
  /** Defaults to the OS temp directory. */
  tempRoot?: string;
};

async function readOwnerRecord(path: string, uid: number): Promise<Record<string, unknown> | null | undefined> {
  try {
    // Do not follow marker links or block opening a FIFO. Bound reads of malformed records.
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const entry = await file.stat();
      if (!entry.isFile() || entry.uid !== uid || entry.size > 8192) return null;
      const buffer = Buffer.alloc(entry.size);
      const { bytesRead } = await file.read(buffer);
      const value: unknown = JSON.parse(buffer.toString("utf8", 0, bytesRead));
      return value && typeof value === "object" ? value as Record<string, unknown> : null;
    } finally {
      await file.close();
    }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : null;
  }
}

function absolutePath(value: unknown): value is string {
  return typeof value === "string" && isAbsolute(value) && resolve(value) === value && !value.includes("\0");
}

function creator(value: Record<string, unknown>): Creator | undefined {
  const { pid, startedAt, dataDir } = value;
  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff &&
      typeof startedAt === "string" && startedAt && absolutePath(dataDir)) {
    return { pid, startedAt, dataDir };
  }
}

async function startIfAlive(pid: number): Promise<string | null | undefined> {
  try {
    process.kill(pid, 0);
  } catch (error) {
    // An inaccessible process is still potentially live.
    return (error as NodeJS.ErrnoException).code === "ESRCH" ? null : undefined;
  }
  return processStart(pid).catch(() => undefined);
}

async function directoryMissing(path: string) {
  try {
    const entry = await lstat(path);
    return !entry.isDirectory() && !entry.isSymbolicLink();
  } catch (error) {
    return ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");
  }
}

/** Sweep only direct children of the temp root with a worker name and this account's uid. */
export async function sweepWorkerTemp(dataDir: string, sweep: WorkerTempSweep): Promise<string[]> {
  const uid = process.getuid?.();
  if (uid === undefined) return [];
  const serverData = await realpath(dataDir);
  const tempRoot = await realpath(sweep.tempRoot ?? tmpdir());
  const registry = registryPath(serverData);
  const records = await readdir(registry).catch(() => [] as string[]);
  const entries = await readdir(tempRoot);
  const registryNames = new Set(records);
  const starts = new Map<number, Promise<string | null | undefined>>();
  const now = Date.now();
  const removed: string[] = [];
  for (const name of new Set([...records, ...entries])) {
    const owner = workerTempOwner(name);
    if (!owner) continue;
    const path = join(tempRoot, name);
    if (live.has(path)) continue;
    const recordPath = join(registry, name);
    const record = registryNames.has(name) ? await readOwnerRecord(recordPath, uid) : undefined;
    const registered = absolutePath(record?.path) && basename(record.path) === name &&
      await realpath(dirname(record.path)).catch(() => undefined) === tempRoot;
    const local = registered || sweep.recorded(owner);
    if (!local && sweep.reclaimOrphans === false) continue;

    const entry = await lstat(path).catch(() => undefined);
    if (!entry?.isDirectory() || entry.uid !== uid) {
      if (registered && sweep.removable(owner)) await rm(recordPath, { force: true }).catch(() => {});
      continue;
    }
    const value = await readOwnerRecord(join(path, workerTempMarker), uid);
    const marker = value && creator(value);
    if (value !== undefined && !marker) continue;
    const belongsHere = local && (!marker || marker.dataDir === serverData);
    if (belongsHere && !sweep.removable(owner)) continue;
    const age = now - entry.mtimeMs;
    let eligible = belongsHere || (value === undefined && age >= legacyBackstopMs && sweep.reclaimOrphans !== false);
    if (marker) {
      const reclaim = sweep.reclaimOrphans !== false && age >= orphanGraceMs;
      if (!belongsHere && !reclaim) continue;
      let start = starts.get(marker.pid);
      if (!start) {
        start = startIfAlive(marker.pid);
        starts.set(marker.pid, start);
      }
      const actualStart = await start;
      const gone = actualStart === null || (actualStart !== undefined && actualStart !== marker.startedAt) ||
        await directoryMissing(marker.dataDir);
      const thisProcess = marker.pid === process.pid && actualStart === marker.startedAt;
      eligible = (belongsHere && (thisProcess || gone)) || (reclaim && gone);
    }
    if (!eligible || live.has(path)) continue;
    // Recheck after the asynchronous ownership checks. rm unlinks nested symlinks without following them.
    const current = await lstat(path).catch(() => undefined);
    if (!current?.isDirectory() || current.uid !== uid || current.ino !== entry.ino || current.dev !== entry.dev ||
        live.has(path)) continue;
    const ok = await rm(path, { recursive: true, force: true }).then(() => true, () => false);
    if (!ok) continue;
    removed.push(path);
    if (registered) await rm(recordPath, { force: true }).catch(() => {});
  }
  return removed;
}
