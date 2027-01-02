import { readdir, readFile, stat } from "node:fs/promises";
import type { Board, BoardView, TestIdentity } from "@ygg/protocol";
import { pytestPrefix } from "../m8/python-packages.js";
import { inspectTestBinding, testTemplates } from "./body-hash.js";
import { boardPath, loadBoard } from "./files.js";
import { declaresGoTest } from "./go-test.js";
import { BoardError, createGitReader, gitFields, isBoardMetadataPath, readCommittedSource } from "./git.js";
import { inSuiteAndPrefix } from "./groups.js";
import { boundTestMatcher, testTemplateMatcher, type ReportedTest } from "./junit.js";
import { coverageGap } from "./view.js";

// Only literal suggestions cross the prompt boundary. Never interpolate a package script.
const recipes = {
  bun: 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"',
  vitest: 'vitest run --reporter=junit --outputFile="$YGG_JUNIT_PATH"',
  jest: 'JEST_JUNIT_OUTPUT_FILE="$YGG_JUNIT_PATH" jest --reporters=default --reporters=jest-junit (requires jest-junit)',
  node: 'node --test --test-reporter=junit --test-reporter-destination="$YGG_JUNIT_PATH"',
  pytest: 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1',
  go: 'go test -json ./... > "$YGG_JUNIT_PATH"',
};

/** The same reporters, each writing one package's report into the folder for several. */
const packageRecipe = (recipe: string) => `(cd PACKAGE && mkdir -p "$YGG_JUNIT_DIR/PACKAGE" && ${
  recipe.replace(/ \(requires .*\)$/, "").replace("$YGG_JUNIT_PATH", "$YGG_JUNIT_DIR/PACKAGE/report.xml")})`;

function packageRunners(pkg: string) {
  try {
    const plan = JSON.parse(pkg);
    const scripts = Object.values(plan.scripts ?? {}).filter(value => typeof value === "string").join("\n");
    const deps = { ...plan.dependencies, ...plan.devDependencies };
    return [
      (/^bun@/.test(plan.packageManager) || /\bbun\s+test\b/.test(scripts)) && recipes.bun,
      (deps.vitest || /\bvitest\b/.test(scripts)) && recipes.vitest,
      (deps.jest || /\bjest\b/.test(scripts)) && recipes.jest,
      /\bnode\s+--test\b/.test(scripts) && recipes.node,
    ].filter(Boolean) as string[];
  } catch {
    return []; // Malformed JSON.
  }
}

/** With `tracked`, only those manifests are read. */
export async function runnerRecipes(root: string, tracked?: ReadonlySet<string>) {
  async function manifest(name: string) {
    if (tracked && !tracked.has(name)) return "";
    try {
      const file = await boardPath(root, name);
      const info = await stat(file);
      if (info.isFile() && info.size <= 512 * 1024) return await readFile(file, "utf8");
    } catch { /* Missing or unsafe manifest. */ }
    return "";
  }
  async function manifestExists(name: string) {
    if (tracked && !tracked.has(name)) return false;
    return boardPath(root, name).then(path => stat(path)).then(info => info.isFile(), () => false);
  }
  /** Folders that commonly hold a package of their own. */
  async function folders(parent: string) {
    const entries = await boardPath(root, parent).then(path => readdir(path, { withFileTypes: true })).catch(() => []);
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
      .map(entry => parent === "." ? entry.name : `${parent}/${entry.name}`);
  }
  const [pkg, python, go] = await Promise.all(["package.json", "pyproject.toml", "go.mod"].map(manifest));
  const suggestions = packageRunners(pkg);
  if (/\bpytest\b/.test(python)) {
    suggestions.push((await manifestExists("uv.lock") ? pytestPrefix(python) : "") + recipes.pytest);
  }
  if (/^module\s+/m.test(go)) suggestions.push(recipes.go);
  const nested = (await Promise.all([".", "apps", "packages"].map(folders))).flat().slice(0, 50);
  const packaged = (await Promise.all(nested.map(async folder => packageRunners(await manifest(`${folder}/package.json`)))))
    .filter(runners => runners.length);
  // A single nested package needs only testCwd. Its folder name is repository data, so it isn't quoted.
  if (packaged.length > 1) {
    suggestions.push(...[...new Set(packaged.flat())].map(recipe =>
      `For each package, with PACKAGE as its folder from the repository root, keeping every exit code: ${packageRecipe(recipe)}`));
  } else if (packaged.length && !suggestions.length) {
    suggestions.push(...packaged[0]);
  }
  return suggestions;
}

