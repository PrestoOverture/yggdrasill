import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { acceptancePackageContract } from "../src/acceptance/contract.js";
import { defaultContainerPath, DockerCli, DockerContainerEngine, imagePath } from "../src/acceptance/docker.js";
import {
  acceptanceDigest, candidateUid, cleanUpAcceptanceContainers, packageFileEntries, runAcceptance, type ContainerEngine, type ContainerRun,
} from "../src/acceptance/runner.js";
import { createAcceptancePackages, type PackageWake } from "../src/acceptance/packages.js";
import { openStore } from "../src/store/index.js";
import { git, gitLine } from "../src/board/git.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";

const keep = { test: "old behaviour", kind: "keep", outcome: "pass" } as const;
const missing = { test: "new behaviour", kind: "new", outcome: "fail" } as const;
const unusable = { test: "crashed check", kind: "new", outcome: "error" } as const;
const results = (...tests: object[]) => tests.map(value => JSON.stringify(value)).join("\n") + "\n";
const script = (report: string, exitCode = 0) =>
  `cat > "$YGG_OUT/results.jsonl" <<'RESULTS'\n${report}RESULTS\nexit ${exitCode}\n`;

function digestFor(run: string) {
  return acceptanceDigest([{ path: "run.sh", sha256: createHash("sha256").update(run).digest("hex") }]);
}

