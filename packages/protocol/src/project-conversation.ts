import { z } from "zod";
import { acceptanceSettingsSchema } from "./acceptance.js";
import { agentChoiceSchema, agentSettingsSchema } from "./agent-settings.js";
import { agentQuotaErrorSchema, approvalContext, approvalOptionSchema, modeNoteSchema, sessionStatusSchema, toolKindSchema } from "./events.js";
import {
  gitShaSchema, landRefusalDetailsSchema, workItemCandidateSchema, workItemCheckSchema, workItemMessageDeliverySchema, workItemMessageSchema, workItemSchema,
  workItemStallSchema,
} from "./work-items.js";

export const DEFAULT_MAX_CONCURRENT_TASKS = 2;
/** What settings without this field mean. They were saved before it existed. */
export const DEFAULT_WORKER_AUTONOMY = "ask";
export const workerAutonomySchema = z.enum(["ask", "autonomous"]);
export type WorkerAutonomy = z.infer<typeof workerAutonomySchema>;
/** What a newly added project starts with. */
export const NEW_PROJECT_WORKER_AUTONOMY: WorkerAutonomy = "autonomous";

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

/** What the coordinator finished: looked at the project, changed the Board, created or changed a Task, reviewed, asked. */
export const coordinatorStepSchema = z.strictObject({
  kind: z.enum(["looked", "board", "task", "reviewed", "asked"]),
  at: z.iso.datetime(),
});

const coordinatorTurnFields = {
  /** When this turn's prompt was sent. */
  turnStartedAt: z.iso.datetime().optional(),
  /** The last step of this turn. Missing before the first one. Never text or tool input. */
  lastStep: coordinatorStepSchema.optional(),
  /**
   * When anything last arrived from the coordinator in this turn: a thought, text, a tool or a plan. Missing before
   * the first. A newer one alone is sent at most every five seconds.
   */
  lastSignAt: z.iso.datetime().optional(),
};

export const projectCoordinatorActivitySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("thinking"), ...coordinatorTurnFields }),
  z.strictObject({
    kind: z.literal("tool"), toolKind: toolKindSchema.optional(),
    /** The server runs the project's tests for the coordinator, and will until the call ends. */
    testing: z.literal(true).optional(),
    ...coordinatorTurnFields,
  }),
]);

/**
 * The coordinator's profile no longer matches the provider configuration this project confirmed. The same code
 * marks a refused message, answer, redirect or start, and an automatic start that sent nothing.
 */
export const COORDINATOR_CONFIGURATION_CHANGED = "coordinator_configuration_changed";

/**
 * One difference between the provider configuration this project confirmed and the current one. Variables come with
 * their name, never with a value: "address" is where the context goes, "account" the key or login it goes with.
 */
export const coordinatorConfigurationChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["agent", "command"]) }),
  z.strictObject({
    kind: z.enum(["address", "account", "proxy", "setting"]),
    name: z.string().min(1),
    change: z.enum(["added", "removed", "changed"]),
  }),
]);

export const projectCoordinatorSchema = z.object({
  ...agentChoiceSchema.shape,
  sessionId: z.string().min(1).nullable(),
  status: sessionStatusSchema,
  modeNote: modeNoteSchema.optional(),
  activity: projectCoordinatorActivitySchema.optional(),
  activeTurnId: z.string().min(1).optional(),
  detail: z.string().optional(),
  /**
   * Set when the person has to confirm the coordinator: an automatic start met the change, or a message waits for
   * a coordinator with status "error", "closed" or "interrupted". `detail` keeps the reason of an earlier error.
   */
  errorCode: z.enum([COORDINATOR_CONFIGURATION_CHANGED]).optional(),
  /** What changed, next to `errorCode`. Missing if the project was confirmed before the server kept the parts. */
  configurationChanges: z.array(coordinatorConfigurationChangeSchema).min(1).optional(),
  /**
   * Stands until `resetsAt`, also across a restart of the server. Without that time it stands until the coordinator
   * starts, another choice is made or the server restarts, and `since` says when it was reached.
   */
  quotaError: agentQuotaErrorSchema.extend({ since: z.iso.datetime().optional() }).optional(),
});

export const projectConversationSchema = z.object({
  projectId: projectSettingsSchema.shape.projectId,
  coordinator: projectCoordinatorSchema.nullable(),
  /**
   * The person's messages to the coordinator that wait for delivery, in delivery order. The ones whose turn
   * failed with an error wait again.
   * Its length is the waiting count. Each ID is the `id` of the conversation entry returned when it was sent.
   */
  waitingMessageIds: z.array(z.string().min(1)).optional(),
  acceptanceChecks: z.array(z.object({
    packageId: z.string().min(1),
    phase: z.enum(["baseline", "revision"]),
    since: z.iso.datetime(),
  })).optional(),
});

export const boardAnchorSchema = z.object({
  featureId: z.string().min(1),
  sampleId: z.string().min(1).optional(),
  boardRev: z.int().nonnegative(),
});

/** A Board action addressed to the coordinator. Only the server supplies its instructions. */
export const conversationIntentSchema = z.enum(["draft_board", "bind_tests"]);

