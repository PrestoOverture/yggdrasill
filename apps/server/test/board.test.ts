import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  compileBoardScene, boardIntentSchema, boardSampleSceneSchema, boardSceneSchema, boardStateSchema, boardTestRunResponseSchema, boardViewSchema, resolveGraphPlaces,
  reportProblem, type AcceptanceRunReport, type Board, type BoardRun, type Sample,
} from "@ygg/protocol";
import { makeAcceptanceLand } from "../src/acceptance/board-evidence.js";
import type { PackageVersion } from "../src/acceptance/packages.js";
import { acceptanceFailed } from "../src/acceptance/task-evidence.js";
import { bodyHash, inspectTestBinding, testBodies } from "../src/board/body-hash.js";
import { loadBoard } from "../src/board/files.js";
import { gitLine, gitProcessLimit, openRepository, parsePorcelainDirtyFiles } from "../src/board/git.js";
import { boundTestMatcher, parseJUnit } from "../src/board/junit.js";
import { matchPaths } from "../src/board/pathspecs.js";
import { claimBoardVerify, runBoardTests } from "../src/board/run.js";
import { boardStatePath, readBoardState, updateBoardState } from "../src/board/state.js";
import type { BoardVerificationRecord } from "../src/board/verification.js";
import { createBoardVerifier, type BoardVerifier } from "../src/board/verify.js";
import { boardSceneCounters, readBoardScene } from "../src/board/scene-cache.js";
import { applyPlanned, createBoardView } from "../src/board/view.js";
import { boardUpkeep, remainingUpkeep, runnerRecipes } from "../src/board/upkeep.js";
import { createRequestHandler } from "../src/http/handler.js";
import { readBoardM8Snapshot } from "../src/m8/board-snapshot.js";
import { falsificationRecord, testCaseKey } from "../src/m8/falsification.js";
import { readBoardTool } from "../src/mcp/board-tools.js";
import { openStore } from "../src/store/index.js";
import type { TaskRecord } from "../src/store/m8.js";
import { keepGreen, newRed } from "./fixtures/fake-package-engine.js";
import { node, nodeTestCommand } from "./fixtures/node-project.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const origin = "http://127.0.0.1:4317";
const token = "board-test-token";
const testFile = "tests/probe.test.ts";
const testName = "Outer > Inner > works";
const bound: Sample = {
  id: "bound", text: "Runs the probe", layer: "fact", test: { file: testFile, name: testName },
};
const unbound: Sample = { id: "unbound", text: "Has no test", layer: "fact" };
const testCommand = 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"';

function probe(expected: number): string {
  return `import { describe, expect, test } from "bun:test";
describe("Outer", () => describe("Inner", () => {
  test("works", () => expect(1).toBe(${expected}));
  test.skip("skipped", () => {});
}));\n`;
}

async function write(root: string, file: string, source: string) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, source);
}

async function commit(root: string, subject: string): Promise<string> {
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-m", subject);
  return gitLine(root, "rev-parse", "HEAD");
}

function boardFixture(): Board {
  return {
    version: 1, rev: 1, testCommand, features: [
      {
        id: "owned", title: "Owned", slot: { row: 0, col: 0 },
        paths: ["src"], behaviours: [], samples: [bound],
      },
      {
        id: "mixed", title: "Mixed", slot: { row: 0, col: 1 },
        paths: [], behaviours: [], samples: [
          unbound,
          bound,
          { ...bound, id: "absent", test: { file: testFile, name: "absent" } },
          { ...bound, id: "skipped", test: { file: testFile, name: "Outer > Inner > skipped" } },
        ],
      },
    ],
  };
}

async function withRepository(run: (fixture: {
  root: string; folder: string; board: Board; store: ReturnType<typeof openStore>;
}) => Promise<void>) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "ygg-board-")));
  const root = join(folder, "repo");
  const store = openStore(":memory:");
  try {
    await mkdir(root);
    await gitLine(root, "init", "--quiet");
    await gitLine(root, "config", "user.name", "Board fixture");
    await gitLine(root, "config", "user.email", "board@example.test");
    await write(root, testFile, probe(1));
    await run({ root, folder, board: boardFixture(), store });
  } finally {
    store.close();
    await rm(folder, { recursive: true, force: true });
  }
}

function observeGitSpawns(root: string) {
  const spawn = Bun.spawn;
  const commands: string[][] = [];
  const active = new Set<Promise<number>>();
  let peak = 0;
  // Bun 1.4 uses Bun.spawn for node:child_process as well as direct calls.
  const trackSpawn: typeof Bun.spawn = <In extends Bun.SpawnOptions.Writable, Out extends Bun.SpawnOptions.Readable,
    Err extends Bun.SpawnOptions.Readable>(
    input: string[] | (Bun.SpawnOptions.SpawnOptions<In, Out, Err> & { cmd: string[] }),
    options?: Bun.SpawnOptions.SpawnOptions<In, Out, Err>,
  ) => {
    const child = Array.isArray(input) ? spawn(input, options) : spawn(input);
    const command = Array.isArray(input) ? input : input.cmd;
    if (command[0] === "git" && command[1] === "-C" && command[2] === root) {
      commands.push(command.slice(3));
      const exited = child.exited;
      active.add(exited);
      peak = Math.max(peak, active.size);
      void exited.then(() => active.delete(exited), () => active.delete(exited));
    }
    return child;
  };
  const spy = spyOn(Bun, "spawn").mockImplementation(trackSpawn);
  return { commands, get peak() { return peak; }, restore: () => spy.mockRestore() };
}

test("Board pathspec indexes leave no scratch directory when Git rejects an index entry", async () => {
  await withRepository(async ({ root }) => {
    const indexes = async () => (await readdir(tmpdir())).filter(name => name.startsWith("ygg-locations-")).sort();
    const before = await indexes();
    await expect(matchPaths(root, [testFile], [":(glob)tests/**"], "invalid-oid"))
      .rejects.toThrow("Could not index pathspec locations");
    expect(await indexes()).toEqual(before);
  });
});

test("Board view shares git reads across 800 samples while preserving results and verification", async () => {
  await withRepository(async ({ root }) => {
    const names = Array.from({ length: 20 }, (_, index) => `check ${index}`);
    const source = names.map(name => `test(${JSON.stringify(name)}, () => {});`).join("\n");
    await write(root, testFile, source);
    await write(root, "src/feature.ts", "export const feature = true;\n");
    const runCommit = await commit(root, "Commit passing tests");
    await write(root, "unrelated.txt", "unrelated\n");
    const head = await commit(root, "Change an unrelated file");
    const paths = [":(glob)src/**"];
    const samples = names.map((name, index) => ({
      id: `sample-${index}`, text: name, layer: "fact" as const,
      test: { file: testFile, name, bodyHash: bodyHash(testFile, source, name) },
    }));
    const features = Array.from({ length: 40 }, (_, index) => ({
      id: `feature-${index}`, title: `Feature ${index}`, paths, behaviours: [], samples,
    }));
    const board: Board = { version: 1, rev: 1, rowSpans: {}, features };
    const results = names.map(name => ({ file: testFile, name, status: "passed" as const }));
    const run: BoardRun = { id: "latest", commit: runCommit, dirty: false,
      startedAt: "2026-01-01T00:00:00.000Z", exitCode: 0, results };
    const provenance = { source: "revert" as const, commit: runCommit, candidateSha: runCommit, workItemId: "task" };
    const cases = samples.map(({ test }) => ({ ...test, verdict: "falsified" as const }));
    const record: BoardVerificationRecord = {
      ...provenance, id: run.id, outcome: "completed", finishedAt: run.startedAt,
      counts: { falsified: cases.length, unfalsified: 0, missing: 0, error: 0 }, cases,
      observations: features.flatMap(({ id: featureId }) => samples.map(({ id: sampleId, test }) => ({
        featureId, sampleId, test, paths, bodyHash: test.bodyHash,
        cases: [{ key: testCaseKey(test), verdict: "falsified" }],
      }))),
    };

    const trace = observeGitSpawns(root);
    try {
      const view = await createBoardView(root, board, { runs: [run] }, new Map(), undefined, [record]);
      expect(view).toEqual({
        head, boardRev: board.rev, hasTestCommand: Boolean(board.testCommand), trunk: "", language: "en", branches: [], rowSpans: {},
        graphPlaces: resolveGraphPlaces(board), relations: [], unlinked: { files: [], commits: [] }, sinceLastSeen: null,
        coverageGap: { count: 2, paths: [testFile, "unrelated.txt"] },
        lastRun: { id: run.id, commit: runCommit, startedAt: run.startedAt, exitCode: 0, resultCount: results.length,
          counts: { passed: results.length, failed: 0, skipped: 0 }, unlinkedCount: 0 },
        features: features.map(feature => ({
          ...feature, status: "passed_unfalsified", active: false, changedSinceSeen: false,
          tests: { passed: 20, failed: 0, skipped: 0 },
          samples: samples.map((sample, index) => ({ ...sample, status: "passed_unfalsified", reasons: [],
            result: results[index], tests: { passed: 1, failed: 0, skipped: 0 }, runCommit,
            verification: { ...provenance, state: "verified" } })),
        })),
        // 40 features show the same 20 tests.
        tests: { all: { passed: 20, failed: 0, skipped: 0 }, branches: { _unsorted: { passed: 20, failed: 0, skipped: 0 } } },
      });
      expect(trace.commands.length).toBeLessThan(20);
      expect(trace.commands.filter(([command]) => command === "cat-file")).toEqual([["cat-file", "blob", `${runCommit}:${testFile}`]]);
      expect(trace.commands.filter(([command]) => command === "diff")).toHaveLength(2);
      expect(trace.commands.filter(([command]) => command === "update-index")).toHaveLength(1);
    } finally { trace.restore(); }
  });
});

test("late-bound revert evidence selects matching Board history and preserves an older assertion result", async () => {
  await withRepository(async ({ root, board }) => {
    const boardPath = ".yggdrasill/board.json";
    const feature = board.features[0];
    board.features = [feature];
    feature.samples = [{ ...bound, test: undefined }];
    await write(root, boardPath, JSON.stringify(board));
    const firstCommit = await commit(root, "Board without a binding");
    await write(root, "notes.txt", "unrelated");
    const secondCommit = await commit(root, "Unrelated change before binding");
    feature.samples = [bound];
    await write(root, boardPath, JSON.stringify(board));
    await commit(root, "Bind sample after both reports");

    const binding = bound.test!;
    const firstRun: BoardRun = { id: "first", commit: firstCommit, dirty: false, source: "land",
      startedAt: "2026-01-01T00:00:00.000Z", exitCode: 0, results: [{ ...binding, status: "passed" }] };
    const secondRun: BoardRun = { ...firstRun, id: "second", commit: secondCommit };
    const first: BoardVerificationRecord = {
      ...falsificationRecord(() => firstRun.startedAt, "completed", undefined, [{ ...binding, verdict: "missing" }]),
      id: firstRun.id, source: "revert", commit: firstCommit, candidateSha: firstCommit, workItemId: "first-task", observations: [],
    };
    const second: BoardVerificationRecord = {
      ...first,
      ...falsificationRecord(() => secondRun.startedAt, "completed", undefined, [{ ...binding, verdict: "error" }]),
      id: secondRun.id, source: "revert", commit: secondCommit, candidateSha: secondCommit, workItemId: "second-task", observations: [],
    };
    const sample = async (records: BoardVerificationRecord[], runs = [firstRun, secondRun]) =>
      (await createBoardView(root, board, { runs }, new Map(), undefined, records)).features[0].samples[0];

    expect(await sample([first, second])).toMatchObject({ verification: { state: "error", workItemId: "second-task" } });
    expect(await sample([first, second], [firstRun])).toMatchObject({ verification: { state: "missing", workItemId: "first-task" } });
    const otherCase = { ...second, cases: [{ ...binding, caseName: "another case key", verdict: "error" as const }] };
    expect(await sample([first, otherCase])).toMatchObject({ verification: { state: "missing", workItemId: "first-task" } });
    const proof: BoardVerificationRecord = { ...first, cases: [{ ...binding, verdict: "falsified",
      bodyHash: bodyHash(testFile, probe(1), testName) }] };
    expect(await sample([proof, second])).toMatchObject({ status: "passed_unfalsified", verification: { state: "verified", workItemId: "first-task" } });

    const tree = await gitLine(root, "rev-parse", `${secondCommit}^{tree}`);
    const outside = await gitLine(root, "commit-tree", tree, "-p", firstCommit, "-m", "Outside current history");
    const outsideRecord = { ...second, commit: outside, candidateSha: outside };
    expect(await sample([outsideRecord], [{ ...secondRun, commit: outside }])).toMatchObject({ verification: {
      commit: outside, state: "changed_since", reason: "The verification commit is outside the current history",
    } });

    feature.samples = [{ ...bound, test: { file: testFile, name: "Outer > Inner > skipped" } }];
    await write(root, boardPath, JSON.stringify(board));
    await commit(root, "Change binding");
    feature.samples = [bound];
    await write(root, boardPath, JSON.stringify(board));
    await commit(root, "Restore binding");
    expect(await sample([first, second])).toMatchObject({ verification: {
      state: "changed_since", reason: "The test binding or feature paths changed", commit: secondCommit,
    } });
  });
});

