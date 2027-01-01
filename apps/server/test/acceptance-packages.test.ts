import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAcceptancePackages, exposesPackage, type PackageWake } from "../src/acceptance/packages.js";
import { git, gitLine } from "../src/board/git.js";
import { openStore } from "../src/store/index.js";
import { FakePackageEngine, keepGreen, newRed } from "./fixtures/fake-package-engine.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";

isolateCheckouts();

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-package-store-")));
  const repo = join(root, "repo");
  const data = join(root, "data");
  const cache = join(root, "cache");
  await Promise.all([mkdir(repo), mkdir(data), mkdir(cache)]);
  await git(repo, "init", "--quiet", "--template=");
  await git(repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--allow-empty", "--quiet", "--no-gpg-sign", "-m", "Base");
  const store = openStore(join(data, "state.db"));
  const project = store.addProject(repo).project;
  const ledger = store.m8.project(project.id);
  // A host cache mount requires lstat of Docker socket aliases, denied to
  // Task workers. Exercise the same package lifecycle without host mounts
  // in both confined suites. Host runs also verify the mount is forwarded.
  const cacheMounts = process.env.YGG_CONFINED === "1" ? [] : [{ hostPath: cache, containerPath: "/cache" }];
  ledger.settings.acceptance = { image: "project-image", setupCommands: ["project setup"], network: "bridge",
    cacheMounts };
  store.m8.saveProject(ledger);
  const engine = new FakePackageEngine();
  const wakes: PackageWake[] = [];
  const service = () => createAcceptancePackages(store, engine, data, (_project, signal) => { wakes.push(signal); },
    { minFreeGb: 0, watchMs: 10, stallMs: 20 });
  const packages = service();
  const files = { "run.sh": "# Sensitive script marker\n", "fixtures/private-label.txt": "Sensitive data marker\n" };
  const freeze = (override: Partial<Parameters<typeof packages.freeze>[1]> = {}) =>
    packages.freeze(project, { files, ...override }, "fixture-chain", () => {});
  const status = ({ packageId }: { packageId: string }) => packages.status(project.id, packageId);
  return {
    root, data, cacheMounts, store, project, engine, packages, files, freeze, status, wakes, service,
    async close() {
      await packages.stop();
      store.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function until<T>(find: () => T | undefined | false): Promise<T> {
  for (;;) {
    const value = find();
    if (value) return value;
    await Bun.sleep(5);
  }
}

test("readiness shares the short daemon probe but evaluates image settings per request", async () => {
  const f = await fixture();
  try {
    let probes = 0;
    f.engine.probe = async () => { probes++; return "ready"; };
    const sibling = f.store.addProject(join(f.root, "another-project")).project;
    const snapshots = await Promise.all([f.packages.readiness(f.project.id), f.packages.readiness(sibling.id),
      f.packages.readiness(sibling.id, "override")]);
    expect(snapshots).toEqual([{ ready: true }, { ready: false, reason: expect.stringContaining("No default acceptance image") }, { ready: true }]);
    expect(probes).toBe(1);
  } finally { await f.close(); }
});

test("streams inline bytes to a volume, records two reports, and wakes on freeze", async () => {
  const f = await fixture();
  const gate = Promise.withResolvers<void>();
  try {
    f.engine.hold = gate.promise;
    const ref = await f.freeze({ image: "override", network: "none", setupCommands: ["package setup"] });
    expect(f.status(ref)).toMatchObject({ state: "checking" });
    await until(() => f.status(ref).stalled);
    expect(f.status(ref)).toMatchObject({ state: "checking", step: "test", stalled: true });
    gate.resolve();
    await until(() => f.wakes[0]);
    const status = f.status(ref);
    expect(status).toMatchObject({ state: "frozen", baseRuns: [{ tests: [keepGreen, newRed] }, { tests: [keepGreen, newRed] }] });
    expect(status.stalled).toBeUndefined();
    expect(ref.readiness).toEqual({ ready: true });
    expect(f.wakes).toEqual([{ packageId: ref.packageId, version: 1, state: "frozen", infraError: undefined, problems: [] }]);
    const volume = `ygg-acc-${ref.packageId}-v1`;
    expect(f.engine.uploads).toEqual([{ volume, image: "override", files: f.files }]);
    expect(f.engine.runs).toHaveLength(2);
    expect(f.engine.runs[0]).toMatchObject({ image: "override", network: "none",
      cacheMounts: f.cacheMounts });
    expect(f.engine.setups).toEqual(["package setup", "package setup"]);
    expect(f.engine.runs[0].snapshot).not.toBe(f.engine.runs[1].snapshot);
    const hostFiles = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: f.root, absolute: true, dot: true }));
    for (const file of hostFiles) {
      const data = await Bun.file(file).text();
      expect(data).not.toContain("Sensitive script marker");
      expect(data).not.toContain("Sensitive data marker");
      expect(data).not.toContain("fixtures/private-label.txt");
    }
    await expect(f.freeze({ cacheMounts: [] })).rejects.toThrow("set in project settings");
  } finally {
    gate.resolve();
    await f.close();
  }
});

