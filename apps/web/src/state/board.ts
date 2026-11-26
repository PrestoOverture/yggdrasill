import {
  boardViewSchema,
  type BoardView,
  type FeatureView,
  type Layer,
  type Profile,
  type PublicProfile,
  type SampleStatus,
  type SampleView,
  type SessionStatus,
} from "@ygg/protocol";
import type { AgentCatalogEntry, ProfileChoice } from "./catalog.js";

export type ActiveSessionRef = {
  sessionId: string;
  title: string;
};

export type WebFeatureView = FeatureView & {
  activeBy?: readonly ActiveSessionRef[];
};

export type WebBoardView = Omit<BoardView, "features"> & {
  features: WebFeatureView[];
};

export type BoardSlot = {
  row: number;
  col: number;
};

export type BoardWsMessage = {
  type: "board";
  projectId: string;
  rev: number;
};

export const BOARD_REFETCH_DEBOUNCE_MS = 300;
export const BOARD_CONFLICT_NOTICE = "Board changed, try again.";

export type BorderStyleToken = "solid" | "dashed" | "dotted";

export type SampleStatusStyle = {
  status: SampleStatus;
  label: string;
  shortLabel: string;
  description: string;
  colorToken: "red" | "green" | "yellow" | "orange";
  borderStyle: BorderStyleToken;
};

export type LayerStyle = {
  layer: Layer;
  label: string;
  borderStyle: BorderStyleToken;
  highlighted: boolean;
};

const SAMPLE_STATUS_STYLES: Readonly<Record<SampleStatus, SampleStatusStyle>> = {
  failed: {
    status: "failed",
    label: "Failed",
    shortLabel: "Failed",
    description: "Test failed on HEAD",
    colorToken: "red",
    borderStyle: "solid",
  },
  passed_unfalsified: {
    status: "passed_unfalsified",
    label: "Passed (unfalsified)",
    shortLabel: "Passed",
    description: "Passed on HEAD; not yet falsified",
    colorToken: "green",
    borderStyle: "dashed",
  },
  stale: {
    status: "stale",
    label: "Stale",
    shortLabel: "Stale",
    description: "Run older than HEAD, dirty, or test changed",
    colorToken: "yellow",
    borderStyle: "solid",
  },
  untested: {
    status: "untested",
    label: "Untested",
    shortLabel: "Untested",
    description: "No linked test or absent from latest run",
    colorToken: "orange",
    borderStyle: "solid",
  },
};

export const BOARD_STATUS_LEGEND: readonly SampleStatusStyle[] = [
  SAMPLE_STATUS_STYLES.failed,
  SAMPLE_STATUS_STYLES.passed_unfalsified,
  SAMPLE_STATUS_STYLES.stale,
  SAMPLE_STATUS_STYLES.untested,
];

export function getSampleStatusStyle(status: SampleStatus): SampleStatusStyle {
  return SAMPLE_STATUS_STYLES[status];
}

const LAYER_STYLES: Readonly<Record<Layer, LayerStyle>> = {
  intent: {
    layer: "intent",
    label: "Intent",
    borderStyle: "solid",
    highlighted: false,
  },
  fact: {
    layer: "fact",
    label: "Fact",
    borderStyle: "solid",
    highlighted: false,
  },
  inference: {
    layer: "inference",
    label: "Inference",
    borderStyle: "dotted",
    highlighted: false,
  },
  hypothesis: {
    layer: "hypothesis",
    label: "Hypothesis",
    borderStyle: "dashed",
    highlighted: false,
  },
  verdict: {
    layer: "verdict",
    label: "Verdict",
    borderStyle: "solid",
    highlighted: true,
  },
};

export const BOARD_LAYER_LEGEND: readonly LayerStyle[] = [
  LAYER_STYLES.fact,
  LAYER_STYLES.inference,
  LAYER_STYLES.hypothesis,
  LAYER_STYLES.verdict,
];

export function getLayerStyle(layer: Layer): LayerStyle {
  return LAYER_STYLES[layer];
}

