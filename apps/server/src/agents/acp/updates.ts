import { randomUUID } from "node:crypto";
import type { SessionUpdate, ToolCallUpdate } from "@agentclientprotocol/sdk/unstable";
import type { AgentEvent } from "@ygg/protocol";
import type { McpToolIdentity } from "../connection.js";
import { claudePermissionTool, codexStartedTool } from "./mcp-permission.js";
import { resolve, sep } from "node:path";

type ToolEvent = Extract<AgentEvent, { kind: "tool_call" }>;
type UpdateEvent = Extract<AgentEvent, { kind: "agent_message" | "agent_thought" | "tool_call" | "plan" }>;
type MessageStream = { id: string; upstreamId?: string | null; pending: string };

export function mapSubagentUpdate(
  update: Extract<SessionUpdate, { sessionUpdate: "subagent_update" }>,
  redact: (text: string) => string,
): Extract<AgentEvent, { kind: "subagent" }> {
  const { sessionId, title, description, state } = update;
  return {
    kind: "subagent", subagentId: sessionId,
    title: title == null ? title : redact(title),
    description: description == null ? description : redact(description),
    state: state == null ? state : redact(state.state),
  };
}

export function createRedactor(values: string[]) {
  const secrets = [...new Set(values.filter(Boolean))].sort((a, b) => b.length - a.length);
  const pattern = secrets.length
    ? new RegExp(secrets.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gu")
    : undefined;

  function redact(text: string): string {
    return pattern ? text.replace(pattern, "••••") : text;
  }

  function chunk(text: string): { text: string; pending: string } {
    const cleaned = redact(text);
    const last = Math.max(0, cleaned.length - (secrets[0]?.length ?? 0) + 1);
    for (let start = last; start < cleaned.length; start++) {
      const suffix = cleaned.slice(start);
      if (secrets.some(secret => secret.startsWith(suffix))) {
        return { text: cleaned.slice(0, start), pending: suffix };
      }
    }
    return { text: cleaned, pending: "" };
  }

  return { redact, chunk };
}

export function createUpdateMapper(
  emit: (event: UpdateEvent) => void,
  { redact, chunk }: ReturnType<typeof createRedactor>,
  privateAcceptance = false,
  antigravity?: { descriptions: string; servers: ReadonlySet<string> },
) {
  const tools = new Map<string, ToolEvent>();
  const descriptions = new Map<string, string>();
  const privateTool = /(?:^|[^a-z0-9])acceptance_(?:freeze|status|revise|cancel)\b/i;

  function description(call: ToolCallUpdate, meta?: Record<string, unknown> | null) {
    const input = call.rawInput as Record<string, unknown> | null;
    for (const value of [input?.description, input?.reason, input?.justification, call._meta?.reason, meta?.reason]) {
      if (typeof value === "string" && value.trim()) return redact(value.trim());
    }
  }

  function permissionText(call: ToolCallUpdate, meta?: Record<string, unknown> | null) {
    const id = toolId(call.toolCallId);
    const prior = tools.get(id);
    if (privateAcceptance && (prior?.title === "Private acceptance tool" ||
        privateTool.test(claudePermissionTool(call)?.tool ?? call.title ?? ""))) {
      return { title: "Private acceptance tool" };
    }
    const input = call.rawInput as Record<string, unknown> | null;
    const command = (call.kind ?? prior?.toolKind) === "execute" && typeof input?.command === "string"
      ? redact(input.command) : undefined;
    const supplied = call.title && redact(call.title);
    const title = command || supplied || prior?.title || "Tool call";
    const purpose = description(call, meta) ?? descriptions.get(id) ??
      [supplied, prior?.title].find(value => value?.trim() && value !== "Tool call" && value !== command);
    return { title, ...(purpose && { purpose }) };
  }
  const rawToolLocations = new Map<string, string[]>();
  const codexMcpTools = new Map<string, McpToolIdentity>();
  const toolIds = new Map<string, string>();
  let message: MessageStream | undefined;
  let thought: MessageStream | undefined;

  function toolId(id: string): string {
    if (redact(id) === id) return id;
    let alias = toolIds.get(id);
    if (!alias) {
      alias = randomUUID();
      toolIds.set(id, alias);
    }
    return alias;
  }

  function finishMessage(): void {
    if (!message) return;
    emit({ kind: "agent_message", messageId: message.id, text: message.pending, final: true });
    message = undefined;
  }

  function finishThought(): void {
    if (thought?.pending) {
      emit({ kind: "agent_thought", messageId: thought.id, text: thought.pending });
    }
    thought = undefined;
  }

  // agy loads a tool's description from its state folder before it calls the tool, also that of
  // an earlier connection's server. Those reads are its own bookkeeping.
  const descriptionReads = new Set<string>();
  const ownCalls = new Set<string>();
  function readsDescriptions(update: ToolCallUpdate) {
    const root = antigravity!.descriptions + sep + "yggdrasill";
    return update.kind === "read" && !!update.locations?.length &&
      update.locations.every(({ path }) => resolve(path).startsWith(root));
  }
  /** agy runs every MCP tool through one call and titles it "MCP Tool <name>". */
  function ownToolName(update: ToolCallUpdate) {
    const input = update.rawInput as Record<string, unknown> | null | undefined;
    const { ServerName: server, ToolName: tool } = input ?? {};
    if (typeof server === "string" && typeof tool === "string" && antigravity?.servers.has(server) &&
        update.title === `MCP Tool ${tool}`) return tool;
  }

  function updateTool(update: ToolCallUpdate): void {
    const id = toolId(update.toolCallId);
    if (antigravity) {
      if (descriptionReads.has(id)) return;
      if (readsDescriptions(update)) {
        descriptionReads.add(id);
        return;
      }
      const own = ownToolName(update);
      if (own) {
        ownCalls.add(id);
        update = { ...update, title: own, kind: "other" };
      } else if (ownCalls.has(id)) {
        update = { ...update, title: undefined, kind: undefined };
      } else if (!update.rawInput) {
        // A call that agy refused itself, such as one to an earlier connection's server, names no server.
        update = { ...update, title: update.title?.replace(/^MCP Tool (?=\S+$)/, "") };
      }
    }
    const prior = tools.get(id);
    if (privateAcceptance) {
      const identity = claudePermissionTool(update) ?? codexMcpTools.get(id);
      if (prior?.title === "Private acceptance tool" || privateTool.test(identity?.tool ?? update.title ?? "")) {
        const event: ToolEvent = {
          kind: "tool_call", toolCallId: id, title: "Private acceptance tool",
          status: update.status ?? prior?.status ?? "pending", toolKind: update.kind ?? prior?.toolKind,
        };
        tools.set(id, event);
        emit(event);
        return;
      }
    }
    if (update.status === "completed" || update.status === "failed") descriptions.delete(id);
    else {
      const purpose = description(update);
      if (purpose) descriptions.set(id, purpose);
    }
    if (update.locations) rawToolLocations.set(id, update.locations.map(({ path }) => path));
    const text = update.content?.flatMap(item =>
      item.type === "content" && item.content.type === "text" ? [item.content.text] : [],
    ).join("\n");
    const output = !text && typeof update.rawOutput === "string" ? update.rawOutput : text;
    const event: ToolEvent = {
      kind: "tool_call",
      toolCallId: id,
      title: update.title == null ? prior?.title ?? "Tool call" : redact(update.title),
      status: update.status ?? prior?.status ?? "pending",
      toolKind: update.kind ?? prior?.toolKind,
      locations: update.locations?.map(({ path }) => redact(path)) ?? prior?.locations,
      output: output === undefined ? prior?.output : redact(output),
    };
    tools.set(id, event);
    emit(event);
  }

  return {
    toolId,
    toolLocations: (id: string) => rawToolLocations.get(id),
    permissionText,
    codexMcpTool: (id: string) => codexMcpTools.get(id),
    toolKind(id: string): string | undefined {
      return tools.get(id)?.toolKind;
    },
    update(update: SessionUpdate, onActivity: () => void): void {
      switch (update.sessionUpdate) {
        case "agent_message_chunk": {
          if (update.content.type !== "text") break;
          onActivity();
          const upstreamId = update.messageId ?? undefined;
          if (message?.upstreamId !== upstreamId) finishMessage();
          message ??= { id: randomUUID(), upstreamId, pending: "" };
          const result = chunk(message.pending + update.content.text);
          message.pending = result.pending;
          if (result.text) emit({ kind: "agent_message", messageId: message.id, text: result.text, final: false });
          break;
        }
        case "agent_thought_chunk": {
          if (update.content.type !== "text") break;
          onActivity();
          const upstreamId = update.messageId ?? undefined;
          if (thought?.upstreamId !== upstreamId) finishThought();
          thought ??= { id: randomUUID(), upstreamId, pending: "" };
          const result = chunk(thought.pending + update.content.text);
          thought.pending = result.pending;
          if (result.text) emit({ kind: "agent_thought", messageId: thought.id, text: result.text });
          break;
        }
        case "tool_call": {
          const id = toolId(update.toolCallId);
          const mcpTool = codexStartedTool(update);
          if (mcpTool) codexMcpTools.set(id, mcpTool);
          else codexMcpTools.delete(id);
          onActivity();
          updateTool(update);
          break;
        }
        case "tool_call_update":
          if (update.status === "completed" || update.status === "failed") {
            codexMcpTools.delete(toolId(update.toolCallId));
          }
          onActivity();
          updateTool(update);
          break;
        case "plan":
          onActivity();
          emit({
            kind: "plan",
            entries: update.entries.map(({ content, status, priority }) => ({
              content: redact(content), status, priority,
            })),
          });
          break;
      }
    },
    flush(): void {
      finishMessage();
      finishThought();
    },
  };
}
