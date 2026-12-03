import type { ToolCallUpdate } from "@agentclientprotocol/sdk";
import type { ShellPermission } from "../connection.js";

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

const bashFields = new Set(["command", "description", "timeout", "dangerouslyDisableSandbox", "run_in_background"]);

export function shellPermission(agentId: string, call: ToolCallUpdate): ShellPermission | undefined {
  const input = record(call.rawInput);
  if (!input) return;
  if (agentId === "claude" && call.kind === "execute" && record(call._meta?.claudeCode)?.toolName === "Bash" &&
      typeof input.command === "string" && !input.dangerouslyDisableSandbox && !input.run_in_background &&
      Object.keys(input).every(key => bashFields.has(key))) {
    return { command: input.command };
  }
  // Codex ACP projects a command approval to rawInput.command and cwd.
  // Network and permission expansions can carry additional input or content.
  if (agentId === "codex" && call.kind === "execute" && !call.content?.length &&
      typeof input.command === "string" && typeof input.cwd === "string" &&
      Object.keys(input).every(key => key === "command" || key === "cwd")) {
    return { command: input.command, cwd: input.cwd };
  }
}
