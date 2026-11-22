import type {
  BoardView,
  FeatureView,
  Layer,
  SampleStatus,
  SampleView,
  SessionStatus,
} from "@ygg/protocol";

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

export type BoardGridCell =
  | { kind: "feature"; row: number; col: number; key: string; feature: FeatureView }
  | { kind: "empty"; row: number; col: number; key: string };

export type BoardGridLayout = {
  rows: number;
  cols: number;
  minRow: number;
  minCol: number;
  cells: readonly BoardGridCell[];
  overflow: readonly FeatureView[];
};

export function deriveBoardGrid(features: readonly FeatureView[]): BoardGridLayout {
  if (features.length === 0) {
    return { rows: 0, cols: 0, minRow: 0, minCol: 0, cells: [], overflow: [] };
  }

  let minRow = 0;
  let minCol = 0;
  let maxRow = 0;
  let maxCol = 0;

  const bySlot = new Map<string, FeatureView>();
  const overflow: FeatureView[] = [];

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

  const cells: BoardGridCell[] = [];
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
  feature: FeatureView | null;
  sample: SampleView | null;
};

export function deriveBoardSelection(
  nav: BoardNavState,
  board: BoardView | null,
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

export function formatShortSha(sha: string | undefined): string {
  if (!sha) return "—";
  return sha.slice(0, 7);
}
