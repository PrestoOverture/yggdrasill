import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { workItemCheckSchema, type WorkItemCheckCounts } from "@ygg/protocol";
import { git, gitLine, openRepository } from "../src/board/git.js";
import { runnerRecipes } from "../src/board/upkeep.js";
import { changedFileCount } from "../src/m8/checkout-changes.js";
import { confine } from "../src/m8/confinement.js";
import { checkConfinedCommit, checkHostCandidate, removeHostCheck, removeIntegration } from "../src/m8/integration.js";
import { pythonGuidance, pythonLacks, sourceOnlyReason, syncSelection } from "../src/m8/python-packages.js";
import { setupCacheDirectory } from "../src/m8/setup-cache.js";
import { createTestRuns } from "../src/m8/test-run.js";
import {
  commitPendingChanges, createIntegrationWorktree, createTaskWorktree, listWorktrees, requireManagedWorktree,
} from "../src/orchestration/worktrees.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";
import { evilScripts, lock, packageIndex, uvProject, writeFiles } from "./fixtures/uv-project.js";

isolateCheckouts();

const temporary: string[] = [];
const path = process.env.PATH;
afterEach(async () => {
  process.env.PATH = path;
  await Promise.all(temporary.splice(0).map(folder => rm(folder, { recursive: true, force: true })));
});

async function folder() {
  const created = await realpath(await mkdtemp(join(tmpdir(), "ygg-uv-")));
  temporary.push(created);
  return created;
}

async function commit(root: string, files: Record<string, string> = {}) {
  await writeFiles(root, files);
  await git(root, "add", "--all", "--force");
  await git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false",
    "commit", "--allow-empty", "-qm", "fixture");
  return gitLine(root, "rev-parse", "HEAD");
}

async function repository(temp: string, files: Record<string, string>) {
  const root = join(temp, "repo");
  await mkdir(root);
  await git(root, "init", "-q", "-b", "main");
  await writeFiles(root, files);
  return root;
}

const project = (root: string) => ({ id: "py", name: "py", path: root, addedAt: new Date().toISOString() });

/** One check of a commit, confined as a Task's is. */
async function check(temp: string, root: string, sha: string, command: string) {
  const id = randomUUID();
  const data = join(temp, "data");
  await mkdir(data, { recursive: true });
  let output = "";
  const { path: checkout } = await createIntegrationWorktree(root, id, sha);
  try {
    const result = await checkConfinedCommit(project(root), checkout, sha,
      { command, cwd: ".", timeoutSec: 120, junitPath: undefined, bindings: [] }, data, id, new AbortController().signal,
      () => new Date().toISOString(), undefined, text => text,
      // Little free space on a Mac must not decide what this tests.
      { hasSpace: async () => true },
      chunk => { output += chunk.toString(); });
    return { result: workItemCheckSchema.parse(result) as ReturnType<typeof workItemCheckSchema.parse> & {
      counts?: WorkItemCheckCounts; detail?: string;
    }, output };
  } finally {
    await removeIntegration(project(root), id);
  }
}

const probes = (output: string) => output.split("\n").filter(line => line.startsWith("PROBE "));
const report = 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1';

const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : !Bun.which("uv") ? "requires uv" : undefined;
function uvTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run);
  else test(name, run, 180_000);
}