export type BoardGridCell<T extends FeatureView = WebFeatureView> =
  | { kind: "feature"; row: number; col: number; key: string; feature: T }
  | { kind: "empty"; row: number; col: number; key: string };

export type BoardGridLayout<T extends FeatureView = WebFeatureView> = {
  rows: number;
  cols: number;
  minRow: number;
  minCol: number;
  cells: readonly BoardGridCell<T>[];
  overflow: readonly T[];
};

export function deriveBoardGrid<T extends FeatureView>(features: readonly T[]): BoardGridLayout<T> {
  if (features.length === 0) {
    return { rows: 0, cols: 0, minRow: 0, minCol: 0, cells: [], overflow: [] };
  }

  let minRow = 0;
  let minCol = 0;
  let maxRow = 0;
  let maxCol = 0;

  const bySlot = new Map<string, T>();
  const overflow: T[] = [];

  for (const feature of features) {
    const row = Math.trunc(feature.slot.row);
    const col = Math.trunc(feature.slot.col);
    if (row < minRow) minRow = row;
    if (col < minCol) minCol = col;
    if (row > maxRow) maxRow = row;
    if (col > maxCol) maxCol = col;

    const key = `${row}:${col}`;
    if (bySlot.has(key)) {
      overflow.push(feature);
    } else {
      bySlot.set(key, feature);
    }
  }

  const cells: BoardGridCell<T>[] = [];
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const key = `${row}:${col}`;
      const feature = bySlot.get(key);
      if (feature) {
        cells.push({ kind: "feature", row, col, key, feature });
      } else {
        cells.push({ kind: "empty", row, col, key });
      }
    }
  }

  return {
    rows: maxRow - minRow + 1,
    cols: maxCol - minCol + 1,
    minRow,
    minCol,
    cells,
    overflow,
  };
}

export type StatusCounts = {
  total: number;
  failed: number;
  passed_unfalsified: number;
  stale: number;
  untested: number;
};

export type BoardCounts = StatusCounts & {
  changed: number;
  active: number;
  unconfirmed: number;
  samples: StatusCounts;
};

export function deriveSampleCounts(samples: readonly Pick<SampleView, "status">[]): StatusCounts {
  const counts: StatusCounts = {
    total: samples.length,
    failed: 0,
    passed_unfalsified: 0,
    stale: 0,
    untested: 0,
  };

  for (const sample of samples) {
    counts[sample.status] += 1;
  }

  return counts;
}

export function deriveBoardCounts(board: BoardView): BoardCounts {
  const changedIds = new Set(board.sinceLastSeen?.changedFeatureIds ?? []);
  const counts: BoardCounts = {
    total: board.features.length,
    changed: 0,
    active: 0,
    unconfirmed: 0,
    failed: 0,
    passed_unfalsified: 0,
    stale: 0,
    untested: 0,
    samples: {
      total: 0,
      failed: 0,
      passed_unfalsified: 0,
      stale: 0,
      untested: 0,
    },
  };

  for (const feature of board.features) {
    counts[feature.status] += 1;
    if (feature.changedSinceSeen || changedIds.has(feature.id)) {
      counts.changed += 1;
    }
    if (feature.active) {
      counts.active += 1;
    }
    if (!feature.confirmed) {
      counts.unconfirmed += 1;
    }

    const sampleCounts = deriveSampleCounts(feature.samples);
    counts.samples.total += sampleCounts.total;
    counts.samples.failed += sampleCounts.failed;
    counts.samples.passed_unfalsified += sampleCounts.passed_unfalsified;
    counts.samples.stale += sampleCounts.stale;
    counts.samples.untested += sampleCounts.untested;
  }

  return counts;
}

export type BoardCommit = NonNullable<BoardView["sinceLastSeen"]>["commits"][number];

export type MatchedCommit = BoardCommit & {
  matchedFiles: readonly string[];
};

function normalizeRepoPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

function normalizePathPrefix(raw: string): string {
  const normalized = normalizeRepoPath(raw)
    .replace(/\/\*\*$/, "")
    .replace(/\/\*$/, "")
    .replace(/\/+$/, "");
  return normalized;
}

