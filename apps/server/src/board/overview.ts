import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join, posix } from "node:path";
import { isTestPath } from "../m8/diff-flags.js";
import { git, gitFields, isBoardMetadataPath, openRepository } from "./git.js";
import { runnerRecipes } from "./upkeep.js";

// What an agent sees of a repository that has no Board yet. It reads only what `inspect` would show: tracked files
// inside the project, through no link, with secrets redacted. The whole of it stays below `overviewLimit` bytes, so
// that it reaches the agent as one tool result.
export const overviewLimit = 9_000;
const readLimit = 60_000;
const readmeName = /^readme(?:[._-][\w-]+)*$/i;
const codeFile = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|kts|swift|cs|php|exs?|c|cc|cpp|scala|clj|lua|dart|sh|vue|svelte)$/i;

type Redact = (text: string, truncated: boolean) => string;

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** The text of a regular file at this path of the repository. Nothing where a link is on the way. */
async function source(root: string, file: string): Promise<{ text: string; truncated: boolean } | undefined> {
  const path = join(root, file);
  try {
    if (await realpath(path) !== path) return;
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile()) return;
      const buffer = Buffer.alloc(Math.min(info.size, readLimit));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const text = buffer.toString("utf8", 0, bytesRead);
      return text.includes("\0") ? undefined : { text, truncated: info.size > readLimit };
    } finally {
      await handle.close();
    }
  } catch {
    return; // Deleted since, or unreadable.
  }
}

/** The start of a text, no longer than `limit` bytes as the result's JSON writes it. */
function start(text: string, limit: number) {
  let used = 2;
  let end = 0;
  for (const character of text) {
    used += bytes(character) - 2;
    if (used > limit) break;
    end += character.length;
  }
  return text.slice(0, end);
}

type Folder = { path: string; count: number; files: string[]; folders: Map<string, Folder> };

const summary = (folder: Folder) => `${folder.path || "./"} (${folder.count} files)`;
const children = (folder: Folder) => [...folder.files, ...[...folder.folders.values()].map(summary)];
const cost = (lines: string[]) => lines.reduce((sum, line) => sum + bytes(line) + 1, 0);

/** Every path where they fit into `limit` bytes. Otherwise folders with counts, opened from the top while there is room. */
export function listPaths(paths: readonly string[], limit: number): string[] {
  if (bytes(paths) <= limit) return [...paths];
  const root: Folder = { path: "", count: 0, files: [], folders: new Map() };
  for (const path of paths) {
    const parts = path.split("/");
    let folder = root;
    folder.count++;
    for (let depth = 1; depth < parts.length; depth++) {
      let next = folder.folders.get(parts[depth - 1]);
      if (!next) folder.folders.set(parts[depth - 1],
        next = { path: `${parts.slice(0, depth).join("/")}/`, count: 0, files: [], folders: new Map() });
      folder = next;
      folder.count++;
    }
    folder.files.push(path);
  }
  const opened = new Set<Folder>();
  let left = limit;
  const queue = [root];
  for (const folder of queue) {
    const extra = cost(children(folder)) - (folder === root ? 0 : cost([summary(folder)]));
    if (extra > left) continue;
    left -= extra;
    opened.add(folder);
    queue.push(...[...folder.folders.values()].sort((a, b) => a.count - b.count));
  }
  if (!opened.has(root)) {
    // Even the top level is too long. The largest folders say most about it.
    const lines: string[] = [];
    const top = [...[...root.folders.values()].sort((a, b) => b.count - a.count).map(folder => [summary(folder), folder.count] as const),
      ...root.files.map(file => [file, 1] as const)];
    let shown = 0;
    let used = 60; // The last line.
    for (const [line, count] of top) {
      used += cost([line]);
      if (used > limit) break;
      lines.push(line);
      shown += count;
    }
    return [...lines, `… and ${root.count - shown} more files`];
  }
  const render = (folder: Folder): string[] => opened.has(folder)
    ? [...folder.files, ...[...folder.folders.values()].flatMap(render)] : [summary(folder)];
  return render(root);
}

/** The test scripts of the tracked package manifests and the runners that the tracked build files name. */
async function testSetup(root: string, files: readonly string[], limit: number, redact: Redact) {
  const tracked = new Set(files);
  const manifests = files.filter(file => posix.basename(file) === "package.json" && !file.split("/").includes("node_modules"))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b)).slice(0, 12);
  const scripts: { file: string; script: string; command: string }[] = [];
  for (const file of manifests) {
    try {
      for (const [script, command] of Object.entries(JSON.parse((await source(root, file))!.text).scripts ?? {})) {
        // Redacted before the cut, which could otherwise leave part of a secret.
        if (/^test(?::|$)/.test(script) && typeof command === "string") {
          scripts.push({ file: redact(file, false), script: redact(script, false), command: start(redact(command, false), 300) });
        }
      }
    } catch { /* Not a manifest. */ }
  }
  const makefile = tracked.has("Makefile") && /^test\s*:/m.test((await source(root, "Makefile"))?.text ?? "");
  const runners = [
    ...await runnerRecipes(root, tracked),
    ...(["pytest.ini", "conftest.py", "tests/conftest.py"].some(file => tracked.has(file)) ? ["pytest"] : []),
    ...(tracked.has("Cargo.toml") ? ["cargo test"] : []),
    ...(makefile ? ["make test"] : []),
  ];
  let used = 0;
  const fits = (value: unknown) => (used += bytes(value) + 1) <= limit;
  return { testScripts: scripts.filter(fits), testRunners: runners.filter(fits) };
}

export async function boardOverview(projectPath: string, redact: Redact = text => text) {
  const { root } = await openRepository(projectPath);
  const files = gitFields(await git(root, "ls-files", "-z", "--deduplicate")).filter(file => !isBoardMetadataPath(file));
  // Redacted as one text, as the other lists of paths are.
  const clean = (values: string[]) => values.length ? redact(values.join("\0"), false).split("\0") : [];
  const names = clean(files);
  const tests = names.filter(file => isTestPath(file) && codeFile.test(file));
  const setup = await testSetup(root, files, 1_600, redact);
  const readmes = files.filter(file => !file.includes("/") && readmeName.test(file))
    .sort((a, b) => Number(!/^readme(?:\.(?:md|markdown|rst|txt|adoc))?$/i.test(a)) -
      Number(!/^readme(?:\.(?:md|markdown|rst|txt|adoc))?$/i.test(b)) || a.length - b.length);
  let readme: { file: string; text: string; truncated: boolean } | undefined;
  for (const file of readmes) {
    const found = await source(root, file);
    if (found) {
      readme = { file, ...found };
      break;
    }
  }
  const overview = {
    note: "This project has no Board yet. Write with expectedRev: 0.",
    fileCount: files.length,
    ...(tests.length && { testFileCount: tests.length, testFiles: listPaths(tests, 2_000) }),
    ...(setup.testScripts.length && { testScripts: setup.testScripts }),
    ...(setup.testRunners.length && { testRunners: setup.testRunners }),
    files: listPaths(names, 2_500),
  };
  if (!readme) return overview;
  // The README gets what the rest leaves, with room for its own fields and the revision.
  const text = redact(readme.text, readme.truncated);
  const head = start(text, overviewLimit - bytes(overview) - bytes(readme.file) - 100);
  return { ...overview, readme: { file: readme.file, text: head, ...((readme.truncated || head.length < text.length) && { cut: true }) } };
}
