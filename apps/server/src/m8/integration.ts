import {
  DEFAULT_TEST_TIMEOUT_SEC, MAX_CHANGED_TEST_FILES, type Board, type Project, type WorkItemCommitMessage, type WorkItem, type WorkItemCandidate, type WorkItemCheck,
  type WorkItemCheckSetup, type WorkItemHostCheck,
} from "@ygg/protocol";
import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { boardDir, boardPath, committedBoard, within } from "../board/files.js";
import { boardFile, boardPosition, boardRef, optionalTip } from "../board/ref.js";
import { BoardError, git, gitFields, gitLine, openRepository, repositoryEnv } from "../board/git.js";
import { publicBindings } from "../board/groups.js";
import { validateReport, type JUnitCase } from "../board/junit.js";
import { createReportFolder, readReports, reportStamp } from "../board/reports.js";
import { runCommand } from "../board/run.js";
import { ApiError } from "../http/errors.js";
import { createIntegrationWorktree, discardSnapshotWorktree } from "../orchestration/worktrees.js";
import { confinedPnpmEnvironment } from "../package-managers.js";
import { commitIdentity, reserveCandidate } from "./candidate-record.js";
import { commitText, pathSubject } from "./commit-messages.js";
import { confine, scratchEnvironment } from "./confinement.js";
import { candidateDiffEvidence, isTestPath } from "./diff-flags.js";
import { goModules } from "./go-modules.js";
import { missingPythonPackage, pythonLack, pythonLacks, sourceOnlyReason, uvPackages, type Probe } from "./python-packages.js";
import { setupCache, type SetupCacheOptions } from "./setup-cache.js";
import { checkoutLayout, dependencyKey } from "./setup-inputs.js";

const gitOptions = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
  "-c", "core.sparseCheckout=false", "-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost"];

export const targetRef = (item: Pick<WorkItem, "targetBranch">) => `refs/heads/${item.targetBranch}`;

export function targetTip(project: Project, item: Pick<WorkItem, "targetBranch">) {
  return gitLine(project.path, "rev-parse", "--verify", `${targetRef(item)}^{commit}`);
}

export async function removeIntegration(project: Project, attempt: string, beforeRemove?: (path: string) => void) {
  await discardSnapshotWorktree(project.path, `integration-${attempt}`, beforeRemove);
  await discardSnapshotWorktree(project.path, `integration-${attempt}-control`, beforeRemove);
}

export class IntegrationConflict extends Error {
  /** `unmarked` explains each file that cannot hold both versions between markers. */
  constructor(readonly targetSha: string, readonly files: string[], readonly unmarked: { file: string; note: string }[]) {
    super("The worker changes conflict with the target branch");
  }
}

export class IntegrationConflictMarkers extends Error {
  constructor(readonly tipSha: string, readonly files: string[]) {
    super("The worker tip adds unresolved conflict markers");
  }
}

/** Reads an open merge with the target checked out. Deleted, binary and moved files get no conflict markers. */
async function unmarkedConflicts(path: string, targetSha: string, files: string[]) {
  const stages = new Set(gitFields(await git(path, "ls-files", "--unmerged", "-z")).map(entry => entry.slice(entry.indexOf("\t") - 1)));
  const unmarked: { file: string; note: string }[] = [];
  for (const file of files) {
    const target = stages.has(`2\t${file}`);
    const worker = stages.has(`3\t${file}`);
    if (target && worker) {
      const info = await lstat(join(path, file)).catch(() => undefined);
      if (info?.isFile() && /^<{7,}(?: |\r?$)/m.test(await Bun.file(join(path, file)).text())) continue;
      unmarked.push({ file, note: `cannot show both versions. Yours is in place. Read the target's with: git show ${targetSha}:<file>` });
    } else if (worker) {
      unmarked.push({ file, note: "was deleted on the target. Your changed version is in place. Delete it, or keep it if your change still matters" });
    } else if (target) {
      unmarked.push({ file, note: "was deleted by you and changed on the target. The target's version is in place. Keep it, or delete it if its change no longer matters" });
    } else {
      unmarked.push({ file, note: "was moved to different places on the two sides. Keep one of them" });
    }
  }
  return unmarked;
}

const markerPrefix = "^(<<<<<<<|>>>>>>>)";
const isMarker = /^(<<<<<<<|>>>>>>>)( |\r?$)/;
const markerDiffOptions = ["--no-renames", "--no-ext-diff", "--no-textconv", "--no-color"];

