import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  boardSampleSceneSchema, boardSceneSchema, compileBoardScene, MAX_SAMPLE_GROUP_TESTS, type AcceptanceRunReport, type Board, type Sample, type TestGroup,
} from "@ygg/protocol";
import { makeAcceptanceLand } from "../src/acceptance/board-evidence.js";
import type { PackageVersion } from "../src/acceptance/packages.js";
import { loadBoard } from "../src/board/files.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { listTestGroups } from "../src/board/groups.js";
import { parseJUnitReport, recordedResults, validateReport } from "../src/board/junit.js";
import { appendBoardRun, boardStatePath, readBoardState } from "../src/board/state.js";
import { createBoardSampleScene } from "../src/board/scene-sample.js";
import { createBoardView } from "../src/board/view.js";
import { registerBoardReadTool, registerBoardTools } from "../src/mcp/board-tools.js";
import type { TaskRecord } from "../src/store/m8.js";
import { newRed } from "./fixtures/fake-package-engine.js";

async function write(root: string, file: string, source: string) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, source);
}

type Feature = Board["features"][number];
const feature = (id: string, samples: Sample[]): Feature => ({ id, title: id, paths: [], behaviours: [], samples });
const sample = (id: string, extra: Partial<Sample> = {}): Sample => ({ id, text: id, layer: "intent", ...extra });

