import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { reportProblem, workItemCheckSchema, type WorkItemCheckCounts } from "@ygg/protocol";
import { git, gitLine } from "../src/board/git.js";
import { declaresGoTest, isGoTestReport, parseGoTest } from "../src/board/go-test.js";
import { boundTestMatcher, recordedResults, validateReport, type JUnitCase } from "../src/board/junit.js";
import { createReportFolder, readReports } from "../src/board/reports.js";
import { checkConfinedCommit, removeIntegration } from "../src/m8/integration.js";
import { createIntegrationWorktree } from "../src/orchestration/worktrees.js";
import { goProject } from "./fixtures/go-project.js";
import { isolateCheckouts } from "./fixtures/temp-root.js";

isolateCheckouts();

const recorded = await Bun.file(new URL("./fixtures/go-test.jsonl", import.meta.url)).text();
const recipe = 'go test -json ./... > "$YGG_JUNIT_PATH"';
const temporary: string[] = [];
const home = process.env.HOME;
afterEach(async () => {
  process.env.HOME = home;
  await Promise.all(temporary.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

async function folder() {
  const path = await realpath(await mkdtemp(join(tmpdir(), "ygg-go-")));
  temporary.push(path);
  return path;
}
async function write(root: string, files: Record<string, string>) {
  for (const [name, source] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), source);
  }
}
async function commit(root: string, files: Record<string, string>) {
  await write(root, files);
  await git(root, "add", "--all");
  await git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false",
    "commit", "--allow-empty", "-qm", "fixture");
  return gitLine(root, "rev-parse", "HEAD");
}
async function repository(files: Record<string, string>) {
  const temp = await folder();
  const root = join(temp, "repo");
  await mkdir(root);
  await git(root, "init", "-q", "-b", "main");
  return { temp, root, sha: await commit(root, files) };
}

async function read(root: string, text: string, bindings: { file: string; name: string }[] = []) {
  return validateReport(async () => text, root, undefined, bindings);
}
const byName = (cases: readonly JUnitCase[], name: string, suite?: string) =>
  cases.filter(test => test.name === name && (suite === undefined || test.file?.startsWith(suite)));

test("a go test stream is told apart from JUnit and from other JSON", () => {
  expect(isGoTestReport(recorded)).toBeTrue();
  expect(isGoTestReport(`go: downloading example.com/lib v1.0.0\n${recorded}`)).toBeTrue();
  expect(isGoTestReport('<testsuite name="s"/>')).toBeFalse();
  expect(isGoTestReport('{"total":{"lines":{"pct":80}}}\n')).toBeFalse();
  expect(isGoTestReport("ok  \texample.com/demo\t0.1s\n")).toBeFalse();
});