test("concurrent Board views share the git process limit, including temporary index reads", async () => {
  await withRepository(async ({ root }) => {
    const head = await commit(root, "Commit fixture tests");
    const features = Array.from({ length: 20 }, (_, index) => ({
      id: `feature-${index}`, title: `Feature ${index}`, paths: [`:(literal)src/feature-${index}.ts`],
      behaviours: [], samples: [],
    }));
    const board: Board = { version: 1, rev: 1, features };
    const run: BoardRun = { id: "latest", commit: head, dirty: true, dirtyFiles: [testFile],
      startedAt: "2026-01-01T00:00:00.000Z", exitCode: 0, results: [] };

    const trace = observeGitSpawns(root);
    try {
      const view = () => createBoardView(root, board, { runs: [run] }, new Map());
      await Promise.all([view(), view()]);
      expect(trace.commands.filter(([command]) => command === "update-index")).toHaveLength(2);
      expect(trace.commands.filter(([command]) => command === "ls-files")).toHaveLength(82);
      expect(trace.peak).toBe(gitProcessLimit);
    } finally { trace.restore(); }
  });
});

function boardApi(store: ReturnType<typeof openStore>, root: string, verifier?: BoardVerifier) {
  const { project } = store.addProject(root);
  const handle = createRequestHandler({ store, token, webRoot: "", verifier });
  const connection = { origin, upgrade: () => false };
  async function request(suffix = "", init?: RequestInit) {
    return (await handle(new Request(`${origin}/api/projects/${project.id}/board${suffix}`, {
      headers: { Authorization: `Bearer ${token}`, Origin: origin },
      ...init,
    }), connection))!;
  }
  return {
    request,
    async get() {
      const response = await request();
      expect(response.status).toBe(200);
      return boardViewSchema.parse(await response.json());
    },
    async startRun() {
      const response = await request("/test-run", { method: "POST" });
      expect(response.status).toBe(202);
      return boardTestRunResponseSchema.parse(await response.json());
    },
    async run() {
      const { runId } = await this.startRun();
      const deadline = performance.now() + 10_000;
      for (;;) {
        const view = await this.get();
        if (!view.runningRun && view.lastRun?.id === runId) {
          const state = readBoardState(await boardStatePath(await openRepository(root)));
          const recorded = state.runs.find(item => item.id === runId);
          if (recorded) return recorded;
        }
        if (performance.now() >= deadline) throw new Error(`Timed out waiting for board run ${runId}`);
        await Bun.sleep(15);
      }
    },
    seen(eventSeq: number, commit: string) {
      return request("/seen", { method: "POST", body: JSON.stringify({ eventSeq, commit }) });
    },
  };
}

async function storeAcceptanceProofs(root: string, store: ReturnType<typeof openStore>, board: Board, sampleIds: string[]) {
  await write(root, ".yggdrasill/board.json", JSON.stringify(board));
  const targetSha = await commit(root, "Acceptance base");
  await write(root, "unrelated.txt", "landed");
  const commitSha = await commit(root, "Acceptance Land");
  const { project } = store.addProject(root);
  const feature = board.features[1];
  for (const sampleId of sampleIds) {
    const id = `land-${sampleId}`;
    store.m8.verifications.set(project.id, id, {
      id, source: "acceptance", kind: "land", commit: commitSha, candidateSha: commitSha, targetSha,
      workItemId: id, packageId: `package-${sampleId}`, version: 1, isolation: "separated",
      at: "2026-12-04T22:00:00Z", affectedPaths: {},
      anchors: [{ featureId: feature.id, sampleId, synthetic: true, paths: feature.paths, cases: ["private case"], outcome: "pass", proof: true }],
    });
  }
  return { commitSha, project };
}

const structureRed = { ...newRed, check: "structure" } as const;
const behaviourRed = { ...newRed, test: "private behavioural case" };
const secondKeep = { ...keepGreen, test: "another existing behaviour" };

test.each([
  ["structural cases with all keeps passing", [structureRed], [keepGreen, secondKeep], "structure", false],
  ["structural cases without keeps", [structureRed], [], undefined, false],
  ["structural cases with a failing keep", [structureRed], [keepGreen, { ...secondKeep, outcome: "fail" }], undefined, true],
  ["mixed cases without keeps", [structureRed, behaviourRed], [], "behaviour", false],
] as const)("Merge evidence for %s", async (_, cases, keeps, proofKind, gateFailed) => {
  await withRepository(async ({ root, board, store }) => {
    const boardPath = ".yggdrasill/board.json";
    const feature = board.features[0];
    await write(root, boardPath, JSON.stringify(board));
    const baseSha = await commit(root, "Before the change");
    await write(root, "src/feature.ts", "export const feature = true;\n");
    const candidateSha = await commit(root, "Merge the change");
    const { project } = store.addProject(root);
    const at = "2026-12-06T12:00:00Z";
    const base: AcceptanceRunReport = {
      outcome: "fail", tests: [...cases, ...keeps.map(test => ({ ...test, outcome: "pass" as const }))],
      setupDurationMs: 0, scratchBytes: 0,
    };
    const candidate: AcceptanceRunReport = {
      ...base, outcome: gateFailed ? "fail" : "pass",
      tests: [...cases.map(test => ({ ...test, outcome: "pass" as const })), ...keeps],
    };
    const packageRef = { packageId: "package", version: 1, baseSha };
    const version: PackageVersion = {
      ...packageRef, state: "frozen", isolation: "separated", volume: "fixture", digest: "fixture", settings: { image: "fixture" },
      baseRuns: [base, base], privateReport: { bindings: Object.fromEntries(
        cases.map(({ test }) => [test, { featureId: feature.id, sampleId: bound.id }]),
      ) },
    };
    const record: TaskRecord = {
      item: {
        id: "task", number: 1, projectId: project.id, state: "ready", title: "Refactor", brief: "Change the feature",
        profileId: "worker", branch: "worker", targetBranch: "main", featureIds: [feature.id],
        dependsOn: [], overlappingWorkItemIds: [], createdAt: at, updatedAt: at, baseSha, targetSha: baseSha,
        candidateSha, tipSha: candidateSha, diffStat: "", checks: { candidateSha, outcome: "unavailable" },
      },
      chainId: "chain", integrationId: "proof", acceptance: packageRef,
      acceptanceResult: { integrationId: "proof", version: 1, candidateSha, targetSha: baseSha, report: candidate },
    };
    expect(acceptanceFailed(record)).toBe(gateFailed);
    const run: BoardRun = {
      id: "land-proof", commit: candidateSha, startedAt: at, exitCode: 0, dirty: false,
      results: [{ file: testFile, name: testName, status: "passed" }],
    };
    const evidence = await makeAcceptanceLand(root, board, record, version, ["src/feature.ts"], run);
    expect(evidence.anchors).toHaveLength(1);
    expect(evidence.anchors[0].proof).toBe(proofKind !== undefined);
    expect(evidence.anchors[0].proofKind).toBe(proofKind);
    store.m8.verifications.set(project.id, evidence.id, evidence);
    updateBoardState(await boardStatePath(await openRepository(root)), state => { state.runs.push(run); });
    const { get, request } = boardApi(store, root);
    expect((await get()).features[0].samples[0]).toMatchObject({
      status: proofKind ? "passed_verified" : "passed_unfalsified", result: { status: "passed" },
    });

    if (proofKind === "structure") {
      const detail = async () => boardSampleSceneSchema.parse(await (await request("/scene/samples/owned/bound")).json());
      expect(await detail()).toMatchObject({ verification: { proofKind, text: `Acceptance (structure) @${candidateSha.slice(0, 7)}` } });
      await write(root, boardPath, JSON.stringify({ ...board, language: "zh-Hant" }));
      await commit(root, "Change the Board language");
      expect(await detail()).toMatchObject({ verification: { proofKind, text: `验收（结构）@${candidateSha.slice(0, 7)}` } });
      await write(root, "src/feature.ts", "export const feature = false;\n");
      await commit(root, "Modify the proved feature");
      expect(await detail()).toMatchObject({ status: { code: "stale" }, verification: { state: "changed_since", proofKind } });
      expect((await detail()).verification?.text).toBeUndefined();
    }
  });
});

test.each([["zh", "验收测试"], ["zh-Hant", "验收测试"], ["en", "Acceptance test"]])(
  "localizes the stored acceptance sample for board language %s",
  async (language, text) => {
    await withRepository(async ({ root, board, store }) => {
      board.language = language;
      const { commitSha } = await storeAcceptanceProofs(root, store, board, ["acceptance"]);
      const path = await boardStatePath(await openRepository(root));
      const lastSeen = { commit: commitSha, eventSeq: 0, ts: "2026-12-04T22:01:00Z",
        sampleStatuses: [{ featureId: "mixed", sampleId: "acceptance", status: "passed_verified" as const }] };
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify({ runs: [], lastSeen }));
      const { get, request } = boardApi(store, root);
      expect((await get()).features[1].samples.find(sample => sample.id === "acceptance"))
        .toMatchObject({ text, status: "passed_verified" });
      const response = await request("/scene/samples/mixed/acceptance");
      expect(response.status).toBe(200);
      expect(boardSampleSceneSchema.parse(await response.json())).toMatchObject({
        id: "acceptance", text, status: { code: "passed_verified" }, verification: { source: "acceptance", state: "verified" },
      });
      expect(readBoardState(path).lastSeen).toEqual(lastSeen);
    });
  },
);

test("HUD counts fully verified features while MCP retains sample detail on a mixed-status feature", async () => {
  await withRepository(async ({ root, board, store }) => {
    const { project } = await storeAcceptanceProofs(root, store, board, ["acceptance", "acceptance-2"]);
    const { request } = boardApi(store, root);
    const scene = boardSceneSchema.parse(await (await request("/scene")).json());
    const summary = await readBoardTool(root, "summary", undefined, undefined, store.m8.verifications.listAll(project.id));
    expect(scene.map.features.find(feature => feature.featureId === "mixed")?.status.code).toBe("untested");
    expect(summary.features.find(feature => feature.id === "mixed")).toMatchObject({ sampleCounts: { passed_verified: 2 } });
    expect(scene.hud.counts.passed_verified).toBe(0);
  });
});

test("board scene routes require authorization and report unknown features and samples", async () => {
  await withRepository(async ({ root, board, store }) => {
    delete board.testCommand;
    board.features[0].paths = [":(glob)src/**/*.ts", ":(exclude)src/ignore.ts"];
    board.features[0].samples[0] = { ...bound, place: 49 };
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const baseline = await commit(root, "Baseline");
    await write(root, "src/a.ts", "export {};");
    const change = await commit(root, "Owned change");
    await write(root, "src/ignore.ts", "export {};");
    const head = await commit(root, "Excluded change");
    updateBoardState(await boardStatePath(await openRepository(root)), state => {
      state.lastSeen = { commit: baseline, eventSeq: 0, ts: "2026-11-26T12:00:00Z" };
      state.runs.push({
        id: "run", commit: head, dirty: false, startedAt: "2026-11-26T12:01:00Z", exitCode: 1,
        results: [{ file: testFile, name: testName, status: "failed" }],
      });
    });
    const { request } = boardApi(store, root);
    for (const path of ["/scene", "/scene/samples/owned/bound"]) {
      expect((await request(path, { headers: { Origin: origin } })).status).toBe(401);
      expect((await request(path, {
        headers: { Authorization: `Bearer ${token}`, Origin: "https://other.example" },
      })).status).toBe(403);
    }
    const overview = await request("/scene");
    expect(overview.status).toBe(200);
    const scene = await overview.json();
    expect(boardSceneSchema.parse(scene)).toEqual(scene);
    expect(scene.hud).toMatchObject({ head, intents: [
      { code: "run_tests", enabled: false, disabledReason: "No test command is configured." },
      { code: "mark_seen" }, { code: "draft_board" },
    ] });
    expect(scene.version).toBe(4);
    expect(scene.map.features[0]).toMatchObject({
      featureId: "owned", rect: { x: 11.4, y: 0, w: 5.6, h: 1.5 },
      samples: [{ sampleId: "bound", place: 49, point: { x: 17.75, y: 2.55 },
        status: { code: "failed" }, salience: "urgent" }],
    });
    expect(scene.map.features[1].rect.y).toBe(3);
    expect(scene.rail.features[0].sinceLastSeen).toEqual({
      commits: [{ sha: change, subject: "Owned change" }], remainingCommits: 0, sampleStatusChanges: [],
    });
    const unknownFeature = await request("/scene/samples/unknown/bound");
    expect(unknownFeature.status).toBe(404);
    expect(await unknownFeature.json()).toEqual({ error: "Feature not found" });
    const unknownSample = await request("/scene/samples/owned/unknown");
    expect(unknownSample.status).toBe(404);
    expect(await unknownSample.json()).toEqual({ error: "Sample not found" });
  });
});

