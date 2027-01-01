import { z } from "zod";
import { boardStateSchema, featureSchema } from "./board.js";
import { eventCursorSchema, eventEnvelopeSchema } from "./events.js";
import { presetSchema, runSchema } from "./orchestration.js";
import { profileEnvSchema, profileSchema } from "./profiles.js";
import { projectSchema } from "./projects.js";
import { sessionInfoSchema } from "./sessions.js";
import { gitShaSchema } from "./work-items.js";

export const apiErrorSchema = z.object({ error: z.string() });
export const addProjectRequestSchema = projectSchema.pick({ path: true }).extend({
  /** Only after the person accepts the offer to create the repository or first commit. */
  initializeGit: z.boolean().optional(),
  /** Only after the person accepts the offer to create the missing folder. It gets a repository and a first commit. */
  createFolder: z.boolean().optional(),
});
export const projectGitRequiredSchema = apiErrorSchema.extend({
  /** `folder_missing`: the folder above exists, so the server can create this one with `createFolder`. */
  code: z.enum(["not_git_repository", "no_commits", "folder_missing"]),
});
export type ProjectGitRequired = z.infer<typeof projectGitRequiredSchema>;
export const pickDirectoryResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("picked"), path: z.string() }),
  z.object({ status: z.literal("cancelled") }),
]);
export const sessionListQuerySchema = sessionInfoSchema.pick({ projectId: true }).partial();
export const createSessionRequestSchema = sessionInfoSchema.pick({
  projectId: true, profileId: true, title: true, cwd: true,
}).partial({ title: true, cwd: true });
export const promptRequestSchema = z.object({ text: z.string() });
export const setSessionModeRequestSchema = z.object({ modeId: z.string().min(1) });
export const resolveApprovalRequestSchema = z.object({
  requestId: z.string(),
  optionId: z.string().nullable(),
});
export const sessionEventsQuerySchema = z.object({ after: eventCursorSchema.optional() });
export const markBoardSeenRequestSchema = boardStateSchema.shape.lastSeen.unwrap().pick({ eventSeq: true, commit: true });
/** Omit profileId to draft with the project's effective coordinator and model. */
export const draftBoardRequestSchema = z.object({ profileId: z.string().min(1).optional() });
export const draftBoardResponseSchema = sessionInfoSchema.pick({ profileId: true, agentId: true, model: true }).extend({
  sessionId: sessionInfoSchema.shape.id,
});
/** A failed startup has a History link only if the session was published. */
export const draftBoardErrorSchema = apiErrorSchema.extend({
  ...draftBoardResponseSchema.partial().shape,
  code: z.string().optional(),
});
export type DraftBoardRequest = z.infer<typeof draftBoardRequestSchema>;
export type DraftBoardResponse = z.infer<typeof draftBoardResponseSchema>;
export type DraftBoardError = z.infer<typeof draftBoardErrorSchema>;
export const boardTestRunResponseSchema = z.object({ runId: z.string().min(1) });
export const boardVerifyRequestSchema = z.strictObject({
  featureId: z.string().min(1), sampleId: z.string().min(1), baseSha: gitShaSchema.optional(),
});
export const boardVerifyResponseSchema = z.object({ verifyId: z.string().min(1) });
export type BoardVerifyRequest = z.infer<typeof boardVerifyRequestSchema>;
export type BoardVerifyResponse = z.infer<typeof boardVerifyResponseSchema>;
export const boardPositionSchema = z.object({
  branchId: z.string().min(1),
  place: featureSchema.shape.place.unwrap(),
});
export type BoardPosition = z.infer<typeof boardPositionSchema>;
export const moveBoardFeatureRequestSchema = boardPositionSchema.extend({
  expectedRev: z.int().nonnegative(),
});
export const rearrangeBoardGraphRequestSchema = z.strictObject({
  expectedRev: moveBoardFeatureRequestSchema.shape.expectedRev,
});

export const commitBoardRequestSchema = z.strictObject({
  branch: z.string().min(1), expectedRev: z.int().nonnegative(), expectedHead: gitShaSchema, expectedRefSha: gitShaSchema,
});
export const resolveBoardRequestSchema = commitBoardRequestSchema.extend({ choice: z.enum(["keep_board", "use_branch"]) });
export type CommitBoardRequest = z.infer<typeof commitBoardRequestSchema>;
export type ResolveBoardRequest = z.infer<typeof resolveBoardRequestSchema>;

export const createProfileRequestSchema = profileSchema.omit({ id: true, signedIn: true }).extend({
  env: z.array(profileEnvSchema.omit({ hasValue: true })),
});
export const updateProfileRequestSchema = createProfileRequestSchema.omit({ ownSignIn: true }).partial();
export const publicProfileSchema = profileSchema.extend({
  env: z.array(z.discriminatedUnion("secret", [
    profileEnvSchema.extend({ secret: z.literal(false) }),
    profileEnvSchema.extend({
      secret: z.literal(true),
      value: z.literal("••••"),
      hasValue: z.boolean(),
    }),
  ])),
});

export const createPresetRequestSchema = presetSchema.omit({ id: true });
export const updatePresetRequestSchema = createPresetRequestSchema.partial();
export const createRunRequestSchema = runSchema.pick({ projectId: true, presetId: true, prompt: true }).extend({
  overrides: z.object({
    roles: z.array(z.object({ index: z.int().nonnegative(), profileId: z.string().min(1) })).optional(),
    rounds: z.int().min(1).max(5).optional(),
    maxConcurrentWorkers: z.int().positive().optional(),
  }).optional(),
});

export const clientMessageSchema = z.object({
  type: z.literal("hello"),
  afterSeq: eventCursorSchema.optional(),
});

export const serverMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    sessions: z.array(sessionInfoSchema),
    projects: z.array(projectSchema),
  }),
  z.object({ type: z.literal("event"), envelope: eventEnvelopeSchema }),
  z.object({ type: z.literal("session"), session: sessionInfoSchema }),
  z.object({ type: z.literal("run"), run: runSchema }),
  z.object({
    type: z.literal("board"),
    projectId: z.string().refine(id => id.trim().length > 0),
    rev: z.number(),
  }),
]);

export type ApiError = z.infer<typeof apiErrorSchema>;
export type AddProjectRequest = z.infer<typeof addProjectRequestSchema>;
export type PickDirectoryResponse = z.infer<typeof pickDirectoryResponseSchema>;
export type SessionListQuery = z.infer<typeof sessionListQuerySchema>;
export type CreateSessionRequest = z.infer<typeof createSessionRequestSchema>;
export type PromptRequest = z.infer<typeof promptRequestSchema>;
export type ResolveApprovalRequest = z.infer<typeof resolveApprovalRequestSchema>;
export type SessionEventsQuery = z.infer<typeof sessionEventsQuerySchema>;
export type MarkBoardSeenRequest = z.infer<typeof markBoardSeenRequestSchema>;
export type BoardTestRunResponse = z.infer<typeof boardTestRunResponseSchema>;
export type CreateProfileRequest = z.infer<typeof createProfileRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type CreatePresetRequest = z.infer<typeof createPresetRequestSchema>;
export type CreateRunRequest = z.infer<typeof createRunRequestSchema>;
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
