import { describe, expect, test } from "bun:test";
import type { BoardView, FeatureView, Profile, SampleView } from "@ygg/protocol";
import {
  BOARD_CONFLICT_NOTICE,
  BOARD_LAYER_LEGEND,
  BOARD_REFETCH_DEBOUNCE_MS,
  BOARD_STATUS_LEGEND,
  applyOptimisticFeatureMove,
  buildAskAgentPrompt,
  classifyBoardAttention,
  createDebouncedBoardRefetcher,
  decideBoardRefetch,
  deriveActivePulseInfo,
  deriveBoardBreadcrumbs,
  deriveBoardCounts,
  deriveBoardGrid,
  deriveBoardSelection,
  deriveBoardZoomDirection,
  deriveConfirmAllTargets,
  deriveDraftEligibleProfiles,
  deriveDragDropExpansionSlots,
  deriveRunTestsButtonState,
  deriveSampleCounts,
  deriveUnconfirmedFeatureIds,
  filterCommitsByPaths,
  filterCommitsForFeature,
  findDraftSession,
  formatDurationMs,
  formatLastRunFailure,
  getLayerStyle,
  getSampleStatusStyle,
  initialBoardNav,
  parseBoardTestRunResponse,
  parseBoardViewPayload,
  parseBoardWsMessage,
  parseConflictBoardPayload,
  pathMatchesPrefix,
  reduceBoardNav,
  resolveAskAgentSessionId,
  resolveOptimisticMove,
  shouldRefetchBoardOnWsMessage,
  type WebBoardView,
} from "./board.js";
import type { AgentCatalogEntry } from "./catalog.js";

function makeSample(overrides: Partial<SampleView> = {}): SampleView {
  return {
    id: "sample-1",
    text: "Rejects unauthorized request",
    layer: "fact",
    status: "passed_unfalsified",
    reasons: [],
    ...overrides,
  };
}

function makeFeature(overrides: Partial<FeatureView> = {}): FeatureView {
  return {
    id: "feat-1",
    title: "Auth",
    summary: "Bearer token and Origin validation",
    slot: { row: 0, col: 0 },
    confirmed: true,
    paths: ["apps/server/src/http/auth.ts"],
    behaviours: [
      { id: "beh-1", text: "Reject missing token with 401", layer: "fact" },
    ],
    samples: [makeSample()],
    status: "passed_unfalsified",
    changedSinceSeen: false,
    active: false,
    ...overrides,
  };
}

function makeBoard(overrides: Partial<BoardView> = {}): BoardView {
  return {
    head: "abcdef1234567890",
    boardRev: 3,
    features: [],
    unlinked: { files: [], commits: [] },
    coverageGap: { count: 0, paths: [] },
    sinceLastSeen: null,
    ...overrides,
  };
}

describe("deriveBoardGrid", () => {
  test("places out-of-order features into their exact slots and fills all gaps with empty cells", () => {
    const featBottomRight = makeFeature({ id: "f-br", title: "Board UI", slot: { row: 2, col: 2 } });
    const featTopMid = makeFeature({ id: "f-tm", title: "Sessions", slot: { row: 0, col: 1 } });
    const featMidLeft = makeFeature({ id: "f-ml", title: "Store", slot: { row: 1, col: 0 } });

    // Intentionally listed out of row/col order
    const layout = deriveBoardGrid([featBottomRight, featTopMid, featMidLeft]);

    expect(layout.rows).toBe(3);
    expect(layout.cols).toBe(3);
    expect(layout.overflow).toEqual([]);
    expect(layout.cells).toHaveLength(9);

    const cellMatrix = layout.cells.map(cell =>
      cell.kind === "feature"
        ? `${cell.row},${cell.col}:${cell.feature.id}`
        : `${cell.row},${cell.col}:empty`,
    );

    expect(cellMatrix).toEqual([
      "0,0:empty",
      "0,1:f-tm",
      "0,2:empty",
      "1,0:f-ml",
      "1,1:empty",
      "1,2:empty",
      "2,0:empty",
      "2,1:empty",
      "2,2:f-br",
    ]);
  });

  test("preserves leading empty rows and cols when features start beyond (0,0)", () => {
    const feat = makeFeature({ id: "f-offset", slot: { row: 1, col: 2 } });
    const layout = deriveBoardGrid([feat]);

    expect(layout.rows).toBe(2);
    expect(layout.cols).toBe(3);
    expect(layout.cells.filter(c => c.kind === "empty")).toHaveLength(5);
    const placed = layout.cells.find(c => c.kind === "feature");
    expect(placed).toMatchObject({ kind: "feature", row: 1, col: 2, feature: feat });
  });

  test("returns empty grid when no features exist and captures slot collisions in overflow", () => {
    expect(deriveBoardGrid([])).toEqual({
      rows: 0,
      cols: 0,
      minRow: 0,
      minCol: 0,
      cells: [],
      overflow: [],
    });

    const first = makeFeature({ id: "f1", slot: { row: 0, col: 0 } });
    const second = makeFeature({ id: "f2", slot: { row: 0, col: 0 } });
    const layout = deriveBoardGrid([first, second]);
    expect(layout.cells).toHaveLength(1);
    expect(layout.cells[0]).toMatchObject({ kind: "feature", feature: first });
    expect(layout.overflow).toEqual([second]);
  });
});

