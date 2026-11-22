import { markBoardSeenRequestSchema } from "@ygg/protocol";
import { loadBoard } from "../board/files.js";
import { BoardError, gitLine, isCommitId, openRepository } from "../board/git.js";
import { runBoardTests } from "../board/run.js";
import { boardStatePath, readBoardState, updateBoardState } from "../board/state.js";
import { createBoardView } from "../board/view.js";
import type { Store } from "../store/index.js";

export async function handleBoard(request: Request, store: Store, id: string | undefined,
  action: "view" | "run" | "seen"): Promise<Response> {
  const project = store.listProjects().find(project => project.id === id);
  if (!project) return Response.json({ error: "Project not found" }, { status: 404 });

  try {
    const repo = await openRepository(project.path);
    const board = await loadBoard(repo.root);
    if (action === "run") return Response.json(await runBoardTests(repo, board));

    const statePath = await boardStatePath(repo);
    if (action === "view") {
      return Response.json(await createBoardView(repo.root, board, readBoardState(statePath)));
    }

    const seen = markBoardSeenRequestSchema.safeParse(await request.json().catch(() => undefined));
    if (!seen.success || !isCommitId(seen.data.commit)
        || !await gitLine(repo.root, "rev-parse", "--verify", `${seen.data.commit}^{commit}`).catch(() => undefined)) {
      return Response.json({ error: "Expected an event cursor and a project commit" }, { status: 400 });
    }
    updateBoardState(statePath, state => {
      state.lastSeen = { ...seen.data, ts: new Date().toISOString() };
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof BoardError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Unable to process board" }, { status: 500 });
  }
}
