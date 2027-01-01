import {
  answerQuestionCardRequestSchema, conversationHistoryQuerySchema, landLineRequestSchema, landWorkItemRequestSchema,
  messageWorkItemRequestSchema, reassignWorkItemRequestSchema, rebaseWorkItemRequestSchema,
  resolveApprovalCardRequestSchema, selectCoordinatorRequestSchema, sendConversationMessageRequestSchema,
  runWorkItemHostCheckRequestSchema, stopCoordinatorTurnRequestSchema, taskOutcomesResponseSchema,
  updateProjectSettingsRequestSchema, updateWorkItemCommitMessageRequestSchema, type Project,
} from "@ygg/protocol";
import type { M8Engine } from "../m8/index.js";
import { WorktreeError } from "../orchestration/worktrees.js";
import { ApiError, readRequestBody } from "./errors.js";

export function m8Routes(engine: M8Engine) {
  function route(method: string, suffix: string, handle: (
    req: Request, project: Project, taskId: string, cardId: string,
  ) => Response | Promise<Response>) {
    return {
      method, pattern: new URLPattern({ pathname: `/api/projects/:projectId${suffix}` }),
      async handle(req: Request, params: Record<string, string | undefined>) {
        try {
          await engine.ready;
          return await handle(req, engine.project(decodeURIComponent(params.projectId ?? "")),
            decodeURIComponent(params.taskId ?? ""), decodeURIComponent(params.cardId ?? ""));
        } catch (error) {
          if (error instanceof ApiError) return error.toResponse();
          if (error instanceof WorktreeError) return Response.json({ error: error.message }, { status: error.status });
          if (error instanceof URIError) return Response.json({ error: "Invalid ID" }, { status: 400 });
          return Response.json({ error: "Request failed" }, { status: 500 });
        }
      },
    };
  }

  return [
    route("GET", "/conversation", (req, project) => {
      const query = conversationHistoryQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
      if (!query.success) throw new ApiError(400, "Invalid conversation cursor or limit");
      return Response.json(engine.history(project, query.data));
    }),
    route("POST", "/conversation/messages", async (req, project) =>
      Response.json(engine.send(project, await readRequestBody(req, sendConversationMessageRequestSchema)), { status: 202 })),
    route("POST", "/conversation/start", (_, project) =>
      Response.json(engine.coordinator.start(project), { status: 202 })),
    route("POST", "/conversation/stop", async (req, project) =>
      Response.json(engine.coordinator.stopTurn(project, await readRequestBody(req, stopCoordinatorTurnRequestSchema)))),
    route("PUT", "/conversation/coordinator", async (req, project) =>
      Response.json(await engine.coordinator.select(project, await readRequestBody(req, selectCoordinatorRequestSchema)))),
    route("POST", "/conversation/cards/:cardId/approval", async (req, project, _, cardId) =>
      Response.json(await engine.approve(project, cardId, (await readRequestBody(req, resolveApprovalCardRequestSchema)).optionId))),
    route("POST", "/conversation/cards/:cardId/answer", async (req, project, _, cardId) =>
      Response.json(await engine.answer(project, cardId, (await readRequestBody(req, answerQuestionCardRequestSchema)).text), { status: 202 })),
    route("GET", "/settings", (_, project) => Response.json(engine.status(project))),
    route("PATCH", "/settings", async (req, project) =>
      Response.json(engine.settings(project, await readRequestBody(req, updateProjectSettingsRequestSchema)))),
    route("GET", "/tasks", (_, project) => Response.json(engine.list(project))),
    route("GET", "/task-outcomes", (_, project) => Response.json(taskOutcomesResponseSchema.parse(engine.outcomes(project)))),
    route("GET", "/tasks/:taskId", async (_, project, taskId) =>
      Response.json(await engine.tasks.detail(project, taskId))),
    route("POST", "/tasks/:taskId/message", async (req, project, taskId) =>
      Response.json(engine.direct(project, taskId, (await readRequestBody(req, messageWorkItemRequestSchema)).text), { status: 202 })),
    route("POST", "/tasks/:taskId/reassign", async (req, project, taskId) =>
      Response.json(engine.reassign(project, taskId, await readRequestBody(req, reassignWorkItemRequestSchema)))),
    route("POST", "/tasks/:taskId/cancel", async (_, project, taskId) =>
      Response.json(await engine.tasks.cancel(project, taskId))),
    route("POST", "/tasks/:taskId/discard", async (_, project, taskId) =>
      Response.json(await engine.tasks.discard(project, taskId))),
    route("POST", "/tasks/:taskId/rebase-retest", async (req, project, taskId) => {
      engine.tasks.check(project.id, taskId);
      const { candidateSha } = await readRequestBody(req, rebaseWorkItemRequestSchema);
      return Response.json(engine.tasks.rebaseRetest(project, taskId, candidateSha), { status: 202 });
    }),
    route("POST", "/tasks/:taskId/commit-message", async (req, project, taskId) => {
      engine.tasks.check(project.id, taskId);
      const request = await readRequestBody(req, updateWorkItemCommitMessageRequestSchema);
      return Response.json(engine.tasks.updateCommitMessage(project, taskId, request), { status: 202 });
    }),
    route("POST", "/tasks/:taskId/land", async (req, project, taskId) => {
      engine.tasks.check(project.id, taskId);
      const request = await readRequestBody(req, landWorkItemRequestSchema);
      return Response.json(engine.tasks.land(project, taskId, request), { status: 202 });
    }),
    route("POST", "/tasks/:taskId/land-line", async (req, project, taskId) => {
      engine.tasks.check(project.id, taskId);
      const request = await readRequestBody(req, landLineRequestSchema);
      return Response.json(await engine.tasks.landLine(project, taskId, request));
    }),
    route("POST", "/tasks/:taskId/land/take-back", (_, project, taskId) => Response.json(engine.tasks.takeBackMerge(project, taskId))),
    route("POST", "/tasks/:taskId/host-check", async (req, project, taskId) => {
      const { candidateSha } = await readRequestBody(req, runWorkItemHostCheckRequestSchema);
      return Response.json(engine.tasks.runHostCheck(project, taskId, candidateSha), { status: 202 });
    }),
  ];
}