test("board scene routes expose Verify availability from the committed Board and active repository lock", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    await write(root, "src/probe.ts", "export const probe = 1;");
    const baseSha = await commit(root, "Add Board and feature");
    const { request } = boardApi(store, root, createBoardVerifier(store, folder));
    const params = { featureId: "owned", sampleId: "bound" };
    const detail = async ({ featureId, sampleId } = params) => {
      const response = await request(`/scene/samples/${featureId}/${sampleId}`);
      expect(response.status).toBe(200);
      return boardSampleSceneSchema.parse(await response.json());
    };
    const verify = (anchor = params) => request("/verify", { method: "POST", body: JSON.stringify(anchor) });
    const expectRejected = async (reason: string, anchor = params) => {
      expect((await detail(anchor)).verifyIntent).toEqual({
        code: "verify_sample", params: anchor, enabled: false, disabledReason: reason,
      });
      const response = await verify(anchor);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: reason });
    };
    await expectRejected("No first-parent base for this feature. Provide a base commit");
    await expectRejected("The sample has no bound test", { featureId: "mixed", sampleId: "unbound" });

    await write(root, "src/probe.ts", "export const probe = 2;");
    const head = await commit(root, "Change the feature");
    const idle = await detail();
    expect(idle.status.code).toBe("untested");
    expect(idle).not.toHaveProperty("runningVerify");
    expect(boardIntentSchema.parse(idle.verifyIntent)).toEqual({ code: "verify_sample", params, enabled: true, disabledReason: null });

    const runningVerify = { id: "active-verify", startedAt: "2026-12-03T10:00:00Z", ...params, head, baseSha };
    const release = claimBoardVerify(await openRepository(root), runningVerify);
    try {
      const overview = await request("/scene");
      expect(overview.status).toBe(200);
      expect(boardSceneSchema.parse(await overview.json()).hud).toMatchObject({ running: true, runningVerify });
      expect((await detail()).runningVerify).toEqual(runningVerify);
      const other = { featureId: "mixed", sampleId: "bound" };
      expect((await detail(other)).verifyIntent).toEqual({
        code: "verify_sample", params: other, enabled: false, disabledReason: "Board verification is already running",
      });
      const conflict = await verify(other);
      expect(conflict.status).toBe(409);
      expect(await conflict.json()).toEqual({ verifyId: runningVerify.id });
    } finally { release(); }

    delete board.testCommand;
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    expect((await detail()).verifyIntent).toEqual({ code: "verify_sample", params, enabled: true, disabledReason: null });
    await commit(root, "Remove the test command");
    await expectRejected("Board has no test command");
  });
});

test("a sample scene shows its AST source, all reasons, newest matching runs, and full failure message", async () => {
  await withRepository(async ({ root, board, store }) => {
    board.features[0].samples = [{
      ...bound, test: { file: testFile, name: testName, bodyHash: bodyHash(testFile, probe(1), testName) },
    }];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const prior = await commit(root, "Original test");
    const block = 'test("works", () => {\n    expect(1).toBe(2);\n  })';
    await write(root, testFile, probe(1).replace('test("works", () => expect(1).toBe(1))', block));
    await write(root, "src/probe.ts", "export {};");
    const head = await commit(root, "Test and implementation changes");
    const statePath = await boardStatePath(await openRepository(root));
    const failureMessage = "Expected: 2\nReceived: 1\n  at probe";
    const run = (id: number, commit: string, results: BoardRun["results"]): BoardRun => ({
      id: `run-${id}`, commit, startedAt: `2026-11-26T12:0${id}:00Z`, exitCode: 0, dirty: false, results,
    });
    const matching = Array.from({ length: 6 }, (_, index) => run(index, prior, [{
      file: testFile, name: testName, status: index === 0 ? "skipped" : "passed", durationMs: index + 0.5,
    }]));
    updateBoardState(statePath, state => {
      state.runs = [...matching.slice(0, 5), run(8, prior, [{ file: testFile, name: "unrelated", status: "passed" }]), {
        ...matching[5], dirty: true, dirtyFiles: [testFile],
      }];
    });
    const { request } = boardApi(store, root);
    const sample = async () => {
      const response = await request("/scene/samples/owned/bound");
      expect(response.status).toBe(200);
      return boardSampleSceneSchema.parse(await response.json());
    };
    const stale = await sample();
    expect(stale.source).toEqual({ code: "found", file: testFile, startLine: 3, endLine: 5, commit: head, text: block });
    expect(stale.status.code).toBe("stale");
    expect(stale.reasons).toEqual([
      { code: "test_changed_since_binding", text: "The test changed after it was bound." },
      { code: "test_changed_since_run", text: "The test changed after it ran." },
      { code: "feature_code_changed_since_run", text: "The feature code changed after the test ran." },
      { code: "run_had_uncommitted_changes", text: "The test run included uncommitted changes." },
    ]);
    expect(stale.history).toEqual(matching.slice(1).reverse().map(({ commit, startedAt, results }) => ({
      commit, startedAt, result: { code: "passed", text: "passed" }, durationMs: results[0].durationMs ?? null,
    })));
    expect(stale.failureMessage).toBeNull();
    expect(stale.intents).toContainEqual({
      code: "ask_agent", params: { anchor: { featureId: "owned", sampleId: "bound" } }, enabled: true, disabledReason: null,
    });

    updateBoardState(statePath, state => {
      state.runs.push({ ...run(9, head, [{ file: testFile, name: testName, status: "failed", message: failureMessage }]), exitCode: 1 });
    });
    const failed = await sample();
    expect(failed).toMatchObject({ status: { code: "failed" }, reasons: [], failureMessage });
    expect(failed.history[0]).toMatchObject({ commit: head, result: { code: "failed" }, durationMs: null });
    expect(failed.history).toHaveLength(5);

    await write(root, testFile, "// Uncommitted line\n" + probe(1));
    expect((await sample()).source).toEqual(stale.source);
    await rm(join(root, testFile));
    expect((await sample()).source).toEqual({ code: "not_found", text: "Source not found." });
    expect((await sample()).history).toEqual(failed.history);
  });
});

test("the sample scene treats traversal, escaped symlinks and missing sources as not found", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const outside = join(folder, "outside.test.ts");
    const secret = "outside-content-must-stay-private";
    await writeFile(outside, `test("works", () => { /* ${secret} */ });`);
    await symlink(outside, join(root, "link.test.ts"));
    board.features[0].samples = Object.entries({
      traversal: "../outside.test.ts", symlink: "link.test.ts", missing: "tests/missing.test.ts",
    }).map(([id, file]) => ({ ...bound, id, test: { file, name: testName } }));
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const head = await commit(root, "Unsafe and missing test bindings");
    updateBoardState(await boardStatePath(await openRepository(root)), state => {
      state.runs.push({
        id: "stored-run", startedAt: "2026-11-26T12:00:00Z", commit: head, exitCode: 0, dirty: false,
        results: board.features[0].samples.map(sample => ({ ...sample.test!, status: "passed" })),
      });
    });
    const { request } = boardApi(store, root);
    for (const sample of board.features[0].samples) {
      const response = await request(`/scene/samples/owned/${sample.id}`);
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(secret);
      expect(boardSampleSceneSchema.parse(JSON.parse(body)).source).toEqual({ code: "not_found", text: "Source not found." });
    }
    expect((await request()).status).toBe(400);
  });
});

