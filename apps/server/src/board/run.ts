import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { mkdir, mkdtemp, open, rm, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import {
  DEFAULT_TEST_TIMEOUT_SEC, testTimeoutSecSchema, type Board, type BoardRun, type RunningBoardRun, type RunningBoardVerify,
} from "@ygg/protocol";
import { noBrowserEnv } from "../no-browser.js";
import { boardDir, boardPath, isMissing } from "./files.js";
import { BoardError, git, gitLine, parsePorcelainDirtyFiles, repositoryEnv, type Repository } from "./git.js";
import { recordedResults, validateReport } from "./junit.js";
import { createReportFolder, readReports } from "./reports.js";
import { appendBoardRun, boardStatePath } from "./state.js";

export class BoardRunConflictError extends BoardError {
  constructor(readonly id: string, readonly operation: "run" | "verify" = "run") {
    super(409, operation === "run" ? "Board tests are already running" : "Board verification is already running");
  }
}

type ActiveRun = RunningBoardRun & { promise: Promise<BoardRun> };

const activeRuns = new Map<string, ActiveRun>();
const activeVerifies = new Map<string, RunningBoardVerify>();

export function assertBoardTestIdle({ commonDir }: Pick<Repository, "commonDir">) {
  const run = activeRuns.get(commonDir);
  if (run) throw new BoardRunConflictError(run.id);
  const verify = activeVerifies.get(commonDir);
  if (verify) throw new BoardRunConflictError(verify.id, "verify");
}

export function claimBoardVerify(repo: Repository, verify: RunningBoardVerify) {
  assertBoardTestIdle(repo);
  activeVerifies.set(repo.commonDir, verify);
  return () => activeVerifies.delete(repo.commonDir);
}

export function getRunningBoardVerify(repo: Pick<Repository, "commonDir">) {
  return activeVerifies.get(repo.commonDir);
}

export function getRunningBoardRun(repo: Pick<Repository, "commonDir">): RunningBoardRun | undefined {
  const active = activeRuns.get(repo.commonDir);
  return active ? { id: active.id, startedAt: active.startedAt } : undefined;
}

type CommandOutcome = {
  exitCode: number | null;
  timedOut: boolean;
  error?: string;
};

type CommandOptions = {
  output?: (chunk: Buffer) => void;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  launcher?: { command: string; args: string[]; stopSandbox?: () => Promise<void> };
  /** Where the command can write several reports. */
  reportDir?: string;
};

export function runCommand(command: string | readonly [string, ...string[]], cwd: string, junitPath: string | undefined, timeoutMs: number,
  { output, signal, env, launcher, reportDir }: CommandOptions = {}): Promise<CommandOutcome> {
  return new Promise((resolve, reject) => {
    const grouped = process.platform !== "win32";
    const [executable, ...args] = typeof command === "string"
      ? launcher ? ["/bin/sh", "-c", command] : [command]
      : command;
    const child = spawn(launcher?.command ?? executable, launcher ? [...launcher.args, executable, ...args] : args, {
      shell: !launcher && typeof command === "string", cwd, detached: grouped,
      stdio: output ? ["ignore", "pipe", "pipe"] : "ignore",
      env: {
        ...(env ?? repositoryEnv()), ...noBrowserEnv, ...(junitPath !== undefined && { YGG_JUNIT_PATH: junitPath }),
        ...(reportDir !== undefined && { YGG_JUNIT_DIR: reportDir }),
      },
    });
    if (output) {
      child.stdout?.on("data", output);
      child.stderr?.on("data", output);
    }
    let timedOut = false;
    let settled = false;
    const finish = (outcome: CommandOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      resolve(outcome);
    };
    const kill = () => {
      try {
        // Stop the shell and its children so they cannot write a late report.
        if (!launcher?.stopSandbox && grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", kill);
          reject(error);
        }
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    signal?.addEventListener("abort", kill, { once: true });
    if (signal?.aborted) kill();
    child.once("error", error => {
      finish({ exitCode: null, timedOut, error: error.message });
    });
    // A detached server can hold either output pipe open after the shell
    // exits. Stop it on exit, then drain the pipes before reading the report.
    const drained = output && new Promise<void>(resolve => child.once("close", () => resolve()));
    child.once("exit", async code => {
      if (launcher?.stopSandbox) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", kill);
        try { await launcher.stopSandbox(); }
        catch (error) { reject(error); return; }
      }
      if (drained) await drained;
      if (timedOut) {
        finish({ exitCode: null, timedOut: true });
      } else if (code === null) {
        finish({ exitCode: null, timedOut: false, error: `${junitPath === undefined ? "Setup" : "Board test"} command was interrupted` });
      } else {
        finish({ exitCode: code, timedOut: false });
      }
    });
  });
}

function fileStamp(info: BigIntStats): string {
  if (!info.isFile()) throw new BoardError(422, "JUnit report must be a file");
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
}

export async function reportStamp(path: string): Promise<string | undefined> {
  try {
    return fileStamp(await stat(path, { bigint: true }));
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function readChangedReport(path: string, before: string | undefined): Promise<string | undefined> {
  // A check can replace the report path. Inspect the opened file and avoid blocking on a FIFO.
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
    if (!isMissing(error)) throw error;
  });
  if (!file) return;
  try {
    if (fileStamp(await file.stat({ bigint: true })) !== before) return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

function resolveBoardTestTimeout(
  board: Pick<Board, "testTimeoutSec">,
  overrideTimeoutMs?: number,
): { timeoutMs: number; timeoutSec: number } {
  if (overrideTimeoutMs !== undefined) {
    return { timeoutMs: overrideTimeoutMs, timeoutSec: overrideTimeoutMs / 1000 };
  }
  const timeoutSec = board.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC;
  return { timeoutMs: timeoutSec * 1000, timeoutSec };
}

export type StartBoardTestRunOptions = {
  timeoutMs?: number;
  onFinish?: (run?: BoardRun) => void | Promise<void>;
};

export async function startBoardTestRun(
  repo: Repository,
  board: Board,
  options: StartBoardTestRunOptions = {},
): Promise<{ runId: string; startedAt: string; done: Promise<BoardRun> }> {
  const { root, commonDir } = repo;
  assertBoardTestIdle(repo);
  const testCommand = board.testCommand?.trim();
  if (!testCommand) throw new BoardError(400, "Board has no test command");
  if (board.testTimeoutSec !== undefined && !testTimeoutSecSchema.safeParse(board.testTimeoutSec).success) {
    throw new BoardError(400, "Board testTimeoutSec must be an integer between 10 and 3600");
  }
  const cwd = board.testCwd !== undefined ? await boardDir(root, board.testCwd) : root;
  const configuredReport = board.junitPath !== undefined ? await boardPath(root, board.junitPath) : undefined;
  const statePath = await boardStatePath(repo);

  assertBoardTestIdle(repo);

  const id = randomUUID();
  const startedAt = new Date().toISOString();
  const { timeoutMs, timeoutSec } = resolveBoardTestTimeout(board, options.timeoutMs);
  const bindings = board.features.flatMap(feature =>
    feature.samples.flatMap(sample => sample.test ? [sample.test] : []),
  );

  const done = Promise.resolve().then(async (): Promise<BoardRun> => {
    let temporaryDir: string | undefined;
    let recordedRun: BoardRun | undefined;
    try {
      const directory = dirname(statePath);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      temporaryDir = await mkdtemp(join(directory, "junit-"));
      const report = configuredReport ?? join(temporaryDir, "report.xml");
      const reportDir = await createReportFolder(join(temporaryDir, "reports"));
      const before = await reportStamp(report);
      const [commit, status] = await Promise.all([
        gitLine(root, "rev-parse", "--verify", "HEAD"),
        git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all"),
      ]);
      const dirtyFiles = parsePorcelainDirtyFiles(status);
      const outcome = await runCommand(testCommand, cwd, report, timeoutMs, { reportDir });
      const headAfter = await gitLine(root, "rev-parse", "--verify", "HEAD").catch(() => commit);
      const headChanged = commit !== headAfter;
      const dirty = dirtyFiles.length > 0 || headChanged;
      const { report: junit, problem } = await validateReport(() => readReports(root, board.testCwd, reportDir, async () => {
        const safeReport = board.junitPath === undefined
          ? await boardPath(repo.commonDir, relative(repo.commonDir, report))
          : await boardPath(repo.root, board.junitPath);
        return readChangedReport(safeReport, before);
      }), root, board.testCwd, bindings, board.language);
      // Results that match no sample don't make a passing command a failed run.
      const reportError = problem?.kind === "unmatched" ? undefined : problem?.text;
      const error = outcome.timedOut ? undefined : outcome.error ?? reportError;
      const run: BoardRun = {
        id,
        commit,
        dirty,
        ...(headChanged ? {} : { dirtyFiles }),
        startedAt,
        exitCode: outcome.exitCode,
        ...(outcome.timedOut ? { timedOut: true, timeoutSec } : {}),
        ...(error ? { error } : {}),
        ...(problem && { reportProblem: problem }),
        ...(outcome.exitCode !== 0 && !junit?.counts.failed && { runnerError: true }),
        ...recordedResults(junit?.cases ?? []),
      };
      appendBoardRun(statePath, run);
      recordedRun = run;
      return run;
    } finally {
      if (activeRuns.get(commonDir)?.id === id) activeRuns.delete(commonDir);
      if (temporaryDir) await rm(temporaryDir, { recursive: true, force: true }).catch(() => {});
      try {
        await options.onFinish?.(recordedRun);
      } catch {
        // Ignore post-run notification failures.
      }
    }
  });

  activeRuns.set(commonDir, { id, startedAt, promise: done });
  return { runId: id, startedAt, done };
}

export async function runBoardTests(repo: Repository, board: Board, timeoutMs?: number): Promise<BoardRun> {
  const { done } = await startBoardTestRun(repo, board, { timeoutMs });
  return done;
}
