import {
  askWorkItemQuestionRequestSchema, createWorkItemRequestSchema, messageWorkItemToolRequestSchema, workItemToolTargetSchema,
} from "@ygg/protocol";
import { z } from "zod";
import { BoardError } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import type { M8Engine } from "../m8/index.js";
import type { McpService } from "./server.js";

export function registerTaskTools(mcp: McpService, engine: M8Engine) {
  mcp.registerTools((server, { sessionId, projectId, role, authorize }) => {
    if (role !== "coordinator" && role !== "task-worker") return;
    const tools = engine.tools(engine.project(projectId), sessionId, role);
    if (!tools) return;
    async function result(call: () => unknown | Promise<unknown>) {
      try {
        authorize();
        const value = await call();
        return {
          content: [{ type: "text" as const, text: JSON.stringify(value) }],
          ...(value !== null && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value as Record<string, unknown> } : {}),
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: error instanceof ApiError || error instanceof BoardError ? error.message : "Task tool failed" }],
        };
      }
    }

    if (tools.kind === "worker") {
      server.registerTool("ask_question", {
        description: "Post a question for the person. Their answer will arrive as a new Task message.",
        inputSchema: askWorkItemQuestionRequestSchema,
      }, ({ text }) => result(() => tools.ask(text)));
      return;
    }
    server.registerTool("create_task", {
      description: "Create a Task with its own worker and worktree. A question card means the person must confirm before it can be created.",
      inputSchema: createWorkItemRequestSchema,
    }, request => result(() => tools.create(request)));
    server.registerTool("message_task", {
      description: "Queue a message to a Task and record the route when acting on a user's conversation message.",
      inputSchema: messageWorkItemToolRequestSchema,
    }, ({ workItemId, text }) => result(() => tools.message(workItemId, text)));
    server.registerTool("cancel_task", {
      description: "Stop a Task and keep its worktree and History.",
      inputSchema: workItemToolTargetSchema,
    }, ({ workItemId }) => result(() => tools.cancel(workItemId)));
    server.registerTool("list_tasks", {
      description: "List the project's Tasks.",
      inputSchema: z.strictObject({}), annotations: { readOnlyHint: true },
    }, () => result(tools.list));
    server.registerTool("get_task", {
      description: "Read the current state and Git evidence for one Task.",
      inputSchema: workItemToolTargetSchema, annotations: { readOnlyHint: true },
    }, ({ workItemId }) => result(() => tools.get(workItemId)));
  });
}