test("board statuses distinguish clean passes, failures, stale test files, stale bodies and missing tests", async () => {
  await withRepository(async ({ root, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Add fixture board and probe");
    const api = boardApi(store, root);

    const before = await api.get();
    expect(before.features[0].samples[0].status).toBe("untested");
    expect(before.lastRun).toBeUndefined();

    const passed = await api.run();
    expect(passed).toMatchObject({ commit: initial, dirty: false, dirtyFiles: [], exitCode: 0 });
    let view = await api.get();
    expect(view.lastRun).toMatchObject({ id: passed.id, commit: initial, exitCode: 0, resultCount: passed.results.length });
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(view.features[0].samples[0]).toMatchObject({
      status: "passed_unfalsified", runCommit: initial, result: { file: testFile, name: testName, status: "passed" },
    });
    expect(view.features[1].status).toBe("untested");
    expect(view.features[1].samples.map(sample => sample.status))
      .toEqual(["untested", "passed_unfalsified", "untested", "untested"]);

    await write(root, testFile, probe(2));
    const broken = await commit(root, "Break the probe");
    const failed = await api.run();
    expect(failed).toMatchObject({ commit: broken, dirty: false, exitCode: 1 });
    view = await api.get();
    expect(view.lastRun).toMatchObject({ id: failed.id, commit: broken, exitCode: 1, resultCount: failed.results.length });
    expect(view.features[0].samples[0].status).toBe("failed");
    expect(view.features[1].status).toBe("failed");

    await write(root, "README.md", "Unrelated to the failing probe");
    const afterFailure = await commit(root, "Change an unrelated file after a failure");
    view = await api.get();
    expect(view.head).toBe(afterFailure);
    expect(view.features[0].samples[0]).toMatchObject({ status: "failed", runCommit: broken });
    expect(view.features[0].status).toBe("failed");

    await write(root, testFile, probe(1));
    await commit(root, "Restore the probe");
    await api.run();
    const commented = "// A comment outside the test body\n" + probe(1);
    await write(root, testFile, commented);
    await commit(root, "Touch only the test file without changing its body");
    expect(bodyHash(testFile, commented, testName)).toBe(bodyHash(testFile, probe(1), testName));
    view = await api.get();
    expect(view.features[0].samples[0].status).toBe("stale");
    expect(view.features[1].samples[0].status).toBe("untested");
    expect(view.features[1].status).toBe("stale");

    const clean = await api.run();
    expect(clean.dirty).toBe(false);
    expect(clean.dirtyFiles).toEqual([]);
    await write(root, testFile, probe(2));
    view = await api.get();
    expect(view.head).toBe(clean.commit);
    expect(view.features[0].samples[0].status).toBe("stale");

    await write(root, testFile, commented);
    await write(root, "scratch.txt", "dirty at launch");
    const dirtyUnrelated = await api.run();
    expect(dirtyUnrelated).toMatchObject({
      commit: clean.commit, dirty: true, dirtyFiles: ["scratch.txt"], exitCode: 0,
    });
    await rm(join(root, "scratch.txt"));
    view = await api.get();
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(view.features[1].samples[1].status).toBe("passed_unfalsified");
    expect(view.features[1].samples[3].status).toBe("untested");

    await write(root, "src/dirty.ts", "export const dirty = true;\n");
    const dirtyOwned = await api.run();
    expect(dirtyOwned).toMatchObject({
      commit: clean.commit, dirty: true, dirtyFiles: ["src/dirty.ts"], exitCode: 0,
    });
    await rm(join(root, "src/dirty.ts"));
    view = await api.get();
    expect(view.features[0].status).toBe("stale");
    expect(view.features[1].samples[1].status).toBe("passed_unfalsified");
    expect(view.features[1].samples[3].status).toBe("untested");

    const rerun = await api.run();
    expect(rerun.dirty).toBe(false);
    await write(root, "README.md", "Unrelated to the passing probe");
    const afterPass = await commit(root, "Change an unrelated file after a pass");
    view = await api.get();
    expect(view.head).toBe(afterPass);
    expect(view.features[0].samples[0]).toMatchObject({
      status: "passed_unfalsified", runCommit: rerun.commit,
    });
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(view.features[1].samples[3].status).toBe("untested");

    await write(root, "src/owned.ts", "export const feature = true;");
    await commit(root, "Change a feature path");
    view = await api.get();
    expect(view.features[0].samples[0].status).toBe("stale");
    expect(view.features[1].samples[1].status).toBe("passed_unfalsified");
  });
}, 30_000);

test.each([
  "test_changed_since_binding",
  "test_changed_since_run",
  "feature_code_changed_since_run",
  "run_had_uncommitted_changes",
] as const)("a Git fixture isolates the stale reason %s", async reason => {
  await withRepository(async ({ root, board, store }) => {
    if (reason === "test_changed_since_binding") {
      board.features[0].samples = [{
        ...bound, test: { file: testFile, name: testName, bodyHash: bodyHash(testFile, probe(2), testName) },
      }];
    }
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Record bound probe");
    const dirty = reason === "run_had_uncommitted_changes";
    updateBoardState(await boardStatePath(await openRepository(root)), state => {
      state.runs.push({
        id: "run", commit: initial, dirty, dirtyFiles: dirty ? [testFile] : [],
        startedAt: new Date().toISOString(), exitCode: 0,
        results: [{ file: testFile, name: testName, status: "passed" }],
      });
    });
    if (reason === "test_changed_since_run") {
      await write(root, testFile, probe(2));
      await commit(root, "Change the probe body after the run");
    }
    if (reason === "feature_code_changed_since_run") {
      await write(root, "src/owned.ts", "export const feature = true;");
      await commit(root, "Change the feature after the run");
    }
    expect((await boardApi(store, root).get()).features[0].samples[0]).toMatchObject({
      status: "stale", reasons: [reason],
    });
  });
});

const wrapperFile = "tests/wrapped.test.ts";
const wrapped = (body: string) => [
  'import { expect, test } from "bun:test";',
  'import { confinedTest } from "./helpers";',
  'const skipReason = process.env.YGG_CONFINED === "1" ? "nested sandbox" : undefined;',
  "function sandboxTest(name: string, run: () => Promise<void>, timeout: number) {",
  "  if (skipReason) test.skip(`${name} (${skipReason})`, run, timeout);",
  "  else test(name, run, timeout);",
  "}",
  "const liveTest = process.env.LIVE === \"1\" ? test : test.skip;",
  `sandboxTest("x", async () => { expect(${body}).toBe(1); }, 20_000);`,
  'confinedTest("imported", async () => {});',
  'liveTest("aliased", () => {});',
  "",
].join("\n");

test("tests declared through local, aliased and imported wrappers are found and hashed", () => {
  const source = wrapped("1");
  for (const name of ["x", "imported", "aliased"]) {
    expect(inspectTestBinding(wrapperFile, source, name)).toEqual({ verified: true, bodyHash: bodyHash(wrapperFile, source, name) });
    expect(bodyHash(wrapperFile, source, name)).toMatch(/^[0-9a-f]{12}$/);
  }
  expect(bodyHash(wrapperFile, wrapped("2 - 1"), "x")).not.toBe(bodyHash(wrapperFile, source, "x"));
  expect(bodyHash(wrapperFile, wrapped("2 - 1"), "imported")).toBe(bodyHash(wrapperFile, source, "imported"));
  // The wrapper's own forwarding calls are its definition, so the file stays completely parsed.
  expect([...testBodies(wrapperFile, source)!.keys()].map(key => JSON.parse(key)[0])).toEqual(["x", "imported", "aliased"]);
  // A helper ending in Test that is neither imported nor forwarding a name is not a test.
  expect(bodyHash("plain.test.ts", 'function makeTest(n: number) { return n; }\nmakeTest("y", () => {});', "y")).toBeUndefined();
});

test("a sample bound to a wrapped test turns stale when that test body changes", async () => {
  await withRepository(async ({ root, board, store }) => {
    const source = wrapped("1");
    await write(root, wrapperFile, source);
    const binding = inspectTestBinding(wrapperFile, source, "x");
    if ("suggestions" in binding) throw new Error("Expected the wrapped test to be found");
    expect(binding.bodyHash).toMatch(/^[0-9a-f]{12}$/);
    board.features[0].paths = ["src/owned.ts"];
    board.features[0].samples = [{ ...bound, test: { file: wrapperFile, name: "x", bodyHash: binding.bodyHash } }];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Bind a wrapped test");
    updateBoardState(await boardStatePath(await openRepository(root)), state => {
      state.runs.push({
        id: "run", commit: initial, dirty: false, dirtyFiles: [], startedAt: new Date().toISOString(), exitCode: 0,
        results: [{ file: wrapperFile, name: "x", status: "passed" }],
      });
    });
    expect((await boardApi(store, root).get()).features[0].samples[0]).toMatchObject({ status: "passed_unfalsified", reasons: [] });
    await write(root, wrapperFile, wrapped("2 - 1"));
    await commit(root, "Change the wrapped test body");
    expect((await boardApi(store, root).get()).features[0].samples[0]).toMatchObject({
      status: "stale", reasons: ["test_changed_since_binding", "test_changed_since_run"],
    });
  });
});

test("untested samples distinguish no binding, no run, absent results, and skipped results", async () => {
  await withRepository(async ({ root, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Record samples before the first run");
    const api = boardApi(store, root);
    expect((await api.get()).features[0].samples[0]).toMatchObject({ status: "untested", reasons: ["no_run_yet"] });
    expect((await api.get()).features[1].samples[0]).toMatchObject({ status: "untested", reasons: ["no_test_bound"] });

    await api.run();
    const samples = (await api.get()).features[1].samples;
    expect(samples.map(({ status, reasons }) => [status, reasons])).toEqual([
      ["untested", ["no_test_bound"]],
      ["passed_unfalsified", []],
      ["untested", ["not_in_last_run"]],
      ["untested", ["skipped"]],
    ]);
  });
});

test("coverage gap counts only unmapped tracked files and returns the first twenty paths", async () => {
  await withRepository(async ({ root, board, store }) => {
    board.coverageIgnore = [":(glob)generated/**/*.txt"];
    board.features[0].paths = ["tests", "src", ":(exclude)src/unowned.ts"];
    board.features[1].paths = ["src/unowned.ts"];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    for (const file of ["generated/nested/data.txt", "src/unowned.ts", "nested/bun.lockb", "package-lock.json", "bun.lock"]) {
      await write(root, file, "fixture");
    }
    await write(root, "README.md", "Unmapped");
    await commit(root, "Track coverage fixture");
    await write(root, "untracked.txt", "Outside the index");
    const api = boardApi(store, root);
    expect((await api.get()).coverageGap).toEqual({ count: 1, paths: ["README.md"] });

    for (let index = 0; index <= 60; index++) {
      await write(root, `unmapped/file-${String(index).padStart(2, "0")}.txt`, "Unmapped");
    }
    await gitLine(root, "add", "unmapped");
    const gap = (await api.get()).coverageGap;
    expect(gap.count).toBe(62);
    expect(gap.paths).toEqual([
      "README.md",
      ...Array.from({ length: 49 }, (_, index) => `unmapped/file-${String(index).padStart(2, "0")}.txt`),
    ]);
  });
});

test("marking seen records sample statuses and reports changes even at the same commit", async () => {
  await withRepository(async ({ root, board, store }) => {
    board.features[1].samples = [{ ...bound, test: { file: testFile, name: "absent" } }];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Track samples with the same ID on two features");
    const api = boardApi(store, root);
    const statePath = await boardStatePath(await openRepository(root));
    const run = await api.run();
    updateBoardState(statePath, state => {
      state.lastSeen = { eventSeq: 1, commit: initial, ts: new Date().toISOString() };
    });
    expect((await api.get()).sinceLastSeen?.sampleStatusChanges).toBeUndefined();
    expect((await api.seen(2, initial)).status).toBe(204);
    expect(readBoardState(statePath).lastSeen?.sampleStatuses).toEqual([
      { featureId: "owned", sampleId: "bound", status: "passed_unfalsified" },
      { featureId: "mixed", sampleId: "bound", status: "untested" },
    ]);

    updateBoardState(statePath, state => {
      state.runs.push({
        ...run, id: "failed", exitCode: 1,
        results: [{ file: testFile, name: testName, status: "failed" }],
      });
    });
    expect((await api.get()).sinceLastSeen).toEqual({
      commits: [],
      changedFeatureIds: [],
      sampleStatusChanges: [{ featureId: "owned", sampleId: "bound", before: "passed_unfalsified", now: "failed" }],
    });
    expect((await api.seen(3, initial)).status).toBe(204);
    expect((await api.get()).sinceLastSeen?.sampleStatusChanges).toBeUndefined();
  });
});

test("a Vitest report's parameterized tests match their template, with the suites only in the case's name", async () => {
  const file = "src/streak.test.ts";
  const source = `import { describe, expect, it } from "vitest";
describe("streak", () => {
  it.each([["none", 0], ["one", 1]])("%s", () => { expect(1).toBe(1); });
  describe("dates", () => { it("adds", () => { expect(1).toBe(1); }); });
});
`;
  const results = parseJUnit(`<?xml version="1.0" encoding="UTF-8" ?>
    <testsuites name="vitest tests" tests="3" failures="0" errors="0" time="0.1">
      <testsuite name="${file}" timestamp="2027-01-01T00:00:00.000Z" hostname="local" tests="3" failures="0" errors="0" skipped="0" time="0.01">
        <testcase classname="${file}" name="streak &gt; none" time="0.001"></testcase>
        <testcase classname="${file}" name="streak &gt; one" time="0.001"></testcase>
        <testcase classname="${file}" name="streak &gt; dates &gt; adds" time="0.001"></testcase>
      </testsuite>
    </testsuites>`, "/fixture");
  const matches = await boundTestMatcher({ file, name: "streak > %s" }, async () => source);
  expect(results.filter(result => matches!(result)).map(({ name }) => name)).toEqual(["streak > none", "streak > one"]);
});

test("JUnit parses nested suites, inherited and overriding file attributes, and classname fallback", () => {
  const root = "/fixture";
  const results = parseJUnit(`<?xml version="1.0"?>
    <testsuites>
      <testsuite name="tests/a.test.ts" file="tests/a.test.ts">
        <testsuite name="Outer">
          <testsuite name="Inner">
            <testcase name="passes &amp; returns" classname="Inner &gt; Outer" time="0.01"/>
            <testcase name="fails" file="/fixture/tests/b.test.ts">
              <failure message="Expected &lt;2&gt;"/>
            </testcase>
            <testcase name="skips"><skipped /></testcase>
            <testcase name="errors"><error><![CDATA[runner error]]></error></testcase>
            <testcase name="other repo" file="/elsewhere/b.test.ts"/>
          </testsuite>
        </testsuite>
      </testsuite>
      <testsuite name="Flat"><testcase name="class file" classname="tests/c.test.ts"/></testsuite>
    </testsuites>`, root);
  expect(results).toEqual([
    { file: "tests/a.test.ts", name: "Outer > Inner > passes & returns", status: "passed", durationMs: 10 },
    { file: "tests/b.test.ts", name: "Outer > Inner > fails", status: "failed", failureKind: "assertion", message: "Expected <2>" },
    { file: "tests/a.test.ts", name: "Outer > Inner > skips", status: "skipped" },
    { file: "tests/a.test.ts", name: "Outer > Inner > errors", status: "failed", failureKind: "error", message: "runner error" },
    { file: "tests/c.test.ts", name: "Flat > class file", status: "passed" },
  ]);
  expect(() => parseJUnit("<testsuite><testcase></testsuite>", root)).toThrow();
});

test("manual Board runs retain assertion and error kinds in state.json", async () => {
  await withRepository(async ({ root, board, store }) => {
    const report = `<testsuite file="${testFile}"><testcase name="assertion"><failure/></testcase><testcase name="error"><error/></testcase></testsuite>`;
    await write(root, ".yggdrasill/board.json", JSON.stringify({
      ...board, testCommand: `printf '%s' '${report}' > "$YGG_JUNIT_PATH"; exit 1`,
    }));
    await commit(root, "Configure a fixture JUnit report");
    const run = await boardApi(store, root).run();
    const statePath = await boardStatePath(await openRepository(root));
    expect(readBoardState(statePath).runs).toEqual([run]);
    expect(run.results).toEqual([
      { file: testFile, name: "assertion", status: "failed", failureKind: "assertion" },
      { file: testFile, name: "error", status: "failed", failureKind: "error" },
    ]);
  });
});

test("JS and TS body hashes use the balanced call and handle comments and delimiters inside literals", () => {
  const source = 'const before = 1;\nit("x", () => { /* ) */ return `)${foo(/\\)/)}`; });';
  expect(bodyHash("probe.ts", source, "suite > x")).toMatch(/^[0-9a-f]{12}$/);
  expect(bodyHash("probe.js", source, "x")).toBe(bodyHash("probe.ts", source, "suite > x"));
  expect(bodyHash("probe.ts", source.replace("before = 1", "before = 2"), "x"))
    .toBe(bodyHash("probe.ts", source, "x"));
  expect(bodyHash("probe.ts", source.replace("foo(", "bar("), "x"))
    .not.toBe(bodyHash("probe.ts", source, "x"));
  expect(bodyHash("probe.ts", source, "missing")).toBeUndefined();
});

test("board since last seen lists later commits and maps Git pathspecs and unlinked files", async () => {
  await withRepository(async ({ root, board, store }) => {
    board.features[0].paths = [":(glob)src/**/*.ts", ":(exclude)src/ignored.ts"];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    await write(root, "README.md", "Already seen");
    const initial = await commit(root, "Initial board");
    const api = boardApi(store, root);
    expect(await api.get()).toMatchObject({
      sinceLastSeen: null, unlinked: { files: [], commits: [] },
    });
    expect((await api.seen(3, "HEAD")).status).toBe(400);
    expect((await api.seen(3, initial)).status).toBe(204);
    expect((await api.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });

    await write(root, "src/nested/owned.ts", "export const feature = true;");
    await write(root, "src/ignored.ts", "export const ignored = true;");
    const mixed = await commit(root, "Change a mapped and an excluded path");
    await write(root, "notes.txt", "Unlinked");
    const unmatched = await commit(root, "Add a standalone note");

    const view = await api.get();
    expect(view.sinceLastSeen).toEqual({
      commits: [
        { sha: unmatched, subject: "Add a standalone note", files: ["notes.txt"] },
        { sha: mixed, subject: "Change a mapped and an excluded path", files: ["src/ignored.ts", "src/nested/owned.ts"] },
      ],
      changedFeatureIds: ["owned"],
    });
    expect(view.features.map(feature => feature.changedSinceSeen)).toEqual([true, false]);
    expect(view.unlinked).toEqual({ files: ["notes.txt", "src/ignored.ts"], commits: [unmatched, mixed] });
    expect((await api.seen(9, unmatched)).status).toBe(204);
    expect((await api.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });
  });
});

test("board rejects traversal, absolute paths, and test symlinks outside the repository", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const outside = join(folder, "outside.test.ts");
    await writeFile(outside, probe(1));
    await symlink(outside, join(root, "alias.test.ts"));
    const api = boardApi(store, root);
    for (const file of ["../outside.test.ts", outside, join(root, testFile), "alias.test.ts"]) {
      const features = [{ ...board.features[0], samples: [{ ...bound, test: { file, name: testName } }] }];
      await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, features }));
      const response = await api.request();
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining("repository") });
    }
    await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, junitPath: "../report.xml" }));
    expect((await api.request("/test-run", { method: "POST" })).status).toBe(400);
  });
});