/** Whether the file already declared this result's test before the Merge. */
function declared(result: ReportedTest, source: string): boolean {
  const { file, name, caseName } = result;
  if (file.endsWith(".go")) return declaresGoTest(source, name);
  const binding = inspectTestBinding(file, source, name);
  if (!("suggestions" in binding) && (binding.verified || binding.bodyHash)) return true;
  if (testTemplates(file, source).some(test => testTemplateMatcher(test.name, test.title)?.(result))) {
    return true;
  }
  // A source this server can't read in full is searched for the title as written.
  const title = caseName ?? name.slice(name.lastIndexOf(" > ") + 1).trim();
  // A parametrised pytest case is declared as its function.
  return !("suggestions" in binding) && source.includes(file.endsWith(".py") ? title.replace(/\[.*\]$/s, "") : title);
}

/** The tests that a Merge added and that no sample of the Board uses, in the order of the report. */
async function addedTests(root: string, targetSha: string | undefined, candidateSha: string, changed: ReadonlySet<string>,
  tests: ReportedTest[], board: Board) {
  const sources = new Map<string, Promise<string | undefined>>();
  function read(sha: string, file: string) {
    const key = JSON.stringify([sha, file]);
    let source = sources.get(key);
    if (!source) sources.set(key, source = readCommittedSource(root, sha, file));
    return source;
  }
  // As on the Board, the declaration that the Merge left says whether a sample's name is a template, and of which suite.
  const used = await Promise.all(board.features.flatMap(feature => feature.samples)
    .flatMap(sample => sample.test && changed.has(sample.test.file) ? [sample.test] : [])
    .map(async test => ({ ...test, matches: await boundTestMatcher(test, () => read(candidateSha, test.file)) })));
  // A group holds new tests without a later write.
  const covers = board.features.flatMap(feature => feature.samples).flatMap(sample => !sample.test && sample.covers ? [sample.covers] : []);
  const unused = tests.filter(result => changed.has(result.file) && !used.some(test => test.file === result.file &&
    (test.name === result.name || test.matches?.(result))) &&
    !covers.some(group => group.file === result.file && inSuiteAndPrefix(group, result)));
  if (!targetSha) return unused; // A saved list of additions needs only the current binding check.
  const added = await Promise.all(unused.map(async test => {
    const text = await read(targetSha, test.file);
    return text === undefined || !declared(test, text);
  }));
  return unused.filter((_, index) => added[index]);
}

export type BoardUpkeep = {
  /** `newTests` are what that Task added and no sample used, for the coordinator to bind. Long lists are cut. */
  merges: {
    taskNumber: number; candidateSha: string; featureIds?: string[]; newTests?: TestIdentity[]; omittedNewTests?: number;
  }[];
  changedPaths: string[];
  publicTests: TestIdentity[];
  coverageGap?: BoardView["coverageGap"];
  recipes: string[];
};

const identity = ({ file, name }: TestIdentity) => JSON.stringify([file, name]);
const byIdentity = (tests: ReportedTest[]) => new Map(tests.map(test => [identity(test), test]));
const distinctTests = (tests: ReportedTest[]) => [...byIdentity(tests).values()];

export function combineUpkeep(previous: BoardUpkeep | undefined, next: BoardUpkeep): BoardUpkeep {
  if (!previous) return next;
  return {
    ...(next.coverageGap ? next : previous), merges: [...previous.merges, ...next.merges],
    changedPaths: [...new Set([...previous.changedPaths, ...next.changedPaths])].slice(0, 200),
    publicTests: distinctTests([...previous.publicTests, ...next.publicTests]).slice(0, 200),
  };
}

