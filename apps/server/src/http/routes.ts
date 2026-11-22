import type { Store } from "../store/index.js";
import type { RunEngine } from "../orchestration/runs.js";
import { agentRoutes, type AgentServices } from "./agent-routes.js";
import { handleBoard } from "./board.js";
import { orchestrationRoutes, runRoutes } from "./orchestration-routes.js";
import { postProject } from "./projects.js";

type RouteHandler = (request: Request, params: Record<string, string | undefined>) =>
  Response | Promise<Response>;

export function createRoutes(store: Store, services?: AgentServices, runs?: RunEngine) {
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
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/test-run" }),
      handle: (request, { id }) => handleBoard(request, store, id, "run"),
    },
    {
      method: "POST",
      pattern: new URLPattern({ pathname: "/api/projects/:id/board/seen" }),
      handle: (request, { id }) => handleBoard(request, store, id, "seen"),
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
