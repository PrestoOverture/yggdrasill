import { describe, expect, test } from "bun:test";
import type { BoardView, FeatureView, SampleView } from "@ygg/protocol";
import {
  BOARD_LAYER_LEGEND,
  BOARD_STATUS_LEGEND,
  buildAskAgentPrompt,
  deriveBoardBreadcrumbs,
  deriveBoardCounts,
  deriveBoardGrid,
  deriveBoardSelection,
  deriveSampleCounts,
  filterCommitsByPaths,
  filterCommitsForFeature,
  getLayerStyle,
  getSampleStatusStyle,
  initialBoardNav,
  pathMatchesPrefix,
  reduceBoardNav,
  resolveAskAgentSessionId,
} from "./board.js";

function makeSample(overrides: Partial<SampleView> = {}): SampleView {
  return {
    id: "sample-1",
    text: "Rejects unauthorized request",
    layer: "fact",
    status: "passed_unfalsified",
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
