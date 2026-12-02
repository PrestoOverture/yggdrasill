import { join } from "node:path";
import { boardSchema, DEFAULT_TEST_TIMEOUT_SEC, type Project, type WorkItem, type WorkItemCheck } from "@ygg/protocol";
import { boardDir, boardFile, boardPath } from "../board/files.js";
import { BoardError, git, gitFields, gitLine } from "../board/git.js";
import { runCommand } from "../board/run.js";
import { ApiError } from "../http/errors.js";
import { createIntegrationWorktree, discardSnapshotWorktree } from "../orchestration/worktrees.js";
import { confine } from "./confinement.js";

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
  const diffStat = (await gitLine(path, "diff", "--shortstat", "--no-ext-diff", "--no-textconv", targetSha, candidateSha, "--")).trim();
  await git(path, ...gitOptions, "update-ref", `refs/yggdrasill/candidates/${item.id}/${candidateSha}`, candidateSha);
  return { path, check, evidence: { baseSha, tipSha, targetSha, candidateSha, diffStat } };
}

export async function checkCandidate(project: Project, candidate: Awaited<ReturnType<typeof buildCandidate>>,
  dataDir: string, attempt: string, signal: AbortSignal, date: () => string, redact: (text: string) => string): Promise<WorkItemCheck> {
  const { path, check, evidence: { candidateSha } } = candidate;
  if (!check) return { outcome: "unavailable", candidateSha };
  const { command, cwd, timeoutSec, junitPath } = check;
  const fields = { candidateSha, command, cwd, timeoutSec };
  let boundary: Awaited<ReturnType<typeof confine>>;
  let tail: Buffer = Buffer.alloc(0);
  try {
    const directory = await boardDir(path, cwd);
    boundary = await confine("integration-check", path, project.path, dataDir, attempt);
    if (!boundary) throw new Error("Missing integration filesystem sandbox");
    const report = junitPath === undefined ? join(boundary.env.TMPDIR, "report.xml") : await boardPath(path, junitPath);
    // Keep the toolchain and locale available without passing server credential variables.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z_]+|TERM|CI|SystemRoot|ComSpec)$/i.test(key)));
    const result = await runCommand(command, directory, report, timeoutSec * 1000, {
      env: { ...env, ...boundary.env }, launcher: boundary, signal,
      output(chunk) {
        tail = Buffer.concat([tail, chunk]).subarray(-16384);
      },
    });
    const output = redact(tail.toString("utf8")).trim().slice(-4000);
    if (result.exitCode === 0) return { ...fields, outcome: "passed", exitCode: 0, finishedAt: date() };
    const outcome = result.timedOut ? "timed_out" : result.error ? "error" : "failed";
    const reason = result.timedOut ? `Check timed out after ${timeoutSec}s` :
      result.error ? "Check could not complete" : `Check exited with code ${result.exitCode}`;
    const detail = output ? `${reason}\n\n${output}` : reason;
    return { ...fields, outcome, exitCode: result.exitCode, finishedAt: date(), detail };
  } catch (error) {
    const detail = error instanceof BoardError || error instanceof ApiError ? error.message : "Could not run the pinned Board check";
    return { ...fields, outcome: "error", exitCode: null, finishedAt: date(), detail };
  } finally {
    await boundary?.dispose();
  }
}
