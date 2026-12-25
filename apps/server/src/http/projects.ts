import { isAbsolute } from "node:path";
import { addProjectRequestSchema } from "@ygg/protocol";
import { openRepository } from "../board/git.js";
import type { Store } from "../store/index.js";

export async function postProject(request: Request, store: Store): Promise<Response> {
  const body = addProjectRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return Response.json({ error: "Expected a project path" }, { status: 400 });

  const repo = isAbsolute(body.data.path) && await openRepository(body.data.path).catch(() => undefined);
  if (!repo) {
    return Response.json(
      { error: "Path must be an absolute, existing Git repository root" },
      { status: 400 },
    );
  }

  const { project, created } = store.addProject(repo.root, repo.commonDir);
  return Response.json({ ...project, waiting: store.m8.waiting(project.id) }, { status: created ? 201 : 200 });
}