export function pathMatchesPrefix(filePath: string, prefix: string): boolean {
  const normalizedFile = normalizeRepoPath(filePath);
  const normalizedPrefix = normalizePathPrefix(prefix);
  if (!normalizedFile || !normalizedPrefix) return false;
  if (normalizedPrefix === "." || normalizedPrefix === "*") return true;
  return (
    normalizedFile === normalizedPrefix ||
    normalizedFile.startsWith(`${normalizedPrefix}/`)
  );
}

export function filterCommitsByPaths(
  commits: readonly BoardCommit[],
  paths: readonly string[],
): readonly MatchedCommit[] {
  if (commits.length === 0 || paths.length === 0) return [];

  const matched: MatchedCommit[] = [];
  for (const commit of commits) {
    const matchedFiles = commit.files.filter(file =>
      paths.some(prefix => pathMatchesPrefix(file, prefix)),
    );
    if (matchedFiles.length > 0) {
      matched.push({ ...commit, matchedFiles });
    }
  }
  return matched;
}

export function filterCommitsForFeature(
  board: BoardView,
  feature: Pick<FeatureView, "paths">,
): readonly MatchedCommit[] {
  if (!board.sinceLastSeen) return [];
  return filterCommitsByPaths(board.sinceLastSeen.commits, feature.paths);
}

export type BoardNavState =
  | { level: "L0" }
  | { level: "L1"; featureId: string }
  | { level: "L2"; featureId: string; sampleId: string };

export type BoardNavAction =
  | { type: "select_feature"; featureId: string }
  | { type: "select_sample"; featureId: string; sampleId: string }
  | { type: "go_to_board" }
  | { type: "go_to_feature"; featureId?: string }
  | { type: "escape" }
  | { type: "reconcile"; board: BoardView | null };

export const initialBoardNav: BoardNavState = { level: "L0" };

export function reduceBoardNav(state: BoardNavState, action: BoardNavAction): BoardNavState {
  switch (action.type) {
    case "select_feature":
      return { level: "L1", featureId: action.featureId };

    case "select_sample":
      return { level: "L2", featureId: action.featureId, sampleId: action.sampleId };

    case "go_to_board":
      return initialBoardNav;

    case "go_to_feature": {
      const featureId = action.featureId ?? (state.level === "L0" ? undefined : state.featureId);
      return featureId ? { level: "L1", featureId } : initialBoardNav;
    }

    case "escape":
      if (state.level === "L2") {
        return { level: "L1", featureId: state.featureId };
      }
      if (state.level === "L1") {
        return initialBoardNav;
      }
      return state;

    case "reconcile": {
      if (!action.board || state.level === "L0") {
        return action.board ? state : initialBoardNav;
      }
      const feature = action.board.features.find(item => item.id === state.featureId);
      if (!feature) return initialBoardNav;
      if (state.level === "L2") {
        const sampleExists = feature.samples.some(sample => sample.id === state.sampleId);
        if (!sampleExists) {
          return { level: "L1", featureId: feature.id };
        }
      }
      return state;
    }
  }
}

export type BoardSelection = {
  level: BoardNavState["level"];
  feature: WebFeatureView | null;
  sample: SampleView | null;
};

export function deriveBoardSelection(
  nav: BoardNavState,
  board: WebBoardView | null,
): BoardSelection {
  if (!board || nav.level === "L0") {
    return { level: "L0", feature: null, sample: null };
  }

  const feature = board.features.find(item => item.id === nav.featureId) ?? null;
  if (!feature) {
    return { level: "L0", feature: null, sample: null };
  }

  if (nav.level === "L2") {
    const sample = feature.samples.find(item => item.id === nav.sampleId) ?? null;
    if (sample) {
      return { level: "L2", feature, sample };
    }
    return { level: "L1", feature, sample: null };
  }

  return { level: "L1", feature, sample: null };
}

