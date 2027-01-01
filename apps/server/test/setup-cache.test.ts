import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workItemCheckSchema, type WorkItemCheck } from "@ygg/protocol";
import { git, gitLine } from "../src/board/git.js";
import { confine } from "../src/m8/confinement.js";
import { checkConfinedCommit, removeIntegration } from "../src/m8/integration.js";
import { cloneDependencyTree, setupCacheDirectory, type SetupCacheOptions } from "../src/m8/setup-cache.js";
import { createIntegrationWorktree, createTaskWorktree } from "../src/orchestration/worktrees.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";

isolateCheckouts();

const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;
function confinedTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run);
  else test(name, run, 15_000);
}

const copyForTest: NonNullable<SetupCacheOptions["clone"]> = (source, destination) =>
  cpSync(source, destination, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });

async function fixture(run: (h: Awaited<ReturnType<typeof prepare>>) => Promise<void>) {
  const temp = await mkdtemp(join(await realpath(tmpdir()), "ygg-setup-cache-test-"));
  const environment = { PATH: process.env.PATH, HOME: process.env.HOME };
  try {
    await run(await prepare(temp));
  } finally {
    for (const [name, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(temp, { recursive: true, force: true });
  }
}

async function prepare(temp: string) {
  const root = join(temp, "repo");
  const data = join(temp, "data");
  const home = join(temp, "home");
  const bin = join(temp, "bin");
  const workspace = "packages/leaf";
  await Promise.all([mkdir(join(root, workspace), { recursive: true }), mkdir(data), mkdir(home), mkdir(bin)]);
  const version = join(bin, "version");
  const fail = join(bin, "fail");
  await writeFile(version, "1.4.0\n");
  await writeFile(join(bin, "bun"), `#!/bin/sh
set -eu
if test "$1" = --version; then exec /bin/cat "${version}"; fi
test "$#" = 4
test "$1" = install
test "$2" = --frozen-lockfile
test "$3" = --ignore-scripts
test "$4" = "--cache-dir=$TMPDIR/cache/bun"
test "$YGG_CONFINED" = 1
touch "$TMPDIR/install-ran"
mkdir -p node_modules ${workspace}/node_modules
printf clean > node_modules/marker
printf workspace > ${workspace}/node_modules/marker
ln -s ../${workspace} node_modules/leaf
if test -f "${fail}"; then exit 23; fi
`, { mode: 0o755 });
  process.env.PATH = `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`;
  process.env.HOME = home;
  await git(root, "init", "-b", "main");
  const write = (path: string, value: string) => writeFile(join(root, path), value);
  await write("package.json", '{"name":"fixture","workspaces":["packages/*"]}');
  await write(`${workspace}/package.json`, '{"name":"leaf","version":"1.0.0"}');
  await write("bun.lock", '{"lockfileVersion":1}');
  const commit = async () => {
    await git(root, "add", "--all");
    await git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "-c", "commit.gpgsign=false", "commit", "-m", "fixture");
    return gitLine(root, "rev-parse", "HEAD");
  };
  const sha = await commit();
  const project = { path: root, id: randomUUID(), name: "fixture", addedAt: new Date().toISOString() };
  const cacheRoot = join(data, setupCacheDirectory);
  const cacheProject = async () => join(cacheRoot, (await readdir(cacheRoot))[0]);
  const entries = async () => readdir(await cacheProject());
  let space = true;
  const check = async (install: boolean,
    options: { sha?: string; command?: string; cwd?: string; clone?: SetupCacheOptions["clone"] } = {}) => {
    const attempt = randomUUID();
    const head = options.sha ?? sha;
    const { path } = await createIntegrationWorktree(root, attempt, head);
    try {
      const command = [
        "set -eu",
        `test ${install ? "-f" : "! -e"} "$TMPDIR/install-ran"`,
        'test "$(cat node_modules/marker)" = clean',
        `test "$(cat ${workspace}/node_modules/marker)" = workspace`,
        "test -f node_modules/leaf/package.json",
        options.command ?? ":",
      ].join("\n");
      const result = await checkConfinedCommit(project, path, head, {
        command, cwd: options.cwd ?? ".", timeoutSec: 10, junitPath: undefined, bindings: [],
      },
        data, attempt, new AbortController().signal, () => new Date().toISOString(), undefined, text => text,
        { clone: options.clone ?? copyForTest, hasSpace: async () => space });
      return workItemCheckSchema.parse(result);
    } finally {
      await removeIntegration(project, attempt);
    }
  };
  return { root, data, cacheRoot, cacheProject, entries, version, fail, project, sha, write, commit, check,
    setSpace: (available: boolean) => { space = available; } };
}

function expectMode(result: WorkItemCheck, mode: "cold" | "warm" | "fallback") {
  expect(result).toMatchObject({ outcome: "passed", setup: { cache: { mode, reason: expect.any(String) } } });
}

confinedTest("a cold confined install is reused without running setup, and test writes stay in the checkout", () => fixture(async h => {
  const writeModules = 'printf test-change > node_modules/marker; printf test-change > packages/leaf/node_modules/marker';
  expectMode(await h.check(true, { command: writeModules }), "cold");
  expect(await h.entries()).toHaveLength(1);
  expectMode(await h.check(false, { command: writeModules }), "warm");
  expectMode(await h.check(false), "warm");
}));

confinedTest("a changed lockfile, workspace manifest, package manager version or check cwd needs a cold install", () => fixture(async h => {
  expectMode(await h.check(true), "cold");
  await h.write("code.ts", "export const value = 1;");
  expectMode(await h.check(false, { sha: await h.commit() }), "warm");
  await h.write("bun.lock", '{"lockfileVersion":2}');
  expectMode(await h.check(true, { sha: await h.commit() }), "cold");
  await h.write("packages/leaf/package.json", '{"name":"leaf","version":"2.0.0"}');
  const sha = await h.commit();
  expectMode(await h.check(true, { sha }), "cold");
  await writeFile(h.version, "1.4.1\n");
  expectMode(await h.check(true, { sha }), "cold");
  expectMode(await h.check(false, { sha }), "warm");
  expectMode(await h.check(true, { sha, cwd: "./" }), "cold");
}));

confinedTest("a failed cold setup leaves no cached install", () => fixture(async h => {
  await writeFile(h.fail, "");
  const failed = await h.check(true);
  expect(failed).toMatchObject({ outcome: "failed", failureKind: "setup",
    setup: { exitCode: 23, cache: { mode: "cold", reason: "No matching install" } } });
  expect(await readdir(h.cacheRoot)).toEqual([]);
  await rm(h.fail);
  expectMode(await h.check(true), "cold");
  expectMode(await h.check(false), "warm");
}));

confinedTest("a partial restore failure or corrupt cache runs cold setup and still passes the same check", () => fixture(async h => {
  expectMode(await h.check(true), "cold");
  let calls = 0;
  const clone: SetupCacheOptions["clone"] = (source, destination) => {
    copyForTest(source, destination);
    if (++calls === 2) throw new Error("fixture clone failure after writing the destination");
  };
  expect(await h.check(true, { clone })).toMatchObject({ outcome: "passed", setup: {
    cache: { mode: "fallback", reason: "Could not clone the cached install" },
  } });
  const entry = join(await h.cacheProject(), (await h.entries())[0]);
  await writeFile(join(entry, "tree", "0", "marker"), "dirty");
  expect(await h.check(true)).toMatchObject({ outcome: "passed", setup: {
    cache: { mode: "fallback", reason: "Cached install is corrupt" },
  } });
  expectMode(await h.check(false), "warm");
}));

confinedTest("setup cache evicts the least recently used install and clears all projects when space is low", () => fixture(async h => {
  const checkVersion = async (version: string, mode: "cold" | "warm") => {
    await writeFile(h.version, version + "\n");
    expectMode(await h.check(mode !== "warm"), mode);
  };
  for (const version of ["1.0.0", "2.0.0", "3.0.0"]) await checkVersion(version, "cold");
  await checkVersion("1.0.0", "warm");
  await checkVersion("4.0.0", "cold");
  expect(await h.entries()).toHaveLength(3);
  await checkVersion("1.0.0", "warm");
  await checkVersion("2.0.0", "cold");
  const otherProject = join(h.cacheRoot, "other-project");
  await mkdir(otherProject);
  await writeFile(join(otherProject, "entry"), "fixture");
  h.setSpace(false);
  expect(await h.check(true)).toMatchObject({ outcome: "passed", setup: {
    cache: { mode: "fallback", reason: "Low disk space" },
  } });
  expect(await readdir(h.cacheRoot)).toEqual([]);
}));

confinedTest("the worker and check profiles deny writes to the server's setup cache", () => fixture(async h => {
  expectMode(await h.check(true), "cold");
  const cache = join(await h.cacheProject(), (await h.entries())[0], "tree", "0", "marker");
  const worker = await createTaskWorktree(h.root, "cache-probe", h.sha);
  const boundary = await confine("task-worker", worker.path, h.root, h.data, "cache-probe");
  try {
    const child = Bun.spawn([boundary.command, ...boundary.args, "/bin/sh", "-ec", `
      touch worker-can-write-here
      if cat "$1" >/dev/null 2>&1; then exit 91; fi
      if (printf bad > "$1") 2>/dev/null; then exit 92; fi
    `, "probe", cache], { cwd: worker.path, env: { ...process.env, ...boundary.env }, stderr: "pipe" });
    expect(await child.exited).toBe(0);
    expect(await readFile(cache, "utf8")).toBe("clean");
    expectMode(await h.check(false, { command: `
      if cat '${cache}' >/dev/null 2>&1; then exit 93; fi
      if (printf bad > '${cache}') 2>/dev/null; then exit 94; fi
    ` }), "warm");
  } finally {
    await boundary.dispose();
  }
}));

function supportsNativeClone() {
  if (skipReason) return false;
  const dir = mkdtempSync(join(tmpdir(), "ygg-test-clone-"));
  try {
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "marker"), "probe");
    cloneDependencyTree(join(dir, "src"), join(dir, "clone"));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.skipIf(!supportsNativeClone())("APFS clonefile restores the install and isolates writes through the confined runner", () =>
  fixture(async h => {
    const clone = cloneDependencyTree;
    expectMode(await h.check(true, { clone }), "cold");
    expectMode(await h.check(false, { clone, command: 'printf new > node_modules/marker' }), "warm");
    expectMode(await h.check(false, { clone }), "warm");
  }), 15_000);
