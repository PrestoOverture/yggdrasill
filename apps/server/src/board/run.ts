import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Board, BoardRun } from "@ygg/protocol";
import { boardDir, boardPath, isMissing } from "./files.js";
import { BoardError, git, gitLine, repositoryEnv, type Repository } from "./git.js";
import { parseJUnit } from "./junit.js";
import { boardStatePath, updateBoardState } from "./state.js";

const running = new Set<string>();

function runCommand(command: string, cwd: string, junitPath: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const grouped = process.platform !== "win32";
    const child = spawn(command, {
      shell: true, cwd, detached: grouped, stdio: "ignore",
      env: { ...repositoryEnv(), YGG_JUNIT_PATH: junitPath },
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        // Kill the shell and its children so a timed-out runner cannot write a late report.
        if (grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") reject(error);
      }
    }, timeoutMs);
    child.once("error", error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", code => {
      clearTimeout(timer);
      if (timedOut) reject(new BoardError(504, "Board test command timed out"));
      else if (code === null) reject(new BoardError(422, "Board test command was interrupted"));
      else resolve(code);
    });
  });
}

async function reportStamp(path: string): Promise<string | undefined> {
  try {
    const info = await stat(path, { bigint: true });
    if (!info.isFile()) throw new BoardError(422, "JUnit report must be a file");
    return [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function runBoardTests(repo: Repository, board: Board, timeoutMs = 120_000): Promise<BoardRun> {
  const { root, commonDir } = repo;
  if (!board.testCommand?.trim()) throw new BoardError(400, "Board has no test command");
  if (running.has(commonDir)) throw new BoardError(409, "Board tests are already running");
  running.add(commonDir);
  let temporaryDir: string | undefined;
  try {
    const cwd = board.testCwd !== undefined ? await boardDir(root, board.testCwd) : root;
    const statePath = await boardStatePath(repo);
    let report: string;
    if (board.junitPath !== undefined) {
      report = await boardPath(root, board.junitPath);
    } else {
      const directory = dirname(statePath);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      temporaryDir = await mkdtemp(join(directory, "junit-"));
      report = join(temporaryDir, "report.xml");
    }
    const before = await reportStamp(report);
    const [commit, status] = await Promise.all([
      gitLine(root, "rev-parse", "--verify", "HEAD"),
      git(root, "status", "--porcelain=v1", "-z", "--untracked-files=normal"),
    ]);
    const startedAt = new Date().toISOString();
    const exitCode = await runCommand(board.testCommand, cwd, report, timeoutMs);
    const dirty = status.length > 0 || commit !== await gitLine(root, "rev-parse", "--verify", "HEAD");
    const safeReport = board.junitPath === undefined
      ? await boardPath(commonDir, relative(commonDir, report))
      : await boardPath(root, board.junitPath);
    const after = await reportStamp(safeReport);
    if (after === undefined || after === before) {
      throw new BoardError(422, "Board test command did not write a new JUnit report");
    }

    const sampleFiles = board.features.flatMap(feature =>
      feature.samples.flatMap(sample => sample.test ? [sample.test.file] : []),
    );
    let results: BoardRun["results"];
    try {
      results = parseJUnit(await readFile(safeReport, "utf8"), root, {
        testCwd: board.testCwd,
        sampleFiles,
      });
    } catch {
      throw new BoardError(422, "Invalid JUnit report");
    }
    const run = { id: randomUUID(), commit, dirty, startedAt, exitCode, results };
    updateBoardState(statePath, state => state.runs.push(run));
    return run;
  } finally {
    running.delete(commonDir);
    if (temporaryDir) await rm(temporaryDir, { recursive: true, force: true });
  }
}
