import { z } from "zod";

// Sign-in of a profile with its own account (`ownSignIn`). The server runs the agent's own
// sign-in: it hands out the link and passes the code on. Neither is stored.
//
//   GET    /api/profiles/:id/sign-in       -> ProfileSignIn
//   POST   /api/profiles/:id/sign-in       -> ProfileSignIn, starting one or returning the running one
//   POST   /api/profiles/:id/sign-in/code  AnswerProfileSignInRequest -> ProfileSignIn, once it has ended
//   DELETE /api/profiles/:id/sign-in       -> 204, cancels
//   POST   /api/profiles/:id/sign-out      -> 204

const signInId = z.uuid();
const running = { signInId, expiresAt: z.iso.datetime() };

export const profileSignInFailureSchema = z.enum([
  /** The agent refused the code. */
  "code_rejected",
  /** Nobody answered in time. */
  "expired",
  /** The agent couldn't start or finish the sign-in, or didn't keep it. */
  "agent_failed",
]);

export const profileSignInSchema = z.discriminatedUnion("state", [
  /** No sign-in since the server started, or the last one was cancelled. */
  z.strictObject({ state: z.literal("idle") }),
  z.strictObject({ state: z.literal("starting"), ...running }),
  /** `url` is Google's sign-in page. Open it, then send the code it shows. */
  z.strictObject({ state: z.literal("waiting"), ...running, url: z.url() }),
  z.strictObject({ state: z.literal("verifying"), ...running }),
  /** The profile is signed in, and a new check of it holds its models. */
  z.strictObject({ state: z.literal("succeeded"), signInId }),
  z.strictObject({ state: z.literal("failed"), signInId, reason: profileSignInFailureSchema, error: z.string() }),
]);

export const answerProfileSignInRequestSchema = z.strictObject({
  signInId,
  /** The code of Google's page, or the address of that page. One line. */
  code: z.string().min(1).max(4096),
});

/** The `code` of an error answer about signing in, signing out or deleting such a profile. */
export const profileSignInErrorCodeSchema = z.enum([
  /** A session of the profile is working. */
  "profile_in_use",
  /** The profile has no sign-in of its own. */
  "sign_in_unsupported",
  /** Sign out before signing in again. */
  "already_signed_in",
  /** That sign-in doesn't wait for a code. */
  "sign_in_not_waiting",
  /** Neither a code nor the address of this sign-in's page. The sign-in goes on. */
  "sign_in_code_invalid",
  /** A sign-in or a removal of this profile is under way. */
  "profile_busy",
  /** The profile has to be signed in first. */
  "not_signed_in",
]);

export type ProfileSignInFailure = z.infer<typeof profileSignInFailureSchema>;
export type ProfileSignIn = z.infer<typeof profileSignInSchema>;
export type AnswerProfileSignInRequest = z.infer<typeof answerProfileSignInRequestSchema>;
export type ProfileSignInErrorCode = z.infer<typeof profileSignInErrorCodeSchema>;