test("real output: names, counts, messages and the files that declare them", async () => {
  const { root } = await repository(goProject);
  const { report, problem } = await read(root, recorded);
  expect(problem).toBeUndefined();
  const { cases, counts } = report!;
  const row = (name: string, file?: string) => cases.filter(test => test.name === name && test.file === file);

  // The same name in two packages.
  expect(row("TestParse", "calc/calc_test.go")).toMatchObject([{ status: "passed" }]);
  expect(row("TestParse", "text/parse_test.go")).toMatchObject([{ status: "passed" }]);
  // Three subtests, one of which fails: counted once, at the subtest, with its message. The test itself is their container.
  expect(byName(cases, "TestAdd")).toEqual([]);
  expect(row("TestAdd/one", "calc/calc_test.go")).toMatchObject([{ status: "passed" }]);
  expect(row("TestAdd/two_words", "calc/calc_test.go")).toMatchObject([
    { status: "failed", failureKind: "assertion", message: "calc_test.go:20: Add(1, 1) = 2, want 3" }]);
  // A test that failed itself, next to a subtest of its own, stays.
  expect(row("TestOwnAndInside", "calc/calc_test.go")[0]?.message).toContain("outer failure");
  expect(row("TestOwnAndInside/inside", "calc/calc_test.go")[0]?.message).toContain("inner failure");
  expect(row("TestSkipped", "calc/calc_test.go")).toMatchObject([
    { status: "skipped", message: "calc_test.go:26: needs a database" }]);
  expect(row("TestPlainFailure", "calc/calc_test.go")[0]?.message).toContain("printed to stdout");
  expect(row("TestPlainFailure", "calc/calc_test.go")[0]?.message).toContain("second line");
  expect(row("ExampleAdd", "calc/calc_test.go")[0]?.message).toContain("got:\n2\nwant:\n3");
  expect(row("FuzzAdd/seed#0", "calc/calc_test.go")).toMatchObject([{ status: "passed" }]);
  expect(row("TestFromOutside", "external/external_test.go")).toMatchObject([{ status: "failed" }]);
  // The panic prints under the test, and the subtest that caused it gets it.
  const panic = row("TestPanics/inner", "panics/panics_test.go")[0];
  expect(panic).toMatchObject({ status: "failed", failureKind: "error" });
  expect(panic?.message).toContain("panic: kaboom");
  expect(byName(cases, "TestPanics")).toEqual([]);
  // A package that doesn't build, and one whose TestMain fails although its test passed.
  expect(cases.filter(test => test.packageFailure).map(test => test.name).sort())
    .toEqual(["example.com/demo/broken", "example.com/demo/mainfail"]);
  expect(byName(cases, "example.com/demo/broken")[0]?.message).toContain("broken/broken.go:3:25: cannot use");
  expect(byName(cases, "example.com/demo/mainfail")[0]?.message).toContain("leaked goroutine found");
  expect(row("TestFine", "mainfail/main_test.go")).toMatchObject([{ status: "passed" }]);
  // A package without tests is no result.
  expect(cases.some(test => test.name?.includes("empty"))).toBeFalse();
  expect(counts).toEqual({
    passed: cases.filter(test => test.status === "passed").length,
    failed: cases.filter(test => test.status === "failed").length, skipped: 1,
  });
  expect(counts).toEqual({ passed: 7, failed: 9, skipped: 1 });

  const { unlocatedResults } = recordedResults(cases);
  expect(unlocatedResults?.map(result => [result.name, result.packageFailure])).toEqual(
    expect.arrayContaining([["example.com/demo/broken", true], ["example.com/demo/mainfail", true]]));
});

test("a sample bound to a test stands for its subtests", async () => {
  const matches = (await boundTestMatcher({ file: "calc/calc_test.go", name: "TestAdd" }, async () => undefined))!;
  expect(["TestAdd", "TestAdd/one", "TestAddress"].filter(name => matches({ file: "calc/calc_test.go", name })))
    .toEqual(["TestAdd", "TestAdd/one"]);
});

test("a subtest is declared by its test, so a Merge doesn't take it for a new one", () => {
  const source = goProject["calc/calc_test.go"];
  expect(["TestAdd", "TestAdd/two_words", "FuzzAdd/seed#0", "TestCommentedOut", "TestNew/case"]
    .filter(name => declaresGoTest(source, name))).toEqual(["TestAdd", "TestAdd/two_words", "FuzzAdd/seed#0"]);
});

test("the Board names a package that failed outside its tests", () => {
  const failed = { name: "example.com/demo/broken", files: [], status: "failed" as const, packageFailure: true as const };
  expect(reportProblem("unlocated", "en", [failed]).text)
    .toBe('This package failed outside the tests, for example to build: "example.com/demo/broken".');
  expect(reportProblem("unlocated", "zh", [failed]).text).toContain("example.com/demo/broken");
});

test("a result that no one file declares stays without a file, apart by package", async () => {
  const { root } = await repository({
    "go.mod": "module example.com/two\n",
    "a/one_test.go": "package a\nfunc TestTwice(t *testing.T) {}\n",
    "a/two_test.go": "//go:build other\n\npackage a\nfunc TestTwice(t *testing.T) {}\n",
  });
  const events = ["a", "b"].flatMap(pkg => [
    { Action: "run", Package: `example.com/two/${pkg}`, Test: "TestTwice" },
    { Action: "pass", Package: `example.com/two/${pkg}`, Test: "TestTwice" },
    { Action: "pass", Package: `example.com/two/${pkg}` },
  ]).map(event => JSON.stringify(event)).join("\n");
  const { report } = await read(root, events);
  expect(report!.cases).toMatchObject([
    { suite: "example.com/two/a", candidates: ["a/one_test.go", "a/two_test.go"] }, { suite: "example.com/two/b" },
  ]);
  expect(report!.cases.every(test => !test.file)).toBeTrue();
});

