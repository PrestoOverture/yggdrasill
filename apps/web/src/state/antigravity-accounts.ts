import {
  profileSignInErrorCodeSchema,
  type AnswerProfileSignInRequest,
  type Profile,
  type ProfileCheckResult,
  type ProfileSignIn,
  type ProfileSignInErrorCode,
  type ProfileSignInFailure,
  type PublicProfile,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { getStrings, type UiLocale } from "../i18n/strings.js";

export const ANTIGRAVITY_AGENT_ID = "antigravity";
export const BUILTIN_ANTIGRAVITY_PROFILE_ID = "default:antigravity";
export const GOOGLE_SIGN_IN_URL_PREFIX = "https://accounts.google.com/";
export const SIGN_IN_POLL_INTERVAL_MS = 2500;

export type AccountBusyAction =
  | "starting"
  | "submitting"
  | "cancelling"
  | "signing_out"
  | "deleting";

export type AccountConfirmAction = "sign_out" | "delete";

export type AccountSignInEntryState = {
  signIn: ProfileSignIn;
  busy: AccountBusyAction | null;
  error: string | null;
  errorCode: ProfileSignInErrorCode | null;
  confirmAction: AccountConfirmAction | null;
  justSucceeded: boolean;
};

export type AntigravityAccountsState = {
  byProfileId: ReadonlyMap<string, AccountSignInEntryState>;
};

export type AntigravitySignInApi = {
  getProfileSignIn: (id: string) => Promise<ProfileSignIn>;
  startProfileSignIn: (id: string) => Promise<ProfileSignIn>;
  answerProfileSignIn: (
    id: string,
    payload: AnswerProfileSignInRequest,
  ) => Promise<ProfileSignIn>;
  cancelProfileSignIn: (id: string) => Promise<void>;
  signOutProfile: (id: string) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
};

export type SubmitCodeOutcome =
  | { status: "empty" }
  | { status: "not_waiting" }
  | { status: "cancelled" }
  | { status: "succeeded"; signIn: Extract<ProfileSignIn, { state: "succeeded" }> }
  | { status: "failed"; signIn: Extract<ProfileSignIn, { state: "failed" }> }
  | { status: "invalid_code"; error: string }
  | { status: "error"; code: ProfileSignInErrorCode | null; error: string };

export const IDLE_ACCOUNT_SIGN_IN_STATE: AccountSignInEntryState = {
  signIn: { state: "idle" },
  busy: null,
  error: null,
  errorCode: null,
  confirmAction: null,
  justSucceeded: false,
};

/**
 * Only allows Google's HTTPS sign-in page (`https://accounts.google.com/...`).
 * Rejects any other origin, scheme, or malformed URL.
 */
export function isSafeGoogleSignInUrl(url: string | null | undefined): boolean {
  if (typeof url !== "string" || !url.startsWith(GOOGLE_SIGN_IN_URL_PREFIX)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.origin === "https://accounts.google.com";
  } catch {
    return false;
  }
}

export function isOwnSignInProfile(
  profile: Pick<Profile | PublicProfile, "ownSignIn"> | null | undefined,
): boolean {
  return profile?.ownSignIn === true;
}

export function isBuiltinAntigravityProfile(
  profile: Pick<Profile | PublicProfile, "id" | "agentId" | "ownSignIn"> | null | undefined,
): boolean {
  if (!profile) return false;
  return profile.id === BUILTIN_ANTIGRAVITY_PROFILE_ID && !profile.ownSignIn;
}

export function isAntigravityAccountSignedIn(
  profile: Pick<Profile | PublicProfile, "ownSignIn" | "signedIn">,
  check?: Pick<ProfileCheckResult, "auth"> | null,
): boolean {
  if (!profile.ownSignIn) return true;
  if (profile.signedIn !== true) return false;
  if (check?.auth === "unauthenticated") return false;
  return true;
}

export function isSignInRunning(signIn: ProfileSignIn | null | undefined): boolean {
  if (!signIn) return false;
  return (
    signIn.state === "starting" ||
    signIn.state === "waiting" ||
    signIn.state === "verifying"
  );
}

export function extractSignInErrorCode(err: unknown): ProfileSignInErrorCode | null {
  if (err instanceof ApiClientError && err.code) {
    const parsed = profileSignInErrorCodeSchema.safeParse(err.code);
    if (parsed.success) return parsed.data;
  }
  if (typeof err === "object" && err !== null && "code" in err) {
    const parsed = profileSignInErrorCodeSchema.safeParse((err as { code?: unknown }).code);
    if (parsed.success) return parsed.data;
  }
  return null;
}

/**
 * Returns a localized, fixed-text error message for sign-in, sign-out, delete, or selection errors.
 * Never echoes any submitted code or sign-in URL.
 */
export function localizeSignInError(err: unknown, locale?: UiLocale): string {
  const s = getStrings(locale).agents.antigravityAccounts.errors;
  const code = extractSignInErrorCode(err);
  if (code) {
    return s[code];
  }
  return s.fallback;
}

/**
 * Returns the localized message for a `ProfileSignIn` failure reason.
 */
export function localizeSignInFailureReason(
  reason: ProfileSignInFailure,
  locale?: UiLocale,
): string {
  return getStrings(locale).agents.antigravityAccounts.failures[reason];
}

/**
 * Formats a concise remaining time note for a running sign-in.
 */
export function formatSignInExpiry(
  expiresAt: string,
  nowMs = Date.now(),
  locale?: UiLocale,
): string | null {
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return null;
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) return null;
  const s = getStrings(locale).agents.antigravityAccounts;
  const minutes = Math.ceil(remainingMs / 60_000);
  if (minutes <= 1) return s.expiresSoon;
  return s.expiresInMinutes(minutes);
}

