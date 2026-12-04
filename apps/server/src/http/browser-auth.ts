import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  browserSessionExchangeSchema,
  type BrowserSession,
  type PairingFailureReason,
  type PairingLinkResponse,
} from "@ygg/protocol";
import type { BrowserAuthStore, BrowserSessionRow } from "../store/browser-auth.js";
import { ApiError, limitRequestBody, readRequestBody } from "./errors.js";

const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const pairingLifetimeMs = 5 * 60 * 1000;
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const rejectionLimit = Math.floor(256 / alphabet.length) * alphabet.length;
const revokeRoute = new URLPattern({ pathname: "/api/auth/sessions/:id/revoke" });

const failureMessages: Record<PairingFailureReason, string> = {
  invalid: "Invalid pairing credential",
  consumed: "Pairing link has already been used",
  revoked: "Pairing link is no longer available",
  expired: "Pairing link has expired",
  rate_limited: "Too many failed pairing attempts",
};

function digest(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function pairingCredential(): string {
  let credential = "";
  while (credential.length < 12) {
    for (const byte of randomBytes(12 - credential.length)) {
      if (byte < rejectionLimit) credential += alphabet[byte % alphabet.length];
    }
  }
  return credential;
}

function sessionView(row: BrowserSessionRow): BrowserSession {
  return {
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: new Date(row.last_used_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    userAgent: row.user_agent,
  };
}

type CookieSession = { id: string; setCookie: string; row: BrowserSessionRow };

export function createBrowserAuth(store: BrowserAuthStore, closeSessionSockets: (id: string) => void, now = Date.now) {
  const launchId = randomUUID();
  const cookieName = `ygg_session_${store.instanceId}`;
  const cookiePrefix = `${cookieName}=`;
  let failures = 0;
  let retryAt = 0;
  let stopped = false;

  function cookie(token: string, maxAge: number): string {
    return `${cookiePrefix}${token}; Max-Age=${maxAge}; HttpOnly; Path=/; SameSite=Lax`;
  }

  function issuePairingLink(origin: string, issuedAt: number, expiresAt: number | null): string {
    const credential = pairingCredential();
    store.addPairingLink(digest(credential), launchId, issuedAt, expiresAt);
    return `${origin}/pair#token=${credential}`;
  }

  function authenticate(request: Request): CookieSession | null {
    const token = request.headers.get("Cookie")?.split(";").map(value => value.trim())
      .find(value => value.startsWith(cookiePrefix))?.slice(cookiePrefix.length);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const usedAt = now();
    const row = store.renewSession(digest(token), usedAt, usedAt + sessionLifetimeMs);
    return row && { id: row.id, setCookie: cookie(token, sessionLifetimeMs / 1000), row };
  }

  function recordFailure(at: number): void {
    failures = Math.min(failures + 1, 7);
    if (failures >= 3) retryAt = at + 250 * 2 ** (failures - 3);
  }

  function rateLimited(at: number): Response | undefined {
    if (at >= retryAt) return undefined;
    return Response.json({ error: failureMessages.rate_limited, reason: "rate_limited" }, {
      status: 429, headers: { "Retry-After": String(Math.ceil((retryAt - at) / 1000)) },
    });
  }

  async function exchange(request: Request): Promise<Response> {
    let credential: string;
    try {
      ({ credential } = await readRequestBody(request, browserSessionExchangeSchema));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const at = now();
      const limited = rateLimited(at);
      if (limited) return limited;
      recordFailure(at);
      return error.toResponse();
    }
    const at = now();
    const limited = rateLimited(at);
    if (limited) return limited;
    if (stopped) return Response.json({ error: "Server is stopping" }, { status: 503 });
    const token = randomBytes(32).toString("hex");
    const userAgent = request.headers.get("User-Agent")?.trim().slice(0, 256) || null;
    const result = store.exchange(digest(credential), launchId, at, randomUUID(), digest(token),
      at + sessionLifetimeMs, userAgent);
    if (typeof result === "string") {
      recordFailure(at);
      return Response.json({ error: failureMessages[result], reason: result }, { status: 401 });
    }
    failures = 0;
    retryAt = 0;
    return Response.json({ session: sessionView(result) }, {
      headers: { "Set-Cookie": cookie(token, sessionLifetimeMs / 1000) },
    });
  }

  function withCookie(response: Response, session?: CookieSession | null): Response {
    response.headers.set("Cache-Control", "no-store");
    if (session && store.sessionIsActive(session.id, now())) {
      response.headers.set("Set-Cookie", session.setCookie);
    }
    return response;
  }

  function revoke(id: string, current: CookieSession | null): Response {
    store.revokeSession(id, now());
    closeSessionSockets(id);
    const response = new Response(null, { status: 204 });
    if (current?.id === id) {
      response.headers.set("Set-Cookie", cookie("", 0));
      return withCookie(response);
    }
    return withCookie(response, current);
  }

  return {
    startupLink(origin: string): string {
      return issuePairingLink(origin, now(), null);
    },
    stop(): void {
      if (stopped) return;
      stopped = true;
      store.revokePairingLinks(launchId, now());
    },
    authenticate,
    withCookie,
    route(request: Request, url: URL, origin: string, bearer: boolean): Response | Promise<Response> | undefined {
      const post = request.method === "POST";
      const get = request.method === "GET";
      const path = url.pathname;
      if (post && path === "/api/auth/browser-session") {
        const limited = rateLimited(now());
        return Promise.resolve(limited ?? limitRequestBody(request, exchange)).then(response => withCookie(response));
      }

      const current = get && path === "/api/auth/session";
      const list = get && path === "/api/auth/sessions";
      const mint = post && path === "/api/auth/pairing-links";
      const logout = post && path === "/api/auth/logout";
      const revokeId = post ? revokeRoute.exec(url.href)?.pathname.groups.id : undefined;
      if (!current && !list && !mint && !logout && !revokeId) return undefined;

      const session = authenticate(request);
      if (!session && (current || logout || !bearer)) {
        return withCookie(Response.json({ error: "Unauthorized" }, { status: 401 }));
      }
      if (current && session) {
        return withCookie(Response.json({ session: sessionView(session.row) }), session);
      }
      if (list) {
        return withCookie(Response.json({ sessions: store.listSessions(now()).map(sessionView) }), session);
      }
      if (mint) {
        if (stopped) return withCookie(Response.json({ error: "Server is stopping" }, { status: 503 }), session);
        const issuedAt = now();
        const expiresAt = issuedAt + pairingLifetimeMs;
        const link: PairingLinkResponse = {
          url: issuePairingLink(origin, issuedAt, expiresAt),
          expiresAt: new Date(expiresAt).toISOString(),
        };
        return withCookie(Response.json(link, { status: 201 }), session);
      }
      if (revokeId) return revoke(revokeId, session);
      if (logout && session) return revoke(session.id, session);
      return undefined;
    },
  };
}

export type BrowserAuth = ReturnType<typeof createBrowserAuth>;
