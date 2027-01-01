import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdtemp, readdir, realpath, rm, stat } from "node:fs/promises";
import { hasMinimumFreeSpace } from "../disk-space.js";
import { tmpdir, userInfo } from "node:os";
import { isAbsolute, join, posix } from "node:path";
import {
  acceptanceResultDetailLimit, acceptanceSettingsSchema, acceptanceTestResultSchema, gitShaSchema,
  MAX_ACCEPTANCE_FILES, MAX_ACCEPTANCE_FILE_BYTES,
  type AcceptanceCacheMount, type AcceptanceIsolation, type AcceptanceRunReport,
  type AcceptanceRunStep, type AcceptanceSettings, type AcceptanceTestResult,
} from "@ygg/protocol";
import { within } from "../board/files.js";
import { git, openRepository } from "../board/git.js";
import { checkoutsRoot } from "../orchestration/checkout-place.js";
import { mutateWorktrees } from "../orchestration/worktrees.js";
import { canonicalPath } from "../m8/worker-state.js";
import { containerEndpoints } from "./docker-sockets.js";

export const acceptanceRunLabel = "ygg.acceptance";
export const acceptanceOwnerLabel = "ygg.acceptance.owner_pid";
export const candidateUid = 10001;

export interface ContainerRun {
  name: string;
  ownerPid: number;
  packageId: string;
  volume: string;
  image: string;
  network: "bridge" | "none";
  isolation: AcceptanceIsolation;
  snapshot: string;
  cacheMounts: AcceptanceCacheMount[];
}

interface ExecOptions {
  cwd?: "/work" | "/acceptance";
  capture?: boolean;
  candidate?: boolean;
  signal?: AbortSignal;
  onOutput?: () => void;
}

export interface ContainerEngine {
  probe(): Promise<"unreachable" | "missing" | "remote" | "ready">;
  writePackage(volume: string, image: string, files: Record<string, string>, signal?: AbortSignal): Promise<void>;
  revisePackage(revision: PackageVolumeRevision, signal?: AbortSignal): Promise<string>;
  removePackage(volume: string): Promise<void>;
  start(run: ContainerRun, signal?: AbortSignal): Promise<void>;
  exec(name: string, args: string[], options?: ExecOptions): Promise<{ exitCode: number | null; stdout: Buffer }>;
  prepare(run: ContainerRun, options?: ExecOptions): Promise<void>;
  disableNetwork(run: ContainerRun, signal?: AbortSignal): Promise<void>;
  sample(name: string): Promise<{ running: boolean; cpuPercent?: number; outputBytes?: number }>;
  remove(name: string): Promise<void>;
  listRuns(): Promise<{ name: string; ownerPid: number }[]>;
}

export interface PackageVolumeRevision {
  sourceVolume: string;
  sourceDigest: string;
  volume: string;
  image: string;
  files: Record<string, string>;
  deleteFiles: string[];
}

export interface AcceptanceRunSpec {
  packageId: string;
  volume: string;
  digest: string;
  projectPath: string;
  commit: string;
  isolation: AcceptanceIsolation;
  settings: AcceptanceSettings & { image: string };
  dataDir?: string;
}

export interface AcceptanceRunOptions {
  signal?: AbortSignal;
  onStep?: (step: AcceptanceRunStep) => void;
  onStalled?: (stalled: boolean) => void;
  watchMs?: number;
  stallMs?: number;
  minFreeGb?: number;
}

export function acceptanceDigest(entries: { path: string; sha256: string }[]): string {
  const sorted = [...entries].sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  return createHash("sha256").update(sorted.map(({ path, sha256 }) => `${sha256}  ./${path}\n`).join("")).digest("hex");
}

export const packageManifestCommand = ["find", ".", "!", "-type", "d", "-exec", "sh", "-ec", String.raw`
  for file do
    test -f "$file" && test ! -L "$file" || exit 1
    sum=$(sha256sum < "$file")
    size=$(wc -c < "$file")
    printf '%.64s\0%s\0%d\0' "$sum" "$file" "$((size))"
  done
`, "digest", "{}", "+"];

type PackageFileEntry = { path: string; sha256: string; bytes: number };

