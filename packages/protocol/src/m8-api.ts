import { z } from "zod";
import { agentChoiceSchema } from "./agent-settings.js";
import { apiErrorSchema, clientMessageSchema, serverMessageSchema } from "./api.js";
import {
  approvalCardSchema, boardAnchorSchema, COORDINATOR_CONFIGURATION_CHANGED, coordinatorConfigurationChangeSchema, conversationCardEntrySchema, conversationEntrySchema,
  conversationIntentSchema, conversationMessageEntrySchema, pendingDecisionEntrySchema, projectConversationSchema, projectSettingsSchema,
  shortAnswerSchema, taskRoutedCardSchema,
} from "./project-conversation.js";
import { checkSkipsSchema, commitIdentitySchema, gitShaSchema, taskOutcomeSchema, workItemCommitMessageSchema, workItemMessageSchema, workItemReviewVerdictSchema, workItemSchema } from "./work-items.js";
import { MAX_UNMERGED_LINE, mergeLineResultSchema, taskCandidateRefSchema } from "./work-items.js";

const id = z.string().min(1);
const messageText = z.string().refine(text => text.trim().length > 0, "Enter a message");
export const MAX_MESSAGE_TEXT_LENGTH = 64 * 1024;
const boundedMessageText = messageText.max(MAX_MESSAGE_TEXT_LENGTH, `Message must be at most ${MAX_MESSAGE_TEXT_LENGTH} characters`);
const revision = { revision: z.int().nonnegative() };
const projectId = projectSettingsSchema.shape.projectId;

export const m8InvalidRequestBodySchema = apiErrorSchema.extend({
  error: z.literal("Invalid request body"),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});

export const DEFAULT_CONVERSATION_PAGE_SIZE = 100;
export const MAX_CONVERSATION_PAGE_SIZE = 200;

// The HTTP layer passes the query values as URLSearchParams strings.
const queryInteger = z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.int().positive());
export const conversationHistoryQuerySchema = z.object({
  beforeSeq: queryInteger.optional(),
  limit: queryInteger.pipe(z.int().max(MAX_CONVERSATION_PAGE_SIZE)).optional(),
});

export const projectConversationResponseSchema = z.object({
  ...revision,
  conversation: projectConversationSchema,
  entries: z.array(conversationEntrySchema),
  nextBeforeSeq: z.int().positive().nullable(),
  /** All unresolved decisions, including coordinator approvals, independent of this page. */
  pendingDecisions: z.array(pendingDecisionEntrySchema).refine(
    entries => entries.every((entry, index) => index === 0 || entries[index - 1].seq < entry.seq),
    "Pending decisions must be in ascending conversation order",
  ).optional(),
});

/** Only an address at the start of the composer selects a Task. Preserve the original text on send. */
export function parseTaskAddress(text: string): number | null {
  const match = /^#([0-9]+)(?::\s*|\s+)\S/.exec(text.trim());
  return match ? Number(match[1]) : null;
}

export const taskUnavailableSchema = apiErrorSchema.extend({ code: z.literal("task_unavailable") });
export const stopCoordinatorTurnRequestSchema = z.strictObject({ turnId: id });
export const stopCoordinatorTurnResponseSchema = z.object({
  turnId: id,
  workingTaskNumbers: z.array(z.int().positive()),
  runningAcceptanceChecks: z.int().nonnegative(),
});

// As in the conversation: missing if the project was confirmed before the server kept the parts.
const configurationChanges = z.array(coordinatorConfigurationChangeSchema).min(1).optional();

/** Starting again without a new message. The request has no body. */
export const startCoordinatorResponseSchema = z.object({ ...revision, conversation: projectConversationSchema });
export const startCoordinatorRefusedSchema = apiErrorSchema.extend({
  code: z.enum(["coordinator_active", "no_waiting_messages", COORDINATOR_CONFIGURATION_CHANGED]),
  /** Only with the code for a changed configuration. */
  changes: configurationChanges,
});

/** Refuses a message, answer or redirect to the coordinator with 409. Selecting the same coordinator again confirms it. */
export const coordinatorConfigurationChangedSchema = apiErrorSchema.extend({
  code: z.literal(COORDINATOR_CONFIGURATION_CHANGED),
  changes: configurationChanges,
});

export const sendConversationMessageRequestSchema = z.strictObject({
  text: boundedMessageText,
  intent: conversationIntentSchema.optional(),
  anchors: z.array(boardAnchorSchema).optional(),
  route: z.literal("coordinator").optional(),
});

export const selectCoordinatorRequestSchema = agentChoiceSchema.extend({
  providerChangeConfirmation: id.optional(),
});

export const selectCoordinatorResponseSchema = z.object({
  ...revision,
  conversation: projectConversationSchema,
  settings: projectSettingsSchema,
});