/** Rebuild only unfinished work, after the edit in flight and the person's own turn have both had a chance to bind. */
export async function remainingUpkeep(root: string, previous: BoardUpkeep,
  report: (merge: BoardUpkeep["merges"][number]) => { targetSha: string; tests: ReportedTest[] } | undefined,
  redact: (value: string) => string): Promise<BoardUpkeep | undefined> {
  const merges: BoardUpkeep["merges"] = [];
  let board: Board | undefined;
  for (const merge of previous.merges) {
    if (!merge.newTests?.length) {
      merges.push(merge); // Mapping or scope work without new tests.
      continue;
    }
    const saved = report(merge);
    if (merge.omittedNewTests && saved) {
      // Bindings may have freed space for tests beyond the old list's limit.
      const fresh = await boardUpkeep(root, merge.taskNumber, saved.targetSha, merge.candidateSha,
        saved.tests, redact, merge.featureIds);
      const remaining = fresh?.merges[0];
      if (remaining?.newTests?.length) merges.push(remaining);
    } else {
      // Restore the suite and case title for matching, but only send identities from the redacted list.
      board ??= await loadBoard(root).catch((error): Board => {
        if (error instanceof BoardError && error.status === 404) return { version: 1, rev: 0, features: [] };
        throw error;
      });
      const rows = byIdentity(saved?.tests ?? []);
      const tests = merge.newTests.map(test => rows.get(identity(test)) ?? test);
      const files = new Set(tests.map(test => test.file));
      const unused = await addedTests(root, undefined, merge.candidateSha, files, tests, board);
      const newTests = unused.map(({ file, name }) => ({ file, name }));
      if (newTests.length || merge.omittedNewTests) merges.push({ ...merge, newTests });
    }
  }
  if (!merges.length) return;
  return { ...previous, merges, publicTests: distinctTests(merges.flatMap(merge => merge.newTests ?? [])).slice(0, 200) };
}

export async function boardUpkeep(root: string, taskNumber: number, targetSha: string, candidateSha: string,
  tests: ReportedTest[], redact: (value: string) => string = value => value,
  featureIds: string[] = []): Promise<BoardUpkeep | undefined> {
  const read = createGitReader(root);
  const paths = gitFields(await read("diff", "--name-only", "-z", "--no-renames", targetSha, candidateSha, "--"))
    .filter(path => !isBoardMetadataPath(path));
  if (!paths.length) return;
  const board = await loadBoard(root).catch((): Board => ({ version: 1, rev: 0, features: [] }));
  const gap = await coverageGap(read, board);
  // Keep identity pairs intact. Never truncate a name into a different, bindable test.
  const changed = new Set(paths);
  const bindable = distinctTests(tests).filter(test => test.name.length <= 500 && test.file.length <= 500);
  const publicTests = [...bindable].sort((a, b) => Number(changed.has(b.file)) - Number(changed.has(a.file))).slice(0, 200);
  const added = await addedTests(root, targetSha, candidateSha, changed, bindable, board);
  const newTests = added.slice(0, 100);
  const omittedNewTests = added.length - newTests.length;
  // Git paths and JUnit XML cannot contain NUL. Redact the entire batch in one pass.
  const clean = (values: string[]) => values.length ? redact(values.join("\0")).split("\0") : [];
  const cleanTests = (list: TestIdentity[]) => {
    const fields = clean(list.flatMap(test => [test.file, test.name]));
    return list.map((_, i) => ({ file: fields[i * 2], name: fields[i * 2 + 1] }));
  };
  return {
    merges: [{
      taskNumber, candidateSha, ...(newTests.length && { featureIds, newTests: cleanTests(newTests) }),
      ...(omittedNewTests && { omittedNewTests }),
    }],
    changedPaths: clean(paths.slice(0, 200)),
    publicTests: cleanTests(publicTests),
    coverageGap: { ...gap, paths: clean(gap.paths) }, recipes: await runnerRecipes(root),
  };
}
