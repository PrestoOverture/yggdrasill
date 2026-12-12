import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chown, mkdir, mkdtemp, readdir, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.js";
import { registerWorkerTemp, releaseWorkerTemp, sweepWorkerTemp, workerTempMarker, workerTempRegistry } from "../src/m8/worker-temp.js";
import { openStore } from "../src/store/index.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

function processStartTest(name: string, run: () => Promise<void>) {
  if (process.env.YGG_CONFINED === "1") test.skip(`${name} (Seatbelt denies spawning /bin/ps for process start times)`, run);
  else test(name, run);
}

const hour = 60 * 60_000;
const age = (path: string, ms: number) => {
  const date = new Date(Date.now() - ms);
  return utimes(path, date, date);
};

async function fixture(run: (h: { tempRoot: string; dataDir: string; outside: string }) => Promise<void>) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), "worker-temp-test-"));
  const h = { tempRoot: join(dir, "tmp"), dataDir: join(dir, "data"), outside: join(dir, "outside") };
  await Promise.all(Object.values(h).map(path => mkdir(path)));
  try { await run(h); } finally { await rm(dir, { recursive: true, force: true }); }
}

const exists = (path: string) => readdir(path).then(() => true, () => false);

/** A temp directory with content, as a worker would leave it. */
async function workerDir(tempRoot: string, owner = randomUUID(), suffix = "a1B2c3") {
  const path = join(tempRoot, `ygg-${owner}-${suffix}`);
  await mkdir(join(path, "cache"), { recursive: true });
  await writeFile(join(path, "cache", "file"), "x");
  return { path, owner };
}

/** A registry record left by a previous server process (crash or stop before disposal). */
async function orphanRecord(dataDir: string, path: string) {
  await mkdir(join(dataDir, workerTempRegistry), { recursive: true });
  const name = path.slice(path.lastIndexOf("/") + 1);
  await writeFile(join(dataDir, workerTempRegistry, name), JSON.stringify({ path, owner: name.slice(4, 40) }));
}

processStartTest("removes a terminal Task's temp dir and keeps a live one and one of a non-terminal Task", async () => {
  await fixture(async ({ tempRoot, dataDir }) => {
    const terminal = await workerDir(tempRoot);
    const running = await workerDir(tempRoot);
    const live = await workerDir(tempRoot);
    await orphanRecord(dataDir, terminal.path);
    await orphanRecord(dataDir, running.path);
    await registerWorkerTemp(dataDir, live.path);
    const removed = await sweepWorkerTemp(dataDir, {
      tempRoot, recorded: () => false,
      // Only the running Task's owner maps to a non-terminal Task.
      removable: owner => owner !== running.owner,
    });
    expect(removed).toEqual([terminal.path]);
    expect(await exists(terminal.path)).toBeFalse();
    expect(await exists(running.path)).toBeTrue();
    expect(await exists(live.path)).toBeTrue();
    expect((await readdir(join(dataDir, workerTempRegistry))).sort())
      .toEqual([running.path, live.path].map(path => path.slice(path.lastIndexOf("/") + 1)).sort());

    await releaseWorkerTemp(dataDir, live.path);
    expect(await exists(live.path)).toBeFalse();
    expect(await readdir(join(dataDir, workerTempRegistry))).toEqual([running.path.slice(running.path.lastIndexOf("/") + 1)]);
  });
});

test("on restart removes orphaned marked and SQLite-recorded dirs and leaves look-alikes alone", async () => {
  await fixture(async ({ tempRoot, dataDir }) => {
    const marked = await workerDir(tempRoot);
    await orphanRecord(dataDir, marked.path);
    const legacy = await workerDir(tempRoot);
    const unmarked = await workerDir(tempRoot);
    const notUuid = join(tempRoot, "ygg-host-check-a1B2c3");
    await mkdir(notUuid);
    const fileOwner = randomUUID();
    const file = join(tempRoot, `ygg-${fileOwner}-a1B2c3`);
    await writeFile(file, "not a directory");
    const removed = await sweepWorkerTemp(dataDir, {
      tempRoot,
      // Only the legacy owner is a session in this server's SQLite store; the unmarked one belongs to no one we know.
      recorded: owner => owner === legacy.owner || owner === fileOwner,
      removable: () => true,
    });
    expect(removed.sort()).toEqual([marked.path, legacy.path].sort());
    expect(await exists(unmarked.path)).toBeTrue();
    expect(await exists(notUuid)).toBeTrue();
    expect(await Bun.file(file).text()).toBe("not a directory");
    expect(await readdir(join(dataDir, workerTempRegistry))).toEqual([]);
  });
});

test("never follows a symlink, neither at the recorded path nor inside a removed dir", async () => {
  await fixture(async ({ tempRoot, dataDir, outside }) => {
    await writeFile(join(outside, "keep"), "keep");
    const linked = join(tempRoot, `ygg-${randomUUID()}-a1B2c3`);
    await symlink(outside, linked);
    await orphanRecord(dataDir, linked);
    const inner = await workerDir(tempRoot);
    await symlink(outside, join(inner.path, "escape"));
    await orphanRecord(dataDir, inner.path);
    const removed = await sweepWorkerTemp(dataDir, { tempRoot, recorded: () => true, removable: () => true });
    expect(removed).toEqual([inner.path]);
    expect(await exists(inner.path)).toBeFalse();
    expect(await Bun.file(join(outside, "keep")).text()).toBe("keep");
    expect(await Bun.file(join(linked, "keep")).text()).toBe("keep");
  });
});

