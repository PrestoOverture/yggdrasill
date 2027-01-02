/**
 * The event stream of `go test -json` read as a test report. It names a package and no file, so each result belongs to
 * the test file of its package that declares its test.
 */
import { lstat } from "node:fs/promises";
import { posix, resolve } from "node:path";
import type { WorkItemCheckCounts } from "@ygg/protocol";
import { readTestSource } from "./files.js";
import { git, gitFields } from "./git.js";
import type { JUnitCase } from "./junit.js";

type Event = {
  Action: string; Package?: string; Test?: string; Output?: string; OutputType?: string; Elapsed?: number;
  ImportPath?: string; FailedBuild?: string;
};

function parseLine(line: string): Event | undefined {
  if (!line.startsWith("{")) return;
  try {
    const event = JSON.parse(line);
    if (typeof event?.Action === "string" && (typeof event.Package === "string" || typeof event.ImportPath === "string")) {
      return event;
    }
  } catch { /* A line that a stopped run cut short, or output of something else. */ }
}

export function isGoTestReport(text: string): boolean {
  if (text.trimStart().startsWith("<")) return false;
  // Something else can have written first. The stream starts soon after.
  let start = 0;
  for (let line = 0; line < 100 && start < text.length; line++) {
    const end = text.indexOf("\n", start);
    const next = end < 0 ? text.length : end;
    if (parseLine(text.slice(start, next))) return true;
    start = next + 1;
  }
  return false;
}

/** The start and the end of what was printed, which is where a failure says what happened. */
function printed() {
  let head = "";
  let tail = "";
  let cut = false;
  return {
    add(text: string) {
      if (head.length < 2000) {
        const room = 2000 - head.length;
        head += text.slice(0, room);
        text = text.slice(room);
      }
      if (!text) return;
      cut ||= tail.length + text.length > 2000;
      tail = (tail + text).slice(-2000);
    },
    text: () => (cut ? `${head}\n…\n${tail}` : head + tail).trim(),
  };
}

type Run = {
  name: string; status: JUnitCase["status"]; output: ReturnType<typeof printed>; errors: boolean; seconds?: number;
};
type Package = { running: Map<string, Run>; runs: Run[]; latest: Map<string, Run>; output: ReturnType<typeof printed>;
  ended?: "pass" | "fail" | "skip"; failedBuild?: string };

// Lines that only say that a test or package started or ended. Before Go marked them, the text alone said so.
const frame = /^\s*(?:=== (?:RUN|PAUSE|CONT|NAME)\b|--- (?:PASS|FAIL|SKIP|BENCH):|(?:PASS|FAIL)\s*$|(?:FAIL|ok)\s*\t)/;
const panicked = /^(?:panic: |fatal error: )/m;

export type GoCase = { result: JUnitCase; pkg: string };

export function parseGoTest(text: string) {
  const packages = new Map<string, Package>();
  const builds = new Map<string, ReturnType<typeof printed>>();
  const failedBuilds = new Set<string>();

  function entry(name: string) {
    let found = packages.get(name);
    if (!found) packages.set(name, found = { running: new Map(), runs: [], latest: new Map(), output: printed() });
    return found;
  }
  function run(pkg: Package, name: string) {
    let found = pkg.running.get(name);
    if (!found) {
      found = { name, status: "failed", output: printed(), errors: false };
      pkg.running.set(name, found);
      pkg.latest.set(name, found);
    }
    return found;
  }

  for (const line of text.split("\n")) {
    const event = parseLine(line);
    if (!event) continue;
    const { Action: action, Test: test, Output: output } = event;
    if (event.Package === undefined) {
      const key = event.ImportPath!;
      if (action === "build-fail") failedBuilds.add(key);
      if (action === "build-output" && output !== undefined) {
        let build = builds.get(key);
        if (!build) builds.set(key, build = printed());
        build.add(output);
      }
      continue;
    }
    const pkg = entry(event.Package);
    if (action === "output") {
      if (output === undefined) continue;
      const said = event.OutputType === "frame" || frame.test(output) ? undefined : output;
      if (said === undefined) continue;
      if (test === undefined) {
        pkg.output.add(said);
        continue;
      }
      // A panic can print after its test ended.
      const current = pkg.latest.get(test) ?? run(pkg, test);
      current.output.add(said);
      if (event.OutputType?.startsWith("error")) current.errors = true;
    } else if (action === "run" && test !== undefined) {
      pkg.running.delete(test);
      run(pkg, test);
    } else if (action === "pass" || action === "fail" || action === "skip") {
      if (test === undefined) {
        pkg.ended = action;
        pkg.failedBuild = event.FailedBuild;
        continue;
      }
      const current = run(pkg, test);
      current.status = action === "pass" ? "passed" : action === "skip" ? "skipped" : "failed";
      current.seconds = event.Elapsed;
      pkg.running.delete(test);
      pkg.runs.push(current);
    }
  }

  const cases: GoCase[] = [];
  const counts: WorkItemCheckCounts = { passed: 0, failed: 0, skipped: 0 };
  function add(pkg: string, result: JUnitCase) {
    counts[result.status]++;
    cases.push({ result, pkg });
  }
  const packageFailure = (pkg: string, message: string) => add(pkg, {
    name: pkg, status: "failed", failureKind: "error", packageFailure: true, ...(message && { message }),
  });

  let failures = false;
  for (const [name, pkg] of packages) {
    // A test that never ended, as after a panic or a kill, did not pass.
    for (const unfinished of pkg.running.values()) {
      unfinished.output.add("The test did not finish.\n");
      pkg.runs.push(unfinished);
    }
    const messages = new Map(pkg.runs.map(item => [item, item.output.text()]));
    // A test with subtests is their container, as a describe block is. Outer ones come first, to hand their text down.
    const containers = new Set<Run>();
    const byDepth = [...pkg.runs].sort((a, b) => a.name.split("/").length - b.name.split("/").length);
    for (const parent of byDepth) {
      const inside = pkg.runs.filter(item => item.name.startsWith(`${parent.name}/`));
      if (!inside.length) continue;
      const failed = inside.filter(item => item.status === "failed");
      // It stays a result of its own where it has more to say than its subtests do.
      if (parent.status === "skipped" || (parent.status === "failed" && (!failed.length || parent.errors))) continue;
      containers.add(parent);
      // A panic and, with older Go, a subtest's own words arrive under the parent.
      const message = messages.get(parent);
      if (message) for (const item of failed) if (!messages.get(item)) messages.set(item, message);
    }
    for (const item of pkg.runs) {
      if (containers.has(item)) continue;
      const message = item.status === "passed" ? "" : messages.get(item)!;
      add(name, {
        name: item.name, status: item.status,
        ...(item.status === "failed" && { failureKind: panicked.test(message) ? "error" as const : "assertion" as const }),
        ...(message && { message }),
        ...(item.seconds !== undefined && item.seconds >= 0 && { durationMs: item.seconds * 1000 }),
      });
    }
    const tests = pkg.runs.some(item => item.status === "failed");
    failures ||= tests || pkg.ended === "fail";
    // A package that fails to build or ends badly outside its tests is a failure of its own, as is one that never ends.
    if (!tests && (pkg.ended === "fail" || pkg.ended === undefined)) {
      const build = pkg.failedBuild === undefined ? undefined : builds.get(pkg.failedBuild)?.text();
      const said = [build, pkg.output.text(), pkg.ended === undefined && "The package did not finish."];
      packageFailure(name, said.filter(Boolean).join("\n"));
      failures = true;
    }
  }
  // A build that failed with no package to report it.
  if (!failures) for (const key of failedBuilds) packageFailure(key, builds.get(key)?.text() ?? "");
  return { counts, cases };
}