test("linked Git worktrees read and update the main worktree's state.json", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Add board for linked worktree");
    const main = boardApi(store, root);
    const run = await main.run();

    const linkedRoot = join(folder, "linked");
    await gitLine(root, "worktree", "add", "--quiet", "--detach", linkedRoot);
    const linked = boardApi(store, linkedRoot);
    const primaryState = await boardStatePath(await openRepository(root));
    const linkedState = await boardStatePath(await openRepository(linkedRoot));
    expect(linkedState).toBe(join(root, ".git", "yggdrasill", "state.json"));
    expect(linkedState).toBe(primaryState);
    expect((await linked.get()).lastRun?.id).toBe(run.id);
    expect((await linked.get()).features[0].status).toBe("passed_unfalsified");
    expect((await linked.seen(12, initial)).status).toBe(204);
    const state = boardStateSchema.parse(JSON.parse(await readFile(primaryState, "utf8")));
    expect(state.runs).toEqual([run]);
    expect(state.lastSeen).toMatchObject({ eventSeq: 12, commit: initial });
    expect((await main.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });
  });
});

test("board test runs record timeouts with exitCode null and timedOut, refuse prior reports, and record missing JUnit errors", async () => {
  await withRepository(async ({ root, board }) => {
    await write(root, "report.xml", '<testsuite><testcase file="tests/probe.test.ts" name="old"/></testsuite>');
    await write(root, ".yggdrasill/board.json", JSON.stringify({
      ...board, junitPath: "report.xml", testCommand: "bun -e 'await Bun.sleep(10000)'",
    }));
    await commit(root, "Add an old report");
    const repo = await openRepository(root);
    const config = await loadBoard(root);
    const timedOut = await runBoardTests(repo, config, 100);
    expect(timedOut).toMatchObject({ exitCode: null, timedOut: true, results: [] });

    const missingReport = await runBoardTests(repo, { ...config, testCommand: "true" });
    expect(missingReport).toMatchObject({
      exitCode: 0,
      results: [],
      error: expect.stringContaining("JUnit"),
    });
    expect(readBoardState(await boardStatePath(repo)).runs).toEqual([timedOut, missingReport]);
  });
});

test("board testCwd runs tests in subdirectory, preserves absolute YGG_JUNIT_PATH, and resolves cwd-relative JUnit files", async () => {
  await withRepository(async ({ root, store }) => {
    const pkgTest = "pkg/test/a.test.ts";
    const otherTest = "other/test/a.test.ts";
    await write(root, pkgTest, `import { describe, expect, test } from "bun:test";
describe("Pkg", () => {
  test("passes", () => expect(1).toBe(1));
  test("fails", () => expect(1).toBe(2));
});\n`);
    await write(root, otherTest, `import { describe, expect, test } from "bun:test";
describe("Pkg", () => {
  test("passes", () => expect(1).toBe(1));
});\n`);
    const subBoard: Board = {
      version: 1,
      rev: 1,
      testCwd: "pkg",
      testCommand: 'case "$YGG_JUNIT_PATH" in /*) ;; *) exit 99;; esac; bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"',
      features: [
        {
          id: "pkg-feat",
          title: "Pkg",
          slot: { row: 0, col: 0 },
          paths: ["pkg"],
          behaviours: [],
          samples: [
            { id: "pkg-pass", text: "Pkg passes", layer: "fact", test: { file: pkgTest, name: "Pkg > passes" } },
            { id: "pkg-fail", text: "Pkg fails", layer: "fact", test: { file: pkgTest, name: "Pkg > fails" } },
          ],
        },
        {
          id: "other-feat",
          title: "Other",
          slot: { row: 0, col: 1 },
          paths: ["other"],
          behaviours: [],
          samples: [
            { id: "other-pass", text: "Other passes", layer: "fact", test: { file: otherTest, name: "Pkg > passes" } },
          ],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(subBoard));
    const head = await commit(root, "Add subdirectory package tests");
    const api = boardApi(store, root);

    const run = await api.run();
    expect(run.commit).toBe(head);
    expect(run.dirty).toBe(false);
    expect(run.exitCode).toBe(1);
    expect(run.results).toHaveLength(2);
    expect(run.results.map(r => r.file)).toEqual([pkgTest, pkgTest]);
    expect(run.results.map(r => r.status)).toEqual(["passed", "failed"]);

    const view = await api.get();
    expect(view.lastRun).toMatchObject({ id: run.id, commit: head, exitCode: 1, resultCount: 2 });
    expect(view.features[0].samples.map(s => s.status)).toEqual(["passed_unfalsified", "failed"]);
    expect(view.features[0].status).toBe("failed");
    expect(view.features[1].samples[0].status).toBe("untested");
  });
});

test.skipIf(!node)("a manual run of Node's own test runner colors linked samples", async () => {
  await withRepository(async ({ root, board, store }) => {
    const file = "pkg/test/sum.test.mjs";
    await write(root, "pkg/sum.mjs", "export const sum = (a, b) => a + b;\n");
    await write(root, file, `import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { sum } from "../sum.mjs";
test("adds", () => assert.equal(sum(1, 2), 3));
describe("sum", () => describe("of zero", () => it("is zero", () => assert.equal(sum(0, 0), 0))));
test("table", async t => { await t.test("negative", () => assert.equal(sum(-1, -2), -3)); });
test("repeated", () => {});
`);
    await write(root, "pkg/test/more.test.mjs", 'import { test } from "node:test";\ntest("repeated", () => {});\n');
    const names = ["adds", "sum > of zero > is zero", "table > negative", "repeated"];
    board.testCwd = "pkg";
    board.testCommand = nodeTestCommand();
    board.features = [{ ...board.features[0], paths: ["pkg"], samples: names.map(name => ({ ...bound, id: name, test: { file, name } })) }];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    await commit(root, "Add a Node package");
    const api = boardApi(store, root);
    const statuses = async () => (await api.get()).features[0].samples.map(sample => sample.status);

    const passing = await api.run();
    expect(passing).toMatchObject({ exitCode: 0 });
    expect(passing).not.toHaveProperty("reportProblem");
    expect((await statuses()).slice(0, 3)).toEqual(["passed_unfalsified", "passed_unfalsified", "passed_unfalsified"]);
    expect((await statuses())[3]).toBe("passed_unfalsified");
    expect((await api.get()).lastRun?.resultCount).toBe(5);

    await write(root, "pkg/sum.mjs", "export const sum = (a, b) => a - b;\n");
    await commit(root, "Break the sum");
    expect(await api.run()).toMatchObject({ exitCode: 1 });
    const broken = await api.get();
    expect(broken.features[0].samples.map(sample => sample.status)).toEqual(["failed", "passed_unfalsified", "failed", "passed_unfalsified"]);
    expect(broken.features[0].samples[0].result).toMatchObject({ failureKind: "assertion" });

    await write(root, "pkg/test/more.test.mjs", 'import { test } from "node:test";\ntest("repeated", () => { throw new Error("no"); });\n');
    await commit(root, "Break one of the repeated tests");
    const { unlocatedResults } = await api.run();
    const mixed = await api.get();
    expect(mixed.lastRun?.resultCount).toBe(5);
    // From 24.12 on Node says which file a repeated name is in.
    if (unlocatedResults) {
      expect(mixed.features[0].samples[3]).toMatchObject({ status: "untested", reasons: ["result_not_located"] });
      expect(mixed.lastRun?.reportProblem?.kind).toBe("unlocated");
      expect(mixed.lastRun?.reportProblem?.text).toContain(`"repeated" (pkg/test/more.test.mjs, ${file}), 1 of 2 failed`);
    } else {
      expect(mixed.features[0].samples[3].status).toBe("passed_unfalsified");
      expect(mixed.lastRun).not.toHaveProperty("reportProblem");
    }
  });
}, 30_000);

test("JUnit ingestion falls back to unique suffix match against sample files and leaves ambiguous matches unresolved", async () => {
  await withRepository(async ({ root, store }) => {
    const uniqueFile = "mcp/test/unique.test.ts";
    const foobarFile = "mcp/test/foobar.test.ts";
    const sharedA = "pkg-a/test/shared.test.ts";
    const sharedB = "pkg-b/test/shared.test.ts";
    await write(root, uniqueFile, 'import { test } from "bun:test";\ntest("u1", () => {});\n');
    await write(root, foobarFile, 'import { test } from "bun:test";\ntest("fb", () => {});\n');
    await write(root, sharedA, 'import { test } from "bun:test";\ntest("s", () => {});\n');
    await write(root, sharedB, 'import { test } from "bun:test";\ntest("s", () => {});\n');

    const direct = parseJUnit(`<?xml version="1.0"?>
      <testsuites>
        <testsuite name="test/unique.test.ts" file="test/unique.test.ts">
          <testcase name="u1"/>
          <testcase name="u2"/>
        </testsuite>
        <testsuite name="test/shared.test.ts" file="test/shared.test.ts">
          <testcase name="s"/>
        </testsuite>
        <testsuite name="bar.test.ts" file="bar.test.ts">
          <testcase name="segment check"/>
        </testsuite>
        <testsuite name="escape" file="../mcp/test/unique.test.ts">
          <testcase name="outside"/>
        </testsuite>
      </testsuites>`, root, {
      sampleFiles: [uniqueFile, uniqueFile, foobarFile, sharedA, sharedB],
    });
    expect(direct).toEqual([
      { file: uniqueFile, name: "u1", status: "passed" },
      { file: uniqueFile, name: "u2", status: "passed" },
      { file: "test/shared.test.ts", name: "s", status: "passed" },
      { file: "bar.test.ts", name: "segment check", status: "passed" },
    ]);

    const suffixXml = [
      '<?xml version="1.0"?>',
      "<testsuites>",
      '  <testsuite name="test/unique.test.ts" file="test/unique.test.ts"><testcase name="u1"/></testsuite>',
      '  <testsuite name="test/shared.test.ts" file="test/shared.test.ts"><testcase name="s"/></testsuite>',
      '  <testsuite name="bar.test.ts" file="bar.test.ts"><testcase name="fb"/></testsuite>',
      "</testsuites>",
    ].join("");
    const suffixBoard: Board = {
      version: 1,
      rev: 1,
      testCommand: `printf '%s' ${JSON.stringify(suffixXml)} > "$YGG_JUNIT_PATH"`,
      features: [
        {
          id: "f-unique",
          title: "Unique",
          slot: { row: 0, col: 0 },
          paths: ["mcp"],
          behaviours: [],
          samples: [
            { id: "s-u", text: "Unique match", layer: "fact", test: { file: uniqueFile, name: "u1" } },
            { id: "s-fb", text: "Segment boundary", layer: "fact", test: { file: foobarFile, name: "fb" } },
          ],
        },
        {
          id: "f-shared",
          title: "Shared",
          slot: { row: 0, col: 1 },
          paths: ["pkg-a", "pkg-b"],
          behaviours: [],
          samples: [
            { id: "s-a", text: "Shared A", layer: "fact", test: { file: sharedA, name: "s" } },
            { id: "s-b", text: "Shared B", layer: "fact", test: { file: sharedB, name: "s" } },
          ],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(suffixBoard));
    await commit(root, "Add suffix fallback board");
    const api = boardApi(store, root);
    const run = await api.run();
    expect(run.exitCode).toBe(0);
    const view = await api.get();
    expect(view.features[0].samples.map(s => s.status)).toEqual(["passed_unfalsified", "untested"]);
    expect(view.features[1].samples.map(s => s.status)).toEqual(["untested", "untested"]);
    expect(view.features[1].unboundTests).toContainEqual({ file: "test/shared.test.ts", name: "s" });
  });
});

test("board rejects invalid testCwd values (traversal, nonexistent, file, absolute, outside symlink)", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const outsideDir = join(folder, "outside-dir");
    await mkdir(outsideDir);
    await symlink(outsideDir, join(root, "dir-link"));
    const api = boardApi(store, root);

    for (const invalidCwd of ["../x", "nonexistent", testFile, join(root, "tests"), "dir-link", "  "]) {
      await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, testCwd: invalidCwd }));
      expect((await api.request()).status).toBe(400);
      expect((await api.request("/test-run", { method: "POST" })).status).toBe(400);
    }

    const repo = await openRepository(root);
    await expect(runBoardTests(repo, { ...board, testCwd: "../x" })).rejects.toMatchObject({ status: 400 });
    await expect(runBoardTests(repo, { ...board, testCwd: "nonexistent" })).rejects.toMatchObject({ status: 400 });

    for (const invalidTimeout of [9, 3601, 10.5]) {
      await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, testTimeoutSec: invalidTimeout }));
      expect((await api.request()).status).toBe(400);
      expect((await api.request("/test-run", { method: "POST" })).status).toBe(400);
      await expect(runBoardTests(repo, { ...board, testTimeoutSec: invalidTimeout })).rejects.toMatchObject({ status: 400 });
    }
  });
});

function passingTestSource(suite: string, name: string): string {
  return `import { describe, expect, test } from "bun:test";
describe(${JSON.stringify(suite)}, () => {
  test(${JSON.stringify(name)}, () => expect(1).toBe(1));
});\n`;
}

test("parsePorcelainDirtyFiles extracts repo-relative files, handles renames and spaces, and excludes .yggdrasill/", () => {
  expect(parsePorcelainDirtyFiles("")).toEqual([]);
  expect(parsePorcelainDirtyFiles(
    "?? .yggdrasill/\0?? .yggdrasill/board.json\0 M .yggdrasill/board.json\0?? .yggdrasill/nested/file.json\0",
  )).toEqual([]);
  expect(parsePorcelainDirtyFiles(
    [
      "?? .yggdrasill/board.json",
      "?? .yggdrasill-notes.txt",
      " M src/a.ts",
      "?? untracked dir/nested file.ts",
      "A   leading-space.ts",
      "R  new/moved.ts",
      "old/orig.ts",
      "C  copy/dup.ts",
      "src/template.ts",
      "R  src/exported.json",
      ".yggdrasill/internal.json",
      "?? trailing/",
      "",
    ].join("\0"),
  )).toEqual([
    " leading-space.ts",
    ".yggdrasill-notes.txt",
    "copy/dup.ts",
    "new/moved.ts",
    "old/orig.ts",
    "src/a.ts",
    "src/exported.json",
    "src/template.ts",
    "trailing",
    "untracked dir/nested file.ts",
  ]);
});