export function packageFileEntries(files: Record<string, string>): PackageFileEntry[] {
  return Object.entries(files).map(([path, content]) => ({
    path, sha256: createHash("sha256").update(content).digest("hex"), bytes: Buffer.byteLength(content),
  }));
}

export function parsePackageManifest(stdout: Buffer): PackageFileEntry[] {
  const fields = new TextDecoder("utf-8", { fatal: true }).decode(stdout).split("\0");
  if (fields.pop() !== "" || fields.length % 3 !== 0) throw new Error("Invalid package manifest");
  const entries: PackageFileEntry[] = [];
  for (let i = 0; i < fields.length; i += 3) {
    const [sha256, path, size] = fields.slice(i, i + 3);
    const bytes = Number(size);
    if (!/^[a-f0-9]{64}$/.test(sha256) || !path.startsWith("./") || /[\r\n]/.test(path) ||
        !/^\d+$/.test(size) || !Number.isSafeInteger(bytes)) throw new Error("Invalid package manifest");
    entries.push({ path: path.slice(2), sha256, bytes });
  }
  return entries;
}

export function revisedPackageDigest(source: PackageFileEntry[], { sourceDigest, files, deleteFiles }: PackageVolumeRevision): string {
  if (acceptanceDigest(source) !== sourceDigest) throw new Error("Invalid source package digest");
  const entries = new Map(source.map(entry => [entry.path, entry]));
  for (const path of new Set(deleteFiles)) {
    if (!entries.delete(path)) throw new Error("Package file to delete was absent from the source");
  }
  for (const entry of packageFileEntries(files)) entries.set(entry.path, entry);
  if (!entries.has("run.sh") || entries.size > MAX_ACCEPTANCE_FILES ||
      [...entries.values()].reduce((total, entry) => total + entry.bytes, 0) > MAX_ACCEPTANCE_FILE_BYTES) {
    throw new Error("Invalid revised package size or entry point");
  }
  for (const path of entries.keys()) {
    for (let split = path.lastIndexOf("/"); split > 0; split = path.lastIndexOf("/", split - 1)) {
      if (entries.has(path.slice(0, split))) throw new Error("A package file cannot also be a directory");
    }
  }
  return acceptanceDigest([...entries.values()]);
}

export function parseAcceptanceResults(results: Buffer): AcceptanceTestResult[] {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(results);
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (!lines.length) throw new Error("Empty acceptance results");
  const names = new Set<string>();
  return lines.map(line => {
    const result = acceptanceTestResultSchema.parse(JSON.parse(line));
    if (names.has(result.test)) throw new Error("Duplicate acceptance test");
    names.add(result.test);
    if (result.detail !== undefined) result.detail = result.detail.slice(0, acceptanceResultDetailLimit);
    return result;
  });
}

const reservedMounts = ["/work", "/snapshot", "/acceptance", "/out", "/tmp", "/etc", "/dev", "/proc", "/sys", "/usr", "/bin", "/sbin", "/lib", "/run", "/var/run"];
const overlaps = (a: string, b: string) => within(a, b) || within(b, a);

async function validatedCaches(mounts: AcceptanceCacheMount[], privatePaths: string[]) {
  const sources = await Promise.all(mounts.map(async mount => {
    if (!isAbsolute(mount.hostPath)) throw new Error("Cache path must be absolute");
    return realpath(mount.hostPath);
  }));
  const targets = new Set<string>();
  const caches: AcceptanceCacheMount[] = [];
  for (const [i, { containerPath }] of mounts.entries()) {
    const hostPath = sources[i];
    const target = posix.normalize(containerPath).replace(/\/$/, "");
    if (!target || containerPath.split("/").some(part => part === "." || part === "..") ||
        reservedMounts.some(dir => overlaps(dir, target)) ||
        [...targets].some(dir => overlaps(dir, target)) || /[\r\n\0]/.test(hostPath) ||
        privatePaths.some(dir => overlaps(dir, hostPath)) || !(await stat(hostPath)).isDirectory()) {
      throw new Error("Invalid acceptance cache mount");
    }
    targets.add(target);
    caches.push({ hostPath, containerPath: target });
  }
  return caches;
}

