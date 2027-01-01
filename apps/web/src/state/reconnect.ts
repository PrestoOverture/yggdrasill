import type { ClientMessage, M8ClientMessage } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { localizeDraftServerMessage } from "./board-draft.js";

export type ConnectionStatus =
  | "Connecting"
  | "Connected"
  | "Reconnecting"
  | "Restarted"
  | "Unauthorized";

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
  hasConnected: boolean;
  shouldRetry: boolean;
};

export type ConnectionBannerModel = {
  kind: "reconnecting" | "restarted" | "unauthorized";
  tone: "warning" | "danger";
  text: string;
};

export type FormattedSendError = {
  message: string;
  canRetry: boolean;
};

const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 15_000;
const DEFAULT_FACTOR = 2;

export const initialReconnectState: ReconnectState = {
  status: "Connecting",
  attempt: 0,
  maxSeq: 0,
  nextDelayMs: null,
  hasConnected: false,
  shouldRetry: true,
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
    hasConnected: true,
    shouldRetry: true,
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
  if (!state.shouldRetry) {
    return {
      ...state,
      nextDelayMs: null,
      shouldRetry: false,
    };
  }
  const attempt = state.attempt + 1;
  return {
    ...state,
    status: "Reconnecting",
    attempt,
    nextDelayMs: computeBackoffMs(attempt, options),
    shouldRetry: true,
  };
}

/**
 * Transitions the connection state when the server rejects the current launch token (HTTP 401).
 * Stops all further retries with the old token. If the connection previously worked, reports
 * that the server restarted so the person opens the new link printed in the terminal.
 */
export function onAuthRejected(state: ReconnectState): ReconnectState {
  return {
    ...state,
    status: state.hasConnected ? "Restarted" : "Unauthorized",
    nextDelayMs: null,
    shouldRetry: false,
  };
}

/**
 * Returns true when the live server connection is down (reconnecting, restarted, or unauthorized).
 * Demo mode is never treated as disconnected.
 */
export function isConnectionDisconnected(
  status: ConnectionStatus,
  isDemoMode = false,
): boolean {
  if (isDemoMode) return false;
  return status === "Reconnecting" || status === "Restarted" || status === "Unauthorized";
}

/**
 * Derives the top-of-main-area connection banner model for the current connection status.
 */
export function getConnectionBanner(
  status: ConnectionStatus,
  isDemoMode = false,
): ConnectionBannerModel | null {
  if (isDemoMode) return null;
  if (status === "Reconnecting") {
    return {
      kind: "reconnecting",
      tone: "warning",
      text: STRINGS.shell.serverNotReachableBanner,
    };
  }
  if (status === "Restarted") {
    return {
      kind: "restarted",
      tone: "danger",
      text: STRINGS.shell.serverRestartedBanner,
    };
  }
  if (status === "Unauthorized") {
    return {
      kind: "unauthorized",
      tone: "danger",
      text: STRINGS.shell.unauthorizedBanner,
    };
  }
  return null;
}

const NETWORK_ERROR_RE =
  /failed to fetch|networkerror|load failed|unable to connect|fetch failed|network request failed|econnrefused|err_connection_refused/iu;

export function isNetworkFetchError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    return NETWORK_ERROR_RE.test(error.message);
  }
  if (typeof error === "string") {
    return NETWORK_ERROR_RE.test(error);
  }
  return false;
}

function getHttpErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

/**
 * Converts a message send error (including raw browser `TypeError: Failed to fetch` or HTTP 401)
 * into readable guidance with a clear next action.
 */
export function formatSendError(
  error: unknown,
  connectionStatus?: ConnectionStatus,
): FormattedSendError {
  const status = getHttpErrorStatus(error);
  if (
    status === 401 ||
    connectionStatus === "Restarted" ||
    connectionStatus === "Unauthorized"
  ) {
    return {
      message: STRINGS.conversation.sendFailedRestarted,
      canRetry: false,
    };
  }

  if (isNetworkFetchError(error) || connectionStatus === "Reconnecting") {
    return {
      message: STRINGS.conversation.sendFailedUnreachable,
      canRetry: true,
    };
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return {
      message: localizeDraftServerMessage(error.message.trim()),
      canRetry: true,
    };
  }

  return {
    message: STRINGS.conversation.sendFailedGeneric,
    canRetry: true,
  };
}