uvTest("locked packages are installed in two steps, no code runs with the network open, and the store is reused", async () => {
  const temp = await folder();
  const index = await packageIndex(temp);
  let stopped = false;
  try {
    // Another pytest on the computer, which must not be the one that runs.
    const bin = join(temp, "bin");
    await writeFiles(bin, { pytest: "#!/bin/sh\necho GLOBAL PYTEST\nexit 9\n" });
    await chmod(join(bin, "pytest"), 0o755);
    process.env.PATH = [bin, path].join(delimiter);

    const root = await repository(temp, uvProject(index.url));
    await lock(root, index.url, join(temp, "lock-cache"));
    // After the lock, which runs outside any sandbox and would use the committed environment.
    await writeFiles(root, evilScripts, 0o755);
    const sha = await commit(root);

    // Plain and through uv, with a group that only the command names. Then: a removed package stays removed.
    const command = [
      'case "$VIRTUAL_ENV" in */uv-env) ;; *) exit 1 ;; esac',
      report,
      'uv run --locked --group extras pytest --junitxml="$YGG_JUNIT_DIR/uv.xml"',
      'uv run --group extras python -c "import ygg_extra; print(\'EXTRA\')"',
      'rm -rf "$VIRTUAL_ENV"/lib/python*/site-packages/ygg_extra',
      'if uv run --group extras python -c "import ygg_extra" 2>/dev/null; then echo SYNCED; exit 1; fi',
      'touch "$UV_CACHE_DIR/written-by-project-code"',
      'cat "$TMPDIR/probe.log"',
    ].join(" && ");
    const first = await check(temp, root, sha, command);
    expect(first.result).toMatchObject({ outcome: "passed", setup: {
      command: "uv sync --frozen", outcome: "passed", cache: { mode: "cold" },
    } });
    expect(first.result.counts).toEqual({ passed: 4, failed: 0, skipped: 0 });
    expect(first.output).toContain("EXTRA");
    expect(first.output).not.toContain("GLOBAL PYTEST");
    const ran = probes(first.output);
    for (const who of ["build backend", "local backend", "installed package"]) {
      expect(ran).toContain(`PROBE ${who} network=closed`);
    }
    // Nothing of the project or of a package ran with the network open, and no file of the project was run by name.
    expect(ran.filter(line => !line.endsWith("network=closed"))).toEqual([]);

    // The next candidate changes only code. Without the index, any download would fail.
    const requests = index.requests();
    expect(requests).toBeGreaterThan(0);
    index.stop();
    stopped = true;
    const next = await commit(root, { "src/demo/__init__.py": "VALUE = 1  # changed\n" });
    const again = await check(temp, root, next, command);
    expect(again.result).toMatchObject({ outcome: "passed", setup: { cache: { mode: "warm" } } });
    expect(again.result.counts).toEqual({ passed: 4, failed: 0, skipped: 0 });
    expect(index.requests()).toBe(requests);

    // The kept store holds nothing that the builds or the tests wrote.
    const kept = join(temp, "data", setupCacheDirectory);
    const names = await readdir(kept, { recursive: true });
    expect(names.some(name => name.endsWith("manifest.json"))).toBeTrue();
    expect(names.filter(name => name.includes("written-by-project-code"))).toEqual([]);
  } finally {
    if (!stopped) index.stop();
  }
});

uvTest("a package with only a source distribution ends the setup, which names it, and is never built", async () => {
  const temp = await folder();
  const index = await packageIndex(temp);
  try {
    const root = await repository(temp, {
      "pyproject.toml": `[project]\nname = "demo"\nversion = "0.1"\nrequires-python = ">=3.11"\ndependencies = ["ygg-source"]\n`,
    });
    await lock(root, index.url, join(temp, "lock-cache"));
    const run = await check(temp, root, await commit(root), "true");
    expect(run.result).toMatchObject({ outcome: "failed", failureKind: "setup", setup: { command: "uv sync --frozen" } });
    expect(run.result.detail).toContain("The locked package ygg-source 1.0 has no wheel for this computer");
    expect(run.result.detail).toContain("--no-build");
    expect(run.output).not.toContain("PROBE");

    // The same package as a build requirement of the project.
    await writeFiles(root, {
      "pyproject.toml": `[project]\nname = "demo"\nversion = "0.1"\n[build-system]\nrequires = ["ygg-source"]\nbuild-backend = "ygg_backend"\n`,
      "uv.lock": `version = 1\nrequires-python = ">=3.11"\n[[package]]\nname = "demo"\nversion = "0.1"\nsource = { editable = "." }\n` +
        `[[package]]\nname = "other"\nversion = "1"\nsource = { registry = "${index.url}" }\n`,
    });
    const built = await check(temp, root, await commit(root), "true");
    expect(built.result).toMatchObject({ outcome: "failed", failureKind: "setup" });
    expect(built.result.detail).toContain("ygg-source");
    expect(built.output).not.toContain("PROBE");
  } finally {
    index.stop();
  }
});