async function addedMarkerLines(root: string, from: string, tipSha: string, path: string) {
  const patch = await git(root, "--literal-pathspecs", "diff", ...markerDiffOptions, "--unified=0",
    "--output-indicator-new=+", from, tipSha, "--", path);
  const lines = new Set<number>();
  let tipLine: number | undefined;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) tipLine = Number(hunk[1]);
    else if (line.startsWith("diff --git ")) tipLine = undefined;
    else if (tipLine !== undefined && line.startsWith("+")) {
      if (isMarker.test(line.slice(1))) lines.add(tipLine);
      tipLine++;
    } else if (tipLine !== undefined && line.startsWith(" ")) {
      tipLine++;
    }
  }
  return lines;
}

async function conflictMarkerFiles(root: string, targetSha: string, baseSha: string, tipSha: string) {
  // Pickaxe matches the prefix only. The patch scan checks the suffix, including CRLF.
  const changed = gitFields(await git(root, "diff", ...markerDiffOptions, "--raw", "-z",
    `-G${markerPrefix}`, baseSha, tipSha, "--"));
  const files: string[] = [];
  for (let index = 0; index < changed.length && files.length < 50; index += 2) {
    if (!/^:\d{6} 100(?:644|755) /.test(changed[index])) continue;
    const path = changed[index + 1];
    const workerLines = await addedMarkerLines(root, baseSha, tipSha, path);
    if (!workerLines.size) continue;
    // A moved target may already contain this line, or may have deleted a marker
    // the worker merely inherited. The same tip line has to be added in both diffs.
    const targetLines = targetSha === baseSha ? workerLines : await addedMarkerLines(root, targetSha, tipSha, path);
    if ([...workerLines].some(line => targetLines.has(line))) {
      // Escape filenames whose literal spelling would be interpreted as a Windows path.
      files.push(/^(?:\\|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(path)
        ? path.replaceAll("%", "%25").replaceAll("\\", "%5C").replace(/^[a-z]:/i, prefix => `${prefix[0]}%3A`)
        : path);
    }
  }
  return files;
}

export function boardCheck(board: Board | undefined) {
  const command = board?.testCommand?.trim();
  return command ? {
    command,
    cwd: board?.testCwd ?? ".",
    timeoutSec: board?.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC,
    junitPath: board?.junitPath,
    ...(board?.language && { language: board.language }),
    bindings: publicBindings(board?.features ?? []),
  } : undefined;
}

export function changedPaths(root: string, from: string, to: string) {
  return git(root, "diff", "--name-only", "-z", "--no-renames", from, to, "--").then(gitFields);
}

export async function buildControl(project: Project, attempt: string, base: string, head: string, signal: AbortSignal,
  includeBoard = false) {
  signal.throwIfAborted();
  const { path } = await createIntegrationWorktree(project.path, `${attempt}-control`, base);
  // Only legacy candidates can carry a published Board different from their target.
  const paths = (await changedPaths(path, base, head)).filter(file => isTestPath(file) || (includeBoard && file === boardFile));
  if (!paths.length) return { path, sha: base };
  signal.throwIfAborted();
  const child = Bun.spawn(["git", "-C", path, ...gitOptions, "--literal-pathspecs", "restore",
    `--source=${head}`, "--staged", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    env: repositoryEnv(), stdin: new Blob(paths.map(file => file + "\0")), stdout: "ignore", stderr: "ignore",
  });
  if (await child.exited) throw new Error("Could not overlay the candidate test paths");
  const tree = await gitLine(path, "write-tree");
  const changed = await changedPaths(path, base, tree);
  const expected = new Set(paths);
  if (changed.length !== expected.size || changed.some(file => !expected.has(file))) {
    throw new Error("Overlay would change paths outside the candidate test changes");
  }
  const sha = await gitLine(path, ...gitOptions, "commit-tree", tree, "-p", base, "-m", "ygg falsification control");
  await git(path, ...gitOptions, "reset", "--hard", sha);
  return { path, sha };
}

export async function buildCandidate(project: Project, item: WorkItem, attempt: string, dataDir: string, signal: AbortSignal,
  message?: WorkItemCommitMessage, redact: (text: string) => string = text => text,
  moveWorker?: (targetSha: string, tree: string, unchanged: boolean) => Promise<string>) {
  let { baseSha, tipSha } = item;
  if (!baseSha || !tipSha) throw new Error("Missing committed worker evidence");
  // Every comparison below, including the later revert control, uses this same parent.
  // Once it lands, a subsequent rebuild follows the branch again.
  const targetSha = item.buildsOn && item.mergeFirst ? item.buildsOn.candidateSha : await targetTip(project, item);
  const buildsOn = item.buildsOn?.candidateSha === targetSha ? item.buildsOn : undefined;
  const markers = await conflictMarkerFiles(project.path, targetSha, baseSha, tipSha);
  if (markers.length) throw new IntegrationConflictMarkers(tipSha, markers);
  const sha = await optionalTip(project.path, boardRef(item.targetBranch));
  const position = sha ? await boardPosition(project.path, targetSha, sha) : undefined;
  if (position?.state === "diverged") {
    throw new BoardError(409, "The Board diverged from the branch. Resolve it on the Board before integrating");
  }
  const boardRefSha = sha || targetSha;
  const board = await committedBoard(project.path, boardRefSha);
  const check = boardCheck(board);
  const { path } = await createIntegrationWorktree(project.path, attempt, targetSha);
  let regeneration: string | undefined;
  try {
    if (moveWorker) {
      // Replacement candidates are siblings. Inferring a common ancestor here would replay
      // the rejected prerequisite too. Keep the target on side 2 for lockfile regeneration.
      await git(path, ...gitOptions, "merge-recursive", baseSha, "--", "HEAD", tipSha);
    } else {
      await git(path, ...gitOptions, "-c", "rerere.enabled=false", "merge", "--no-commit", "--no-ff",
        "--no-autostash", "--no-overwrite-ignore", tipSha);
    }
  } catch (error) {
    const files = gitFields(await git(path, "diff", "--name-only", "--diff-filter=U", "-z"));
    if (!files.length) throw error;
    // Regeneration replaces the conflicted lockfiles, even when it fails.
    const unmarked = await unmarkedConflicts(path, targetSha, files);
    const rebuilt = await regenerateLockfiles(project, path, files, dataDir, attempt, signal,
      board?.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC).catch(() => false);
    signal.throwIfAborted();
    if (!rebuilt) throw new IntegrationConflict(targetSha, files, unmarked);
    const names = [...new Set(files.map(file => basename(file)))].join(", ");
    regeneration = `Regenerated ${files.length === 1 ? "lockfile" : "lockfiles"} from merged manifests (${names}).`;
  }

  // A pin supplies settings and evidence only. Even a pre-upgrade worker or a
  // merge driver cannot publish, remove or change the branch's Board.
  if (await git(path, "diff", "--cached", "--name-only", "--no-renames", targetSha, "--", boardFile)) {
    await git(path, ...gitOptions, "restore", "--staged", `--source=${targetSha}`, "--", boardFile);
  }
  const tree = await gitLine(path, "write-tree");
  if (moveWorker) {
    const unchanged = !regeneration && await gitLine(path, "rev-parse", `${baseSha}^{tree}`) ===
      await gitLine(path, "rev-parse", `${targetSha}^{tree}`) && tree === await gitLine(path, "rev-parse", `${tipSha}^{tree}`);
    signal.throwIfAborted();
    tipSha = await moveWorker(targetSha, tree, unchanged);
    baseSha = targetSha;
    signal.throwIfAborted();
  }
  const identity = await commitIdentity(project.path);
  const { author, committer, identityFallback, signingRequested } = identity;
  const commit = {
    ...(message ?? { subject: pathSubject(await changedPaths(path, targetSha, tree), redact) }),
    author: { name: redact(author.name), email: redact(author.email) },
    committer: { name: redact(committer.name), email: redact(committer.email) },
    identityFallback, signingRequested,
  };
  const { candidateSha, recordSha } = await reserveCandidate(project.path,
    { task: item.id, attempt, tree, targetSha, tipSha, boardRefSha, buildsOn }, commitText(commit), identity);
  if (regeneration) {
    // Discard all installer side effects, including ignored files, before normal setup and checks.
    await discardSnapshotWorktree(project.path, `integration-${attempt}`);
    await createIntegrationWorktree(project.path, attempt, candidateSha);
  } else {
    await git(path, ...gitOptions, "reset", "--hard", candidateSha);
  }
  const [stat, { diffFlags, changedTestFiles }] = await Promise.all([
    gitLine(path, "diff", "--shortstat", "--no-ext-diff", "--no-textconv", targetSha, candidateSha, "--"),
    candidateDiffEvidence(path, targetSha, candidateSha),
  ]);
  return { path, tree, check, recordSha, withoutConflict: !regeneration,
    evidence: { commit, baseSha, tipSha, targetSha, buildsOn, boardRefSha, boardRev: board?.rev, candidateSha,
      diffStat: [stat.trim(), regeneration].filter(Boolean).join("\n"), diffFlags,
      changedTestFiles: changedTestFiles.sort().slice(0, MAX_CHANGED_TEST_FILES) } };
}

const setupCommands = [
  {
    lockfiles: ["bun.lock", "bun.lockb"],
    command: ["bun", "install", "--frozen-lockfile", "--ignore-scripts"],
    regenerate: ["bun", "install", "--lockfile-only", "--ignore-scripts"],
    cacheArgs: (cache: string) => [`--cache-dir=${join(cache, "bun")}`],
  },
  {
    lockfiles: ["package-lock.json"],
    command: ["npm", "ci", "--ignore-scripts"],
    regenerate: ["npm", "install", "--package-lock-only", "--ignore-scripts"],
    cacheArgs: (cache: string) => ["--cache", join(cache, "npm")],
  },
  {
    lockfiles: ["pnpm-lock.yaml"],
    command: ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts"],
    regenerate: ["pnpm", "install", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts"],
    cacheArgs: (cache: string) => ["--store-dir", join(cache, "pnpm-store"), `--config.cache-dir=${join(cache, "pnpm")}`],
  },
] as const;

// Keep the toolchain and locale available without passing server credential variables.
function checkEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z_]+|TERM|CI|SystemRoot|ComSpec)$/i.test(key)));
}