export const providerChangeConfirmationRequiredSchema = apiErrorSchema.extend({
  code: z.literal("provider_change_confirmation_required"),
  confirmationToken: id,
  fromProfileId: id,
  toProfileId: id,
});

export const updateProjectSettingsRequestSchema = z.strictObject({
  providerChangeConfirmation: id.optional(),
  ...projectSettingsSchema.pick({
    instructions: true, decisions: true, maxConcurrentTasks: true, workerAutonomy: true, autoFalsify: true, acceptance: true,
    agents: true,
  }).partial().shape,
});

export const projectSettingsResponseSchema = z.object({ ...revision, settings: projectSettingsSchema });

export const resolveApprovalCardRequestSchema = z.strictObject({ optionId: id });
export const resolveApprovalCardResponseSchema = conversationCardEntrySchema.extend({ card: approvalCardSchema });
export const answerQuestionCardRequestSchema = z.strictObject({ text: boundedMessageText });

export const workItemListResponseSchema = z.object({ ...revision, workItems: z.array(workItemSchema) });
export const taskOutcomesResponseSchema = z.object({ outcomes: z.array(taskOutcomeSchema) });

export const workItemDetailResponseSchema = z.object({
  /** Actual range for a pre-upgrade candidate. New candidates carry workItem.commit instead. */
  legacyCommits: z.array(z.object({ sha: gitShaSchema, subject: z.string(), author: commitIdentitySchema })).optional(),
  legacyBoardChanged: z.boolean().optional(),
  ...revision,
  workItem: workItemSchema,
  messages: z.array(workItemMessageSchema),
  cards: z.array(conversationCardEntrySchema),
  diff: z.string().nullable(),
  /**
   * `diff` is what the Task's checkout holds now against its base, uncommitted and new files included: the Task has no
   * candidate yet. Read the detail again when the Task's activity shows a new `lastStep` or `changedFiles`.
   */
  unfinished: z.literal(true).optional(),
  /** Only with `unfinished`: the patch was cut because it is too large. */
  diffTruncated: z.literal(true).optional(),
  /** Cumulative patch from the lowest unmerged Task's tested branch commit to this candidate. */
  lineDiff: z.object({ baseSha: gitShaSchema, candidateSha: gitShaSchema, diff: z.string() }).optional(),
});

export const messageWorkItemRequestSchema = z.strictObject({ text: boundedMessageText });
export const reassignWorkItemRequestSchema = z.union([
  z.strictObject({ routeCardId: id, targetWorkItemId: id }),
  z.strictObject({ routeCardId: id, target: z.literal("coordinator"), targetWorkItemId: z.never().optional() }),
]);
export const reassignWorkItemResponseSchema = conversationCardEntrySchema.extend({ card: taskRoutedCardSchema });
export const rebaseWorkItemRequestSchema = z.strictObject({ candidateSha: gitShaSchema });
/** POST /tasks/:taskId/commit-message returns the rebuilding WorkItem (202). A later Merge needs a new click. */
export const updateWorkItemCommitMessageRequestSchema = workItemCommitMessageSchema.extend({ candidateSha: gitShaSchema });
export type UpdateWorkItemCommitMessageRequest = z.infer<typeof updateWorkItemCommitMessageRequestSchema>;

export const runWorkItemHostCheckRequestSchema = z.strictObject({ candidateSha: gitShaSchema });
export const landWorkItemRequestSchema = rebaseWorkItemRequestSchema.extend({
  confirmChecksUnavailable: z.literal(true).optional(),
  confirmPartialChecks: z.literal(true).optional(),
  confirmUnreviewed: z.literal(true).optional(),
  confirmAcceptanceFailed: z.literal(true).optional(),
});

/** 409 on single Merge or rebase and retest while the recorded prerequisite is outstanding. */
export const mergeFirstRefusedSchema = apiErrorSchema.extend({
  code: z.literal("merge_first"), buildsOn: taskCandidateRefSchema,
});
export type MergeFirstRefused = z.infer<typeof mergeFirstRefusedSchema>;

/** POST /tasks/:taskId/land-line. The last entry names :taskId. No confirmation or substitute SHAs. */
export const landLineRequestSchema = z.strictObject({
  candidates: z.array(z.strictObject({ workItemId: id, candidateSha: gitShaSchema })).min(2).max(MAX_UNMERGED_LINE)
    .refine(line => new Set(line.map(entry => entry.workItemId)).size === line.length, "Duplicate Task in line"),
});
export const landLineResponseSchema = mergeLineResultSchema;
export type LandLineRequest = z.infer<typeof landLineRequestSchema>;
export type LandLineResponse = z.infer<typeof landLineResponseSchema>;

