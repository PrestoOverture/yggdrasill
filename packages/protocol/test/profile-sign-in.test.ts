import { expect, test } from "bun:test";
import {
  answerProfileSignInRequestSchema, createProfileRequestSchema, profileSignInSchema, publicProfileSchema,
  updateProfileRequestSchema,
} from "../src/index.js";

const signInId = "00000000-0000-4000-8000-000000000000";
const expiresAt = "2027-01-01T08:15:00.000Z";

test("a profile gets its own sign-in only when it is created, and only the server says whether it is signed in", () => {
  const input = { name: "Work", agentId: "antigravity", env: [], ownSignIn: true, signedIn: true };
  expect(createProfileRequestSchema.parse(input)).toEqual({ name: "Work", agentId: "antigravity", env: [], ownSignIn: true });
  expect(updateProfileRequestSchema.parse({ ownSignIn: false, signedIn: true, name: "Other" })).toEqual({ name: "Other" });
  expect(publicProfileSchema.parse({ ...input, id: "a" })).toMatchObject({ ownSignIn: true, signedIn: true });
});

test("a sign-in has a link only while it waits for the code, and a failure only a fixed reason", () => {
  const waiting = { state: "waiting", signInId, expiresAt, url: "https://accounts.google.com/o/oauth2/auth?state=a" };
  for (const value of [
    { state: "idle" }, { state: "starting", signInId, expiresAt }, waiting, { state: "verifying", signInId, expiresAt },
    { state: "succeeded", signInId }, { state: "failed", signInId, reason: "code_rejected", error: "Refused" },
  ]) expect(profileSignInSchema.parse(value)).toEqual(value as never);
  expect(profileSignInSchema.safeParse({ ...waiting, state: "verifying" }).success).toBeFalse();
  expect(profileSignInSchema.safeParse({ state: "failed", signInId, reason: "other", error: "x" }).success).toBeFalse();
  expect(answerProfileSignInRequestSchema.safeParse({ signInId, code: "x".repeat(4097) }).success).toBeFalse();
  expect(answerProfileSignInRequestSchema.safeParse({ signInId, code: "abc", profileId: "a" }).success).toBeFalse();
});
