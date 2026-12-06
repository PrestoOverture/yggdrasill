import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerWorkerTemp, releaseWorkerTemp, sweepWorkerTemp, workerTempRegistry } from "../src/m8/worker-temp.js";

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

test("removes a terminal Task's temp dir and keeps a live one and one of a non-terminal Task", async () => {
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
