import { statSync } from "node:fs";
import { resolve } from "node:path";
import {
  incompleteReports, MAX_SKIP_MESSAGE, reportProblem, type BoardRun, type TestGroup, type TestIdentity, type TestResult, type UnlocatedResult,
  type WorkItemCheckCounts,
} from "@ygg/protocol";
import { SaxesParser } from "saxes";
import { testDeclaration } from "./body-hash.js";
import { readTestSource, reportFile, within } from "./files.js";
import { isGoTestReport, locateGoCases, parseGoTest, type GoCase } from "./go-test.js";
import { inSuiteAndPrefix, worstResult } from "./groups.js";
import { locateNodeCases, type UnlocatedCase } from "./node-results.js";
import type { Reports } from "./reports.js";

export type ParseJUnitOptions = {
  testCwd?: string;
  packageReport?: boolean;
  sampleFiles?: readonly string[];
};

export type JUnitCase = Omit<TestResult, "file" | "name"> & Partial<Pick<TestResult, "file" | "name">> & {
  /** The files that could own a result without a file. */
  candidates?: string[];
  /** A Go package that failed outside a test, such as one that didn't build. */
  packageFailure?: true;
};

function junitParser() {
  const parser = new SaxesParser();
  let hasRoot = false;
  parser.on("doctype", () => { throw new Error("JUnit reports must not contain a doctype"); });
  parser.on("opentagstart", ({ name }) => {
    if (hasRoot) return;
    if (name !== "testsuite" && name !== "testsuites") throw new Error("Expected a JUnit report");
    hasRoot = true;
  });
  return parser;
}

// Older versions of Node's reporter escape quotes twice.
const nodeText = (text: string) => text.replaceAll("&quot;", '"');

const firstLine = (text: string) => text.trim().split(/\r?\n/, 1)[0].trim();

/**
 * The first line of why a test was skipped, short enough for a Board with hundreds of them. Redact before this: a
 * secret that is cut in two would no longer be found.
 */
export function skipReason(message: string | undefined): string | undefined {
  const line = firstLine(message ?? "");
  if (!line) return;
  return line.length <= MAX_SKIP_MESSAGE ? line
    : line.slice(0, MAX_SKIP_MESSAGE - 1).replace(/[\uD800-\uDBFF]$/u, "") + "…";
}

/** Of the text of a result, only a skipped test's reason is kept cut; a failure's stays whole. */
const kept = <T extends { status: TestResult["status"]; message?: string }>(result: T): T =>
  result.status === "skipped" && result.message !== undefined ? { ...result, message: skipReason(result.message) } : result;