test("untracked .yggdrasill/board.json alone leaves passing samples passed_unfalsified even with root pathspecs", async () => {
  await withRepository(async ({ root, store }) => {
    await write(root, "src/a/mod.ts", "export const a = 1;\n");
    await write(root, "src/b/mod.ts", "export const b = 1;\n");
    await write(root, "tests/a.test.ts", passingTestSource("A", "passes"));
    await write(root, "tests/b.test.ts", passingTestSource("B", "passes"));
    await write(root, "tests/root.test.ts", passingTestSource("Root", "passes"));
    const head = await commit(root, "Commit code and tests before drafting board");

    const draftedBoard: Board = {
      version: 1,
      rev: 1,
      testCommand,
      features: [
        {
          id: "a",
          title: "Feature A",
          slot: { row: 0, col: 0 },
          paths: ["src/a"],
          behaviours: [],
          samples: [{ id: "sa", text: "A passes", layer: "fact", test: { file: "tests/a.test.ts", name: "A > passes" } }],
        },
        {
          id: "b",
          title: "Feature B",
          slot: { row: 0, col: 1 },
          paths: ["src/b"],
          behaviours: [],
          samples: [{ id: "sb", text: "B passes", layer: "fact", test: { file: "tests/b.test.ts", name: "B > passes" } }],
        },
        {
          id: "root-feat",
          title: "Repo Root",
          slot: { row: 0, col: 2 },
          paths: ["."],
          behaviours: [],
          samples: [{ id: "sr", text: "Root passes", layer: "fact", test: { file: "tests/root.test.ts", name: "Root > passes" } }],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(draftedBoard));
    await write(root, ".yggdrasill/extra.json", "{}\n");

    const api = boardApi(store, root);
    const run = await api.run();
    expect(run).toMatchObject({ commit: head, dirty: false, dirtyFiles: [], exitCode: 0 });

    const view = await api.get();
    expect(view.features.map(f => f.status)).toEqual(["passed_unfalsified", "passed_unfalsified", "passed_unfalsified"]);
    expect(view.features.flatMap(f => f.samples.map(s => s.status))).toEqual([
      "passed_unfalsified", "passed_unfalsified", "passed_unfalsified",
    ]);
  });
});

test("dirtyFiles scopes staleness per feature for tracked edits, nested untracked files, exclusions, and renames", async () => {
  await withRepository(async ({ root, store }) => {
    await write(root, "src/a/mod.ts", "export const a = 1;\n");
    await write(root, "src/a/ignored.ts", "export const ignored = 1;\n");
    await write(root, "src/b/mod.ts", "export const b = 1;\n");
    await write(root, "tests/a.test.ts", passingTestSource("A", "passes"));
    await write(root, "tests/b.test.ts", passingTestSource("B", "passes"));
    const head = await commit(root, "Commit features A and B");

    const scopedBoard: Board = {
      version: 1,
      rev: 1,
      testCommand,
      features: [
        {
          id: "a",
          title: "Feature A",
          slot: { row: 0, col: 0 },
          paths: [":(glob)src/a/**/*.ts", ":(exclude)src/a/ignored.ts"],
          behaviours: [],
          samples: [{ id: "sa", text: "A passes", layer: "fact", test: { file: "tests/a.test.ts", name: "A > passes" } }],
        },
        {
          id: "b",
          title: "Feature B",
          slot: { row: 0, col: 1 },
          paths: ["src/b"],
          behaviours: [],
          samples: [{ id: "sb", text: "B passes", layer: "fact", test: { file: "tests/b.test.ts", name: "B > passes" } }],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(scopedBoard));
    const api = boardApi(store, root);

    await write(root, "src/a/mod.ts", "export const a = 2;\n");
    const trackedEdit = await api.run();
    expect(trackedEdit).toMatchObject({ commit: head, dirty: true, dirtyFiles: ["src/a/mod.ts"], exitCode: 0 });
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "passed_unfalsified"]);

    await gitLine(root, "checkout", "--", "src/a/mod.ts");
    await write(root, "src/a/nested/new.ts", "export const nested = true;\n");
    const nestedUntracked = await api.run();
    expect(nestedUntracked).toMatchObject({ commit: head, dirty: true, dirtyFiles: ["src/a/nested/new.ts"], exitCode: 0 });
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "passed_unfalsified"]);

    await rm(join(root, "src/a/nested/new.ts"));
    await write(root, "src/a/ignored.ts", "export const ignored = 2;\n");
    const excludedEdit = await api.run();
    expect(excludedEdit).toMatchObject({ commit: head, dirty: true, dirtyFiles: ["src/a/ignored.ts"], exitCode: 0 });
    expect((await api.get()).features.map(f => f.status)).toEqual(["passed_unfalsified", "passed_unfalsified"]);

    await gitLine(root, "checkout", "--", "src/a/ignored.ts");
    await mkdir(join(root, "notes"), { recursive: true });
    await gitLine(root, "mv", "src/a/mod.ts", "notes/moved.ts");
    const stagedRename = await api.run();
    expect(stagedRename).toMatchObject({
      commit: head, dirty: true, dirtyFiles: ["notes/moved.ts", "src/a/mod.ts"], exitCode: 0,
    });
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "passed_unfalsified"]);
  });
});

test("uncommitted edit to a sample test file stales only that sample, leaving sibling samples and other features passed_unfalsified", async () => {
  await withRepository(async ({ root, store }) => {
    const a1Source = passingTestSource("A1", "passes");
    await write(root, "src/a/mod.ts", "export const a = 1;\n");
    await write(root, "src/b/mod.ts", "export const b = 1;\n");
    await write(root, "tests/a1.test.ts", a1Source);
    await write(root, "tests/a2.test.ts", passingTestSource("A2", "passes"));
    await write(root, "tests/b.test.ts", passingTestSource("B", "passes"));
    const head = await commit(root, "Commit two samples for A and one for B");

    const sampleBoard: Board = {
      version: 1,
      rev: 1,
      testCommand,
      features: [
        {
          id: "a",
          title: "Feature A",
          slot: { row: 0, col: 0 },
          paths: ["src/a"],
          behaviours: [],
          samples: [
            { id: "a1", text: "A1 passes", layer: "fact", test: { file: "tests/a1.test.ts", name: "A1 > passes" } },
            { id: "a2", text: "A2 passes", layer: "fact", test: { file: "tests/a2.test.ts", name: "A2 > passes" } },
          ],
        },
        {
          id: "b",
          title: "Feature B",
          slot: { row: 0, col: 1 },
          paths: ["src/b"],
          behaviours: [],
          samples: [
            { id: "b1", text: "B passes", layer: "fact", test: { file: "tests/b.test.ts", name: "B > passes" } },
          ],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(sampleBoard));

    const commentedA1 = "// dirty comment outside test body\n" + a1Source;
    expect(bodyHash("tests/a1.test.ts", commentedA1, "A1 > passes"))
      .toBe(bodyHash("tests/a1.test.ts", a1Source, "A1 > passes"));
    await write(root, "tests/a1.test.ts", commentedA1);

    const api = boardApi(store, root);
    const run = await api.run();
    expect(run).toMatchObject({ commit: head, dirty: true, dirtyFiles: ["tests/a1.test.ts"], exitCode: 0 });

    const view = await api.get();
    expect(view.features[0].samples.map(s => s.status)).toEqual(["stale", "passed_unfalsified"]);
    expect(view.features[0].status).toBe("stale");
    expect(view.features[1].samples.map(s => s.status)).toEqual(["passed_unfalsified"]);
    expect(view.features[1].status).toBe("passed_unfalsified");
  });
});

test("legacy dirty runs without dirtyFiles stay stale everywhere, partial dirty runs carry over clean features, and mid-run HEAD moves stale everywhere", async () => {
  await withRepository(async ({ root, store }) => {
    await write(root, "src/a/mod.ts", "export const a = 1;\n");
    await write(root, "src/b/mod.ts", "export const b = 1;\n");
    await write(root, "tests/a.test.ts", passingTestSource("A", "passes"));
    await write(root, "tests/b.test.ts", passingTestSource("B", "passes"));
    const legacyBoard: Board = {
      version: 1,
      rev: 1,
      testCommand,
      features: [
        {
          id: "a",
          title: "Feature A",
          slot: { row: 0, col: 0 },
          paths: ["src/a"],
          behaviours: [],
          samples: [{ id: "sa", text: "A passes", layer: "fact", test: { file: "tests/a.test.ts", name: "A > passes" } }],
        },
        {
          id: "b",
          title: "Feature B",
          slot: { row: 0, col: 1 },
          paths: ["src/b"],
          behaviours: [],
          samples: [{ id: "sb", text: "B passes", layer: "fact", test: { file: "tests/b.test.ts", name: "B > passes" } }],
        },
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(legacyBoard));
    await commit(root, "Commit features A, B, and board");

    const api = boardApi(store, root);
    const repo = await openRepository(root);
    const statePath = await boardStatePath(repo);
    const baseline = await api.run();

    updateBoardState(statePath, state => {
      state.runs.push({ ...baseline, id: "legacy-dirty", dirty: true, dirtyFiles: undefined });
    });
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "stale"]);

    updateBoardState(statePath, state => {
      state.runs.push({ ...baseline, id: "legacy-clean", dirty: false, dirtyFiles: undefined });
    });
    expect((await api.get()).features.map(f => f.status)).toEqual(["passed_unfalsified", "passed_unfalsified"]);

    await write(root, "src/a/mod.ts", "export const a = 2;\n");
    const partialDirty = await api.run();
    expect(partialDirty).toMatchObject({ dirty: true, dirtyFiles: ["src/a/mod.ts"], exitCode: 0 });
    await gitLine(root, "checkout", "--", "src/a/mod.ts");
    await write(root, "README.md", "Unrelated commit after partial dirty run\n");
    await commit(root, "Unrelated commit");
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "passed_unfalsified"]);

    const headMovingBoard: Board = {
      ...legacyBoard,
      rev: 2,
      testCommand: `${testCommand} && printf 'mid-run\\n' > notes.txt && git add notes.txt && git -c core.hooksPath=/dev/null commit --quiet --no-gpg-sign -m "Mid-run commit"`,
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(headMovingBoard));
    await commit(root, "Configure mid-run HEAD move");

    const headMoved = await api.run();
    expect(headMoved.dirty).toBe(true);
    expect(headMoved.dirtyFiles).toBeUndefined();
    expect((await api.get()).features.map(f => f.status)).toEqual(["stale", "stale"]);
  });
});

test("Board checks classify report problems independently of exit code and expose runner health", async () => {
  await withRepository(async ({ root, board }) => {
    await commit(root, "Tests");
    const repo = await openRepository(root);
    const scene = async (run?: BoardRun, hasTestCommand = true) =>
      compileBoardScene(await createBoardView(root, board, { runs: run ? [run] : [] }, new Map()), { hasTestCommand });
    expect((await scene(undefined, false)).hud.checkHealth?.state).toBe("not_set_up");
    for (const [kind, xml] of [
      ["missing", undefined], ["empty", ""], ["empty", "<testsuite/>"], ["invalid", "<bad>"],
      ["unmatched", '<testsuite><testcase file="other.ts" name="other"/></testsuite>'],
    ]) {
      const testCommand = xml === undefined ? "true" : `printf '%s' '${xml}' > "$YGG_JUNIT_PATH"`;
      const run = await runBoardTests(repo, { ...board, testCommand });
      expect(run).toMatchObject({ exitCode: 0, reportProblem: { kind } });
      expect((await scene(run)).hud.checkHealth).toEqual({ state: "report_problem", ...run.reportProblem! });
    }
    const broken = await runBoardTests(repo, { ...board, testCommand: "exit 7" });
    expect(broken).toMatchObject({ exitCode: 7, reportProblem: { kind: "missing" } });
    expect((await scene(broken)).hud.checkHealth?.state).toBe("runner_error");
  });
});

test("only unique path ownership makes an unbound HEAD failure red without samples", async () => {
  await withRepository(async ({ root, board }) => {
    const head = await commit(root, "Tests");
    board.features = ["one", "two"].map(id => ({ id, title: id, paths: [id, "shared"], behaviours: [], samples: [] }));
    const run: BoardRun = { id: "run", commit: head, startedAt: "today", dirty: false, exitCode: 1,
      results: ["one/fail.ts", "shared/fail.ts"].map(file => ({ file, name: "bad", status: "failed" })) };
    const facts = await createBoardView(root, board, { runs: [run] }, new Map());
    const scene = compileBoardScene(facts, { m8: { revision: 1, workItems: [], cards: [], includeWorkStatus: true } });
    expect(scene.map.features.map(f => f.status.code)).toEqual(["failed", "untested"]);
    expect(scene.rail.features[0].unboundTests).toHaveLength(2);
    expect(scene.rail.features[1].primaryReason?.code).toBe("no_samples");
    expect(scene.hud.unscopedFailures).toEqual([{ file: "shared/fail.ts", name: "bad" }]);
    expect(scene.m8?.filterFeatureIds?.problems).toEqual(["one"]);
  });
});