async function scratchBytes(path: string): Promise<number> {
  const entry = await lstat(path);
  if (!entry.isDirectory()) return entry.size;
  let bytes = 0;
  for (const name of await readdir(path)) bytes += await scratchBytes(join(path, name));
  return bytes;
}

function watchRun(engine: ContainerEngine, name: string, options: AcceptanceRunOptions) {
  const watchMs = options.watchMs ?? 60_000;
  const stallMs = options.stallMs ?? 600_000;
  let lastActivity = performance.now();
  let outputBytes = 0;
  let sampling = false;
  let stopped = false;
  let stalled = false;
  function setStalled(value: boolean) {
    if (stalled === value) return;
    stalled = value;
    options.onStalled?.(value);
  }
  function activity() {
    lastActivity = performance.now();
    setStalled(false);
  }
  const timer = setInterval(async () => {
    if (sampling) return;
    sampling = true;
    try {
      const sample = await engine.sample(name);
      if (stopped) return;
      const grew = sample.outputBytes !== undefined && sample.outputBytes > outputBytes;
      outputBytes = sample.outputBytes ?? outputBytes;
      if (grew || (sample.cpuPercent ?? 0) > 0) activity();
      else if (sample.running && sample.cpuPercent !== undefined && performance.now() - lastActivity >= stallMs) {
        setStalled(true);
      } else if (!sample.running) activity();
    } catch {
      // A failed sample cannot establish inactivity.
      lastActivity = performance.now();
    } finally {
      sampling = false;
    }
  }, watchMs);
  timer.unref();
  return {
    activity,
    stop() {
      stopped = true;
      clearInterval(timer);
      setStalled(false);
    },
  };
}

