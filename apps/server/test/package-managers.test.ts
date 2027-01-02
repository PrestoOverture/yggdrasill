import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gitLine, openRepository } from "../src/board/git.js";
import { failureReason, keepOutput } from "../src/board/run-reason.js";
import { runCommand, startBoardTestRun } from "../src/board/run.js";
import { alignFirst } from "../src/m8/alignment.js";
import { confine } from "../src/m8/confinement.js";
import { checkConfinedCommit } from "../src/m8/integration.js";
import { createIntegrationWorktree, createTaskWorktree } from "../src/orchestration/worktrees.js";
import { pnpmEnvironment } from "../src/package-managers.js";
import { harness, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

// Refuses another version as pnpm 9.0 does, unless told not to, and places its store as pnpm does.
const refusal = " ERR_PNPM_BAD_PM_VERSION  This project is configured to use v10.33.2 of pnpm. Your current pnpm is v9.0.0";
const stub = `#!/bin/sh
if test "$1" = --version; then echo 9.0.0; exit 0; fi
if test -f refuse || test "\${npm_config_package_manager_strict:-}" != false ||
   test "\${npm_config_manage_package_manager_versions:-}" != false || test "\${pnpm_config_pm_on_fail:-}" != ignore; then
  echo "${refusal}" >&2
  exit 1
fi
case "$1" in
  install)
    store="\${npm_config_store_dir:-\${PNPM_HOME:+$PNPM_HOME/store}}"
    while test $# -gt 0; do test "$1" = --store-dir && store="$2"; shift; done
    store="\${store:-.pnpm-store}"
    mkdir -p "$store" node_modules && echo package > "$store/file" && echo installed > node_modules/dep
    echo "store $store" ;;
  test) cat node_modules/dep && echo tests-ran ;;
esac
`;
const manifest = '{"name":"fixture","packageManager":"pnpm@10.33.2"}';

let bin = "";
let path: string | undefined;
beforeAll(() => {
  bin = realpathSync(mkdtempSync(join(tmpdir(), "stub-pnpm-")));
  writeFileSync(join(bin, "pnpm"), stub, { mode: 0o755 });
  path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
});
afterAll(() => {
  process.env.PATH = path;
  rmSync(bin, { recursive: true, force: true });
});

async function commit(root: string, files: Record<string, string>) {
  for (const [name, value] of Object.entries(files)) {
    await mkdir(join(root, name, ".."), { recursive: true });
    await writeFile(join(root, name), value);
  }
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Change");
  return gitLine(root, "rev-parse", "HEAD");
}

async function repository(run: (root: string, data: string) => Promise<void>) {
  const temp = await mkdtemp(join(await realpath(tmpdir()), "package-managers-"));
  const [root, data] = [join(temp, "repo"), join(temp, "data")];
  try {
    await Promise.all([mkdir(root), mkdir(data)]);
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
    await run(root, data);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const project = { "package.json": manifest, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n", ".gitignore": "node_modules\n" };

test("only a pnpm project gets the variables, and a link named package.json isn't read", () => repository(async root => {
  await commit(root, { "package.json": '{"name":"npm-project"}' });
  expect(await pnpmEnvironment(root)).toEqual({});
  await writeFile(join(root, "..", "outside.json"), manifest);
  await rm(join(root, "package.json"));
  await symlink(join(root, "..", "outside.json"), join(root, "package.json"));
  expect(await pnpmEnvironment(root)).toEqual({});
  await rm(join(root, "package.json"));

  await commit(root, { "package.json": '{"devEngines":{"packageManager":{"name":"pnpm"}}}' });
  expect(await pnpmEnvironment(root)).toMatchObject({ pnpm_config_pm_on_fail: "ignore" });
  // A workspace in a folder below the root.
  await rm(join(root, "package.json"));
  await commit(root, { "web/pnpm-lock.yaml": "lockfileVersion: '9.0'\n" });
  expect(await pnpmEnvironment(root)).toMatchObject({ npm_config_package_manager_strict: "false" });
}));

sandboxTest("dependency setup and the test command run with the installed pnpm", () => repository(async (root, data) => {
  const sha = await commit(root, project);
  const id = randomUUID();
  const { path: checkout } = await createIntegrationWorktree(root, id, sha);
  const check = { command: "pnpm test", cwd: ".", timeoutSec: 20, junitPath: undefined, bindings: [] };
  const result = await checkConfinedCommit({ id: "project", path: root } as Parameters<typeof checkConfinedCommit>[0],
    checkout, sha, check, data, id, new AbortController().signal, () => new Date().toISOString());
  expect(result).toMatchObject({ outcome: "passed", setup: { outcome: "passed" } });
  // Nothing was written into the repository to get there.
  expect(await gitLine(checkout, "status", "--porcelain", "--untracked-files=all")).toBe("");
}));

sandboxTest("a worker's pnpm keeps its store in scratch, so only the worker's changes count", () => repository(async (root, data) => {
  const sha = await commit(root, project);
  const { path: worktree } = await createTaskWorktree(root, randomUUID(), sha);
  const boundary = await confine("task-worker", worktree, root, data, randomUUID());
  try {
    let output = "";
    const result = await runCommand(["/bin/sh", "-c", "pnpm install && echo change > change.txt"], worktree, undefined, 10_000,
      { env: { ...process.env, ...boundary.env }, launcher: boundary, output: chunk => { output += chunk; } });
    expect(result).toMatchObject({ exitCode: 0 });
    const cache = boundary.env.XDG_CACHE_HOME;
    expect(boundary.env).toHaveProperty("XDG_RUNTIME_DIR", boundary.env.TMPDIR);
    expect(output).toContain(`store ${join(cache, "pnpm-store")}`);
    expect(await gitLine(worktree, "status", "--porcelain", "--untracked-files=all")).toBe("?? change.txt");
    expect(boundary.env).toMatchObject({
      PNPM_HOME: join(cache, "pnpm-home"), npm_config_cache: join(cache, "npm"),
      BUN_INSTALL_CACHE_DIR: join(cache, "bun"), YARN_GLOBAL_FOLDER: join(cache, "yarn"),
    });
  } finally {
    await boundary.dispose();
  }
}));

sandboxTest("a worker of another project gets scratch caches and no pnpm configuration names", () => repository(async (root, data) => {
  const sha = await commit(root, { "package.json": '{"name":"npm-project"}' });
  const { path: worktree } = await createTaskWorktree(root, randomUUID(), sha);
  const boundary = await confine("task-worker", worktree, root, data, randomUUID());
  try {
    expect(boundary.env).toHaveProperty("PNPM_HOME");
    expect(boundary.env).not.toHaveProperty("npm_config_package_manager_strict");
    expect(boundary.env).not.toHaveProperty("npm_config_store_dir");
    expect(boundary.env).not.toHaveProperty("XDG_RUNTIME_DIR");
  } finally {
    await boundary.dispose();
  }
}));

describe("the reason in the output", () => {
  const reason = (text: string, redact = (value: string) => value) => failureReason(keepOutput(Buffer.alloc(0), Buffer.from(text)), redact);

  test("keeps the last telling lines", () => {
    expect(reason("Installing\n")).toBe("Installing");
    expect(reason(`\x1b[31m${refusal}\x1b[0m\n ELIFECYCLE  Command failed with exit code 1.\nnpm warn Unknown env config\n` +
      "(node:1) [DEP0169] DeprecationWarning\n    at run (a.js:1:2)\n----\n\n")).toBe(refusal.trim());
    expect(reason("one\ntwo\nthree\nfour")).toBe("two\nthree\nfour");
    expect(reason("\n \n")).toBeUndefined();
  });

  test("stays within 300 characters", () => {
    expect(reason(`${"a".repeat(200)}\n${"b".repeat(200)}`)).toBe("b".repeat(200));
    const long = reason("c".repeat(900))!;
    expect(long).toHaveLength(300);
    expect(long.endsWith("…")).toBeTrue();
  });

  test("redacts before cutting, also a secret that the kept output starts in", () => {
    const secret = "s3cret".repeat(10);
    const redact = (text: string) => text.replaceAll(secret, "••••");
    expect(reason(`token ${secret} refused by https://user:pass@registry.test/`, redact))
      .toBe("token •••• refused by https://••••@registry.test/");
    expect(reason(`${secret}\n${"x".repeat(16 * 1024 - 30)}\nlast`, redact)).not.toContain("s3cret");
    expect(reason(`${secret}${"y".repeat(16 * 1024 - 20)}`, redact)).not.toContain("s3cret");
  });
});

const secret = "sk-fixture-0123456789-secret";
const board = (testCommand: string) => ({
  ".yggdrasill/board.json": JSON.stringify({ version: 1, rev: 1, testCommand, features: [] }),
});
const lastRun = async (h: Harness) => (await h.api("GET", `/projects/${h.project.id}/board`, 200)).lastRun;

async function buttonRun(h: Harness) {
  const { runId } = await h.api("POST", `/projects/${h.project.id}/board/test-run`, 202);
  return until("test run", async () => {
    const run = await lastRun(h);
    return run?.id === runId ? run : undefined;
  });
}

async function coordinatorRun(h: Harness) {
  const before = (await lastRun(h))?.id;
  await h.send("M8 " + JSON.stringify([{ name: "run_tests", args: {} }]));
  return until("recorded run", async () => {
    const run = await lastRun(h);
    return run && run.id !== before && !h.store.m8.project(h.project.id).turn ? run : undefined;
  }, 15_000);
}

sandboxTest("the button's run uses the installed pnpm and says why it had no results", async () => {
  const h = await harness();
  try {
    await h.restart({ OPENAI_API_KEY: secret });
    await commit(h.project.path, { ...project, ...board("pnpm install && pnpm test") });
    expect(await buttonRun(h)).toMatchObject({ exitCode: 0 });

    await commit(h.project.path, board(`echo 'Cannot find module left-pad, token ${secret}'; exit 1`));
    const failed = await buttonRun(h);
    expect(failed).toMatchObject({ exitCode: 1, resultCount: 0, runnerError: true, error: "Cannot find module left-pad, token ••••" });

    // A process that the command leaves behind holds the output open and doesn't delay the run.
    await commit(h.project.path, board("sleep 20 & echo left running; exit 1"));
    expect(await buttonRun(h)).toMatchObject({ error: "left running" });
  } finally { await h.close(); }
});

sandboxTest("a coordinator's run whose setup fails is recorded with its reason", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await commit(h.project.path, { ...project, ...board("pnpm test"), refuse: "" });
    const refused = await coordinatorRun(h);
    expect(refused).toMatchObject({ exitCode: 1, resultCount: 0, runnerError: true, error: refusal.trim() });
    expect(refused.error.length).toBeLessThanOrEqual(300);

    // The install succeeds and the silent test command fails: the install's words aren't its reason.
    await rm(join(h.project.path, "refuse"));
    await commit(h.project.path, board("exit 3"));
    const silent = await coordinatorRun(h);
    expect(silent).toMatchObject({ exitCode: 3 });
    expect(silent.error ?? "").not.toContain("store ");
  } finally { await h.close(); }
});

sandboxTest("a button run that is cut off keeps what it had printed", () => repository(async root => {
  await commit(root, { "file.txt": "" });
  const repo = await openRepository(root);
  const { done } = await startBoardTestRun(repo, {
    version: 1, rev: 1, branches: [], features: [], relations: [], testCommand: "echo waiting for the database; sleep 10",
  }, { timeoutMs: 500, redact: text => text });
  expect(await done).toMatchObject({ exitCode: null, timedOut: true, error: "waiting for the database" });
  expect((await readFile(join(repo.commonDir, "yggdrasill", "state.json"), "utf8"))).toContain("waiting for the database");
}));

test("the coordinator is told to name what a default gets wrong", () => {
  expect(alignFirst).toContain("name a common input that it gets wrong, if there is one");
  expect(alignFirst).toContain("a.b.example.co.uk");
});
