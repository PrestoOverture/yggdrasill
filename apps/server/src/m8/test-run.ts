import { randomUUID } from "node:crypto";
import {
  DEFAULT_TEST_TIMEOUT_SEC, type Board, type BoardRun, type Project, type WorkItemCheck,
} from "@ygg/protocol";
import { loadBoard } from "../board/files.js";
import { git, gitLine, isBoardMetadataPath, openRepository, parsePorcelainDirtyFiles } from "../board/git.js";
import { recordedResults, type JUnitCase } from "../board/junit.js";
import { appendBoardRun, boardStatePath } from "../board/state.js";
import { runnerRecipes } from "../board/upkeep.js";
import { ApiError } from "../http/errors.js";
import { createIntegrationWorktree } from "../orchestration/worktrees.js";
import type { openM8Store } from "../store/m8.js";
import { boardCheck, checkConfinedCommit, removeIntegration } from "./integration.js";

const maxFailures = 20;
const maxNameLength = 300;
const maxMessageLength = 1500;
const maxOutputLength = 4000;
// Redacted before it is cut, so that no cut through a secret leaves a part of it.
const outputKept = 16 * 1024;

type Check = NonNullable<ReturnType<typeof boardCheck>>;

export type TestRunInput = { command?: string };
export type TestRunResult = {
  commit: string;
  command: string;
  cwd: string;
  outcome: WorkItemCheck["outcome"];
  exitCode: number | null;
  durationMs: number;
  counts?: { passed: number; failed: number; skipped: number };
  /** Why there are no numbers, or why they are incomplete. */
  reportProblem?: string;
  /** Why the run did not pass, such as a failed download. */
  detail?: string;
  /** Files of the person's checkout that differ from the commit. */
  uncommitted: number;
  recorded: boolean;
  failing: { name: string; file?: string; message?: string }[];
  omittedFailures: number;
  output: string;
};

const settingsOf = ({ command, cwd, junitPath }: Check) => JSON.stringify([command, cwd, junitPath ?? null]);

async function readBoard(root: string) {
  return loadBoard(root, { checkSamplePaths: false });
}

/**
 * Runs the tests for an answer: on a disposable checkout of the current commit, with the sandbox, environment and
 * phases of an automatic check. Nothing runs on the host and the person's checkout is only read.
 */