describe("deriveBoardCounts & deriveSampleCounts", () => {
  test("counts features by status, changed, active, unconfirmed, and aggregates sample statuses", () => {
    const board = makeBoard({
      features: [
        makeFeature({
          id: "f1",
          status: "failed",
          changedSinceSeen: true,
          active: true,
          confirmed: true,
          samples: [
            makeSample({ id: "s1", status: "failed" }),
            makeSample({ id: "s2", status: "passed_unfalsified" }),
          ],
        }),
        makeFeature({
          id: "f2",
          status: "stale",
          changedSinceSeen: false,
          active: false,
          confirmed: false,
          samples: [
            makeSample({ id: "s3", status: "stale" }),
            makeSample({ id: "s4", status: "untested" }),
          ],
        }),
        makeFeature({
          id: "f3",
          status: "untested",
          changedSinceSeen: false,
          active: false,
          confirmed: false,
          samples: [],
        }),
        makeFeature({
          id: "f4",
          status: "passed_unfalsified",
          changedSinceSeen: true,
          active: false,
          confirmed: true,
          samples: [makeSample({ id: "s5", status: "passed_unfalsified" })],
        }),
      ],
      sinceLastSeen: {
        commits: [],
        changedFeatureIds: ["f1", "f2"],
      },
    });

    const counts = deriveBoardCounts(board);
    expect(counts.total).toBe(4);
    expect(counts.failed).toBe(1);
    expect(counts.stale).toBe(1);
    expect(counts.untested).toBe(1);
    expect(counts.passed_unfalsified).toBe(1);
    // f1 (flag + list), f2 (in changedFeatureIds), f4 (flag) => 3 unique changed features
    expect(counts.changed).toBe(3);
    expect(counts.active).toBe(1);
    expect(counts.unconfirmed).toBe(2);
    expect(counts.samples).toEqual({
      total: 5,
      failed: 1,
      passed_unfalsified: 2,
      stale: 1,
      untested: 1,
    });

    expect(deriveSampleCounts(board.features[0]!.samples)).toEqual({
      total: 2,
      failed: 1,
      passed_unfalsified: 1,
      stale: 0,
      untested: 0,
    });
  });
});

describe("status and layer style mapping", () => {
  test("maps passed_unfalsified to dashed green (never solid) and other statuses to their required tokens", () => {
    const passed = getSampleStatusStyle("passed_unfalsified");
    expect(passed.colorToken).toBe("green");
    expect(passed.borderStyle).toBe("dashed");
    expect(passed.borderStyle).not.toBe("solid");

    expect(getSampleStatusStyle("failed")).toMatchObject({
      colorToken: "red",
      borderStyle: "solid",
    });
    expect(getSampleStatusStyle("stale")).toMatchObject({
      colorToken: "yellow",
      borderStyle: "solid",
    });
    expect(getSampleStatusStyle("untested")).toMatchObject({
      colorToken: "orange",
      borderStyle: "solid",
    });

    expect(BOARD_STATUS_LEGEND.map(item => item.status)).toEqual([
      "failed",
      "passed_unfalsified",
      "stale",
      "untested",
    ]);
  });

  test("maps layer styles to fact=solid, inference=dotted, hypothesis=dashed, verdict=highlighted", () => {
    expect(getLayerStyle("fact")).toMatchObject({ borderStyle: "solid", highlighted: false });
    expect(getLayerStyle("inference")).toMatchObject({ borderStyle: "dotted", highlighted: false });
    expect(getLayerStyle("hypothesis")).toMatchObject({ borderStyle: "dashed", highlighted: false });
    expect(getLayerStyle("verdict")).toMatchObject({ highlighted: true });
    expect(BOARD_LAYER_LEGEND.map(item => item.layer)).toEqual([
      "fact",
      "inference",
      "hypothesis",
      "verdict",
    ]);
  });
});

