import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  browserSessionResponseSchema,
  browserSessionsResponseSchema,
  pairingFailureResponseSchema,
  pairingLinkResponseSchema,
} from "@ygg/protocol";
import { createBrowserAuth } from "../src/http/browser-auth.js";
import { createRequestHandler } from "../src/http/handler.js";
import { startServer } from "../src/index.js";
import { openStore, type Store } from "../src/store/index.js";
import { createWebSocketHub } from "../src/ws/hub.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const origin = "http://127.0.0.1:4317";
const token = "legacy-launch-token";
const hour = 60 * 60 * 1000;
const sessionLifetime = 30 * 24 * hour;

function harness(store: Store, requestOrigin = origin, webRoot = "") {
  let now = Date.now();
  const hub = createWebSocketHub(store);
  const auth = createBrowserAuth(store.browserAuth, hub.closeBrowserSession, () => now);
  const handle = createRequestHandler({ store, token, webRoot, browserAuth: auth });
  const connection = { origin: requestOrigin, upgrade: () => false };

  async function request(path: string, init?: RequestInit): Promise<Response> {
    const response = await handle(new Request(requestOrigin + path, init), connection);
    if (!response) throw new Error("Expected an HTTP response");
    return response;
  }

  function exchange(credential: string) {
    return request("/api/auth/browser-session", {
      method: "POST",
      body: JSON.stringify({ credential }),
      headers: { "Content-Type": "application/json", "User-Agent": "Test browser" },
    });
  }

  return {
    request,
    exchange,
    hub,
    startupLink: () => new URL(auth.startupLink(requestOrigin)),
    stop: auth.stop,
    advance: (ms: number) => { now += ms; },
    upgrade(headers: HeadersInit, path = "/ws") {
      const received: unknown[] = [];
      const closed: number[] = [];
      let setCookie: string | undefined;
      const response = handle(new Request(requestOrigin + path, { headers }), {
        ...connection,
        upgrade(_request, options) {
          setCookie = options?.headers["Set-Cookie"];
          const peer = {
            data: options?.data,
            send: (message: string) => received.push(JSON.parse(message)),
            close: (code: number) => closed.push(code),
          };
          hub.websocket.open(peer);
          hub.websocket.message(peer, '{"type":"hello"}');
          return true;
        },
      });
      return { response, received, closed, setCookie };
    },
  };
}

function credentialFrom(link: URL): string {
  const credential = new URLSearchParams(link.hash.slice(1)).get("token");
  if (!credential) throw new Error("Missing pairing credential");
  return credential;
}

function cookieFrom(response: Response): string {
  const cookie = response.headers.get("Set-Cookie")?.split(";", 1)[0];
  if (!cookie) throw new Error("Missing browser cookie");
  return cookie;
}

async function failure(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Set-Cookie")).toBeNull();
  return pairingFailureResponseSchema.parse(await response.json()).reason;
}

test("pairing link uses the SPA path and a one-time hash, with an HttpOnly session cookie", async () => {
  const store = openStore(":memory:");
  const webRoot = mkdtempSync(join(tmpdir(), "ygg-pair-page-"));
  try {
    writeFileSync(join(webRoot, "index.html"), "<title>Yggdrasill</title>");
    const server = harness(store, origin, webRoot);
    const link = server.startupLink();
    expect(link.pathname).toBe("/pair");
    expect(link.search).toBe("");
    expect(await (await server.request(link.pathname)).text()).toBe("<title>Yggdrasill</title>");
    const credential = credentialFrom(link);
    expect(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/.test(credential)).toBe(true);
    server.advance(24 * hour); // A startup link has no wall-clock deadline.
    const responses = await Promise.all([server.exchange(credential), server.exchange(credential)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 401]);
    const [success, failed] = responses.sort((a, b) => a.status - b.status);
    const [assignment, ...flags] = success!.headers.get("Set-Cookie")!.split("; ");
    expect(/^ygg_session_[\w-]+=[a-f0-9]{64}$/.test(assignment!)).toBe(true);
    expect(flags).toEqual(["Max-Age=2592000", "HttpOnly", "Path=/", "SameSite=Lax"]);
    expect(success!.headers.get("Cache-Control")).toBe("no-store");
    const { session } = browserSessionResponseSchema.parse(await success!.json());
    expect(session.userAgent).toBe("Test browser");
    expect(await failure(failed!, 401)).toBe("consumed");
  } finally {
    store.close();
    rmSync(webRoot, { recursive: true, force: true });
  }
});

test("cookie authenticates HTTP and WS with the existing Origin policy", async () => {
  const store = openStore(":memory:");
  try {
    const server = harness(store);
    const paired = await server.exchange(credentialFrom(server.startupLink()));
    const Cookie = cookieFrom(paired);
    const headers = { Cookie, Origin: origin };
    expect((await server.request("/api/projects", { headers })).status).toBe(200);
    expect((await server.request("/api/auth/session", { headers })).status).toBe(200);
    const socket = server.upgrade(headers);
    expect(socket.response).toBeUndefined();
    expect(socket.setCookie?.startsWith(Cookie + ";")).toBe(true);
    expect(socket.received).toEqual([{ type: "snapshot", sessions: [], projects: [] }]);
    const foreign = { Cookie, Origin: "http://127.0.0.1:9999" };
    expect((await server.request("/api/projects", { headers: foreign })).status).toBe(403);
    expect((await server.request("/api/auth/session", { headers: foreign })).status).toBe(403);
    expect((await server.upgrade(foreign).response)?.status).toBe(403);
  } finally {
    store.close();
  }
});