export function createTestRuns({ db, dataDir, date, redact, publishBoard }: {
  db: ReturnType<typeof openM8Store>; dataDir: string; date: () => string;
  redact: (text: string) => string; publishBoard: (projectId: string, rev: number) => void;
}) {
  const running = new Set<string>();

  async function settings(root: string, command: string | undefined) {
    let board: Board | undefined;
    let problem: unknown;
    try {
      board = await readBoard(root);
    } catch (error) {
      if ((error as { status?: number }).status !== 404) problem = error;
    }
    const configured = boardCheck(board);
    if (command === undefined || command === configured?.command) {
      if (problem) throw problem;
      if (configured) return { check: configured, configured: true };
      const recipes = await runnerRecipes(root);
      throw new ApiError(409, "The Board has no test command. Call this again with command, the project's own test command." +
        (recipes.length ? ` With a report of each test, for example: ${JSON.stringify(recipes)}` : ""));
    }
    const check: Check = {
      command, cwd: ".", timeoutSec: board?.testTimeoutSec ?? DEFAULT_TEST_TIMEOUT_SEC, junitPath: undefined,
      ...(board?.language && { language: board.language }), bindings: [],
    };
    return { check, configured: false };
  }

  /** Records the run on the Board like one by the button, if it ran the command that the Board still has. */
  async function record(project: Project, check: Check, id: string, startedAt: string, result: WorkItemCheck,
    cases: readonly JUnitCase[]) {
    const { exitCode, outcome } = result;
    // Only a command that ran to its end says something about the commit.
    if (exitCode === undefined || exitCode === null || outcome === "timed_out" ||
        (result.outcome === "failed" && result.failureKind === "setup")) return false;
    const board = await readBoard(project.path).catch(() => undefined);
    const current = boardCheck(board);
    if (!board || !current || settingsOf(current) !== settingsOf(check)) return false;
    const problem = result.reportProblem;
    const run: BoardRun = {
      id, commit: result.candidateSha, dirty: false, dirtyFiles: [], startedAt, exitCode,
      // Results that match no sample don't make a passing command a failed run.
      ...(problem && problem.kind !== "unmatched" && { error: problem.text }),
      ...(problem && { reportProblem: problem }),
      ...(exitCode !== 0 && !result.counts?.failed && { runnerError: true }),
      ...recordedResults(cases.map(test => test.message === undefined ? test : { ...test, message: redact(test.message) })),
    };
    appendBoardRun(await boardStatePath(await openRepository(project.path)), run);
    publishBoard(project.id, board.rev);
    return true;
  }

  async function execute(project: Project, input: TestRunInput, signal: AbortSignal,
    onStart: () => void): Promise<TestRunResult> {
    const { check, configured } = await settings(project.path, input.command);
    const sha = await gitLine(project.path, "rev-parse", "--verify", "HEAD^{commit}").catch(() => {
      throw new ApiError(409, "The project has no commit to run the tests on");
    });
    const status = await git(project.path, "--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1",
      "-z", "--untracked-files=all");
    const uncommitted = parsePorcelainDirtyFiles(status).filter(path => !isBoardMetadataPath(path)).length;
    signal.throwIfAborted();
    onStart();
    const id = randomUUID();
    // Saved first, so that the sweep at the next start removes the checkout of a killed server.
    const key = JSON.stringify(["answer", id]);
    db.commitTests.save(project.id, sha, key, { state: "running", id });
    const startedAt = date();
    const started = performance.now();
    let cases: JUnitCase[] = [];
    let tail: Buffer = Buffer.alloc(0);
    let result: WorkItemCheck;
    try {
      const { path } = await createIntegrationWorktree(project.path, id, sha);
      result = await checkConfinedCommit(project, path, sha, check, dataDir, id, signal, date, found => { cases = found; },
        undefined, undefined, chunk => { tail = Buffer.concat([tail, chunk]).subarray(-outputKept); });
    } finally {
      try {
        await removeIntegration(project, id);
        db.commitTests.stopped(project.id, sha, key, id);
      } catch {
        console.error(`Could not remove the test checkout ${id}. Will retry at startup.`);
      }
    }
    signal.throwIfAborted();
    const durationMs = Math.round(performance.now() - started);
    const recorded = configured && await record(project, check, id, startedAt, result, cases).catch(() => {
      console.error(`Could not record the test run ${id} on the Board`);
      return false;
    });
    const failed = cases.filter(test => test.status === "failed");
    const clip = (text: string, length: number) => {
      const safe = redact(text);
      return safe.length > length ? `${safe.slice(0, length)}…` : safe;
    };
    return {
      commit: sha, command: redact(check.command), cwd: check.cwd, outcome: result.outcome,
      exitCode: result.exitCode ?? null, durationMs,
      ...(result.counts && { counts: result.counts }),
      ...(result.reportProblem && result.reportProblem.kind !== "unmatched" && { reportProblem: result.reportProblem.text }),
      ...(result.detail && { detail: clip(result.detail, maxOutputLength) }),
      uncommitted, recorded,
      failing: failed.slice(0, maxFailures).map(({ name, file, suite, message }) => ({
        // A result without a file keeps the package or class that tells it apart.
        name: clip([!file && suite, name ?? "(unnamed test)"].filter(Boolean).join(" "), maxNameLength),
        ...(file && { file: redact(file) }),
        ...(message && { message: clip(message, maxMessageLength) }),
      })),
      omittedFailures: Math.max(0, failed.length - maxFailures),
      output: redact(tail.toString("utf8")).trim().slice(-maxOutputLength),
    };
  }

  return {
    async run(project: Project, input: TestRunInput, signal: AbortSignal, onStart: () => void) {
      if (running.has(project.id)) {
        throw new ApiError(409, "The tests of this project are already running. Wait for that result.");
      }
      running.add(project.id);
      try {
        return await execute(project, input, signal, onStart);
      } finally {
        running.delete(project.id);
      }
    },
  };
}