/**
 * Formats discovered model display names for the post-sign-in summary (step 3).
 */
export function formatAccountModelSummary(
  check: Pick<ProfileCheckResult, "models"> | null | undefined,
): string | null {
  const models = check?.models;
  if (!models || models.length === 0) return null;
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const model of models) {
    const label = (model.name?.trim() || model.id.trim());
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
  }
  return labels.length > 0 ? labels.join(", ") : null;
}

/**
 * Lists the built-in Antigravity entry (if present) followed by all `ownSignIn` Antigravity accounts.
 */
export function collectAntigravityAccountProfiles(
  profiles: readonly (Profile | PublicProfile)[],
): {
  builtIn: (Profile | PublicProfile) | null;
  accounts: readonly (Profile | PublicProfile)[];
} {
  let builtIn: (Profile | PublicProfile) | null = null;
  const accounts: (Profile | PublicProfile)[] = [];
  for (const profile of profiles) {
    if (isBuiltinAntigravityProfile(profile)) {
      builtIn = profile;
    } else if (profile.ownSignIn && profile.agentId === ANTIGRAVITY_AGENT_ID) {
      accounts.push(profile);
    }
  }
  return { builtIn, accounts };
}

export function createInitialAntigravityAccountsState(
  initialEntries?: ReadonlyMap<string, AccountSignInEntryState>,
): AntigravityAccountsState {
  return {
    byProfileId: initialEntries ? new Map(initialEntries) : new Map(),
  };
}

/**
 * Manages Antigravity account sign-in, polling while Settings is open, code submission,
 * cancellation, sign-out, and account deletion — keeping link and code strictly in memory.
 */