describe("navigation state machine L0 -> L1 -> L2 and Escape", () => {
  const sampleA = makeSample({ id: "s-a", text: "Validates token" });
  const sampleB = makeSample({ id: "s-b", text: "Rejects foreign Origin" });
  const feature = makeFeature({
    id: "f-auth",
    title: "Authentication",
    samples: [sampleA, sampleB],
  });
  const board = makeBoard({ features: [feature] });

  test("transitions L0 -> L1 -> L2 and steps back up on Escape", () => {
    let nav = initialBoardNav;
    expect(nav).toEqual({ level: "L0" });
    expect(deriveBoardBreadcrumbs(nav, board)).toEqual([
      { level: "L0", label: "Board", active: true },
    ]);

    nav = reduceBoardNav(nav, { type: "select_feature", featureId: "f-auth" });
    expect(nav).toEqual({ level: "L1", featureId: "f-auth" });
    expect(deriveBoardBreadcrumbs(nav, board)).toEqual([
      { level: "L0", label: "Board", active: false },
      { level: "L1", label: "Authentication", active: true },
    ]);

    nav = reduceBoardNav(nav, {
      type: "select_sample",
      featureId: "f-auth",
      sampleId: "s-b",
    });
    expect(nav).toEqual({ level: "L2", featureId: "f-auth", sampleId: "s-b" });
    expect(deriveBoardSelection(nav, board)).toEqual({
      level: "L2",
      feature,
      sample: sampleB,
    });
    expect(deriveBoardBreadcrumbs(nav, board)).toEqual([
      { level: "L0", label: "Board", active: false },
      { level: "L1", label: "Authentication", active: false },
      { level: "L2", label: "Rejects foreign Origin", active: true },
    ]);

    // Escape from L2 -> L1
    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L1", featureId: "f-auth" });

    // Escape from L1 -> L0
    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L0" });

    // Escape at L0 stays at L0
    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L0" });
  });

  test("reconciles selection when board updates remove a sample or feature", () => {
    const atL2 = reduceBoardNav(initialBoardNav, {
      type: "select_sample",
      featureId: "f-auth",
      sampleId: "s-b",
    });

    // Sample removed -> drops back to L1
    const withoutSampleB = makeBoard({
      features: [makeFeature({ id: "f-auth", samples: [sampleA] })],
    });
    expect(reduceBoardNav(atL2, { type: "reconcile", board: withoutSampleB })).toEqual({
      level: "L1",
      featureId: "f-auth",
    });

    // Feature removed -> drops back to L0
    expect(reduceBoardNav(atL2, { type: "reconcile", board: makeBoard({ features: [] }) })).toEqual(
      { level: "L0" },
    );

    // Go back directly via breadcrumb actions
    expect(reduceBoardNav(atL2, { type: "go_to_feature" })).toEqual({
      level: "L1",
      featureId: "f-auth",
    });
    expect(reduceBoardNav(atL2, { type: "go_to_board" })).toEqual({ level: "L0" });
  });
});

describe("commit-to-feature filtering by path prefix", () => {
  test("matches files under feature paths without false-positive sibling prefix matches", () => {
    expect(pathMatchesPrefix("apps/web/src/App.tsx", "apps/web")).toBe(true);
    expect(pathMatchesPrefix("apps/web/src/App.tsx", "./apps/web/")).toBe(true);
    expect(pathMatchesPrefix("apps/web/src/App.tsx", "apps/web/**")).toBe(true);
    expect(pathMatchesPrefix("apps/web/src/App.tsx", "apps/web/src/App.tsx")).toBe(true);
    expect(pathMatchesPrefix("apps/website/index.html", "apps/web")).toBe(false);
    expect(pathMatchesPrefix("apps/web/src/App.tsx", "")).toBe(false);

    const commits = [
      {
        sha: "1111111aaaaaaa",
        subject: "Add board grid",
        files: ["apps/web/src/views/BoardView.tsx", "README.md"],
      },
      {
        sha: "2222222bbbbbbb",
        subject: "Update marketing website",
        files: ["apps/website/index.html"],
      },
      {
        sha: "3333333ccccccc",
        subject: "Touch protocol board schema",
        files: ["packages/protocol/src/board.ts"],
      },
    ];

    const feature = makeFeature({
      paths: ["apps/web/", "packages/protocol/src/board.ts"],
    });
    const board = makeBoard({
      sinceLastSeen: { commits, changedFeatureIds: [feature.id] },
    });

    const matched = filterCommitsForFeature(board, feature);
    expect(matched.map(c => c.sha)).toEqual(["1111111aaaaaaa", "3333333ccccccc"]);
    expect(matched[0]?.matchedFiles).toEqual(["apps/web/src/views/BoardView.tsx"]);
    expect(matched[1]?.matchedFiles).toEqual(["packages/protocol/src/board.ts"]);

    expect(filterCommitsForFeature(makeBoard({ sinceLastSeen: null }), feature)).toEqual([]);
    expect(filterCommitsByPaths(commits, [])).toEqual([]);
  });
});

