import { expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestIdentity } from "@ygg/protocol";
import { bodyHash, inspectTestBinding } from "../src/board/body-hash.js";
import * as files from "../src/board/files.js";
import { recordedResults, validateReport } from "../src/board/junit.js";
import { runCommand } from "../src/board/run.js";
import { compareCases, identifiedCases } from "../src/m8/falsification.js";
import { initRepository, node, nodeProject, nodeTestCommand, writeFiles } from "./fixtures/node-project.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

async function withProject(sources: Record<string, string>, run: (root: string) => Promise<void>) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "ygg-node-")));
  try {
    await initRepository(join(folder, "repo"), sources);
    await run(join(folder, "repo"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const math = "test/math.test.js";
const hooks = "test/hooks.test.mjs";
const other = "test/other.test.mjs";
const passed = (file: string | undefined, name: string) => ({ file, name, status: "passed" });
const failed = (file: string, name: string, failureKind: string) => ({ file, name, status: "failed", failureKind });

/** What `nodeProject` reports. "same name" is in two files and passes in both, so it needs no file in the report. */
const expected = [
  failed(hooks, "with a broken hook > never starts", "error"),
  passed(hooks, "same name"),
  passed(hooks, "hooks > same title"),
  failed("test/load.test.mjs", "test/load.test.mjs", "error"),
  passed(math, "adds"),
  passed(math, 'says "hi"'),
  failed(math, "fails by assertion", "assertion"),
  failed(math, "fails by exception", "error"),
  failed(math, "mentions an assertion", "error"),
  failed(math, "wraps an assertion", "error"),
  failed(math, "throws like chai", "assertion"),
  failed(math, "times out", "error"),
  { file: math, name: "is skipped", status: "skipped" },
  { file: math, name: "is still to do", status: "skipped" },
  passed(math, "outer > inner > is nested"),
  passed(math, "outer > inner > runs case 1"),
  passed(math, "outer > inner > runs case 2"),
  passed(math, "parent > child"),
  passed(math, "parent > middle > leaf"),
  passed(other, "same name"),
  passed(other, "other > same title"),
];

async function read(xml: string, root: string, bindings: TestIdentity[] = [], testCwd?: string) {
  const { report, problem } = await validateReport(async () => xml, root, testCwd, bindings);
  const cases = (report?.cases ?? []).map(({ file, name, status, failureKind }) =>
    ({ file, name, status, ...(failureKind && { failureKind }) }));
  return { counts: report?.counts, cases, problem };
}

const key = (value: { file?: string; name?: string }) => `${value.name}\0${value.file}`;
const sorted = <T extends { file?: string; name?: string }>(cases: T[]) =>
  [...cases].sort((a, b) => key(a) < key(b) ? -1 : 1) as unknown[];

const testcase = (name: string, body = "") => `<testcase name="${name}" time="0.001" classname="test">${body}</testcase>`;
const suite = (name: string, body: string) =>
  `<testsuite name="${name}" time="0.001" disabled="0" errors="0" tests="1" failures="0" skipped="0" hostname="fixture">${body}</testsuite>`;
const report = (...cases: string[]) => `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n${cases.join("\n")}\n</testsuites>\n`;

for (const version of ["24.6", "24.12"]) {
  test(`a Node ${version} report gives every result its file, full name and kind`, async () => {
    await withProject(nodeProject, async root => {
      const xml = (await readFile(new URL(`./fixtures/node-${version}-junit.xml`, import.meta.url), "utf8")).replaceAll("/repo/", `${root}/`);
      const result = await read(xml, root, [{ file: math, name: "parent > middle > leaf" }]);
      expect(result.cases as unknown[]).toEqual(expected);
      expect(result.counts).toEqual({ passed: 11, failed: 8, skipped: 2 });
      expect(result.problem).toBeUndefined();
    });
  });
}

test.skipIf(!node)("the installed Node's own output gives the same results", async () => {
  await withProject(nodeProject, async root => {
    const path = join(root, "..", "report.xml");
    expect(await runCommand(nodeTestCommand(), root, path, 15_000)).toMatchObject({ exitCode: 1 });
    const xml = await readFile(path, "utf8");
    const result = await read(xml, root, [{ file: math, name: "adds" }]);
    expect(sorted(result.cases)).toEqual(sorted(expected));
    expect(result.problem).toBeUndefined();
  });
}, 20_000);

const failure = (message: string, kind = "assertion") => `<failure type="testCodeFailure" message="${message}">
[Error [ERR_TEST_FAILURE]: ${message}] {
  code: 'ERR_TEST_FAILURE',
  failureType: 'testCodeFailure',
  cause: ${kind === "assertion" ? "AssertionError [ERR_ASSERTION]" : "TypeError"}: ${message}
}</failure>`;

test("results of a name in two files that ended the same way go to both files, without what can't be assigned", async () => {
  await withProject(nodeProject, async root => {
    const cases = async (...bodies: string[]) => (await validateReport(async () =>
      report(...bodies.map(body => testcase("same name", body))), root, undefined, [{ file: other, name: "same name" }]));
    const both = (fields: object) => [hooks, other].map(file => ({ file, name: "same name", ...fields }));

    const passing = await cases("", "");
    expect(passing.problem).toBeUndefined();
    expect(passing.report?.counts).toEqual({ passed: 2, failed: 0, skipped: 0 });
    expect(passing.report?.cases as unknown[]).toEqual(both({ status: "passed" }));
    expect((await cases("<skipped/>", "<skipped/>")).report?.cases as unknown[]).toEqual(both({ status: "skipped" }));

    const failing = { status: "failed", failureKind: "assertion" };
    expect((await cases(failure("1 !== 2"), failure("1 !== 2"))).report?.cases as unknown[]).toEqual(both({ ...failing, message: "1 !== 2" }));
    expect((await cases(failure("1 !== 2"), failure("1 !== 3"))).report?.cases as unknown[]).toEqual(both(failing));
  });
});

test("a name that one file declares twice needs a result for each declaration", async () => {
  await withProject({ "a.test.js": 'test("one", () => {}); test("one", () => {});', "b.test.js": 'test("one", () => {});' }, async root => {
    const files = async (count: number) =>
      (await read(report(...Array.from({ length: count }, () => testcase("one"))), root)).cases.map(({ file }) => file);
    // Two results can both come from a.test.js, in a run without b.test.js.
    expect(await files(2)).toEqual([undefined, undefined]);
    expect(await files(3)).toEqual(["a.test.js", "a.test.js", "b.test.js"]);
  });
});

test("results of a name in two files that can't be told apart keep both candidate files and are explained", async () => {
  await withProject(nodeProject, async root => {
    for (const bodies of [["", failure("no")], ["", "<skipped/>"], [failure("no"), failure("no", "error")], [""], ["", "", ""]]) {
      const { report: junit, problem } = await validateReport(async () => report(...bodies.map(body => testcase("same name", body))),
        root, undefined, [{ file: other, name: "same name" }]);
      const { results, unlocatedResults } = recordedResults(junit!.cases);
      expect(results).toEqual([]);
      expect(unlocatedResults).toHaveLength(bodies.length);
      for (const row of unlocatedResults!) expect(row).toMatchObject({ name: "same name", files: [hooks, other] });
      expect(problem?.kind).toBe("unmatched");
      expect(problem?.text).toContain(`"same name" (${hooks}, ${other})`);
    }
    const mixed = report(testcase("same name"), testcase("same name", failure("no")));
    expect(recordedResults((await validateReport(async () => mixed, root, undefined, [])).report!.cases).unlocatedResults).toEqual([
      { name: "same name", files: [hooks, other], status: "passed" },
      { name: "same name", files: [hooks, other], status: "failed", failureKind: "assertion", message: "no" },
    ]);
    // Nothing needs an explanation before the first test is linked.
    expect((await read(mixed, root)).problem).toBeUndefined();
  });
});

test("check results stored by an earlier version have no candidate files", () => {
  expect(recordedResults([{ name: "same name", status: "passed", durationMs: 1 }, { status: "passed" }, { file: other, name: "kept", status: "passed" }]))
    .toEqual({ results: [{ file: other, name: "kept", status: "passed" }], unlocatedResults: [{ name: "same name", files: [], status: "passed" }] });
});

test("the innermost level that any file declares decides", async () => {
  await withProject({
    "a.test.js": `describe("shared", () => { for (const n of [1]) it("case " + n, () => {}); it("only a", () => {}); });
      describe("a", () => describe("deep", () => { for (const n of [1]) it("case " + n, () => {}); }));`,
    "b.test.js": `describe("shared", () => { for (const n of [1]) it("case " + n, () => {}); });
      describe("b", () => it("only a", () => {}));`,
  }, async root => {
    const { cases, problem } = await read(report(
      // Two equal results for two files prove nothing here: both can come from one file's loop.
      suite("shared", testcase("case 1") + testcase("case 1") + testcase("only a")),
      suite("a", suite("deep", testcase("case 1"))),
      suite("b", testcase("only a")),
      // A title alone never identifies a file.
      testcase("only a"),
      suite("nowhere", testcase("only a")),
    ), root, [{ file: "a.test.js", name: "absent" }]);
    expect(cases.map(({ file, name }) => [file, name])).toEqual([
      [undefined, "shared > case 1"],
      [undefined, "shared > case 1"],
      ["a.test.js", "shared > only a"],
      ["a.test.js", "a > deep > case 1"],
      ["b.test.js", "b > only a"],
      [undefined, "only a"],
      [undefined, "nowhere > only a"],
    ]);
    expect(problem?.text).toContain('"shared > case 1" (a.test.js, b.test.js)');
  });
});

test("titles are found however Node lets a file write them", async () => {
  await withProject({
    "import.test.ts": `import run, { suite as group, it as spec } from "node:test";
      import * as all from "node:test";
      run("default import", () => {});
      run.suite("through the module", () => { run.it("inside", () => {}); });
      all.test("namespace", () => {});
      group("options first", { concurrency: 2 }, () => {
        spec("typed", (): void => {});
        spec.todo("later");
      });
      run("it's \\"quoted\\"", () => {});
      run('code \\u0070oint', () => {});
      // A stray (\` in a comment hides nothing.
      run("after a comment", () => {});
      run(
        // eslint-disable-next-line
        \`template\`, () => {});
      run("outer test", async () => { await run("direct child", () => {}); });
      run("contexts", async t => { await t.test("second", async u => { await t.test("sibling", () => {}); await u.test("own", () => {}); }); });
      /regex/.test("not a test");`,
    "require.test.cjs": `const nodeTest = require("node:test");
      const { describe: d, test: check } = require("node:test");
      d("renamed", () => { check("required", () => {}); nodeTest("whole module", () => {}); });`,
  }, async root => {
    const inImport = [
      [testcase("default import"), "default import"],
      [suite("through the module", testcase("inside")), "through the module > inside"],
      [testcase("namespace"), "namespace"],
      [suite("options first", testcase("typed")), "options first > typed"],
      [suite("options first", testcase("later")), "options first > later"],
      [testcase("it's &amp;quot;quoted&amp;quot;"), 'it\'s "quoted"'],
      [testcase("code point"), "code point"],
      [testcase("after a comment"), "after a comment"],
      [testcase("template"), "template"],
      [suite("outer test", testcase("direct child")), "outer test > direct child"],
      [suite("contexts", testcase("sibling")), "contexts > sibling"],
      [suite("contexts", suite("second", testcase("own"))), "contexts > second > own"],
    ];
    const inRequire = [
      [suite("renamed", testcase("required")), "renamed > required"],
      [suite("renamed", testcase("whole module")), "renamed > whole module"],
    ];
    const { cases } = await read(report(...[...inImport, ...inRequire].map(([xml]) => xml), testcase("not a test")), root);
    expect(cases.map(({ file, name }) => [file, name])).toEqual([
      ...inImport.map(([, name]) => ["import.test.ts", name]),
      ...inRequire.map(([, name]) => ["require.test.cjs", name]),
      [undefined, "not a test"],
    ]);
  });
});

test("a long comment rule before a title neither hides it nor slows the search", async () => {
  await withProject({
    "a.test.js": `test(\n${`  ${"/".repeat(100)}\n`.repeat(3)}  "one", () => {});`,
    "b.test.js": `${`run( ${"/".repeat(100)}\n  value);\n`.repeat(200)}test("two", () => {});`,
  }, async root => {
    const start = performance.now();
    const { cases } = await read(report(testcase("one"), testcase("two")), root);
    expect(cases.map(({ file }) => file)).toEqual(["a.test.js", "b.test.js"]);
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

test("only sources under the test directory count, never ignored files, node_modules, symlinks or deleted files", async () => {
  const source = 'test("one", () => {});\n';
  await withProject({
    ".gitignore": "dist\n", "pkg/test/one.test.js": source, "outside/one.test.js": source,
    "pkg/node_modules/tracked/one.test.js": source, "pkg/deleted.test.js": source, "pkg/notes.md": source,
  }, async root => {
    await writeFiles(root, { "pkg/dist/one.test.js": source, "pkg/node_modules/dep/one.test.js": source });
    await rm(join(root, "pkg/deleted.test.js"));
    await symlink(join(root, "outside/one.test.js"), join(root, "pkg/link.test.js"));
    await symlink(join(root, "outside"), join(root, "pkg/linked"));
    const one = async () => (await read(report(testcase("one")), root, [], "pkg")).cases[0].file;
    expect(await one()).toBe("pkg/test/one.test.js");
    await writeFile(join(root, "pkg/untracked.test.js"), source);
    expect(await one()).toBeUndefined();
  });
});

test("a test named like a source file belongs to the file that declares it", async () => {
  await withProject({
    "index.js": "", "broken.test.js": "", "names.test.js": 'test("index.js", () => {}); describe("/users/:id", () => it("reads", () => {}));',
  }, async root => {
    const { cases } = await read(report(testcase("index.js"), testcase("broken.test.js"), testcase("missing.test.js"),
      testcase("../outside.js"), suite("/users/:id", testcase("reads"))), root);
    expect(cases.map(({ file, name }) => [file, name])).toEqual([
      ["names.test.js", "index.js"], ["broken.test.js", "broken.test.js"], [undefined, "missing.test.js"],
      [undefined, "../outside.js"], ["names.test.js", "/users/:id > reads"],
    ]);
  });
});

test("no source is read when every case names its file", async () => {
  await withProject(nodeProject, async root => {
    const xml = (await readFile(new URL("./fixtures/node-24.12-junit.xml", import.meta.url), "utf8")).replaceAll("/repo/", `${root}/`);
    const reads = spyOn(files, "readTestSource");
    const spawns = spyOn(Bun, "spawn");
    try {
      expect((await read(xml, root)).cases).toHaveLength(21);
      expect(reads).not.toHaveBeenCalled();
      expect(spawns).not.toHaveBeenCalled();
    } finally {
      reads.mockRestore();
      spawns.mockRestore();
    }
  });
});

test("reports of other runners are not read as Node's", async () => {
  await withProject({ "test.py": "", "one.test.js": 'test("one", () => {});' }, async root => {
    // pytest names the class of a test in test.py "test" as well.
    const { cases } = await read(`<testsuites><testsuite name="pytest" errors="0" failures="1" skipped="0" tests="1" hostname="fixture">
      <testcase classname="test" name="one"><failure message="assert 1 == 2">AssertionError</failure></testcase></testsuite></testsuites>`, root);
    // The class name is the module's path, so the file is known although the report doesn't name it.
    expect(cases).toEqual([{ file: "test.py", name: "pytest > one", status: "failed", failureKind: "assertion" }]);
  });
});

test("only a Node assertion failure on the control falsifies a case", async () => {
  await withProject(nodeProject, async root => {
    const xml = (await readFile(new URL("./fixtures/node-24.6-junit.xml", import.meta.url), "utf8"));
    const control = identifiedCases((await validateReport(async () => xml, root, undefined, [])).report?.cases);
    const candidate = control.map(({ file, name }) => ({ file, name, status: "passed" as const }));
    const verdicts = new Map(compareCases(candidate, control).map(({ name, verdict }) => [name, verdict]));
    expect([...verdicts].filter(([, verdict]) => verdict === "falsified").map(([name]) => name))
      .toEqual(["fails by assertion", "throws like chai"]);
    for (const name of ["fails by exception", "times out", "test/load.test.mjs", "with a broken hook > never starts"]) {
      expect(verdicts.get(name)).toBe("error");
    }
  });
});

test("subtests can be linked and have their own body hash", () => {
  const source = (body: string) => `import test from "node:test";
    test("parent", async t => { await t.test("child", () => { ${body} }); });
    test("child", () => {});`;
  const binding = inspectTestBinding(math, source("one()"), "parent > child");
  expect(binding).toEqual({ verified: true, bodyHash: expect.stringMatching(/^[0-9a-f]{12}$/) });
  expect(bodyHash(math, source("two()"), "parent > child")).not.toBe(bodyHash(math, source("one()"), "parent > child"));
  expect(bodyHash(math, source("two()"), "child")).toBe(bodyHash(math, source("one()"), "child"));
  expect(inspectTestBinding(math, source(""), "parent > chld")).toEqual({ suggestions: ["parent > child", "parent", "child"] });
  // A suite holds tests but is none.
  expect(inspectTestBinding(math, 'suite("group", () => { test("in", () => {}); });', "group")).toHaveProperty("suggestions");
});
