import { basename } from "node:path/posix";
import { isDeepStrictEqual } from "node:util";
import type { WorkItemCandidateDiffFlags } from "@ygg/protocol";
import { testBodies } from "../board/body-hash.js";
import { boardFile } from "../board/files.js";
import { git, gitFields, readCommittedSource } from "../board/git.js";

const testDirectory = /(?:^|\/)(?:tests?|__tests__|__mocks__|specs?|__snapshots__)(?:\/|$)/;
const testFilename = /(?:^test_.+\.[^.]+$|[._-](?:tests?|specs?)\.[^.]+$|\.snap$)/;
const testConfig = /^(?:test|vitest|vite|jest|playwright(?:-ct)?|cypress|karma|wdio|ava)\.config\..+$/;
const testSupportConfig = /^(?:bunfig\.toml|vitest\.workspace\..+|jest\.setup\..+|pytest\.ini|conftest\.py|tox\.ini|\.mocharc(?:\..+)?|\.rspec)$/;
const testScript = /(?:^|\/)scripts\/(?:test|tests)(?:[._/-]|$)/;
const dependencyFiles = new Set([
  "package.json", "bun.lock", "bun.lockb", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml",
  "pnpm-workspace.yaml", "yarn.lock", "deno.json", "deno.jsonc", "deno.lock",
  "pyproject.toml", "Pipfile", "Pipfile.lock", "poetry.lock", "uv.lock", "setup.py", "setup.cfg",
  "Cargo.toml", "Cargo.lock", "go.mod", "go.sum", "go.work", "go.work.sum", "Gemfile", "Gemfile.lock",
  "composer.json", "composer.lock", "pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle",
  "settings.gradle.kts", "gradle.lockfile",
]);
const requirementsFile = /^requirements(?:[-_.].*)?\.txt$/;

const unreadableScripts = Symbol("unreadable scripts");

export function isTestPath(path: string): boolean {
  return testDirectory.test(path) || testFilename.test(basename(path));
}

async function packageScripts(root: string, sha: string, path: string): Promise<unknown> {
  const entry = await git(root, "--literal-pathspecs", "ls-tree", "-z", sha, "--", path);
  if (!entry) return;
  const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
  if (!blob) return unreadableScripts;
  try {
    const manifest = JSON.parse(await git(root, "cat-file", "blob", blob));
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return unreadableScripts;
    return manifest.scripts;
  } catch {
    return unreadableScripts;
  }
}

async function modifiesExistingTests(root: string, targetSha: string, candidateSha: string, file: string) {
  const [before, after] = await Promise.all([
    readCommittedSource(root, targetSha, file),
    readCommittedSource(root, candidateSha, file),
  ]);
  const previous = before === undefined ? undefined : testBodies(file, before);
  const current = after === undefined ? undefined : testBodies(file, after);
  // Keep the file-level flag when the parser cannot identify the tests.
  if (!previous || !current) return true;
  return [...previous].some(([key, count]) => (current.get(key) ?? 0) < count);
}

export async function candidateDiffEvidence(root: string, targetSha: string, candidateSha: string,
  { boardIsEntryPoint = true } = {}) {
  // List both paths of renames as deletions and additions so a move out of a test path still flags it.
  const changes = gitFields(await git(root, "diff", "--name-status", "--no-renames", "-z", targetSha, candidateSha, "--"));
  const paths: string[] = [];
  const changedTestFiles: string[] = [];
  let existingTestsModified = false;
  for (let index = 0; index < changes.length; index += 2) {
    const [status, path] = [changes[index], changes[index + 1]];
    paths.push(path);
    if (isTestPath(path)) {
      changedTestFiles.push(path);
      if (status !== "A" && !existingTestsModified) {
        existingTestsModified = status !== "M" || await modifiesExistingTests(root, targetSha, candidateSha, path);
      }
    }
  }
  const names = paths.map(path => basename(path));
  const dependencyFilesChanged = names.some(name => dependencyFiles.has(name) || requirementsFile.test(name));
  let testEntryPointsChanged = paths.some(path => (boardIsEntryPoint && path === boardFile) || testScript.test(path)) ||
    names.some(name => testConfig.test(name) || testSupportConfig.test(name));
  for (const path of paths) {
    if (testEntryPointsChanged) break;
    if (basename(path) !== "package.json") continue;
    const [before, after] = await Promise.all([packageScripts(root, targetSha, path), packageScripts(root, candidateSha, path)]);
    testEntryPointsChanged = before === unreadableScripts || after === unreadableScripts || !isDeepStrictEqual(before, after);
  }
  const diffFlags = {
    testsChanged: changedTestFiles.length > 0, dependencyFilesChanged, testEntryPointsChanged, existingTestsModified,
  } satisfies WorkItemCandidateDiffFlags;
  return { diffFlags, changedTestFiles };
}

export async function candidateDiffFlags(root: string, targetSha: string, candidateSha: string,
  options?: { boardIsEntryPoint?: boolean }) {
  return (await candidateDiffEvidence(root, targetSha, candidateSha, options)).diffFlags;
}