for (const [code, runs] of [
  ["new_passes_on_base", [[{ ...newRed, outcome: "pass" }], [{ ...newRed, outcome: "pass" }]]],
  ["new_error_on_base", [[{ ...newRed, outcome: "error" }], [{ ...newRed, outcome: "error" }]]],
  ["keep_not_passing_on_base", [[newRed, { ...keepGreen, outcome: "fail" }], [newRed, { ...keepGreen, outcome: "fail" }]]],
  ["unstable", [[newRed], [{ ...newRed, outcome: "pass" }]]],
  ["test_set_changed", [[newRed], [{ ...newRed, test: "changed" }]]],
  ["no_new_tests", [[keepGreen], [keepGreen]]],
] satisfies [NonNullable<PackageWake["problems"]>[number], FakePackageEngine["reports"]][]) {
  test(`base check rejects ${code}`, async () => {
    const f = await fixture();
    try {
      f.engine.reports = runs;
      const ref = await f.freeze();
      await until(() => f.wakes[0]);
      expect(f.status(ref)).toMatchObject({ state: "rejected", problems: expect.arrayContaining([expect.objectContaining({ code })]) });
      expect(f.wakes[0].problems).toContain(code);
      expect(f.engine.volumes.size).toBe(0);
    } finally { await f.close(); }
  });
}

test("freeze rejects a change in check classification between base runs", async () => {
  const f = await fixture();
  try {
    f.engine.reports = [[{ ...newRed, check: "structure" }], [newRed]];
    const ref = await f.freeze();
    await until(() => f.wakes[0]);
    expect(f.status(ref)).toMatchObject({ state: "rejected", problems: [{ code: "test_set_changed", test: newRed.test }] });
    expect(f.wakes[0].problems).toEqual(["test_set_changed"]);
  } finally { await f.close(); }
});

test("candidate checks must match freeze, with an omitted check equivalent to behaviour", async () => {
  const f = await fixture();
  try {
    const explicit = { ...newRed, check: "behaviour" } as const;
    const passing = { ...explicit, outcome: "pass" } as const;
    f.engine.reports = [[newRed], [explicit], [passing], [{ ...passing, check: "structure" }]];
    const ref = await f.freeze();
    await until(() => f.wakes[0]);
    expect(f.status(ref)).toMatchObject({ state: "frozen", baseRuns: [{ tests: [newRed] }, { tests: [explicit] }] });
    const version = f.packages.version(f.project.id, ref)!;
    const run = () => f.packages.run(f.project, version, version.baseSha, {});
    expect(await run()).toMatchObject({ outcome: "pass", tests: [passing] });
    expect(await run()).toMatchObject({ outcome: "error", infraError: "The reported test set differs from the frozen package" });
  } finally { await f.close(); }
});

test("an infrastructure error takes precedence over a base test rejection", async () => {
  const f = await fixture();
  try {
    f.engine.reports = [[{ ...newRed, outcome: "pass" }], "infra"];
    const ref = await f.freeze();
    await until(() => f.wakes[0]);
    expect(f.status(ref)).toMatchObject({ state: "infra_error", infraError: "Acceptance results.jsonl is missing or invalid" });
    expect(f.wakes[0]).toMatchObject({ state: "infra_error" });
  } finally { await f.close(); }
});

test("revision keeps the existing frozen version active and cancellation aborts only the selected check", async () => {
  const f = await fixture();
  const gate = Promise.withResolvers<void>();
  try {
    const ref = await f.freeze();
    await until(() => f.wakes[0]);
    const { packageId } = ref;
    const { baseSha } = f.status(ref);
    f.engine.hold = gate.promise;
    const revise = () => f.packages.revise(f.project, { packageId, files: f.files, reason: "Clarify the check" }, "chain");
    expect(revise()).toEqual({ packageId, version: 2, state: "checking" });
    expect(f.packages.attach(f.project.id, packageId, baseSha).version).toBe(1);
    expect(() => revise()).toThrow("still running");
    gate.resolve();
    await until(() => f.wakes[1]);
    expect(f.packages.attach(f.project.id, packageId, baseSha).version).toBe(2);

    const hold = Promise.withResolvers<void>();
    f.engine.hold = hold.promise;
    expect(revise().version).toBe(3);
    await until(() => f.status(ref).stalled);
    expect(f.packages.cancel(f.project, { packageId, version: 2 }, "chain")).toMatchObject({ state: "frozen", cancelled: false });
    expect(f.packages.cancel(f.project, { packageId }, "chain")).toEqual({ packageId, version: 3, state: "infra_error", cancelled: true });
    expect(f.status(ref)).toMatchObject({ state: "infra_error", infraError: "cancelled" });
    expect(f.wakes[2]).toMatchObject({ version: 3, state: "infra_error", infraError: "cancelled" });
    expect(f.packages.attach(f.project.id, packageId, baseSha).version).toBe(2);
    await until(() => f.engine.volumes.size === 2);
  } finally {
    gate.resolve();
    await f.close();
  }
});

