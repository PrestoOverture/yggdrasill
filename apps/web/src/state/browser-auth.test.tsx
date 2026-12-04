import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BrowserSession, PairingFailureReason, PairingLinkResponse } from "@ygg/protocol";
import {
  createApiClient,
  exchangePairingCredential,
  fetchBrowserSession,
} from "../api/client.js";
import { createHttpM8Client } from "../api/m8-client.js";
import { connectSocketController, type SocketLike } from "../api/socket.js";
import { STRINGS } from "../i18n/strings.js";
import { PairingScreen, SignInScreen } from "../views/AuthScreen.js";
import { BrowserSessionsView } from "../views/BrowserSessionsView.js";
import { ConnectionBanner } from "../views/ConnectionBanner.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import {
  consumePairingHash,
  deriveBrowserSessionRows,
  executeCreatePairingLink,
  executePairingExchange,
  executeRevokeBrowserSession,
  executeSignOutBrowser,
  formatPairingFailure,
  isPairRoute,
  resolveStartupAuth,
  summarizeUserAgent,
} from "./browser-auth.js";
import { getConnectionBanner, type ConnectionStatus } from "./reconnect.js";

const SESSION_THIS: BrowserSession = {
  id: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-12-04T08:00:00.000Z",
  lastUsedAt: "2026-12-04T08:10:00.000Z",
  expiresAt: "2027-01-03T08:10:00.000Z",
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
};

const SESSION_OTHER: BrowserSession = {
  id: "22222222-2222-4222-8222-222222222222",
  createdAt: "2026-12-04T07:00:00.000Z",
  lastUsedAt: "2026-12-04T09:00:00.000Z",
  expiresAt: "2027-01-03T09:00:00.000Z",
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Gecko/20100101 Firefox/133.0",
};

