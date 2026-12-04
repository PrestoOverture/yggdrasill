import { describe, expect, test } from "bun:test";
import { ApiClientError, createApiClient } from "../api/client.js";
import { createHttpM8Client } from "../api/m8-client.js";
import { connectSocketController, type SocketLike } from "../api/socket.js";
import { STRINGS } from "../i18n/strings.js";
import { executeComposerSubmit } from "./m8-cards.js";
import {
  computeBackoffMs,
  createHelloMessage,
  formatSendError,
  getConnectionBanner,
  initialReconnectState,
  isConnectionDisconnected,
  onAuthRejected,
  onSocketClose,
  onSocketEvent,
  onSocketSnapshot,
  type ConnectionStatus,
} from "./reconnect.js";

describe("reconnect bookkeeping", () => {
  test("advances maxSeq monotonically and includes it in hello after reconnect", () => {
    let state = initialReconnectState;
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 0 });

    state = onSocketSnapshot(state);
    expect(state.status).toBe("Connected");
    expect(state.hasConnected).toBe(true);

    state = onSocketEvent(state, 5);
    state = onSocketEvent(state, 3); // stale seq must not move cursor backward
    state = onSocketEvent(state, 9);
    expect(state.maxSeq).toBe(9);
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 9 });

    state = onSocketClose(state, { baseDelayMs: 500, maxDelayMs: 4000, factor: 2 });
    expect(state.status).toBe("Reconnecting");
    expect(state.attempt).toBe(1);
    expect(state.nextDelayMs).toBe(500);
    expect(state.shouldRetry).toBe(true);
    expect(createHelloMessage(state)).toEqual({ type: "hello", afterSeq: 9 });
  });

  test("applies exponential backoff capped at maxDelayMs and resets attempts on snapshot", () => {
    const opts = { baseDelayMs: 500, maxDelayMs: 3000, factor: 2 };
    expect(computeBackoffMs(1, opts)).toBe(500);
    expect(computeBackoffMs(2, opts)).toBe(1000);
    expect(computeBackoffMs(3, opts)).toBe(2000);
    expect(computeBackoffMs(4, opts)).toBe(3000);
    expect(computeBackoffMs(10, opts)).toBe(3000);

    let state = initialReconnectState;
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(500);
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(1000);
    state = onSocketClose(state, opts);
    expect(state.nextDelayMs).toBe(2000);

    state = onSocketSnapshot(state);
    expect(state.attempt).toBe(0);
    expect(state.nextDelayMs).toBeNull();
    expect(state.status).toBe("Connected");

    // Next disconnect starts back at baseDelayMs
    state = onSocketClose(state, opts);
    expect(state.attempt).toBe(1);
    expect(state.nextDelayMs).toBe(500);
  });

  test("401 after connected marks Restarted, stops retrying, and emits restart banner", () => {
    let state = initialReconnectState;
    expect(getConnectionBanner(state.status)).toBeNull();
    expect(isConnectionDisconnected(state.status)).toBe(false);

    state = onSocketSnapshot(state);
    expect(state.hasConnected).toBe(true);
    expect(getConnectionBanner(state.status)).toBeNull();

    state = onSocketClose(state);
    expect(state.status).toBe("Reconnecting");
    expect(isConnectionDisconnected(state.status)).toBe(true);
    expect(getConnectionBanner(state.status)).toEqual({
      kind: "reconnecting",
      tone: "warning",
      text: "Server not reachable — retrying…",
    });

    state = onAuthRejected(state);
    expect(state.status).toBe("Restarted");
    expect(state.shouldRetry).toBe(false);
    expect(state.nextDelayMs).toBeNull();
    expect(isConnectionDisconnected(state.status)).toBe(true);
    expect(getConnectionBanner(state.status)).toEqual({
      kind: "restarted",
      tone: "danger",
      text: "The server restarted. Open the new link printed in the terminal.",
    });

    // Demo mode suppresses disconnected banners
    expect(getConnectionBanner(state.status, true)).toBeNull();
    expect(isConnectionDisconnected(state.status, true)).toBe(false);

    // Subsequent close does not resume retrying with the old token
    const afterClose = onSocketClose(state);
    expect(afterClose.status).toBe("Restarted");
    expect(afterClose.shouldRetry).toBe(false);
    expect(afterClose.nextDelayMs).toBeNull();
  });

  test("connectSocketController stops retrying with the old token once probe returns 401 after connected", async () => {
    const sockets: SocketLike[] = [];
    const statuses: ConnectionStatus[] = [];
    const timers: { id: number; fn: () => void; delayMs: number; cancelled: boolean }[] = [];
    let probeResult: "ok" | "unauthorized" | "unreachable" = "unreachable";
    let probeCalls = 0;

    const controller = connectSocketController(
      "old-token",
      () => {},
      status => statuses.push(status),
      {
        baseHref: "http://127.0.0.1:4317/?token=old-token",
        backoff: { baseDelayMs: 500, maxDelayMs: 4000, factor: 2 },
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
        probeAuth: async () => {
          probeCalls += 1;
          return probeResult;
        },
        scheduleTimer: (fn, delayMs) => {
          const entry = { id: timers.length + 1, fn, delayMs, cancelled: false };
          timers.push(entry);
          return entry.id as unknown as ReturnType<typeof setTimeout>;
        },
        cancelTimer: handle => {
          const id = handle as unknown as number;
          const entry = timers.find(t => t.id === id);
          if (entry) entry.cancelled = true;
        },
      },
    );

    expect(sockets).toHaveLength(1);
    expect(statuses).toEqual(["Connecting"]);

    // Initial connection succeeds with snapshot
    sockets[0]!.onopen?.();
    sockets[0]!.onmessage?.({
      data: JSON.stringify({ type: "snapshot", sessions: [], projects: [] }),
    });
    expect(statuses).toEqual(["Connecting", "Connected"]);

    // Server goes down -> WS closes -> enters Reconnecting & schedules retry probe
    sockets[0]!.onclose?.();
    expect(statuses).toEqual(["Connecting", "Connected", "Reconnecting"]);
    expect(timers).toHaveLength(1);
    expect(timers[0]!.delayMs).toBe(500);

    // First retry finds server still unreachable -> advances backoff, no new WS yet
    timers[0]!.fn();
    await Promise.resolve();
    expect(probeCalls).toBe(1);
    expect(sockets).toHaveLength(1);
    expect(timers).toHaveLength(2);
    expect(timers[1]!.delayMs).toBe(1000);

    // Server restarts with a new token -> next probe gets 401 unauthorized
    probeResult = "unauthorized";
    timers[1]!.fn();
    await Promise.resolve();

    expect(probeCalls).toBe(2);
    expect(statuses.at(-1)).toBe("Restarted");
    // Must never open another WebSocket with the old token or schedule more retries
    expect(sockets).toHaveLength(1);
    expect(timers).toHaveLength(2);

    controller.stop();
  });

  test("API 401 callback immediately stops socket retries and transitions to Restarted", async () => {
    const originalFetch = globalThis.fetch;
    const sockets: SocketLike[] = [];
    const statuses: ConnectionStatus[] = [];
    const timers: { id: number; fn: () => void; cancelled: boolean }[] = [];

    const controller = connectSocketController(
      "old-token",
      () => {},
      status => statuses.push(status),
      {
        baseHref: "http://127.0.0.1:4317/?token=old-token",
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
        probeAuth: async () => "unreachable",
        scheduleTimer: fn => {
          const entry = { id: timers.length + 1, fn, cancelled: false };
          timers.push(entry);
          return entry.id as unknown as ReturnType<typeof setTimeout>;
        },
        cancelTimer: handle => {
          const id = handle as unknown as number;
          const entry = timers.find(t => t.id === id);
          if (entry) entry.cancelled = true;
        },
      },
    );

    sockets[0]!.onmessage?.({
      data: JSON.stringify({ type: "snapshot", sessions: [], projects: [] }),
    });
    sockets[0]!.onclose?.();
    expect(statuses.at(-1)).toBe("Reconnecting");
    expect(timers).toHaveLength(1);
    expect(timers[0]!.cancelled).toBe(false);

    globalThis.fetch = (async () =>
      Response.json({ error: "Unauthorized" }, { status: 401 })) as unknown as typeof fetch;

    try {
      const api = createApiClient("old-token", {
        onUnauthorized: () => controller.notifyUnauthorized(),
      });
      await api.listProjects();
      expect(statuses.at(-1)).toBe("Restarted");
      expect(timers[0]!.cancelled).toBe(true);

      let m8Unauthorized = 0;
      const m8 = createHttpM8Client("old-token", {
        onUnauthorized: () => {
          m8Unauthorized += 1;
        },
      });
      await expect(m8.getConversation("proj-1")).rejects.toBeInstanceOf(ApiClientError);
      expect(m8Unauthorized).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      controller.stop();
    }
  });

  test("formats network and 401 send failures into readable messages with next actions", async () => {
    const fetchErr = formatSendError(new TypeError("Failed to fetch"), "Reconnecting");
    expect(fetchErr.message).toBe(STRINGS.conversation.sendFailedUnreachable);
    expect(fetchErr.message).not.toContain("Failed to fetch");
    expect(fetchErr.canRetry).toBe(true);

    const authErr = formatSendError(new ApiClientError(401, "Unauthorized"), "Restarted");
    expect(authErr.message).toBe(STRINGS.conversation.sendFailedRestarted);
    expect(authErr.canRetry).toBe(false);

    const submitNetFail = await executeComposerSubmit({
      text: "hello coordinator",
      entries: [],
      workItems: [],
      anchors: [],
      connectionStatus: "Reconnecting",
      onSendMessage: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    expect(submitNetFail).toEqual({
      status: "error",
      message: STRINGS.conversation.sendFailedUnreachable,
    });

    const submitAuthFail = await executeComposerSubmit({
      text: "hello coordinator",
      entries: [],
      workItems: [],
      anchors: [],
      connectionStatus: "Restarted",
      onSendMessage: async () => {
        throw new ApiClientError(401, "Unauthorized");
      },
    });
    expect(submitAuthFail).toEqual({
      status: "error",
      message: STRINGS.conversation.sendFailedRestarted,
      canRetry: false,
    });
  });
});
