import { z } from "zod";

const id = z.string().min(1);

export const agentChoiceSchema = z.strictObject({
  profileId: id,
  model: id.optional(),
});

export const orchestrationAgentSettingsSchema = z.strictObject({
  coordinator: agentChoiceSchema.optional(),
  // Omitted preserves unrestricted legacy dispatch. An empty pool allows no workers.
  workers: z.array(agentChoiceSchema).optional(),
});

export const agentSettingsSchema = z.strictObject({
  orchestration: orchestrationAgentSettingsSchema,
});

export const updateAgentSettingsRequestSchema = agentSettingsSchema.partial();
export const agentSettingsResponseSchema = z.object({
  revision: z.int().nonnegative(),
  settings: agentSettingsSchema,
});

export const checkProfileRequestSchema = agentChoiceSchema.pick({ model: true }).optional();
export const profileAuthSchema = z.enum(["authenticated", "unauthenticated", "not_required", "unknown"]);

// Allow only public check data. The server must sanitize hints and errors before serialization.
export const profileCheckResultSchema = z.strictObject({
  profileId: id,
  auth: profileAuthSchema,
  loginHint: z.string().optional(),
  mcp: z.boolean(),
  models: z.array(z.strictObject({ id, name: z.string().optional() })).optional(),
  currentModel: id.optional(),
  checkedAt: z.iso.datetime(),
  error: z.string().optional(),
});

export const profileChecksResponseSchema = z.strictObject({
  checks: z.array(profileCheckResultSchema),
});

export const listProfilesEntrySchema = z.strictObject({
  id,
  name: z.string(),
  agentId: id,
  builtIn: z.boolean(),
  model: agentChoiceSchema.shape.model,
  autonomousEligible: z.boolean().optional(),
});

export const listProfilesResultSchema = z.strictObject({
  profiles: z.array(listProfilesEntrySchema),
});

export type AgentChoice = z.infer<typeof agentChoiceSchema>;
export type OrchestrationAgentSettings = z.infer<typeof orchestrationAgentSettingsSchema>;
export type AgentSettings = z.infer<typeof agentSettingsSchema>;
export type UpdateAgentSettingsRequest = z.infer<typeof updateAgentSettingsRequestSchema>;
export type AgentSettingsResponse = z.infer<typeof agentSettingsResponseSchema>;
export type CheckProfileRequest = z.infer<typeof checkProfileRequestSchema>;
export type ProfileAuth = z.infer<typeof profileAuthSchema>;
export type ProfileCheckResult = z.infer<typeof profileCheckResultSchema>;
export type ProfileChecksResponse = z.infer<typeof profileChecksResponseSchema>;
export type ListProfilesEntry = z.infer<typeof listProfilesEntrySchema>;
export type ListProfilesResult = z.infer<typeof listProfilesResultSchema>;