describe("browser auth: /pair flow", () => {
  test("extracts token from hash and clears hash from history immediately", () => {
    expect(isPairRoute("/pair")).toBe(true);
    expect(isPairRoute("/pair/")).toBe(true);
    expect(isPairRoute("/")).toBe(false);

    const replaced: { url?: string | URL | null }[] = [];
    const credential = consumePairingHash(
      { pathname: "/pair", search: "", hash: "#token=ABCD2345EFGH" },
      {
        replaceState(_data, _unused, url) {
          replaced.push({ url });
        },
      },
    );

    expect(credential).toBe("ABCD2345EFGH");
    expect(replaced).toEqual([{ url: "/pair" }]);

    // Missing token still clears an extraneous hash fragment
    const replacedEmpty: { url?: string | URL | null }[] = [];
    const missing = consumePairingHash(
      { pathname: "/pair", search: "", hash: "#other=1" },
      {
        replaceState(_data, _unused, url) {
          replacedEmpty.push({ url });
        },
      },
    );
    expect(missing).toBeNull();
    expect(replacedEmpty).toEqual([{ url: "/pair" }]);
  });

  test("successful /pair exchange navigates to / and returns session", async () => {
    const originalFetch = globalThis.fetch;
    const calls: { url: string; method?: string; body?: string; credentials?: RequestCredentials }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
        credentials: init?.credentials,
      });
      return Response.json({ session: SESSION_THIS }, { status: 200 });
    }) as unknown as typeof fetch;

    try {
      let navigatedToRoot = 0;
      const result = await executePairingExchange({
        credential: "ABCD2345EFGH",
        exchange: exchangePairingCredential,
        onSuccessNavigate: () => {
          navigatedToRoot += 1;
        },
      });

      expect(result).toEqual({ status: "ok", session: SESSION_THIS });
      expect(navigatedToRoot).toBe(1);
      expect(calls).toEqual([
        {
          url: "/api/auth/browser-session",
          method: "POST",
          body: JSON.stringify({ credential: "ABCD2345EFGH" }),
          credentials: "same-origin",
        },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("each pairing failure reason shows its specific message and next action", async () => {
    const originalFetch = globalThis.fetch;
    const cases: {
      reason: PairingFailureReason;
      status: number;
      retryAfter?: string;
      expectedSnippet: string;
    }[] = [
      { reason: "consumed", status: 401, expectedSnippet: "already been used" },
      { reason: "expired", status: 401, expectedSnippet: "expired" },
      { reason: "revoked", status: 401, expectedSnippet: "no longer valid" },
      { reason: "invalid", status: 401, expectedSnippet: "invalid" },
      { reason: "rate_limited", status: 429, retryAfter: "4", expectedSnippet: "Wait 4s" },
    ];

    try {
      for (const entry of cases) {
        let navigated = 0;
        globalThis.fetch = (async () =>
          Response.json(
            { error: `Server error: ${entry.reason}`, reason: entry.reason },
            {
              status: entry.status,
              headers: entry.retryAfter ? { "Retry-After": entry.retryAfter } : undefined,
            },
          )) as unknown as typeof fetch;

        const result = await executePairingExchange({
          credential: "ABCD2345EFGH",
          exchange: exchangePairingCredential,
          onSuccessNavigate: () => {
            navigated += 1;
          },
        });

        expect(navigated).toBe(0);
        expect(result.status).toBe("failed");
        if (result.status !== "failed") continue;

        expect(result.failure.kind).toBe(entry.reason);
        expect(result.failure.message).toContain(entry.expectedSnippet);
        expect(result.failure.nextAction).toBe(
          "Restart Yggdrasill or create a new link from a signed-in browser.",
        );

        const html = renderToStaticMarkup(<PairingScreen failure={result.failure} />);
        expect(html).toContain(`data-pair-failure-reason="${entry.reason}"`);
        expect(html).toContain(result.failure.message);
        expect(html).toContain(result.failure.nextAction);
      }

      // Missing credential in URL hash
      const missingResult = await executePairingExchange({
        credential: null,
        exchange: exchangePairingCredential,
      });
      expect(missingResult.status).toBe("failed");
      if (missingResult.status === "failed") {
        expect(missingResult.failure.kind).toBe("missing");
        expect(missingResult.failure.nextAction).toBe(STRINGS.auth.pairNextAction);
      }

      // Verify formatPairingFailure fallback without Retry-After
      const throttledNoHeader = formatPairingFailure("rate_limited");
      expect(throttledNoHeader.message).toBe(STRINGS.auth.pairFailureMessages.rate_limited);
      expect(throttledNoHeader.nextAction).toBe(STRINGS.auth.pairNextAction);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("browser auth: startup session check and signed-out screen", () => {
  test("shows signed-out screen on 401 when no legacy token is present", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/auth/session");
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }) as unknown as typeof fetch;

    try {
      const authState = await resolveStartupAuth({
        checkSession: fetchBrowserSession,
        legacyToken: null,
      });
      expect(authState).toEqual({ kind: "signed_out" });

      const html = renderToStaticMarkup(<SignInScreen />);
      expect(html).toContain('data-auth-screen="signed_out"');
      expect(html).toContain("Sign in");
      expect(html).toContain("Open the link printed in the terminal.");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("uses browser cookie session on 200 and keeps legacy ?token= working on 401", async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        Response.json({ session: SESSION_THIS }, { status: 200 })) as unknown as typeof fetch;

      const cookieAuth = await resolveStartupAuth({
        checkSession: fetchBrowserSession,
        legacyToken: "legacy-token-ignored-when-cookie-valid",
      });
      expect(cookieAuth).toEqual({
        kind: "authenticated",
        session: SESSION_THIS,
        authMode: "cookie",
      });

      globalThis.fetch = (async () =>
        Response.json({ error: "Unauthorized" }, { status: 401 })) as unknown as typeof fetch;

      const legacyAuth = await resolveStartupAuth({
        checkSession: fetchBrowserSession,
        legacyToken: "legacy-token-123",
      });
      expect(legacyAuth).toEqual({
        kind: "authenticated",
        session: null,
        authMode: "legacy_token",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("cookie-mode API and M8 clients send no Authorization header", async () => {
    const originalFetch = globalThis.fetch;
    const seenHeaders: Headers[] = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(new Headers(init?.headers));
      return Response.json([], { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const api = createApiClient(null);
      await api.listProjects();
      expect(seenHeaders[0]!.has("Authorization")).toBe(false);

      const m8 = createHttpM8Client(null);
      await m8.listWorkItems("proj-1").catch(() => {});
      expect(seenHeaders[1]!.has("Authorization")).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("browser auth: socket reconnect across restart vs session-gone 401", () => {
  test("after socket drop with a valid session, reconnects via /ws cookie without signed-out message", async () => {
    const originalFetch = globalThis.fetch;
    const openedUrls: URL[] = [];
    const sockets: SocketLike[] = [];
    const statuses: ConnectionStatus[] = [];
    const timers: { id: number; fn: () => void; delayMs: number }[] = [];
    const probeUrls: string[] = [];
    let serverUp = false;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      probeUrls.push(String(input));
      if (!serverUp) {
        throw new TypeError("Failed to fetch");
      }
      return Response.json({ session: SESSION_THIS }, { status: 200 });
    }) as unknown as typeof fetch;

    const controller = connectSocketController(
      null,
      () => {},
      status => statuses.push(status),
      {
        baseHref: "http://127.0.0.1:4317/",
        backoff: { baseDelayMs: 500, maxDelayMs: 4000, factor: 2 },
        createWebSocket: url => {
          openedUrls.push(new URL(url.href));
          const fake: SocketLike = {
            onopen: null,
            onmessage: null,
            onclose: null,
            send: () => {},
            close: () => {},
          };
          sockets.push(fake);
          return fake;
        },
        scheduleTimer: (fn, delayMs) => {
          const entry = { id: timers.length + 1, fn, delayMs };
          timers.push(entry);
          return entry.id as unknown as ReturnType<typeof setTimeout>;
        },
        cancelTimer: () => {},
      },
    );

    try {
      // No token in WebSocket URL
      expect(openedUrls).toHaveLength(1);
      expect(openedUrls[0]!.pathname).toBe("/ws");
      expect(openedUrls[0]!.search).toBe("");

      // Initial snapshot succeeds
      sockets[0]!.onopen?.();
      sockets[0]!.onmessage?.({
        data: JSON.stringify({ type: "snapshot", sessions: [], projects: [] }),
      });
      expect(statuses).toEqual(["Connecting", "Connected"]);

      // Server restarts -> WS closes -> Reconnecting banner (not signed-out)
      sockets[0]!.onclose?.();
      expect(statuses.at(-1)).toBe("Reconnecting");
      expect(getConnectionBanner("Reconnecting")?.text).toBe("Server not reachable — retrying…");

      // First retry while server still down -> probes /api/auth/session -> unreachable -> stays Reconnecting
      timers[0]!.fn();
      await Promise.resolve();
      await Promise.resolve();
      expect(probeUrls).toEqual(["/api/auth/session"]);
      expect(statuses.at(-1)).toBe("Reconnecting");
      expect(sockets).toHaveLength(1);

      // Server comes back with valid cookie session -> probe returns 200 -> opens new WS and reconnects
      serverUp = true;
      timers[1]!.fn();
      await Promise.resolve();
      await Promise.resolve();
      expect(probeUrls).toEqual(["/api/auth/session", "/api/auth/session"]);
      expect(sockets).toHaveLength(2);
      expect(openedUrls[1]!.search).toBe("");

      sockets[1]!.onopen?.();
      sockets[1]!.onmessage?.({
        data: JSON.stringify({ type: "snapshot", sessions: [], projects: [] }),
      });
      expect(statuses.at(-1)).toBe("Connected");
      expect(statuses).not.toContain("Restarted");
      expect(statuses).not.toContain("Unauthorized");
    } finally {
      globalThis.fetch = originalFetch;
      controller.stop();
    }
  });

  test("when /api/auth/session returns 401 after socket drop, stops retrying and shows Signed out banner", async () => {
    const originalFetch = globalThis.fetch;
    const sockets: SocketLike[] = [];
    const statuses: ConnectionStatus[] = [];
    const timers: { id: number; fn: () => void }[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/auth/session");
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }) as unknown as typeof fetch;

    const controller = connectSocketController(
      null,
      () => {},
      status => statuses.push(status),
      {
        baseHref: "http://127.0.0.1:4317/",
        createWebSocket: () => {
          const fake: SocketLike = {
            onopen: null,
            onmessage: null,
            onclose: null,
            send: () => {},
            close: () => {},
          };
          sockets.push(fake);
          return fake;
        },
        scheduleTimer: fn => {
          const entry = { id: timers.length + 1, fn };
          timers.push(entry);
          return entry.id as unknown as ReturnType<typeof setTimeout>;
        },
        cancelTimer: () => {},
      },
    );

    try {
      sockets[0]!.onmessage?.({
        data: JSON.stringify({ type: "snapshot", sessions: [], projects: [] }),
      });
      sockets[0]!.onclose?.();
      expect(statuses.at(-1)).toBe("Reconnecting");

      timers[0]!.fn();
      await Promise.resolve();
      await Promise.resolve();

      expect(statuses.at(-1)).toBe("Restarted");
      expect(sockets).toHaveLength(1);
      expect(timers).toHaveLength(1);

      const bannerHtml = renderToStaticMarkup(<ConnectionBanner connectionStatus="Restarted" />);
      expect(bannerHtml).toContain("Signed out. Open the link printed in the terminal.");
    } finally {
      globalThis.fetch = originalFetch;
      controller.stop();
    }
  });
});

describe("browser auth: Settings Browsers list (revoke, sign out, create link)", () => {
  test("marks this browser, sorts it first, and formats browser labels", () => {
    const rows = deriveBrowserSessionRows([SESSION_OTHER, SESSION_THIS], SESSION_THIS.id);
    expect(rows.map(r => r.session.id)).toEqual([SESSION_THIS.id, SESSION_OTHER.id]);
    expect(rows[0]!.isCurrent).toBe(true);
    expect(rows[0]!.label).toBe("Chrome on macOS");
    expect(rows[1]!.isCurrent).toBe(false);
    expect(rows[1]!.label).toBe("Firefox on macOS");
    expect(summarizeUserAgent(null)).toBe(STRINGS.auth.browsers.unknownBrowser);
  });

  test("executes revoke (other vs current browser), sign out, and create pairing link", async () => {
    const originalFetch = globalThis.fetch;
    const calls: { url: string; method?: string }[] = [];
    const generatedLink: PairingLinkResponse = {
      url: "http://127.0.0.1:4317/pair#token=NEW23456789A",
      expiresAt: "2026-12-04T08:15:00.000Z",
    };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method });
      if (url === "/api/auth/pairing-links") {
        return Response.json(generatedLink, { status: 201 });
      }
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;

    try {
      const api = createApiClient(null);
      let signedOutCount = 0;

      // Revoke another browser -> stays signed in
      const otherResult = await executeRevokeBrowserSession({
        sessionId: SESSION_OTHER.id,
        currentSessionId: SESSION_THIS.id,
        revokeSession: id => api.revokeBrowserSession(id),
        onSignedOut: () => {
          signedOutCount += 1;
        },
      });
      expect(otherResult).toEqual({ status: "revoked", sessionId: SESSION_OTHER.id });
      expect(signedOutCount).toBe(0);

      // Revoke this browser -> transitions to signed out
      const selfResult = await executeRevokeBrowserSession({
        sessionId: SESSION_THIS.id,
        currentSessionId: SESSION_THIS.id,
        revokeSession: id => api.revokeBrowserSession(id),
        onSignedOut: () => {
          signedOutCount += 1;
        },
      });
      expect(selfResult).toEqual({ status: "signed_out", sessionId: SESSION_THIS.id });
      expect(signedOutCount).toBe(1);

      // Sign out -> calls POST /api/auth/logout and transitions to signed out
      const signOutResult = await executeSignOutBrowser({
        logout: () => api.logoutBrowserSession(),
        onSignedOut: () => {
          signedOutCount += 1;
        },
      });
      expect(signOutResult).toEqual({ status: "signed_out" });
      expect(signedOutCount).toBe(2);

      // Create link for another browser -> calls POST /api/auth/pairing-links
      const linkResult = await executeCreatePairingLink({
        createPairingLink: () => api.createPairingLink(),
      });
      expect(linkResult).toEqual({ status: "ok", link: generatedLink });

      expect(calls).toEqual([
        { url: `/api/auth/sessions/${SESSION_OTHER.id}/revoke`, method: "POST" },
        { url: `/api/auth/sessions/${SESSION_THIS.id}/revoke`, method: "POST" },
        { url: "/api/auth/logout", method: "POST" },
        { url: "/api/auth/pairing-links", method: "POST" },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("renders Browsers tab in Settings with This browser badge, Revoke, Sign out, and one-time pairing link", () => {
    const link: PairingLinkResponse = {
      url: "http://127.0.0.1:4317/pair#token=PAIR23456789",
      expiresAt: "2026-12-04T08:15:00.000Z",
    };

    const viewHtml = renderToStaticMarkup(
      <BrowserSessionsView
        sessions={[SESSION_OTHER, SESSION_THIS]}
        currentSessionId={SESSION_THIS.id}
        loading={false}
        error={null}
        revokingId={null}
        signingOut={false}
        creatingLink={false}
        createdLink={link}
        copiedLink={false}
        onRefresh={() => {}}
        onRevoke={() => {}}
        onSignOut={() => {}}
        onCreatePairingLink={() => {}}
        onCopyPairingLink={() => {}}
      />,
    );

    expect(viewHtml).toContain("Chrome on macOS");
    expect(viewHtml).toContain("Firefox on macOS");
    expect(viewHtml).toContain("This browser");
    expect(viewHtml).toContain('data-current-browser="true"');
    expect(viewHtml).toContain('data-current-browser="false"');
    expect(viewHtml).toContain("Revoke");
    expect(viewHtml).toContain("Sign out");
    expect(viewHtml).toContain("Create link for another browser");
    expect(viewHtml).toContain(link.url);
    expect(viewHtml).toContain("Copy");

    const dialogHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="browsers"
        project={null}
        settings={null}
        conversation={null}
        profiles={[]}
        agents={[]}
        catalogLoading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        catalogError={null}
        legacySessions={[]}
        legacyRuns={[]}
        timelines={new Map()}
        pendingProviderChange={null}
        currentBrowserSessionId={SESSION_THIS.id}
        initialBrowserSessions={[SESSION_THIS]}
        onRefreshCatalog={() => {}}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateSettings={async () => {}}
        onCreateProfile={async () => {
          throw new Error("unused");
        }}
        onUpdateProfile={async () => {
          throw new Error("unused");
        }}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );

    expect(dialogHtml).toContain(">Browsers<");
    expect(dialogHtml).toContain('data-browsers-panel="true"');
    expect(dialogHtml).toContain("This browser");
  });
});