test("a persisted cookie works across ports and unspent links are launch-scoped after abrupt exit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ygg-browser-restart-"));
  const file = join(dir, "ygg.db");
  let store = openStore(file);
  try {
    const first = harness(store);
    const unused = await first.request("/api/auth/pairing-links", {
      method: "POST", headers: { Authorization: `Bearer ${token}` },
    });
    const oldLink = pairingLinkResponseSchema.parse(await unused.json()).url;
    const credential = credentialFrom(first.startupLink());
    const paired = await first.exchange(credential);
    const Cookie = cookieFrom(paired);
    const { session } = browserSessionResponseSchema.parse(await paired.json());

    // Reopen SQLite without stopping the first auth instance, as after an abrupt exit.
    store.close();
    store = openStore(file);
    const second = harness(store, "http://127.0.0.1:4320");
    expect(await failure(await second.exchange(credentialFrom(new URL(oldLink))), 401)).toBe("revoked");
    const current = await second.request("/api/auth/session", { headers: { Cookie } });
    expect(current.status).toBe(200);
    expect(browserSessionResponseSchema.parse(await current.json()).session.id).toBe(session.id);
    expect(second.upgrade({ Cookie }).received).toHaveLength(1);

    const newLink = second.startupLink();
    expect(credentialFrom(newLink) === credential).toBe(false);
    expect((await second.exchange(credentialFrom(newLink))).status).toBe(200);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("startServer issues a fresh link on restart and accepts the previously issued cookie", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "ygg-browser-server-"));
  const file = join(dataDir, "ygg.db");
  async function withServer<T>(run: (started: ReturnType<typeof startServer>) => Promise<T>): Promise<T> {
    const store = openStore(file);
    const started = startServer({ store, dataDir, port: 0 });
    try {
      return await run(started);
    } finally {
      await started.server.stop(true);
      store.close();
    }
  }

  try {
    // Bun's server.fetch dispatches directly to the request handler.
    const { credential, Cookie } = await withServer(async first => {
      const link = new URL(first.pairingLink);
      const credential = credentialFrom(link);
      const exchange = await first.server.fetch(new Request(new URL("/api/auth/browser-session", link), {
        method: "POST", body: JSON.stringify({ credential }),
      }));
      expect(exchange.status).toBe(200);
      return { credential, Cookie: cookieFrom(exchange) };
    });
    await withServer(async second => {
      expect(credentialFrom(new URL(second.pairingLink)) === credential).toBe(false);
      const request = new Request(new URL("/api/projects", second.server.url), { headers: { Cookie } });
      expect((await second.server.fetch(request)).status).toBe(200);
    });
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("mint, list, revoke, and logout manage separate browser sessions and sockets", async () => {
  const store = openStore(":memory:");
  try {
    const server = harness(store);
    expect((await server.request("/api/auth/pairing-links", { method: "POST" })).status).toBe(401);
    const first = await server.exchange(credentialFrom(server.startupLink()));
    const firstHeaders = { Cookie: cookieFrom(first) };
    const minted = await server.request("/api/auth/pairing-links", { method: "POST", headers: firstHeaders });
    expect(minted.status).toBe(201);
    expect(minted.headers.get("Cache-Control")).toBe("no-store");
    const { url } = pairingLinkResponseSchema.parse(await minted.json());
    const second = await server.exchange(credentialFrom(new URL(url)));
    const secondHeaders = { Cookie: cookieFrom(second) };
    const { session } = browserSessionResponseSchema.parse(await second.json());
    const listed = await server.request("/api/auth/sessions", { headers: firstHeaders });
    expect(browserSessionsResponseSchema.parse(await listed.json()).sessions).toHaveLength(2);
    const firstSocket = server.upgrade(firstHeaders);
    const secondSocket = server.upgrade(secondHeaders);
    const bearerSocket = server.upgrade({}, "/ws?token=" + token);
    expect(secondSocket.received).toHaveLength(1);

    const revoked = await server.request(`/api/auth/sessions/${session.id}/revoke`, { method: "POST", headers: firstHeaders });
    expect(revoked.status).toBe(204);
    expect(secondSocket.closed).toEqual([1008]);
    expect(firstSocket.closed).toEqual([]);
    expect(bearerSocket.closed).toEqual([]);
    expect((await server.request("/api/projects", { headers: secondHeaders })).status).toBe(401);
    expect((await server.upgrade(secondHeaders).response)?.status).toBe(401);
    server.hub.publishBoard("project", 1);
    expect(secondSocket.received).toHaveLength(1);

    const logout = await server.request("/api/auth/logout", { method: "POST", headers: firstHeaders });
    expect(logout.status).toBe(204);
    expect(logout.headers.get("Set-Cookie")).toContain("=; Max-Age=0; HttpOnly; Path=/; SameSite=Lax");
    expect(firstSocket.closed).toEqual([1008]);
    expect((await server.request("/api/auth/session", { headers: firstHeaders })).status).toBe(401);
    const remaining = await server.request("/api/auth/sessions", { headers: { Authorization: `Bearer ${token}` } });
    expect(browserSessionsResponseSchema.parse(await remaining.json()).sessions).toEqual([]);
  } finally {
    store.close();
  }
});

test("session expiry slides on HTTP and WS use and cannot be renewed after expiry", async () => {
  const store = openStore(":memory:");
  try {
    const server = harness(store);
    const paired = await server.exchange(credentialFrom(server.startupLink()));
    const headers = { Cookie: cookieFrom(paired) };
    const { session } = browserSessionResponseSchema.parse(await paired.json());
    server.advance(sessionLifetime - hour);
    const renewed = await server.request("/api/auth/session", { headers });
    const current = browserSessionResponseSchema.parse(await renewed.json()).session;
    expect(Date.parse(current.lastUsedAt) - Date.parse(session.lastUsedAt)).toBe(sessionLifetime - hour);
    expect(Date.parse(current.expiresAt) - Date.parse(current.lastUsedAt)).toBe(sessionLifetime);
    expect(renewed.headers.get("Set-Cookie")).toContain("Max-Age=2592000");
    server.advance(sessionLifetime - hour);
    expect(server.upgrade(headers).received).toHaveLength(1);
    server.advance(2 * hour);
    expect((await server.request("/api/auth/session", { headers })).status).toBe(200);
    server.advance(sessionLifetime);
    expect((await server.request("/api/auth/session", { headers })).status).toBe(401);
  } finally {
    store.close();
  }
});

test("SQLite stores only hashes and each database gets its own cookie name", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ygg-browser-hashes-"));
  const file = join(dir, "ygg.db");
  const otherFile = join(dir, "other.db");
  const store = openStore(file);
  const other = openStore(otherFile);
  try {
    const server = harness(store);
    const otherServer = harness(other);
    const credential = credentialFrom(server.startupLink());
    const cookie = cookieFrom(await server.exchange(credential));
    const [name, secret] = cookie.split("=");
    const otherCookie = cookieFrom(await otherServer.exchange(credentialFrom(otherServer.startupLink())));
    expect(otherCookie.split("=")[0]).not.toBe(name);
    const digest = (value: string) => createHash("sha256").update(value).digest("hex");
    using db = new Database(file, { readonly: true });
    expect(db.query("SELECT credential_hash FROM pairing_links").get()).toEqual({ credential_hash: digest(credential) });
    expect(db.query("SELECT token_hash FROM browser_sessions").get()).toEqual({ token_hash: digest(secret!) });
    const data = readFileSync(file);
    expect(data.includes(credential)).toBe(false);
    expect(data.includes(secret!)).toBe(false);
  } finally {
    other.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pairing attempts back off after failures, reset after success and on a new run", async () => {
  const store = openStore(":memory:");
  try {
    const server = harness(store);
    const credential = credentialFrom(server.startupLink());
    for (let i = 0; i < 3; i++) {
      expect(await failure(await server.exchange("wrong"), 401)).toBe("invalid");
    }
    const tooSoon = await server.exchange(credential);
    expect(await failure(tooSoon, 429)).toBe("rate_limited");
    expect(tooSoon.headers.get("Retry-After")).toBe("1");
    server.advance(250);
    expect(await failure(await server.exchange("wrong"), 401)).toBe("invalid");
    server.advance(250);
    expect(await failure(await server.exchange(credential), 429)).toBe("rate_limited");
    server.advance(250);
    expect((await server.exchange(credential)).status).toBe(200);
    for (let i = 0; i < 3; i++) {
      expect(await failure(await server.exchange("wrong"), 401)).toBe("invalid");
    }
    expect(await failure(await server.exchange("wrong"), 429)).toBe("rate_limited");
    const restarted = harness(store);
    expect((await restarted.exchange(credentialFrom(restarted.startupLink()))).status).toBe(200);
  } finally {
    store.close();
  }
});

test("minted pairing links expire and shutdown revokes unspent startup links", async () => {
  const store = openStore(":memory:");
  try {
    const server = harness(store);
    const minted = await server.request("/api/auth/pairing-links", {
      method: "POST", headers: { Authorization: `Bearer ${token}` },
    });
    const { url } = pairingLinkResponseSchema.parse(await minted.json());
    server.advance(5 * 60 * 1000);
    expect(await failure(await server.exchange(credentialFrom(new URL(url))), 401)).toBe("expired");
    const startup = credentialFrom(server.startupLink());
    server.stop();
    const next = harness(store);
    expect(await failure(await next.exchange(startup), 401)).toBe("revoked");
  } finally {
    store.close();
  }
});
