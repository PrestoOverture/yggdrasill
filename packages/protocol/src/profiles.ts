import { z } from "zod";

export const profileEnvSchema = z.object({
  key: z.string(),
  value: z.string().optional(),
  secret: z.boolean(),
  hasValue: z.boolean().optional(),
});

export const profileSchema = z.object({
  id: z.string(),
  name: z.string(),
  agentId: z.string(),
  model: z.string().optional(),
  defaultMode: z.string().optional(),
  env: z.array(profileEnvSchema),
});

export type Profile = z.infer<typeof profileSchema>;
