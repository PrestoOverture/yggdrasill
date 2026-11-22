import { serverMessageSchema, type ClientMessage, type ServerMessage } from "@ygg/protocol";

export type ConnectionStatus = "Connecting" | "Connected" | "Reconnecting";

export function connectSocket(
  token: string,
  onMessage: (message: ServerMessage) => void,
  onStatus: (status: ConnectionStatus) => void,
): () => void {
  const url = new URL("/ws", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("token", token);

  let socket: WebSocket;
  let retry: number | undefined;
  let afterSeq = 0;
  let stopped = false;

  function open() {
    socket = new WebSocket(url);
    socket.onopen = () => {
      if (stopped) return;
      const hello: ClientMessage = { type: "hello", afterSeq };
      socket.send(JSON.stringify(hello));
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
      if (message.type === "snapshot") onStatus("Connected");
      if (message.type === "event") afterSeq = Math.max(afterSeq, message.envelope.seq);
    };
    socket.onclose = () => {
      if (stopped) return;
      onStatus("Reconnecting");
      retry = window.setTimeout(open, 1000);
    };
  }

  onStatus("Connecting");
  open();
  return () => {
    stopped = true;
    window.clearTimeout(retry);
    socket.close();
  };
}
