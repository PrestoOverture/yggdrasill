import type { TestResult } from "@ygg/protocol";
import { SaxesParser } from "saxes";
import { reportFile } from "./files.js";

export function parseJUnit(xml: string, root: string): TestResult[] {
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
      const file = rawFile && reportFile(root, rawFile);
      if (!file || !attributes.name) return;

      const parents = suites.flatMap(suite => {
        // Bun wraps each file's tests in a suite named after that file.
        const suitePath = suite.file ? reportFile(root, suite.file) : file;
        return suite.name && reportFile(root, suite.name) !== suitePath ? [suite.name] : [];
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