async function regularInput(root: string, file: string) {
  const path = join(root, file);
  const info = await lstat(path);
  return info.isFile() && info.nlink === 1 && await boardPath(root, file) === path;
}

async function regenerateLockfiles(project: Project, path: string, files: string[], dataDir: string, attempt: string,
  signal: AbortSignal, timeoutSec: number) {
  const installs = files.map(file => {
    const name = basename(file);
    const setup = setupCommands.find(entry => entry.lockfiles.some(lock => lock === name));
    return { file, setup, name };
  });
  if (installs.some(({ setup, name }) => !setup && name !== "yarn.lock")) return false;

  // Require a regular lockfile on both sides. Deletions and type changes need worker judgment.
  const stages = gitFields(await git(path, "ls-files", "--unmerged", "-z"));
  const regular = new Set(stages.filter(entry => /^100(?:644|755) /.test(entry))
    .map(entry => entry.slice(entry.indexOf("\t") - 1)));
  for (const file of files) {
    if (!regular.has(`2\t${file}`) || !regular.has(`3\t${file}`) ||
        !await regularInput(path, join(dirname(file), "package.json"))) return false;
  }
  await git(path, ...gitOptions, "--literal-pathspecs", "restore", "--ours", "--worktree", "--", ...files);
  const boundary = await confine("integration-check", path, project.path, dataDir, attempt);
  try {
    if (!boundary.setupLauncher) return false;
    const cache = boundary.env.XDG_CACHE_HOME;
    for (const { file, setup } of installs) {
      signal.throwIfAborted();
      const cwd = await boardDir(path, dirname(file));
      if (!await regularInput(path, file)) return false;
      const env: NodeJS.ProcessEnv = { ...checkEnvironment(), ...boundary.env,
        ...await confinedPnpmEnvironment(boundary.env.TMPDIR, path, cwd) };
      let command: [string, ...string[]];
      if (setup) {
        const [executable, ...args] = setup.regenerate;
        command = [executable, ...args, ...setup.cacheArgs(cache)];
      } else {
        // Yarn Classic and modern Yarn use different switches to disable builds.
        const header = await Bun.file(join(path, file)).slice(0, 1024).text();
        env.YARN_IGNORE_PATH = "1";
        env.YARN_CACHE_FOLDER = join(cache, "yarn");
        if (/^__metadata:/m.test(header)) {
          env.YARN_ENABLE_GLOBAL_CACHE = "false";
          env.YARN_ENABLE_IMMUTABLE_INSTALLS = "false";
          env.YARN_ENABLE_SCRIPTS = "false";
          command = ["yarn", "install", "--mode=skip-build"];
        } else {
          command = ["yarn", "install", "--ignore-scripts"];
        }
      }
      const result = await runCommand(command, cwd, undefined, timeoutSec * 1000,
        { env, launcher: boundary.setupLauncher, signal });
      if (result.exitCode !== 0 || result.timedOut) return false;
    }
    signal.throwIfAborted();
    for (const file of files) if (!await regularInput(path, file)) return false;
    await git(path, ...gitOptions, "--literal-pathspecs", "add", "--", ...files);
    return true;
  } finally {
    await boundary.dispose();
  }
}

