import { statSync } from "node:fs";
import { resolve } from "node:path";
import type { TestResult } from "@ygg/protocol";
import { SaxesParser } from "saxes";
import { reportFile, within } from "./files.js";

export type ParseJUnitOptions = {
  testCwd?: string;
  sampleFiles?: readonly string[];
};

export function parseJUnit(xml: string, root: string, options: ParseJUnitOptions = {}): TestResult[] {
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
    const candidate = reportFile(root, rawFile, cwd);
    if (!candidate) return undefined;
    if (existsInRepo(candidate)) return candidate;
    if (cwd !== root) {
      const rootCandidate = reportFile(root, rawFile, root);
      if (rootCandidate && existsInRepo(rootCandidate)) return rootCandidate;
    }
    if (sampleFiles.length > 0) {
      const suffix = reportFile(root, rawFile, root) ?? candidate;
      const matches = sampleFiles.filter(sample => sample === suffix || sample.endsWith(`/${suffix}`));
      if (matches.length === 1) return matches[0];
    }
    return candidate;
  }

  const results: TestResult[] = [];
  const suites: { name?: string; file?: string }[] = [];
  const parser = new SaxesParser();
  let hasRoot = false;
  let current: TestResult | undefined;
  let failure: { message?: string; text: string } | undefined;

  parser.on("doctype", () => { throw new Error("JUnit reports must not contain a doctype"); });
  parser.on("opentag", ({ name, attributes }) => {
    if (!hasRoot) {
      if (name !== "testsuite" && name !== "testsuites") throw new Error("Expected a JUnit report");
      hasRoot = true;
    }
    if (name === "testsuite") {
      suites.push({ name: attributes.name, file: attributes.file || suites.at(-1)?.file });
    } else if (name === "testcase") {
      const className = attributes.classname;
      const classFile = className && /[\\/]|\.[cm]?[jt]sx?$/.test(className) ? className : undefined;
      const suiteFile = suites.at(-1)?.file;
      const rawFile = attributes.file || suiteFile || classFile;
      const file = rawFile && resolveFile(rawFile);
      if (!file || !attributes.name) return;

      const parents = suites.flatMap(suite => {
        // Bun wraps each file's tests in a suite named after that file.
        const suitePath = suite.file ? resolveFile(suite.file) : file;
        return suite.name && resolveFile(suite.name) !== suitePath ? [suite.name] : [];
      });
      if (!parents.length && className && !classFile) parents.push(className);
      const fullName = [...parents, attributes.name].join(" > ");
      const duration = Number(attributes.time);
      current = { file, name: fullName, status: "passed" };
      if (Number.isFinite(duration) && duration >= 0) current.durationMs = duration * 1000;
    } else if (current && (name === "failure" || name === "error")) {
      current.status = "failed";
      failure = { message: attributes.message, text: "" };
    } else if (current && name === "skipped" && current.status !== "failed") {
      current.status = "skipped";
    }
  });

  function appendFailureText(text: string) {
    if (failure) failure.text += text;
  }
  parser.on("text", appendFailureText);
  parser.on("cdata", appendFailureText);
  parser.on("closetag", ({ name }) => {
    if (name === "testsuite") suites.pop();
    if (current && failure && (name === "failure" || name === "error")) {
      const message = failure.message || failure.text.trim();
      if (message) current.message = message;
      failure = undefined;
    }
    if (name === "testcase" && current) {
      results.push(current);
      current = undefined;
    }
  });
  parser.write(xml).close();
  return results;
}
