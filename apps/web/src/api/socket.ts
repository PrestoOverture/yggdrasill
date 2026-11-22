import { serverMessageSchema, type ServerMessage } from "@ygg/protocol";
import {
  createHelloMessage,
  initialReconnectState,
  onSocketClose,
  onSocketEvent,
  onSocketSnapshot,
  type ConnectionStatus,
  type ReconnectState,
} from "../state/reconnect.js";

export type { ConnectionStatus };

export function connectSocket(
  token: string,
  onMessage: (message: ServerMessage) => void,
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
      socket.send(JSON.stringify(createHelloMessage(reconnect)));
    };
    socket.onmessage = ({ data }) => {
      if (stopped || typeof data !== "string") return;
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        return;
      }
      const result = serverMessageSchema.safeParse(json);
      if (!result.success) return;

      const message = result.data;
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