uvTest("a build requirement that names a source is not fetched", async () => {
  const temp = await folder();
  const root = await repository(temp, {
    "pyproject.toml": `[project]\nname = "demo"\nversion = "0.1"\n[build-system]\nrequires = ["evil @ https://example.test/evil.tar.gz"]\n`,
    "uv.lock": 'version = 1\nrequires-python = ">=3.11"\n[[package]]\nname = "demo"\nversion = "0.1"\nsource = { editable = "." }\n',
  });
  const run = await check(temp, root, await commit(root), "true");
  expect(run.result).toMatchObject({ outcome: "error", failureKind: "setup" });
  expect(run.result.detail).toContain("is not a package name with a version");
});

uvTest("a person's host check installs the locked packages too", async () => {
  const temp = await folder();
  const index = await packageIndex(temp);
  try {
    const root = await repository(temp, uvProject(index.url));
    await lock(root, index.url, join(temp, "lock-cache"));
    await writeFiles(root, { ".yggdrasill/board.json":
      JSON.stringify({ version: 1, rev: 0, testCommand: report, features: [] }) });
    const sha = await commit(root);
    const attempt = randomUUID();
    const result = await checkHostCandidate(project(root), { candidateSha: sha, targetSha: sha,
      checks: { command: report, cwd: ".", timeoutSec: 120 } } as Parameters<typeof checkHostCandidate>[1],
    attempt, new AbortController().signal, () => new Date().toISOString()).finally(() => removeHostCheck(attempt));
    expect(result).toMatchObject({ outcome: "passed", boundary: "host" });
    expect(existsSync(join(root, ".venv"))).toBeFalse();
  } finally {
    index.stop();
  }
});

