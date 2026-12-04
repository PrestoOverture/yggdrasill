import type {
  BrowserSession,
  PairingFailureReason,
  PairingLinkResponse,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";

export type PairingFailureKind = PairingFailureReason | "missing" | "network" | "unknown";

export type PairingFailureView = {
  kind: PairingFailureKind;
  title: string;
  message: string;
  nextAction: string;
  retryAfterSeconds?: number;
};

export type PairingExchangeResponse =
  | { status: "ok"; session: BrowserSession }
  | {
      status: "error";
      reason: PairingFailureKind;
      retryAfterSeconds?: number;
      message?: string;
    };

export type BrowserSessionCheckResult =
  | { status: "ok"; session: BrowserSession }
  | { status: "unauthorized" }
  | { status: "unreachable"; message: string };

export type AuthState =
  | { kind: "checking" }
  | { kind: "pairing" }
  | { kind: "pair_failed"; failure: PairingFailureView }
  | { kind: "authenticated"; session: BrowserSession | null; authMode: "cookie" | "legacy_token" }
  | { kind: "signed_out" }
  | { kind: "unreachable"; message: string };

export type BrowserSessionRow = {
  session: BrowserSession;
  label: string;
  isCurrent: boolean;
};

export type HistoryReplaceLike = {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
};

export type LocationLike = {
  pathname: string;
  search: string;
  hash: string;
};

export function isPairRoute(pathname: string): boolean {
  return pathname === "/pair" || pathname === "/pair/";
}

export function extractPairingCredential(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const token = params.get("token")?.trim();
  return token && token.length > 0 ? token : null;
}

/**
 * Reads the pairing credential from the URL hash and immediately removes the hash
 * from browser history so the one-time secret is never left in the address bar or history.
 */
export function consumePairingHash(
  loc: LocationLike,
  historyApi?: HistoryReplaceLike | null,
): string | null {
  const credential = extractPairingCredential(loc.hash);
  if (loc.hash && historyApi) {
    historyApi.replaceState(null, "", `${loc.pathname}${loc.search}`);
  }
  return credential;
}

export function formatPairingFailure(
  kind: PairingFailureKind,
  options?: { retryAfterSeconds?: number; serverMessage?: string },
): PairingFailureView {
  const titles = STRINGS.auth.pairFailureTitles;
  const messages = STRINGS.auth.pairFailureMessages;

  let message: string;
  if (kind === "rate_limited") {
    const seconds = options?.retryAfterSeconds;
    message =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? messages.rate_limited_wait(Math.ceil(seconds))
        : messages.rate_limited;
  } else if (kind === "unknown") {
    const serverMsg = options?.serverMessage?.trim();
    message = serverMsg && serverMsg.length > 0 ? serverMsg : messages.unknown;
  } else {
    message = messages[kind];
  }

  return {
    kind,
    title: titles[kind],
    message,
    nextAction: STRINGS.auth.pairNextAction,
    ...(typeof options?.retryAfterSeconds === "number" && Number.isFinite(options.retryAfterSeconds)
      ? { retryAfterSeconds: options.retryAfterSeconds }
      : {}),
  };
}

export type PairingFlowResult =
  | { status: "ok"; session: BrowserSession }
  | { status: "failed"; failure: PairingFailureView };

export async function executePairingExchange(params: {
  credential: string | null;
  exchange: (credential: string) => Promise<PairingExchangeResponse>;
  onSuccessNavigate?: () => void;
}): Promise<PairingFlowResult> {
  const credential = params.credential?.trim() ?? "";
  if (!credential) {
    return { status: "failed", failure: formatPairingFailure("missing") };
  }

  let response: PairingExchangeResponse;
  try {
    response = await params.exchange(credential);
  } catch (error) {
    return {
      status: "failed",
      failure: formatPairingFailure("network", {
        serverMessage: error instanceof Error ? error.message : undefined,
      }),
    };
  }

  if (response.status === "ok") {
    params.onSuccessNavigate?.();
    return { status: "ok", session: response.session };
  }

  return {
    status: "failed",
    failure: formatPairingFailure(response.reason, {
      retryAfterSeconds: response.retryAfterSeconds,
      serverMessage: response.message,
    }),
  };
}

export async function resolveStartupAuth(params: {
  checkSession: () => Promise<BrowserSessionCheckResult>;
  legacyToken: string | null;
}): Promise<AuthState> {
  const result = await params.checkSession();
  if (result.status === "ok") {
    return { kind: "authenticated", session: result.session, authMode: "cookie" };
  }
  if (result.status === "unauthorized") {
    if (params.legacyToken) {
      return { kind: "authenticated", session: null, authMode: "legacy_token" };
    }
    return { kind: "signed_out" };
  }
  if (params.legacyToken) {
    return { kind: "authenticated", session: null, authMode: "legacy_token" };
  }
  return { kind: "unreachable", message: result.message };
}

export function summarizeUserAgent(userAgent: string | null): string {
  const ua = userAgent?.trim();
  if (!ua) return STRINGS.auth.browsers.unknownBrowser;

  let browser: string | null = null;
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) browser = "Chrome";
  else if (/Chromium\//i.test(ua)) browser = "Chromium";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os: string | null = null;
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Linux/i.test(ua)) os = "Linux";

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return `${STRINGS.auth.browsers.unknownBrowser} (${os})`;
  return ua.length > 48 ? `${ua.slice(0, 47)}…` : ua;
}

export function formatSessionTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function deriveBrowserSessionRows(
  sessions: readonly BrowserSession[],
  currentSessionId: string | null,
): BrowserSessionRow[] {
  return [...sessions]
    .map(session => ({
      session,
      label: summarizeUserAgent(session.userAgent),
      isCurrent: currentSessionId !== null && session.id === currentSessionId,
    }))
    .sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      return b.session.lastUsedAt.localeCompare(a.session.lastUsedAt);
    });
}

export type RevokeBrowserSessionResult =
  | { status: "revoked"; sessionId: string }
  | { status: "signed_out"; sessionId: string }
  | { status: "error"; message: string };

export async function executeRevokeBrowserSession(params: {
  sessionId: string;
  currentSessionId: string | null;
  revokeSession: (sessionId: string) => Promise<void>;
  onSignedOut?: () => void;
}): Promise<RevokeBrowserSessionResult> {
  try {
    await params.revokeSession(params.sessionId);
    if (params.currentSessionId !== null && params.sessionId === params.currentSessionId) {
      params.onSignedOut?.();
      return { status: "signed_out", sessionId: params.sessionId };
    }
    return { status: "revoked", sessionId: params.sessionId };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Failed to revoke browser session",
    };
  }
}

export type SignOutBrowserResult =
  | { status: "signed_out" }
  | { status: "error"; message: string };

export async function executeSignOutBrowser(params: {
  logout: () => Promise<void>;
  onSignedOut?: () => void;
}): Promise<SignOutBrowserResult> {
  try {
    await params.logout();
    params.onSignedOut?.();
    return { status: "signed_out" };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Failed to sign out",
    };
  }
}

export type CreatePairingLinkResult =
  | { status: "ok"; link: PairingLinkResponse }
  | { status: "error"; message: string };

export async function executeCreatePairingLink(params: {
  createPairingLink: () => Promise<PairingLinkResponse>;
}): Promise<CreatePairingLinkResult> {
  try {
    const link = await params.createPairingLink();
    return { status: "ok", link };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Failed to create pairing link",
    };
  }
}
