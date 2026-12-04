import type { Store } from "../store/index.js";
import type { McpService } from "../mcp/server.js";
import type { RunEngine } from "../orchestration/runs.js";
import type { AgentServices } from "./agent-routes.js";
import { serveWebAsset } from "./assets.js";
import { allowsOrigin, hasToken } from "./auth.js";
import type { M8Engine } from "../m8/index.js";
import type { BoardVerifier } from "../board/verify.js";
import { createRoutes } from "./routes.js";
import { limitRequestBody } from "./errors.js";

type Connection = {
  origin: string;
  upgrade(request: Request): boolean;
};

export function createRequestHandler(options: {
  store: Store;
  token: string;
  webRoot: string;
  dev?: boolean;
  agents?: AgentServices;
  mcp?: McpService;
  runs?: RunEngine;
  m8?: M8Engine;
  verifier?: BoardVerifier;
  publishBoard?: (projectId: string, rev: number) => void;
}) {
  const route = createRoutes(options.store, options.agents, options.runs, options.publishBoard, options.m8, options.verifier);

  return function fetch(request: Request, connection: Connection): Response | Promise<Response> | undefined {
    if (!allowsOrigin(request.headers.get("Origin"), connection.origin, options.dev ?? false)) {
      return Response.json({ error: "Forbidden origin" }, { status: 403 });
    }

    const url = new URL(request.url);
    if (options.mcp && url.pathname.startsWith("/mcp/")) {
      return options.mcp.handle(request, url.pathname.slice("/mcp/".length));
    }
    if (url.pathname === "/ws") {
      if (!hasToken(url.searchParams.get("token"), options.token)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (connection.upgrade(request)) return undefined;
      return Response.json({ error: "Expected WebSocket upgrade" }, { status: 400 });
    }

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const authorization = request.headers.get("Authorization");
      const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
      if (!hasToken(token, options.token)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      return limitRequestBody(request, req => options.m8 ? options.m8.boardRecovery.then(() => route(req)) : route(req));
    }

    if (request.method === "GET") return serveWebAsset(options.webRoot, url.pathname);
    return new Response("Not found", { status: 404 });
  };
}
