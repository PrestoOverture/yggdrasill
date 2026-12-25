import { z } from "zod";

/** What waits for the person in a project, by kind. Open approval and question cards, and Ready Tasks. */
export const projectWaitingSchema = z.object({
  approvals: z.int().nonnegative(),
  questions: z.int().nonnegative(),
  ready: z.int().nonnegative(),
});

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  addedAt: z.string(),
  /** Sent by the project list and the WS snapshot. Absent from older servers: the number is unknown, not zero. */
  waiting: projectWaitingSchema.optional(),
});

/**
 * WS frame, sent to every live peer whichever project it shows: the numbers of `projectId` changed. Kept out of
 * `serverMessageSchema` so existing exhaustive client switches still compile; older pages ignore it.
 */
export const projectWaitingSignalSchema = z.object({
  type: z.literal("project_waiting"),
  projectId: z.string().min(1),
  waiting: projectWaitingSchema,
});

export type Project = z.infer<typeof projectSchema>;
export type ProjectWaiting = z.infer<typeof projectWaitingSchema>;
export type ProjectWaitingSignal = z.infer<typeof projectWaitingSignalSchema>;