test("a stream that a kill cut short has failures and no silent passes", () => {
  const cut = [
    { Action: "run", Package: "example.com/x", Test: "TestSlow" },
    { Action: "output", Package: "example.com/x", Test: "TestSlow", Output: "waiting\n" },
    { Action: "start", Package: "example.com/y" },
  ].map(event => JSON.stringify(event)).join("\n") + '\n{"Action":"pa';
  const { counts, cases } = parseGoTest(cut);
  expect(counts).toEqual({ passed: 0, failed: 2, skipped: 0 });
  expect(cases.map(({ result }) => [result.name, result.message])).toEqual([
    ["TestSlow", "waiting\nThe test did not finish."], ["example.com/y", "The package did not finish."],
  ]);
});

test("the reports folder takes the streams of several modules and leaves other JSON", async () => {
  const root = await folder();
  const directory = await createReportFolder(join(await folder(), "reports"));
  await write(directory.path, { "backend/report.json": recorded, "coverage.json": '{"total":1}' });
  const { reports, omissions } = await readReports(root, undefined, directory, undefined, async () => join(root, "none"));
  expect(reports.map(report => report.xml)).toEqual([recorded]);
  expect([...omissions]).toEqual([]);
});

const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : !Bun.which("go") ? "requires Go" : undefined;
function goTest(name: string, run: () => Promise<void>) {
  if (skipReason) test.skip(`${name} (${skipReason})`, run);
  else test(name, run, 300_000);
}

type Project = Awaited<ReturnType<typeof repository>>;
/** One check of a commit, confined as a Task's is. */
async function check({ temp, root }: Project, sha: string, command = recipe) {
  const id = randomUUID();
  const project = { id: "go", name: "go", path: root, addedAt: new Date().toISOString() };
  const data = join(temp, "data");
  await mkdir(data, { recursive: true });
  let cases: JUnitCase[] = [];
  let output = "";
  const { path } = await createIntegrationWorktree(root, id, sha);
  try {
    const result = await checkConfinedCommit(project, path, sha,
      { command, cwd: ".", timeoutSec: 240, junitPath: undefined, bindings: [] }, data, id, new AbortController().signal,
      () => new Date().toISOString(), found => { cases = found; }, text => text,
      // Little free space on a Mac must not decide what this tests.
      { hasSpace: async () => true },
      chunk => { output += chunk.toString(); });
    return { result: workItemCheckSchema.parse(result), cases, output };
  } finally {
    await removeIntegration(project, id);
  }
}
const counted = ({ result }: Awaited<ReturnType<typeof check>>) => (result as { counts?: WorkItemCheckCounts }).counts;

goTest("a Go test that listens on a local port passes in the sandbox, without the person's build cache", async () => {
  const project = await repository({
    "go.mod": "module example.com/listen\n\ngo 1.22\n",
    "listen_test.go": `package listen

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestServer(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) }))
	defer server.Close()
	response, err := http.Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	if body, _ := io.ReadAll(response.Body); string(body) != "ok" {
		t.Fatal(string(body))
	}
}
`,
  });
  const run = await check(project, project.sha);
  expect(run.result).toMatchObject({ outcome: "passed", setup: { outcome: "skipped" } });
  expect(counted(run)).toEqual({ passed: 1, failed: 0, skipped: 0 });
  expect(run.cases).toMatchObject([{ name: "TestServer", file: "listen_test.go", status: "passed" }]);
});

goTest("a build failure fails the check although nothing else did, and says why", async () => {
  const project = await repository({
    "go.mod": goProject["go.mod"], "text/parse_test.go": goProject["text/parse_test.go"],
    "broken/broken.go": goProject["broken/broken.go"], "broken/broken_test.go": goProject["broken/broken_test.go"],
  });
  const run = await check(project, project.sha, `${recipe}; true`);
  expect(run.result).toMatchObject({ outcome: "failed", exitCode: 0, failureKind: "tests" });
  expect(counted(run)).toEqual({ passed: 1, failed: 1, skipped: 0 });
  expect((run.result as { detail: string }).detail).toContain("example.com/demo/broken:\n");
  expect((run.result as { detail: string }).detail).toContain("broken/broken.go:3:25: cannot use");
});