describe("buildAskAgentPrompt & resolveAskAgentSessionId", () => {
  test("formats prompt with @<feature title> @<sample text>, newline, test file and test name", () => {
    const feature = makeFeature({ title: "Session Grid" });
    const sample = makeSample({
      text: "Folds streaming chunks by messageId",
      test: {
        file: "apps/web/src/state/workspace.test.ts",
        name: "chunk folding by messageId > folds chunks with one messageId",
      },
    });

    const prompt = buildAskAgentPrompt(feature, sample);
    expect(prompt.startsWith("@Session Grid @Folds streaming chunks by messageId\n")).toBe(true);
    expect(prompt).toContain("apps/web/src/state/workspace.test.ts");
    expect(prompt).toContain("chunk folding by messageId > folds chunks with one messageId");
  });

  test("falls back to test result identity when sample.test is omitted", () => {
    const prompt = buildAskAgentPrompt(
      { title: "Auth" },
      makeSample({
        text: "Blocks bad origin",
        test: undefined,
        result: {
          file: "apps/server/test/http.test.ts",
          name: "rejects bad Origin",
          status: "failed",
          message: "expected 403",
        },
      }),
    );

    expect(prompt).toContain("@Auth @Blocks bad origin\n");
    expect(prompt).toContain("apps/server/test/http.test.ts");
    expect(prompt).toContain("rejects bad Origin");
  });

  test("selects focused open session, falls back to first open session, or returns null", () => {
    const sessions = [
      { id: "s-closed", status: "closed" as const },
      { id: "s-idle", status: "idle" as const },
      { id: "s-running", status: "running" as const },
    ];

    expect(resolveAskAgentSessionId(sessions, "s-running")).toBe("s-running");
    expect(resolveAskAgentSessionId(sessions, "s-closed")).toBe("s-idle");
    expect(resolveAskAgentSessionId(sessions, null)).toBe("s-idle");
    expect(resolveAskAgentSessionId([{ id: "s-closed", status: "closed" }], "s-closed")).toBeNull();
  });
});


describe("draft-eligible profiles", () => {
  test("offers only profiles whose backing agent is available and excludes unavailable or missing agents", () => {
    const agents: AgentCatalogEntry[] = [
      { id: "claude", name: "Claude Code", available: true },
      { id: "codex", name: "Codex", available: false, reason: "npx not found" },
      { id: "antigravity", name: "Antigravity (Gemini)", available: true },
    ];
    const profiles: Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
      { id: "custom:agy", name: "Antigravity · pro", agentId: "antigravity", model: "gemini-2.5-pro", env: [] },
      { id: "orphan:kimi", name: "Kimi · custom", agentId: "kimi", env: [] },
    ];

    const eligible = deriveDraftEligibleProfiles(profiles, agents);
    expect(eligible.map(choice => choice.profile.id)).toEqual([
      "default:claude",
      "custom:agy",
    ]);
    expect(eligible.every(choice => choice.available)).toBe(true);
    expect(eligible.map(choice => choice.agentName)).toEqual([
      "Claude Code",
      "Antigravity (Gemini)",
    ]);

    // Empty agent registry yields no draft-eligible profiles
    expect(deriveDraftEligibleProfiles(profiles, [])).toEqual([]);
  });

  test("finds tracked draft session first and falls back to newest active 'Draft board' session", () => {
    const sessions = [
      {
        session: { id: "s-old", createdAt: "2026-11-22T09:00:00.000Z" },
        title: "Draft board",
        status: "running" as const,
      },
      {
        session: { id: "s-new", createdAt: "2026-11-22T10:00:00.000Z" },
        title: "Draft board",
        status: "running" as const,
      },
      {
        session: { id: "s-tracked", createdAt: "2026-11-22T08:00:00.000Z" },
        title: "Draft board",
        status: "idle" as const,
      },
    ];

    expect(findDraftSession(sessions, "s-tracked")?.session.id).toBe("s-tracked");
    expect(findDraftSession(sessions, null)?.session.id).toBe("s-new");
    expect(
      findDraftSession(
        [{ session: { id: "s-chat", createdAt: "2026-11-22T10:00:00.000Z" }, title: "Fix bug", status: "running" as const }],
        null,
      ),
    ).toBeNull();
  });
});

describe("confirm-all draft targets", () => {
  test("targets exactly the unconfirmed features and excludes confirmed ones", () => {
    const board = makeBoard({
      features: [
        makeFeature({ id: "f-confirmed-1", confirmed: true }),
        makeFeature({ id: "f-draft-1", confirmed: false }),
        makeFeature({ id: "f-confirmed-2", confirmed: true }),
        makeFeature({ id: "f-draft-2", confirmed: false }),
      ],
    });

    expect(deriveConfirmAllTargets(board.features).map(f => f.id)).toEqual([
      "f-draft-1",
      "f-draft-2",
    ]);
    expect(deriveUnconfirmedFeatureIds(board)).toEqual(["f-draft-1", "f-draft-2"]);

    const allConfirmed = makeBoard({
      features: [
        makeFeature({ id: "f1", confirmed: true }),
        makeFeature({ id: "f2", confirmed: true }),
      ],
    });
    expect(deriveUnconfirmedFeatureIds(allConfirmed)).toEqual([]);
  });
});

