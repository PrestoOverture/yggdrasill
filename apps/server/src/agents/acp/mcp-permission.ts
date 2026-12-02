import type { ToolCall, ToolCallUpdate } from "@agentclientprotocol/sdk";
import type { McpToolIdentity } from "../connection.js";

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

// Claude ACP supplies the qualified tool name and the source of its MCP server.
export function claudePermissionTool(call: ToolCallUpdate): McpToolIdentity | undefined {
  const meta = record(call._meta?.claudeCode);
  const server = record(meta?.mcpServer);
  if (server?.source !== "dynamic" || typeof server.name !== "string" || typeof meta?.toolName !== "string") return;
  const prefix = `mcp__${server.name}__`;
  if (meta.toolName.startsWith(prefix)) return { server: server.name, tool: meta.toolName.slice(prefix.length) };
}

// Codex ACP puts the identity on the tool_call referenced by its permission request.
export function codexStartedTool(call: ToolCall): McpToolIdentity | undefined {
  if (call._meta?.is_mcp_tool_call !== true || call.kind !== "execute" ||
      (call.status !== "pending" && call.status !== "in_progress")) return;
  const input = record(call.rawInput);
  if (typeof input?.server === "string" && typeof input.tool === "string") {
    return { server: input.server, tool: input.tool };
  }
}