test("manifest recipes are suggestions only and unchanged or Board-only merges skip upkeep", async () => {
  await withRepository(async ({ root }) => {
    expect(await runnerRecipes(root)).toEqual([]);
    await write(root, "package.json", JSON.stringify({ packageManager: "bun@1.4", scripts: { test: "node --test" },
      devDependencies: { vitest: "1", jest: "1" } }));
    await write(root, "pyproject.toml", "[tool.pytest.ini_options]");
    await write(root, "go.mod", "module example.test/example");
    const recipes = await runnerRecipes(root);
    expect(recipes.map(recipe => recipe.includes("$YGG_JUNIT_PATH"))).toEqual(Array(6).fill(true));
    for (const runner of ["bun test", "vitest", "jest", "node --test", "pytest", "go test -json"])
      expect(recipes.some(recipe => recipe.includes(runner))).toBeTrue();
    const head = await commit(root, "Manifests");
    expect(await boardUpkeep(root, 1, head, head, [])).toBeUndefined();
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1, features: [] }));
    const edited = await commit(root, "Metadata only");
    expect(await boardUpkeep(root, 2, head, edited, [])).toBeUndefined();
    expect((await loadBoard(root)).testCommand).toBeUndefined();
    await write(root, "src/new.ts", "");
    const landed = await commit(root, "Add code");
    const payload = await boardUpkeep(root, 3, edited, landed, [{ file: "test.ts", name: "public SECRET" }],
      text => text.replaceAll("SECRET", "••••"));
    expect(payload?.publicTests).toEqual([{ file: "test.ts", name: "public ••••" }]);
  });
});

test("upkeep names the tests a Merge added that no sample uses, and no test that was there before", async () => {
  await withRepository(async ({ root }) => {
    await write(root, "old.test.ts", 'describe("cart", () => { test("adds", () => {}); test.each([1])("keeps %i", () => {}); });\n');
    await write(root, "py_test.py", "def test_kept():\n    pass\n");
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1, features: [{ id: "cart", title: "Cart",
      paths: [], behaviours: [], samples: [{ id: "bound", layer: "intent", text: "bound", test: { file: "new.test.ts", name: "used" } }] }] }));
    const target = await commit(root, "Before");
    await write(root, "old.test.ts", 'describe("cart", () => { test("adds", () => {}); test("removes", () => {}); test.each([1, 2])("keeps %i", () => {}); });\n');
    await write(root, "py_test.py", "def test_kept():\n    pass\ndef test_added():\n    pass\n");
    await write(root, "new.test.ts", 'test("used", () => {}); test("fresh SECRET", () => {});\n');
    const landed = await commit(root, "After");
    const results = [["old.test.ts", "cart > adds"], ["old.test.ts", "cart > removes"], ["old.test.ts", "cart > keeps 2"],
      ["py_test.py", "test_kept"], ["py_test.py", "test_added"], ["new.test.ts", "used"], ["new.test.ts", "fresh SECRET"],
      ["elsewhere.test.ts", "unchanged file"]].map(([file, name]) => ({ file, name }));
    const upkeep = await boardUpkeep(root, 4, target, landed, results, text => text.replaceAll("SECRET", "••••"), ["cart"]);
    expect(upkeep?.merges).toEqual([{ taskNumber: 4, candidateSha: landed, featureIds: ["cart"], newTests: [
      { file: "old.test.ts", name: "cart > removes" }, { file: "py_test.py", name: "test_added" },
      { file: "new.test.ts", name: "fresh ••••" },
    ] }]);
    // Without anything new there is nothing to ask for.
    expect((await boardUpkeep(root, 5, target, landed, results.slice(0, 1), text => text, ["cart"]))?.merges)
      .toEqual([{ taskNumber: 5, candidateSha: landed }]);
  });
});

test("upkeep uses the merged declarations for suite templates and literal dollar titles", async () => {
  await withRepository(async ({ root }) => {
    const file = "cart.test.ts";
    const samples = ["cart > keeps %i", "uses $currency"].map((name, i) =>
      ({ id: `sample${i}`, layer: "intent", text: name, test: { file, name } }));
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1,
      features: [{ id: "cart", title: "Cart", paths: [], behaviours: [], samples }] }));
    const target = await commit(root, "Before");
    await write(root, file, [
      'describe("cart", () => { test.each([2])("keeps %i", () => {}); });',
      'describe("order", () => { test("keeps 2", () => {}); });',
      'test("uses $currency", () => {}); test("uses EUR", () => {});',
    ].join("\n"));
    const candidate = await commit(root, "Add tests");
    const results = ["cart > keeps 2", "order > keeps 2", "uses $currency", "uses EUR"].map(name => ({ file, name }));
    const upkeep = await boardUpkeep(root, 1, target, candidate, results);
    expect(upkeep?.merges[0].newTests).toEqual([results[1], results[3]]);
  });
});

test("upkeep uses the reported case title when a parameter contains the suite separator", async () => {
  await withRepository(async ({ root }) => {
    const file = "cart.test.ts";
    const sample = { id: "bound", layer: "intent", text: "Keeps", test: { file, name: "cart > keeps %s" } };
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1,
      features: [{ id: "cart", title: "Cart", paths: [], behaviours: [], samples: [sample] }] }));
    const previous = 'describe("cart", () => { test.each(["a > b"])("saves %s", () => {}); });';
    await write(root, file, previous);
    const target = await commit(root, "Before");
    await write(root, file, previous + '\ndescribe("cart", () => { test.each(["a > b"])("keeps %s", () => {}); });');
    const candidate = await commit(root, "Add bound cases");
    const cases = parseJUnit(`<testsuite name="cart" file="${file}">
      <testcase name="keeps a &gt; b"/><testcase name="saves a &gt; b"/></testsuite>`, root);
    const upkeep = await boardUpkeep(root, 1, target, candidate, cases);
    expect(upkeep?.merges).toEqual([{ taskNumber: 1, candidateSha: candidate }]);
    expect(upkeep?.publicTests).toEqual(["cart > keeps a > b", "cart > saves a > b"].map(name => ({ file, name })));

    // Vitest puts the suite in the name. A nested suite must not match the outer template.
    const vitest = parseJUnit(`<testsuite name="${file}">
      <testcase classname="${file}" name="cart &gt; keeps x"/>
      <testcase classname="${file}" name="cart &gt; keeps a &gt; b"/></testsuite>`, root);
    expect((await boardUpkeep(root, 2, target, candidate, vitest))?.merges[0].newTests)
      .toEqual([{ file, name: "cart > keeps a > b" }]);
  });
});

test("upkeep counts the omitted new tests for each Merge after deduplication", async () => {
  await withRepository(async ({ root }) => {
    const target = await commit(root, "Before");
    const file = "many.test.ts";
    const results = Array.from({ length: 107 }, (_, i) => ({ file, name: `example ${i}` }));
    await write(root, file, results.map(({ name }) => `test("${name}", () => {});`).join("\n"));
    const candidate = await commit(root, "Many tests");
    const upkeep = await boardUpkeep(root, 2, target, candidate, [...results, results[0]]);
    expect(upkeep?.merges[0].newTests).toEqual(results.slice(0, 100));
    expect(upkeep?.merges[0]).toMatchObject({ omittedNewTests: 7 });
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1, features: [{ id: "many", title: "Many",
      paths: [], behaviours: [], samples: [{ id: "all", layer: "intent", text: "All examples", covers: { file } }] }] }));
    expect(await remainingUpkeep(root, upkeep!, () => ({ targetSha: target, tests: results }), text => text)).toBeUndefined();
  });
});

test("resuming upkeep checks individual, group and parameterized bindings without exposing the report", async () => {
  await withRepository(async ({ root }) => {
    const target = await commit(root, "Before");
    const file = "cart.test.ts";
    await write(root, file, 'describe("cart", () => { test.each(["a > b"])("saves %s", () => {}); });');
    const candidate = await commit(root, "Cart tests");
    const results = parseJUnit(`<testsuite name="cart" file="${file}">
      <testcase name="saves a &gt; b"/><testcase name="adds"/><testcase name="edits price"/><testcase name="keeps"/>
    </testsuite>`, root);
    const upkeep = await boardUpkeep(root, 1, target, candidate, results);
    const bindings = [{ test: { file, name: "cart > saves %s" } }, { test: { file, name: "cart > adds" } },
      { covers: { file, suite: "cart", prefix: "edits" } }];
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1, features: [{ id: "cart", title: "Cart",
      paths: [], behaviours: [], samples: bindings.map((binding, i) => ({ id: String(i), layer: "intent", text: "Cart", ...binding })) }] }));
    const left = await remainingUpkeep(root, upkeep!, () => ({ targetSha: target, tests: results }), text => text);
    expect(left?.merges[0].newTests).toEqual([{ file, name: "cart > keeps" }]);
    expect(left?.publicTests).toEqual(left!.merges[0].newTests!);
  });
});

test("binding a formerly unmatched result clears the live warning and keeps the run record", async () => {
  await withRepository(async ({ root, board }) => {
    await commit(root, "Tests");
    const repo = await openRepository(root);
    const testCommand = `printf '%s' '<testsuite file="${testFile}"><testcase name="${testName}"/></testsuite>' > "$YGG_JUNIT_PATH"`;
    const elsewhere = { ...board, features: [{ ...board.features[0], samples: [{ ...bound, test: { file: testFile, name: "absent" } }] }] };
    const run = await runBoardTests(repo, { ...elsewhere, testCommand });
    expect(run.reportProblem?.kind).toBe("unmatched");
    const view = await createBoardView(root, board, { runs: [run] }, new Map());
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(compileBoardScene(view).hud.checkHealth).toBeUndefined();
    expect(readBoardState(await boardStatePath(repo)).runs[0].reportProblem?.kind).toBe("unmatched");
  });
});

/** What Node before 24.12 writes for top-level tests. */
const nodeXml = (...cases: [name: string, outcome?: "failed" | "skipped"][]) => `<testsuites>${cases.map(([name, outcome]) =>
  `<testcase name="${name}" time="0.001" classname="test">${outcome === "skipped" ? "<skipped/>" : outcome ?
    `<failure type="testCodeFailure" message="no">\n  failureType: 'testCodeFailure',\n  cause: AssertionError: no</failure>` : ""}</testcase>`).join("")}</testsuites>`;

test("results that can't be tied to a file are counted, and named once one failed or a linked sample needs them", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const names = { cart: ["cart.test.js", "adds"], a: ["a.test.js", "starts empty"], b: ["b.test.js", "starts empty"] };
    for (const [file, name] of Object.values(names)) await write(root, file, `test("${name}", () => {});`);
    const link = (...ids: (keyof typeof names)[]) => ids.map((id): Sample =>
      ({ id, text: id, layer: "intent", test: { file: names[id][0], name: names[id][1] } }));
    const report = join(folder, "report.xml");
    const api = boardApi(store, root);
    const run = async (samples: Sample[], xml: string, exitCode = 0, language?: string) => {
      await writeFile(report, xml);
      await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, language,
        testCommand: `cat '${report}' > "$YGG_JUNIT_PATH"; exit ${exitCode}`, features: [{ ...board.features[0], samples }] }));
      await gitLine(root, "add", "-A");
      await gitLine(root, "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "--allow-empty", "-m", "Next run");
      const recorded = await api.run();
      const view = await api.get();
      const scene = compileBoardScene(view);
      return { recorded, view, scene, health: scene.hud.checkHealth, line: scene.hud.lastRun?.text,
        samples: view.features[0].samples.map(({ status, reasons }) => [status, ...reasons]) };
    };
    const adds = ["adds"] as [string], empty = ["starts empty"] as [string];
    const broken: [string, "failed"] = ["starts empty", "failed"];
    const all = link("cart", "a", "b");
    const passed = ["passed_unfalsified"], lost = ["untested", "result_not_located"];

    const equal = await run(all, nodeXml(adds, empty, empty));
    expect(equal.samples).toEqual([passed, passed, passed]);
    expect([equal.view.lastRun?.resultCount, equal.health]).toEqual([3, undefined]);
    const bothBroken = await run(all, nodeXml(adds, broken, broken), 1);
    expect(bothBroken.samples).toEqual([passed, ["failed"], ["failed"]]);
    expect([bothBroken.view.lastRun?.resultCount, bothBroken.health]).toEqual([3, undefined]);

    const mixed = await run(all, nodeXml(adds, empty, broken), 1);
    expect(mixed.samples).toEqual([passed, lost, lost]);
    expect(mixed.view.lastRun?.resultCount).toBe(3);
    expect(mixed.health).toMatchObject({ state: "report_problem", kind: "unlocated" });
    expect(mixed.health?.text).toContain('"starts empty" (a.test.js, b.test.js), 1 of 2 failed');
    // The recorded run holds the facts and no text about them.
    expect(mixed.recorded.unlocatedResults).toHaveLength(2);
    expect(mixed.recorded).not.toHaveProperty("reportProblem");
    // Nothing takes them for evidence.
    expect(mixed.view.unboundTests).toBeUndefined();
    expect(mixed.view.unscopedFailures).toBeUndefined();

    // A failure is named without a linked sample, also when no source declares it or no test is linked at all.
    const failure = await run(link("cart"), nodeXml(adds, empty, broken), 1);
    expect(failure.health?.text).toContain('"starts empty" (a.test.js, b.test.js), 1 of 2 failed');
    const undeclared = await run(link("cart"), nodeXml(adds, ["made in a loop", "failed"], ["quiet"]), 1);
    expect(undeclared.health).toMatchObject({ kind: "unlocated" });
    expect(undeclared.health?.text).toContain('"made in a loop", failed');
    expect(undeclared.health?.text).not.toContain("quiet");
    expect((await run([unbound], nodeXml(broken), 1)).health).toMatchObject({ kind: "unlocated" });

    // Without a failure and a linked sample there is nothing to report.
    const quiet = await run(link("cart"), nodeXml(adds, empty, ["starts empty", "skipped"], ["made in a loop"]));
    expect([quiet.health, quiet.view.lastRun?.resultCount]).toEqual([undefined, 4]);

    // A passing run with a different number of results isn't a failed one, in the Board's language.
    const uneven = await run(all, nodeXml(adds, empty), 0, "zh");
    expect(uneven.samples).toEqual([passed, lost, lost]);
    expect(uneven.health).toEqual({ state: "report_problem", ...reportProblem("unlocated", "zh", uneven.recorded.unlocatedResults) });
    expect(uneven.line).toContain("上次运行已完成");
    expect(uneven.line).toContain("2 条结果");
    expect(uneven.scene.rail.features[0].samples.items[1].reasons).toEqual([
      { code: "result_not_located", text: "测试运行了，但无法确定结果属于哪个文件。" }]);

    // When nothing matches at all, that comes first and still names the repeated tests.
    const nothing = await run(link("a"), nodeXml(empty));
    expect(nothing.samples).toEqual([lost]);
    expect(nothing.health).toMatchObject({ kind: "unmatched" });
    expect(nothing.health?.text).toContain('"starts empty" (a.test.js, b.test.js)');
    expect(nothing.recorded).toMatchObject({ exitCode: 0, reportProblem: { kind: "unmatched" } });
    expect(nothing.recorded).not.toHaveProperty("error");
    expect(nothing.line).toContain("Last run completed");
  });
}, 60_000);