async function fixture(run: string) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-acceptance-test-")));
  const repo = join(root, "repo");
  const volume = join(root, "package");
  const out = join(root, "out");
  await Promise.all([mkdir(repo), mkdir(volume), mkdir(out)]);
  await writeFile(join(volume, "run.sh"), run);
  await git(repo, "init", "--quiet", "--template=");
  await writeFile(join(repo, "some.txt"), "committed\n");
  await git(repo, "add", "some.txt");
  await git(repo, "-c", "user.name=Acceptance", "-c", "user.email=acceptance@example.test",
    "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-m", "Snapshot");
  await writeFile(join(repo, "some.txt"), "uncommitted\n");
  return {
    repo, root, volume, out,
    spec: {
      projectPath: repo, commit: await gitLine(repo, "rev-parse", "HEAD"), digest: digestFor(run),
      volume: "fixture-volume", packageId: "fixture-package", isolation: "in-process" as const,
      settings: { image: "alpine:3.20" },
    },
    dispose: () => rm(root, { recursive: true, force: true }),
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

isolateCheckouts();

test("a worker's checkout, which lies outside the project, can't be mounted into an acceptance run", async () => {
  const f = await fixture("# never runs\n");
  try {
    const { path } = await createTaskWorktree(f.repo, "task", f.spec.commit);
    // The checkout itself, the folder of all checkouts and a folder that holds it.
    for (const hostPath of [path, process.env.YGG_WORKTREE_DIR!, dirname(process.env.YGG_WORKTREE_DIR!)]) {
      const engine = new FakeContainerEngine(f);
      const reply = await runAcceptance(engine, {
        ...f.spec, settings: { ...f.spec.settings, cacheMounts: [{ hostPath, containerPath: "/cache" }] },
      });
      expect(reply, hostPath).toMatchObject({ outcome: "infra_error", tests: [] });
      expect(engine.steps, hostPath).toEqual([]);
    }
  } finally { await f.dispose(); }
});

class FakeContainerEngine implements ContainerEngine {
  async probe() { return "ready" as const; }
  readonly steps: string[] = [];
  readonly testStarted = Promise.withResolvers<() => void>();
  readonly pendingTest = Promise.withResolvers<void>();
  gated = false;
  running = false;
  cpuPercent = 0;
  outputBytes = 0;
  network: "bridge" | "none" = "none";
  layout?: { harnessUid: number; candidateUid: number };
  listed: Awaited<ReturnType<ContainerEngine["listRuns"]>> = [];
  run?: ContainerRun;

  constructor(readonly fixture: Fixture) {}

  async writePackage() { throw new Error("The runner fixture does not upload packages"); }
  async revisePackage(): Promise<never> { throw new Error("The runner fixture does not revise packages"); }
  async removePackage() { throw new Error("The runner fixture does not remove packages"); }

  async start(run: ContainerRun) {
    this.steps.push("start");
    this.running = true;
    this.run = run;
    this.network = run.network;
  }

  async prepare(run: ContainerRun) {
    this.steps.push("prepare");
    if (run.isolation === "separated") {
      this.layout = { harnessUid: 0, candidateUid };
      await Promise.all([chmod(this.fixture.volume, 0o700), chmod(this.fixture.out, 0o700)]);
    }
    await mkdir(join(this.fixture.root, "home"));
  }

  async exec(_name: string, input: string[], opts: Parameters<ContainerEngine["exec"]>[2] = {}) {
    if (opts.cwd === "/acceptance") this.steps.push("digest");
    else if (input[1] === "/acceptance/run.sh") {
      this.steps.push(`test:${this.network}`);
      this.testStarted.resolve(() => opts.onOutput?.());
      if (this.gated) {
        const aborted = Promise.withResolvers<void>();
        const stop = () => aborted.reject(new Error("Cancelled"));
        opts.signal?.addEventListener("abort", stop, { once: true });
        try {
          opts.signal?.throwIfAborted();
          await Promise.race([aborted.promise, this.pendingTest.promise]);
        } finally {
          opts.signal?.removeEventListener("abort", stop);
        }
      }
    } else if (input[0] === "rm") this.steps.push("clear-results");
    else if (opts.capture) this.steps.push("results");
    else this.steps.push(`setup:${this.network}:${opts.candidate ? "candidate" : "harness"}`);

    const args = input.map(value => {
      if (value === "/acceptance/run.sh") return join(this.fixture.volume, "run.sh");
      if (value === "/out/results.jsonl") return join(this.fixture.out, "results.jsonl");
      if (opts.cwd === "/acceptance") return value.replace("sha256sum", Bun.which("sha256sum") ?? "shasum -a 256");
      return value;
    });
    return new Promise<{ exitCode: number | null; stdout: Buffer }>((resolve, reject) => {
      const child = spawn(args[0], args.slice(1), {
        cwd: opts.cwd === "/acceptance" ? this.fixture.volume : this.run!.snapshot,
        env: { YGG_ACCEPTANCE: this.fixture.volume, YGG_OUT: this.fixture.out,
          HOME: join(this.fixture.root, "home"), TMPDIR: this.fixture.root },
        signal: opts.signal, stdio: ["ignore", "pipe", "pipe"],
      });
      const chunks: Buffer[] = [];
      child.stdout!.on("data", (chunk: Buffer) => {
        if (opts.capture) chunks.push(chunk);
        opts.onOutput?.();
      });
      child.stderr!.on("data", () => opts.onOutput?.());
      child.once("error", reject);
      child.once("close", exitCode => resolve({ exitCode, stdout: Buffer.concat(chunks) }));
    });
  }

  async disableNetwork() {
    this.steps.push("network-off");
    this.network = "none";
  }

  async sample() {
    return { running: this.running, cpuPercent: this.cpuPercent, outputBytes: this.outputBytes };
  }

  async remove(name: string) {
    this.steps.push(`remove:${name === this.run?.name ? "current" : name}`);
    this.running = false;
  }

  async listRuns() { return this.listed; }
}

const freeSpace = { minFreeGb: 0 };

test("acceptance uses one disposed snapshot and runs digest, setup, network-off and test in order", async () => {
  const f = await fixture('test "$(cat some.txt)" = committed || exit 3\n' + script(results(keep, missing), 17));
  try {
    const engine = new FakeContainerEngine(f);
    const steps: string[] = [];
    const reply = await runAcceptance(engine, {
      ...f.spec, settings: { ...f.spec.settings, setupCommands: ["true", "true"] },
    }, { ...freeSpace, onStep: step => steps.push(step) });
    expect(steps).toEqual(["disk", "snapshot", "container", "digest", "setup", "network_off", "test", "results", "cleanup"]);
    expect(engine.steps).toEqual(["start", "digest", "prepare", "setup:bridge:harness", "setup:bridge:harness",
      "clear-results", "network-off", "test:none", "results", "remove:current"]);
    expect(reply).toMatchObject({ outcome: "fail", tests: [keep, missing], exitCode: 17 });
    expect(reply.scratchBytes).toBeGreaterThan(0);
    expect(await git(f.repo, "worktree", "list", "--porcelain")).not.toContain(engine.run!.snapshot);
    expect(await Bun.file(join(f.repo, "some.txt")).text()).toBe("uncommitted\n");
  } finally {
    await f.dispose();
  }
});

test("digest mismatch stops before setup and still disposes the container", async () => {
  const f = await fixture(script(results(keep)));
  try {
    const engine = new FakeContainerEngine(f);
    const reply = await runAcceptance(engine, { ...f.spec, digest: "0".repeat(64) }, freeSpace);
    expect(reply).toMatchObject({ outcome: "infra_error", tests: [], infraError: "Acceptance package digest check failed" });
    expect(engine.steps).toEqual(["start", "digest", "remove:current"]);
  } finally {
    await f.dispose();
  }
});

test.each([
  ["missing", "exit 0"],
  ["empty", 'touch "$YGG_OUT/results.jsonl"'],
  ["malformed", script("{nope}\n")],
  ["missing field", script(results({ test: "missing outcome", kind: "keep" }))],
  ["structural keep test in", script(results({ ...keep, check: "structure" }))],
  ["duplicate", script(results(keep, keep))],
  ["symlink", 'ln -s /dev/null "$YGG_OUT/results.jsonl"'],
])("%s results.jsonl is an infrastructure error", async (_, run) => {
  const f = await fixture(run);
  try {
    const reply = await runAcceptance(new FakeContainerEngine(f), f.spec, freeSpace);
    expect(reply).toMatchObject({ outcome: "infra_error", tests: [], infraError: "Acceptance results.jsonl is missing or invalid" });
  } finally {
    await f.dispose();
  }
});

test("assertion failures and test execution errors stay distinct", async () => {
  const result = { ...unusable, detail: "a".repeat(1100) };
  const f = await fixture(script(results(missing, result)));
  try {
    const reply = await runAcceptance(new FakeContainerEngine(f), f.spec, freeSpace);
    expect(reply.outcome).toBe("error");
    expect(reply.tests).toEqual([missing, { ...result, detail: "a".repeat(1000) }]);
    expect(reply.infraError).toBeUndefined();
  } finally {
    await f.dispose();
  }
});

test("watchdog reports stalls and clears on CPU and output without killing the run", async () => {
  const f = await fixture(script(results(keep)));
  const engine = new FakeContainerEngine(f);
  engine.gated = true;
  const events: boolean[] = [];
  let changed = Promise.withResolvers<void>();
  const next = () => changed.promise;
  const result = runAcceptance(engine, f.spec, {
    // Long enough that starting the fixture on a busy machine doesn't count as a stall.
    ...freeSpace, watchMs: 10, stallMs: 300,
    onStalled(value) {
      events.push(value);
      changed.resolve();
      changed = Promise.withResolvers<void>();
    },
  });
  try {
    const activity = await engine.testStarted.promise;
    await next();
    expect(events).toEqual([true]);
    expect(engine.running).toBe(true);
    engine.cpuPercent = 1;
    await next();
    expect(events).toEqual([true, false]);
    engine.cpuPercent = 0;
    await next();
    engine.outputBytes = 64;
    await next();
    expect(events).toEqual([true, false, true, false]);
    await next();
    activity();
    expect(events).toEqual([true, false, true, false, true, false]);
  } finally {
    engine.pendingTest.resolve();
    await result;
    await f.dispose();
  }
  expect((await result).outcome).toBe("pass");
});

test("explicit cancel stops a running test and removes its container and snapshot", async () => {
  const f = await fixture(script(results(keep)));
  try {
    const engine = new FakeContainerEngine(f);
    engine.gated = true;
    const controller = new AbortController();
    const result = runAcceptance(engine, f.spec, { ...freeSpace, signal: controller.signal });
    await engine.testStarted.promise;
    controller.abort();
    expect(await result).toMatchObject({ outcome: "infra_error", infraError: "Acceptance cancelled" });
    expect(engine.steps.at(-1)).toBe("remove:current");
    expect(await git(f.repo, "worktree", "list", "--porcelain")).not.toContain(engine.run!.snapshot);
  } finally {
    await f.dispose();
  }
});

test("startup clean-up keeps live or unknown owners and removes dead owners", async () => {
  const f = await fixture(script(results(keep)));
  try {
    const engine = new FakeContainerEngine(f);
    const dead = Bun.spawn(["/usr/bin/true"]);
    await dead.exited;
    engine.listed = [{ name: "live", ownerPid: process.pid }, { name: "unknown", ownerPid: 0 },
      { name: "leftover", ownerPid: dead.pid }];
    await cleanUpAcceptanceContainers(engine);
    expect(engine.steps).toEqual(["remove:leftover"]);
  } finally {
    await f.dispose();
  }
});

test("separated packages request distinct users, private package and output, and candidate setup", async () => {
  const f = await fixture(script(results(keep)));
  try {
    const engine = new FakeContainerEngine(f);
    const reply = await runAcceptance(engine, {
      ...f.spec, isolation: "separated", settings: { ...f.spec.settings, network: "none", setupCommands: ["true"] },
    }, freeSpace);
    expect(reply.outcome).toBe("pass");
    expect(engine.layout).toEqual({ harnessUid: 0, candidateUid: 10001 });
    expect((await stat(f.volume)).mode & 0o777).toBe(0o700);
    expect((await stat(f.out)).mode & 0o777).toBe(0o700);
    expect(engine.steps).toContain("setup:none:candidate");
    expect(engine.steps).toContain("test:none");
  } finally {
    await f.dispose();
  }
});

test("the readiness probe checks only the selected local socket and skips remote Docker endpoints", async () => {
  const calls: string[][] = [];
  let endpoint = "ssh://remote";
  const docker = new class extends DockerCli {
    override async run(args: string[], options: Parameters<DockerCli["run"]>[1] = {}) {
      calls.push(args);
      expect(options.signal).toBeDefined();
      return { exitCode: 0, stdout: Buffer.from(endpoint), stderr: "" };
    }
  }();
  const engine = new DockerContainerEngine(docker);
  expect(await engine.probe({ DOCKER_HOST: "tcp://remote:2375" })).toBe("remote");
  expect(calls).toHaveLength(0);
  expect(await engine.probe({})).toBe("remote");
  expect(calls).toHaveLength(1);
  expect(calls[0].slice(0, 2)).toEqual(["context", "inspect"]);
  endpoint = "unix:///fixture/docker.sock";
  expect(await engine.probe({})).toBe("ready");
  expect(calls).toHaveLength(3);
  expect(calls[2].slice(0, 3)).toEqual(["--host", endpoint, "version"]);
});

test("Docker revision mounts only named volumes and streams only the inline overlay", async () => {
  const original = { "run.sh": "private original", "keep.txt": "private fixture", "delete.txt": "private deletion" };
  const files = { "run.sh": "replacement" };
  const source = packageFileEntries(original);
  const manifest = source.map(({ sha256, path, bytes }) => `${sha256}\0./${path}\0${bytes}\0`).join("");
  const calls: { args: string[]; input?: string | Uint8Array }[] = [];
  const sourceVolume = "ygg-acc-fixture-v1";
  const volume = "ygg-acc-fixture-v2";
  const docker = new class extends DockerCli {
    override async run(args: string[], { input, capture }: Parameters<DockerCli["run"]>[1] = {}) {
      calls.push({ args, input });
      return { exitCode: 0, stdout: Buffer.from(capture ? manifest : ""), stderr: "" };
    }
  }();
  const engine = new DockerContainerEngine(docker, "never");
  const digest = await engine.revisePackage({
    sourceVolume, sourceDigest: acceptanceDigest(source), volume, image: "fixture-image", files, deleteFiles: ["delete.txt"],
  });
  expect(digest).toBe(acceptanceDigest(packageFileEntries({ ...files, "keep.txt": original["keep.txt"] })));
  const create = calls.find(({ args }) => args[0] === "container" && args[1] === "create")!.args;
  expect(create.filter((_, index) => create[index - 1] === "--mount")).toEqual([
    `type=volume,source=${sourceVolume},target=/src,readonly,volume-nocopy`,
    `type=volume,source=${volume},target=/dst,volume-nocopy`,
  ]);
  expect(calls.find(({ args }) => args[0] === "exec" && args[2] === "/dst")!.args.at(-1)).toBe("delete.txt");
  const uploads = calls.filter(({ input }) => input !== undefined);
  expect(uploads).toHaveLength(1);
  expect(uploads[0].args).toEqual(["cp", "-", `${volume}-copy:/dst`]);
  const archive = uploads[0].input;
  if (!(archive instanceof Uint8Array)) throw new Error("Expected an in-memory archive");
  const uploaded = await new Bun.Archive(archive).files();
  expect([...uploaded.keys()]).toEqual(["run.sh"]);
  expect(await uploaded.get("run.sh")?.text()).toBe(files["run.sh"]);
});

const liveTest = process.env.YGG_LIVE_DOCKER === "1" ? test : test.skip;
liveTest("live Alpine acceptance reports keep pass/new fail and confines the candidate", async () => {
  const run = String.raw`set -eu
test "$(cat some.txt)" = committed
test "$(id -u)" = 0
test "$(stat -c '%a' /acceptance)" = 700
test "$(stat -c '%a' /out)" = 700
test ! -e /sys/class/net/eth0
test "$(( $(cat /sys/class/net/lo/flags) & 1 ))" = 1
test "$(cat /cache/record)" = cached
if (printf 'write' > /cache/record) 2>/dev/null; then exit 4; fi
/usr/local/bin/ygg-candidate sh -ec 'test "$(id -u)" = 10001; test ! -r /acceptance/run.sh; test ! -w /out; test ! -w /work/.git'
` + "\n" + script(results(keep, missing), 17);
  const f = await fixture(run);
  const engine = new DockerContainerEngine(new DockerCli(), "never");
  const volume = `ygg-acceptance-test-${randomUUID()}`;
  const cache = join(f.root, "download, cache");
  try {
    await mkdir(cache);
    await writeFile(join(cache, "record"), "cached\n");
    await engine.writePackage(volume, "alpine:3.20", { "run.sh": run });
    const reply = await runAcceptance(engine, {
      ...f.spec, volume, isolation: "separated",
      settings: {
        ...f.spec.settings, cacheMounts: [{ hostPath: cache, containerPath: "/cache" }],
        setupCommands: ["test -e /sys/class/net/eth0; test \"$(id -u)\" = 10001; test ! -r /acceptance/run.sh"],
      },
    }, freeSpace);
    expect(reply).toMatchObject({ outcome: "fail", tests: [keep, missing], exitCode: 17 });
  } finally {
    try {
      await engine.removePackage(volume);
    } finally {
      await f.dispose();
    }
  }
}, 60_000);

liveTest("live inline freeze rejects a green new test and freezes a red new test", async () => {
  const f = await fixture("# runner fixture\n");
  const store = openStore(":memory:");
  const engine = new DockerContainerEngine(new DockerCli(), "never");
  const project = store.addProject(f.repo).project;
  const checks = [Promise.withResolvers<PackageWake>(), Promise.withResolvers<PackageWake>()];
  let completed = 0;
  const packages = createAcceptancePackages(store, engine, f.root, (_project, wake) =>
    checks[completed++].resolve(wake), freeSpace);
  const submit = (outcome: "pass" | "fail") => packages.freeze(project, {
    image: "alpine:3.20", network: "none", isolation: "separated",
    files: { "run.sh": 'test "$(cat "$YGG_ACCEPTANCE/fixtures/λ.txt")" = "λ" || exit 42\n' +
      script(results(keep, { ...missing, outcome })), "fixtures/λ.txt": "λ" },
  }, "chain", () => {});
  try {
    const first = await submit("pass");
    await expect(checks[0].promise).resolves.toMatchObject({
      ...first, state: "rejected", problems: ["new_passes_on_base"],
    });
    const second = await submit("fail");
    try {
      await expect(checks[1].promise).resolves.toMatchObject({ ...second, state: "frozen" });
    } finally {
      await engine.removePackage(`ygg-acc-${second.packageId}-v1`);
    }
  } finally {
    await packages.stop();
    store.close();
    await f.dispose();
  }
}, 60_000);

test("the coordinator-facing package contract states the entry script, results file and line shape", () => {
  for (const term of ["run.sh", "results.jsonl", "YGG_OUT", "YGG_ACCEPTANCE", "HOME", "TMPDIR", "PATH", "/work",
    '"kind"', '"new"', '"keep"', '"outcome"', '"pass"', '"fail"', '"error"', '"test"', '"item"', '"detail"', "1000",
    "network off", "twice on the base commit", "cannot be bound", '"check":"behaviour"|"structure"',
    'the candidate run includes at least one "keep" test and all "keep" tests pass']) {
    expect(acceptancePackageContract).toContain(term);
  }
});

test("a package written only from the contract text is accepted and parsed: new fails on base and passes on patch", async () => {
  const entry = /Entry script: `([^`]+)`/.exec(acceptancePackageContract)?.[1];
  const resultsPath = /must write `([^`]+)`/.exec(acceptancePackageContract)?.[1];
  const shape = /(\{"test":[^\n]*?\})\./.exec(acceptancePackageContract)?.[1];
  expect(entry).toBe("run.sh");
  expect(resultsPath).toBe("$YGG_OUT/results.jsonl");
  expect(shape).toContain('"kind":"new"|"keep"');
  expect(shape).toContain('"outcome":"pass"|"fail"|"error"');
  const run = `out="${resultsPath}"
if grep -q feature some.txt; then outcome=pass; else outcome=fail; fi
printf '{"test":"feature works","item":"G1","kind":"new","outcome":"%s","detail":"some.txt checked"}\\n' "$outcome" > "$out"
printf '{"test":"old behaviour","kind":"keep","outcome":"pass"}\\n' >> "$out"
`;
  const f = await fixture(run);
  try {
    const base = await runAcceptance(new FakeContainerEngine(f), f.spec, freeSpace);
    expect(base).toMatchObject({ outcome: "fail", tests: [
      { test: "feature works", item: "G1", kind: "new", outcome: "fail", detail: "some.txt checked" },
      { test: "old behaviour", kind: "keep", outcome: "pass" },
    ] });
    await rm(join(f.root, "home"), { recursive: true }); // The fake engine prepares a fresh HOME per run.
    await writeFile(join(f.repo, "some.txt"), "committed feature\n");
    await git(f.repo, "-c", "user.name=Acceptance", "-c", "user.email=acceptance@example.test",
      "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-am", "Patch");
    const patch = await runAcceptance(new FakeContainerEngine(f), { ...f.spec, commit: await gitLine(f.repo, "rev-parse", "HEAD") }, freeSpace);
    expect(patch).toMatchObject({ outcome: "pass", tests: [
      { test: "feature works", kind: "new", outcome: "pass" },
      { test: "old behaviour", kind: "keep", outcome: "pass" },
    ] });
  } finally {
    await f.dispose();
  }
});

function pathDocker(imageEnv: string[] | null, manifest: string, report: string) {
  const calls: string[][] = [];
  const docker = new class extends DockerCli {
    override async run(args: string[], { capture }: Parameters<DockerCli["run"]>[1] = {}) {
      calls.push(args);
      let stdout = "";
      if (args[0] === "image" && args[1] === "inspect") stdout = JSON.stringify(imageEnv);
      else if (args[0] === "exec" && args.includes("find")) stdout = manifest;
      else if (args[0] === "exec" && args.at(-1)?.includes("results.jsonl")) stdout = report;
      else if (args[0] === "inspect" && args.includes("{{json .NetworkSettings.Networks}}")) stdout = '{"none":{}}';
      else if (args[0] === "inspect") stdout = "false";
      return { exitCode: 0, stdout: Buffer.from(capture ? stdout : ""), stderr: "" };
    }
  }();
  return { calls, docker };
}

function execEnvironments(calls: string[][]) {
  return calls.filter(args => args[0] === "exec").map(args => {
    const start = args.indexOf("/usr/bin/env");
    expect(args[start + 1]).toBe("-i");
    const rest = args.slice(start + 2);
    const command = rest.findIndex(value => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(value));
    return { env: rest.slice(0, command), command: rest.slice(command), candidate: args.includes("--user") };
  });
}

test.each([
  ["the image's configured PATH", ["HOSTNAME=x", "PATH=/opt/x/bin:/usr/bin", "LANG=C.UTF-8"], "/opt/x/bin:/usr/bin"],
  ["the standard PATH when the image has none", ["LANG=C.UTF-8"], "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"],
  ["the standard PATH when the image has no environment", null, "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"],
] as const)("acceptance commands run with %s and no host variable", async (_, imageEnv, path) => {
  const run = "bun test\n";
  const f = await fixture(run);
  const probe = "ygg-host-leak-probe-value";
  process.env.YGG_HOST_LEAK_PROBE = probe;
  try {
    const manifest = packageFileEntries({ "run.sh": run }).map(({ sha256, path, bytes }) => `${sha256}\0./${path}\0${bytes}\0`).join("");
    const { calls, docker } = pathDocker(imageEnv ? [...imageEnv] : null, manifest, results(keep, missing));
    const reply = await runAcceptance(new DockerContainerEngine(docker, "never"), {
      ...f.spec, isolation: "separated", settings: { ...f.spec.settings, setupCommands: ["bun install --frozen-lockfile"] },
    }, freeSpace);
    expect(reply).toMatchObject({ outcome: "fail", tests: [keep, missing] });
    const execs = execEnvironments(calls);
    const harness = ["YGG_ACCEPTANCE=/acceptance", "YGG_OUT=/out", "HOME=/tmp/home", "TMPDIR=/tmp", `PATH=${path}`];
    const candidate = ["YGG_ACCEPTANCE=/acceptance", "YGG_OUT=/out", "HOME=/tmp/candidate", "TMPDIR=/tmp", `PATH=${path}`];
    expect(execs.find(({ command }) => command.join(" ") === "sh /acceptance/run.sh")?.env).toEqual(harness);
    expect(execs.find(({ command }) => command.at(-1) === "bun install --frozen-lockfile"))
      .toEqual({ env: candidate, command: ["sh", "-ec", "bun install --frozen-lockfile"], candidate: true });
    for (const { env, candidate: asCandidate } of execs) expect(env).toEqual(asCandidate ? candidate : harness);
    const prepare = execs.find(({ command }) => command.includes("ygg-init"))!;
    expect(prepare.command.join(" ")).toContain("TMPDIR=/tmp PATH=$PATH");
    const argv = calls.flat().join("\n");
    expect(argv).not.toContain(probe);
    expect(argv).not.toContain(`HOME=${process.env.HOME}`);
    expect(argv).not.toContain(`PATH=${process.env.PATH}`);
  } finally {
    delete process.env.YGG_HOST_LEAK_PROBE;
    await f.dispose();
  }
});

test("package revision helpers run with the image PATH and nothing else", async () => {
  const original = { "run.sh": "original" };
  const source = packageFileEntries(original);
  const manifest = source.map(({ sha256, path, bytes }) => `${sha256}\0./${path}\0${bytes}\0`).join("");
  const { calls, docker } = pathDocker(["PATH=/opt/x/bin:/usr/bin"], manifest, "");
  await new DockerContainerEngine(docker, "never").revisePackage({
    sourceVolume: "ygg-acc-fixture-v1", sourceDigest: acceptanceDigest(source), volume: "ygg-acc-fixture-v2",
    image: "fixture-image", files: {}, deleteFiles: [],
  });
  const execs = execEnvironments(calls);
  expect(execs).toHaveLength(2);
  for (const { env } of execs) expect(env).toEqual(["PATH=/opt/x/bin:/usr/bin"]);
});

test("image PATH values that cannot be baked into shell text fall back to the standard PATH", () => {
  expect(imagePath(["PATH=/a/bin:/b'c"])).toBe(defaultContainerPath);
  expect(imagePath(["PATH="])).toBe(defaultContainerPath);
  expect(imagePath(["PATH=relative/bin"])).toBe(defaultContainerPath);
  expect(imagePath(["PATH=/first", "PATH=/second"])).toBe("/second");
});
