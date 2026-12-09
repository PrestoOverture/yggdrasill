import type { Store } from "../store/index.js";
import type { McpService } from "../mcp/server.js";
import type { RunEngine } from "../orchestration/runs.js";
import type { AgentServices } from "./agent-routes.js";
import { serveWebAsset } from "./assets.js";
import { allowsOrigin, hasToken } from "./auth.js";
import { createBrowserAuth, type BrowserAuth } from "./browser-auth.js";
import type { M8Engine } from "../m8/index.js";
import type { BoardVerifier } from "../board/verify.js";
import { createRoutes } from "./routes.js";
import { limitRequestBody } from "./errors.js";
import type { DirectoryPicker } from "./pick-directory.js";

type Connection = {
  origin: string;
  upgrade(request: Request, options?: {
    data: { browserSessionId: string };
    headers: Record<string, string>;
  }): boolean;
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
  browserAuth?: BrowserAuth;
  directoryPicker?: DirectoryPicker | null;
  publishBoard?: (projectId: string, rev: number) => void;
}) {
  const route = createRoutes(
    options.store, options.agents, options.runs, options.publishBoard, options.m8, options.verifier, options.directoryPicker,
  );
  const browserAuth = options.browserAuth ?? createBrowserAuth(options.store.browserAuth, () => {});
  const dev = options.dev ?? false;

  return function fetch(request: Request, connection: Connection): Response | Promise<Response> | undefined {
    if (!allowsOrigin(request.headers.get("Origin"), connection.origin, dev)) {
      return Response.json({ error: "Forbidden origin" }, { status: 403 });
    }

    const url = new URL(request.url);
    if (options.mcp && url.pathname.startsWith("/mcp/")) {
      return options.mcp.handle(request, url.pathname.slice("/mcp/".length));
    }
    if (url.pathname === "/ws") {
      const bearer = hasToken(url.searchParams.get("token"), options.token);
      const session = bearer ? null : browserAuth.authenticate(request);
      if (!bearer && !session) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (connection.upgrade(request, session ? {
        data: { browserSessionId: session.id },
        headers: { "Set-Cookie": session.setCookie, "Cache-Control": "no-store" },
      } : undefined)) return undefined;
      return Response.json({ error: "Expected WebSocket upgrade" }, { status: 400 });
    }

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const authorization = request.headers.get("Authorization");
      const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
      const bearer = hasToken(token, options.token);
      if (url.pathname.startsWith("/api/auth/")) {
        const linkOrigin = allowsOrigin(url.origin, connection.origin, dev) ? url.origin : connection.origin;
        const response = browserAuth.route(request, url, linkOrigin, bearer);
        if (response) return response;
      }
      const session = bearer ? null : browserAuth.authenticate(request);
      if (!bearer && !session) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const response = limitRequestBody(request, req => options.m8 ? options.m8.boardRecovery.then(() => route(req)) : route(req));
      return session ? Promise.resolve(response).then(res => browserAuth.withCookie(res, session)) : response;
    }

    if (request.method === "GET") return serveWebAsset(options.webRoot, url.pathname === "/pair" ? "/" : url.pathname);
    return new Response("Not found", { status: 404 });
  };
}