/** Refuses POST /tasks/:taskId/land/take-back with 409. The request has no body and returns the Task. */
export const takeBackMergeRefusedSchema = apiErrorSchema.extend({ code: z.enum(["merge_started", "no_pending_merge"]) });

export const acceptanceFailedConfirmationRequiredSchema = apiErrorSchema.extend({
  code: z.literal("acceptance_failed_confirmation_required"),
  candidateSha: gitShaSchema,
});

export const unreviewedConfirmationRequiredSchema = apiErrorSchema.extend({
  code: z.literal("unreviewed_confirmation_required"),
  candidateSha: gitShaSchema,
});

export const checksUnavailableConfirmationRequiredSchema = apiErrorSchema.extend({
  code: z.literal("checks_unavailable_confirmation_required"),
  candidateSha: gitShaSchema,
});

export const partialChecksConfirmationRequiredSchema = apiErrorSchema.extend({
  code: z.literal("partial_checks_confirmation_required"),
  candidateSha: gitShaSchema,
  skippedCount: z.int().positive(),
  /** Which tests are new skips, or why they couldn't be compared. */
  skips: checkSkipsSchema.optional(),
});

export const workItemCandidateChangedSchema = apiErrorSchema.extend({
  code: z.literal("candidate_changed"),
  candidateSha: gitShaSchema.nullable(),
});

export const updateWorkItemCommitMessageRefusedSchema = z.union([
  workItemCandidateChangedSchema,
  apiErrorSchema.extend({ code: z.enum(["task_not_ready", "queued_follow_up", "host_check_running", "private_commit_message"]) }),
]);

// Coordinator create_task arguments. Profile and dependency lookup is server-owned.
export const createWorkItemRequestSchema = z.strictObject({
  title: messageText,
  brief: messageText,
  ...agentChoiceSchema.shape,
  featureIds: z.array(id).optional(),
  dependsOn: z.array(id).optional(),
  acceptancePackageId: id.optional(),
});

export const workItemToolTargetSchema = z.strictObject({ workItemId: id });
export const reviewCandidateTargetSchema = workItemToolTargetSchema.extend({
  candidateSha: gitShaSchema,
  attempt: z.int().positive(),
});
export const approveCandidateRequestSchema = reviewCandidateTargetSchema.extend({
  summary: messageText, mergeNote: workItemReviewVerdictSchema.shape.mergeNote,
});
export const requestReworkRequestSchema = reviewCandidateTargetSchema.extend({ findings: messageText });
export const messageWorkItemToolRequestSchema = workItemToolTargetSchema.extend({
  ...messageWorkItemRequestSchema.shape,
  /** A new title for the Task, when the message adds work that the old one doesn't cover. */
  title: messageText.optional(),
});
export const askWorkItemQuestionRequestSchema = z.strictObject({ text: messageText });
export const askCoordinatorQuestionRequestSchema = z.strictObject({
  text: boundedMessageText,
  shortAnswer: shortAnswerSchema.optional(),
  featureIds: z.array(id).optional(),
});

export const m8ClientMessageSchema = clientMessageSchema.extend({ m8: z.literal(true) });

export const m8ServerUpdateSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("m8_ready") }),
  z.object({ type: z.literal("m8_project_settings"), ...projectSettingsResponseSchema.shape }),
  z.object({ type: z.literal("m8_conversation"), ...revision, conversation: projectConversationSchema }),
  z.object({ type: z.literal("m8_conversation_entry"), ...revision, entry: conversationEntrySchema }),
  z.object({ type: z.literal("m8_work_item"), ...revision, workItem: workItemSchema }),
]);

export const m8ServerMessageSchema = z.discriminatedUnion("type", [serverMessageSchema, m8ServerUpdateSchema]);

/**
 * What a running Task's worker does now: thinking, or the kind of tool it uses. Never a command, path, title or
 * other content, so it can be shown anywhere.
 */
export const taskActivitySchema = z.enum([
  "thinking", "read", "edit", "delete", "move", "search", "execute", "fetch", "switch_mode", "other",
]);

/** A step a worker finished: the kind of the tool, never what it did. */
export const taskStepSchema = z.object({
  kind: taskActivitySchema.exclude(["thinking"]),
  at: z.iso.datetime(),
});

/**
 * Sent to M8 clients when a Task's activity changes, and after `m8_ready` for each Task that has one. `null` once the
 * worker's turn has ended. It isn't stored and has no revision. Kept out of `m8ServerUpdateSchema` so existing
 * exhaustive client switches still compile; older pages ignore it.
 */
