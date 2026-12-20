import { readFile, stat } from "node:fs/promises";
import type { Board, BoardView, TestIdentity } from "@ygg/protocol";
import { boardPath, loadBoard } from "./files.js";
import { createGitReader, gitFields, isBoardMetadataPath } from "./git.js";
import { coverageGap } from "./view.js";

// Only literal suggestions cross the prompt boundary. Never interpolate a package script.
const recipes = {
  bun: 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"',
  vitest: 'vitest run --reporter=junit --outputFile="$YGG_JUNIT_PATH"',
  jest: 'JEST_JUNIT_OUTPUT_FILE="$YGG_JUNIT_PATH" jest --reporters=default --reporters=jest-junit (requires jest-junit)',
  node: 'node --test --test-reporter=junit --test-reporter-destination="$YGG_JUNIT_PATH"',
  pytest: 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1',
  go: 'gotestsum --junitfile "$YGG_JUNIT_PATH" -- ./... (requires gotestsum)',
};

export async function runnerRecipes(root: string) {
  async function manifest(name: string) {
    try {
      const file = await boardPath(root, name);
      const info = await stat(file);
      if (info.isFile() && info.size <= 512 * 1024) return await readFile(file, "utf8");
    } catch { /* Missing or unsafe manifest. */ }
    return "";
  }
  const [pkg, python, go] = await Promise.all(["package.json", "pyproject.toml", "go.mod"].map(manifest));
  const suggestions: string[] = [];
  if (pkg) {
    try {
      const plan = JSON.parse(pkg);
      const scripts = Object.values(plan.scripts ?? {}).filter(value => typeof value === "string").join("\n");
      const deps = { ...plan.dependencies, ...plan.devDependencies };
      if (/^bun@/.test(plan.packageManager) || /\bbun\s+test\b/.test(scripts)) suggestions.push(recipes.bun);
      if (deps.vitest || /\bvitest\b/.test(scripts)) suggestions.push(recipes.vitest);
      if (deps.jest || /\bjest\b/.test(scripts)) suggestions.push(recipes.jest);
      if (/\bnode\s+--test\b/.test(scripts)) suggestions.push(recipes.node);
    } catch { /* Ignore malformed JSON. */ }
  }
  if (/\bpytest\b/.test(python)) suggestions.push(recipes.pytest);
  if (/^module\s+/m.test(go)) suggestions.push(recipes.go);
  return suggestions;
}

export type BoardUpkeep = {
  merges: { taskNumber: number; candidateSha: string }[];
  changedPaths: string[];
  publicTests: TestIdentity[];
  coverageGap: BoardView["coverageGap"];
  recipes: string[];
};

function distinctTests(tests: TestIdentity[]) {
  return [...new Map(tests.map(({ file, name }) => [JSON.stringify([file, name]), { file, name }])).values()];
}

export function combineUpkeep(previous: BoardUpkeep | undefined, next: BoardUpkeep): BoardUpkeep {
  if (!previous) return next;
  return {
    ...next, merges: [...previous.merges, ...next.merges],
    changedPaths: [...new Set([...previous.changedPaths, ...next.changedPaths])].slice(0, 200),
    publicTests: distinctTests([...previous.publicTests, ...next.publicTests]).slice(0, 200),
  };
}

export async function boardUpkeep(root: string, taskNumber: number, targetSha: string, candidateSha: string,
  tests: TestIdentity[], redact: (value: string) => string = value => value): Promise<BoardUpkeep | undefined> {
  const read = createGitReader(root);
  const paths = gitFields(await read("diff", "--name-only", "-z", "--no-renames", targetSha, candidateSha, "--"))
    .filter(path => !isBoardMetadataPath(path));
  if (!paths.length) return;
  const board = await loadBoard(root).catch((): Board => ({ version: 1, rev: 0, features: [] }));
  const gap = await coverageGap(read, board);
  // Keep identity pairs intact. Never truncate a name into a different, bindable test.
  const changed = new Set(paths);
  const publicTests = distinctTests(tests).filter(test => test.name.length <= 500 && test.file.length <= 500)
    .sort((a, b) => Number(changed.has(b.file)) - Number(changed.has(a.file))).slice(0, 200);
  // Git paths and JUnit XML cannot contain NUL. Redact the entire batch in one pass.
  const clean = (values: string[]) => values.length ? redact(values.join("\0")).split("\0") : [];
  const fields = clean(publicTests.flatMap(test => [test.file, test.name]));
  return {
    merges: [{ taskNumber, candidateSha }], changedPaths: clean(paths.slice(0, 200)),
    publicTests: publicTests.map((_, i) => ({ file: fields[i * 2], name: fields[i * 2 + 1] })),
    coverageGap: { ...gap, paths: clean(gap.paths) }, recipes: await runnerRecipes(root),
  };
}