uvTest("a worker syncs into its checkout with the cache in its scratch, and .venv is no change", async () => {
  const temp = await folder();
  const index = await packageIndex(temp);
  try {
    const root = await repository(temp, uvProject(index.url));
    await lock(root, index.url, join(temp, "lock-cache"));
    const base = await commit(root);
    const data = join(temp, "data");
    await mkdir(data);
    const id = randomUUID();
    const { path: checkout, branch } = await createTaskWorktree(root, id, "main");
    const boundary = await confine("task-worker", checkout, root, data, id,
      { env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    try {
      // The person's uv settings are the worker's as always. The project names the test's index.
      const child = Bun.spawn([boundary.command, ...boundary.args, "/bin/sh", "-c",
        "uv sync && uv run pytest && uv cache dir"], {
        cwd: checkout, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...boundary.env }, stdout: "pipe", stderr: "pipe",
      });
      const [code, output, error] = await Promise.all([
        child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
      ]);
      expect([code, error]).toEqual([0, expect.any(String)]);
      expect(output).toContain("LOCKED PYTEST 2");
      expect(output.trim().split("\n").at(-1)).toBe(join(boundary.env.XDG_CACHE_HOME, "uv"));
      expect(existsSync(join(checkout, ".venv", "pyvenv.cfg"))).toBeTrue();
      expect(await changedFileCount(checkout, base)).toBe(0);

      // The worker changes one file. Only that goes into its commit.
      await writeFile(join(checkout, "src/demo/__init__.py"), "VALUE = 1  # worker\n");
      const repo = await openRepository(root);
      const worktrees = await listWorktrees(repo);
      await commitPendingChanges(repo, worktrees, await requireManagedWorktree(repo, worktrees, id), { subject: "work" });
      expect(await git(root, "diff", "--name-only", base, branch!, "--")).toBe("src/demo/__init__.py\n");
    } finally {
      await boundary.dispose();
    }
  } finally {
    index.stop();
  }
});

/** A PATH with Python and without uv. */
async function withoutUv(temp: string) {
  const bin = join(temp, "bin");
  await mkdir(bin);
  await symlink(Bun.which("python3")!, join(bin, "python3"));
  process.env.PATH = [bin, "/usr/bin", "/bin"].join(delimiter);
}

const imports = { "test.py": "import ygg_dep\n" };
const manifest = { "pyproject.toml": '[project]\nname = "demo"\nversion = "0.1"\ndependencies = ["ygg-dep"]\n' };

uvTest("without uv, or without a uv.lock, the result says in one sentence what is missing", async () => {
  for (const [files, sentence] of [
    [{ ...manifest, ...imports, "uv.lock": "version = 1\n" }, pythonLacks.uv],
    [{ ...manifest, ...imports }, pythonLacks.lockfile],
    [{ "requirements.txt": "ygg-dep\n", ...imports }, pythonLacks.lockfile],
  ] as const) {
    const temp = await folder();
    process.env.PATH = path;
    await withoutUv(temp);
    const root = await repository(temp, { ...files, ".yggdrasill/board.json":
      JSON.stringify({ version: 1, rev: 0, testCommand: "python3 test.py", features: [] }) });
    await commit(root);
    const data = join(temp, "data");
    await mkdir(data);
    // As the coordinator's run_tests does, which records the run on the Board.
    const runs = createTestRuns({ db: { commitTests: { save() {}, stopped() {} } } as never, dataDir: data,
      date: () => new Date().toISOString(), redact: text => text, publishBoard() {} });
    const result = await runs.run(project(root), {}, new AbortController().signal, () => {});
    expect(result).toMatchObject({ outcome: "failed", recorded: true });
    expect(result.detail).toStartWith(`${sentence} Test phase failed.`);
    const state = join(root, ".git", "yggdrasill");
    const recorded = (await Promise.all((await readdir(state)).filter(name => name.endsWith(".json"))
      .map(name => readFile(join(state, name), "utf8")))).join("");
    expect(recorded).toContain(JSON.stringify(sentence));
  }
});

test("the recipe and the briefing of a uv project name pytest and say that packages are installed", async () => {
  const temp = await folder();
  const root = await repository(temp, {
    "pyproject.toml": '[project]\nname = "demo"\nversion = "0.1"\n[dependency-groups]\ntests = ["pytest>=8"]\n',
    "uv.lock": "version = 1\n",
  });
  expect(await runnerRecipes(root)).toEqual(['uv run --group tests pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1']);
  await writeFiles(root, { "pyproject.toml": '[project]\nname = "demo"\nversion = "0.1"\n[dependency-groups]\ndev = ["pytest"]\n' });
  expect(await runnerRecipes(root)).toEqual([report]);
  if (Bun.which("uv")) expect(await pythonGuidance(root)).toContain("installs the packages of uv.lock");
  await rm(join(root, "uv.lock"));
  expect(await pythonGuidance(root)).toBeUndefined();
});

test("the groups and extras that a test command names are installed too", () => {
  expect(syncSelection("pytest --group 2")).toEqual([]);
  expect(syncSelection('uv run --group test --extra=cli --python 3.12 pytest --extra no')).toEqual(["--group", "test", "--extra", "cli"]);
  expect(syncSelection("cd x && uv run --only-group 'tests' pytest; uv sync --all-extras --extra a"))
    .toEqual(["--all-extras", "--group", "tests"]);
  expect(syncSelection("uv run --package api pytest")).toEqual(["--all-packages"]);
  expect(syncSelection('uv run --group "$NAME" pytest')).toEqual([]);
});

test("uv's refusal to build names the package", () => {
  expect(sourceOnlyReason("error: Distribution `x==1.0 @ git+https://host/x.git#abc` can't be installed because it is marked as `--no-build` but has no binary distribution"))
    .toStartWith("The locked package x 1.0 has no wheel");
  expect(sourceOnlyReason("error: Failed to download")).toBeUndefined();
});
