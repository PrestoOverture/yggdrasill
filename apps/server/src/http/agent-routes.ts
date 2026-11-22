import {
  createProfileRequestSchema, createSessionRequestSchema, promptRequestSchema, resolveApprovalRequestSchema,
  sessionEventsQuerySchema, updateProfileRequestSchema,
  setSessionModeRequestSchema,
} from "@ygg/protocol";
import type { AgentRegistry } from "../agents/registry.js";
import type { Profiles } from "../profiles/store.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import { ApiError } from "./errors.js";

export type AgentServices = { registry: AgentRegistry; profiles: Profiles; sessions: SessionManager };

type Parser<T> = { safeParse(input: unknown): { success: true; data: T } | { success: false } };

async function body<T>(request: Request, schema: Parser<T>): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(400, "Invalid request body");
  return parsed.data;
}

export function agentRoutes(store: Store, { registry, profiles, sessions }: AgentServices) {
  function route(
    method: string,
    pathname: string,
    handle: (request: Request, id: string) => Response | Promise<Response>,
  ) {
    return {
      method, pattern: new URLPattern({ pathname }),
      async handle(request: Request, params: Record<string, string | undefined>): Promise<Response> {
        let id: string;
        try {
          id = decodeURIComponent(params.id ?? "");
        } catch {
          return Response.json({ error: "Invalid ID" }, { status: 400 });
        }
        try {
          return await handle(request, id);
        } catch (error) {
          if (error instanceof ApiError) {
            return Response.json({ error: error.message }, { status: error.status });
          }
          return Response.json({ error: "Request failed" }, { status: 500 });
        }
      },
    };
  }

  return [
    route("GET", "/api/agents", () => Response.json(registry.list().map(({ env: _, ...agent }) => agent))),
    route("GET", "/api/profiles", () => Response.json(profiles.list())),
    route("GET", "/api/profiles/:id", (_, id) => Response.json(profiles.get(id))),
    route("POST", "/api/profiles", async request =>
      Response.json(profiles.create(await body(request, createProfileRequestSchema)), { status: 201 })),
    route("PATCH", "/api/profiles/:id", async (request, id) =>
      Response.json(profiles.update(id, await body(request, updateProfileRequestSchema)))),
    route("DELETE", "/api/profiles/:id", (_, id) => {
      profiles.delete(id);
      return new Response(null, { status: 204 });
    }),
    route("GET", "/api/sessions", request =>
      Response.json(sessions.list(new URL(request.url).searchParams.get("projectId") ?? undefined))),
    route("POST", "/api/sessions", async request =>
      Response.json(await sessions.create(await body(request, createSessionRequestSchema)), { status: 201 })),
    route("POST", "/api/sessions/:id/prompt", async (request, id) => {
      await sessions.prompt(id, (await body(request, promptRequestSchema)).text);
      return new Response(null, { status: 202 });
    }),
    route("POST", "/api/sessions/:id/cancel", async (_, id) => {
      await sessions.cancel(id);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/mode", async (request, id) => {
      await sessions.setMode(id, (await body(request, setSessionModeRequestSchema)).modeId);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/approval", async (request, id) => {
      await sessions.resolveApproval(id, await body(request, resolveApprovalRequestSchema));
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/resume", async (_, id) => Response.json(await sessions.resume(id))),
    route("DELETE", "/api/sessions/:id", async (_, id) => {
      await sessions.close(id);
      return new Response(null, { status: 204 });
    }),
    route("GET", "/api/sessions/:id/events", (request, id) => {
      const cursor = new URL(request.url).searchParams.get("after");
      const query = sessionEventsQuerySchema.safeParse({
        after: cursor === null ? undefined : /^\d+$/.test(cursor) ? Number(cursor) : NaN,
      });
      if (!query.success) throw new ApiError(400, "Invalid event cursor");
      if (!store.getSession(id)) throw new ApiError(404, "Session not found");
      return Response.json(store.replayEvents(query.data.after, id));
    }),
  ];
}
