import { randomUUID } from "node:crypto";
import {
  createPresetRequestSchema, createRunRequestSchema, updatePresetRequestSchema, validatedPresetSchema,
  type Preset,
} from "@ygg/protocol";
import {
  discardWorktree, findWorktreeProject, mergeWorktree, WorktreeError,
} from "../orchestration/worktrees.js";
import { getWorkerTask, type RunEngine } from "../orchestration/runs.js";
import type { Store } from "../store/index.js";
import { ApiError } from "./errors.js";

function route(
  method: string,
  pathname: string,
  handle: (request: Request, id: string) => Response | Promise<Response>,
) {
  return {
    method, pattern: new URLPattern({ pathname }),
    async handle(request: Request, params: Record<string, string | undefined>): Promise<Response> {
      try {
        const id = decodeURIComponent(params.id ?? "");
        return await handle(request, id);
      } catch (error) {
        if (error instanceof URIError) return Response.json({ error: "Invalid ID" }, { status: 400 });
        if (error instanceof WorktreeError || error instanceof ApiError) {
          return Response.json({ error: error.message }, { status: error.status });
        }
        return Response.json({ error: "Request failed" }, { status: 500 });
      }
    },
  };
}

const invalidBody = () => Response.json({ error: "Invalid request body" }, { status: 400 });

export function orchestrationRoutes(store: Store) {
  function savePreset(input: Preset, status: number): Response {
    const preset = validatedPresetSchema.safeParse(input);
    if (!preset.success) return Response.json({ error: preset.error.issues[0].message }, { status: 400 });
    store.savePreset(preset.data);
    return Response.json(preset.data, { status });
  }

  const presetNotFound = () => Response.json({ error: "Preset not found" }, { status: 404 });
  const projectFor = (id: string) => findWorktreeProject(store.listProjects().map(project => project.path), id);

  return [
    route("GET", "/api/presets", () => Response.json(store.listPresets())),
    route("POST", "/api/presets", async request => {
      const body = createPresetRequestSchema.safeParse(await request.json().catch(() => undefined));
      if (!body.success) return invalidBody();
      return savePreset({ ...body.data, id: randomUUID() }, 201);
    }),
    route("PATCH", "/api/presets/:id", async (request, id) => {
      const patch = updatePresetRequestSchema.safeParse(await request.json().catch(() => undefined));
      if (!patch.success) return invalidBody();
      const existing = store.getPreset(id);
      if (!existing) return presetNotFound();
      return savePreset({ ...existing, ...patch.data }, 200);
    }),
    route("DELETE", "/api/presets/:id", (_, id) =>
      store.deletePreset(id) ? new Response(null, { status: 204 }) : presetNotFound()),
    route("GET", "/api/runs", () => Response.json(store.listRuns())),
    route("POST", "/api/worktrees/:id/merge", async (_, id) => {
      const projectPath = await projectFor(id);
      const project = store.listProjects().find(project => project.path === projectPath);
      const sessions = project ? store.listSessions(project.id) : store.listSessions();
      const worker = sessions.find(session => session.role === "worker" && session.worktreeId === id)
        ?? sessions.find(session => session.worktreeId === id);
      const result = await mergeWorktree(projectPath, id, worker && getWorkerTask(store, worker.id));
      return Response.json(result, { status: result.status === "merged" ? 200 : 409 });
    }),
    route("POST", "/api/worktrees/:id/discard", async (_, id) => {
      await discardWorktree(await projectFor(id), id);
      return new Response(null, { status: 204 });
    }),
  ];
}

export function runRoutes(runs: RunEngine) {
  return [
    route("POST", "/api/runs", async request => {
      const body = createRunRequestSchema.safeParse(await request.json().catch(() => undefined));
      if (!body.success) return invalidBody();
      return Response.json(runs.create(body.data), { status: 201 });
    }),
    route("POST", "/api/runs/:id/cancel", async (_, id) => Response.json(await runs.cancel(id))),
  ];
}
