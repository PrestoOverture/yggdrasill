import {
  boardVerifyRequestSchema, compileBoardScene, draftBoardRequestSchema, markBoardSeenRequestSchema,
  moveBoardFeatureRequestSchema, rearrangeBoardGraphRequestSchema, type Board, type BoardPosition, type BoardState,
} from "@ygg/protocol";
import { acceptanceSceneConcerns } from "../acceptance/board-evidence.js";
import { readBoardActivity } from "../board/activity.js";
import { draftBoardPrompt } from "../board/draft-prompt.js";
import { loadBoard } from "../board/files.js";
import { BoardError, gitLine, isCommitId, openRepository } from "../board/git.js";
import { matchFeaturesByPaths } from "../board/pathspecs.js";
import { assertBoardTestIdle, BoardRunConflictError, getRunningBoardRun, getRunningBoardVerify, startBoardTestRun } from "../board/run.js";
import { createBoardSampleScene } from "../board/scene-sample.js";
import { boardStatePath, readBoardState, updateBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import type { BoardVerifier } from "../board/verify.js";
import { requireBoardBranch, updateBoard } from "../board/write.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import { ApiError, readRequestBody } from "./errors.js";

type BoardAction = "view" | "scene" | "sampleScene" | "run" | "verify" | "seen" | "draft" | "move" | "rearrangeGraph";
type PublishBoard = (projectId: string, rev: number) => void;

export async function handleBoard(
  request: Request, store: Store, id: string | undefined, action: BoardAction,
  { sessions, publishBoard, featureId, sampleId, verifier }: {
    sessions?: SessionManager; publishBoard?: PublishBoard; featureId?: string; sampleId?: string; verifier?: BoardVerifier;
  } = {},
): Promise<Response> {
  const project = id && store.getProject(id);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
  const projectId = project.id;

  try {
    if (action === "draft") {
      const draft = await readRequestBody(request, draftBoardRequestSchema);
      if (!sessions) throw new ApiError(503, "Session service is unavailable");
      const session = await sessions.createWithMcp({
        projectId, profileId: draft.profileId, title: "Draft board",
      });
      await sessions.prompt(session.id, draftBoardPrompt);
      return Response.json({ sessionId: session.id }, { status: 201 });
    }

    const repo = await openRepository(project.path);
    const publish = (rev: number) => publishBoard?.(projectId, rev);
    const verifications = () => store.m8.verifications.listAll(projectId);
    async function view(board: Board, state?: BoardState) {
      state ??= readBoardState(await boardStatePath(repo));
      const activity = await readBoardActivity(repo, board.features, store, projectId);
      return createBoardView(repo.root, board, state, activity, getRunningBoardRun(repo), verifications(), getRunningBoardVerify(repo));
    }

    if (action === "move") {
      const change = moveBoardFeatureRequestSchema.safeParse(await request.json().catch(() => undefined));
      if (!change.success || !featureId) throw new ApiError(400, "Invalid feature move");
      const target = decodeURIComponent(featureId);
      const { expectedRev, ...position } = change.data;
      const { board, conflict } = await updateBoard(repo.root, expectedRev, board => {
        moveFeature(board, target, position);
      }, publish, "move feature");
      return Response.json(await view(board), { status: conflict ? 409 : 200 });
    }

    if (action === "rearrangeGraph") {
      const { expectedRev } = await readRequestBody(request, rearrangeBoardGraphRequestSchema);
      const { board, conflict } = await updateBoard(repo.root, expectedRev, "rearrangeGraph", publish);
      return Response.json(await view(board), { status: conflict ? 409 : 200 });
    }

    if (action === "sampleScene") {
      if (!featureId || !sampleId) throw new ApiError(404, "Sample not found");
      return Response.json(await createBoardSampleScene(
        repo, decodeURIComponent(featureId), decodeURIComponent(sampleId), verifications(), verifier, projectId,
      ));
    }

    if (action === "verify") {
      assertBoardTestIdle(repo);
      if (!verifier) throw new ApiError(503, "Board verification service is unavailable");
      const input = await readRequestBody(request, boardVerifyRequestSchema);
      return Response.json(await verifier.start(project, repo, input, publish), { status: 202 });
    }
    if (action === "run") assertBoardTestIdle(repo);

    const board = await loadBoard(repo.root);
    if (action === "view") return Response.json(await view(board));
    if (action === "scene") {
      const state = readBoardState(await boardStatePath(repo));
      const facts = await view(board, state);
      const commitShasByFeature = new Map<string, string[]>();
      const changed = new Set(facts.sinceLastSeen?.changedFeatureIds);
      const features = facts.features.filter(feature => changed.has(feature.id));
      for (const { sha, files } of facts.sinceLastSeen?.commits ?? []) {
        for (const id of await matchFeaturesByPaths(repo.root, files, features, facts.head)) {
          const shas = commitShasByFeature.get(id) ?? [];
          shas.push(sha);
          commitShasByFeature.set(id, shas);
        }
      }
      const acceptanceConcerns = await acceptanceSceneConcerns(repo.root, facts.head, facts.features, verifications(), state.lastSeen?.commit);
      return Response.json(compileBoardScene(facts, {
        hasTestCommand: Boolean(board.testCommand?.trim()), commitShasByFeature, acceptanceConcerns,
      }));
    }
    if (action === "run") {
      const started = await startBoardTestRun(repo, board, {
        onFinish: async () => {
          if (!publishBoard) return;
          const rev = await loadBoard(repo.root).then(current => current.rev, () => board.rev);
          publish(rev);
        },
      });
      started.done.catch(() => {});
      return Response.json({ runId: started.runId }, { status: 202 });
    }

    const statePath = await boardStatePath(repo);
    const seen = markBoardSeenRequestSchema.safeParse(await request.json().catch(() => undefined));
    if (!seen.success || !isCommitId(seen.data.commit)
        || !await gitLine(repo.root, "rev-parse", "--verify", `${seen.data.commit}^{commit}`).catch(() => undefined)) {
      return Response.json({ error: "Expected an event cursor and a project commit" }, { status: 400 });
    }
    const { runs } = readBoardState(statePath);
    const { features } = await createBoardView(repo.root, board, { runs }, new Map(), undefined, verifications());
    const sampleStatuses = features.flatMap(({ id: featureId, samples }) =>
      samples.map(({ id: sampleId, status }) => ({ featureId, sampleId, status })));
    updateBoardState(statePath, state => {
      state.lastSeen = { ...seen.data, ts: new Date().toISOString(), sampleStatuses };
    });
    if (publishBoard) publish((await loadBoard(repo.root)).rev);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof URIError) {
      if (action === "sampleScene") return Response.json({ error: "Invalid sample or feature ID" }, { status: 400 });
      return Response.json({ error: "Invalid feature ID" }, { status: 400 });
    }
    if (error instanceof BoardRunConflictError) {
      return Response.json(error.operation === "run" ? { runId: error.id } : { verifyId: error.id }, { status: 409 });
    }
    if (error instanceof ApiError) return error.toResponse();
    if (error instanceof BoardError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Unable to process board" }, { status: 500 });
  }
}

function moveFeature(board: Board, featureId: string, position: BoardPosition): void {
  const feature = board.features.find(entry => entry.id === featureId);
  if (!feature) throw new BoardError(404, "Feature not found");
  requireBoardBranch(board, position.branchId);
  if (position.place > (board.rowSpans?.[position.branchId]?.length ?? 0)) {
    throw new BoardError(400, "Feature move must target an allocated place or the next place");
  }
  const occupant = board.features.find(other => other.branchId === position.branchId && other.place === position.place);
  if (occupant) Object.assign(occupant, { branchId: feature.branchId, place: feature.place });
  Object.assign(feature, position);
}