async function dependencySetup(path: string, directory: string, candidateSha: string) {
  const fromRoot = (name: string) => join(relative(path, directory), name);
  const names = setupCommands.flatMap(({ lockfiles }) => lockfiles.map(fromRoot));
  const entries = gitFields(await git(path, "--literal-pathspecs", "ls-tree", "-z", "--full-tree", candidateSha, "--", ...names));
  const committed = new Set(entries.filter(entry => /^100(?:644|755) blob /.test(entry))
    .map(entry => entry.slice(entry.indexOf("\t") + 1)));
  for (const setup of setupCommands) {
    const lockfile = setup.lockfiles.find(name => committed.has(fromRoot(name)));
    if (lockfile) return { ...setup, lockfile };
  }
}

export function checkCandidate(project: Project, candidate: Awaited<ReturnType<typeof buildCandidate>>,
  dataDir: string, attempt: string, signal: AbortSignal, date: () => string, redact: (text: string) => string,
  onReport?: (cases: JUnitCase[]) => void): Promise<WorkItemCheck> {
  return checkConfinedCommit(project, candidate.path, candidate.evidence.candidateSha, candidate.check,
    dataDir, attempt, signal, date, onReport, redact);
}

export function checkConfinedCommit(project: Project, path: string, sha: string, check: ReturnType<typeof boardCheck>,
  dataDir: string, attempt: string, signal: AbortSignal, date: () => string,
  onReport: (cases: JUnitCase[]) => void = () => {}, redact?: (text: string) => string,
  cacheOptions?: SetupCacheOptions, onOutput?: (chunk: Buffer) => void, onTests?: () => void): Promise<WorkItemCheck> {
  return runCandidateCheck(path, sha, check, signal, date, async () => {
    const boundary = await confine("integration-check", path, project.path, dataDir, attempt);
    if (!boundary?.setupLauncher) throw new Error("Missing integration filesystem sandbox");
    return { ...boundary, launcher: boundary, cache: setupCache(boundary.serverData, project, path, cacheOptions) };
  }, redact, onReport, onOutput, onTests);
}