export type BoardBreadcrumb = {
  level: "L0" | "L1" | "L2";
  label: string;
  active: boolean;
};

export function deriveBoardBreadcrumbs(
  nav: BoardNavState,
  board: BoardView | null,
): readonly BoardBreadcrumb[] {
  const selection = deriveBoardSelection(nav, board);
  const crumbs: BoardBreadcrumb[] = [
    { level: "L0", label: "Board", active: selection.level === "L0" },
  ];

  if (selection.feature) {
    crumbs.push({
      level: "L1",
      label: selection.feature.title,
      active: selection.level === "L1",
    });
  }

  if (selection.sample) {
    crumbs.push({
      level: "L2",
      label: selection.sample.text,
      active: true,
    });
  }

  return crumbs;
}

export function buildAskAgentPrompt(
  feature: Pick<FeatureView, "title">,
  sample: Pick<SampleView, "text" | "test" | "result" | "status">,
): string {
  const header = `@${feature.title} @${sample.text}`;
  const testRef = sample.test ?? sample.result;
  if (testRef) {
    return `${header}\n${testRef.file} — ${testRef.name}`;
  }
  return `${header}\n(no linked test; status: ${sample.status})`;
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

export type LastRunSummary = NonNullable<BoardView["lastRun"]>;

export type RunTestsButtonState = {
  label: "Run tests" | "Running tests…";
  disabled: boolean;
  running: boolean;
};

export function deriveRunTestsButtonState(
  board: Pick<BoardView, "runningRun"> | null | undefined,
  actionBusy: string | null,
): RunTestsButtonState {
  const running = Boolean(board?.runningRun) || actionBusy === "test-run";
  return {
    label: running ? "Running tests…" : "Run tests",
    disabled: running || actionBusy !== null,
    running,
  };
}

export function formatLastRunFailure(
  lastRun: Pick<LastRunSummary, "exitCode" | "resultCount" | "timedOut" | "timeoutSec" | "error"> | null | undefined,
): string | null {
  if (!lastRun) return null;
  const countLabel = lastRun.resultCount === 1 ? "1 result" : `${lastRun.resultCount} results`;
  if (lastRun.timedOut) {
    const base = typeof lastRun.timeoutSec === "number"
      ? `Last run timed out after ${lastRun.timeoutSec} s`
      : "Last run timed out";
    return lastRun.resultCount > 0 ? `${base} (${countLabel} recorded)` : base;
  }
  if (lastRun.exitCode !== null && lastRun.exitCode !== 0) {
    return `Last run failed (exit ${lastRun.exitCode}, ${countLabel}) — check the test command or install dependencies`;
  }
  if (lastRun.error) {
    return `Last run failed (${lastRun.error})`;
  }
  if (lastRun.exitCode === null) {
    return `Last run did not finish (${countLabel}) — check the test command or install dependencies`;
  }
  return null;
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

function parseActiveBy(raw: unknown): readonly ActiveSessionRef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const refs: ActiveSessionRef[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const sessionId = typeof entry.sessionId === "string" ? entry.sessionId.trim() : "";
    if (!sessionId || seen.has(sessionId)) continue;
    seen.add(sessionId);
    const title = typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : sessionId;
    refs.push({ sessionId, title });
  }
  return refs;
}

/**
 * Defensively parses GET/POST BoardView payloads while preserving optional M3 fields
 * (such as `FeatureView.activeBy`) that may not yet be present in `@ygg/protocol`.
 */
export function parseBoardViewPayload(raw: unknown): WebBoardView | null {
  const parsed = boardViewSchema.safeParse(raw);
  if (!parsed.success) return null;

  const rawFeatures = isRecord(raw) && Array.isArray(raw.features) ? raw.features : [];
  const features: WebFeatureView[] = parsed.data.features.map((feature, index) => {
    const rawFeature = rawFeatures[index];
    const activeBy = isRecord(rawFeature) ? parseActiveBy(rawFeature.activeBy) : undefined;
    return activeBy !== undefined ? { ...feature, activeBy } : { ...feature };
  });

  return {
    ...parsed.data,
    features,
  };
}

/**
 * Parses a 409 Conflict payload that returns the current BoardView directly
 * (or defensively wrapped under `{ board }`).
 */
export function parseConflictBoardPayload(raw: unknown): WebBoardView | null {
  const direct = parseBoardViewPayload(raw);
  if (direct) return direct;
  if (isRecord(raw) && "board" in raw) {
    return parseBoardViewPayload(raw.board);
  }
  return null;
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

/**
 * Returns the exact set of unconfirmed (draft) features targeted by "Confirm all drafts".
 */
export function deriveConfirmAllTargets<T extends Pick<FeatureView, "id" | "confirmed">>(
  features: readonly T[],
): readonly T[] {
  return features.filter(feature => !feature.confirmed);
}

export function deriveUnconfirmedFeatureIds(
  board: Pick<BoardView, "features">,
): readonly string[] {
  return deriveConfirmAllTargets(board.features).map(feature => feature.id);
}

export type OptimisticMoveResult = {
  board: WebBoardView;
  previousBoard: WebBoardView;
  moved: boolean;
  swappedWithFeatureId: string | null;
};

/**
 * Optimistically moves a feature to `targetSlot`. If another feature already occupies
 * that slot, the two features swap slots. Positions of all other features stay fixed.
 */
export function applyOptimisticFeatureMove(
  board: WebBoardView,
  featureId: string,
  targetSlot: BoardSlot,
): OptimisticMoveResult {
  const targetRow = Math.trunc(targetSlot.row);
  const targetCol = Math.trunc(targetSlot.col);
  if (targetRow < 0 || targetCol < 0) {
    return { board, previousBoard: board, moved: false, swappedWithFeatureId: null };
  }

  const moving = board.features.find(feature => feature.id === featureId);
  if (!moving) {
    return { board, previousBoard: board, moved: false, swappedWithFeatureId: null };
  }

  const fromRow = Math.trunc(moving.slot.row);
  const fromCol = Math.trunc(moving.slot.col);
  if (fromRow === targetRow && fromCol === targetCol) {
    return { board, previousBoard: board, moved: false, swappedWithFeatureId: null };
  }

  const occupant = board.features.find(
    feature =>
      feature.id !== featureId &&
      Math.trunc(feature.slot.row) === targetRow &&
      Math.trunc(feature.slot.col) === targetCol,
  );

  const nextFeatures = board.features.map(feature => {
    if (feature.id === featureId) {
      return { ...feature, slot: { row: targetRow, col: targetCol } };
    }
    if (occupant && feature.id === occupant.id) {
      return { ...feature, slot: { row: fromRow, col: fromCol } };
    }
    return feature;
  });

  return {
    board: { ...board, features: nextFeatures },
    previousBoard: board,
    moved: true,
    swappedWithFeatureId: occupant?.id ?? null,
  };
}

export type MoveOutcome =
  | { status: "ok"; board: WebBoardView | null }
  | { status: "conflict"; board: WebBoardView | null; message?: string }
  | { status: "error"; message: string };

export type MoveResolution = {
  board: WebBoardView;
  notice: string | null;
  error: string | null;
  rolledBack: boolean;
};

/**
 * Reconciles an optimistic move against the server's response.
 * On 409 conflict, rolls back by adopting the server's returned BoardView (or previousBoard
 * if the server omitted it) and surfaces the conflict notice.
 */
export function resolveOptimisticMove(
  previousBoard: WebBoardView,
  optimisticBoard: WebBoardView,
  outcome: MoveOutcome,
): MoveResolution {
  if (outcome.status === "ok") {
    return {
      board: outcome.board ?? optimisticBoard,
      notice: null,
      error: null,
      rolledBack: false,
    };
  }

  if (outcome.status === "conflict") {
    return {
      board: outcome.board ?? previousBoard,
      notice: outcome.message ?? BOARD_CONFLICT_NOTICE,
      error: null,
      rolledBack: true,
    };
  }

  return {
    board: previousBoard,
    notice: null,
    error: outcome.message,
    rolledBack: true,
  };
}

/**
 * Computes extra empty drop slots (one row below the current grid) shown only while
 * dragging so the human can place a card into open space without shifting existing cards.
 */
export function deriveDragDropExpansionSlots(
  layout: Pick<BoardGridLayout, "rows" | "cols" | "minRow" | "minCol">,
): readonly BoardSlot[] {
  if (layout.rows === 0 || layout.cols === 0) return [];
  const nextRow = layout.minRow + layout.rows;
  const colCount = Math.max(layout.cols, 1);
  const slots: BoardSlot[] = [];
  for (let offset = 0; offset < colCount; offset += 1) {
    slots.push({ row: nextRow, col: layout.minCol + offset });
  }
  return slots;
}

export type ActivePulseInfo = {
  active: true;
  sessions: readonly ActiveSessionRef[];
  primarySession: ActiveSessionRef | null;
  label: string;
};

export function deriveActivePulseInfo(
  feature: Pick<WebFeatureView, "active" | "activeBy">,
): ActivePulseInfo | null {
  if (!feature.active) return null;
  const sessions = (feature.activeBy ?? []).filter(
    entry => entry.sessionId.trim().length > 0,
  );
  const primarySession = sessions[0] ?? null;

  let label = "being changed";
  if (sessions.length === 1 && primarySession) {
    label = `being changed by ${primarySession.title}`;
  } else if (sessions.length > 1 && primarySession) {
    label = `being changed by ${primarySession.title} (+${sessions.length - 1} more)`;
  }

  return {
    active: true,
    sessions,
    primarySession,
    label,
  };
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

export type BoardZoomDirection = "in" | "out" | "lateral" | "none";

function navDepth(nav: BoardNavState): number {
  if (nav.level === "L0") return 0;
  if (nav.level === "L1") return 1;
  return 2;
}

export function deriveBoardZoomDirection(
  prev: BoardNavState,
  next: BoardNavState,
): BoardZoomDirection {
  const prevDepth = navDepth(prev);
  const nextDepth = navDepth(next);
  if (nextDepth > prevDepth) return "in";
  if (nextDepth < prevDepth) return "out";
  if (prev.level === "L1" && next.level === "L1" && prev.featureId !== next.featureId) {
    return "lateral";
  }
  if (
    prev.level === "L2" &&
    next.level === "L2" &&
    (prev.featureId !== next.featureId || prev.sampleId !== next.sampleId)
  ) {
    return "lateral";
  }
  return "none";
}

export type FeatureAttention = "loud" | "normal" | "quiet";

export function isFeatureLoud(
  feature: Pick<FeatureView, "id" | "status" | "changedSinceSeen" | "active">,
  changedFeatureIds?: ReadonlySet<string>,
): boolean {
  return (
    feature.status === "failed" ||
    feature.active ||
    feature.changedSinceSeen ||
    Boolean(changedFeatureIds?.has(feature.id))
  );
}

/**
 * Classifies feature cards for visual attention (board-vision principle 8):
 * - Changed, failed, or active features are always "loud".
 * - Stable, unchanged features become "quiet" ONLY when at least one feature is "loud".
 * - When the whole board is calm, every feature renders "normal".
 */
export function classifyBoardAttention(
  features: readonly Pick<FeatureView, "id" | "status" | "changedSinceSeen" | "active">[],
  changedFeatureIds?: readonly string[],
): ReadonlyMap<string, FeatureAttention> {
  const changedSet = changedFeatureIds ? new Set(changedFeatureIds) : undefined;
  const loudFlags = features.map(feature => isFeatureLoud(feature, changedSet));
  const hasAnyLoud = loudFlags.some(Boolean);

  const attention = new Map<string, FeatureAttention>();
  features.forEach((feature, index) => {
    if (loudFlags[index]) {
      attention.set(feature.id, "loud");
    } else {
      attention.set(feature.id, hasAnyLoud ? "quiet" : "normal");
    }
  });
  return attention;
}
