import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { declaredNodeNames } from "./body-hash.js";
import { readTestSource, reportFile, within } from "./files.js";
import { git, gitFields } from "./git.js";
import type { JUnitCase } from "./junit.js";

/** A Node result without a file. The path holds the titles from the outermost suite or test to its own. */
export type UnlocatedCase = { result: JUnitCase; path: string[] };

const extensions = ["js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx"];
const scriptFile = /\.[cm]?[jt]sx?$/;
const readBatch = 32;

// A string literal that starts a call's arguments, such as the title in `test("adds", ...)`. The lookahead consumes only the
// parenthesis, so a stray quote in a comment can't hide the calls after it.
// A line comment must match up to its line break: otherwise a rule such as `//////` can be split in exponentially many ways.
const firstLiteral = new RegExp(String.raw`\((?=\s*(?:(?:\/\/[^\n]*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)\s*)*` +
  String.raw`(?:"((?:\\[\s\S]|[^"\\\n])*)"|'((?:\\[\s\S]|[^'\\\n])*)'|` + "`((?:\\\\[\\s\\S]|[^`\\\\])*)`))", "g");

const simpleEscapes: Record<string, string> = { n: "\n", r: "\r", t: "\t" };

/** Cheap scan that decides whether a source is worth parsing. It may say yes too often, never too rarely. */
function mayDeclare(source: string, titles: ReadonlySet<string>) {
  for (const [, double, single, template] of source.matchAll(firstLiteral)) {
    const raw = double ?? single ?? template;
    if (titles.has(raw)) return true;
    if (!raw.includes("\\")) continue;
    // The parser resolves the rarer escapes: code points, line continuations, \b, \f and \v.
    if (/\\[ux\d\r\nbfv]/.test(raw)) return true;
    if (titles.has(raw.replace(/\\(.)/g, (_, char: string) => simpleEscapes[char] ?? char))) return true;
  }
  return false;
}

async function readScript(root: string, file: string) {
  try {
    // A symlink is another name for a source that is listed itself or lies outside the checkout.
    if ((await lstat(resolve(root, file))).isFile()) return await readTestSource(root, file);
  } catch {
    // A listed file can be deleted or unreadable. It declares nothing then.
  }
}

/** The files that declare each name, once for each declaration. */
async function declaringFiles(root: string, cwd: string, cases: readonly UnlocatedCase[]) {
  const titles = new Set(cases.flatMap(({ path }) => path));
  const files = gitFields(await git(cwd, "-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--deduplicate",
    "--exclude-standard", "--exclude=node_modules", "--", ...extensions.map(extension => `*.${extension}`)))
    .filter(file => !file.split("/").includes("node_modules"))
    .flatMap(file => reportFile(root, file, cwd) ?? []);
  const declared = new Map<string, string[]>();
  for (let start = 0; start < files.length; start += readBatch) {
    const batch = files.slice(start, start + readBatch);
    const sources = await Promise.all(batch.map(file => readScript(root, file)));
    for (const [index, source] of sources.entries()) {
      if (source === undefined || !mayDeclare(source, titles)) continue;
      const file = batch[index];
      for (const name of declaredNodeNames(file, source)) {
        const owners = declared.get(name);
        if (owners) owners.push(file);
        else declared.set(name, [file]);
      }
    }
  }
  return declared;
}

const sameInAll = <T>(values: readonly T[]) => values.every(value => value === values[0]);

/** As many results as declarations, all with one outcome: whichever belongs to which file, each file's test ended that way. */
function shareOutcome(results: readonly JUnitCase[], files: readonly string[]) {
  if (results.length !== files.length || !sameInAll(results.map(result => result.status)) ||
      !sameInAll(results.map(result => result.failureKind))) return;
  const sameMessage = sameInAll(results.map(result => result.message));
  const sameTitle = sameInAll(results.map(result => result.caseName));
  for (const [index, result] of results.entries()) {
    result.file = files[index];
    delete result.candidates;
    delete result.durationMs;
    if (!sameMessage) delete result.message;
    if (!sameTitle) delete result.caseName;
  }
}

/**
 * Before 24.12 Node's JUnit reporter drops the file of each test. Find it in the sources under the test directory:
 * the innermost level of the full name that any file declares decides. Sets the file of the results that only one file
 * can own or whose files all share one outcome, and the candidate files of the others.
 */
export async function locateNodeCases(root: string, testCwd: string | undefined, cases: readonly UnlocatedCase[], packageReport = false) {
  if (!cases.length) return;
  const cwd = resolve(root, testCwd ?? ".");
  const declared = await declaringFiles(root, cwd, cases).catch(() => new Map<string, string[]>());
  const repeated = new Map<string, JUnitCase[]>();
  for (const { result, path } of cases) {
    const names = path.map((_, level) => path.slice(0, path.length - level).join(" > "));
    const name = names.find(name => declared.has(name));
    const owners = name === undefined ? undefined : [...new Set(declared.get(name))];
    if (owners?.length === 1) result.file = owners[0];
    else if (owners) {
      result.candidates = owners;
      // An enclosing suite in several files says nothing about how many of them declare this test.
      if (name === names[0]) {
        const same = repeated.get(name);
        if (same) same.push(result);
        else repeated.set(name, [result]);
      }
    } else {
      // Node reports a file that fails to load, or has no tests, as a test named after its path.
      const file = path.length === 1 && scriptFile.test(path[0]) ? reportFile(root, path[0], cwd) : undefined;
      if (file && (!packageReport || within(cwd, resolve(root, file))) && await readScript(root, file) !== undefined) result.file = file;
    }
  }
  for (const [name, results] of repeated) shareOutcome(results, declared.get(name)!);
}
