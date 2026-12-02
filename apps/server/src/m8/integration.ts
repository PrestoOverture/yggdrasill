import { boardSchema, DEFAULT_TEST_TIMEOUT_SEC, type Project, type WorkItem, type WorkItemCheck, type WorkItemCheckSetup } from "@ygg/protocol";
import { join, relative } from "node:path";
import { boardDir, boardFile, boardPath } from "../board/files.js";
import { BoardError, git, gitFields, gitLine } from "../board/git.js";
import { countJUnitCases } from "../board/junit.js";
import { readChangedReport, reportStamp, runCommand } from "../board/run.js";
import { ApiError } from "../http/errors.js";
import { createIntegrationWorktree, discardSnapshotWorktree } from "../orchestration/worktrees.js";
import { confine } from "./confinement.js";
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

export async function buildCandidate(project: Project, item: WorkItem, attempt: string) {
  const { baseSha, tipSha } = item;
  if (!baseSha || !tipSha) throw new Error("Missing committed worker evidence");
  const targetSha = await targetTip(project, item);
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
  const check = command ? {
    command,
    cwd: board?.testCwd ?? ".",
    timeoutSec: board?.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC,
    junitPath: board?.junitPath,
  } : undefined;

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

export async function checkCandidate(project: Project, candidate: Awaited<ReturnType<typeof buildCandidate>>,
  dataDir: string, attempt: string, signal: AbortSignal, date: () => string, redact: (text: string) => string): Promise<WorkItemCheck> {
  const { path, check, evidence: { candidateSha } } = candidate;
  if (!check) return { outcome: "unavailable", candidateSha };
  const { command, cwd, timeoutSec, junitPath } = check;
  const fields = { candidateSha, command, cwd, timeoutSec };
  let boundary: Awaited<ReturnType<typeof confine>>;
  let phase: "setup" | "runner" = "runner";
  let setupEvidence: WorkItemCheckSetup | undefined;
  let tail: Buffer = Buffer.alloc(0);
  const output = (chunk: Buffer) => { tail = Buffer.concat([tail, chunk]).subarray(-16384); };
  function diagnostic(reason: string) {
    const text = redact(tail.toString("utf8")).trim().slice(-4000);
    return text ? `${reason}\n\n${text}` : reason;
  }
  try {
    const directory = await boardDir(path, cwd);
    boundary = await confine("integration-check", path, project.path, dataDir, attempt);
    if (!boundary?.setupLauncher) throw new Error("Missing integration filesystem sandbox");
    // Keep the toolchain and locale available without passing server credential variables.
    const env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z_]+|TERM|CI|SystemRoot|ComSpec)$/i.test(key))),
      ...boundary.env,
    };
    phase = "setup";
    const setup = await dependencySetup(path, directory, candidateSha);
    if (setup) {
      const [executable, ...args] = setup.command;
      signal.throwIfAborted();
      const started = performance.now();
      let result: Awaited<ReturnType<typeof runCommand>> | undefined;
      try {
        result = await runCommand([executable, ...args, ...setup.cacheArgs(boundary.env.XDG_CACHE_HOME)], directory,
          undefined, timeoutSec * 1000, { env, launcher: boundary.setupLauncher, signal, output });
      } finally {
        const exitCode = result?.exitCode ?? null;
        setupEvidence = {
          command: setup.command.join(" "), durationMs: Math.round(performance.now() - started), exitCode,
          outcome: result?.timedOut ? "timed_out" : exitCode === null ? "error" : exitCode === 0 ? "passed" : "failed",
        };
      }
      if (result.exitCode !== 0) {
        const reason = result.timedOut ? `timed out after ${timeoutSec}s` :
          result.error ? `could not complete. ${redact(result.error)}` : `exited with code ${result.exitCode}`;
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
    const reportRoot = junitPath === undefined ? boundary.env.TMPDIR : path;
    const reportName = junitPath ?? "report.xml";
    const report = await boardPath(reportRoot, reportName);
    const before = await reportStamp(report).catch(() => undefined);
    signal.throwIfAborted();
    const result = await runCommand(command, directory, report, timeoutSec * 1000, {
      env, launcher: boundary, signal, output,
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
      result.error ? `Check could not complete: ${redact(result.error)}` :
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
    await boundary?.dispose();
  }
}
