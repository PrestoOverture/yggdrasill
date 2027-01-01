import {
  m8ServerMessageSchema,
  projectWaitingSignalSchema,
  taskActivitySignalSchema,
  type BoardM8Signal,
  type M8ServerMessage,
  type ProjectWaitingSignal,
  type TaskActivitySignal,
} from "@ygg/protocol";
import { parseBoardM8Signal, parseBoardWsMessage, type BoardWsMessage } from "../state/board.js";
import {
  createM8HelloMessage,
  initialReconnectState,
  onAuthRejected,
  onSocketClose,
  onSocketEvent,
  onSocketSnapshot,
  type BackoffOptions,
  type ConnectionStatus,
  type ReconnectState,
} from "../state/reconnect.js";
import type { WebSessionInfo } from "../state/orchestration.js";

export type { ConnectionStatus };
export type WebServerMessage =
  | M8ServerMessage
  | BoardWsMessage
  | BoardM8Signal
  | ProjectWaitingSignal
  | TaskActivitySignal;

export type AuthProbeResult = "ok" | "unauthorized" | "unreachable";

export type SocketLike = {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
};

export type ConnectSocketOptions = {
  baseHref?: string;
  backoff?: BackoffOptions;
  probeAuth?: (token: string | null) => Promise<AuthProbeResult>;
  createWebSocket?: (url: URL) => SocketLike;
  scheduleTimer?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancelTimer?: (handle: ReturnType<typeof setTimeout>) => void;
};

export type SocketController = {
  stop: () => void;
  notifyUnauthorized: () => void;
};