async function hostCheckScratch(attempt: string) {
  return join(await realpath(tmpdir()), `ygg-host-check-${attempt}`);
}

export async function removeHostCheck(attempt: string) {
  await rm(await hostCheckScratch(attempt), { recursive: true, force: true });
}

function hostCheckDetail(reason: string, next: string) {
  return `${reason} The Task is still ready and the candidate is awaiting merge. ${next}`;
}

function hostTestCases(count: number, status: "failing" | "skipped") {
  return `${count} ${status} test ${count === 1 ? "case" : "cases"}`;
}

export async function checkHostCandidate(project: Project, candidate: WorkItemCandidate, attempt: string,
  signal: AbortSignal, date: () => string, onReport?: (cases: JUnitCase[]) => void): Promise<WorkItemHostCheck> {
  const { candidateSha, targetSha, checks } = candidate;
  const rebuild = "Use Rebase & retest to build a new candidate after updating the Board test settings.";
  const { command, cwd, timeoutSec } = checks;
  if (!command || !cwd || !timeoutSec) {
    return { outcome: "unavailable", candidateSha, boundary: "host", detail: hostCheckDetail(
      "This candidate has no Board test command, so the host check did not run.", rebuild,
    ) };
  }
  let preparationDetail = hostCheckDetail("The host check could not read the Board test settings for this candidate.", rebuild);
  try {
    const check = boardCheck(await committedBoard(project.path, candidate.boardRefSha ?? targetSha));
    if (!check) throw new Error("Missing pinned check");
    preparationDetail = hostCheckDetail("The server could not prepare a temporary checkout for the host check. The test command never started.",
      "Check that the temporary directory is writable, has free space and is outside the repository, then try again. Use Rebase & retest if the candidate needs to be rebuilt.");
    const scratch = await hostCheckScratch(attempt);
    const { root, commonDir } = await openRepository(project.path);
    if (within(root, scratch) || within(commonDir, scratch)) {
      throw new Error("The host check needs a temporary directory outside the repository");
    }
    const path = join(scratch, "checkout");
    signal.throwIfAborted();
    await mkdir(scratch, { mode: 0o700 });
    await mkdir(path);
    // Give the candidate its own Git directory, index and refs. Fetch locally
    // without a remote or a shared object store.
    await git(path, "init", "--quiet", "--template=", `--object-format=${candidateSha.length === 64 ? "sha256" : "sha1"}`);
    await git(path, "-c", "protocol.file.allow=always", "fetch", "--no-tags", "--no-recurse-submodules", "--", project.path, candidateSha);
    await git(path, ...gitOptions, "checkout", "--detach", candidateSha);
    const result = await runCandidateCheck(path, candidateSha, check, signal, date,
      async () => ({ env: await scratchEnvironment(scratch) }), undefined, onReport);
    if (result.outcome === "passed" || result.outcome === "unavailable") return { ...result, boundary: "host" };
    if (result.outcome === "partial") {
      return { ...result, boundary: "host", detail: hostCheckDetail(
        `The host check finished with ${hostTestCases(result.counts.skipped, "skipped")}.`,
        "Review the skipped cases, or fix the conditions that caused them and run the host check again.",
      ) };
    }

    let detail: string;
    const lack = Object.values(pythonLacks).find(sentence => result.detail?.startsWith(sentence));
    if (lack) {
      detail = hostCheckDetail(lack, "Install what is missing or commit a uv.lock, then try again.");
    } else if (result.failureKind === "setup") {
      detail = hostCheckDetail(`${result.detail ?? "Dependency setup failed"}. The host check stopped before running the tests.`,
        "Check that the package manager and dependencies are available, then try again. Use Rebase & retest after fixing the lockfile.");
    } else if (result.outcome === "timed_out") {
      const failures = result.counts?.failed ? ` It recorded ${hostTestCases(result.counts.failed, "failing")}.` : "";
      detail = hostCheckDetail(`The host test command timed out after ${result.timeoutSec} seconds.${failures}`,
        "Check for slow or stuck tests before retrying. If you change the Board timeout, use Rebase & retest first.");
    } else if (result.failureKind === "tests") {
      detail = hostCheckDetail(`The host check reported ${hostTestCases(result.counts?.failed ?? 0, "failing")}.`,
        "Review the failures and send the Task a follow-up with what needs fixing. Run the host check again if the failure was temporary.");
    } else if (result.outcome === "failed") {
      detail = hostCheckDetail(`The host test command exited with code ${result.exitCode}. The report did not identify a failing test case.`,
        "Check the test command and required tools. Retry after fixing the host environment, or use Rebase & retest after changing the Board command.");
    } else {
      const reason = result.detail?.replace(/\.$/, "") ?? "The host could not complete the Board test command";
      detail = hostCheckDetail(`${reason}.`,
        `Check the command, working directory and required tools, then retry. ${rebuild}`);
    }
    return { ...result, boundary: "host", detail };
  } catch {
    return {
      boundary: "host", candidateSha, command, cwd, timeoutSec, outcome: "error",
      exitCode: null, finishedAt: date(), failureKind: "runner", detail: preparationDetail,
    };
  }
}