export const conversationMessageSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    text: z.string().min(1),
    intent: conversationIntentSchema.optional(),
    anchors: z.array(boardAnchorSchema),
    questionCardId: z.string().min(1).optional(),
    pendingApprovalCardIds: z.array(z.string().min(1)).min(1).optional(),
    /** Stop ended the turn that covered this message, so it won't be answered. */
    stopped: z.literal(true).optional(),
    /**
     * This message waited when the person pressed Stop. It goes along with the coordinator's next start and doesn't
     * cause one. Gone once it is delivered.
     */
    held: z.literal(true).optional(),
  }),
  z.object({
    role: z.literal("coordinator"),
    text: z.string(),
    sessionId: z.string().min(1),
    status: z.enum(["streaming", "complete", "interrupted"]),
    /** The turn ended in an error and this is the error text, not a reply. */
    failure: z.literal(true).optional(),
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
  ...approvalContext,
  kind: z.literal("approval"),
  requestId: z.string().min(1),
  title: z.string(),
  toolCallId: z.string().min(1).optional(),
  toolKind: toolKindSchema.optional(),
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

/** One line that answers a question by accepting its recommendation, in the person's language. */
export const shortAnswerSchema = z.string().trim().min(1).max(40).regex(/^[^\r\n\u2028\u2029]*$/, "Expected one line");

export const questionCardSchema = cardOrigin.extend({
  kind: z.literal("question"),
  text: z.string().min(1),
  /** Answering the card with exactly this text is the same as typing it. */
  shortAnswer: shortAnswerSchema.optional(),
  featureIds: z.array(z.string().min(1)).optional(),
  /**
   * Set when the card asks whether to create another Task, with that Task's title. Answer it with "confirm" or
   * "decline". Any other text is refused.
   */
  taskConfirmation: z.object({ title: z.string() }).optional(),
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
  source: workItemMessageSchema.shape.source.optional(),
  previousWorkItemId: taskCard.shape.workItemId.optional(),
  reassignedTo: z.literal("coordinator").optional(),
});

const conflictFileSchema = z.string().min(1).refine(path => (
  !/^(?:[/\\]|[a-z]:)/i.test(path) && !path.includes("\0") && !path.split(/[\\/]/).includes("..") && path !== "."
), "Expected a repository-relative file path");

export const taskFailureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("land_refused"), candidateSha: gitShaSchema, refusal: landRefusalDetailsSchema.optional() }),
  z.object({
    kind: z.literal("conflict_markers"),
    tipSha: gitShaSchema,
    files: z.array(conflictFileSchema).min(1).max(50),
    // Callers can still read failure.candidateSha on a parsed card before narrowing its kind.
    candidateSha: z.never().optional(),
  }),
  z.strictObject({
    kind: z.literal("merge_conflict"),
    files: z.array(conflictFileSchema).min(1),
    targetBranch: z.string().min(1),
    repair: z.enum(["retrying", "paused"]),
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
    /** The click was remembered when this card was posted. `WorkItem.pendingMerge` says whether it still is. */
    mergeRemembered: z.literal(true).optional(),
  }),
  taskCard.extend({ kind: z.literal("task_ready"), candidate: workItemCandidateSchema }),
  taskCard.extend({
    kind: z.literal("task_failed"), detail: z.string().min(1),
    failure: taskFailureSchema.optional(),
    checks: workItemCheckSchema.optional(),
  }),
  taskCard.extend({
    kind: z.literal("task_stalled"),
    ...workItemStallSchema.shape,
    clearedAt: z.iso.datetime().optional(),
  }),
  taskCard.extend({
    kind: z.literal("task_base_behind"),
    targetBranch: z.string().min(1),
    targetSha: gitShaSchema,
    commitsBehind: z.int().positive(),
  }),
  z.object({
    kind: z.literal("acceptance_blocked"),
    packageId: z.string().min(1),
    version: z.int().positive(),
    state: z.enum(["infra_error", "rejected"]),
    detail: z.string().min(1),
    workItemId: z.never().optional(),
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

export const pendingDecisionEntrySchema = conversationCardEntrySchema.extend({
  card: z.discriminatedUnion("kind", [
    approvalCardSchema.safeExtend({ resolution: z.null() }),
    questionCardSchema.extend({ resolution: z.null() }),
  ]),
});

export const conversationEntrySchema = z.discriminatedUnion("kind", [
  conversationMessageEntrySchema,
  conversationCardEntrySchema,
]);

export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectCoordinatorActivity = z.infer<typeof projectCoordinatorActivitySchema>;
export type CoordinatorStep = z.infer<typeof coordinatorStepSchema>;
export type CoordinatorConfigurationChange = z.infer<typeof coordinatorConfigurationChangeSchema>;
export type ProjectCoordinator = z.infer<typeof projectCoordinatorSchema>;
export type ProjectConversation = z.infer<typeof projectConversationSchema>;
export type BoardAnchor = z.infer<typeof boardAnchorSchema>;
export type ConversationIntent = z.infer<typeof conversationIntentSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type ApprovalCard = z.infer<typeof approvalCardSchema>;
export type QuestionCard = z.infer<typeof questionCardSchema>;
export type TaskRoutedCard = z.infer<typeof taskRoutedCardSchema>;
export type TaskFailure = z.infer<typeof taskFailureSchema>;
export type ConversationCard = z.infer<typeof conversationCardSchema>;
export type ConversationMessageEntry = z.infer<typeof conversationMessageEntrySchema>;
export type ConversationCardEntry = z.infer<typeof conversationCardEntrySchema>;
export type PendingDecisionEntry = z.infer<typeof pendingDecisionEntrySchema>;
export type ConversationEntry = z.infer<typeof conversationEntrySchema>;
