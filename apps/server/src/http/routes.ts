import type { Store } from "../store/index.js";
import type { RunEngine } from "../orchestration/runs.js";
import { agentRoutes, type AgentServices } from "./agent-routes.js";
import { handleBoard } from "./board.js";
import { orchestrationRoutes, runRoutes } from "./orchestration-routes.js";
import { postProject } from "./projects.js";

type RouteHandler = (request: Request, params: Record<string, string | undefined>) =>
  Response | Promise<Response>;

export function createRoutes(
  store: Store, services?: AgentServices, runs?: RunEngine,
  publishBoard?: (projectId: string, rev: number) => void,
) {
  const routes: { method: string; pattern: URLPattern; handle: RouteHandler }[] = [
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects" }),
      handle: () => Response.json(store.listProjects()),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects" }),
      handle: request => postProject(request, store),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board" }),
      handle: (request, { id }) => handleBoard(request, store, id, "view"),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/scene" }),
      handle: (request, { id }) => handleBoard(request, store, id, "scene"),
    },
    {
      method: "GET",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/scene/samples/:featureId/:sampleId" }),
      handle: (request, { id, featureId, sampleId }) => handleBoard(request, store, id, "sampleScene", { featureId, sampleId }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/test-run" }),
      handle: (request, { id }) => handleBoard(request, store, id, "run", { publishBoard }),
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
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId/confirm" }),
      handle: (request, { id, featureId }) => handleBoard(request, store, id, "confirm", { featureId, publishBoard }),
    },
    {
      method: "DELETE",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId" }),
      handle: (request, { id, featureId }) => handleBoard(request, store, id, "delete", { featureId, publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId/move" }),
      handle: (request, { id, featureId }) => handleBoard(request, store, id, "move", { featureId, publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId/items/:itemId/confirm" }),
      handle: (request, { id, featureId, itemId }) =>
        handleBoard(request, store, id, "confirmItem", { featureId, itemId, publishBoard }),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/features/:featureId/items/:itemId/reject" }),
      handle: (request, { id, featureId, itemId }) =>
        handleBoard(request, store, id, "rejectItem", { featureId, itemId, publishBoard }),
    },
    ...(services ? agentRoutes(store, services) : []),
    ...orchestrationRoutes(store),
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
