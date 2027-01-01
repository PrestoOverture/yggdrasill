import {
  answerProfileSignInRequestSchema, checkProfileRequestSchema, createProfileRequestSchema, createSessionRequestSchema, promptRequestSchema,
  resolveApprovalRequestSchema, sessionEventsQuerySchema, setSessionModeRequestSchema, updateAgentSettingsRequestSchema,
  updateProfileRequestSchema,
} from "@ygg/protocol";
import type { AgentRegistry } from "../agents/registry.js";
import type { Profiles } from "../profiles/store.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import type { M8Engine } from "../m8/index.js";
import { ApiError, readRequestBody } from "./errors.js";

export type AgentServices = { registry: AgentRegistry; profiles: Profiles; sessions: SessionManager };

const secretResponse = (body: unknown) => Response.json(body, { headers: { "Cache-Control": "no-store" } });

export function agentRoutes(store: Store, { registry, profiles, sessions }: AgentServices, m8?: M8Engine) {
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
          if (error instanceof ApiError) return error.toResponse();
          return Response.json({ error: "Request failed" }, { status: 500 });
        }
      },
    };
  }

  function legacyOnly(id: string): void {
    if (m8?.managedSession(id)) throw new ApiError(409, "Use the project conversation or Task to control this session");
  }

  return [
    route("GET", "/api/agents", () => Response.json(registry.list().map(({ env: _, ...agent }) => agent))),
    route("GET", "/api/profiles", () => Response.json(profiles.list())),
    route("GET", "/api/settings/agents", () => Response.json(store.m8.agentSettings())),
    route("PATCH", "/api/settings/agents", async request => {
      const patch = await readRequestBody(request, updateAgentSettingsRequestSchema);
      const before = store.m8.agentSettings().settings;
      let settings = { ...before, ...patch };
      sessions.agents.validate(settings);
      // As in a project: the first coordinator also works, unless a worker list was saved, even an empty one.
      const { coordinator, workers } = settings.orchestration;
      if (coordinator && !before.orchestration.coordinator && !workers && sessions.agents.canWork(coordinator)) {
        settings = { ...settings, orchestration: { ...settings.orchestration, workers: [coordinator] } };
      }
      return Response.json(store.m8.saveAgentSettings(settings));
    }),
    route("GET", "/api/profiles/checks", () => Response.json({ checks: sessions.agents.checks.list() })),
    route("POST", "/api/profiles/:id/check", async (request, profileId) => {
      const input = request.body ? await readRequestBody(request, checkProfileRequestSchema.unwrap()) : {};
      return Response.json(await sessions.agents.checks.check({ profileId, ...input }));
    }),
    route("GET", "/api/profiles/:id", (_, id) => Response.json(profiles.get(id))),
    route("POST", "/api/profiles", async request => {
      const input = await readRequestBody(request, createProfileRequestSchema);
      sessions.agents.validateModel(input.agentId, input.model || undefined);
      return Response.json(profiles.create(input), { status: 201 });
    }),
    route("PATCH", "/api/profiles/:id", async (request, id) => {
      const input = await readRequestBody(request, updateProfileRequestSchema);
      const profile = profiles.get(id);
      const changingAgent = input.agentId !== undefined && input.agentId !== profile.agentId;
      if (changingAgent || input.model !== undefined) {
        sessions.agents.validateModel(input.agentId ?? profile.agentId, (input.model ?? profile.model) || undefined, changingAgent ? undefined : id);
      }
      return Response.json(profiles.update(id, input));
    }),
    route("DELETE", "/api/profiles/:id", async (_, id) => {
      if (profiles.get(id).ownSignIn) await sessions.accounts.remove(id);
      else profiles.delete(id);
      return new Response(null, { status: 204 });
    }),
    // The link is a secret of this sign-in: never cached, and sent only in these answers.
    route("GET", "/api/profiles/:id/sign-in", (_, id) => secretResponse(sessions.accounts.state(id))),
    route("POST", "/api/profiles/:id/sign-in", async (_, id) => secretResponse(await sessions.accounts.start(id))),
    route("POST", "/api/profiles/:id/sign-in/code", async (request, id) => {
      const input = await readRequestBody(request, answerProfileSignInRequestSchema);
      return secretResponse(await sessions.accounts.answer(id, input));
    }),
    route("DELETE", "/api/profiles/:id/sign-in", async (_, id) => {
      await sessions.accounts.cancel(id);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/profiles/:id/sign-out", async (_, id) => {
      await sessions.accounts.signOut(id);
      return new Response(null, { status: 204 });
    }),
    route("GET", "/api/sessions", request =>
      Response.json(sessions.list(new URL(request.url).searchParams.get("projectId") ?? undefined))),
    route("POST", "/api/sessions", async request =>
      Response.json(await sessions.create(await readRequestBody(request, createSessionRequestSchema)), { status: 201 })),
    route("POST", "/api/sessions/:id/prompt", async (request, id) => {
      legacyOnly(id);
      await sessions.prompt(id, (await readRequestBody(request, promptRequestSchema)).text);
      return new Response(null, { status: 202 });
    }),
    route("POST", "/api/sessions/:id/cancel", async (_, id) => {
      legacyOnly(id);
      await sessions.cancel(id);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/mode", async (request, id) => {
      legacyOnly(id);
      await sessions.setMode(id, (await readRequestBody(request, setSessionModeRequestSchema)).modeId);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/approval", async (request, id) => {
      const approval = await readRequestBody(request, resolveApprovalRequestSchema);
      if (approval.optionId === null && m8?.managedSession(id)) throw new ApiError(400, "Select an option from the approval card");
      await sessions.resolveApproval(id, approval);
      return new Response(null, { status: 204 });
    }),
    route("POST", "/api/sessions/:id/resume", async (_, id) => {
      const managed = m8?.managedSession(id);
      if (!m8 || !managed) return Response.json(await sessions.resume(id));
      await m8.ready;
      if (managed.session.role === "coordinator") throw new ApiError(409, "Select the coordinator in the project conversation");
      const task = m8.tasks.fromSession(managed.project.id, id);
      if (!task) throw new ApiError(404, "Task not found");
      m8.tasks.resume(managed.project, task);
      return Response.json(store.getSession(id));
    }),
    route("DELETE", "/api/sessions/:id", async (_, id) => {
      legacyOnly(id);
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
