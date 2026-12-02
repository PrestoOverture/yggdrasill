import {
  boardSchema, DEFAULT_TEST_TIMEOUT_SEC, type Project, type WorkItem, type WorkItemCandidate, type WorkItemCheck,
  type WorkItemCheckSetup, type WorkItemHostCheck,
} from "@ygg/protocol";
import { mkdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { boardDir, boardFile, boardPath, within } from "../board/files.js";
import { BoardError, git, gitFields, gitLine, openRepository } from "../board/git.js";
import { countJUnitCases } from "../board/junit.js";
import { readChangedReport, reportStamp, runCommand } from "../board/run.js";
import { ApiError } from "../http/errors.js";
import { createIntegrationWorktree, discardSnapshotWorktree } from "../orchestration/worktrees.js";
import { confine, scratchEnvironment } from "./confinement.js";
import { candidateDiffFlags } from "./diff-flags.js";

const gitOptions = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
  "-c", "core.sparseCheckout=false", "-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost"];

export const targetRef = (item: WorkItem) => `refs/heads/${item.targetBranch}`;

export function targetTip(project: Project, item: WorkItem) {
  return gitLine(project.path, "rev-parse", "--verify", `${targetRef(item)}^{commit}`);
}

export function removeIntegration(project: Project, attempt: string) {
  return discardSnapshotWorktree(project.path, `integration-${attempt}`);
}

export class IntegrationConflict extends Error {
  constructor(readonly files: string[]) {
    super("The worker changes conflict with the target branch");
  }
}

async function pinnedCheck(project: Project, targetSha: string) {
  const entry = await gitLine(project.path, "ls-tree", targetSha, "--", boardFile);
  let board;
  if (entry) {
    const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
    if (!blob) throw new BoardError(409, "The target branch Board must be a regular file");
    const source = await git(project.path, "cat-file", "blob", blob);
    try {
      board = boardSchema.parse(JSON.parse(source));
    } catch {
      throw new BoardError(409, "The target branch has an invalid board.json");
    }
  }
  const command = board?.testCommand?.trim();
  return command ? {
    command,
    cwd: board?.testCwd ?? ".",
    timeoutSec: board?.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC,
    junitPath: board?.junitPath,
  } : undefined;
}

export async function buildCandidate(project: Project, item: WorkItem, attempt: string) {
  const { baseSha, tipSha } = item;
  if (!baseSha || !tipSha) throw new Error("Missing committed worker evidence");
  const targetSha = await targetTip(project, item);
  const check = await pinnedCheck(project, targetSha);
  const { path } = await createIntegrationWorktree(project.path, attempt, targetSha);
  try {
    await git(path, ...gitOptions, "-c", "rerere.enabled=false", "merge", "--no-commit", "--no-ff",
      "--no-autostash", "--no-overwrite-ignore", tipSha);
  } catch (error) {
    const files = gitFields(await git(path, "diff", "--name-only", "--diff-filter=U", "-z"));
    if (files.length) throw new IntegrationConflict(files);
    throw error;
  }

  const tree = await gitLine(path, "write-tree");
  const mergeHead = await gitLine(path, "rev-parse", "--verify", "MERGE_HEAD").catch(() => undefined);
  const candidateSha = await gitLine(path, ...gitOptions, "commit-tree", tree, "-p", targetSha,
    ...(mergeHead ? ["-p", tipSha] : []), "-m", `ygg integration: task #${item.number} (${attempt})`);
  await git(path, ...gitOptions, "reset", "--hard", candidateSha);
  const [stat, diffFlags] = await Promise.all([
    gitLine(path, "diff", "--shortstat", "--no-ext-diff", "--no-textconv", targetSha, candidateSha, "--"),
    candidateDiffFlags(path, targetSha, candidateSha),
  ]);
  await git(path, ...gitOptions, "update-ref", `refs/yggdrasill/candidates/${item.id}/${candidateSha}`, candidateSha);
  return { path, check, evidence: { baseSha, tipSha, targetSha, candidateSha, diffStat: stat.trim(), diffFlags } };
}