describe("optimistic feature move / swap and 409 rollback", () => {
  test("moving to an occupied slot swaps slots optimistically and rolls back on 409", () => {
    const featA = makeFeature({ id: "f-a", title: "Auth", slot: { row: 0, col: 0 } });
    const featB = makeFeature({ id: "f-b", title: "Sessions", slot: { row: 0, col: 1 } });
    const featC = makeFeature({ id: "f-c", title: "Board", slot: { row: 1, col: 0 } });
    const initialBoard: WebBoardView = makeBoard({
      boardRev: 5,
      features: [featA, featB, featC],
    });

    // Optimistic swap: move f-a onto f-b's occupied slot (0, 1)
    const move = applyOptimisticFeatureMove(initialBoard, "f-a", { row: 0, col: 1 });
    expect(move.moved).toBe(true);
    expect(move.swappedWithFeatureId).toBe("f-b");
    expect(move.board.features.find(f => f.id === "f-a")?.slot).toEqual({ row: 0, col: 1 });
    expect(move.board.features.find(f => f.id === "f-b")?.slot).toEqual({ row: 0, col: 0 });
    expect(move.board.features.find(f => f.id === "f-c")?.slot).toEqual({ row: 1, col: 0 });
    // Previous board was not mutated
    expect(initialBoard.features.find(f => f.id === "f-a")?.slot).toEqual({ row: 0, col: 0 });
    expect(initialBoard.features.find(f => f.id === "f-b")?.slot).toEqual({ row: 0, col: 1 });

    // On 409 with server's current BoardView: rolls back to server board and surfaces conflict notice
    const serverBoard: WebBoardView = makeBoard({
      boardRev: 6,
      features: [featA, featB, featC],
    });
    const conflictWithServer = resolveOptimisticMove(move.previousBoard, move.board, {
      status: "conflict",
      board: serverBoard,
    });
    expect(conflictWithServer.rolledBack).toBe(true);
    expect(conflictWithServer.notice).toBe(BOARD_CONFLICT_NOTICE);
    expect(conflictWithServer.error).toBeNull();
    expect(conflictWithServer.board).toBe(serverBoard);
    expect(conflictWithServer.board.features.find(f => f.id === "f-a")?.slot).toEqual({ row: 0, col: 0 });
    expect(conflictWithServer.board.features.find(f => f.id === "f-b")?.slot).toEqual({ row: 0, col: 1 });

    // On 409 without a returned BoardView: falls back to previousBoard
    const conflictWithoutServer = resolveOptimisticMove(move.previousBoard, move.board, {
      status: "conflict",
      board: null,
    });
    expect(conflictWithoutServer.rolledBack).toBe(true);
    expect(conflictWithoutServer.board).toBe(initialBoard);
    expect(conflictWithoutServer.notice).toBe(BOARD_CONFLICT_NOTICE);

    // On network/server error: rolls back to previousBoard with error message
    const failedMove = resolveOptimisticMove(move.previousBoard, move.board, {
      status: "error",
      message: "Network offline",
    });
    expect(failedMove.rolledBack).toBe(true);
    expect(failedMove.board).toBe(initialBoard);
    expect(failedMove.error).toBe("Network offline");
  });

  test("moving to an empty slot relocates without shifting others and ignores same-slot moves", () => {
    const featA = makeFeature({ id: "f-a", slot: { row: 0, col: 0 } });
    const featB = makeFeature({ id: "f-b", slot: { row: 0, col: 1 } });
    const board: WebBoardView = makeBoard({ features: [featA, featB] });

    const toEmpty = applyOptimisticFeatureMove(board, "f-a", { row: 1, col: 2 });
    expect(toEmpty.moved).toBe(true);
    expect(toEmpty.swappedWithFeatureId).toBeNull();
    expect(toEmpty.board.features.find(f => f.id === "f-a")?.slot).toEqual({ row: 1, col: 2 });
    expect(toEmpty.board.features.find(f => f.id === "f-b")?.slot).toEqual({ row: 0, col: 1 });

    const sameSlot = applyOptimisticFeatureMove(board, "f-a", { row: 0, col: 0 });
    expect(sameSlot.moved).toBe(false);

    const grid = deriveBoardGrid(board.features);
    expect(deriveDragDropExpansionSlots(grid)).toEqual([
      { row: 1, col: 0 },
      { row: 1, col: 1 },
    ]);
  });
});

