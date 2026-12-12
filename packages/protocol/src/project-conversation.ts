import { z } from "zod";
import { acceptanceSettingsSchema } from "./acceptance.js";
import { agentChoiceSchema, agentSettingsSchema } from "./agent-settings.js";
import { agentQuotaErrorSchema, approvalOptionSchema, sessionStatusSchema } from "./events.js";
import {
  gitShaSchema, workItemCandidateSchema, workItemCheckSchema, workItemMessageDeliverySchema, workItemSchema,
} from "./work-items.js";

export const DEFAULT_MAX_CONCURRENT_TASKS = 2;
export const DEFAULT_WORKER_AUTONOMY = "ask";
export const workerAutonomySchema = z.enum(["ask", "autonomous"]);
export type WorkerAutonomy = z.infer<typeof workerAutonomySchema>;

export const projectSettingsSchema = z.object({
  projectId: z.string().min(1),
  coordinatorProfileId: z.string().min(1).nullable(),
  agents: agentSettingsSchema.optional(),
  instructions: z.string(),
  decisions: z.string(),
  maxConcurrentTasks: z.int().positive(),
  workerAutonomy: workerAutonomySchema.optional(),
  autoFalsify: z.boolean().optional(),
  acceptance: acceptanceSettingsSchema.optional(),
});

export const projectCoordinatorSchema = z.object({
  ...agentChoiceSchema.shape,
  sessionId: z.string().min(1).nullable(),
  status: sessionStatusSchema,
  detail: z.string().optional(),
  quotaError: agentQuotaErrorSchema.optional(),
});

export const projectConversationSchema = z.object({
  projectId: projectSettingsSchema.shape.projectId,
  coordinator: projectCoordinatorSchema.nullable(),
});

export const boardAnchorSchema = z.object({
  featureId: z.string().min(1),
  sampleId: z.string().min(1).optional(),
  boardRev: z.int().nonnegative(),
});

export const conversationMessageSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    text: z.string().min(1),
    anchors: z.array(boardAnchorSchema),
    questionCardId: z.string().min(1).optional(),
    pendingApprovalCardIds: z.array(z.string().min(1)).min(1).optional(),
  }),
  z.object({
    role: z.literal("coordinator"),
    text: z.string(),
    sessionId: z.string().min(1),
    status: z.enum(["streaming", "complete", "interrupted"]),
  }),
]);

const taskCard = z.object({
  workItemId: z.string().min(1),
  taskNumber: z.int().positive(),
});

const cardOrigin = z.object({
  sessionId: z.string().min(1),
  workItemId: taskCard.shape.workItemId.optional(),
});

export const approvalCardSchema = cardOrigin.extend({
  kind: z.literal("approval"),
  requestId: z.string().min(1),
  title: z.string(),
  toolCallId: z.string().min(1).optional(),
  subagentId: z.string().min(1).optional(),
  options: z.array(approvalOptionSchema),
  resolution: z.object({
    optionId: z.string().min(1).nullable(),
    resolvedAt: z.iso.datetime(),
  }).nullable(),
}).refine(card => {
  const chosen = card.resolution?.optionId;
  return chosen == null || card.options.some(option => option.optionId === chosen);
}, { path: ["resolution", "optionId"], message: "The selected option must be on this card" });

export const questionCardSchema = cardOrigin.extend({
  kind: z.literal("question"),
  text: z.string().min(1),
  featureIds: z.array(z.string().min(1)).optional(),
  resolution: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("answered"),
      messageId: z.string().min(1),
      resolvedAt: z.iso.datetime(),
    }),
    z.object({ status: z.literal("cancelled"), resolvedAt: z.iso.datetime() }),
  ]).nullable(),
});

export const taskRoutedCardSchema = taskCard.extend({
  kind: z.literal("task_routed"),
  messageId: z.string().min(1),
  workItemMessageId: z.string().min(1),
  delivery: workItemMessageDeliverySchema,
  previousWorkItemId: taskCard.shape.workItemId.optional(),
});

const conflictMarkerFileSchema = z.string().min(1).refine(path => (
  !/^(?:[/\\]|[a-z]:)/i.test(path) && !path.includes("\0") && !path.split(/[\\/]/).includes("..") && path !== "."
), "Expected a repository-relative file path");

export const taskFailureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("land_refused"), candidateSha: gitShaSchema }),
  z.object({
    kind: z.literal("conflict_markers"),
    tipSha: gitShaSchema,
    files: z.array(conflictMarkerFileSchema).min(1).max(50),
    // Callers can still read failure.candidateSha on a parsed card before narrowing its kind.
    candidateSha: z.never().optional(),
  }),
]);

export const conversationCardSchema = z.discriminatedUnion("kind", [
  taskCard.extend({
    kind: z.literal("task_created"),
    title: z.string().min(1),
    overlappingWorkItemIds: z.array(taskCard.shape.workItemId),
  }),
  taskRoutedCardSchema,
  taskCard.extend({
    kind: z.literal("task_worker_finished"), baseSha: gitShaSchema, tipSha: gitShaSchema, diffStat: z.string(),
  }),
  taskCard.extend({
    kind: z.literal("task_rebuilding"), detail: z.string().min(1),
    refusedCandidateSha: gitShaSchema, newTargetSha: gitShaSchema,
  }),
  taskCard.extend({ kind: z.literal("task_ready"), candidate: workItemCandidateSchema }),
  taskCard.extend({
    kind: z.literal("task_failed"), detail: z.string().min(1),
    failure: taskFailureSchema.optional(),
    checks: workItemCheckSchema.optional(),
  }),
  taskCard.extend({
    kind: z.literal("task_stalled"),
    reason: z.enum(["no_activity", "waiting_overdue", "ready_overdue"]),
    since: z.iso.datetime(),
    clearedAt: z.iso.datetime().optional(),
  }),
  taskCard.extend({
    kind: z.literal("task_base_behind"),
    targetBranch: z.string().min(1),
    targetSha: gitShaSchema,
    commitsBehind: z.int().positive(),
  }),
  approvalCardSchema,
  questionCardSchema,
  taskCard.extend({ kind: z.literal("task_landed"), candidateSha: gitShaSchema, targetBranch: z.string().min(1) }),
]);

const entryFields = z.object({
  id: z.string().min(1),
  projectId: projectSettingsSchema.shape.projectId,
  seq: z.int().positive(),
  createdAt: z.iso.datetime(),
});

export const conversationMessageEntrySchema = entryFields.extend({
  kind: z.literal("message"),
  message: conversationMessageSchema,
});

export const conversationCardEntrySchema = entryFields.extend({
  kind: z.literal("card"),
  card: conversationCardSchema,
});

export const conversationEntrySchema = z.discriminatedUnion("kind", [
  conversationMessageEntrySchema,
  conversationCardEntrySchema,
]);

export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectCoordinator = z.infer<typeof projectCoordinatorSchema>;
export type ProjectConversation = z.infer<typeof projectConversationSchema>;
export type BoardAnchor = z.infer<typeof boardAnchorSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type ApprovalCard = z.infer<typeof approvalCardSchema>;
export type QuestionCard = z.infer<typeof questionCardSchema>;
export type TaskRoutedCard = z.infer<typeof taskRoutedCardSchema>;
export type TaskFailure = z.infer<typeof taskFailureSchema>;
export type ConversationCard = z.infer<typeof conversationCardSchema>;
export type ConversationMessageEntry = z.infer<typeof conversationMessageEntrySchema>;
export type ConversationCardEntry = z.infer<typeof conversationCardEntrySchema>;
export type ConversationEntry = z.infer<typeof conversationEntrySchema>;
