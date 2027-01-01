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
  /** Antigravity only: the profile has its own sign-in, not the one of this computer. Set when it is created. */
  ownSignIn: z.boolean().optional(),
  /** For `ownSignIn` only, and set by the server: whether the profile is signed in. */
  signedIn: z.boolean().optional(),
});

export type Profile = z.infer<typeof profileSchema>;