const library = { module: "example.com/lib", version: "v1.0.0" };
/** A home whose Go settings name a module proxy in a folder, which holds one library. */
async function moduleProxy() {
  const temp = await folder();
  const proxy = join(temp, "proxy");
  const at = join(proxy, library.module, "@v");
  const source = join(temp, "zip", `${library.module}@${library.version}`);
  const mod = `module ${library.module}\n\ngo 1.22\n`;
  await write(source, { "go.mod": mod, "lib.go": 'package lib\n\nfunc Greeting() string { return "hello" }\n' });
  await write(at, { list: `${library.version}\n`, [`${library.version}.mod`]: mod,
    [`${library.version}.info`]: JSON.stringify({ Version: library.version, Time: "2026-01-01T00:00:00Z" }) });
  expect(Bun.spawnSync(["/usr/bin/zip", "-qrXD", join(at, `${library.version}.zip`), "."], { cwd: join(temp, "zip") }).exitCode).toBe(0);
  const settings = `GOPROXY=file://${proxy}\nGOSUMDB=off\n`;
  await write(join(temp, "home"), { "Library/Application Support/go/env": settings });

  // The hashes for go.sum, from a module cache that the checks don't know.
  const module = join(temp, "sum");
  await write(module, {
    "go.mod": `module example.com/app\n\ngo 1.22\n\nrequire ${library.module} ${library.version}\n`,
    "app.go": `package app\n\nimport _ "${library.module}"\n`,
  });
  const tidy = Bun.spawnSync(["go", "mod", "tidy"], { cwd: module, env: {
    PATH: process.env.PATH, HOME: join(temp, "home"), GOMODCACHE: join(temp, "elsewhere"), GOFLAGS: "-modcacherw",
    GOCACHE: join(temp, "build"), GOTELEMETRY: "off",
  } });
  expect([tidy.exitCode, tidy.stderr.toString()]).toEqual([0, expect.any(String)]);
  return { home: join(temp, "home"), sum: await readFile(join(module, "go.sum"), "utf8") };
}

const app = (version: string) => ({
  "go.mod": `module example.com/app\n\ngo 1.22\n\nrequire ${library.module} ${version}\n`,
  // It also changes what it finds in its module cache. That must not reach a later check.
  "app_test.go": `package app

import (
	"os"
	"path/filepath"
	"testing"

	"${library.module}"
)

func TestGreeting(t *testing.T) {
	source := filepath.Join(os.Getenv("GOMODCACHE"), "${library.module}@${version}", "lib.go")
	if content, err := os.ReadFile(source); err != nil || string(content) == "changed" {
		t.Fatal("the module is missing or was changed", err)
	}
	os.Chmod(source, 0o600)
	if err := os.WriteFile(source, []byte("changed"), 0o600); err != nil {
		t.Log(err)
	}
	if got := lib.Greeting(); got != "hello" {
		t.Fatal(got)
	}
}
`,
});

goTest("a new module is downloaded in the setup phase, reused, and never from the person's cache", async () => {
  const proxy = await moduleProxy();
  process.env.HOME = proxy.home;
  const project = await repository({ "go.mod": "module example.com/app\n\ngo 1.22\n" });
  const added = await commit(project.root, { ...app(library.version), "go.sum": proxy.sum });

  const first = await check(project, added);
  expect(first.result).toMatchObject({ outcome: "passed", setup: { command: "go mod download", outcome: "passed" } });
  expect(counted(first)).toEqual({ passed: 1, failed: 0, skipped: 0 });
  const again = await check(project, added);
  expect(again.result).toMatchObject({ outcome: "passed", setup: { cache: { mode: "warm" } } });
  expect(existsSync(join(proxy.home, "go"))).toBeFalse();
});

goTest("a module that can't be fetched is a setup failure with the reason", async () => {
  const proxy = await moduleProxy();
  process.env.HOME = proxy.home;
  const project = await repository({ ...app("v9.9.9"), "go.sum": proxy.sum.replaceAll(library.version, "v9.9.9") });
  const run = await check(project, project.sha);
  expect(run.result).toMatchObject({ outcome: "failed", failureKind: "setup", setup: { command: "go mod download" } });
  expect((run.result as { detail: string }).detail).toContain("v9.9.9");
});