describe("selection preservation across board refetch", () => {
  test("preserves L1 and L2 selection when feature/sample still exists and falls back to L0 when removed", () => {
    const sample1 = makeSample({ id: "s-1", text: "Validates token" });
    const sample2 = makeSample({ id: "s-2", text: "Rejects missing token" });
    const featAuth = makeFeature({ id: "f-auth", title: "Auth", samples: [sample1, sample2] });
    const featBoard = makeFeature({ id: "f-board", title: "Board", slot: { row: 0, col: 1 } });

    const refetchedWithFeature = makeBoard({
      boardRev: 10,
      features: [
        { ...featAuth, title: "Auth (updated)", confirmed: true },
        featBoard,
      ],
    });

    // L1 preserved when feature still exists after refetch
    const l1 = reduceBoardNav(initialBoardNav, { type: "select_feature", featureId: "f-auth" });
    expect(reduceBoardNav(l1, { type: "reconcile", board: refetchedWithFeature })).toEqual({
      level: "L1",
      featureId: "f-auth",
    });

    // L2 preserved when both feature and sample still exist after refetch
    const l2 = reduceBoardNav(l1, {
      type: "select_sample",
      featureId: "f-auth",
      sampleId: "s-2",
    });
    expect(reduceBoardNav(l2, { type: "reconcile", board: refetchedWithFeature })).toEqual({
      level: "L2",
      featureId: "f-auth",
      sampleId: "s-2",
    });

    // L1 falls back to L0 when selected feature is removed in refetch
    const refetchedWithoutAuth = makeBoard({
      boardRev: 11,
      features: [featBoard],
    });
    expect(reduceBoardNav(l1, { type: "reconcile", board: refetchedWithoutAuth })).toEqual({
      level: "L0",
    });
    expect(reduceBoardNav(l2, { type: "reconcile", board: refetchedWithoutAuth })).toEqual({
      level: "L0",
    });
  });
});

describe("attention classification (board-vision principle 8)", () => {
  test("marks changed, failed, and active features loud and others quiet only when something is loud", () => {
    const calmFeatures = [
      makeFeature({ id: "f1", status: "passed_unfalsified", changedSinceSeen: false, active: false }),
      makeFeature({ id: "f2", status: "stale", changedSinceSeen: false, active: false }),
      makeFeature({ id: "f3", status: "untested", changedSinceSeen: false, active: false }),
    ];

    // When nothing is changed, failed, or active, every card stays normal (none dimmed/quiet)
    const calmAttention = classifyBoardAttention(calmFeatures);
    expect(Object.fromEntries(calmAttention)).toEqual({
      f1: "normal",
      f2: "normal",
      f3: "normal",
    });

    // When changed, failed, or active features exist, they are loud and stable ones become quiet
    const mixedFeatures = [
      makeFeature({ id: "f-stable", status: "passed_unfalsified", changedSinceSeen: false, active: false }),
      makeFeature({ id: "f-stale-stable", status: "stale", changedSinceSeen: false, active: false }),
      makeFeature({ id: "f-failed", status: "failed", changedSinceSeen: false, active: false }),
      makeFeature({ id: "f-changed", status: "passed_unfalsified", changedSinceSeen: true, active: false }),
      makeFeature({ id: "f-active", status: "untested", changedSinceSeen: false, active: true }),
      makeFeature({ id: "f-changed-by-list", status: "passed_unfalsified", changedSinceSeen: false, active: false }),
    ];

    const mixedAttention = classifyBoardAttention(mixedFeatures, ["f-changed-by-list"]);
    expect(Object.fromEntries(mixedAttention)).toEqual({
      "f-stable": "quiet",
      "f-stale-stable": "quiet",
      "f-failed": "loud",
      "f-changed": "loud",
      "f-active": "loud",
      "f-changed-by-list": "loud",
    });
  });
});

describe("WS board message parsing and debounced refetch decision", () => {
  test("ignores board WS messages for other projects and schedules debounced refetch only for current project", () => {
    const rawCurrent = { type: "board", projectId: "proj-1", rev: 7 };
    const rawOther = { type: "board", projectId: "proj-2", rev: 12 };

    const msgCurrent = parseBoardWsMessage(rawCurrent);
    const msgOther = parseBoardWsMessage(rawOther);
    expect(msgCurrent).toEqual({ type: "board", projectId: "proj-1", rev: 7 });
    expect(msgOther).toEqual({ type: "board", projectId: "proj-2", rev: 12 });
    expect(parseBoardWsMessage({ type: "run", projectId: "proj-1", rev: 1 })).toBeNull();
    expect(parseBoardWsMessage({ type: "board", projectId: "", rev: 1 })).toBeNull();

    // Another project does NOT trigger refetch
    expect(shouldRefetchBoardOnWsMessage(msgOther!, "proj-1")).toBe(false);
    expect(decideBoardRefetch(msgOther!, "proj-1")).toEqual({ action: "ignore" });
    expect(decideBoardRefetch(msgCurrent!, null)).toEqual({ action: "ignore" });

    // Current project schedules a ~300ms debounced refetch
    expect(decideBoardRefetch(msgCurrent!, "proj-1")).toEqual({
      action: "schedule",
      projectId: "proj-1",
      rev: 7,
      delayMs: BOARD_REFETCH_DEBOUNCE_MS,
    });

    // Debouncer coalesces rapid messages for current project and ignores foreign projects
    let nextHandle = 1;
    const scheduled = new Map<number, { cb: () => void; ms: number }>();
    const refetched: string[] = [];

    const refetcher = createDebouncedBoardRefetcher<number>(
      projectId => refetched.push(projectId),
      300,
      {
        schedule: (cb, ms) => {
          const handle = nextHandle++;
          scheduled.set(handle, { cb, ms });
          return handle;
        },
        cancel: handle => {
          scheduled.delete(handle);
        },
      },
    );

    expect(refetcher.onWsMessage(msgOther!, "proj-1")).toBe(false);
    expect(scheduled.size).toBe(0);

    expect(refetcher.onWsMessage({ type: "board", projectId: "proj-1", rev: 7 }, "proj-1")).toBe(true);
    expect(refetcher.onWsMessage({ type: "board", projectId: "proj-1", rev: 8 }, "proj-1")).toBe(true);
    // Coalesced into a single pending timer
    expect(scheduled.size).toBe(1);
    const pending = [...scheduled.values()][0]!;
    expect(pending.ms).toBe(300);

    pending.cb();
    expect(refetched).toEqual(["proj-1"]);
  });
});

