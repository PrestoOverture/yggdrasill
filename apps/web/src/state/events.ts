import type { AgentEvent, EventEnvelope } from "@ygg/protocol";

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

export function foldSessionEventWithTs(
  events: readonly AgentEvent[],
  timestamps: readonly (string | undefined)[],
  event: AgentEvent,
  ts: string | undefined,
): { events: readonly AgentEvent[]; timestamps: readonly (string | undefined)[] } {
  let index: number;
  let merged: AgentEvent = event;

  switch (event.kind) {
    case "agent_message": {
      index = events.findIndex(item =>
        item.kind === "agent_message" && item.subagentId === event.subagentId && item.messageId === event.messageId);
      const previous = events[index];
      if (previous?.kind === "agent_message") {
        if (previous.final) return { events, timestamps };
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
      return { events: [...events, event], timestamps: [...timestamps, ts] };
  }

  if (index < 0) return { events: [...events, event], timestamps: [...timestamps, ts] };
  return {
    events: events.map((item, position) => (position === index ? merged : item)),
    timestamps: timestamps.map((prevTs, position) =>
      position === index ? (prevTs ?? ts) : prevTs,
    ),
  };
}

export function foldSessionEnvelopes(
  envelopes: readonly Pick<EventEnvelope, "event" | "ts">[],
): { events: readonly AgentEvent[]; timestamps: readonly (string | undefined)[] } {
  let events: readonly AgentEvent[] = [];
  let timestamps: readonly (string | undefined)[] = [];
  for (const envelope of envelopes) {
    const next = foldSessionEventWithTs(events, timestamps, envelope.event, envelope.ts);
    events = next.events;
    timestamps = next.timestamps;
  }
  return { events, timestamps };
}

export function foldSessionEvent(
  events: readonly AgentEvent[],
  event: AgentEvent,
): readonly AgentEvent[] {
  return foldSessionEventWithTs(events, [], event, undefined).events;
}