test("a report problem follows the Board's language, and an unmatched one stored as an error no longer fails the run", async () => {
  await withRepository(async ({ root, board }) => {
    const head = await commit(root, "Tests");
    const base = { id: "old", commit: head, startedAt: "today", dirty: false, exitCode: 0, results: [] };
    const read = async (kind: "missing" | "unmatched") => compileBoardScene(await createBoardView(root, { ...board, language: "zh" },
      { runs: [{ ...base, error: "Old text", reportProblem: { kind, text: "Old text" } }] }, new Map())).hud;
    const missing = await read("missing");
    expect(missing.checkHealth?.text).toBe(reportProblem("missing", "zh").text);
    expect(missing.lastRun?.text).toContain("上次运行失败");
    expect(missing.lastRun?.error).toBe(reportProblem("missing", "zh").text);
    const unmatched = await read("unmatched");
    expect(unmatched.checkHealth?.text).toBe(reportProblem("unmatched", "zh").text);
    expect(unmatched.lastRun?.text).toContain("上次运行已完成");
  });
});

test("a report is unmatched only while a test is linked, also in runs recorded before the link or by an earlier version", async () => {
  await withRepository(async ({ root, board }) => {
    await commit(root, "Tests");
    const repo = await openRepository(root);
    const features = [{ ...board.features[0], samples: [unbound] }];
    const linked = [{ ...board.features[0], samples: [{ ...bound, test: { file: testFile, name: "absent" } }] }];
    const run = await runBoardTests(repo, { ...board, features });
    expect(run).toMatchObject({ exitCode: 0 });
    expect(run).not.toHaveProperty("reportProblem");
    expect(run.results).toHaveLength(2);
    const legacy = { ...run, error: "No match", reportProblem: { kind: "unmatched" as const, text: "No match" } };
    for (const stored of [run, legacy]) {
      const read = (features: Board["features"]) => createBoardView(root, { ...board, features }, { runs: [stored] }, new Map());
      const before = await read(features);
      expect(compileBoardScene(before).hud.checkHealth).toBeUndefined();
      expect(before.lastRun).not.toHaveProperty("error");
      expect(before.unboundTests).toContainEqual({ file: testFile, name: testName });
      expect(compileBoardScene(await read(linked)).hud.checkHealth).toMatchObject({ state: "report_problem", kind: "unmatched" });
      expect(compileBoardScene(await read(board.features)).hud.checkHealth).toBeUndefined();
    }
    const missing = await runBoardTests(repo, { ...board, features, testCommand: "true" });
    expect(missing.reportProblem?.kind).toBe("missing");
  });
});

test("a fresh clone counts features as Merged once every agreed sample passes in a clean run on its HEAD", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const agreed: Sample = { ...bound, layer: "intent" };
    const feature = (id: string, samples: Sample[], scope: Board["features"][number]["scope"] = { state: "planned" }) =>
      ({ id, title: id, paths: ["src"], behaviours: [], samples, scope });
    const skipped: Sample = { ...agreed, id: "skipped", test: { file: testFile, name: "Outer > Inner > skipped" } };
    board.features = [
      feature("done", [agreed, unbound]), feature("half", [agreed, { ...unbound, layer: "verdict" }]), feature("skipped", [agreed, skipped]),
      feature("changed", [{ ...agreed, test: { ...agreed.test!, bodyHash: "000000000000" } }]),
      feature("inferred", [bound]), feature("partial", [agreed], { state: "partial" }), feature("deferred", [agreed], { state: "deferred" }),
      { ...feature("described", [agreed]), scope: undefined },
    ];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    await commit(root, "Finished project");
    const clone = join(folder, "clone");
    await gitLine(folder, "clone", "--quiet", root, clone);
    await gitLine(clone, "config", "user.name", "Teammate");
    await gitLine(clone, "config", "user.email", "teammate@example.test");
    const { project } = store.addProject(clone);
    const repo = await openRepository(clone);
    const source = { boardSnapshot: (id: string) => readBoardM8Snapshot(store, id, () => ({})) };
    const filters = async () => (await readBoardScene(repo, store, project.id, source, { fresh: false })).scene.m8!.filterFeatureIds!;
    const others = ["changed", "half", "inferred", "partial", "skipped"];
    const unfinished = { merged: [], planned: ["changed", "done", ...others.slice(1)] };
    expect(await filters()).toMatchObject(unfinished);

    await write(clone, "src/draft.ts", "");
    expect(await runBoardTests(repo, await loadBoard(clone))).toMatchObject({ exitCode: 0, dirty: true });
    expect(await filters()).toMatchObject(unfinished);
    await rm(join(clone, "src/draft.ts"));
    const run = await runBoardTests(repo, await loadBoard(clone));
    expect(run).toMatchObject({ exitCode: 0, dirty: false });
    expect(await filters()).toMatchObject({ merged: ["done"], planned: others });

    // A later clean run on the same commit replaces that evidence, and a new commit needs its own run.
    const statePath = await boardStatePath(repo);
    updateBoardState(statePath, state => { state.runs.push({ ...run, id: "failed", exitCode: 1 }); });
    expect(await filters()).toMatchObject(unfinished);
    updateBoardState(statePath, state => { state.runs.pop(); });
    expect(await filters()).toMatchObject({ merged: ["done"] });
    await write(clone, "notes.txt", "later\n");
    await commit(clone, "Later commit");
    expect(await filters()).toMatchObject(unfinished);
  });
});

test("an agreed behaviour that an open Task brings counts against nothing beside the feature's other tests", async () => {
  await withRepository(async ({ root, store }) => {
    const agreed = (id: string, extra: Partial<Sample> = {}): Sample => ({ id, text: id, layer: "intent", ...extra });
    const feature = (id: string, samples: Sample[]) => ({ id, title: id, branchId: "main", paths: [], behaviours: [], samples });
    const board: Board = {
      version: 1, rev: 1, branches: [{ id: "main", name: "Main" }],
      features: [
        feature("tables", [agreed("existing", { covers: { file: testFile, prefix: "case " } }), agreed("box"),
          agreed("guess", { layer: "inference" })]),
        feature("fresh", [agreed("first"), agreed("second")]),
        feature("unnamed", [agreed("also", { covers: { file: testFile, prefix: "case " } }), agreed("later")]),
      ],
    };
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const head = await commit(root, "Agreed behaviours");
    const repo = await openRepository(root);
    updateBoardState(await boardStatePath(repo), state => {
      state.runs.push({
        id: "run", commit: head, dirty: false, startedAt: "2027-01-02T00:00:00.000Z", exitCode: 0,
        results: Array.from({ length: 40 }, (_, i) => ({ file: testFile, name: `case ${i}`, status: "passed" as const })),
      });
    });
    const { project } = store.addProject(root);
    const task = (state: string, id = "task", number = 1) => store.m8.tasks.set(project.id, id,
      { item: { id, number, state, featureIds: ["tables", "fresh"] } } as unknown as TaskRecord);
    const read = async () => {
      const { scene } = await readBoardScene(repo, store, project.id, undefined, { fresh: false });
      const detail = (id: string) => scene.rail.features.find(feature => feature.featureId === id)!;
      return { scene, detail, sample: (feature: string, id: string) => detail(feature).samples.items.find(item => item.id === id)! };
    };

    // Without a Task the gap shows. The inferred sample is no agreed behaviour, with or without one.
    const before = await read();
    expect(before.detail("tables")).toMatchObject({ status: { code: "untested" }, withoutTest: 2, sampleCounts: { untested: 2 } });
    expect(before.scene.hud).toMatchObject({ withoutTest: 5, counts: { untested: 3, passed: 0 } });

    const compiled = boardSceneCounters.base;
    for (const state of ["queued", "waiting", "working", "reviewing", "ready", "landing", "failed", "interrupted"]) {
      task(state);
      const { scene, detail, sample } = await read();
      expect(sample("tables", "box")).toMatchObject({
        status: { code: "untested" }, planned: { text: "Planned · Task #1", tasks: [{ workItemId: "task", taskNumber: 1 }] },
      });
      expect(sample("tables", "guess")).not.toHaveProperty("planned");
      // Only the inferred sample is left to say that something is missing.
      expect(detail("tables")).toMatchObject({ status: { code: "untested" }, withoutTest: 1, sampleCounts: { untested: 1 } });
      expect(scene.hud).toMatchObject({ withoutTest: 4 });
      expect(scene.map.features.find(feature => feature.featureId === "tables")!.samples.map(sample => Boolean(sample.planned)))
        .toEqual([false, true, false]);
      // Nothing else to show, or a Task that doesn't name the feature: as today.
      expect(detail("fresh")).toMatchObject({ status: { code: "untested" }, withoutTest: 2 });
      expect(detail("unnamed")).toMatchObject({ status: { code: "untested" }, withoutTest: 1 });
    }

    // A change of Tasks alone reuses the Git evidence.
    expect(boardSceneCounters.base).toBe(compiled);

    // With only agreed behaviours beside the tests, the feature, its branch and the overview stay passed.
    board.features[0].samples.pop();
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    task("ready");
    task("queued", "second", 2);
    const planned = await read();
    expect(planned.detail("tables")).toMatchObject({
      status: { code: "passed_unfalsified" }, statusSentence: "1 of 1 sample passed without independent acceptance proof.",
      primaryReason: null, sampleCounts: { untested: 0, passed_unfalsified: 1 }, tests: { passed: 40 }, tally: "40 passed",
    });
    expect(planned.detail("tables")).not.toHaveProperty("withoutTest");
    expect(planned.sample("tables", "box").planned!.text).toBe("Planned · Task #1, Task #2");
    expect(planned.scene.hud.counts).toMatchObject({ untested: 2, passed: 1 });
    const alone = { ...board, features: [board.features[0]] };
    const view = await createBoardView(root, alone, readBoardState(await boardStatePath(repo)), new Map());
    const only = compileBoardScene({ ...view,
      features: applyPlanned(view.features, new Map([["tables", [{ workItemId: "task", taskNumber: 1 }]]])) });
    expect(only.map.branches[0]).toMatchObject({ status: { code: "passed_unfalsified" }, tally: "40 passed" });
    expect(only.map.branches[0].statusLine).toBe("1 feature · 1 passed");

    // The single sample says the same as the Board, although it is read by itself.
    const handle = createRequestHandler({ store, token, webRoot: "" });
    const response = (await handle(new Request(`${origin}/api/projects/${project.id}/board/scene/samples/tables/box`,
      { headers: { Authorization: `Bearer ${token}`, Origin: origin } }), { origin, upgrade: () => false }))!;
    expect(response.status).toBe(200);
    expect(boardSampleSceneSchema.parse(await response.json()).planned?.tasks).toHaveLength(2);

    // After the Merge, or given up, today's rule holds.
    for (const state of ["landed", "cancelled", "discarded"]) {
      task(state);
      task(state, "second", 2);
      const { detail, sample } = await read();
      expect(detail("tables")).toMatchObject({ status: { code: "untested" }, withoutTest: 1 });
      expect(sample("tables", "box")).not.toHaveProperty("planned");
    }

    // A failure stays a failure.
    task("working");
    updateBoardState(await boardStatePath(repo), state => { state.runs[0].results[0].status = "failed"; });
    expect((await read()).detail("tables").status.code).toBe("failed");
  });
});