describe("defensive M3 payload parsing, construction pulse, and zoom direction", () => {
  test("preserves optional activeBy on FeatureView and derives construction pulse labels", () => {
    const rawBoard = {
      ...makeBoard({
        features: [
          makeFeature({ id: "f-active", active: true }),
          makeFeature({ id: "f-idle", active: false }),
        ],
      }),
      features: [
        {
          ...makeFeature({ id: "f-active", active: true }),
          activeBy: [
            { sessionId: "sess-1", title: "Draft board" },
            { sessionId: "sess-2", title: "Fix auth tests" },
          ],
        },
        makeFeature({ id: "f-idle", active: false }),
      ],
    };

    const parsed = parseBoardViewPayload(rawBoard);
    expect(parsed).not.toBeNull();
    expect(parsed!.features[0]?.activeBy).toEqual([
      { sessionId: "sess-1", title: "Draft board" },
      { sessionId: "sess-2", title: "Fix auth tests" },
    ]);

    // 409 conflict parser accepts both direct BoardView and { board } wrapper
    expect(parseConflictBoardPayload(rawBoard)?.boardRev).toBe(3);
    expect(parseConflictBoardPayload({ board: rawBoard })?.boardRev).toBe(3);

    const singlePulse = deriveActivePulseInfo({
      active: true,
      activeBy: [{ sessionId: "sess-1", title: "Refactor auth" }],
    });
    expect(singlePulse).toEqual({
      active: true,
      sessions: [{ sessionId: "sess-1", title: "Refactor auth" }],
      primarySession: { sessionId: "sess-1", title: "Refactor auth" },
      label: "being changed by Refactor auth",
    });

    const multiPulse = deriveActivePulseInfo(parsed!.features[0]!);
    expect(multiPulse?.label).toBe("being changed by Draft board (+1 more)");
    expect(multiPulse?.primarySession?.sessionId).toBe("sess-1");

    expect(deriveActivePulseInfo({ active: true })?.label).toBe("being changed");
    expect(deriveActivePulseInfo({ active: false, activeBy: [{ sessionId: "s", title: "t" }] })).toBeNull();
  });

  test("derives zoom directions for L0 <-> L1 <-> L2 and lateral switches", () => {
    const l0 = initialBoardNav;
    const l1a = { level: "L1" as const, featureId: "f-a" };
    const l1b = { level: "L1" as const, featureId: "f-b" };
    const l2a = { level: "L2" as const, featureId: "f-a", sampleId: "s-1" };

    expect(deriveBoardZoomDirection(l0, l1a)).toBe("in");
    expect(deriveBoardZoomDirection(l1a, l2a)).toBe("in");
    expect(deriveBoardZoomDirection(l2a, l1a)).toBe("out");
    expect(deriveBoardZoomDirection(l1a, l0)).toBe("out");
    expect(deriveBoardZoomDirection(l1a, l1b)).toBe("lateral");
    expect(deriveBoardZoomDirection(l1a, l1a)).toBe("none");
  });
});

