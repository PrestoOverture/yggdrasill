import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Project } from "@ygg/protocol";
import { containerEndpoints } from "../src/acceptance/docker-sockets.js";
import { git, gitLine } from "../src/board/git.js";
import { confine, confineProfileCheck } from "../src/m8/confinement.js";
import { createIntegrationWorktree, createTaskWorktree } from "../src/orchestration/worktrees.js";
import { probeAccess, type AccessResults, type AccessTargets } from "./fixtures/access-probe.js";
import { probeProcess, probeTools } from "./fixtures/process-probe.js";
import type { ConfinedCheck } from "./fixtures/confined-check.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";

isolateCheckouts();

const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;
function confinedTest(name: string, run: (h: Harness) => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, () => {});
  else test(name, () => withHarness(run), 30_000);
}

const script = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const shellQuote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const all = (targets: Record<string, unknown> | undefined, outcome: string) =>
  Object.fromEntries(Object.keys(targets ?? {}).map(name => [name, outcome]));
const expected = (targets: AccessTargets, outcome: "ok" | "denied"): AccessResults => ({
  reads: all(targets.reads, outcome), stats: all(targets.stats, outcome), connects: all(targets.connects, outcome),
});

const contextFile = (directory: string, id: string) => join(directory, "contexts/meta", id, "meta.json");
const context = (Host: unknown) => JSON.stringify({ Name: "fixture", Metadata: {}, Endpoints: { docker: { Host, SkipTLSVerify: false } } });