test("revision copies an earlier frozen volume, applies only named edits, and checks the base twice without host files", async () => {
  const f = await fixture();
  try {
    const { packageId } = await f.freeze();
    await until(() => f.wakes[0]);
    const volume = (version: number) => `ygg-acc-${packageId}-v${version}`;
    const replace = { "run.sh": "Sensitive revised script marker\n" };
    const revise = (input: Omit<Parameters<typeof f.packages.revise>[1], "packageId" | "reason">) =>
      f.packages.revise(f.project, { packageId, reason: "Review the previous checks", ...input }, "chain");
    expect(revise({ fromVersion: 1, files: replace })).toEqual({ packageId, version: 2, state: "checking" });
    await until(() => f.wakes[1]);
    expect(f.status({ packageId })).toMatchObject({ version: 2, state: "frozen", baseRuns: [{}, {}] });
    expect(f.engine.volumes.get(volume(1))).toEqual(f.files);
    expect(f.engine.volumes.get(volume(2))).toEqual({ ...f.files, ...replace });

    const added = { "fixtures/new.txt": "Sensitive addition marker\n" };
    expect(revise({ fromVersion: 1, files: added, deleteFiles: ["fixtures/private-label.txt"] }).version).toBe(3);
    await until(() => f.wakes[2]);
    expect(f.engine.volumes.get(volume(3))).toEqual({ "run.sh": f.files["run.sh"], ...added });
    expect(f.engine.uploads).toHaveLength(1);
    expect(f.engine.copies.map(({ sourceVolume, volume, files, deleteFiles }) => ({ sourceVolume, volume, files, deleteFiles }))).toEqual([
      { sourceVolume: volume(1), volume: volume(2), files: replace, deleteFiles: [] },
      { sourceVolume: volume(1), volume: volume(3), files: added, deleteFiles: ["fixtures/private-label.txt"] },
    ]);
    expect(f.engine.runs.map(run => run.volume)).toEqual([volume(1), volume(1), volume(2), volume(2), volume(3), volume(3)]);
    for (const file of await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: f.root, absolute: true, dot: true }))) {
      expect(await Bun.file(file).text()).not.toContain("Sensitive");
    }

    f.engine.reports = [[{ ...newRed, outcome: "pass" }], [{ ...newRed, outcome: "pass" }]];
    expect(revise({ fromVersion: 3 }).version).toBe(4);
    await until(() => f.wakes[3]);
    expect(f.status({ packageId })).toMatchObject({ state: "rejected", activeVersion: 3,
      problems: [{ code: "new_passes_on_base", test: newRed.test }] });
    expect(f.engine.volumes.has(volume(4))).toBeFalse();
    expect(() => revise({ fromVersion: 4 })).toThrow("Choose a frozen version");
  } finally { await f.close(); }
});

test("legacy SQLite project settings and package metadata reopen unchanged", async () => {
  const f = await fixture();
  try {
    const { id } = f.project;
    const ledger = f.store.m8.project(id);
    const baseSha = await gitLine(f.project.path, "rev-parse", "HEAD");
    const packageId = "acc_93a70848-137f-4998-bb6a-fbfabf79078a";
    const report = { outcome: "fail" as const, tests: [newRed], setupDurationMs: 0, scratchBytes: 0 };
    const record = { packageId, activeVersion: 1, versions: [{
      packageId, version: 1, state: "frozen" as const, baseSha, isolation: "in-process" as const,
      volume: `ygg-acc-${packageId}-v1`, digest: "fixture", settings: { image: "project-image" },
      baseRuns: [report, report], privateReport: {},
    }] };
    f.store.m8.acceptance.set(id, packageId, record);
    const reopened = openStore(join(f.data, "state.db"));
    try {
      expect(reopened.getProject(id)).toEqual(f.project);
      expect(reopened.m8.project(id)).toEqual(ledger);
      expect(reopened.m8.acceptance.get(id, packageId)).toEqual(record);
      const packages = createAcceptancePackages(reopened, f.engine, f.data, () => {});
      expect(packages.attach(id, packageId, baseSha)).toEqual({ packageId, version: 1, baseSha });
      expect(packages.status(id, packageId).retired).toBeUndefined();
      await packages.stop();
    } finally { reopened.close(); }
  } finally { await f.close(); }
});

test.each([
  "acc_93a70848-137f-4998-bb6a-fbfabf79078a",
  "/name/ygg-acc-hidden",
  "docker volume ls",
  "docker cp example:/tmp/first .",
  "docker run --rm -vfoo:/test example",
  "docker run --rm --volume foo:/test example",
])("recognizes package exposure in worker events containing %s", text => {
  expect(exposesPackage(text)).toBeTrue();
});
