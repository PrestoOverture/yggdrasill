import type { Store } from "../store/index.js";
import type { RunEngine } from "../orchestration/runs.js";
import { agentRoutes, type AgentServices } from "./agent-routes.js";
import { handleBoard } from "./board.js";
import { orchestrationRoutes, runRoutes } from "./orchestration-routes.js";
import { m8Routes } from "./m8-routes.js";
import type { M8Engine } from "../m8/index.js";
import { postProject } from "./projects.js";
import type { BoardVerifier } from "../board/verify.js";
import { createPickDirectoryHandler, pickDirectoryRoute, type DirectoryPicker } from "./pick-directory.js";

type RouteHandler = (request: Request, params: Record<string, string | undefined>) =>
  Response | Promise<Response>;

export function createRoutes(
  store: Store, services?: AgentServices, runs?: RunEngine,
  publishBoard?: (projectId: string, rev: number) => void,
  m8?: M8Engine,
  verifier?: BoardVerifier,
  directoryPicker?: DirectoryPicker | null,
) {
  const routes: { method: string; pattern: URLPattern; handle: RouteHandler }[] = [
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects" }),
      handle: () => Response.json(store.listProjectsWaiting()),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects" }),
      handle: request => postProject(request, store),
    },
    {
      method: "POST",
      pattern: pickDirectoryRoute,
      handle: createPickDirectoryHandler(directoryPicker),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board" }),
      handle: (request, { id }) => handleBoard(request, store, id, "view"),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/scene" }),
      handle: (request, { id }) => handleBoard(request, store, id, "scene", { m8 }),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/scene/m8" }),
      handle: (request, { id }) => handleBoard(request, store, id, "sceneM8", { m8 }),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/scene/samples/:featureId/:sampleId" }),
      handle: (request, { id, featureId, sampleId }) => handleBoard(request, store, id, "sampleScene", { featureId, sampleId, verifier }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/test-run" }),
      handle: (request, { id }) => handleBoard(request, store, id, "run", { publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/verify" }),
      handle: (request, { id }) => handleBoard(request, store, id, "verify", { publishBoard, verifier }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/seen" }),
      handle: (request, { id }) => handleBoard(request, store, id, "seen", { publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/draft" }),
      handle: (request, { id }) => handleBoard(request, store, id, "draft", { sessions: services?.sessions }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId/move" }),
      handle: (request, { id, featureId }) => handleBoard(request, store, id, "move", { featureId, publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/graph/rearrange" }),
      handle: (request, { id }) => handleBoard(request, store, id, "rearrangeGraph", { publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/commit" }),
      handle: (request, { id }) => handleBoard(request, store, id, "commitBoard", { publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/resolve" }),
      handle: (request, { id }) => handleBoard(request, store, id, "resolveBoard", { publishBoard }),
    },
    ...(m8 ? m8Routes(m8) : []),
    ...(services ? agentRoutes(store, services, m8) : []),
    ...orchestrationRoutes(store, m8),
    ...(runs ? runRoutes(runs) : []),
  ];

  return function route(request: Request): Response | Promise<Response> {
    const allowed: string[] = [];
    for (const { method, pattern, handle } of routes) {
      const match = pattern.exec(request.url);
      if (!match) continue;
      if (method === request.method) return handle(request, match.pathname.groups);
      allowed.push(method);
    }
    if (allowed.length) {
      return Response.json({ error: "Method not allowed" }, {
        status: 405,
        headers: { Allow: allowed.join(", ") },
      });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  };
}