/** Node reports every failure alike. Its text shows the kind of the test's failure and then, one level deeper, the cause. */
function nodeFailureKind(type: string | undefined, text: string): NonNullable<TestResult["failureKind"]> {
  if (type !== "testCodeFailure") return "error";
  // The message comes first and could contain the same words, so the last match is the real one.
  const cause = text.split("\n  failureType: 'testCodeFailure',\n  cause: ").slice(1).at(-1)
    ?? text.split(" failureType: 'testCodeFailure', cause: ").slice(1).at(-1);
  return cause && /^\[?(?:Error \[)?\w*AssertionError\b/.test(cause) ? "assertion" : "error";
}

export function parseJUnit(xml: string, root: string, options: ParseJUnitOptions = {}): TestResult[] {
  return parseJUnitReport(xml, root, options).cases.filter((result): result is TestResult => Boolean(result.file && result.name));
}

export function parseJUnitReport(xml: string, root: string, options: ParseJUnitOptions = {}) {
  const cwd = options.testCwd ? resolve(root, options.testCwd) : root;
  if (!within(root, cwd)) throw new Error("testCwd must stay inside the repository");
  const sampleFiles = [...new Set(
    (options.sampleFiles ?? [])
      .map(file => reportFile(root, file))
      .filter((file): file is string => file !== undefined),
  )];
  const existenceCache = new Map<string, boolean>();
  function existsInRepo(repoRelPath: string): boolean {
    const cached = existenceCache.get(repoRelPath);
    if (cached !== undefined) return cached;
    if (options.packageReport && !within(cwd, resolve(root, repoRelPath))) return false;
    let exists = false;
    try {
      exists = statSync(resolve(root, repoRelPath)).isFile();
    } catch {
      exists = false;
    }
    existenceCache.set(repoRelPath, exists);
    return exists;
  }

  function resolveFile(rawFile: string): string | undefined {
    if (options.packageReport && !options.testCwd) return;
    const candidate = reportFile(root, rawFile, cwd);
    if (!candidate) return undefined;
    if (existsInRepo(candidate)) return candidate;
    if (cwd !== root) {
      const rootCandidate = reportFile(root, rawFile, root);
      if (rootCandidate && existsInRepo(rootCandidate)) return rootCandidate;
    }
    if (sampleFiles.length > 0) {
      const suffix = reportFile(root, rawFile, root) ?? candidate;
      const matches = sampleFiles.filter(sample => (sample === suffix || sample.endsWith(`/${suffix}`)) &&
        (!options.packageReport || existsInRepo(sample)));
      if (matches.length === 1) return matches[0];
    }
    return options.packageReport ? undefined : candidate;
  }

  /** A dotted Python class name: the module's path and then the classes. The files that can be that module. */
  function pythonModules(className: string): { file: string; suite: string }[] {
    if (options.packageReport && !options.testCwd) return [];
    const parts = className.split(".");
    if (!parts.every(part => /^[\p{L}\p{N}_-]+$/u.test(part))) return [];
    const paths = parts.map((_, i) => ({ path: `${parts.slice(0, i + 1).join("/")}.py`, suite: parts.slice(i + 1).join(" > ") }));
    for (const base of cwd === root ? [root] : [cwd, root]) {
      const found = paths.flatMap(({ path, suite }) => {
        const file = reportFile(root, path, base);
        return file && existsInRepo(file) ? [{ file, suite }] : [];
      });
      if (found.length) return found;
    }
    // Like other missing paths, a unique file among the bound ones can be meant.
    return paths.flatMap(({ path, suite }) => {
      const matches = sampleFiles.filter(sample => sample === path || sample.endsWith(`/${path}`));
      return matches.length === 1 && (!options.packageReport || existsInRepo(matches[0])) ? [{ file: matches[0], suite }] : [];
    });
  }

  /** The classes that a Python case's class name has beyond its file. */
  function pythonClasses(rawFile: string, className: string | undefined): string | undefined {
    if (!className || !rawFile.endsWith(".py")) return;
    const module = rawFile.slice(0, -3).replace(/^(?:\.\/)+/, "").split(/[\\/]/).join(".");
    if (module === className) return "";
    // The path can be longer than the module, as with a src layout.
    const parts = className.split(".");
    for (let i = parts.length; i > 0; i--) {
      const head = parts.slice(0, i).join(".");
      if (module === head || module.endsWith(`.${head}`)) return parts.slice(i).join(" > ");
    }
  }

  const cases: JUnitCase[] = [];
  const unlocated: UnlocatedCase[] = [];
  const counts: WorkItemCheckCounts = { passed: 0, failed: 0, skipped: 0 };
  const suites: { name?: string; file?: string; node: boolean }[] = [];
  const tags: string[] = [];
  const parser = junitParser();
  let current: JUnitCase | undefined;
  let failure: { message?: string; text: string; nodeType?: string } | undefined;
  let skip: { message?: string; text: string } | undefined;
  let bun = false;
  let bareRoot = false;
  let node = false;

  parser.on("opentag", ({ name, attributes }) => {
    const parent = tags.at(-1);
    tags.push(name);
    if (name === "testsuites" && !parent) {
      bun = attributes.name === "bun test";
      bareRoot = !Object.keys(attributes).length;
    } else if (name === "testsuite") {
      suites.push({ name: attributes.name, file: attributes.file || suites.at(-1)?.file,
        node: bareRoot && attributes.disabled !== undefined });
    } else if (name === "testcase" && (parent === "testsuite" || parent === "testsuites")) {
      // Node gives the root no attributes, its suites a `disabled` count and every case this class, which names nothing.
      node = attributes.classname === "test" && (suites.at(-1)?.node ?? bareRoot);
      const className = node ? undefined : attributes.classname;
      const classFile = className && /[\\/]|\.[cm]?[jt]sx?$/.test(className) ? className : undefined;
      const suiteFile = suites.at(-1)?.file;
      const rawFile = attributes.file || suiteFile || classFile;
      // pytest's default report names no file, only the module and classes.
      const modules = !rawFile && className ? pythonModules(className) : [];
      const module = modules.length === 1 ? modules[0] : undefined;
      const file = rawFile ? resolveFile(rawFile) : module?.file;
      const classes = rawFile ? pythonClasses(rawFile, className) : module?.suite;

      const parents = suites.flatMap(suite => {
        if (node) return suite.name ? [nodeText(suite.name)] : [];
        // Bun wraps each file's tests in a suite named after that file.
        const suitePath = suite.file ? resolveFile(suite.file) : file;
        return suite.name && resolveFile(suite.name) !== suitePath ? [suite.name] : [];
      });
      if (!parents.length && className && !classFile) parents.push(className);
      const title = node && attributes.name ? nodeText(attributes.name) : attributes.name;
      const fullName = title ? [...parents, title].join(" > ") : undefined;
      const duration = Number(attributes.time);
      current = { file, name: fullName, status: "passed", ...(classes !== undefined && { suite: classes }) };
      if (modules.length > 1) current.candidates = modules.map(module => module.file);
      // Preserve the boundary when an expanded case contains the suite separator. Vitest names the file as the class
      // and puts the suites into the case's name, so there the boundary isn't known.
      const suitesInTitle = classFile && !attributes.file && !suiteFile && !parents.length;
      if (title?.includes(" > ") && !suitesInTitle) current.caseName = title;
      if (node && !rawFile && title) unlocated.push({ result: current, path: [...parents, title] });
      if (Number.isFinite(duration) && duration >= 0) current.durationMs = duration * 1000;
    } else if (current && parent === "testcase" && (name === "failure" || name === "error")) {
      // A failing `todo` test doesn't fail Node's run.
      if (node && current.status === "skipped") return;
      current.status = "failed";
      // An error takes precedence when the same case reports both kinds.
      const kind = name === "error" || (bun && attributes.type !== "AssertionError") ? "error" : "assertion";
      if (current.failureKind !== "error" || kind === "error") {
        current.failureKind = kind;
        failure = { message: attributes.message, text: "", ...(node && { nodeType: attributes.type ?? "" }) };
      }
    } else if (current && parent === "testcase" && name === "skipped" && current.status !== "failed") {
      current.status = "skipped";
      // Node says "true" where a test gave no reason.
      skip = { message: node && attributes.message === "true" ? undefined : attributes.message, text: "" };
    }
  });

  function appendFailureText(text: string) {
    if (failure) failure.text += text;
    if (skip) skip.text += text;
  }
  parser.on("text", appendFailureText);
  parser.on("cdata", appendFailureText);
  parser.on("closetag", ({ name }) => {
    tags.pop();
    if (name === "testsuite") suites.pop();
    if (current && skip && name === "skipped" && tags.at(-1) === "testcase") {
      const reason = firstLine(skip.message?.trim() ? skip.message : skip.text);
      if (reason) current.message = node ? nodeText(reason) : reason;
      skip = undefined;
    }
    if (current && failure && tags.at(-1) === "testcase" && (name === "failure" || name === "error")) {
      if (failure.nodeType !== undefined) current.failureKind = nodeFailureKind(failure.nodeType, failure.text);
      const message = failure.nodeType !== undefined && failure.message ? nodeText(failure.message) : failure.message || failure.text.trim();
      if (message) current.message = message;
      else delete current.message;
      failure = undefined;
    }
    if (name === "testcase" && tags.at(-1) !== "testcase" && current) {
      counts[current.status]++;
      cases.push(current);
      current = undefined;
    }
  });
  parser.write(xml).close();
  return { counts, cases, unlocated };
}

const SUITE_SEPARATOR = " > ";
const PLACEHOLDER = /%%|%[sdifjop#]|\$[\p{ID_Start}_][\p{ID_Continue}]*(?:\.[\p{ID_Start}_][\p{ID_Continue}]*)*/gu;

function splitTestName(name: string, caseName?: string) {
  const separator = name.lastIndexOf(SUITE_SEPARATOR);
  const title = caseName ?? (separator < 0 ? name : name.slice(separator + SUITE_SEPARATOR.length));
  return { suite: name.slice(0, name.length - title.length), title };
}

export type ReportedTest = Pick<TestResult, "file" | "name" | "caseName">;

export function testTemplateMatcher(name: string, caseName?: string): ((result: ReportedTest) => boolean) | undefined {
  const { suite, title } = splitTestName(name, caseName);
  const parts = [""];
  let start = 0;
  for (const match of title.matchAll(PLACEHOLDER)) {
    parts[parts.length - 1] += title.slice(start, match.index);
    if (match[0] === "%%") parts[parts.length - 1] += "%";
    else parts.push("");
    start = match.index + match[0].length;
  }
  if (parts.length === 1) return;
  parts[parts.length - 1] += title.slice(start);
  const first = parts[0], last = parts[parts.length - 1];
  return result => {
    const expanded = splitTestName(result.name, result.caseName);
    const end = expanded.title.length - last.length;
    if (expanded.suite !== suite || !expanded.title.startsWith(first) || !expanded.title.endsWith(last)) return false;
    let cursor = first.length;
    for (const part of parts.slice(1, -1)) {
      const index = expanded.title.indexOf(part, cursor);
      if (index < 0) return false;
      cursor = index + part.length;
    }
    return cursor <= end;
  };
}

export async function boundTestMatcher(test: TestIdentity, readSource: () => Promise<string | undefined>) {
  // pytest reports a parametrised function once per case, as `name[parameters]`.
  if (test.file.endsWith(".py") && !test.name.endsWith("]")) {
    return (result: ReportedTest) => result.name === test.name ||
      (result.name.startsWith(`${test.name}[`) && result.name.endsWith("]"));
  }
  // go test reports a function with subtests as those subtests.
  if (test.file.endsWith(".go")) {
    return (result: ReportedTest) => result.name === test.name || result.name.startsWith(`${test.name}/`);
  }
  if (!testTemplateMatcher(test.name, test.name)) return;
  const source = await readSource();
  const declaration = source === undefined ? undefined : testDeclaration(test.file, source, test.name);
  if (declaration && !declaration.parameterized) return;
  return testTemplateMatcher(test.name, declaration?.title);
}

export function boundTestResult(
  results: readonly TestResult[], test: TestIdentity, matches?: (result: TestResult) => boolean,
): TestResult | undefined {
  // A report that doesn't tell two tests of one name apart shows the worse of them.
  if (!matches) {
    return worstResult(results.filter(result => result.file === test.file && result.name === test.name).reverse());
  }
  const cases = results.filter(result => result.file === test.file && matches(result));
  const representative = worstResult(cases);
  if (!representative) return;
  const durations = cases.flatMap(result => result.durationMs === undefined ? [] : [result.durationMs]);
  return {
    ...test, status: representative.status,
    ...(representative.failureKind !== undefined && { failureKind: representative.failureKind }),
    ...(representative.message !== undefined && { message: representative.message }),
    ...(durations.length > 0 && { durationMs: durations.reduce((total, ms) => total + ms, 0) }),
  };
}

/** What a run keeps of its report: the results with a file, and the named ones that can't be tied to one. */
export function recordedResults(cases: readonly JUnitCase[]): Pick<BoardRun, "results" | "unlocatedResults"> {
  const unlocated = cases.map(kept).flatMap(({ file, name, candidates, suite, status, failureKind, message, packageFailure }):
    UnlocatedResult[] => file || !name ? [] : [{
      name, files: candidates ?? [], status, ...(failureKind && { failureKind }), ...(message !== undefined && { message }),
      ...(suite !== undefined && { suite }), ...(packageFailure && { packageFailure }),
    }]);
  return {
    results: cases.filter((row): row is TestResult => Boolean(row.file && row.name)).map(kept),
    ...(unlocated.length && { unlocatedResults: unlocated }),
  };
}

/** A suite can pass as a command while providing no evidence for any Board sample. */
export async function validateReport(read: () => Promise<string | Reports | undefined>, root: string,
  testCwd: string | undefined, bindings: readonly (TestIdentity | TestGroup)[], language?: string): Promise<{
    report?: { counts: WorkItemCheckCounts; cases: JUnitCase[] };
    problem?: ReturnType<typeof reportProblem>;
  }> {
  const report: { counts: WorkItemCheckCounts; cases: JUnitCase[] } = { counts: { passed: 0, failed: 0, skipped: 0 }, cases: [] };
  try {
    const found = await read();
    const { reports, omissions }: Reports = typeof found === "object" ? found :
      { reports: found === undefined ? [] : [{ xml: found, testCwd }], omissions: new Set() };
    if (!reports.length && !omissions.size) return { problem: reportProblem("missing", language) };
    const written = reports.filter(({ xml }) => xml.trim());
    if (!written.length && reports.length === 1 && !omissions.size) return { problem: reportProblem("empty", language) };
    // A report that can't be read must not take the cases of the others with it.
    let broken = written.length !== reports.length;
    const sampleFiles = bindings.map(test => test.file);
    const goCases: GoCase[] = [];
    for (const { xml, testCwd, packageReport } of written) {
      try {
        // `go test -json` is a report wherever JUnit is one.
        if (isGoTestReport(xml)) {
          const { counts, cases } = parseGoTest(xml);
          for (const status of ["passed", "failed", "skipped"] as const) report.counts[status] += counts[status];
          for (const found of cases) {
            report.cases.push(found.result);
            goCases.push(found);
          }
          continue;
        }
        const { unlocated, counts, cases } = parseJUnitReport(xml, root, { testCwd, packageReport, sampleFiles });
        for (const status of ["passed", "failed", "skipped"] as const) report.counts[status] += counts[status];
        for (const result of cases) report.cases.push(result);
        if (!packageReport || testCwd) await locateNodeCases(root, testCwd, unlocated, packageReport);
      } catch {
        broken = true;
      }
    }
    await locateGoCases(root, goCases);
    // Preserve the single-report diagnostic. An incomplete collection cannot establish a pass.
    if (broken && (reports.length > 1 || omissions.size || report.cases.length)) omissions.add("xml");
    if (omissions.size) return { ...(report.cases.length && { report }), problem: incompleteReports([...omissions], language) };
    if (broken) return { problem: reportProblem("invalid", language) };
    if (!report.cases.length) return { report, problem: reportProblem("empty", language) };
    // Before the first test is linked, no result can match and there is nothing to repair.
    if (!bindings.length) return { report };
    const { results, unlocatedResults } = recordedResults(report.cases);
    const files = new Set(results.map(result => result.file));
    for (const test of bindings) {
      const file = reportFile(root, test.file);
      if (!file || !files.has(file)) continue;
      if (!("name" in test)) {
        if (results.some(result => result.file === file && inSuiteAndPrefix(test, result))) return { report };
        continue;
      }
      const matcher = await boundTestMatcher(test, () => readTestSource(root, file).catch(() => undefined));
      if (boundTestResult(results, { file, name: test.name }, matcher)) return { report };
    }
    return { report, problem: reportProblem("unmatched", language, unlocatedResults) };
  } catch {
    return { ...(report.cases.length && { report }), problem: incompleteReports(["entry"], language) };
  }
}
