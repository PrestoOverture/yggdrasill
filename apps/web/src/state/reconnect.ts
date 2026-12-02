import type { ClientMessage, M8ClientMessage } from "@ygg/protocol";

export type ConnectionStatus = "Connecting" | "Connected" | "Reconnecting";

export type BackoffOptions = {
  baseDelayMs?: number;
  maxDelayMs?: number;
  factor?: number;
};

export type ReconnectState = {
  status: ConnectionStatus;
  attempt: number;
  maxSeq: number;
  nextDelayMs: number | null;
};

const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 15_000;
const DEFAULT_FACTOR = 2;

export const initialReconnectState: ReconnectState = {
  status: "Connecting",
  attempt: 0,
  maxSeq: 0,
  nextDelayMs: null,
};

export function computeBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const base = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const max = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const factor = options.factor ?? DEFAULT_FACTOR;
  const normalizedAttempt = Math.max(1, Math.floor(attempt));
  const raw = base * Math.pow(factor, normalizedAttempt - 1);
  return Math.min(max, Math.round(raw));
}

export function createHelloMessage(state: ReconnectState): ClientMessage {
  return { type: "hello", afterSeq: state.maxSeq };
}

export function createM8HelloMessage(state: ReconnectState): M8ClientMessage {
  return { type: "hello", afterSeq: state.maxSeq, m8: true };
}

export function onSocketSnapshot(state: ReconnectState): ReconnectState {
  return {
    ...state,
    status: "Connected",
    attempt: 0,
    nextDelayMs: null,
  };
}

export function onSocketEvent(state: ReconnectState, seq: number): ReconnectState {
  if (seq <= state.maxSeq) return state;
  return {
    ...state,
    maxSeq: seq,
  };
}

export function onSocketClose(
  state: ReconnectState,
  options: BackoffOptions = {},
): ReconnectState {
  const attempt = state.attempt + 1;
  return {
    ...state,
    status: "Reconnecting",
    attempt,
    nextDelayMs: computeBackoffMs(attempt, options),
  };
}
