import type {
  BoardScene,
  Profile,
  PublicProfile,
  SessionStatus,
} from "@ygg/protocol";
import {
  BOARD_SCENE_CONFLICT_NOTICE,
  reconcileBoardNavWithScene,
  stepOutBoardNav,
  type BoardSceneNavState,
} from "./board-scene.js";
import type { AgentCatalogEntry, ProfileChoice } from "./catalog.js";

export * from "./board-scene.js";
export * from "./board-tree-list.js";

export type BoardWsMessage = {
  type: "board";
  projectId: string;
  rev: number;
};

export const BOARD_REFETCH_DEBOUNCE_MS = 300;
export const BOARD_CONFLICT_NOTICE = BOARD_SCENE_CONFLICT_NOTICE;

export type BoardNavState = BoardSceneNavState;

export type BoardNavAction =
  | { type: "select_branch"; branchId: string }
  | { type: "select_feature"; featureId: string }
  | { type: "select_sample"; featureId: string; sampleId: string }
  | { type: "go_to_board" }
  | { type: "go_to_feature"; featureId?: string }
  | { type: "escape"; scene?: BoardScene | null }
  | { type: "reconcile"; scene: BoardScene | null };

export const initialBoardNav: BoardNavState = { level: "L0" };

export function reduceBoardNav(state: BoardNavState, action: BoardNavAction): BoardNavState {
  switch (action.type) {
    case "select_branch":
      return { level: "branch", branchId: action.branchId };

    case "select_feature":
      return { level: "L1", featureId: action.featureId };

    case "select_sample":
      return { level: "L2", featureId: action.featureId, sampleId: action.sampleId };

    case "go_to_board":
      return initialBoardNav;

    case "go_to_feature": {
      const featureId =
        action.featureId ??
        (state.level === "L1" || state.level === "L2" ? state.featureId : undefined);
      return featureId ? { level: "L1", featureId } : initialBoardNav;
    }

    case "escape":
      return stepOutBoardNav(state, action.scene ?? null);

    case "reconcile":
      return reconcileBoardNavWithScene(state, action.scene);
  }
}

export function resolveAskAgentSessionId(
  sessions: readonly { id: string; status: SessionStatus }[],
  focusedSessionId: string | null,
): string | null {
  const openSessions = sessions.filter(session => session.status !== "closed");
  if (openSessions.length === 0) return null;
  if (focusedSessionId && openSessions.some(session => session.id === focusedSessionId)) {
    return focusedSessionId;
  }
  return openSessions[0]?.id ?? null;
}

export function parseBoardTestRunResponse(raw: unknown): { runId: string } | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.runId !== "string" || raw.runId.trim().length === 0) return null;
  return { runId: raw.runId };
}

export function formatShortSha(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.slice(0, 7);
}

/**
 * Formats a test duration in milliseconds for display without floating-point noise
 * (e.g. `6.936999999999999` -> `6.9 ms`, `1234` -> `1.2 s`, `75000` -> `1m 15s`).
 */
export function formatDurationMs(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "—";
  if (durationMs === 0) return "0 ms";
  if (durationMs < 0.1) return "< 0.1 ms";

  if (durationMs < 100) {
    const rounded = Math.round(durationMs * 10) / 10;
    return `${rounded} ms`;
  }

  if (durationMs < 1000) {
    const rounded = Math.round(durationMs);
    if (rounded < 1000) return `${rounded} ms`;
  }

  const seconds = durationMs / 1000;
  if (seconds < 60) {
    const rounded = Math.round(seconds * 10) / 10;
    if (rounded < 60) return `${rounded} s`;
  }

  const totalSeconds = Math.round(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remSeconds = totalSeconds % 60;
  return remSeconds === 0 ? `${minutes}m` : `${minutes}m ${remSeconds}s`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Defensively parses WS `{ type: "board", projectId, rev }` notifications.
 */
export function parseBoardWsMessage(raw: unknown): BoardWsMessage | null {
  if (!isRecord(raw)) return null;
  if (raw.type !== "board") return null;
  if (typeof raw.projectId !== "string" || raw.projectId.trim().length === 0) return null;
  if (typeof raw.rev !== "number" || !Number.isFinite(raw.rev)) return null;
  return {
    type: "board",
    projectId: raw.projectId,
    rev: raw.rev,
  };
}

export function parseDraftBoardResponse(raw: unknown): { sessionId: string } | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.sessionId !== "string" || raw.sessionId.trim().length === 0) return null;
  return { sessionId: raw.sessionId };
}