/** Go source without its comments and literals, so that only code can declare a function. */
function code(source: string) {
  return source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`[^`]*`/g,
    found => found.replace(/[^\n]/g, " "));
}

const declaration = /^func[ \t]+((?:Test|Fuzz|Example|Benchmark)[\p{L}\p{N}_]*)[ \t]*[[(]/gmu;

/** Whether the source declares the function of this test or subtest. */
export function declaresGoTest(source: string, name: string) {
  const top = name.split("/", 1)[0];
  return [...code(source).matchAll(declaration)].some(([, declared]) => declared === top);
}

async function readFile(root: string, file: string) {
  try {
    // A symlink is another name for a source that is listed itself or lies outside the checkout.
    if ((await lstat(resolve(root, file))).isFile()) return await readTestSource(root, file);
  } catch {
    // A listed file can be deleted or unreadable. It declares nothing then.
  }
}

/** Sets the file of each result that exactly one test file of its package declares, and the candidates of the others. */
export async function locateGoCases(root: string, cases: readonly GoCase[]) {
  const named = cases.filter(({ result }) => !result.packageFailure);
  if (!named.length) return;
  const listed = await git(root, "-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--deduplicate",
    "--exclude-standard", "--", "go.mod", "*/go.mod", "*_test.go").then(gitFields).catch(() => [] as string[]);
  // Go builds neither of these.
  const files = listed.filter(file => !file.split("/").some(part => part === "vendor" || part === "testdata"));
  const modules = (await Promise.all(files.filter(file => posix.basename(file) === "go.mod").map(async file => {
    const found = /^module[ \t]+"?([^\s"]+)/m.exec(await readFile(root, file) ?? "")?.[1];
    return found ? { path: found, folder: posix.dirname(file) } : undefined;
  }))).filter(module => module !== undefined);

  const folders = new Map<string, Promise<Map<string, string[]>>>();
  function declarations(folder: string) {
    let found = folders.get(folder);
    if (!found) {
      found = (async () => {
        const declared = new Map<string, string[]>();
        for (const file of files.filter(file => file.endsWith("_test.go") && posix.dirname(file) === folder)) {
          const source = await readFile(root, file);
          if (source === undefined) continue;
          for (const [, name] of code(source).matchAll(declaration)) {
            const owners = declared.get(name);
            if (!owners) declared.set(name, [file]);
            else if (!owners.includes(file)) owners.push(file);
          }
        }
        return declared;
      })();
      folders.set(folder, found);
    }
    return found;
  }

  for (const { result, pkg } of named) {
    // The longest module path that holds the package.
    const holding = modules.filter(({ path }) => pkg === path || pkg.startsWith(`${path}/`));
    const length = Math.max(0, ...holding.map(({ path }) => path.length));
    const owners: string[] = [];
    for (const { path, folder } of holding.filter(module => module.path.length === length)) {
      const declared = await declarations(posix.join(folder, pkg.slice(path.length + 1)));
      owners.push(...declared.get(result.name!.split("/", 1)[0]) ?? []);
    }
    if (owners.length === 1) {
      result.file = owners[0];
    } else {
      if (owners.length) result.candidates = owners;
      // Tests of one name in two packages stay apart.
      result.suite = pkg;
    }
  }
}
