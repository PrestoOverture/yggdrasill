import { z } from "zod";
import { agentChoiceSchema } from "./agent-settings.js";
import { sessionStatusSchema } from "./events.js";

export const sessionModeSchema = z.object({
  currentId: z.string(),
  available: z.array(z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
  })),
});

export type SessionMode = z.infer<typeof sessionModeSchema>;

export const sessionInfoSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  profileId: z.string(),
  model: agentChoiceSchema.shape.model,
  agentId: z.string(),
  title: z.string(),
  cwd: z.string(),
  status: sessionStatusSchema,
  createdAt: z.string(),
  runId: z.string().optional(),
  role: z.string().optional(),
  worktreeId: z.string().optional(),
  access: z.enum(["ro", "rw"]).optional(),
  agentSessionId: z.string().optional(),
  mode: sessionModeSchema.optional(),
});

export type SessionInfo = z.infer<typeof sessionInfoSchema>;