const setupCommands = [
  {
    lockfiles: ["bun.lock", "bun.lockb"],
    command: ["bun", "install", "--frozen-lockfile", "--ignore-scripts"],
    cacheArgs: (cache: string) => [`--cache-dir=${join(cache, "bun")}`],
  },
  {
    lockfiles: ["package-lock.json"],
    command: ["npm", "ci", "--ignore-scripts"],
    cacheArgs: (cache: string) => ["--cache", join(cache, "npm")],
  },
  {
    lockfiles: ["pnpm-lock.yaml"],
    command: ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts"],
    cacheArgs: (cache: string) => ["--store-dir", join(cache, "pnpm-store"), `--config.cache-dir=${join(cache, "pnpm")}`],
  },
] as const;

async function dependencySetup(path: string, directory: string, candidateSha: string) {
  const fromRoot = (name: string) => join(relative(path, directory), name);
  const names = setupCommands.flatMap(({ lockfiles }) => lockfiles.map(fromRoot));
  const entries = gitFields(await git(path, "--literal-pathspecs", "ls-tree", "-z", "--full-tree", candidateSha, "--", ...names));
  const committed = new Set(entries.filter(entry => /^100(?:644|755) blob /.test(entry))
    .map(entry => entry.slice(entry.indexOf("\t") + 1)));
  return setupCommands.find(({ lockfiles }) => lockfiles.some(name => committed.has(fromRoot(name))));
}

export function checkCandidate(project: Project, candidate: Awaited<ReturnType<typeof buildCandidate>>,
  dataDir: string, attempt: string, signal: AbortSignal, date: () => string, redact: (text: string) => string): Promise<WorkItemCheck> {
  return runCandidateCheck(candidate.path, candidate.evidence.candidateSha, candidate.check, signal, date, async () => {
    const boundary = await confine("integration-check", candidate.path, project.path, dataDir, attempt);
    if (!boundary?.setupLauncher) throw new Error("Missing integration filesystem sandbox");
    return { ...boundary, launcher: boundary };
  }, redact);
}

async function hostCheckScratch(attempt: string) {
  return join(await realpath(tmpdir()), `ygg-host-check-${attempt}`);
}

export async function removeHostCheck(attempt: string) {
  await rm(await hostCheckScratch(attempt), { recursive: true, force: true });
}

export async function checkHostCandidate(project: Project, candidate: WorkItemCandidate, attempt: string,
  signal: AbortSignal, date: () => string): Promise<WorkItemHostCheck> {
  const { candidateSha, targetSha, checks } = candidate;
  if (checks.outcome === "unavailable") return { outcome: "unavailable", candidateSha, boundary: "host" };
  try {
    const check = await pinnedCheck(project, targetSha);
    if (!check) throw new Error("Missing pinned check");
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
      async () => ({ env: await scratchEnvironment(scratch) }));
    return { ...result, boundary: "host" };
  } catch {
    const { command, cwd, timeoutSec } = checks;
    return {
      boundary: "host", candidateSha, command, cwd, timeoutSec, outcome: "error",
      exitCode: null, finishedAt: date(), failureKind: "runner", detail: "Could not prepare the host check checkout",
    };
  }
}

type Launcher = { command: string; args: string[] };
type CheckRuntime = {
  env: Awaited<ReturnType<typeof scratchEnvironment>>;
  launcher?: Launcher;
  setupLauncher?: Launcher;
  dispose?: () => Promise<void>;
};