export function createAntigravitySignInController(params: {
  api: AntigravitySignInApi;
  onStateChange: (state: AntigravityAccountsState) => void;
  onRefreshAfterAuthChange?: (profileId: string) => Promise<void> | void;
  getLocale?: () => UiLocale;
  pollIntervalMs?: number;
  initialEntries?: ReadonlyMap<string, AccountSignInEntryState>;
}) {
  const pollIntervalMs = Math.max(50, params.pollIntervalMs ?? SIGN_IN_POLL_INTERVAL_MS);
  const getLocale = params.getLocale ?? (() => undefined);

  let state = createInitialAntigravityAccountsState(params.initialEntries);
  const generations = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const probedIds = new Set<string>();
  const pollingInFlight = new Set<string>();
  let disposed = false;

  const nextGen = (profileId: string): number => {
    const next = (generations.get(profileId) ?? 0) + 1;
    generations.set(profileId, next);
    return next;
  };

  const isCurrentGen = (profileId: string, gen: number): boolean =>
    !disposed && (generations.get(profileId) ?? 0) === gen;

  const clearTimer = (profileId: string) => {
    const timer = timers.get(profileId);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(profileId);
    }
  };

  const getEntry = (profileId: string): AccountSignInEntryState =>
    state.byProfileId.get(profileId) ?? IDLE_ACCOUNT_SIGN_IN_STATE;

  const setEntry = (profileId: string, nextEntry: AccountSignInEntryState) => {
    if (disposed) return;
    const nextMap = new Map(state.byProfileId);
    nextMap.set(profileId, nextEntry);
    state = { byProfileId: nextMap };
    params.onStateChange(state);
  };

  const deleteEntry = (profileId: string) => {
    clearTimer(profileId);
    probedIds.delete(profileId);
    if (disposed) return;
    if (!state.byProfileId.has(profileId)) return;
    const nextMap = new Map(state.byProfileId);
    nextMap.delete(profileId);
    state = { byProfileId: nextMap };
    params.onStateChange(state);
  };

  const schedulePoll = (profileId: string) => {
    if (disposed) return;
    clearTimer(profileId);
    const timer = setTimeout(() => {
      timers.delete(profileId);
      void pollOnce(profileId);
    }, pollIntervalMs);
    timers.set(profileId, timer);
  };

  function validateSignInLink(res: ProfileSignIn): ProfileSignIn | "invalid_link" {
    if (res.state === "waiting" && !isSafeGoogleSignInUrl(res.url)) {
      return "invalid_link";
    }
    return res;
  }

  async function applyPolledState(
    profileId: string,
    rawRes: ProfileSignIn,
    options: { notifyIfSucceeded: boolean },
  ): Promise<void> {
    if (disposed) return;
    const current = getEntry(profileId);

    // While submitting a code, ignore an older `waiting` poll for the same signInId.
    if (
      current.busy === "submitting" &&
      rawRes.state === "waiting" &&
      current.signIn.state === "verifying" &&
      rawRes.signInId === current.signIn.signInId
    ) {
      schedulePoll(profileId);
      return;
    }

    const validated = validateSignInLink(rawRes);
    if (validated === "invalid_link") {
      clearTimer(profileId);
      setEntry(profileId, {
        ...IDLE_ACCOUNT_SIGN_IN_STATE,
        error: getStrings(getLocale()).agents.antigravityAccounts.invalidLinkError,
      });
      return;
    }

    if (isSignInRunning(validated)) {
      setEntry(profileId, {
        ...current,
        signIn: validated,
        busy: current.busy === "submitting" ? "submitting" : null,
        justSucceeded: false,
      });
      schedulePoll(profileId);
      return;
    }

    clearTimer(profileId);

    if (validated.state === "succeeded") {
      const wasSucceeded = current.signIn.state === "succeeded";
      setEntry(profileId, {
        ...IDLE_ACCOUNT_SIGN_IN_STATE,
        signIn: validated,
        justSucceeded: true,
      });
      if (options.notifyIfSucceeded && !wasSucceeded) {
        await params.onRefreshAfterAuthChange?.(profileId);
      }
      return;
    }

    if (validated.state === "failed") {
      setEntry(profileId, {
        ...IDLE_ACCOUNT_SIGN_IN_STATE,
        signIn: validated,
      });
      return;
    }

    // Idle
    if (current.signIn.state !== "idle" || current.busy === "starting") {
      setEntry(profileId, {
        ...current,
        signIn: validated,
        busy: null,
      });
    }
  }

  async function pollOnce(profileId: string, options?: { notifyIfSucceeded?: boolean }): Promise<void> {
    if (disposed || pollingInFlight.has(profileId)) return;
    const gen = generations.get(profileId) ?? 0;
    pollingInFlight.add(profileId);
    try {
      const res = await params.api.getProfileSignIn(profileId);
      if (!isCurrentGen(profileId, gen)) return;
      await applyPolledState(profileId, res, {
        notifyIfSucceeded: options?.notifyIfSucceeded ?? true,
      });
    } catch {
      if (!isCurrentGen(profileId, gen)) return;
      // If a sign-in is still running locally, keep polling on transient network blips.
      if (isSignInRunning(getEntry(profileId).signIn)) {
        schedulePoll(profileId);
      }
    } finally {
      pollingInFlight.delete(profileId);
    }
  }

  return {
    getState: () => state,

    /**
     * Probes `GET /api/profiles/:id/sign-in` once per `ownSignIn` account when Settings opens
     * (so a reload or reopen discovers a running or recently finished/expired sign-in),
     * and cleans up state for removed profiles.
     */
    async syncProfiles(profiles: readonly (Profile | PublicProfile)[]): Promise<void> {
      if (disposed) return;
      const ownProfiles = profiles.filter(
        profile => profile.ownSignIn && profile.agentId === ANTIGRAVITY_AGENT_ID,
      );
      const presentIds = new Set(ownProfiles.map(profile => profile.id));
      for (const existingId of [...state.byProfileId.keys()]) {
        if (!presentIds.has(existingId)) {
          deleteEntry(existingId);
        }
      }

      const toProbe = ownProfiles.filter(profile => !probedIds.has(profile.id));
      if (toProbe.length === 0) return;

      await Promise.all(
        toProbe.map(async profile => {
          probedIds.add(profile.id);
          const gen = generations.get(profile.id) ?? 0;
          try {
            const res = await params.api.getProfileSignIn(profile.id);
            if (!isCurrentGen(profile.id, gen)) return;
            // For a profile that is already signed in and has no active sign-in,
            // don't flash "3. Done" on a fresh dialog open.
            if (profile.signedIn && (res.state === "idle" || res.state === "succeeded")) {
              return;
            }
            // If profile is signed in, an older failed sign-in shouldn't linger.
            if (profile.signedIn && res.state === "failed") {
              return;
            }
            await applyPolledState(profile.id, res, {
              notifyIfSucceeded: !profile.signedIn,
            });
          } catch {
            // Older servers or stubs without sign-in endpoint stay idle.
          }
        }),
      );
    },

    async startSignIn(profileId: string): Promise<{ ok: true; signIn: ProfileSignIn } | { ok: false; error: string }> {
      if (disposed) return { ok: false, error: localizeSignInError(null, getLocale()) };
      const gen = nextGen(profileId);
      clearTimer(profileId);
      setEntry(profileId, {
        ...IDLE_ACCOUNT_SIGN_IN_STATE,
        busy: "starting",
      });

      try {
        const res = await params.api.startProfileSignIn(profileId);
        if (!isCurrentGen(profileId, gen)) {
          return { ok: true, signIn: { state: "idle" } };
        }
        const validated = validateSignInLink(res);
        if (validated === "invalid_link") {
          const msg = getStrings(getLocale()).agents.antigravityAccounts.invalidLinkError;
          setEntry(profileId, { ...IDLE_ACCOUNT_SIGN_IN_STATE, error: msg });
          return { ok: false, error: msg };
        }

        if (validated.state === "succeeded") {
          setEntry(profileId, {
            ...IDLE_ACCOUNT_SIGN_IN_STATE,
            signIn: validated,
            justSucceeded: true,
          });
          await params.onRefreshAfterAuthChange?.(profileId);
          return { ok: true, signIn: validated };
        }

        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          signIn: validated,
        });
        if (isSignInRunning(validated)) {
          schedulePoll(profileId);
        }
        return { ok: true, signIn: validated };
      } catch (err) {
        if (!isCurrentGen(profileId, gen)) {
          return { ok: false, error: "" };
        }
        const code = extractSignInErrorCode(err);
        const error = localizeSignInError(err, getLocale());
        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          error,
          errorCode: code,
        });
        if (code === "already_signed_in") {
          await params.onRefreshAfterAuthChange?.(profileId);
        }
        return { ok: false, error };
      }
    },

    async submitCode(profileId: string, rawCode: string): Promise<SubmitCodeOutcome> {
      const code = rawCode.trim();
      if (!code) return { status: "empty" };
      const current = getEntry(profileId);
      if (current.signIn.state !== "waiting") {
        return { status: "not_waiting" };
      }
      const waitingSignIn = current.signIn;
      const gen = nextGen(profileId);

      setEntry(profileId, {
        ...current,
        signIn: {
          state: "verifying",
          signInId: waitingSignIn.signInId,
          expiresAt: waitingSignIn.expiresAt,
        },
        busy: "submitting",
        error: null,
        errorCode: null,
      });
      schedulePoll(profileId);

      try {
        const res = await params.api.answerProfileSignIn(profileId, {
          signInId: waitingSignIn.signInId,
          code,
        });
        if (!isCurrentGen(profileId, gen)) {
          return { status: "cancelled" };
        }

        if (res.state === "succeeded") {
          clearTimer(profileId);
          setEntry(profileId, {
            ...IDLE_ACCOUNT_SIGN_IN_STATE,
            signIn: res,
            justSucceeded: true,
          });
          await params.onRefreshAfterAuthChange?.(profileId);
          return { status: "succeeded", signIn: res };
        }

        if (res.state === "failed") {
          clearTimer(profileId);
          setEntry(profileId, {
            ...IDLE_ACCOUNT_SIGN_IN_STATE,
            signIn: res,
          });
          return { status: "failed", signIn: res };
        }

        const validated = validateSignInLink(res);
        if (validated === "invalid_link") {
          clearTimer(profileId);
          const msg = getStrings(getLocale()).agents.antigravityAccounts.invalidLinkError;
          setEntry(profileId, { ...IDLE_ACCOUNT_SIGN_IN_STATE, error: msg });
          return { status: "error", code: null, error: msg };
        }
        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          signIn: validated,
        });
        if (isSignInRunning(validated)) {
          schedulePoll(profileId);
        }
        return { status: "error", code: null, error: localizeSignInError(null, getLocale()) };
      } catch (err) {
        if (!isCurrentGen(profileId, gen)) {
          return { status: "cancelled" };
        }
        const errorCode = extractSignInErrorCode(err);
        const error = localizeSignInError(err, getLocale());

        if (errorCode === "sign_in_code_invalid") {
          // Keep the sign-in waiting with its existing link so the person can paste again.
          setEntry(profileId, {
            ...IDLE_ACCOUNT_SIGN_IN_STATE,
            signIn: waitingSignIn,
            error,
            errorCode,
          });
          schedulePoll(profileId);
          return { status: "invalid_code", error };
        }

        if (errorCode === "sign_in_not_waiting") {
          clearTimer(profileId);
          setEntry(profileId, {
            ...IDLE_ACCOUNT_SIGN_IN_STATE,
            error,
            errorCode,
          });
          await pollOnce(profileId, { notifyIfSucceeded: true });
          return { status: "error", code: errorCode, error };
        }

        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          signIn: waitingSignIn,
          error,
          errorCode,
        });
        schedulePoll(profileId);
        return { status: "error", code: errorCode, error };
      }
    },

    async cancelSignIn(profileId: string): Promise<boolean> {
      const gen = nextGen(profileId);
      clearTimer(profileId);
      const current = getEntry(profileId);
      setEntry(profileId, {
        ...current,
        busy: "cancelling",
        error: null,
        errorCode: null,
      });

      try {
        await params.api.cancelProfileSignIn(profileId);
        if (!isCurrentGen(profileId, gen)) return false;
        setEntry(profileId, { ...IDLE_ACCOUNT_SIGN_IN_STATE });
        return true;
      } catch (err) {
        if (!isCurrentGen(profileId, gen)) return false;
        const code = extractSignInErrorCode(err);
        if (err instanceof ApiClientError && err.status === 404) {
          setEntry(profileId, { ...IDLE_ACCOUNT_SIGN_IN_STATE });
          return true;
        }
        setEntry(profileId, {
          ...current,
          busy: null,
          error: localizeSignInError(err, getLocale()),
          errorCode: code,
        });
        return false;
      }
    },

    requestConfirm(profileId: string, action: AccountConfirmAction): void {
      const current = getEntry(profileId);
      setEntry(profileId, {
        ...current,
        confirmAction: action,
        error: null,
        errorCode: null,
      });
    },

    dismissConfirm(profileId: string): void {
      const current = getEntry(profileId);
      if (!current.confirmAction) return;
      setEntry(profileId, {
        ...current,
        confirmAction: null,
      });
    },

    dismissDone(profileId: string): void {
      const current = getEntry(profileId);
      if (!current.justSucceeded && current.signIn.state !== "succeeded") return;
      setEntry(profileId, {
        ...IDLE_ACCOUNT_SIGN_IN_STATE,
      });
    },

    async confirmSignOut(profileId: string): Promise<{ ok: true } | { ok: false; error: string }> {
      const gen = nextGen(profileId);
      clearTimer(profileId);
      const current = getEntry(profileId);
      setEntry(profileId, {
        ...current,
        busy: "signing_out",
        confirmAction: null,
        error: null,
        errorCode: null,
      });

      try {
        await params.api.signOutProfile(profileId);
        if (!isCurrentGen(profileId, gen)) return { ok: true };
        setEntry(profileId, { ...IDLE_ACCOUNT_SIGN_IN_STATE });
        await params.onRefreshAfterAuthChange?.(profileId);
        return { ok: true };
      } catch (err) {
        if (!isCurrentGen(profileId, gen)) return { ok: false, error: "" };
        const code = extractSignInErrorCode(err);
        const error = localizeSignInError(err, getLocale());
        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          error,
          errorCode: code,
        });
        return { ok: false, error };
      }
    },

    async confirmDelete(profileId: string): Promise<{ ok: true } | { ok: false; error: string }> {
      const gen = nextGen(profileId);
      clearTimer(profileId);
      const current = getEntry(profileId);
      setEntry(profileId, {
        ...current,
        busy: "deleting",
        confirmAction: null,
        error: null,
        errorCode: null,
      });

      try {
        await params.api.deleteProfile(profileId);
        if (!isCurrentGen(profileId, gen)) return { ok: true };
        deleteEntry(profileId);
        await params.onRefreshAfterAuthChange?.(profileId);
        return { ok: true };
      } catch (err) {
        if (!isCurrentGen(profileId, gen)) return { ok: false, error: "" };
        const code = extractSignInErrorCode(err);
        const error = localizeSignInError(err, getLocale());
        setEntry(profileId, {
          ...IDLE_ACCOUNT_SIGN_IN_STATE,
          error,
          errorCode: code,
        });
        return { ok: false, error };
      }
    },

    /** Exposed for tests and manual refresh. */
    pollNow: (profileId: string) => pollOnce(profileId, { notifyIfSucceeded: true }),

    dispose(): void {
      disposed = true;
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    },
  };
}

export type AntigravitySignInController = ReturnType<typeof createAntigravitySignInController>;