/**
 * Returns ONLY profiles whose backing agent is confirmed available in the registry.
 * Unavailable or unregistered agents are excluded from board drafting.
 */
export function deriveDraftEligibleProfiles(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly AgentCatalogEntry[],
): readonly ProfileChoice[] {
  if (agents.length === 0 || profiles.length === 0) return [];
  const agentById = new Map(agents.map(agent => [agent.id, agent]));

  const eligible: ProfileChoice[] = [];
  for (const profile of profiles) {
    const agent = agentById.get(profile.agentId);
    if (!agent || !agent.available) continue;
    eligible.push({
      profile,
      agentName: agent.name,
      available: true,
    });
  }
  return eligible;
}

export type DraftSessionLike = {
  session: { id: string; createdAt: string };
  title: string;
  status: SessionStatus;
};

const ACTIVE_SESSION_STATUSES: ReadonlySet<SessionStatus> = new Set([
  "starting",
  "running",
  "awaiting_approval",
]);

export function findDraftSession<T extends DraftSessionLike>(
  sessions: readonly T[],
  trackedSessionId: string | null,
): T | null {
  if (trackedSessionId) {
    const tracked = sessions.find(item => item.session.id === trackedSessionId);
    if (tracked) return tracked;
  }

  const candidates = sessions.filter(
    item =>
      ACTIVE_SESSION_STATUSES.has(item.status) &&
      item.title.trim().toLowerCase() === "draft board",
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) =>
    b.session.createdAt.localeCompare(a.session.createdAt),
  )[0] ?? null;
}

export type BoardRefetchDecision =
  | { action: "ignore" }
  | { action: "schedule"; projectId: string; rev: number; delayMs: number };

export function shouldRefetchBoardOnWsMessage(
  message: BoardWsMessage,
  currentProjectId: string | null,
): boolean {
  return Boolean(currentProjectId && message.projectId === currentProjectId);
}

export function decideBoardRefetch(
  message: BoardWsMessage,
  currentProjectId: string | null,
  debounceMs: number = BOARD_REFETCH_DEBOUNCE_MS,
): BoardRefetchDecision {
  if (!shouldRefetchBoardOnWsMessage(message, currentProjectId)) {
    return { action: "ignore" };
  }
  return {
    action: "schedule",
    projectId: message.projectId,
    rev: message.rev,
    delayMs: debounceMs,
  };
}

export type DebounceTimers<Handle = ReturnType<typeof setTimeout>> = {
  schedule: (cb: () => void, ms: number) => Handle;
  cancel: (handle: Handle) => void;
};

export function createDebouncedBoardRefetcher<Handle = ReturnType<typeof setTimeout>>(
  onRefetch: (projectId: string) => void,
  debounceMs: number = BOARD_REFETCH_DEBOUNCE_MS,
  timers: DebounceTimers<Handle> = {
    schedule: (cb, ms) => setTimeout(cb, ms) as unknown as Handle,
    cancel: handle => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
  },
) {
  let pendingHandle: Handle | null = null;
  let pendingProjectId: string | null = null;

  function cancel() {
    if (pendingHandle !== null) {
      timers.cancel(pendingHandle);
      pendingHandle = null;
    }
    pendingProjectId = null;
  }

  function trigger(projectId: string, delayMs: number = debounceMs) {
    cancel();
    pendingProjectId = projectId;
    pendingHandle = timers.schedule(() => {
      const target = pendingProjectId;
      pendingHandle = null;
      pendingProjectId = null;
      if (target) onRefetch(target);
    }, delayMs);
  }

  function onWsMessage(message: BoardWsMessage, currentProjectId: string | null): boolean {
    const decision = decideBoardRefetch(message, currentProjectId, debounceMs);
    if (decision.action === "ignore") return false;
    trigger(decision.projectId, decision.delayMs);
    return true;
  }

  return {
    onWsMessage,
    trigger,
    cancel,
  };
}
