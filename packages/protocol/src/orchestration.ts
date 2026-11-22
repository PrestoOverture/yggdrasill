import { z } from "zod";

export const topologySchema = z.enum(["solo", "lead_workers", "roundtable"]);

export const presetSchema = z.object({
  id: z.string(),
  name: z.string(),
  topology: topologySchema,
  roles: z.array(z.object({
    role: z.enum(["lead", "worker", "participant", "synthesizer"]),
    profileId: z.string(),
    access: z.enum(["ro", "rw"]),
    isolation: z.enum(["none", "worktree", "snapshot"]),
  })),
  rounds: z.number().optional(),
  maxConcurrentWorkers: z.number().optional(),
});

export const runSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  presetId: z.string(),
  topology: topologySchema,
  prompt: z.string(),
  status: z.enum(["running", "done", "error", "cancelled"]),
  sessionIds: z.array(z.string()),
  createdAt: z.string(),
  result: z.string().optional(),
});

export type Preset = z.infer<typeof presetSchema>;
export type Run = z.infer<typeof runSchema>;
