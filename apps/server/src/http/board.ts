import {
  boardVerdictRequestSchema, draftBoardRequestSchema, markBoardSeenRequestSchema,
  moveBoardFeatureRequestSchema, type Board, type Feature,
} from "@ygg/protocol";
import { readBoardActivity } from "../board/activity.js";
import { draftBoardPrompt } from "../board/draft-prompt.js";
import { loadBoard } from "../board/files.js";
import { BoardError, gitLine, isCommitId, openRepository } from "../board/git.js";
import { BoardRunConflictError, getRunningBoardRun, startBoardTestRun } from "../board/run.js";
import { boardStatePath, readBoardState, updateBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import { updateBoard } from "../board/write.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import { ApiError } from "./errors.js";

type Verdict = "confirm" | "delete" | "move";
type BoardAction = "view" | "run" | "seen" | "draft" | Verdict;
type PublishBoard = (projectId: string, rev: number) => void;
type VerdictBody = { expectedRev: number; slot?: Feature["slot"] };

export async function handleBoard(
  request: Request, store: Store, id: string | undefined, action: BoardAction,
  { sessions, publishBoard, featureId }: {
    sessions?: SessionManager; publishBoard?: PublishBoard; featureId?: string;
  } = {},
): Promise<Response> {
  const project = id && store.getProject(id);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
  const projectId = project.id;

  try {
    if (action === "draft") {
      const draft = draftBoardRequestSchema.safeParse(await request.json().catch(() => undefined));
      if (!draft.success) throw new ApiError(400, "Invalid request body");
      if (!sessions) throw new ApiError(503, "Session service is unavailable");
      const session = await sessions.createWithMcp({
        projectId, profileId: draft.data.profileId, title: "Draft board",
      });
      await sessions.prompt(session.id, draftBoardPrompt);
      return Response.json({ sessionId: session.id }, { status: 201 });
    }

    const repo = await openRepository(project.path);
    const publish = (rev: number) => publishBoard?.(projectId, rev);
    async function view(board: Board) {
      const state = readBoardState(await boardStatePath(repo));
      const activity = await readBoardActivity(repo, board.features, store, projectId);
      return createBoardView(repo.root, board, state, activity, getRunningBoardRun(repo));
    }

    if (action === "confirm" || action === "delete" || action === "move") {
      const input = await request.json().catch(() => undefined);
      const schema = action === "move" ? moveBoardFeatureRequestSchema : boardVerdictRequestSchema;
      const change = schema.safeParse(input);
      if (!change.success || !featureId) throw new ApiError(400, "Invalid board verdict");
      const target = decodeURIComponent(featureId);
      const { expectedRev, slot }: VerdictBody = change.data;
      const { board, conflict } = await updateBoard(repo.root, expectedRev, ({ features }) => {
        const index = features.findIndex(feature => feature.id === target);
        if (index < 0) throw new BoardError(404, "Feature not found");
        applyVerdict(features, index, action, slot);
      }, publish);
      return Response.json(await view(board), { status: conflict ? 409 : 200 });
    }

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
    updateBoardState(statePath, state => {
      state.lastSeen = { ...seen.data, ts: new Date().toISOString() };
    });
    if (publishBoard) publish((await loadBoard(repo.root)).rev);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof URIError) return Response.json({ error: "Invalid feature ID" }, { status: 400 });
    if (error instanceof BoardRunConflictError) {
      return Response.json({ runId: error.runId }, { status: 409 });
    }
    if (error instanceof BoardError || error instanceof ApiError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Unable to process board" }, { status: 500 });
  }
}

function applyVerdict(features: Feature[], index: number, action: Verdict, slot?: Feature["slot"]): void {
  const feature = features[index];
  if (action === "confirm") feature.confirmed = true;
  if (action === "delete") features.splice(index, 1);
  if (slot) {
    const occupant = features.find(other => other.slot.row === slot.row && other.slot.col === slot.col);
    if (occupant) occupant.slot = feature.slot;
    feature.slot = slot;
  }
}