function ownerExited(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

export async function cleanUpAcceptanceContainers(engine: ContainerEngine): Promise<void> {
  const runs = await engine.listRuns();
  await Promise.all(runs.filter(run => ownerExited(run.ownerPid)).map(run => engine.remove(run.name)));
}

const errors: Record<AcceptanceRunStep, string> = {
  disk: "Insufficient free space for acceptance",
  snapshot: "Could not prepare the acceptance snapshot or validate its settings",
  container: "Could not start the acceptance container",
  digest: "Acceptance package digest check failed",
  setup: "Acceptance setup failed",
  network_off: "Could not disable the acceptance container's external network",
  test: "Acceptance run.sh could not start or was interrupted",
  results: "Acceptance results.jsonl is missing or invalid",
  cleanup: "Acceptance cleanup failed",
};

export async function runAcceptance(engine: ContainerEngine, spec: AcceptanceRunSpec, options: AcceptanceRunOptions = {}): Promise<AcceptanceRunReport> {
  const report: AcceptanceRunReport = { outcome: "infra_error", tests: [], setupDurationMs: 0, scratchBytes: 0 };
  const { signal } = options;
  let step: AcceptanceRunStep = "disk";
  let temp: string | undefined;
  let repo: Awaited<ReturnType<typeof openRepository>> | undefined;
  let snapshot: string | undefined;
  let startAttempted = false;
  let watchdog: ReturnType<typeof watchRun> | undefined;
  let cleanupFailed = false;
  const name = `ygg-acceptance-run-${randomUUID()}`;

  const advance = (next: AcceptanceRunStep) => {
    signal?.throwIfAborted();
    step = next;
    options.onStep?.(next);
  };
  const exec = (args: string[], config: ExecOptions = {}) => {
    signal?.throwIfAborted();
    return engine.exec(name, args, { ...config, signal, onOutput: watchdog?.activity });
  };
  try {
    advance("disk");
    const tempRoot = await realpath(tmpdir());
    if (!await hasMinimumFreeSpace(tempRoot, options.minFreeGb)) throw new Error();
    advance("snapshot");
    gitShaSchema.parse(spec.commit);
    const settings = acceptanceSettingsSchema.parse(spec.settings);
    if (!settings.image || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(spec.volume)) throw new Error();
    repo = await openRepository(spec.projectPath);
    temp = await mkdtemp(join(tempRoot, "ygg-acceptance-"));
    const worktree = join(temp, "snapshot");
    const caches = settings.cacheMounts ?? [];
    const home = userInfo().homedir;
    const dataDir = spec.dataDir ?? process.env.YGG_DATA_DIR ?? join(home, ".yggdrasill");
    const privatePaths = caches.length ? [
      repo.root, repo.commonDir, await checkoutsRoot(), temp,
      await canonicalPath(dataDir), await canonicalPath(join(dataDir, "acceptance")),
      ...(await containerEndpoints([home, process.env.HOME ?? home], [process.env])).sockets,
    ] : [];
    const cacheMounts = await validatedCaches(caches, privatePaths);
    await mutateWorktrees(repo.root, ({ root }) => git(root, "-c", "core.hooksPath=/dev/null",
      "-c", "core.sparseCheckout=false", "worktree", "add", "--quiet", "--detach", worktree, spec.commit), true);
    snapshot = worktree;

    advance("container");
    const run: ContainerRun = {
      name, ownerPid: process.pid, packageId: spec.packageId, volume: spec.volume, image: settings.image,
      isolation: spec.isolation, network: settings.network ?? "bridge", snapshot, cacheMounts,
    };
    startAttempted = true;
    await engine.start(run, signal);
    watchdog = watchRun(engine, name, options);

    advance("digest");
    const digest = await exec(packageManifestCommand, { cwd: "/acceptance", capture: true });
    if (digest.exitCode !== 0) throw new Error();
    const entries = parsePackageManifest(digest.stdout);
    if (!entries.some(entry => entry.path === "run.sh") || acceptanceDigest(entries) !== spec.digest) throw new Error();

    advance("setup");
    const setupStarted = performance.now();
    try {
      await engine.prepare(run, { signal, onOutput: watchdog.activity });
      for (const command of settings.setupCommands ?? []) {
        if ((await exec(["sh", "-ec", command], { candidate: spec.isolation === "separated" })).exitCode !== 0) throw new Error();
      }
      if ((await exec(["rm", "-f", "/out/results.jsonl"])).exitCode !== 0) throw new Error();
    } finally {
      report.setupDurationMs = Math.round(performance.now() - setupStarted);
    }

    advance("network_off");
    await engine.disableNetwork(run, signal);

    advance("test");
    const testStarted = performance.now();
    try {
      report.exitCode = (await exec(["sh", "/acceptance/run.sh"])).exitCode;
      if (report.exitCode === null) throw new Error();
    } finally {
      report.testDurationMs = Math.round(performance.now() - testStarted);
    }

    advance("results");
    const results = await exec(["sh", "-ec", 'file="$YGG_OUT/results.jsonl"; test ! -L "$file"; test -f "$file"; cat "$file"'], { capture: true });
    if (results.exitCode !== 0) throw new Error();
    report.tests = parseAcceptanceResults(results.stdout);
    report.outcome = report.tests.some(test => test.outcome === "error") ? "error"
      : report.tests.some(test => test.outcome === "fail") ? "fail" : "pass";
  } catch {
    report.infraError = errors[step];
  } finally {
    const cleanup = async (action: () => unknown) => {
      try { await action(); } catch { cleanupFailed = true; }
    };
    await cleanup(() => watchdog?.stop());
    await cleanup(() => options.onStep?.("cleanup"));
    if (startAttempted) {
      if (!signal?.aborted && watchdog) {
        report.scratchBytes += (await engine.sample(name).catch(() => undefined))?.outputBytes ?? 0;
      }
      await cleanup(() => engine.remove(name));
    }
    if (repo && snapshot) {
      const { root } = repo;
      const path = snapshot;
      await cleanup(async () => { report.scratchBytes += await scratchBytes(path); });
      await cleanup(() => mutateWorktrees(root, () => git(root, "worktree", "remove", "--force", path), true));
    }
    const scratch = temp;
    if (scratch) await cleanup(() => rm(scratch, { recursive: true, force: true }));
  }
  if (cleanupFailed || signal?.aborted || report.infraError) {
    report.outcome = "infra_error";
    report.tests = [];
    report.infraError = cleanupFailed ? errors.cleanup : signal?.aborted ? "Acceptance cancelled" : report.infraError;
  }
  return report;
}