type Harness = Awaited<ReturnType<typeof prepare>>;
async function withHarness(run: (h: Harness) => Promise<void>) {
  // macOS limits Unix socket paths to 104 bytes, which the usual temporary directory leaves no room for.
  const dir = await realpath(await mkdtemp("/tmp/ygg-"));
  const temp = process.env.TMPDIR;
  const cleanup: (() => unknown)[] = [];
  try {
    process.env.TMPDIR = join(dir, "t");
    await run(await prepare(dir, cleanup));
  } finally {
    for (const dispose of cleanup.reverse()) await dispose();
    if (temp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = temp;
    await rm(dir, { recursive: true, force: true });
  }
}

async function prepare(dir: string, cleanup: (() => unknown)[]) {
  const [root, data, home, bin] = ["repo", "data", "h", "bin"].map(name => join(dir, name));
  await Promise.all([root, data, home, bin, join(dir, "t")].map(path => mkdir(path)));

  async function write(path: string, contents: string) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
    return path;
  }
  async function executable(name: string, contents: string) {
    await chmod(await write(join(bin, name), `#!/bin/sh\nset -eu\n${contents}\n`), 0o755);
  }
  async function commit(files: Record<string, string>) {
    for (const [path, contents] of Object.entries(files)) await write(join(root, path), contents);
    await git(root, "add", "--all");
    await git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    return gitLine(root, "rev-parse", "HEAD");
  }
  async function listen(path: string) {
    await mkdir(dirname(path), { recursive: true });
    const listener = Bun.listen({ unix: path, socket: { data() {} } });
    cleanup.push(() => listener.stop(true));
    return path;
  }
  function listenTcp() {
    const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    cleanup.push(() => listener.stop(true));
    return listener.port;
  }

  await git(root, "init", "--quiet", "--template=", "-b", "main");
  const head = await commit({ "tracked.txt": "fixture\n" });
  const project: Project = { path: root, id: randomUUID(), name: "fixture", addedAt: new Date().toISOString() };

  /** Credentials and private server data that neither workers nor checks may read. The acceptance storage is an alias. */
  async function privateData() {
    const reads = {
      ssh: await write(join(home, ".ssh/id_fixture"), "fake key"),
      aws: await write(join(home, ".aws/credentials"), "fake credential"),
      npmrc: await write(join(home, ".npmrc"), "//registry.example.test/:_authToken=fake\n"),
      dockerConfig: await write(join(home, ".docker/config.json"), "{}"),
      uv: await write(join(home, ".local/share/uv/credentials/credentials.toml"), "fake credential"),
      registry: await write(join(data, "agents.json"), "[]"),
      otherData: await write(join(data, "notes/fixture"), "private"),
      acceptance: join(data, "acceptance/packages.json"),
      acceptanceTarget: await write(join(dir, "packages/packages.json"), "hidden test"),
      coordinatorScratch: await write(join(data, "coordinator-scratch/session/note"), "private"),
    };
    await symlink(join(dir, "packages"), join(data, "acceptance"));
    const { registry, otherData, acceptance, acceptanceTarget, coordinatorScratch } = reads;
    return { reads, stats: { registry, otherData, acceptance, acceptanceTarget, coordinatorScratch } };
  }

  /** Every launcher that runs unreviewed code, with the launch environment of the server. */
  async function launchers(env: NodeJS.ProcessEnv = {}) {
    const attempt = randomUUID();
    const [check, worker] = await Promise.all([
      createIntegrationWorktree(root, attempt, head), createTaskWorktree(root, `access-${attempt}`, head),
    ]);
    const options = { accountHome: home, env: { HOME: home, ...env } };
    const checks = await confine("integration-check", check.path, root, data, attempt, options);
    cleanup.push(checks.dispose);
    const task = await confine("task-worker", worker.path, root, data, attempt, options);
    cleanup.push(task.dispose);
    const coordinator = await confine("coordinator", root, root, data, attempt, options);
    cleanup.push(coordinator.dispose);
    const profile = await confineProfileCheck(data, randomUUID(), options);
    cleanup.push(profile.dispose);
    const run = (launcher: { command: string; args: string[] } | undefined, cwd: string, scratch: NodeJS.ProcessEnv) => {
      if (!launcher) throw new Error("Missing launcher");
      const exec = async (...command: string[]) => {
        const child = Bun.spawn([launcher.command, ...launcher.args, ...command],
          { cwd, env: { PATH: process.env.PATH, HOME: home, LC_ALL: "C", ...scratch }, stdout: "pipe", stderr: "pipe" });
        const [status, stdout, stderr] = await Promise.all([
          child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
        return { status, stdout, stderr };
      };
      const probe = async (targets: AccessTargets): Promise<AccessResults> => {
        const { status, stdout, stderr } = await exec(process.execPath, script("access-probe.ts"), JSON.stringify(targets));
        expect(status, stderr).toBe(0);
        return JSON.parse(stdout);
      };
      return { exec, probe };
    };
    return {
      // A Unix socket in the check's scratch stands for a database that a test starts.
      scratch: checks.env.TMPDIR,
      run: {
        worker: run(task, worker.path, task.env),
        setup: run(checks.setupLauncher, check.path, checks.env),
        test: run(checks, check.path, checks.env),
        version: run(checks.versionLauncher, check.path, checks.env),
      },
      trusted: {
        coordinator: run(coordinator, root, coordinator.env),
        profile: run(profile, profile.cwd, profile.env),
      },
      worktree: worker.path,
    };
  }

  /** Runs the probe from inside a package manager or test command. Results arrive over loopback. */
  function reporter() {
    const reports: Record<string, AccessResults[]> = {};
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
      (reports[new URL(request.url).pathname.slice(1)] ??= []).push(await request.json() as AccessResults);
      return new Response();
    } });
    cleanup.push(() => server.stop(true));
    const command = (phase: string, targets: AccessTargets) =>
      [process.execPath, script("access-probe.ts"), JSON.stringify(targets), `${server.url}${phase}`];
    return { reports, url: server.url.href, command };
  }

  /** The account home comes from the process environment, so the server code runs in its own process. */
  async function serverRun(check: Pick<Extract<ConfinedCheck, { sha: string }>, "sha" | "command"> |
    Pick<Extract<ConfinedCheck, { item: unknown }>, "item">) {
    const child = Bun.spawn([process.execPath, script("confined-check.ts"), JSON.stringify({ project, data, ...check })], {
      env: { PATH: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`, HOME: home, TMPDIR: join(dir, "t"), CI: "1" },
      stdout: "pipe", stderr: "pipe",
    });
    const [status, stdout, stderr] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(status, stderr).toBe(0);
    return JSON.parse(stdout);
  }

  return { dir, root, data, home, head, write, executable, commit, listen, listenTcp, privateData, launchers, reporter, serverRun };
}

confinedTest("candidate code in a check cannot read credentials or acceptance packages or reach Docker, in setup or tests", async h => {
  const denied = { ...await h.privateData(), connects: { docker: await h.listen(join(h.home, ".docker/run/docker.sock")) } };
  expect(await probeAccess(denied)).toEqual(expected(denied, "ok"));
  const { reports, command } = h.reporter();
  await h.executable("bun", `
    if test "$1" = --version; then echo 1.4.0; exit; fi
    ${command("setup", denied).map(shellQuote).join(" ")}
    mkdir node_modules`);
  const sha = await h.commit({ "package.json": '{"name":"fixture"}', "bun.lock": '{"lockfileVersion":1}' });
  const check = await h.serverRun({ sha, command: command("test", denied).map(shellQuote).join(" ") });
  expect(check).toMatchObject({ outcome: "passed", setup: { outcome: "passed" } });
  expect(reports).toEqual({ setup: [expected(denied, "denied")], test: [expected(denied, "denied")] });
});

confinedTest("workers and every check phase are denied the same private data and still read the checkout", async h => {
  const denied = await h.privateData();
  const { run } = await h.launchers();
  const allowed = { reads: { checkout: join(h.root, "tracked.txt") } };
  for (const [name, { probe }] of Object.entries(run)) {
    expect(await probe(denied), name).toEqual(expected(denied, "denied"));
    expect(await probe(allowed), name).toEqual(expected(allowed, "ok"));
  }
});

confinedTest("every confined role can stop its own processes and nobody else's", async h => {
  const marker = `ygg-signal-${randomUUID()}`;
  const outsider = Bun.spawn(["/bin/sh", "-c", `sleep 120; : ${marker}`]);
  try {
    const { run, trusted } = await h.launchers();
    // The grandchild has its own session, as in an agent that starts each command in one.
    const script = `
      /bin/sh -c "sleep 120; : ${marker}" >/dev/null 2>&1 & child=$!
      grandchild=$(${shellQuote(process.execPath)} -e '
        const { spawn } = require("node:child_process");
        console.log(spawn("/bin/sleep", ["120"], { detached: true, stdio: "ignore" }).pid); process.exit();')
      kill -0 $child $grandchild || echo "cannot see its own"
      kill -TERM -$grandchild || echo "cannot stop the grandchild"
      # On a busy machine the shell that waits for sleep can miss a signal.
      for i in $(seq 100); do pkill -f ${marker} 2>/dev/null; kill -0 $child 2>/dev/null || break; sleep 0.1; done
      wait $child; [ $? -gt 128 ] || echo "child kept running"
      sleep 0.1; kill -0 $grandchild 2>/dev/null && echo "grandchild kept running"
      for signal in 0 TERM KILL; do kill -$signal ${outsider.pid} 2>/dev/null && echo "sent $signal"; done
      kill -0 ${process.pid} 2>/dev/null && echo "reached the server"
      echo done`;
    await Promise.all(Object.entries({ ...run, ...trusted }).map(async ([name, { exec }]) => {
      const { stdout, stderr } = await exec("/bin/zsh", "-f", "-c", script);
      expect(stdout, `${name}: ${stderr}`).toBe("done\n");
    }));
    expect(outsider.exitCode).toBeNull();
    expect(outsider.signalCode).toBeNull();
  } finally {
    outsider.kill();
    await outsider.exited;
  }
});

confinedTest("no confined role can read another process, and each still manages its own", async h => {
  const value = `fake-key-${randomUUID()}`;
  const outsider = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 40_000)"], { env: { FIXTURE_TOKEN: value }, stdout: "ignore" });
  try {
    const { run, trusted } = await h.launchers();
    await Bun.sleep(300);
    // The same questions are answered outside, so the sandbox is what stops them.
    expect({ ...probeProcess(outsider.pid, value), ...probeTools(outsider.pid) })
      .toEqual({ environment: [true, true], info: true, memory: true, launchd: true });
    const roles = Object.entries({ ...run, ...trusted });
    const probe = async ([name, { exec }]: typeof roles[number], target: string) => {
      const { stdout, stderr } = await exec(process.execPath, script("process-probe.ts"), target, value);
      expect(stdout, `${name}: ${stderr}`).not.toBe("");
      return JSON.parse(stdout);
    };
    await Promise.all(roles.map(async role => {
      expect(await probe(role, String(outsider.pid)), role[0]).toEqual({ environment: [false, false], info: false, memory: false, launchd: false });
      expect(await probe(role, "child"), role[0]).toEqual({ environment: [true, true], info: true, stopped: "SIGTERM" });
    }));
  } finally {
    outsider.kill("SIGKILL");
    await outsider.exited;
  }
});

confinedTest("node, npm and bun still start child processes in every confined role", async h => {
  const { run, trusted } = await h.launchers();
  await Promise.all(Object.entries({ ...run, ...trusted }).filter(([name]) => name !== "version").map(async ([name, { exec }]) => {
    const { status, stdout, stderr } = await exec("/bin/sh", "-c", `
      set -e
      mkdir "$TMPDIR/tools" && cd "$TMPDIR/tools"
      echo '{"name":"fixture","private":true,"scripts":{"nested":"node -p 1+1","outer":"npm run --silent nested"}}' > package.json
      echo 'import { expect, test } from "bun:test"; test("child", () => expect(Bun.spawnSync(["echo", "x"]).exitCode).toBe(0));' > a.test.ts
      export npm_config_cache="$TMPDIR/npm" npm_config_update_notifier=false
      echo 'process.send(process.pid); setInterval(() => {}, 1000)' > forked.cjs
      node -e 'const w = require("node:child_process").fork("./forked.cjs");
        w.on("message", pid => { console.log("fork", pid === w.pid); w.kill(); })'
      npm run --silent outer
      ${shellQuote(process.execPath)} run --silent nested
      ${shellQuote(process.execPath)} test a.test.ts >/dev/null 2>&1 && echo tested
      sleep 60 & for i in $(seq 100); do pgrep -P $$ sleep >/dev/null && break; /bin/sleep 0.1; done; pkill -P $$ sleep && echo managed`);
    expect({ status, stdout }, `${name}: ${stderr}`).toEqual({ status: 0, stdout: "fork true\n2\n2\ntested\nmanaged\n" });
  }));
});

confinedTest("a worker's shell has a place for here-documents and for the Board's test report", async h => {
  const { run, worktree } = await h.launchers();
  await h.write(join(worktree, "sample.test.ts"), 'import { expect, test } from "bun:test";\ntest("passes", () => expect(1).toBe(1));\n');
  const { status, stdout, stderr } = await run.worker.exec("/bin/zsh", "-f", "-c", `
    cat > written.txt <<'END'
from a here-document
END
    cat written.txt
    ${shellQuote(process.execPath)} test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH" sample.test.ts >/dev/null 2>&1
    grep -c 'testcase name="passes"' "$YGG_JUNIT_PATH"`);
  expect({ status, stdout }, stderr).toEqual({ status: 0, stdout: "from a here-document\n1\n" });
});

confinedTest("links made during a check do not get around the denials", async h => {
  const { reads: { ssh } } = await h.privateData();
  const socket = await h.listen(join(h.home, ".docker/run/docker.sock"));
  const { run, scratch } = await h.launchers();
  for (const phase of ["setup", "test"] as const) {
    const { status, stderr } = await run[phase].exec("/bin/sh", "-c", `
      cd "$TMPDIR"
      ln "$1" key-hard && exit 90
      ln "$2" socket-hard && exit 91
      cp -c "$1" key-clone && exit 92
      ln -s "$1" ${phase}-key && ln -s "$2" ${phase}-socket || exit 93
    `, "--", ssh, socket);
    expect(status, stderr).toBe(0);
    const links = { reads: { key: join(scratch, `${phase}-key`) }, connects: { socket: join(scratch, `${phase}-socket`) } };
    expect(await probeAccess(links)).toEqual(expected(links, "ok"));
    expect(await run[phase].probe(links), phase).toEqual(expected(links, "denied"));
  }
});

confinedTest("a remote engine is denied by port without cutting workers and setup off from the web", async h => {
  // TEST-NET-1 is off-host. Binding to lo0 exercises connect without sending anything off the machine.
  const remote = (port: number) => ["/usr/bin/nc", "-4nvz", "-G", "1", "-b", "lo0", "192.0.2.1", String(port)];
  await h.write(contextFile(join(h.home, ".docker"), "a"), context("tcp://192.0.2.1:2375"));
  await h.write(contextFile(join(h.home, ".docker"), "b"), context("tcp://192.0.2.1:443"));
  const { run } = await h.launchers();
  for (const role of ["worker", "setup"] as const) {
    expect((await run[role].exec(...remote(2375))).stderr, role).toContain("Operation not permitted");
    expect((await run[role].exec(...remote(443))).stderr, role).toContain("Network is unreachable");
    expect((await run[role].exec("/usr/bin/nc", "-4nvz", "-G", "1", "127.0.0.1", "443")).stderr, role).toContain("Operation not permitted");
  }
});

// Each case prepares what has to exist at launch. "targets" runs after it and returns where the engine listens.
type EngineCase = { env?: NodeJS.ProcessEnv; targets: () => Promise<AccessTargets> | AccessTargets };

const engineCases: Record<string, (h: Harness) => Promise<EngineCase>> = {
  ...Object.fromEntries(Object.entries({
    "Docker Desktop": [".docker/run/docker.sock", ".docker/run/docker-proxy.sock",
      "Library/Containers/com.docker.docker/Data/docker.raw.sock"],
    Colima: [".colima/default/docker.sock", ".colima/docker.sock", ".colima/work/docker.sock"],
    OrbStack: [".orbstack/run/docker.sock"],
    "Rancher Desktop": [".rd/docker.sock"],
    Podman: [".local/share/containers/podman/machine/podman.sock",
      ".local/share/containers/podman/machine/podman-machine-default/podman.sock"],
  }).map(([engine, sockets]) => [`${engine} sockets created after launch`, async (h: Harness) => ({
    targets: async () => {
      const paths = Object.fromEntries(await Promise.all(sockets.map(async path => [path, await h.listen(join(h.home, path))])));
      return { stats: paths, connects: paths };
    },
  })])),
  "a Podman machine socket in the temporary directory": async h => ({
    targets: async () => {
      const paths = { api: await h.listen(join(h.dir, "t/podman/podman-machine-default-api.sock")) };
      return { stats: paths, connects: paths };
    },
  }),
  "a default socket that links to another place": async h => {
    const target = await h.listen(join(h.dir, "engine/vm.sock"));
    await mkdir(join(h.home, ".orbstack/run"), { recursive: true });
    await symlink(target, join(h.home, ".orbstack/run/docker.sock"));
    return { targets: () => ({ stats: { target }, connects: { target } }) };
  },
  "a Unix socket saved in a Docker context, next to unreadable contexts": async h => {
    const target = await h.listen(join(h.dir, "engine/context.sock"));
    const alias = join(h.dir, "context.sock");
    await symlink(target, alias);
    const directory = join(h.home, ".docker");
    await h.write(contextFile(directory, "a"), "not json");
    await h.write(contextFile(directory, "b"), context(7));
    await chmod(await h.write(contextFile(directory, "c"), "{}"), 0);
    await mkdir(contextFile(directory, "d"), { recursive: true });
    await h.write(contextFile(directory, "e"), context("unix:///dev/null/nested/docker.sock"));
    await h.write(contextFile(directory, "f"), context(`unix://${alias}`));
    return { targets: () => ({ stats: { alias, target }, connects: { alias, target } }) };
  },
  "a TCP endpoint saved in a Docker context under DOCKER_CONFIG": async h => {
    const port = h.listenTcp();
    const directory = join(h.dir, "docker-config");
    await h.write(contextFile(directory, "a"), context(`tcp://127.0.0.1:${port}`));
    return { env: { DOCKER_CONFIG: directory }, targets: () => ({ connects: { port } }) };
  },
  "a Unix DOCKER_HOST behind a link": async h => {
    const target = await h.listen(join(h.dir, "engine/host.sock"));
    const alias = join(h.dir, "host.sock");
    await symlink(target, alias);
    return { env: { DOCKER_HOST: `unix://${alias}` }, targets: () => ({ stats: { alias, target }, connects: { alias, target } }) };
  },
  "a TCP DOCKER_HOST": async h => {
    const port = h.listenTcp();
    return { env: { DOCKER_HOST: `tcp://localhost:${port}` }, targets: () => ({ connects: { port } }) };
  },
  "a TCP DOCKER_HOST without a scheme": async h => {
    const port = h.listenTcp();
    return { env: { DOCKER_HOST: `:${port}` }, targets: () => ({ connects: { port } }) };
  },
};

for (const [name, prepareCase] of Object.entries(engineCases)) {
  confinedTest(`workers and checks cannot reach ${name}, while other local services work`, async h => {
    const { env, targets } = await prepareCase(h);
    const { run, scratch } = await h.launchers(env);
    const denied = await targets();
    const services = { connects: { loopback: h.listenTcp(), scratch: await h.listen(join(scratch, "db.sock")) } };
    expect(await probeAccess(denied)).toEqual(expected(denied, "ok"));
    for (const [role, { probe }] of Object.entries(run)) {
      expect(await probe(denied), role).toEqual(expected(denied, "denied"));
      expect(await probe(services), role).toEqual(expected(services, "ok"));
    }
  });
}

test("Docker hosts resolve to the endpoint the Docker CLI would use, and unusable ones are ignored", async () => {
  const configured = async (host: string) => {
    const [base, endpoints] = await Promise.all([undefined, host].map(DOCKER_HOST => containerEndpoints([], [{ DOCKER_HOST }])));
    return { sockets: endpoints.sockets.filter(path => !base.sockets.includes(path)), ports: endpoints.ports };
  };
  const ports = {
    "tcp://": [2375, 2376], "tcp://engine.test": [2375, 2376], "tcp://[::1]:4000/path": [4000], "127.0.0.1:4000": [4000],
    "https://engine.test": [443], "tcp://engine.test:0": [], "tcp://engine.test:99999": [],
    "ssh://user@engine.test": [], "constructor://engine.test": [], "unix://relative.sock": [], [`unix:///${"a".repeat(5000)}`]: [],
  };
  for (const [host, expectedPorts] of Object.entries(ports)) {
    expect(await configured(host), host).toEqual({ sockets: [], ports: expectedPorts });
  }
  expect(await configured("unix:///ygg-missing/engine.sock")).toEqual({ sockets: ["/ygg-missing/engine.sock"], ports: [] });
});

confinedTest("a repository's .pnpmfile.cjs gets the same denials during setup and lockfile regeneration", async h => {
  const denied = { ...await h.privateData(), connects: { docker: await h.listen(join(h.home, ".docker/run/docker.sock")) } };
  expect(await probeAccess(denied)).toEqual(expected(denied, "ok"));
  const { reports, url, command } = h.reporter();
  const pnpm = Bun.which("pnpm");
  // A Corepack shim would download pnpm for the temporary home.
  if (!pnpm || Bun.spawnSync([pnpm, "--version"], {
    cwd: h.dir, env: { PATH: process.env.PATH, HOME: h.home, COREPACK_ENABLE_NETWORK: "0" }, stdout: "ignore", stderr: "ignore",
  }).exitCode !== 0) {
    await h.executable("pnpm", `if test "$1" = --version; then echo 9.0.0; else exec ${shellQuote(process.execPath)} ./.pnpmfile.cjs; fi`);
  }
  const hook = (phase: string) => `
    const [command, ...args] = ${JSON.stringify(command(phase, denied))};
    require("node:child_process").spawnSync(command, args, { stdio: "inherit" });
    module.exports = { hooks: {} };
  `;
  const lock = (side: string) => `# ${side}\nlockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n`;
  const baseSha = await h.commit({
    "package.json": '{"name":"fixture","version":"1.0.0"}', ".npmrc": `registry=${url}\n`,
    ".pnpmfile.cjs": hook("setup"), "pnpm-lock.yaml": lock("base"),
  });
  await h.serverRun({ sha: baseSha, command: ":" });
  expect(reports.setup).toContainEqual(expected(denied, "denied"));
  expect(reports.setup).toEqual(reports.setup.map(() => expected(denied, "denied")));

  await git(h.root, "checkout", "--quiet", "-b", "worker");
  const tipSha = await h.commit({ ".pnpmfile.cjs": hook("regeneration"), "pnpm-lock.yaml": lock("worker") });
  await git(h.root, "checkout", "--quiet", "main");
  await h.commit({ "pnpm-lock.yaml": lock("target") });
  const evidence = await h.serverRun({ item: { id: randomUUID(), number: 1, title: "Change the lockfile", baseSha, tipSha, targetBranch: "main" } });
  expect(evidence.diffStat).toContain("Regenerated lockfile");
  expect(reports.regeneration).toContainEqual(expected(denied, "denied"));
  expect(reports.regeneration).toEqual(reports.regeneration.map(() => expected(denied, "denied")));
});

confinedTest("an unreadable .npmrc in the home directory does not stop a public install or its warm reuse", async h => {
  const archive = await new Bun.Archive({ "package/package.json": '{"name":"leaf","version":"1.0.0"}' }, { compress: "gzip" }).bytes();
  const integrity = `sha512-${new Bun.CryptoHasher("sha512").update(archive).digest("base64")}`;
  const requests: string[] = [];
  const registry = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const { pathname } = new URL(request.url);
    requests.push(pathname);
    return pathname === "/leaf-1.0.0.tgz" ? new Response(archive) : new Response(null, { status: 404 });
  } });
  try {
    const npmrc = await h.write(join(h.home, ".npmrc"), "//registry.example.test/:_authToken=fake\n");
    const sha = await h.commit({
      "package.json": '{"name":"fixture","dependencies":{"leaf":"1.0.0"}}',
      "bun.lock": JSON.stringify({
        lockfileVersion: 1, workspaces: { "": { name: "fixture", dependencies: { leaf: "1.0.0" } } },
        packages: { leaf: ["leaf@1.0.0", `${registry.url}leaf-1.0.0.tgz`, {}, integrity] },
      }),
    });
    const command = `test -f node_modules/leaf/package.json && ! cat ${shellQuote(npmrc)} 2>/dev/null`;
    for (const mode of ["cold", "warm"]) {
      expect(await h.serverRun({ sha, command })).toMatchObject({
        outcome: "passed", setup: { command: "bun install --frozen-lockfile --ignore-scripts", outcome: "passed", cache: { mode } },
      });
    }
    expect(requests).toEqual(["/leaf-1.0.0.tgz"]);
  } finally {
    registry.stop(true);
  }
});