export const taskActivitySignalSchema = z.object({
  type: z.literal("m8_task_activity"),
  projectId: id,
  workItemId: id,
  activity: taskActivitySchema.nullable(),
  /** The tool the worker finished last in this turn and when. Missing before the first one. */
  lastStep: taskStepSchema.optional(),
  /**
   * Files in the Task's checkout that differ from its base, uncommitted and new ones included. Counted at the start of
   * the turn and after steps end. Missing while unknown.
   */
  changedFiles: z.int().nonnegative().optional(),
  /** When this turn's prompt was sent. Missing with `activity: null`. */
  turnStartedAt: z.iso.datetime().optional(),
  /**
   * When anything last arrived from the worker in this turn: a thought, text, a tool or a plan. Missing before the
   * first. A newer one alone is sent at most every five seconds.
   */
  lastSignAt: z.iso.datetime().optional(),
});

export type M8InvalidRequestBody = z.infer<typeof m8InvalidRequestBodySchema>;
export type ConversationHistoryQuery = z.infer<typeof conversationHistoryQuerySchema>;
export type ProjectConversationResponse = z.infer<typeof projectConversationResponseSchema>;
export type TaskUnavailable = z.infer<typeof taskUnavailableSchema>;
export type StopCoordinatorTurnRequest = z.infer<typeof stopCoordinatorTurnRequestSchema>;
export type StopCoordinatorTurnResponse = z.infer<typeof stopCoordinatorTurnResponseSchema>;
export type StartCoordinatorResponse = z.infer<typeof startCoordinatorResponseSchema>;
export type StartCoordinatorRefused = z.infer<typeof startCoordinatorRefusedSchema>;
export type CoordinatorConfigurationChanged = z.infer<typeof coordinatorConfigurationChangedSchema>;
export type SendConversationMessageRequest = z.infer<typeof sendConversationMessageRequestSchema>;
export type SelectCoordinatorRequest = z.infer<typeof selectCoordinatorRequestSchema>;
export type SelectCoordinatorResponse = z.infer<typeof selectCoordinatorResponseSchema>;
export type ProviderChangeConfirmationRequired = z.infer<typeof providerChangeConfirmationRequiredSchema>;
export type UpdateProjectSettingsRequest = z.infer<typeof updateProjectSettingsRequestSchema>;
export type ProjectSettingsResponse = z.infer<typeof projectSettingsResponseSchema>;
export type ResolveApprovalCardRequest = z.infer<typeof resolveApprovalCardRequestSchema>;
export type ResolveApprovalCardResponse = z.infer<typeof resolveApprovalCardResponseSchema>;
export type AnswerQuestionCardRequest = z.infer<typeof answerQuestionCardRequestSchema>;
export type WorkItemListResponse = z.infer<typeof workItemListResponseSchema>;
export type TaskOutcomesResponse = z.infer<typeof taskOutcomesResponseSchema>;
export type WorkItemDetailResponse = z.infer<typeof workItemDetailResponseSchema>;
export type MessageWorkItemRequest = z.infer<typeof messageWorkItemRequestSchema>;
export type ReassignWorkItemRequest = z.infer<typeof reassignWorkItemRequestSchema>;
export type ReassignWorkItemResponse = z.infer<typeof reassignWorkItemResponseSchema>;
export type RebaseWorkItemRequest = z.infer<typeof rebaseWorkItemRequestSchema>;
export type RunWorkItemHostCheckRequest = z.infer<typeof runWorkItemHostCheckRequestSchema>;
export type LandWorkItemRequest = z.infer<typeof landWorkItemRequestSchema>;
export type TakeBackMergeRefused = z.infer<typeof takeBackMergeRefusedSchema>;
export type ChecksUnavailableConfirmationRequired = z.infer<typeof checksUnavailableConfirmationRequiredSchema>;
export type PartialChecksConfirmationRequired = z.infer<typeof partialChecksConfirmationRequiredSchema>;
export type WorkItemCandidateChanged = z.infer<typeof workItemCandidateChangedSchema>;
export type CreateWorkItemRequest = z.infer<typeof createWorkItemRequestSchema>;
export type WorkItemToolTarget = z.infer<typeof workItemToolTargetSchema>;
export type MessageWorkItemToolRequest = z.infer<typeof messageWorkItemToolRequestSchema>;
export type AskWorkItemQuestionRequest = z.infer<typeof askWorkItemQuestionRequestSchema>;
export type AskCoordinatorQuestionRequest = z.infer<typeof askCoordinatorQuestionRequestSchema>;
export type M8ClientMessage = z.infer<typeof m8ClientMessageSchema>;
export type M8ServerUpdate = z.infer<typeof m8ServerUpdateSchema>;
export type M8ServerMessage = z.infer<typeof m8ServerMessageSchema>;
export type TaskActivity = z.infer<typeof taskActivitySchema>;
export type TaskStep = z.infer<typeof taskStepSchema>;
export type TaskActivitySignal = z.infer<typeof taskActivitySignalSchema>;
