import { z } from "zod";
import { sessionStatusSchema } from "./events.js";

export const sessionInfoSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  profileId: z.string(),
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
});

export type SessionInfo = z.infer<typeof sessionInfoSchema>;