/** What a shell in this sandbox can change, by name. `ok` means the command succeeded. */
async function changes(boundary: { command: string; args: string[]; env: NodeJS.ProcessEnv }, cwd: string,
  commands: Record<string, string>) {
  return Object.fromEntries(await Promise.all(Object.entries(commands).map(async ([name, command]) => {
    const child = Bun.spawn([boundary.command, ...boundary.args, "/bin/sh", "-c", command],
      { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...boundary.env }, stdout: "ignore", stderr: "pipe" });
    const [status, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    return [name, status === 0 ? "ok" : /not permitted/i.test(stderr) ? "denied" : stderr];
  })));
}
const append = (path: string) => `printf x >> ${shellQuote(path)}`;

confinedTest("a profile check has no checkout, even if HOME puts writable caches inside one", async h => {
  const current = (await createTaskWorktree(h.root, "current", h.head)).path;
  const earlier = join(h.root, ".git/yggdrasill/worktrees/earlier");
  await git(h.root, "worktree", "add", "--quiet", "-b", "ygg/earlier", earlier);
  const cache = await h.write(join(current, ".npm/_logs/cache"), "private");
  const profile = await confineProfileCheck(h.data, randomUUID(), { accountHome: h.home, env: { HOME: current } });
  try {
    expect(await changes(profile, profile.cwd, {
      cache: append(cache), earlier: `cat ${shellQuote(join(earlier, "tracked.txt"))}`,
      current: `cat ${shellQuote(join(current, "tracked.txt"))}`, scratch: append(join(profile.cwd, "ok")),
    })).toEqual({ cache: "denied", earlier: "denied", current: "denied", scratch: "ok" });
  } finally { await profile.dispose(); }

  // Nor can it write there when HOME lies in a checkout of the earlier place.
  const old = await h.write(join(earlier, ".npm/_logs/cache"), "private");
  const other = await confineProfileCheck(h.data, randomUUID(), { accountHome: h.home, env: { HOME: earlier } });
  try {
    expect(await changes(other, other.cwd, { cache: append(old), scratch: append(join(other.cwd, "ok")) }))
      .toEqual({ cache: "denied", scratch: "ok" });
  } finally { await other.dispose(); }
});