processStartTest("reclaims foreign orphans and old unmarked dirs while protecting live and non-terminal owners", async () => {
  await fixture(async ({ tempRoot, dataDir, outside }) => {
    const child = Bun.spawn(["/bin/sleep", "30"]);
    try {
      const start = Bun.spawnSync(["/bin/ps", "-p", String(child.pid), "-o", "lstart="], {
        env: { LC_ALL: "C", TZ: "UTC" },
      }).stdout.toString().trim();
      expect(start).not.toBe("");
      const dead = Bun.spawn(["/usr/bin/true"]);
      await dead.exited;
      const mark = async (pid: number, startedAt: string, creatorDataDir: string, ms = hour) => {
        const entry = await workerDir(tempRoot);
        await writeFile(join(entry.path, workerTempMarker), JSON.stringify({ pid, startedAt, dataDir: creatorDataDir }));
        await age(entry.path, ms);
        return entry;
      };
      const deadPid = await mark(dead.pid, start, outside);
      const reusedPid = await mark(child.pid, "a previous process", outside);
      const noData = await mark(child.pid, start, join(outside, "deleted"));
      const liveServer = await mark(child.pid, start, outside, 48 * hour);
      const liveServerWithSharedData = await mark(child.pid, start, dataDir, 48 * hour);
      await orphanRecord(dataDir, liveServerWithSharedData.path);
      const freshOrphan = await mark(dead.pid, start, outside, 0);
      const old = await workerDir(tempRoot);
      await age(old.path, 48 * hour);
      const fresh = await workerDir(tempRoot);
      const ownTask = await mark(dead.pid, start, dataDir, 48 * hour);
      await orphanRecord(dataDir, ownTask.path);
      const ownLegacyTask = await workerDir(tempRoot);
      await age(ownLegacyTask.path, 48 * hour);
      const live = await workerDir(tempRoot);
      await registerWorkerTemp(dataDir, live.path);
      await age(live.path, 48 * hour);
      const linkedMarker = await workerDir(tempRoot);
      await symlink(join(deadPid.path, workerTempMarker), join(linkedMarker.path, workerTempMarker));
      await age(linkedMarker.path, 48 * hour);
      try {
        const removed = await sweepWorkerTemp(dataDir, {
          tempRoot,
          recorded: owner => owner === ownLegacyTask.owner,
          removable: owner => owner !== ownTask.owner && owner !== ownLegacyTask.owner,
        });
        expect(removed.sort()).toEqual([deadPid.path, reusedPid.path, noData.path, old.path].sort());
        for (const kept of [liveServer, liveServerWithSharedData, freshOrphan, fresh, ownTask, ownLegacyTask, live, linkedMarker]) {
          expect(await exists(kept.path)).toBeTrue();
        }
      } finally {
        await releaseWorkerTemp(dataDir, live.path);
      }
    } finally {
      child.kill();
      await child.exited;
    }
  });
});

test.skipIf(process.getuid?.() !== 0)("keeps old scratch owned by another uid (requires root)", async () => {
  await fixture(async ({ tempRoot, dataDir }) => {
    const foreign = await workerDir(tempRoot);
    await chown(foreign.path, 65534, 65534);
    await age(foreign.path, 48 * hour);
    const removed = await sweepWorkerTemp(dataDir, { tempRoot, recorded: () => true, removable: () => true });
    expect(removed).toEqual([]);
    expect(await exists(foreign.path)).toBeTrue();
  });
});

test("periodically sweeps worker scratch and stops sweeping on server shutdown", async () => {
  await fixture(async ({ dataDir }) => {
    const tempRoot = await realpath(tmpdir());
    const paths: string[] = [];
    const orphan = async () => {
      const { path } = await workerDir(tempRoot);
      paths.push(path);
      await age(path, 48 * hour);
      return path;
    };
    const interval = 25;
    const startup = await orphan();
    const store = openStore(":memory:");
    const { server, m8 } = startServer({ store, dataDir, port: 0, m8Timings: { tickMs: 0, workerTempSweepMs: interval } });
    let stopped = false;
    try {
      expect(await m8.tempCleanup).toContain(startup);
      const periodic = await orphan();
      const deadline = Date.now() + 1000;
      while (await exists(periodic) && Date.now() < deadline) await Bun.sleep(interval);
      expect(await exists(periodic)).toBeFalse();
      await server.stop(true);
      stopped = true;
      const afterShutdown = await orphan();
      await Bun.sleep(4 * interval);
      expect(await exists(afterShutdown)).toBeTrue();
    } finally {
      if (!stopped) await server.stop(true);
      store.close();
      await Promise.all(paths.map(path => rm(path, { recursive: true, force: true })));
    }
  });
});