/** A repository with these files and a Board, and the Board tools as an agent calls them. */
async function withProject(files: readonly string[], features: Feature[],
  run: (project: Awaited<ReturnType<typeof projectTools>>) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-groups-")));
  try {
    await gitLine(root, "init", "--quiet", "--initial-branch=main");
    await gitLine(root, "config", "user.name", "Board fixture");
    await gitLine(root, "config", "user.email", "board@example.test");
    for (const file of files) await write(root, file, "");
    await write(root, ".yggdrasill/board.json", JSON.stringify({ version: 1, rev: 1, features } satisfies Board));
    await gitLine(root, "add", "-A");
    await gitLine(root, "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-m", "Fixture");
    await run(await projectTools(root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function projectTools(root: string) {
  const repo = await openRepository(root);
  const head = await gitLine(root, "rev-parse", "HEAD");
  const server = new McpServer({ name: "board", version: "1" });
  registerBoardReadTool(server, root);
  registerBoardTools(server, { projectPath: root });
  const client = new Client({ name: "agent", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await server.connect(far);
  await client.connect(near);
  return {
    root,
    /** Record a run of the tests from its reports. */
    async ran(...reports: string[]) {
      const cases = reports.flatMap(xml => parseJUnitReport(xml, root).cases);
      appendBoardRun(await boardStatePath(repo), {
        id: crypto.randomUUID(), commit: head, dirty: false, startedAt: "2027-01-02T00:00:00.000Z", exitCode: 0,
        ...recordedResults(cases),
      });
    },
    async call(name: string, args: Record<string, unknown>) {
      return (await client.callTool({ name, arguments: args })).structuredContent as Record<string, any>;
    },
    async view() {
      const { runs } = readBoardState(await boardStatePath(repo));
      return createBoardView(root, await loadBoard(root), { runs }, new Map());
    },
    async samples() {
      const view = await this.view();
      return Object.fromEntries(view.features.flatMap(feature => feature.samples.map(sample => [sample.id, sample])));
    },
  };
}

type Case = { name: string; file?: string; classname?: string; status?: "failed" | "skipped" };
const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const testcase = ({ name, file, classname, status }: Case) =>
  `<testcase name="${escape(name)}"${classname ? ` classname="${classname}"` : ""}${file ? ` file="${file}"` : ""}>${
    status === "failed" ? '<failure message="boom">AssertionError</failure>' : status === "skipped" ? "<skipped/>" : ""}</testcase>`;
const pytestReport = (cases: Case[]) => `<testsuites><testsuite name="pytest">${cases.map(testcase).join("")}</testsuite></testsuites>`;
/** As pytest writes it by default: the module and classes, and no file. */
const xunit2 = (cases: (Case & { file: string; cls?: string })[]) => pytestReport(cases.map(({ file, cls, ...row }) => ({
  ...row, classname: [file.slice(0, -3).replaceAll("/", "."), cls].filter(Boolean).join("."),
})));
const xunit1 = (cases: (Case & { file: string; cls?: string })[]) => pytestReport(cases.map(({ cls, ...row }) => ({
  ...row, classname: [row.file.slice(0, -3).replaceAll("/", "."), cls].filter(Boolean).join("."),
})));

const py = "test/test_output.py";
const classes = "test/test_classes.py";
const pythonCases = [
  { file: py, name: "test_grid_plain" },
  { file: py, name: "test_grid_wide", status: "skipped" as const },
  { file: py, name: "test_grid[a-b]" },
  { file: py, name: "test_grid[c > d]", status: "failed" as const },
  { file: py, name: "test_gridded" },
  { file: py, name: "test_simple" },
  { file: py, name: "test_simple_grid" },
  { file: classes, cls: "TestA", name: "test_x", status: "failed" as const },
  { file: classes, cls: "TestB", name: "test_x" },
  { file: classes, cls: "TestB", name: "test_y" },
];

const pythonSamples = () => [
  sample("grid", { covers: { file: py, prefix: "test_grid_" } }),
  sample("expanded", { test: { file: py, name: "pytest > test_grid" } }),
  sample("simple-grid", { covers: { file: py, prefix: "test_simple_grid" } }),
  sample("rest", { covers: { file: py } }),
  sample("a", { covers: { file: classes, suite: "TestA" } }),
  sample("b", { covers: { file: classes, suite: "TestB" } }),
  sample("either", { test: { file: classes, name: "pytest > test_x" } }),
];

for (const [report, format] of [["default", xunit2], ["xunit1", xunit1]] as const) {
  test(`pytest ${report} reports: groups count each case once, classes stay apart, expansions belong to their function`, async () => {
    await withProject([py, classes], [feature("output", pythonSamples())], async project => {
      await project.ran(format(pythonCases));
      const samples = await project.samples();
      expect(samples.grid).toMatchObject({ status: "passed_unfalsified", tests: { passed: 1, failed: 0, skipped: 1 } });
      expect(samples.expanded).toMatchObject({ status: "failed", tests: { passed: 1, failed: 1, skipped: 0 } });
      expect(samples["simple-grid"].tests).toEqual({ passed: 1, failed: 0, skipped: 0 });
      // test_gridded and test_simple are all that the more specific bindings leave.
      expect(samples.rest.tests).toEqual({ passed: 2, failed: 0, skipped: 0 });
      expect(samples.a).toMatchObject({ status: "untested", reasons: ["not_in_last_run"] });
      expect(samples.either).toMatchObject({ status: "failed", result: { status: "failed" } });
      // The exact binding holds both tests of that name, so TestB's group keeps only its own other test.
      expect(samples.b.tests).toEqual({ passed: 1, failed: 0, skipped: 0 });
      expect((await project.view()).features[0].tests).toEqual({ passed: 7, failed: 2, skipped: 1 });
      expect((await project.view()).unboundTests).toBeUndefined();
    });
  });
}

test("two classes with one method name: the class that failed shows no pass", async () => {
  await withProject([classes], [feature("f", pythonSamples().filter(({ id }) => id === "a" || id === "b"))], async project => {
    await project.ran(xunit2(pythonCases.filter(row => row.file === classes)));
    const samples = await project.samples();
    expect(samples.a).toMatchObject({
      status: "failed", result: { name: "pytest > test_x", message: "pytest > test_x: boom" }, tests: { failed: 1, passed: 0 },
    });
    expect(samples.b).toMatchObject({ status: "passed_unfalsified", tests: { passed: 2, failed: 0, skipped: 0 } });
  });
});

test("a class name that two files could be is tied to neither and leaves their group untested", async () => {
  await withProject(["a.py", "a/b.py"], [feature("f", [sample("nested", { covers: { file: "a/b.py" } })])], async project => {
    await project.ran(pytestReport([{ classname: "a.b", name: "test_one" }]));
    expect((await project.samples()).nested).toMatchObject({ status: "untested", reasons: ["result_not_located"] });
  });
});

test("Bun, Node and Vitest reports: a file, a suite and a prefix", async () => {
  const bun = `<testsuites name="bun test"><testsuite name="b.test.ts" file="b.test.ts">
    <testsuite name="Outer" file="b.test.ts"><testsuite name="Inner" file="b.test.ts">
    <testcase name="adds one" file="b.test.ts"/><testcase name="adds two" file="b.test.ts"/></testsuite>
    <testcase name="removes" file="b.test.ts"><skipped/></testcase></testsuite>
    <testcase name="alone" file="b.test.ts"/></testsuite></testsuites>`;
  const node = `<testsuites><testsuite name="calc" disabled="0" errors="0">
    <testcase name="adds two" classname="test" file="n.test.js"/><testcase name="additive" classname="test" file="n.test.js"/>
    </testsuite></testsuites>`;
  const vitest = `<testsuites name="vitest tests"><testsuite name="v.test.ts">
    <testcase classname="v.test.ts" name="math &gt; adds one"/><testcase classname="v.test.ts" name="math &gt; subtracts"/>
    <testcase classname="v.test.ts" name="text &gt; adds one"/></testsuite></testsuites>`;
  const groups: Record<string, TestGroup> = {
    "bun-prefix": { file: "b.test.ts", prefix: "adds " }, "bun-suite": { file: "b.test.ts", suite: "Outer" },
    "bun-file": { file: "b.test.ts" }, "node-prefix": { file: "n.test.js", prefix: "adds" },
    "node-suite": { file: "n.test.js", suite: "calc" }, "vitest-suite": { file: "v.test.ts", suite: "math" },
    "vitest-prefix": { file: "v.test.ts", suite: "text", prefix: "adds" }, "vitest-file": { file: "v.test.ts" },
  };
  const features = [feature("f", Object.entries(groups).map(([id, covers]) => sample(id, { covers })))];
  await withProject(["b.test.ts", "n.test.js", "v.test.ts"], features, async project => {
    await project.ran(bun, node, vitest);
    const samples = await project.samples();
    const counted = Object.fromEntries(Object.entries(samples).map(([id, { tests }]) =>
      [id, tests ? tests.passed + tests.skipped : 0]));
    expect(counted).toEqual({
      "bun-prefix": 2, "bun-suite": 1, "bun-file": 1, "node-prefix": 1, "node-suite": 1,
      "vitest-suite": 2, "vitest-prefix": 1, "vitest-file": 0,
    });
    expect(samples["bun-suite"]).toMatchObject({ status: "untested", reasons: ["skipped"] });
    const report = await validateReport(async () => node, project.root, undefined, [groups["node-suite"]]);
    expect(report.problem).toBeUndefined();
  });
});

test("a write says what each group caught and refuses a prefix inside a word, a group that catches nothing and two bindings", async () => {
  await withProject([py, classes], [feature("output", [sample("s")])], async project => {
    await project.ran(xunit2(pythonCases));
    const bind = (covers: TestGroup, rev = 1) =>
      project.call("bind_sample", { featureId: "output", sampleId: "s", covers, expectedRev: rev });
    expect((await bind({ file: py, prefix: "test_gri" })).error)
      .toContain('the prefix ends inside a word. Use "test_grid_" (2)');
    expect((await bind({ file: py, prefix: "test_table_" })).error).toContain("catches nothing");
    expect((await bind({ file: py, suite: "TestA" })).error).toContain("catches nothing");
    expect((await bind({ file: "test/missing.py" })).error).toContain("Test file does not exist");
    const both = await project.call("bind_sample",
      { featureId: "output", sampleId: "s", covers: { file: py }, test: { file: py, name: "n" }, expectedRev: 1 });
    expect(both.error).toContain("Give test");
    const batch = await project.call("apply_board_changes", { expectedRev: 1, changes: [
      { op: "bind_sample", featureId: "output", sampleId: "s", covers: { file: py, prefix: "test_gri" } },
    ] });
    expect(batch.errors).toMatchObject([{ index: 0, op: "bind_sample" }]);
    expect((await bind({ file: py, prefix: "test_grid" })).groups)
      .toEqual([{ featureId: "output", sampleId: "s", tests: 4, failed: 1, skipped: 1 }]);
    // One test takes the group's place, and the other way round.
    const one = await project.call("bind_sample",
      { featureId: "output", sampleId: "s", test: { file: py, name: "pytest > test_simple" }, expectedRev: 2 });
    expect(one).toEqual({ rev: 3, applied: 1, verified: false });
    expect((await loadBoard(project.root)).features[0].samples[0].covers).toBeUndefined();
    const again = await project.call("upsert_feature",
      { featureId: "output", title: "Output", samples: [{ id: "s", text: "s", layer: "intent", covers: { file: classes } }], expectedRev: 3 });
    expect((await loadBoard(project.root)).features[0].samples[0]).not.toHaveProperty("test");
    expect(again.groups).toEqual([{ featureId: "output", sampleId: "s", tests: 3, failed: 1 }]);
  });
});

test("before any run a group is kept and said not to be counted", async () => {
  await withProject([py], [feature("f", [sample("s")])], async project => {
    const result = await project.call("bind_sample", { featureId: "f", sampleId: "s", covers: { file: py }, expectedRev: 1 });
    expect(result).toEqual({ rev: 2, applied: 1, groups: [{ featureId: "f", sampleId: "s" }],
      note: "Groups without tests are kept and not counted: no run of the tests names their files yet." });
    expect((await project.samples()).s).toMatchObject({ status: "untested", reasons: ["no_run_yet"] });
  });
});

/** Shaped like the trial's library: 549 cases in 9 files, mostly without classes, 230 functions in one, 31 skipped. */
function libraryCases() {
  const formats = ["plain", "simple", "simple_grid", "github", "grid", "fancy_grid", "pipe", "orgtbl", "jira", "presto",
    "pretty", "psql", "rst", "mediawiki", "moinmoin", "youtrack", "html", "unsafehtml", "latex", "latex_raw",
    "latex_booktabs", "latex_longtable", "tsv", "textile", "asciidoc"];
  const cases: (Case & { file: string; cls?: string })[] = Array.from({ length: 230 }, (_, index) =>
    ({ file: py, name: `test_${formats[index % formats.length]}_case${index}` }));
  const files: [string, number, string][] = [
    ["test/test_input.py", 120, "test_iterable_of"], ["test/test_internal.py", 60, "test_multiline"],
    ["test/test_regression.py", 70, "test_issue"], ["test/test_api.py", 5, "test_tabulate_formats"],
    ["test/test_cli.py", 14, "test_script"], ["test/test_textwrapper.py", 30, "test_wrap"],
    ["test/test_alignment.py", 12, "test_align"],
  ];
  for (const [file, count, stem] of files) {
    for (let i = 0; i < count; i++) cases.push({ file, name: `${stem}_${i}` });
  }
  for (let i = 0; i < 8; i++) cases.push({ file: "test/test_classes.py", cls: "TestTabulate", name: `test_wide_${i}` });
  return cases.map((row, index) => index % 17 === 3 && index < 17 * 31 ? { ...row, status: "skipped" as const } : row);
}

test("hundreds of unbound tests are listed as groups, and one write with at most 60 samples leaves none unbound", async () => {
  const cases = libraryCases();
  expect(cases).toHaveLength(549);
  expect(cases.filter(row => row.status === "skipped")).toHaveLength(31);
  const files = [...new Set(cases.map(row => row.file))];
  expect(files).toHaveLength(9);
  await withProject(files, [], async project => {
    await project.ran(xunit2(cases));
    const { unbound } = await project.call("get_board", { detail: "summary" });
    expect(unbound.tests).toBe(549);
    expect(unbound.groups.reduce((sum: number, group: { tests: number }) => sum + group.tests, 0)).toBe(549);
    for (const group of unbound.groups) {
      const listed = Object.values<number>(group.prefixes ?? {}).reduce((sum, count) => sum + count, 0);
      if (group.prefixes) expect(listed + (group.others ?? 0)).toBe(group.tests);
    }
    expect(unbound.groups.find((group: { file: string }) => group.file === py).prefixes).toMatchObject({
      test_pipe_: 9, test_plain_: 10, test_simple_: 20, test_latex_: 36,
    });
    expect(JSON.stringify(unbound).length).toBeLessThan(3000);

    // What an agent writes from the listing alone: a sample per prefix of the big file, and one per remaining group.
    const covers: TestGroup[] = unbound.groups.flatMap(({ file, suite, prefixes, others }:
      { file: string; suite?: string; prefixes?: Record<string, number>; others?: number }) => {
      const base = { file, ...(suite && { suite }) };
      if (file !== py || !prefixes) return [base];
      return [...Object.keys(prefixes).map(prefix => ({ ...base, prefix })), ...(others ? [base] : [])];
    });
    expect(covers.length).toBeLessThanOrEqual(60);
    const written = await project.call("apply_board_changes", { expectedRev: 1, changes: [{
      op: "upsert_feature", featureId: "all", title: "All",
      samples: covers.map((group, index) => ({ id: `s${index}`, text: `Group ${index}`, layer: "intent", covers: group })),
    }] });
    expect(written.errors).toBeUndefined();
    expect(written.groups).toHaveLength(covers.length);
    expect(written.groups.reduce((sum: number, group: { tests: number }) => sum + group.tests, 0)).toBe(549);
    const after = await project.call("get_board", {});
    expect(after.unbound).toBeUndefined();
    expect((await project.view()).tests?.all).toEqual({ passed: 518, failed: 0, skipped: 31 });
  });
});

test("common prefixes never lose or repeat a test", () => {
  const results = ["handles a", "handles b", "x", ...Array.from({ length: 20 }, (_, i) => `renders row ${i}`)]
    .map(name => ({ file: "a.test.ts", name, status: "passed" as const }));
  expect(listTestGroups(results)).toEqual({ tests: 23, groups: [
    { file: "a.test.ts", tests: 23, prefixes: { "handles ": 2, "renders ": 20 }, others: 1 },
  ] });
});

test("a run recorded before classes were kept offers no suite named after pytest", () => {
  const old = Array.from({ length: 3 }, (_, i) => ({ file: "t.py", name: `pytest > test_${i}`, status: "passed" as const }));
  expect(listTestGroups(old)).toEqual({ tests: 3, groups: [{ file: "t.py", tests: 3 }] });
});

const many = (file: string, count: number, status?: "skipped", stem = "test_ok") =>
  Array.from({ length: count }, (_, index) => ({ file, name: `${stem}_${index}`, ...(status && { status }) }));

test("skips don't lower a feature that passed, and stand beside every state", async () => {
  const files = ["np.py", "pd.py", "some.py"];
  const features = [
    feature("passed", [sample("ok", { covers: { file: "some.py", prefix: "test_ok" } }),
      sample("optional", { covers: { file: "some.py", prefix: "test_optional" } })]),
    feature("skipped", [sample("only", { covers: { file: "np.py" } })]),
    feature("missing", [sample("ran", { covers: { file: "pd.py" } }), sample("never")]),
  ];
  await withProject(files, features, async project => {
    await project.ran(xunit2([
      ...many("some.py", 95), ...many("some.py", 3, "skipped", "test_optional"), ...many("np.py", 4, "skipped"), ...many("pd.py", 98),
    ]));
    const view = await project.view();
    expect(view.features.map(({ status }) => status)).toEqual(["passed_unfalsified", "untested", "untested"]);
    expect(view.features[0].samples[1]).toMatchObject({ status: "untested", reasons: ["skipped"], tests: { skipped: 3 } });
    const scene = boardSceneSchema.parse(compileBoardScene({ ...view, language: "en" }));
    const detail = (id: string) => scene.rail.features.find(entry => entry.featureId === id)!;
    expect(detail("passed")).toMatchObject({
      tests: { passed: 95, failed: 0, skipped: 3 }, tally: "95 passed · 3 skipped",
    });
    expect(detail("skipped")).toMatchObject({ tally: "4 skipped", primaryReason: { code: "skipped" } });
    expect(detail("missing")).toMatchObject({ withoutTest: 1, tally: "1 without a test · 98 passed" });
    const [branch] = scene.rail.branches;
    expect(branch.statusLine).toContain("7 tests skipped");
    expect(Object.fromEntries(branch.leaves.map(({ featureId, line }) => [featureId, line]))).toEqual({
      passed: "95 passed · 3 skipped", skipped: "4 skipped", missing: "1 without a test · 98 passed",
    });
    expect(scene.hud).toMatchObject({ tests: { passed: 193, failed: 0, skipped: 7 }, withoutTest: 1 });
  });
});

test("the detail of a group counts only what its siblings leave it, and names no source", async () => {
  await withProject([py], [feature("output", pythonSamples().filter(({ id }) => id === "grid" || id === "rest"))], async project => {
    await project.ran(xunit2(pythonCases.filter(row => row.file === py)));
    const detail = await createBoardSampleScene(await openRepository(project.root), "output", "rest");
    expect(detail).toMatchObject({
      covers: { file: py }, tests: { passed: 4, failed: 1, skipped: 0 }, status: { code: "failed" },
      source: { code: "not_found", text: "This sample stands for a group of tests." },
    });
    expect(detail.history).toMatchObject([{ result: { code: "failed" } }]);
    expect(detail.failureMessage).toBe("pytest > test_grid[c > d]: boom");
    expect(detail.groupTests).toEqual({ remaining: 0, items: [
      { name: "test_grid[c > d]", status: "failed" },
      { name: "test_grid[a-b]", status: "passed" },
      { name: "test_gridded", status: "passed" },
      { name: "test_simple", status: "passed" },
      { name: "test_simple_grid", status: "passed" },
    ] });
    expect(detail.verifyIntent?.enabled).toBe(false);
  });
});

test("only the sample detail lists its latest public tests, with failures and skips before the bounded passes", async () => {
  const features = [
    feature("all", [sample("file", { covers: { file: classes } })]),
    feature("one", [sample("separate", { test: { file: classes, name: "pytest > test_exact" } })]),
  ];
  await withProject([classes, py], features, async project => {
    const repo = await openRepository(project.root);
    const detail = () => createBoardSampleScene(repo, "all", "file");
    expect((await detail()).groupTests).toBeUndefined();
    const passed = Array.from({ length: MAX_SAMPLE_GROUP_TESTS + 3 }, (_, i) => ({ file: classes, name: `test_${i}` }));
    await project.ran(xunit2([
      ...passed,
      { file: classes, name: "test_exact", status: "failed" },
      { file: classes, name: "test_case[a > b]", cls: "TestA", status: "skipped" },
      { file: classes, name: "test_case[a > b]", cls: "TestB", status: "failed" },
    ]));
    const scene = await detail();
    expect(scene.tests).toEqual({ passed: passed.length, failed: 1, skipped: 1 });
    expect(scene.groupTests?.remaining).toBe(5);
    expect(scene.groupTests?.items).toHaveLength(MAX_SAMPLE_GROUP_TESTS);
    expect(scene.groupTests?.items.slice(0, 3)).toEqual([
      { name: "TestB > test_case[a > b]", status: "failed" },
      { name: "TestA > test_case[a > b]", status: "skipped" },
      { name: "test_0", status: "passed" },
    ]);
    expect((await createBoardSampleScene(repo, "one", "separate")).groupTests).toBeUndefined();
    expect(JSON.stringify(compileBoardScene(await project.view()))).not.toContain("groupTests");
    // History can still show the last matching run, but its names don't belong to the new run.
    await project.ran(xunit2([{ file: py, name: "test_other" }]));
    const absent = await detail();
    expect(absent.history).toHaveLength(1);
    expect(absent.groupTests).toBeUndefined();
  });
});

test("a hidden acceptance case for a group proves nothing", async () => {
  await withProject([py], [feature("f", [sample("group", { covers: { file: py } })])], async project => {
    await project.ran(xunit2([{ file: py, name: "test_one" }]));
    const sha = await gitLine(project.root, "rev-parse", "HEAD");
    const red: AcceptanceRunReport = { outcome: "fail", tests: [newRed], setupDurationMs: 0, scratchBytes: 0 };
    const packageRef = { packageId: "package", version: 1, baseSha: sha };
    const version: PackageVersion = {
      ...packageRef, state: "frozen", isolation: "separated", volume: "v", digest: "d", settings: { image: "i" },
      baseRuns: [red, red], privateReport: { bindings: { [newRed.test]: { featureId: "f", sampleId: "group" } } },
    };
    const at = "2027-01-02T00:00:00Z";
    const record: TaskRecord = {
      item: {
        id: "task", number: 1, projectId: "p", state: "ready", title: "t", brief: "b", profileId: "w", branch: "w",
        targetBranch: "main", featureIds: ["f"], dependsOn: [], overlappingWorkItemIds: [], createdAt: at, updatedAt: at,
        baseSha: sha, targetSha: sha, candidateSha: sha, tipSha: sha, diffStat: "", checks: { candidateSha: sha, outcome: "unavailable" },
      },
      chainId: "c", integrationId: "i", acceptance: packageRef,
      acceptanceResult: { integrationId: "i", version: 1, candidateSha: sha, targetSha: sha,
        report: { ...red, outcome: "pass", tests: [{ ...newRed, outcome: "pass" }] } },
    };
    const board = await loadBoard(project.root);
    const land = await makeAcceptanceLand(project.root, board, record, version, []);
    expect(land.anchors).toMatchObject([{ sampleId: "group", outcome: "pass", proof: false }]);
    const { runs } = readBoardState(await boardStatePath(await openRepository(project.root)));
    const view = await createBoardView(project.root, board, { runs }, new Map(), undefined, [land]);
    expect(view.features[0].samples[0]).toMatchObject({ status: "passed_unfalsified" });
    expect(view.features[0].samples[0].verification?.state).not.toBe("verified");
    const scene = await createBoardSampleScene(await openRepository(project.root), "f", "group", [land]);
    expect(scene.groupTests).toEqual({ items: [{ name: "test_one", status: "passed" }], remaining: 0 });
    expect(JSON.stringify(scene)).not.toContain(newRed.test);
  });
});

test("a skipped test in a group says why in one short line, and a long list stays small", async () => {
  await withProject([py], [feature("output", [sample("all", { covers: { file: py } })])], async project => {
    const skipped = (name: string, body: string) =>
      `<testcase name="${name}" classname="test.test_output" file="${py}">${body}</testcase>`;
    await project.ran(`<testsuites><testsuite name="pytest">${[
      skipped("test_attribute", `<skipped type="pytest.skip" message="could not import 'numpy'">${py}:12: more text</skipped>`),
      skipped("test_text", "<skipped>\n  needs a network\n  second line\n</skipped>"),
      skipped("test_long", `<skipped message="${"很".repeat(500)}"/>`),
      skipped("test_silent", "<skipped/>"),
      skipped("test_passes", ""),
    ].join("")}</testsuite></testsuites>`);
    const detail = await createBoardSampleScene(await openRepository(project.root), "output", "all");
    expect(boardSampleSceneSchema.parse(detail)).toEqual(detail);
    expect(detail.groupTests!.items).toEqual([
      { name: "test_attribute", status: "skipped", message: "could not import 'numpy'" },
      { name: "test_text", status: "skipped", message: "needs a network" },
      { name: "test_long", status: "skipped", message: "很".repeat(199) + "…" },
      { name: "test_silent", status: "skipped" },
      { name: "test_passes", status: "passed" },
    ]);
  });
  // Node's report says "true" where a test gave no reason.
  const node = (message: string) => parseJUnitReport(`<testsuites><testcase name="t" classname="test" file="a.test.js">
    <skipped type="skipped" message="${message}"/></testcase></testsuites>`, "/repo").cases[0].message;
  expect([node("true"), node("no &amp;quot;docker&amp;quot;")]).toEqual([undefined, 'no "docker"']);
});