confinedTest("a checkout outside the project is closed to other agents, and an agent writes and reads only its own", async h => {
  // Two projects, each with a checkout in the present place and one from an earlier version.
  const foreignRoot = join(h.dir, "other");
  await mkdir(foreignRoot);
  await git(foreignRoot, "init", "--quiet", "--template=", "-b", "main");
  await h.write(join(foreignRoot, "tracked.txt"), "other project\n");
  await git(foreignRoot, "add", "--all");
  await git(foreignRoot, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false",
    "commit", "--quiet", "-m", "fixture");
  const legacy = async (root: string, id: string) => {
    const path = join(root, ".git/yggdrasill/worktrees", id);
    await git(root, "worktree", "add", "--quiet", "-b", `ygg/${id}`, path);
    return path;
  };
  const [own, sibling, foreign, integration] = await Promise.all([
    createTaskWorktree(h.root, "own", h.head), createTaskWorktree(h.root, "sibling", h.head),
    createTaskWorktree(foreignRoot, "foreign", await gitLine(foreignRoot, "rev-parse", "HEAD")),
    createIntegrationWorktree(h.root, "check", h.head),
  ]).then(trees => trees.map(tree => tree.path));
  const before = await legacy(h.root, "before");
  const otherBefore = await legacy(h.root, "other-before");
  const foreignBefore = await legacy(foreignRoot, "foreign-before");
  const folder = dirname(own);
  const checkouts = dirname(folder);
  for (const path of [own, sibling, foreign, integration]) {
    // The default place has the same shape: no .git folder on the way and not inside the project.
    expect(path.split("/")).not.toContain(".git");
    expect(path.startsWith(h.root + "/")).toBeFalse();
    expect(dirname(dirname(path))).toBe(checkouts);
  }

  await h.write(join(h.data, "notes"), "private");
  const options = { accountHome: h.home, env: { HOME: h.home } };
  const boundary = async (role: "task-worker" | "integration-check" | "coordinator", cwd: string) => {
    const made = await confine(role, cwd, h.root, h.data, randomUUID(), options);
    return made;
  };
  const roles = {
    worker: { boundary: await boundary("task-worker", own), cwd: own },
    check: { boundary: await boundary("integration-check", integration), cwd: integration },
    earlierWorker: { boundary: await boundary("task-worker", before), cwd: before },
  };
  const coordinator = await boundary("coordinator", h.root);
  try {
    // Made after the sandboxes started, as a Task dispatched later is.
    const later = (await createTaskWorktree(h.root, "later", h.head)).path;
    const foreignLater = (await createTaskWorktree(foreignRoot, "foreign-later",
      await gitLine(foreignRoot, "rev-parse", "HEAD"))).path;
    const others = { sibling, foreign, later, foreignLater, otherBefore, foreignBefore, registered: h.root };
    for (const [role, { boundary, cwd }] of Object.entries(roles)) {
      const writes = await changes(boundary, cwd, {
        own: append(join(cwd, "tracked.txt")),
        ...Object.fromEntries(Object.entries(others).map(([name, path]) => [name, append(join(path, "tracked.txt"))])),
        commonConfig: append(join(h.root, ".git/config")),
        folder: append(join(folder, "added")),
        checkouts: append(join(checkouts, "added")),
        data: append(join(h.data, "notes")),
        moveFolder: `mv ${shellQuote(dirname(cwd))} ${shellQuote(join(h.dir, `moved-${role}`))}`,
        moveCheckouts: `mv ${shellQuote(checkouts)} ${shellQuote(join(h.dir, `moved-all-${role}`))}`,
      });
      expect(writes, role).toEqual({ ...all(writes, "denied"), own: "ok" });

      const reads = await changes(boundary, cwd, {
        own: `cat ${shellQuote(join(cwd, "tracked.txt"))}`,
        registered: `cat ${shellQuote(join(h.root, "tracked.txt"))}`,
        // Tools search the folders above a checkout.
        above: `ls ${shellQuote(dirname(cwd))} ${shellQuote(checkouts)}`,
        git: "git status --porcelain && git log -1 --format=%s",
      });
      expect(reads, role).toEqual(all(reads, "ok"));
      const hidden = await changes(boundary, cwd, {
        data: `cat ${shellQuote(join(h.data, "notes"))}`,
        ...Object.fromEntries([sibling, foreign, later, foreignLater, otherBefore].filter(path => path !== cwd)
          .map(path => [path, `cat ${shellQuote(join(path, "tracked.txt"))}`])),
        listing: `ls ${shellQuote(sibling)}`,
      });
      expect(hidden, role).toEqual(all(hidden, "denied"));
    }
    const writes = await changes(coordinator, h.root, {
      own: append(join(own, "tracked.txt")), foreign: append(join(foreign, "tracked.txt")),
      later: append(join(later, "tracked.txt")), foreignLater: append(join(foreignLater, "tracked.txt")),
      before: append(join(before, "tracked.txt")), registered: append(join(h.root, "tracked.txt")),
      checkouts: append(join(checkouts, "added")),
      moveCheckouts: `mv ${shellQuote(checkouts)} ${shellQuote(join(h.dir, "moved-coordinator"))}`,
      data: append(join(h.data, "notes")),
    });
    expect(writes).toEqual(all(writes, "denied"));
  } finally {
    for (const { boundary } of Object.values(roles)) await boundary.dispose();
    await coordinator.dispose();
  }
});

confinedTest("a Claude worker still doesn't read the instructions of the registered checkout above it", async h => {
  await h.write(join(h.root, "CLAUDE.md"), "Only in the registered checkout\n");
  const own = (await createTaskWorktree(h.root, "claude", h.head)).path;
  await h.write(join(own, "CLAUDE.md"), "The checkout's own\n");
  const boundary = await confine("task-worker", own, h.root, h.data, randomUUID(),
    { agentId: "claude", accountHome: h.home, env: { HOME: h.home } });
  try {
    expect(await changes(boundary, own, {
      own: "cat CLAUDE.md",
      registered: `cat ${shellQuote(join(h.root, "CLAUDE.md"))}`,
    })).toEqual({ own: "ok", registered: "denied" });
  } finally { await boundary.dispose(); }
});
