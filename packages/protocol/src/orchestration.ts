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
  error: z.string().optional(),
});

export type Preset = z.infer<typeof presetSchema>;
export type Run = z.infer<typeof runSchema>;

export const validatedPresetSchema = presetSchema.superRefine((preset, ctx) => {
  const count = (role: Preset["roles"][number]["role"]) =>
    preset.roles.filter(entry => entry.role === role).length;
  const issue = (field: "roles" | "rounds", message: string) =>
    ctx.addIssue({ code: "custom", path: [field], message });

  switch (preset.topology) {
    case "solo":
      if (count("participant") < 1) issue("roles", "Solo requires at least one participant");
      break;
    case "lead_workers":
      if (count("lead") !== 1 || count("worker") < 1) {
        issue("roles", "Lead–workers requires exactly one lead and at least one worker");
      }
      break;
    case "roundtable":
      if (count("participant") < 2 || count("synthesizer") !== 1) {
        issue("roles", "Roundtable requires at least two participants and exactly one synthesizer");
      }
      if (preset.rounds === undefined || !Number.isInteger(preset.rounds) || preset.rounds < 1 || preset.rounds > 5) {
        issue("rounds", "Roundtable requires an integer number of rounds from 1 to 5");
      }
      break;
  }
});
