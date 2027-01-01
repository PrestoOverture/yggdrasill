import {
  commitBoardRequestSchema, resolveBoardRequestSchema,
  BOARD_SCENE_BASE_SEQ_HEADER, boardVerifyRequestSchema, draftBoardRequestSchema, markBoardSeenRequestSchema,
  moveBoardFeatureRequestSchema, rearrangeBoardGraphRequestSchema, type Board, type BoardPosition, type BoardState,
  type AgentChoice, type DraftBoardError, type DraftBoardResponse, type SessionInfo,
} from "@ygg/protocol";
import { boardSync } from "../board/ref.js";
import { syncBoard } from "../board/sync.js";
import { LandRefusal } from "../m8/land.js";
import { readBoardActivity } from "../board/activity.js";
import { draftBoardPrompt } from "../board/draft-prompt.js";
import { loadBoard } from "../board/files.js";
import { BoardError, gitLine, isCommitId, openRepository } from "../board/git.js";
import { assertBoardTestIdle, BoardRunConflictError, getRunningBoardRun, getRunningBoardVerify, startBoardTestRun } from "../board/run.js";
import { readBoardScene, type BoardM8Source } from "../board/scene-cache.js";
import { createBoardSampleScene } from "../board/scene-sample.js";
import { boardStatePath, readBoardState, updateBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import type { BoardVerifier } from "../board/verify.js";
import { requireBoardBranch, updateBoard } from "../board/write.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import { ApiError, readRequestBody } from "./errors.js";

type BoardAction = "commitBoard" | "resolveBoard" | "view" | "scene" | "sceneM8" | "sampleScene" | "run" | "verify" | "seen" | "draft" | "move" | "rearrangeGraph";
type PublishBoard = (projectId: string, rev: number) => void;

async function draftBoard(request: Request, store: Store, projectId: string, sessions: SessionManager) {
  const { profileId } = request.body ? await readRequestBody(request, draftBoardRequestSchema) : {};
  const state = store.m8.project(projectId);
  const choice: AgentChoice | undefined = profileId ? { profileId }
    : store.m8.effectiveSettings(state.settings).agents.orchestration.coordinator;
  if (!choice) throw new ApiError(409, "Select a coordinator in agent settings first", undefined, "coordinator_required");

  // Drafts stay separate from the conversation, even when using its coordinator.
  let launched: SessionInfo | undefined;
  try {
    const session = await sessions.createWithMcp({ projectId, profileId: choice.profileId, title: "Draft board" }, {
      model: choice.model,
      confirmedProvider: !profileId && state.provider ? { key: store.m8.providerKey, fingerprint: state.provider } : undefined,
      onLaunch: info => { launched = info; },
    });
    await sessions.prompt(session.id, draftBoardPrompt);
    return Response.json({
      sessionId: session.id, profileId: session.profileId, agentId: session.agentId, model: session.model,
    } satisfies DraftBoardResponse, { status: 201 });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return Response.json({
      error: sessions.failureReason(choice.profileId, error.message), code: error.code,
      profileId: choice.profileId, agentId: launched?.agentId, model: launched?.model ?? choice.model,
      sessionId: launched && store.getSession(launched.id)?.id,
    } satisfies DraftBoardError, { status: error.status });
  }
}

export async function handleBoard(
  request: Request, store: Store, id: string | undefined, action: BoardAction,
  { sessions, publishBoard, featureId, sampleId, verifier, m8 }: {
    sessions?: SessionManager; publishBoard?: PublishBoard; featureId?: string; sampleId?: string; verifier?: BoardVerifier;
    m8?: BoardM8Source;
  } = {},
): Promise<Response> {
  const project = id && store.getProject(id);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
  const projectId = project.id;

  try {
    if (action === "draft") {
      if (!sessions) throw new ApiError(503, "Session service is unavailable");
      return await draftBoard(request, store, projectId, sessions);
    }

    const repo = await openRepository(project.path);
    const publish = (rev: number) => publishBoard?.(projectId, rev);
    const verifications = () => store.m8.verifications.listAll(projectId);
    async function view(board: Board, state?: BoardState) {
      state ??= readBoardState(await boardStatePath(repo));
      const { active } = await readBoardActivity(repo, board.features, store, projectId);
      const result = await createBoardView(repo.root, board, state, active, getRunningBoardRun(repo), verifications(), getRunningBoardVerify(repo));
      result.boardSync = await boardSync(repo.root, result.head, board.rev);
      return result;
    }

    if (action === "commitBoard" || action === "resolveBoard") {
      const input = action === "commitBoard" ? await readRequestBody(request, commitBoardRequestSchema)
        : await readRequestBody(request, resolveBoardRequestSchema);
      const result = await syncBoard(store, project, input);
      publish(result.refRev ?? 0);
      return Response.json(result);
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
      const readyBindings = store.m8.tasks.list(projectId).flatMap(({ item, acceptance }) => {
        if (!acceptance || (item.state !== "ready" && item.state !== "landing")) return [];
        const frozen = store.m8.acceptance.get(projectId, acceptance.packageId)?.versions[acceptance.version - 1]?.privateReport.frozen;
        return frozen ? [frozen] : [];
      });
      return Response.json(await createBoardSampleScene(
        repo, decodeURIComponent(featureId), decodeURIComponent(sampleId), verifications(), verifier, projectId, readyBindings,
      ));
    }

    if (action === "scene" || action === "sceneM8") {
      const fresh = action === "scene" || new URL(request.url).searchParams.get("fresh") === "1";
      const { scene, base, revision } = await readBoardScene(repo, store, projectId, m8, { fresh });
      if (action === "scene") return Response.json(scene, { headers: { [BOARD_SCENE_BASE_SEQ_HEADER]: String(base.seq) } });
      if (revision === undefined) throw new ApiError(503, "Task service is unavailable");
      return Response.json({ base, revision, scene });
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
    if (error instanceof LandRefusal) {
      return Response.json({ error: error.message, ...error.details }, { status: 409 });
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