async function runCandidateCheck(path: string, candidateSha: string, check: Awaited<ReturnType<typeof pinnedCheck>>,
  signal: AbortSignal, date: () => string, prepare: () => Promise<CheckRuntime>,
  redact?: (text: string) => string): Promise<WorkItemCheck> {
  if (!check) return { outcome: "unavailable", candidateSha };
  const { command, cwd, timeoutSec, junitPath } = check;
  const fields = { candidateSha, command, cwd, timeoutSec };
  let runtime: CheckRuntime | undefined;
  let phase: "setup" | "runner" = "runner";
  let setupEvidence: WorkItemCheckSetup | undefined;
  let tail: Buffer = Buffer.alloc(0);
  const output = (chunk: Buffer) => {
    if (redact) tail = Buffer.concat([tail, chunk]).subarray(-16384);
  };
  function diagnostic(reason: string) {
    const text = redact?.(tail.toString("utf8")).trim().slice(-4000);
    return text ? `${reason}\n\n${text}` : reason;
  }
  try {
    const directory = await boardDir(path, cwd);
    runtime = await prepare();
    // Keep the toolchain and locale available without passing server credential variables.
    const env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z_]+|TERM|CI|SystemRoot|ComSpec)$/i.test(key))),
      ...runtime.env,
    };
    phase = "setup";
    const setup = await dependencySetup(path, directory, candidateSha);
    if (setup) {
      const [executable, ...args] = setup.command;
      signal.throwIfAborted();
      const started = performance.now();
      let result: Awaited<ReturnType<typeof runCommand>> | undefined;
      try {
        result = await runCommand([executable, ...args, ...setup.cacheArgs(runtime.env.XDG_CACHE_HOME)], directory,
          undefined, timeoutSec * 1000, { env, launcher: runtime.setupLauncher, signal, output });
      } finally {
        const exitCode = result?.exitCode ?? null;
        setupEvidence = {
          command: setup.command.join(" "), durationMs: Math.round(performance.now() - started), exitCode,
          outcome: result?.timedOut ? "timed_out" : exitCode === null ? "error" : exitCode === 0 ? "passed" : "failed",
        };
      }
      if (result.exitCode !== 0) {
        const reason = result.timedOut ? `timed out after ${timeoutSec}s` :
          result.error ? `could not complete${redact ? `. ${redact(result.error)}` : ""}` : `exited with code ${result.exitCode}`;
        return {
          ...fields, outcome: result.exitCode === null ? "error" : "failed", exitCode: result.exitCode,
          finishedAt: date(), setup: setupEvidence, failureKind: "setup", detail: diagnostic(`Dependency setup with ${executable} ${reason}`),
        };
      }
      tail = Buffer.alloc(0);
    } else {
      setupEvidence = { outcome: "skipped" };
    }
    phase = "runner";
    // An install can create a report. Only a report written during the test phase counts.
    const reportRoot = junitPath === undefined ? runtime.env.TMPDIR : path;
    const reportName = junitPath ?? "report.xml";
    const report = await boardPath(reportRoot, reportName);
    const before = await reportStamp(report).catch(() => undefined);
    signal.throwIfAborted();
    const result = await runCommand(command, directory, report, timeoutSec * 1000, {
      env, launcher: runtime.launcher, signal, output,
    });
    const counts = await boardPath(reportRoot, reportName)
      .then(safeReport => readChangedReport(safeReport, before))
      .then(xml => xml === undefined ? undefined : countJUnitCases(xml))
      .catch(() => undefined);
    const finished = { ...fields, finishedAt: date(), setup: setupEvidence, ...(counts && { counts }) };
    const failed = counts?.failed ?? 0;
    if (result.exitCode === 0 && failed === 0) {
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
    const detail = diagnostic(`Test phase failed. ${reason}.${reportDetail}`);
    return { ...finished, outcome, exitCode: result.exitCode, failureKind, detail };
  } catch (error) {
    const reason = phase === "setup" ? "Could not complete dependency setup" : "Could not run the pinned Board check";
    const detail = diagnostic(error instanceof BoardError || error instanceof ApiError ? `${reason}. ${error.message}` : reason);
    return { ...fields, outcome: "error", exitCode: null, finishedAt: date(), setup: setupEvidence, failureKind: phase, detail };
  } finally {
    await runtime?.dispose?.();
  }
}