describe("formatDurationMs", () => {
  test("formats sub-millisecond, millisecond, second, minute, and invalid durations cleanly without float noise", () => {
    expect(formatDurationMs(6.936999999999999)).toBe("6.9 ms");
    expect(formatDurationMs(0)).toBe("0 ms");
    expect(formatDurationMs(0.03)).toBe("< 0.1 ms");
    expect(formatDurationMs(0.42)).toBe("0.4 ms");
    expect(formatDurationMs(10)).toBe("10 ms");
    expect(formatDurationMs(245.67)).toBe("246 ms");
    expect(formatDurationMs(999.6)).toBe("1 s");
    expect(formatDurationMs(1234)).toBe("1.2 s");
    expect(formatDurationMs(1200)).toBe("1.2 s");
    expect(formatDurationMs(59960)).toBe("1m");
    expect(formatDurationMs(75000)).toBe("1m 15s");
    expect(formatDurationMs(120000)).toBe("2m");
    expect(formatDurationMs(-1)).toBe("—");
    expect(formatDurationMs(Number.NaN)).toBe("—");
    expect(formatDurationMs(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("failed test run visibility and async test-run state", () => {
  test("formatLastRunFailure formats non-zero exit codes, timeouts, and missing-report errors cleanly", () => {
    expect(formatLastRunFailure(undefined)).toBeNull();
    expect(formatLastRunFailure(null)).toBeNull();
    expect(formatLastRunFailure({ exitCode: 0, resultCount: 12 })).toBeNull();
    expect(formatLastRunFailure({ exitCode: 1, resultCount: 6 })).toBe(
      "Last run failed (exit 1, 6 results) — check the test command or install dependencies",
    );
    expect(formatLastRunFailure({ exitCode: 1, resultCount: 1 })).toBe(
      "Last run failed (exit 1, 1 result) — check the test command or install dependencies",
    );
    expect(formatLastRunFailure({ exitCode: 2, resultCount: 0 })).toBe(
      "Last run failed (exit 2, 0 results) — check the test command or install dependencies",
    );
    expect(formatLastRunFailure({ exitCode: null, timedOut: true, timeoutSec: 900, resultCount: 0 })).toBe(
      "Last run timed out after 900 s",
    );
    expect(formatLastRunFailure({ exitCode: null, timedOut: true, timeoutSec: 120, resultCount: 5 })).toBe(
      "Last run timed out after 120 s (5 results recorded)",
    );
    expect(formatLastRunFailure({ exitCode: null, timedOut: true, timeoutSec: 30, resultCount: 1 })).toBe(
      "Last run timed out after 30 s (1 result recorded)",
    );
    expect(formatLastRunFailure({ exitCode: null, timedOut: true, resultCount: 0 })).toBe(
      "Last run timed out",
    );
    expect(
      formatLastRunFailure({ exitCode: 0, resultCount: 0, error: "Board test command did not write a new JUnit report" }),
    ).toBe("Last run failed (Board test command did not write a new JUnit report)");
    expect(formatLastRunFailure({ exitCode: null, resultCount: 0 })).toBe(
      "Last run did not finish (0 results) — check the test command or install dependencies",
    );
  });

  test("deriveRunTestsButtonState shows 'Running tests…' and disables button while runningRun is set", () => {
    const idleBoard = makeBoard();
    const runningBoard = makeBoard({
      runningRun: { id: "run-99", startedAt: "2026-11-22T20:05:00.000Z" },
    });

    expect(deriveRunTestsButtonState(idleBoard, null)).toEqual({
      label: "Run tests",
      disabled: false,
      running: false,
    });
    expect(deriveRunTestsButtonState(runningBoard, null)).toEqual({
      label: "Running tests…",
      disabled: true,
      running: true,
    });
    expect(deriveRunTestsButtonState(idleBoard, "test-run")).toEqual({
      label: "Running tests…",
      disabled: true,
      running: true,
    });
    expect(deriveRunTestsButtonState(idleBoard, "seen")).toEqual({
      label: "Run tests",
      disabled: true,
      running: false,
    });
    expect(deriveRunTestsButtonState(null, null)).toEqual({
      label: "Run tests",
      disabled: false,
      running: false,
    });
  });

  test("parseBoardViewPayload preserves runningRun and timed-out lastRun, and parseBoardTestRunResponse parses 202/409 runId", () => {
    const raw = makeBoard({
      runningRun: {
        id: "run-active",
        startedAt: "2026-11-22T20:10:00.000Z",
      },
      lastRun: {
        id: "run-42",
        commit: "abcdef1234567890",
        startedAt: "2026-11-22T20:00:00.000Z",
        exitCode: null,
        timedOut: true,
        timeoutSec: 900,
        resultCount: 6,
      },
    });
    const parsed = parseBoardViewPayload(raw);
    expect(parsed?.runningRun).toEqual({
      id: "run-active",
      startedAt: "2026-11-22T20:10:00.000Z",
    });
    expect(parsed?.lastRun).toEqual({
      id: "run-42",
      commit: "abcdef1234567890",
      startedAt: "2026-11-22T20:00:00.000Z",
      exitCode: null,
      timedOut: true,
      timeoutSec: 900,
      resultCount: 6,
    });
    expect(formatLastRunFailure(parsed?.lastRun)).toBe(
      "Last run timed out after 900 s (6 results recorded)",
    );

    expect(parseBoardTestRunResponse({ runId: "run-active" })).toEqual({ runId: "run-active" });
    expect(parseBoardTestRunResponse({ runId: "" })).toBeNull();
    expect(parseBoardTestRunResponse({})).toBeNull();
  });
});
