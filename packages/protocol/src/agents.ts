import { z } from "zod";

export const agentDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  command: z.string(),
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()).optional(),
  docsUrl: z.string().optional(),
  notes: z.string().optional(),
  modelEnv: z.string().optional(),
  modelArg: z.string().optional(),
});

export const agentCapabilitiesSchema = z.object({
  approvals: z.boolean(),
  cancel: z.boolean(),
  loadSession: z.boolean(),
  mcpHttp: z.boolean(),
  mcpStdio: z.boolean(),
  usage: z.boolean(),
});

export const agentAvailabilitySchema = z.object({
  id: z.string(),
  available: z.boolean(),
  autonomousWorkerEligible: z.boolean().optional(),
  resolvedCommand: z.string().optional(),
  version: z.string().optional(),
  reason: z.string().optional(),
});

export type AgentDef = z.infer<typeof agentDefSchema>;
export type AgentCapabilities = z.infer<typeof agentCapabilitiesSchema>;
export type AgentAvailability = z.infer<typeof agentAvailabilitySchema>;
