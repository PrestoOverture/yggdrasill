import { z } from "zod";

export const sessionStatusSchema = z.enum([
  "starting", "idle", "running", "awaiting_approval", "error", "closed", "interrupted",
]);

export const approvalOptionSchema = z.object({
  optionId: z.string(),
  name: z.string(),
  kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
});

// Only standard ACP tool kinds reach the live UI. Historical session events still accept arbitrary strings.
export const toolKindSchema = z.enum([
  "read", "edit", "delete", "move", "search", "execute", "think", "fetch", "switch_mode", "other",
]);

const subagentTag = { subagentId: z.string().optional() };

const coordinatorTurnKindSchema = z.enum(["user", "briefing", "wake", "review_wake"]);
export const agentQuotaErrorSchema = z.object({
  model: z.string(), hint: z.string(), code: z.literal("choose_another_model").optional(),
  /** When the limit resets, if the adapter reported a plausible time. */
  resetsAt: z.iso.datetime().optional(),
});
export type AgentQuotaError = z.infer<typeof agentQuotaErrorSchema>;

export const modeNoteSchema = z.object({ code: z.literal("effective_mode"), mode: z.string() });

export const approvalContext = {
  purpose: z.string().optional(),
  touchesCheckout: z.literal(true).optional(),
};

export const permissionRequestSchema = z.object({
  ...subagentTag,
  ...approvalContext,
  requestId: z.string(),
  toolCallId: z.string().optional(),
  toolKind: z.string().optional(),
  title: z.string(),
  options: z.array(approvalOptionSchema),
});

export const agentEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user_message"),
    text: z.string(),
    // Present on M8 coordinator prompts, including those initiated by the person.
    coordinatorTurnKind: coordinatorTurnKindSchema.optional(),
  }),
  z.object({
    kind: z.literal("agent_message"),
    ...subagentTag,
    messageId: z.string(),
    text: z.string(),
    final: z.boolean(),
  }),
  z.object({ kind: z.literal("agent_thought"), ...subagentTag, messageId: z.string(), text: z.string() }),
  z.object({
    kind: z.literal("tool_call"),
    ...subagentTag,
    toolCallId: z.string(),
    title: z.string(),
    toolKind: z.string().optional(),
    status: z.enum(["pending", "in_progress", "completed", "failed"]),
    locations: z.array(z.string()).optional(),
    output: z.string().optional(),
  }),
  z.object({
    kind: z.literal("plan"),
    ...subagentTag,
    entries: z.array(z.object({
      content: z.string(),
      status: z.enum(["pending", "in_progress", "completed"]),
      priority: z.enum(["high", "medium", "low"]).optional(),
    })),
  }),
  permissionRequestSchema.extend({ kind: z.literal("approval_request") }),
  z.object({
    kind: z.literal("approval_resolved"),
    ...subagentTag,
    requestId: z.string(),
    optionId: z.string().nullable(),
    automatic: z.boolean().optional(),
    // An automatic answer can be logged without first publishing a pending request.
    toolCallId: z.string().optional(),
  }),
  z.object({
    kind: z.literal("turn_end"),
    stopReason: z.enum(["end_turn", "cancelled", "max_tokens", "refusal", "error"]),
    usage: z.object({
      inputTokens: z.number().optional(),
      outputTokens: z.number().optional(),
    }).optional(),
  }),
  z.object({
    kind: z.literal("status"), status: sessionStatusSchema, detail: z.string().optional(),
    modeNote: modeNoteSchema.optional(),
    authDescriptions: z.array(z.string()).optional(),
  }),
  z.object({ kind: z.literal("error"), message: z.string(), quota: agentQuotaErrorSchema.optional() }),
  z.object({
    kind: z.literal("subagent"),
    subagentId: z.string(),
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    state: z.string().nullable().optional(),
  }),
]);

export const eventCursorSchema = z.int().nonnegative();

export const eventEnvelopeSchema = z.object({
  seq: eventCursorSchema.positive(),
  sessionId: z.string(),
  ts: z.string(),
  event: agentEventSchema,
});

export type SessionStatus = z.infer<typeof sessionStatusSchema>;
export type ApprovalOption = z.infer<typeof approvalOptionSchema>;
export type ToolKind = z.infer<typeof toolKindSchema>;
export type PermissionRequest = z.infer<typeof permissionRequestSchema>;
export type CoordinatorTurnKind = z.infer<typeof coordinatorTurnKindSchema>;
export type AgentEvent = z.infer<typeof agentEventSchema>;
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;
