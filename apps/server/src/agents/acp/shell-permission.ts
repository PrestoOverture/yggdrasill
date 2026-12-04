import type { ToolCallUpdate } from "@agentclientprotocol/sdk";
import type { ShellPermission } from "../connection.js";

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

const bashFields = new Set(["command", "description", "timeout", "dangerouslyDisableSandbox", "run_in_background"]);

function codexSearchCommand(command: string): string {
  // Codex shlex-joins its argv. The adapter removes the shell prefix but leaves
  // adjacent quoted chunks intact when the script contains a caret inside quotes.
  // Decode only a single, mixed-quote word of literal chunks, once.
  if (!command.startsWith('"rg ')) return command;
  const chunks = command.match(/'[^']*'|"[^"\\$`]*"/g);
  if (!chunks?.some(chunk => chunk.startsWith("'")) || chunks.join("") !== command) return command;
  return chunks.map(chunk => chunk.slice(1, -1)).join("");
}

export function shellPermission(agentId: string, call: ToolCallUpdate, reportedKind?: string): ShellPermission | undefined {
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
    return { command: reportedKind === "search" ? codexSearchCommand(input.command) : input.command, cwd: input.cwd };
  }
}
