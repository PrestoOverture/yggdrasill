import type { RunEngine } from "../orchestration/runs.js";
import type { McpService } from "./server.js";
import { z } from "zod";

export function registerRunTools(mcp: McpService, runs: RunEngine): void {
  mcp.registerTools((server, { sessionId }) => {
    const tools = runs.toolsFor(sessionId);
    if (!tools) return;
    const result = (data: Record<string, unknown>) => ({
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: data,
    });
    server.registerTool("delegate", {
      description: "Assign a task to a worker in its own Git worktree.",
      inputSchema: z.strictObject({ task: z.string().refine(text => text.trim().length > 0), profileId: z.string().min(1).optional() }),
    }, ({ task, profileId }) => result(tools.delegate(task, profileId)));
    server.registerTool("wait_worker", {
      description: "Wait for a worker and return its status, final message, and Git change summary.",
      inputSchema: z.strictObject({ workerId: z.string().min(1) }),
    }, async ({ workerId }) => result(await tools.waitWorker(workerId)));
    server.registerTool("list_workers", {
      description: "List this run's delegated workers and their current status.",
      inputSchema: z.strictObject({}),
    }, () => result(tools.listWorkers()));
  });
}
