import { m8ServerMessageSchema, type M8ServerMessage } from "@ygg/protocol";
import { parseBoardWsMessage, type BoardWsMessage } from "../state/board.js";
import {
  createM8HelloMessage,
  initialReconnectState,
  onSocketClose,
  onSocketEvent,
  onSocketSnapshot,
  type ConnectionStatus,
  type ReconnectState,
} from "../state/reconnect.js";
import type { WebSessionInfo } from "../state/orchestration.js";

export type { ConnectionStatus };
export type WebServerMessage = M8ServerMessage | BoardWsMessage;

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

export function connectSocket(
  token: string,
  onMessage: (message: WebServerMessage) => void,
  onStatus: (status: ConnectionStatus, reconnect: ReconnectState) => void,
): () => void {
  const url = new URL("/ws", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("token", token);

  let socket: WebSocket;
  let retry: number | undefined;
  let reconnect = initialReconnectState;
  let stopped = false;

  function open() {
    socket = new WebSocket(url);
    socket.onopen = () => {
      if (stopped) return;
      socket.send(JSON.stringify(createM8HelloMessage(reconnect)));
    };
    socket.onmessage = ({ data }) => {
      if (stopped || typeof data !== "string") return;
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
    socket.onclose = () => {
      if (stopped) return;
      reconnect = onSocketClose(reconnect);
      onStatus(reconnect.status, reconnect);
      retry = window.setTimeout(open, reconnect.nextDelayMs ?? 1000);
    };
  }

  onStatus(reconnect.status, reconnect);
  open();
  return () => {
    stopped = true;
    window.clearTimeout(retry);
    socket.close();
  };
}