type Launcher = { command: string; args: string[] };
type CheckRuntime = {
  env: Awaited<ReturnType<typeof scratchEnvironment>>;
  launcher?: Launcher;
  setupLauncher?: Launcher;
  versionLauncher?: Launcher;
  cache?: ReturnType<typeof setupCache>;
  dispose?: () => Promise<void>;
};

async function packageManagerVersion(executable: string, path: string, cwd: string, timeoutMs: number,
  env: NodeJS.ProcessEnv, launcher: Launcher | undefined, signal: AbortSignal) {
  const resolved = Bun.which(executable, { PATH: env.PATH, cwd });
  if (!resolved) return;
  const canonical = await realpath(resolved);
  if (within(path, resolved) || within(path, canonical)) return;
  let version = "";
  const result = await runCommand([resolved, "--version"], cwd, undefined, timeoutMs, {
    env, launcher, signal, output: chunk => {
      if (version.length < 256) version += chunk.toString("utf8").slice(0, 256);
    },
  });
  version = version.trim();
  if (result.exitCode === 0 && /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(version)) {
    return { executable: canonical, version };
  }
}

async function runCandidateCheck(path: string, candidateSha: string, check: ReturnType<typeof boardCheck>,
  signal: AbortSignal, date: () => string, prepare: () => Promise<CheckRuntime>,
  redact?: (text: string) => string, onReport?: (cases: JUnitCase[]) => void,
  onOutput?: (chunk: Buffer) => void, onTests?: () => void): Promise<WorkItemCheck> {
  if (!check) return { outcome: "unavailable", candidateSha };
  const { command, cwd, timeoutSec, junitPath } = check;
  const fields = { candidateSha, command, cwd, timeoutSec };
  let runtime: CheckRuntime | undefined;
  let phase: "setup" | "runner" = "runner";
  let setupEvidence: WorkItemCheckSetup | undefined;
  let tail: Buffer = Buffer.alloc(0);
  /** The latest output of the current phase, to recognise why it failed. It isn't kept. */
  let recent = "";
  const output = (chunk: Buffer) => {
    onOutput?.(chunk);
    recent = (recent + chunk.toString("utf8")).slice(-16384);
    if (redact) tail = Buffer.concat([tail, chunk]).subarray(-16384);
  };
  function diagnostic(reason: string) {
    const text = redact?.(tail.toString("utf8")).trim().slice(-4000);
    return text ? `${reason}\n\n${text}` : reason;
  }
  try {
    const directory = await boardDir(path, cwd);
    runtime = await prepare();
    const stableEnv = checkEnvironment();
    const env = { ...stableEnv, ...runtime.env, ...await confinedPnpmEnvironment(runtime.env.TMPDIR, path, directory) };
    phase = "setup";
    const packages = await dependencySetup(path, directory, candidateSha);
    // A host check uses the person's Go as they have it.
    const go = !packages && runtime.setupLauncher
      ? await goModules(path, directory, candidateSha, runtime.env.TMPDIR, stableEnv) : undefined;
    // Asks uv and Python for facts before anything is installed. The network is closed to it.
    const probe: Probe = async (args, probeEnv, workingDirectory) => {
      let said = "";
      const result = await runCommand(args, workingDirectory, undefined, timeoutSec * 1000, {
        env: { ...env, ...probeEnv }, launcher: runtime!.launcher, signal,
        output: chunk => { if (said.length < 4096) said += chunk.toString("utf8"); },
      });
      return { exitCode: result.exitCode, output: said.trim() };
    };
    // With Go and Python in one folder, the command says which one is tested.
    const python = !packages && (!go || /\b(?:uv|pytest|python3?)\b/.test(command))
      ? await uvPackages({ root: path, directory, sha: candidateSha, scratch: runtime.env.TMPDIR, stableEnv, command, probe })
      : undefined;
    const modules = python ? undefined : go;
    const setup = packages ?? python ?? modules;
    if (setup) {
      const executable = packages ? packages.command[0] : python ? "uv" : "go";
      const installEnv = { ...env, ...modules?.setupEnv, ...python?.env };
      const cacheArgs = packages?.cacheArgs(runtime.env.XDG_CACHE_HOME) ?? [];
      const own = modules ?? python;
      // What needs the network.
      const fetch = python?.fetch ??
        [{ cwd: directory, command: [...(packages ?? modules!).command, ...cacheArgs] as [string, ...string[]] }];
      signal.throwIfAborted();
      const started = performance.now();
      const run = (step: (typeof fetch)[number], launcher: Launcher | undefined) => {
        signal.throwIfAborted();
        // The steps share the time of the phase.
        return runCommand(step.command, step.cwd, undefined, Math.max(1, started + timeoutSec * 1000 - performance.now()),
          { env: installEnv, launcher, signal, output });
      };
      let result: Awaited<ReturnType<typeof runCommand>> | undefined;
      let cacheEvidence: Extract<WorkItemCheckSetup, { command: string }>["cache"];
      try {
        let layout: ReturnType<typeof checkoutLayout> | undefined;
        let key: string | undefined;
        if (runtime.cache) {
          let fallbackReason = "Could not determine the package manager version";
          try {
            layout = checkoutLayout(path);
            if (own) {
              key = own.key();
              fallbackReason = "Install inputs are outside the supported layout";
            } else if (packages) {
              const manager = await packageManagerVersion(executable, path, directory, timeoutSec * 1000,
                env, runtime.versionLauncher, signal);
              if (manager) {
                key = dependencyKey(path, directory, cwd, layout, [...packages.command, ...packages.cacheArgs("<scratch>")],
                  packages.lockfile, manager.executable, manager.version, stableEnv);
                fallbackReason = "Install inputs are outside the supported layout";
              }
            }
          } catch {
            fallbackReason = "Could not verify the dependency inputs";
          }
          signal.throwIfAborted();
          cacheEvidence = await runtime.cache.restore(key, fallbackReason, own?.store);
        }
        signal.throwIfAborted();
        if (cacheEvidence?.mode === "warm") {
          result = { exitCode: 0, timedOut: false };
        } else {
          for (const step of fetch) {
            result = await run(step, runtime.setupLauncher);
            if (result.exitCode !== 0) break;
          }
          if (result!.exitCode === 0 && !signal.aborted && runtime.cache && key && layout) {
            // Kept now: no code of the project has run yet.
            python?.seal();
            const reason = await runtime.cache.save(key, layout, own?.store);
            if (reason && cacheEvidence?.mode === "cold") cacheEvidence = { mode: "fallback", reason };
          }
        }
        // The project's own code builds with the network closed, as in the tests.
        for (const step of python?.finish ?? []) {
          if (result!.exitCode !== 0) break;
          result = await run(step, runtime.launcher);
        }
      } finally {
        const exitCode = result?.exitCode ?? null;
        setupEvidence = {
          command: python?.command ?? (packages ?? modules!).command.join(" "),
          durationMs: Math.round(performance.now() - started), exitCode,
          outcome: result?.timedOut ? "timed_out" : exitCode === null ? "error" : exitCode === 0 ? "passed" : "failed",
          ...(cacheEvidence && { cache: cacheEvidence }),
        };
      }
      result = result!;
      if (result.exitCode !== 0) {
        const reason = result.timedOut ? `timed out after ${timeoutSec}s` :
          result.error ? `could not complete${redact ? `. ${redact(result.error)}` : ""}` : `exited with code ${result.exitCode}`;
        const unbuilt = python && sourceOnlyReason(recent);
        return {
          ...fields, outcome: result.exitCode === null ? "error" : "failed", exitCode: result.exitCode,
          finishedAt: date(), setup: setupEvidence, failureKind: "setup",
          detail: diagnostic(`Dependency setup with ${executable} ${reason}${unbuilt ? `. ${redact ? redact(unbuilt) : unbuilt}` : ""}`),
        };
      }
      tail = Buffer.alloc(0);
    } else {
      setupEvidence = { outcome: "skipped" };
    }
    phase = "runner";
    recent = "";
    onTests?.();
    // An install can create a report. Only a report written during the test phase counts.
    const reportRoot = junitPath === undefined ? runtime.env.TMPDIR : path;
    const reportName = junitPath ?? "report.xml";
    const report = await boardPath(reportRoot, reportName);
    const before = await reportStamp(report).catch(() => undefined);
    const reportDir = await createReportFolder(join(runtime.env.TMPDIR, "reports"));
    signal.throwIfAborted();
    const result = await runCommand(command, directory, report, timeoutSec * 1000, {
      env: { ...env, ...modules?.testEnv, ...python?.testEnv }, launcher: runtime.launcher, signal, output, reportDir: reportDir.path,
    });
    const testCwd = relative(path, directory);
    const { report: junit, problem } = await validateReport(() => readReports(path, testCwd, reportDir, before,
      () => boardPath(reportRoot, reportName)), path, testCwd, check.bindings, check.language);
    if (junit) onReport?.(junit.cases);
    const counts = junit?.counts;
    const finished = { ...fields, finishedAt: date(), setup: setupEvidence, ...(problem && { reportProblem: problem }), ...(counts && { counts }) };
    const failed = counts?.failed ?? 0;
    if (result.exitCode === 0 && failed === 0) {
      if (problem?.omissions) return { ...finished, outcome: "unavailable", exitCode: 0, detail: problem.text };
      if (counts?.skipped) return { ...finished, outcome: "partial", exitCode: 0, counts };
      return { ...finished, outcome: "passed", exitCode: 0 };
    }
    const outcome = result.timedOut ? "timed_out" : result.error ? "error" : "failed";
    const failureKind = failed > 0 ? "tests" : "runner";
    const reason = result.timedOut ? `Check timed out after ${timeoutSec}s` :
      result.error ? `Check could not complete${redact ? `: ${redact(result.error)}` : ""}` :
      result.exitCode === 0 ? `Check reported ${failed} failing test case(s) despite exiting with code 0` :
      `Check exited with code ${result.exitCode}`;
    const reportDetail = failureKind === "runner" ? " No failing test cases in a fresh JUnit report." : "";
    const names = redact && problem?.omissions && junit?.cases.flatMap(test => test.status === "failed" && test.name ? [test.name] : [])
      .slice(0, 5).map(name => JSON.stringify(redact(name).slice(0, 160)));
    const failing = names?.length ? ` Failing cases include ${names.join(", ")}.` : "";
    // A Go command sends its output into the report, so the reasons are there and not in the output.
    const said = redact ? (junit?.cases ?? []).filter(test => test.status === "failed" &&
      (test.packageFailure || (test.file?.endsWith(".go") && !tail.toString("utf8").trim())))
      .slice(0, 5).map(test => `\n\n${redact(test.name ?? "").slice(0, 160)}:\n${redact(test.message ?? "").slice(0, 600)}`).join("") : "";
    const lacking = !python && (missingPythonPackage.test(recent) ||
      junit?.cases.some(test => test.status === "failed" && missingPythonPackage.test(test.message ?? "")));
    const lack = lacking ? await pythonLack(path, directory, candidateSha, stableEnv).catch(() => undefined) : undefined;
    const detail = diagnostic(`${lack ? `${lack} ` : ""}Test phase failed. ${reason}.${reportDetail}${failing}${said}`);
    return { ...finished, outcome, exitCode: result.exitCode, failureKind, detail };
  } catch (error) {
    const reason = phase === "setup" ? "Could not complete dependency setup" : "Could not run the pinned Board check";
    const detail = diagnostic(error instanceof BoardError || error instanceof ApiError ? `${reason}. ${error.message}` : reason);
    return { ...fields, outcome: "error", exitCode: null, finishedAt: date(), setup: setupEvidence, failureKind: phase, detail };
  } finally {
    await runtime?.dispose?.();
  }
}
