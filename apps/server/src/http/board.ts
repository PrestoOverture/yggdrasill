import {
  boardVerdictRequestSchema, compileBoardScene, draftBoardRequestSchema, markBoardSeenRequestSchema,
  moveBoardFeatureRequestSchema, type Board, type Feature,
} from "@ygg/protocol";
import { readBoardActivity } from "../board/activity.js";
import { draftBoardPrompt } from "../board/draft-prompt.js";
import { loadBoard } from "../board/files.js";
import { BoardError, gitLine, isCommitId, openRepository } from "../board/git.js";
import { matchFeaturesByPaths } from "../board/pathspecs.js";
import { BoardRunConflictError, getRunningBoardRun, startBoardTestRun } from "../board/run.js";
import { createBoardSampleScene } from "../board/scene-sample.js";
import { boardStatePath, readBoardState, updateBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import { updateBoard } from "../board/write.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import { ApiError, readRequestBody } from "./errors.js";

type Verdict = "confirm" | "delete" | "move";
type ItemVerdict = "confirmItem" | "rejectItem";
type BoardAction = "view" | "scene" | "sampleScene" | "run" | "seen" | "draft" | Verdict | ItemVerdict;
type PublishBoard = (projectId: string, rev: number) => void;
type VerdictBody = { expectedRev: number; slot?: Feature["slot"] };

export async function handleBoard(
  request: Request, store: Store, id: string | undefined, action: BoardAction,
  { sessions, publishBoard, featureId, itemId, sampleId }: {
    sessions?: SessionManager; publishBoard?: PublishBoard; featureId?: string; itemId?: string; sampleId?: string;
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
    async function view(board: Board) {
      const state = readBoardState(await boardStatePath(repo));
      const activity = await readBoardActivity(repo, board.features, store, projectId);
      return createBoardView(repo.root, board, state, activity, getRunningBoardRun(repo));
    }

    if (action === "confirm" || action === "delete" || action === "move"
        || action === "confirmItem" || action === "rejectItem") {
      const input = await request.json().catch(() => undefined);
      const schema = action === "move" ? moveBoardFeatureRequestSchema : boardVerdictRequestSchema;
      const change = schema.safeParse(input);
      if (!change.success || !featureId) throw new ApiError(400, "Invalid board verdict");
      const target = decodeURIComponent(featureId);
      const item = itemId === undefined ? undefined : decodeURIComponent(itemId);
      const { expectedRev, slot }: VerdictBody = change.data;
      const { board, conflict } = await updateBoard(repo.root, expectedRev, ({ features }) => {
        const index = features.findIndex(feature => feature.id === target);
        if (index < 0) throw new BoardError(404, "Feature not found");
        if (action === "confirmItem" || action === "rejectItem") {
          applyItemVerdict(features[index], item, action);
        } else {
          applyVerdict(features, index, action, slot);
        }
      }, publish);
      return Response.json(await view(board), { status: conflict ? 409 : 200 });
    }

    if (action === "sampleScene") {
      if (!featureId || !sampleId) throw new ApiError(404, "Sample not found");
      return Response.json(await createBoardSampleScene(repo, decodeURIComponent(featureId), decodeURIComponent(sampleId)));
    }

    const board = await loadBoard(repo.root);
    if (action === "view") return Response.json(await view(board));
    if (action === "scene") {
      const facts = await view(board);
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
      return Response.json(compileBoardScene(facts, { hasTestCommand: Boolean(board.testCommand?.trim()), commitShasByFeature }));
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
    const { features } = await createBoardView(repo.root, board, { runs }, new Map());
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
      return Response.json({ error: itemId === undefined ? "Invalid feature ID" : "Invalid board item or feature ID" }, { status: 400 });
    }
    if (error instanceof BoardRunConflictError) {
      return Response.json({ runId: error.runId }, { status: 409 });
    }
    if (error instanceof ApiError) return error.toResponse();
    if (error instanceof BoardError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Unable to process board" }, { status: 500 });
  }
}

function applyVerdict(features: Feature[], index: number, action: Verdict, slot?: Feature["slot"]): void {
  const feature = features[index];
  if (action === "confirm" && !feature.confirmed) {
    feature.confirmed = true;
    for (const item of [...feature.behaviours, ...feature.samples]) delete item.proposed;
  }
  if (action === "delete") features.splice(index, 1);
  if (slot) {
    const occupant = features.find(other => other.slot.row === slot.row && other.slot.col === slot.col);
    if (occupant) occupant.slot = feature.slot;
    feature.slot = slot;
  }
}

function applyItemVerdict(feature: Feature, itemId: string | undefined, action: ItemVerdict): void {
  const matches = [feature.behaviours, feature.samples].flatMap(items =>
    items.flatMap((item, index) =>
      item.id === itemId && item.layer === "intent" && item.proposed === true ? [{ items, item, index }] : []));
  if (!matches.length) throw new BoardError(404, "Proposed intent not found");
  if (matches.length > 1) throw new BoardError(400, "Ambiguous proposed intent ID");
  const [{ items, item, index }] = matches;
  if (action === "confirmItem") delete item.proposed;
  else items.splice(index, 1);
}
