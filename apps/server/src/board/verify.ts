import { randomUUID } from "node:crypto";
import type { BoardRun, BoardVerifyRequest, Feature, Project } from "@ygg/protocol";
import { candidateDiffFlags, isTestPath } from "../m8/diff-flags.js";
import { falsificationRecord, falsifyCommit, finishedWithReport, identifiedCases } from "../m8/falsification.js";
import { boardCheck, checkConfinedCommit, removeIntegration } from "../m8/integration.js";
import { createIntegrationWorktree } from "../orchestration/worktrees.js";
import type { Store } from "../store/index.js";
import { committedBoard, validateRelativeBoardPath } from "./files.js";
import { BoardError, git, gitFields, gitLine, isBoardMetadataPath, type Repository } from "./git.js";
import type { JUnitCase } from "./junit.js";
import { assertBoardTestIdle, claimBoardVerify, getRunningBoardVerify } from "./run.js";
import { appendBoardRun, boardStatePath } from "./state.js";
import { makeBoardVerification } from "./verification.js";

export async function defaultVerifyBase(root: string, head: string, feature: Pick<Feature, "paths">) {
  if (feature.paths.length) {
    const commits = await git(root, "log", "--first-parent", "--full-history", "--format=%H", head, "--", ...feature.paths);
    for (const commit of commits.trim().split("\n").filter(Boolean)) {
      const parent = await gitLine(root, "rev-parse", "--verify", `${commit}^1`).catch(() => undefined);
      const paths = gitFields(await git(root, "diff-tree", "--root", "--diff-merges=first-parent",
        "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", commit, "--", ...feature.paths));
      if (paths.some(path => !isTestPath(path) && !isBoardMetadataPath(path))) {
        if (parent) return parent;
        break;
      }
    }
  }
  throw new BoardError(400, "No first-parent base for this feature. Provide a base commit");
}

async function prepareBoardVerify(repo: Repository, request: BoardVerifyRequest) {
  assertBoardTestIdle(repo);
  const head = await gitLine(repo.root, "rev-parse", "--verify", "HEAD");
  const board = await committedBoard(repo.root, head);
  const feature = board?.features.find(feature => feature.id === request.featureId);
  const sample = feature?.samples.find(sample => sample.id === request.sampleId);
  if (!board || !feature || !sample) throw new BoardError(404, "Sample not found in the committed Board");
  if (!sample.test) throw new BoardError(400, "The sample has no bound test");
  validateRelativeBoardPath(sample.test.file);
  const check = boardCheck(board);
  if (!check) throw new BoardError(400, "Board has no test command");
  const baseSha = request.baseSha ?? await defaultVerifyBase(repo.root, head, feature);
  if (request.baseSha && (
    await gitLine(repo.root, "cat-file", "-t", baseSha).catch(() => undefined) !== "commit" ||
    !(await git(repo.root, "merge-base", "--is-ancestor", baseSha, head).then(() => true, () => false))
  )) {
    throw new BoardError(400, "The base must be an ancestor of HEAD");
  }
  return { board, check, head, baseSha, statePath: await boardStatePath(repo) };
}

export function createBoardVerifier(store: Store, dataDir: string) {
  const active = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let stopped = false;
  const date = () => new Date().toISOString();
  function assertAcceptingRequests() {
    if (stopped) throw new BoardError(503, "Board verification is shutting down");
  }

  return {
    async availability(repo: Repository, request: BoardVerifyRequest) {
      let disabledReason: string | null = null;
      try {
        await prepareBoardVerify(repo, request);
        assertAcceptingRequests();
        assertBoardTestIdle(repo);
      } catch (error) {
        disabledReason = error instanceof BoardError ? error.message : "Unable to process board";
      }
      return { disabledReason, runningVerify: getRunningBoardVerify(repo) };
    },
    async start(project: Project, repo: Repository, request: BoardVerifyRequest, publish: (rev: number) => void) {
      const { board, check, head, baseSha, statePath } = await prepareBoardVerify(repo, request);
      assertAcceptingRequests();
      const { featureId, sampleId } = request;
      const id = randomUUID();
      const startedAt = date();
      const release = claimBoardVerify(repo, { id, startedAt, featureId, sampleId, head, baseSha });
      const controller = new AbortController();
      const { signal } = controller;
      const done = Promise.resolve().then(async () => {
        let results: JUnitCase[] | undefined;
        let run: BoardRun | undefined;
        let falsification;
        try {
          signal.throwIfAborted();
          const checkout = await createIntegrationWorktree(project.path, id, head);
          const checks = await checkConfinedCommit(project, checkout.path, head, check, dataDir, id, signal, date,
            cases => { results = cases; });
          const flags = await candidateDiffFlags(repo.root, baseSha, head, { boardIsEntryPoint: false });
          if (finishedWithReport(checks) && results) {
            run = { id, startedAt, commit: head, source: "verify", dirty: false,
              exitCode: "exitCode" in checks ? checks.exitCode : null,
              results: identifiedCases(results).map(({ message, ...result }) => result) };
          }
          if (!results || !run) {
            falsification = falsificationRecord(date, "error", checks.outcome === "timed_out" ?
              "The confined HEAD check timed out" : "The confined HEAD check did not complete with a fresh JUnit report");
          } else if (flags.testEntryPointsChanged) {
            falsification = falsificationRecord(date, "declined", "The verification range changes test entry points or runner configuration");
          } else {
            falsification = await falsifyCommit(project, id, baseSha, head, check, results, dataDir, signal, date);
          }
        } catch {
          falsification = falsificationRecord(date, "error", "Could not prepare or run the confined HEAD check");
        }
        if (signal.aborted) return;
        const evidence = await makeBoardVerification(repo.root, board, undefined, [], run ?? { id, commit: head, results: [] },
          falsification, undefined, { featureId, sampleId });
        store.m8.verifications.set(project.id, id, evidence);
        if (run) appendBoardRun(statePath, run);
      }).catch(() => console.error(`Could not save Board verification ${id}`)).finally(async () => {
        await removeIntegration(project, id).catch(() => console.error(`Could not remove Board verification checkout ${id}`));
        active.delete(id);
        release();
        const latest = await gitLine(repo.root, "rev-parse", "--verify", "HEAD")
          .then(sha => committedBoard(repo.root, sha)).catch(() => undefined);
        publish(latest?.rev ?? board.rev);
      });
      active.set(id, { controller, done });
      publish(board.rev);
      return { verifyId: id };
    },
    async shutdown() {
      stopped = true;
      for (const { controller } of active.values()) controller.abort();
      await Promise.allSettled([...active.values()].map(({ done }) => done));
    },
  };
}

export type BoardVerifier = ReturnType<typeof createBoardVerifier>;
