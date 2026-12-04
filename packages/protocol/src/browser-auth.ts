import { z } from "zod";

export const browserSessionExchangeSchema = z.object({
  credential: z.string().min(1).max(128),
});

export const browserSessionSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  userAgent: z.string().nullable(),
});
export type BrowserSession = z.infer<typeof browserSessionSchema>;

export const browserSessionResponseSchema = z.object({ session: browserSessionSchema });
export const browserSessionsResponseSchema = z.object({ sessions: z.array(browserSessionSchema) });

export const pairingLinkResponseSchema = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});
export type PairingLinkResponse = z.infer<typeof pairingLinkResponseSchema>;

export const pairingFailureReasonSchema = z.enum(["invalid", "consumed", "revoked", "expired", "rate_limited"]);
export type PairingFailureReason = z.infer<typeof pairingFailureReasonSchema>;
export const pairingFailureResponseSchema = z.object({
  error: z.string(),
  reason: pairingFailureReasonSchema,
});
