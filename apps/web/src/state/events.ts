import type { AgentEvent } from "@ygg/protocol";

type ToolCallEvent = Extract<AgentEvent, { kind: "tool_call" }>;

function mergeToolCall(previous: ToolCallEvent, update: ToolCallEvent): ToolCallEvent {
  const merged: ToolCallEvent = {
    kind: "tool_call",
    ...(update.subagentId !== undefined && { subagentId: update.subagentId }),
    toolCallId: previous.toolCallId,
    title: update.title || previous.title,
    status: update.status,
  };
  const toolKind = update.toolKind ?? previous.toolKind;
  if (toolKind !== undefined) merged.toolKind = toolKind;
  const locations = update.locations ?? previous.locations;
  if (locations !== undefined) merged.locations = locations;
  const output = update.output ?? previous.output;
  if (output !== undefined) merged.output = output;
  return merged;
}

export function foldSessionEvent(
  events: readonly AgentEvent[],
  event: AgentEvent,
): readonly AgentEvent[] {
  let index: number;
  let merged: AgentEvent = event;

  switch (event.kind) {
    case "agent_message": {
      index = events.findIndex(item =>
        item.kind === "agent_message" && item.subagentId === event.subagentId && item.messageId === event.messageId);
      const previous = events[index];
      if (previous?.kind === "agent_message") {
        if (previous.final) return events;
        merged = { ...event, text: previous.text + event.text };
      }
      break;
    }
    case "agent_thought": {
      index = events.findIndex(item =>
        item.kind === "agent_thought" && item.subagentId === event.subagentId && item.messageId === event.messageId);
      const previous = events[index];
      if (previous?.kind === "agent_thought") {
        merged = { ...event, text: previous.text + event.text };
      }
      break;
    }
    case "tool_call": {
      index = events.findIndex(item =>
        item.kind === "tool_call" && item.subagentId === event.subagentId && item.toolCallId === event.toolCallId);
      const previous = events[index];
      if (previous?.kind === "tool_call") {
        merged = mergeToolCall(previous, event);
      }
      break;
    }
    default:
      return [...events, event];
  }

  if (index < 0) return [...events, event];
  return events.map((item, position) => position === index ? merged : item);
}