async function defaultProbeAuth(token: string | null): Promise<AuthProbeResult> {
  try {
    const response = token
      ? await fetch("/api/projects", {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          credentials: "same-origin",
        })
      : await fetch("/api/auth/session", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
    if (response.status === 401) return "unauthorized";
    if (response.status >= 500) return "unreachable";
    return "ok";
  } catch {
    return "unreachable";
  }
}

function preserveSessionExtras(raw: unknown, parsed: M8ServerMessage): M8ServerMessage {
  if (typeof raw !== "object" || raw === null) return parsed;
  const obj = raw as Record<string, unknown>;

  if (parsed.type === "session" && typeof obj.session === "object" && obj.session !== null) {
    const worktreeId = (obj.session as Record<string, unknown>).worktreeId;
    if (typeof worktreeId === "string") {
      const session: WebSessionInfo = { ...parsed.session, worktreeId };
      return { ...parsed, session };
    }
    return parsed;
  }

  if (parsed.type === "snapshot" && Array.isArray(obj.sessions)) {
    const rawSessions = obj.sessions;
    const sessions = parsed.sessions.map((session, index): WebSessionInfo => {
      const rawItem = rawSessions[index];
      if (
        typeof rawItem === "object" &&
        rawItem !== null &&
        typeof (rawItem as Record<string, unknown>).worktreeId === "string"
      ) {
        return {
          ...session,
          worktreeId: (rawItem as Record<string, unknown>).worktreeId as string,
        };
      }
      return session;
    });
    return { ...parsed, sessions };
  }

  return parsed;
}

export function connectSocketController(
  token: string | null,
  onMessage: (message: WebServerMessage) => void,
  onStatus: (status: ConnectionStatus, reconnect: ReconnectState) => void,
  options: ConnectSocketOptions = {},
): SocketController {
  const baseHref = options.baseHref ?? window.location.href;
  const url = new URL("/ws", baseHref);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (token) {
    url.searchParams.set("token", token);
  }

  const probeAuth = options.probeAuth ?? defaultProbeAuth;
  const createWebSocket: (target: URL) => SocketLike =
    options.createWebSocket ?? ((target: URL) => new WebSocket(target) as unknown as SocketLike);
  const scheduleTimer =
    options.scheduleTimer ?? ((fn: () => void, delayMs: number) => setTimeout(fn, delayMs));
  const cancelTimer =
    options.cancelTimer ?? ((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle));

  let socket: SocketLike | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let reconnect = initialReconnectState;
  let stopped = false;

  function clearRetry() {
    if (retry !== undefined) {
      cancelTimer(retry);
      retry = undefined;
    }
  }

  function rejectAuth() {
    if (stopped || !reconnect.shouldRetry) return;
    clearRetry();
    const activeSocket = socket;
    socket = null;
    if (activeSocket) {
      activeSocket.onopen = null;
      activeSocket.onmessage = null;
      activeSocket.onclose = null;
      try {
        activeSocket.close();
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }
    reconnect = onAuthRejected(reconnect);
    onStatus(reconnect.status, reconnect);
  }

  function scheduleNextAttempt() {
    if (stopped || !reconnect.shouldRetry || reconnect.nextDelayMs === null) return;
    clearRetry();
    retry = scheduleTimer(() => {
      retry = undefined;
      void attemptReconnect();
    }, reconnect.nextDelayMs);
  }

  async function attemptReconnect() {
    if (stopped || !reconnect.shouldRetry) return;
    const result = await probeAuth(token);
    if (stopped || !reconnect.shouldRetry) return;
    if (result === "unauthorized") {
      rejectAuth();
      return;
    }
    if (result === "unreachable") {
      reconnect = onSocketClose(reconnect, options.backoff);
      onStatus(reconnect.status, reconnect);
      scheduleNextAttempt();
      return;
    }
    open();
  }

  function open() {
    if (stopped || !reconnect.shouldRetry) return;
    const current = createWebSocket(url);
    socket = current;
    current.onopen = () => {
      if (stopped || socket !== current) return;
      current.send(JSON.stringify(createM8HelloMessage(reconnect)));
    };
    current.onmessage = ({ data }: { data: unknown }) => {
      if (stopped || socket !== current || typeof data !== "string") return;
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        return;
      }

      const boardMsg = parseBoardWsMessage(json);
      if (boardMsg) {
        onMessage(boardMsg);
        return;
      }

      const boardM8Msg = parseBoardM8Signal(json);
      if (boardM8Msg) {
        onMessage(boardM8Msg);
        return;
      }

      const waiting = projectWaitingSignalSchema.safeParse(json);
      if (waiting.success) {
        onMessage(waiting.data);
        return;
      }

      const activity = taskActivitySignalSchema.safeParse(json);
      if (activity.success) {
        onMessage(activity.data);
        return;
      }

      const result = m8ServerMessageSchema.safeParse(json);
      if (!result.success) return;

      const message = preserveSessionExtras(json, result.data);
      onMessage(message);
      if (message.type === "snapshot") {
        reconnect = onSocketSnapshot(reconnect);
        onStatus(reconnect.status, reconnect);
      } else if (message.type === "event") {
        reconnect = onSocketEvent(reconnect, message.envelope.seq);
      }
    };
    current.onclose = () => {
      if (stopped || socket !== current) return;
      socket = null;
      if (!reconnect.shouldRetry) return;
      reconnect = onSocketClose(reconnect, options.backoff);
      onStatus(reconnect.status, reconnect);
      scheduleNextAttempt();
    };
  }

  onStatus(reconnect.status, reconnect);
  open();

  return {
    stop() {
      stopped = true;
      clearRetry();
      const activeSocket = socket;
      socket = null;
      if (activeSocket) {
        activeSocket.onopen = null;
        activeSocket.onmessage = null;
        activeSocket.onclose = null;
        activeSocket.close();
      }
    },
    notifyUnauthorized() {
      rejectAuth();
    },
  };
}

export function connectSocket(
  token: string | null,
  onMessage: (message: WebServerMessage) => void,
  onStatus: (status: ConnectionStatus, reconnect: ReconnectState) => void,
  options?: ConnectSocketOptions,
): () => void {
  return connectSocketController(token, onMessage, onStatus, options).stop;
}
