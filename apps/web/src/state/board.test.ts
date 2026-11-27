import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  boardSampleSceneSchema,
  boardSceneSchema,
  type BoardIntent,
  type BoardSampleScene,
  type BoardScene,
  type Profile,
} from "@ygg/protocol";
import {
  BOARD_CONFLICT_NOTICE,
  BOARD_HEADER_HEIGHT_PX,
  BOARD_LEAF_GUTTER_X_PX,
  BOARD_MAP_CHROME_X_PX,
  BOARD_RAIL_WIDTH_PX,
  BOARD_REFETCH_DEBOUNCE_MS,
  buildAskAgentPromptFromScene,
  buildBoardHeaderViewModel,
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildCardViewModels,
  buildHudViewModel,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  buildMoveSlotOptions,
  buildTrunkViewModel,
  collectAllSceneIntents,
  collectRenderedControlIntents,
  computeBoardAreas,
  createDebouncedBoardRefetcher,
  decideBoardRefetch,
  deriveDraftEligibleProfiles,
  dispatchBoardIntent,
  findDraftSession,
  formatBoardTimestamp,
  formatDurationMs,
  formatSceneLastRunText,
  formatShortSha,
  getLayerVisual,
  getStatusVisual,
  initialBoardNav,
  layoutBoardScene,
  mergeBoardViewportMeasurement,
  parseBoardTestRunResponse,
  parseBoardWsMessage,
  readBoardViewportMeasurement,
  reduceBoardNav,
  resolveAskAgentSessionId,
  resolveBoardLayoutInput,
  resolveCardSalience,
  shouldRefetchBoardOnWsMessage,
  stepOutBoardNav,
  type BoardIntentApi,
  type BoardIntentContext,
  type BoardLens,
  type BoardLevel,
  type BoardNavState,
  type SceneStatusCode,
  type StatusVisual,
} from "./board.js";
import type { AgentCatalogEntry } from "./catalog.js";

const FIXTURE_NAMES = [
  "calm",
  "stale-reasons",
  "failed",
  "busy",
  "twelve",
  "tree",
] as const;

function loadGoldenScene(name: (typeof FIXTURE_NAMES)[number]): BoardScene {
  const fixturePath = resolve(
    import.meta.dir,
    "../../../../packages/protocol/fixtures/board-scene",
    name,
    "scene.json",
  );
  const raw = JSON.parse(readFileSync(fixturePath, "utf8")) as unknown;
  return boardSceneSchema.parse(raw);
}

const GOLDEN_SCENES = new Map(
  FIXTURE_NAMES.map(name => [name, loadGoldenScene(name)] as const),
);

function parseCssRules(cssText: string): Map<string, Map<string, string>> {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//gu, "");
  const rules = new Map<string, Map<string, string>>();

  const addDeclarations = (selectorGroup: string, body: string) => {
    const declarations = new Map<string, string>();
    for (const part of body.split(";")) {
      const colonIdx = part.indexOf(":");
      if (colonIdx === -1) continue;
      const prop = part.slice(0, colonIdx).trim().toLowerCase();
      const val = part.slice(colonIdx + 1).trim();
      if (prop && val) {
        declarations.set(prop, val);
      }
    }
    for (const rawSelector of selectorGroup.split(",")) {
      const selector = rawSelector.trim();
      if (!selector) continue;
      const existing = rules.get(selector) ?? new Map<string, string>();
      for (const [prop, val] of declarations) {
        existing.set(prop, val);
      }
      rules.set(selector, existing);
    }
  };

  let i = 0;
  while (i < withoutComments.length) {
    const openBrace = withoutComments.indexOf("{", i);
    if (openBrace === -1) break;
    const header = withoutComments.slice(i, openBrace).trim();
    let depth = 1;
    let j = openBrace + 1;
    while (j < withoutComments.length && depth > 0) {
      if (withoutComments[j] === "{") depth += 1;
      else if (withoutComments[j] === "}") depth -= 1;
      j += 1;
    }
    const body = withoutComments.slice(openBrace + 1, j - 1);
    if (header.startsWith("@")) {
      if (header.startsWith("@media")) {
        for (const [sel, decls] of parseCssRules(body)) {
          const existing = rules.get(sel) ?? new Map<string, string>();
          for (const [prop, val] of decls) {
            existing.set(prop, val);
          }
          rules.set(sel, existing);
        }
      }
    } else if (header) {
      addDeclarations(header, body);
    }
    i = j;
  }

  return rules;
}

function parsePxValue(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const match = raw.match(/(-?\d+(?:\.\d+)?)px/iu);
  return match ? Number(match[1]) : fallback;
}

function parsePaddingY(raw: string | undefined): number {
  if (!raw) return 0;
  const parts = raw.trim().split(/\s+/u).map(part => parsePxValue(part, 0));
  if (parts.length === 1) return parts[0]! * 2;
  if (parts.length >= 2) return parts[0]! + (parts[2] ?? parts[0]!);
  return 0;
}

function computeRenderedHeaderHeightPx(
  cssRules: ReadonlyMap<string, ReadonlyMap<string, string>>,
  boardViewSrc: string,
  viewportWidthPx: number,
  level: BoardLevel,
  featureTitle: string,
  sampleText: string,
): number {
  const headerRule = cssRules.get(".board-header");
  const paddingY = parsePaddingY(headerRule?.get("padding"));
  const gapPx = parsePxValue(headerRule?.get("gap"), 8);
  const borderPx = headerRule?.get("border-bottom") ? 1 : 0;

  const hasFixedRows =
    boardViewSrc.includes("board-header-nav-row") &&
    boardViewSrc.includes("board-header-hud-row");
  const headerRowWraps = cssRules.get(".board-header-row")?.get("flex-wrap") !== "nowrap";
  const crumbsWrap = cssRules.get(".board-breadcrumbs")?.get("flex-wrap") !== "nowrap";
  const countsWrap = cssRules.get(".board-counts")?.get("flex-wrap") !== "nowrap";
  const actionsWrap = cssRules.get(".board-header-actions")?.get("flex-wrap") !== "nowrap";
  const crumbBtnEllipsizes =
    cssRules.get(".board-crumb-btn")?.get("white-space") === "nowrap" &&
    cssRules.get(".board-crumb-btn")?.get("text-overflow") === "ellipsis" &&
    cssRules.get(".board-crumb-btn")?.get("overflow") === "hidden";

  const navHeight = parsePxValue(cssRules.get(".board-header-nav-row")?.get("height"), 0);
  const hudHeight = parsePxValue(cssRules.get(".board-header-hud-row")?.get("height"), 0);

  if (
    hasFixedRows &&
    !headerRowWraps &&
    !crumbsWrap &&
    !countsWrap &&
    !actionsWrap &&
    crumbBtnEllipsizes &&
    navHeight > 0 &&
    hudHeight > 0
  ) {
    return paddingY + navHeight + gapPx + hudHeight + borderPx;
  }

  // Legacy wrapping header model: L2 adds an unwrapped middle breadcrumb segment that pushes counts onto a 3rd row.
  const innerWidthPx = viewportWidthPx - 24;
  const countsWidthPx = 640;
  const rightSectionWidthPx = 590;
  const charPx = 7.5;
  const crumbWidthPx =
    level === "L0"
      ? 45
      : level === "L1"
        ? 60 + Math.min(300, featureTitle.length * charPx) + 50
        : 60 +
          (crumbBtnEllipsizes ? Math.min(220, featureTitle.length * charPx) : featureTitle.length * charPx) +
          24 +
          Math.min(300, sampleText.length * charPx) +
          50;
  const leftWidthPx = crumbWidthPx + 10 + countsWidthPx;
  const leftRows = crumbsWrap && leftWidthPx > innerWidthPx ? 2 : 1;
  const topRows = leftWidthPx + 12 + rightSectionWidthPx > innerWidthPx ? leftRows + 1 : leftRows;
  const rowHeightPx = 33;
  return paddingY + topRows * rowHeightPx - 1;
}

function makeSampleScene(overrides: Partial<BoardSampleScene> = {}): BoardSampleScene {
  return boardSampleSceneSchema.parse({
    version: 1,
    featureId: "move",
    id: "replay",
    text: "A replay keeps the card in place.",
    layer: { code: "inference", text: null },
    input: "move card to occupied slot",
    output: "card remains in original slot",
    status: { code: "failed", text: "failed" },
    reasons: [],
    boundBy: "Binding author unknown.",
    failureMessage: "Expected original slot, received swapped slot",
    source: {
      code: "found",
      file: "apps/server/test/board.test.ts",
      startLine: 10,
      endLine: 14,
      commit: "abcdef0123456789abcdef0123456789abcdef01",
      text: "test('replay keeps card', () => {\n  expect(true).toBe(false);\n});",
    },
    history: [
      {
        commit: "abcdef0123456789abcdef0123456789abcdef01",
        startedAt: "2026-11-26T04:00:00.000Z",
        result: { code: "failed", text: "failed" },
        durationMs: 12.34,
      },
    ],
    intents: [
      { code: "zoom_to_feature", params: { featureId: "move" }, enabled: true, disabledReason: null },
      { code: "zoom_out", enabled: true, disabledReason: null },
      {
        code: "ask_agent",
        params: { anchor: { featureId: "move", sampleId: "replay" } },
        enabled: true,
        disabledReason: null,
      },
    ],
    ...overrides,
  });
}

describe("BoardScene layout conformance (§3 & §8)", () => {
  test("layoutBoardScene keeps branch and leaf rects, scale, and non-overlapping map/rail areas identical across L0, branch, L1, L2 and both lenses", () => {
    const levels: readonly BoardLevel[] = ["L0", "branch", "L1", "L2"];
    const lenses: readonly BoardLens[] = ["all", "attention"];
    const widths = [1280, 1440];

    for (const [name, scene] of GOLDEN_SCENES) {
      for (const width of widths) {
        const baseline = layoutBoardScene(scene, width, "L0", "all");

        expect(baseline.areas.railVisible).toBe(true);
        expect(baseline.areas.railOverlaysMap).toBe(false);
        expect(baseline.areas.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
        expect(baseline.areas.mapArea.x + baseline.areas.mapArea.width).toBeLessThanOrEqual(
          baseline.areas.railArea.x,
        );
        expect(baseline.branches).toHaveLength(scene.map.branches.length);
        expect(baseline.leaves).toHaveLength(scene.map.leaves.length);
        expect(baseline.trunkBar).not.toBeNull();
        expect(baseline.dividers).toHaveLength(Math.max(0, scene.map.branches.length - 1));

        for (const branch of baseline.branches) {
          expect(branch.pxRect.left + branch.pxRect.width).toBeLessThanOrEqual(
            baseline.areas.railArea.x,
          );
          expect(branch.pxRect.width).toBeGreaterThan(0);
          expect(branch.pxRect.height).toBeGreaterThan(0);
          expect(branch.connector.width).toBeGreaterThan(0);
          expect(branch.connector.rowCenterOffsets.length).toBeGreaterThanOrEqual(1);
        }

        for (const card of baseline.cards) {
          expect(card.pxRect.left + card.pxRect.width).toBeLessThanOrEqual(
            baseline.areas.railArea.x,
          );
          expect(card.pxRect.width).toBeGreaterThan(0);
          expect(card.pxRect.height).toBeGreaterThan(0);
        }

        for (const level of levels) {
          for (const lens of lenses) {
            const current = layoutBoardScene(scene, width, level, lens);
            expect(current.areas, `${name} ${width}px ${level} ${lens}`).toEqual(baseline.areas);
            expect(current.pxPerGu, `${name} ${width}px ${level} ${lens}`).toBe(baseline.pxPerGu);
            expect(current.canvas, `${name} ${width}px ${level} ${lens}`).toEqual(baseline.canvas);
            expect(current.trunkBar, `${name} ${width}px ${level} ${lens}`).toEqual(
              baseline.trunkBar,
            );
            expect(current.dividers, `${name} ${width}px ${level} ${lens}`).toEqual(
              baseline.dividers,
            );
            expect(current.branches, `${name} ${width}px ${level} ${lens}`).toEqual(
              baseline.branches,
            );
            expect(current.cards, `${name} ${width}px ${level} ${lens}`).toEqual(baseline.cards);
            expect(current.leaves, `${name} ${width}px ${level} ${lens}`).toEqual(baseline.leaves);
            expect(current.freeSlots, `${name} ${width}px ${level} ${lens}`).toEqual(
              baseline.freeSlots,
            );
          }
        }
      }
    }

    // At 1280x800 with the rail open, trunk + all 4 branches of `twelve` fit without vertical scrolling
    const twelve = GOLDEN_SCENES.get("twelve")!;
    const twelve1280 = layoutBoardScene(twelve, 1280, "L0", "all", { scrollbarGutterPx: 15 });
    const bodyAvailableHeightAt800 = 800 - 44 - BOARD_HEADER_HEIGHT_PX;
    const estimatedTrunkLineHeight = 40;
    expect(twelve1280.canvas.heightPx + estimatedTrunkLineHeight).toBeLessThanOrEqual(
      bodyAvailableHeightAt800,
    );
  });

  test("rail never overlays or shrinks the map area at the branch level", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    // 1. Pure layout engine keeps map and rail areas identical and side-by-side at branch vs L0
    for (const [name, scene] of GOLDEN_SCENES) {
      for (const width of [1280, 1440]) {
        const atL0 = computeBoardAreas(width, "L0");
        const atBranch = computeBoardAreas(width, "branch");
        expect(atBranch, `${name} ${width}px areas`).toEqual(atL0);
        expect(atBranch.railVisible).toBe(true);
        expect(atBranch.railOverlaysMap).toBe(false);
        expect(atBranch.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
        expect(atBranch.mapArea.x + atBranch.mapArea.width).toBeLessThanOrEqual(
          atBranch.railArea.x,
        );

        const layoutL0 = layoutBoardScene(scene, width, "L0", "all");
        const layoutBranch = layoutBoardScene(scene, width, "branch", "all");
        expect(layoutBranch, `${name} ${width}px layout`).toEqual(layoutL0);
      }
    }

    // 2. CSS keeps .board-body side-by-side flex, .board-rail-pane static/constant width, and never targets branch zoom to shrink/overlay
    const bodyRule = cssRules.get(".board-body");
    expect(bodyRule?.get("display")).toBe("flex");
    expect(bodyRule?.get("flex-direction")).toBe("row");

    const railRule = cssRules.get(".board-rail-pane");
    expect(railRule?.get("width")).toBe("min(380px, 50%)");
    expect(railRule?.get("flex-shrink")).toBe("0");
    expect(railRule?.get("position")).not.toBe("absolute");
    expect(railRule?.get("position")).not.toBe("fixed");

    for (const selector of cssRules.keys()) {
      expect(selector).not.toContain('data-zoom-level="branch"');
      expect(selector).not.toContain("data-zoom-level='branch'");
    }

    // 3. BoardView mounts the rail unconditionally inside .board-body and computes layout solely from [scene, viewport]
    expect(boardViewText).toContain('<aside\n          className="board-rail-pane"');
    const layoutMemoMatch = boardViewText.match(
      /const layout = useMemo\([\s\S]*?\n  \}, \[([^\]]*)\]\);/u,
    );
    expect(layoutMemoMatch?.[1]?.trim()).toBe("scene, viewport");
  });

  test("board header keeps map area top offset identical across L0, branch, L1, and L2 with long titles from the twelve golden scene", () => {
    const longFeatureTitle = "Trust each sample's pass, fail, stale or untested status";
    const longSampleText =
      "A request with no token or from another site's Origin gets 401/403 and never touches any project.";
    const longTwelve = structuredClone(GOLDEN_SCENES.get("twelve")!);
    longTwelve.map.leaves[0]!.name = longFeatureTitle;
    longTwelve.rail.features[0]!.title = longFeatureTitle;
    longTwelve.rail.features[0]!.samples.items[0]!.text = longSampleText;

    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    const topL0 = computeRenderedHeaderHeightPx(
      cssRules,
      boardViewText,
      1280,
      "L0",
      longFeatureTitle,
      longSampleText,
    );
    const topBranch = computeRenderedHeaderHeightPx(
      cssRules,
      boardViewText,
      1280,
      "branch",
      longFeatureTitle,
      longSampleText,
    );
    const topL1 = computeRenderedHeaderHeightPx(
      cssRules,
      boardViewText,
      1280,
      "L1",
      longFeatureTitle,
      longSampleText,
    );
    const topL2 = computeRenderedHeaderHeightPx(
      cssRules,
      boardViewText,
      1280,
      "L2",
      longFeatureTitle,
      longSampleText,
    );

    expect(topBranch).toBe(topL0);
    expect(topL1).toBe(topL0);
    expect(topL2).toBe(topL0);

    expect(cssRules.get(".board-breadcrumbs")?.get("flex-wrap")).toBe("nowrap");
    expect(cssRules.get(".board-breadcrumbs")?.get("overflow")).toBe("hidden");
    expect(cssRules.get(".board-crumb-btn")?.get("overflow")).toBe("hidden");
    expect(cssRules.get(".board-crumb-btn")?.get("text-overflow")).toBe("ellipsis");
    expect(cssRules.get(".board-crumb-btn")?.get("white-space")).toBe("nowrap");
    expect(cssRules.get(".board-counts")?.get("flex-wrap")).toBe("nowrap");
    expect(cssRules.get(".board-header-actions")?.get("flex-wrap")).toBe("nowrap");
    expect(boardViewText).toContain("title={crumb.title}");

    for (const level of ["L0", "branch", "L1", "L2"] as const) {
      const layout = layoutBoardScene(longTwelve, 1280, level, "all");
      expect((layout.areas.mapArea as { y?: number }).y, `${level} mapArea.y`).toBe(topL0);
    }
  });

  test("buildBoardHeaderViewModel keeps a fixed single-line breadcrumb with branch level, ellipsized middle segments, full title tooltips, and level-invariant HUD controls", () => {
    const longFeatureTitle = "Trust each sample's pass, fail, stale or untested status";
    const longSampleText =
      "A request with no token or from another site's Origin gets 401/403 and never touches any project.";
    const longTwelve = structuredClone(GOLDEN_SCENES.get("twelve")!);
    longTwelve.map.leaves[0]!.name = longFeatureTitle;
    longTwelve.rail.features[0]!.title = longFeatureTitle;
    longTwelve.rail.features[0]!.samples.items[0]!.text = longSampleText;

    const sampleScene = makeSampleScene({
      featureId: "feature-1",
      id: "sample-1",
      text: longSampleText,
      intents: [
        { code: "zoom_to_feature", params: { featureId: "feature-1" }, enabled: true, disabledReason: null },
        { code: "zoom_out", enabled: true, disabledReason: null },
        { code: "ask_agent", params: { anchor: { featureId: "feature-1", sampleId: "sample-1" } }, enabled: true, disabledReason: null },
      ],
    });

    const l0 = buildBoardHeaderViewModel(longTwelve, { level: "L0" }, "all");
    const branchHeader = buildBoardHeaderViewModel(
      longTwelve,
      { level: "branch", branchId: "settings" },
      "all",
    );
    const l1 = buildBoardHeaderViewModel(longTwelve, { level: "L1", featureId: "feature-1" }, "all");
    const l2 = buildBoardHeaderViewModel(
      longTwelve,
      { level: "L2", featureId: "feature-1", sampleId: "sample-1" },
      "all",
      sampleScene,
    );

    for (const vm of [l0, branchHeader, l1, l2]) {
      expect(vm.breadcrumbLineCount).toBe(1);
      expect(vm.rowCount).toBe(2);
      expect(vm.heightPx).toBe(BOARD_HEADER_HEIGHT_PX);
    }

    expect(branchHeader.hud).toEqual(l0.hud);
    expect(l1.hud).toEqual(l0.hud);
    expect(l2.hud).toEqual(l0.hud);

    expect(l0.breadcrumbs).toEqual([
      {
        kind: "root",
        role: "root",
        text: "Board",
        title: "Board",
        ellipsize: false,
        isCurrent: true,
        intent: null,
      },
    ]);

    expect(
      branchHeader.breadcrumbs.map(c => ({
        kind: c.kind,
        role: c.role,
        text: c.text,
        ellipsize: c.ellipsize,
        isCurrent: c.isCurrent,
      })),
    ).toEqual([
      { kind: "root", role: "root", text: "Board", ellipsize: false, isCurrent: false },
      { kind: "branch", role: "current", text: "Settings", ellipsize: true, isCurrent: true },
    ]);

    expect(
      l1.breadcrumbs.map(c => ({
        kind: c.kind,
        role: c.role,
        title: c.title,
        ellipsize: c.ellipsize,
        isCurrent: c.isCurrent,
      })),
    ).toEqual([
      { kind: "root", role: "root", title: "Board", ellipsize: false, isCurrent: false },
      { kind: "branch", role: "middle", title: "Settings", ellipsize: true, isCurrent: false },
      { kind: "feature", role: "current", title: longFeatureTitle, ellipsize: true, isCurrent: true },
    ]);

    expect(
      l2.breadcrumbs.map(c => ({
        kind: c.kind,
        role: c.role,
        text: c.text,
        title: c.title,
        ellipsize: c.ellipsize,
        isCurrent: c.isCurrent,
      })),
    ).toEqual([
      { kind: "root", role: "root", text: "Board", title: "Board", ellipsize: false, isCurrent: false },
      { kind: "branch", role: "middle", text: "Settings", title: "Settings", ellipsize: true, isCurrent: false },
      {
        kind: "feature",
        role: "middle",
        text: longFeatureTitle,
        title: longFeatureTitle,
        ellipsize: true,
        isCurrent: false,
      },
      {
        kind: "sample",
        role: "current",
        text: longSampleText,
        title: longSampleText,
        ellipsize: true,
        isCurrent: true,
      },
    ]);

    for (const [name, scene] of GOLDEN_SCENES) {
      const base = buildBoardHeaderViewModel(scene, { level: "L0" }, "all");
      for (const branch of scene.rail.branches) {
        const branchVm = buildBoardHeaderViewModel(
          scene,
          { level: "branch", branchId: branch.branchId },
          "all",
        );
        expect(branchVm.heightPx, `${name} branch ${branch.branchId}`).toBe(base.heightPx);
        expect(branchVm.hud, `${name} branch ${branch.branchId} hud`).toEqual(base.hud);
      }
      const feature = scene.rail.features[0];
      if (!feature) continue;
      const featHeader = buildBoardHeaderViewModel(
        scene,
        { level: "L1", featureId: feature.featureId },
        "all",
      );
      expect(featHeader.heightPx, `${name} L1`).toBe(base.heightPx);
      expect(featHeader.hud, `${name} L1 hud`).toEqual(base.hud);
      const sample = feature.samples.items[0];
      if (!sample) continue;
      const sampleHeader = buildBoardHeaderViewModel(
        scene,
        { level: "L2", featureId: feature.featureId, sampleId: sample.id },
        "all",
      );
      expect(sampleHeader.heightPx, `${name} L2`).toBe(base.heightPx);
      expect(sampleHeader.hud, `${name} L2 hud`).toEqual(base.hud);
    }
  });

  test("L0 keeps the existing name ellipsis and takes its name from the scene", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);

    const titleRule = cssRules.get(".board-card-title");
    expect(titleRule?.get("display")).toBe("-webkit-box");
    expect(titleRule?.get("-webkit-line-clamp")).toBe("2");
    expect(titleRule?.get("-webkit-box-orient")).toBe("vertical");
    expect(titleRule?.get("overflow")).toBe("hidden");
    expect(titleRule?.get("text-overflow")).toBe("ellipsis");
    expect(titleRule?.get("white-space")).not.toBe("nowrap");

    const scene = structuredClone(GOLDEN_SCENES.get("calm")!);
    scene.map.leaves[0]!.name = "Only my browser can drive local agents";
    const cards = buildCardViewModels(scene, "all");
    expect(cards[0]!.visibleLines.map(l => l.line)).toEqual([1]);
    expect(cards[0]!.visibleLines[0]).toMatchObject({
      line: 1,
      kind: "title_status",
      title: "Only my browser can drive local agents",
    });
  });

  test("layoutBoardScene fits map canvas inside map clientWidth with vertical scrollbar gutter at 1280px with 13 cards", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    expect(cssRules.get(".board-map-pane")?.get("scrollbar-gutter")).toBe("stable");
    expect(boardViewText).toContain("mapClientWidthPx");

    const thirteen = structuredClone(GOLDEN_SCENES.get("twelve")!);
    const thirteenthCard = structuredClone(thirteen.map.leaves[0]!);
    thirteenthCard.featureId = "feature-13";
    thirteenthCard.branchId = "reports";
    thirteenthCard.place = 42;
    thirteenthCard.rect = { x: 5, y: 20, w: 4, h: 2 };
    thirteen.map.leaves.push(thirteenthCard);
    thirteen.map.branches.at(-1)!.rect.h = 16;
    thirteen.map.bounds.h = 24;

    for (const level of ["L0", "branch", "L1", "L2"] as const) {
      const withClientWidth = layoutBoardScene(thirteen, 1280, level, "all", {
        mapClientWidthPx: 885,
      });
      const withGutter = layoutBoardScene(thirteen, 1280, level, "all", {
        scrollbarGutterPx: 15,
      });

      expect(withClientWidth).toEqual(withGutter);
      expect(withClientWidth.areas.mapArea.clientWidth).toBe(885);
      expect(withClientWidth.canvas.widthPx).toBeLessThanOrEqual(885);
      expect(withClientWidth.canvas.heightPx).toBeGreaterThan(670);
      for (const card of withClientWidth.cards) {
        expect(card.pxRect.left + card.pxRect.width).toBeLessThanOrEqual(885);
      }
    }
  });

  test("BoardView derives layout strictly from measured map clientWidth before first paint, never from a fallback", () => {
    expect(resolveBoardLayoutInput(null)).toBeNull();
    expect(resolveBoardLayoutInput({ containerWidthPx: 0, mapClientWidthPx: 885 })).toBeNull();
    expect(resolveBoardLayoutInput({ containerWidthPx: 1280, mapClientWidthPx: 0 })).toBeNull();
    expect(resolveBoardLayoutInput({ containerWidthPx: -1, mapClientWidthPx: 885 })).toBeNull();
    expect(
      resolveBoardLayoutInput({ containerWidthPx: Number.NaN, mapClientWidthPx: 885 }),
    ).toBeNull();

    expect(readBoardViewportMeasurement(null, { clientWidth: 885 })).toBeNull();
    expect(readBoardViewportMeasurement({ clientWidth: 1280 }, null)).toBeNull();
    expect(readBoardViewportMeasurement({ clientWidth: 0 }, { clientWidth: 885 })).toBeNull();
    expect(readBoardViewportMeasurement({ clientWidth: 1280 }, { clientWidth: 0 })).toBeNull();
    expect(
      readBoardViewportMeasurement({ clientWidth: 1280.9 }, { clientWidth: 885.4 }),
    ).toEqual({
      containerWidthPx: 1280,
      mapClientWidthPx: 885,
    });

    const initial = { containerWidthPx: 1280, mapClientWidthPx: 885 };
    expect(mergeBoardViewportMeasurement(initial, null)).toBe(initial);
    expect(
      mergeBoardViewportMeasurement(initial, { containerWidthPx: 1280, mapClientWidthPx: 885 }),
    ).toBe(initial);
    expect(
      mergeBoardViewportMeasurement(initial, { containerWidthPx: 1440, mapClientWidthPx: 1045 }),
    ).toEqual({ containerWidthPx: 1440, mapClientWidthPx: 1045 });

    const thirteen = structuredClone(GOLDEN_SCENES.get("twelve")!);
    const thirteenthCard = structuredClone(thirteen.map.leaves[0]!);
    thirteenthCard.featureId = "feature-13";
    thirteenthCard.branchId = "reports";
    thirteenthCard.place = 42;
    thirteenthCard.rect = { x: 5, y: 20, w: 4, h: 2 };
    thirteen.map.leaves.push(thirteenthCard);
    thirteen.map.branches.at(-1)!.rect.h = 16;
    thirteen.map.bounds.h = 24;

    const layoutInput = resolveBoardLayoutInput(initial)!;
    expect(layoutInput).toEqual({ containerWidthPx: 1280, mapClientWidthPx: 885 });

    const baseline = layoutBoardScene(thirteen, layoutInput.containerWidthPx, "L0", "all", {
      mapClientWidthPx: layoutInput.mapClientWidthPx,
    });
    expect(baseline.canvas.widthPx).toBe(885);
    expect(baseline.cards[0]!.pxRect.width).toBeCloseTo(
      ((885 - BOARD_MAP_CHROME_X_PX) * 4) / 29 - BOARD_LEAF_GUTTER_X_PX,
    );

    const fallbackLayout = layoutBoardScene(thirteen, 1280, "L0", "all");
    expect(fallbackLayout.cards[0]!.pxRect.width).toBeCloseTo(
      ((900 - BOARD_MAP_CHROME_X_PX) * 4) / 29 - BOARD_LEAF_GUTTER_X_PX,
    );
    expect(baseline.cards[0]!.pxRect.width).not.toBe(fallbackLayout.cards[0]!.pxRect.width);

    for (const level of ["L0", "branch", "L1", "L2"] as const) {
      for (const lens of ["all", "attention"] as const) {
        const next = layoutBoardScene(thirteen, layoutInput.containerWidthPx, level, lens, {
          mapClientWidthPx: layoutInput.mapClientWidthPx,
        });
        expect(next).toEqual(baseline);
      }
    }

    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    expect(cssRules.get(".board-rail-pane")?.get("width")).toBe("min(380px, 50%)");
    expect(boardViewText).toContain("useLayoutEffect");
    expect(boardViewText).toContain("readBoardViewportMeasurement");
    expect(boardViewText).toContain("resolveBoardLayoutInput");
    expect(boardViewText).toContain("ResizeObserver");
    expect(boardViewText).not.toContain("useState(1280)");

    const layoutMemoMatch = boardViewText.match(
      /const layout = useMemo\([\s\S]*?\n  \}, \[([^\]]*)\]\);/u,
    );
    expect(layoutMemoMatch?.[1]?.trim()).toBe("scene, viewport");
  });

  test("L2 header badges lay out status and boundBy text without overlap", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);

    const badgesRule = cssRules.get(".board-card-badges");
    expect(badgesRule?.get("display")).toBe("flex");
    expect(badgesRule?.get("flex-wrap")).toBe("wrap");
    expect(badgesRule?.get("gap")).toBeDefined();

    const boundByRule = cssRules.get(".board-bound-by");
    expect(boundByRule?.get("min-width")).toBe("0");

    const l2Vm = buildL2RailViewModel(
      makeSampleScene({
        status: { code: "stale", text: "stale" },
        layer: { code: "intent", text: null },
        boundBy: "Binding author unknown.",
        reasons: [{ code: "test_changed_since_run", text: "The test changed after it ran." }],
        failureMessage: null,
      }),
    );

    expect(l2Vm.status.token.text).toBe("stale");
    expect(l2Vm.boundBy).toBe("Binding author unknown.");
  });
});

describe("BoardScene L0 card budget conformance (§4.2 & §8)", () => {
  test("L0 leaves render at most two lines, never a sentence summary, and omit line 2 when signal is null", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);
    expect(cssRules.get('.board-card[data-board-status="stale"]')?.get("border-color")).toBe(
      "var(--board-stale)",
    );

    for (const [name, scene] of GOLDEN_SCENES) {
      const cards = buildCardViewModels(scene, "all");
      expect(cards).toHaveLength(scene.map.leaves.length);

      for (let i = 0; i < scene.map.leaves.length; i += 1) {
        const raw = scene.map.leaves[i]!;
        const vm = cards[i]!;
        expect(vm.visibleLines.length, `${name}:${raw.featureId}`).toBeLessThanOrEqual(2);
        expect(vm.visibleLines, `${name}:${raw.featureId}`).toHaveLength(raw.signal ? 2 : 1);
        expect(vm.visibleLines[0]).toMatchObject({
          line: 1, kind: "title_status", title: raw.name, status: { token: raw.status },
        });
        if (raw.signal) expect(vm.visibleLines[1]).toEqual({ line: 2, kind: "signal", signal: raw.signal });

        const featureDetail = scene.rail.features.find(f => f.featureId === raw.featureId);
        const serializedLeaf = JSON.stringify(vm.visibleLines);
        if (featureDetail?.summary?.trim()) {
          expect(serializedLeaf).not.toContain(featureDetail.summary.trim());
        }
      }
    }

    const calmLookup = buildCardViewModels(GOLDEN_SCENES.get("calm")!, "all").find(
      c => c.featureId === "lookup",
    )!;
    expect(JSON.stringify(calmLookup)).not.toContain("Find a record by its key.");

    const treeSearch = buildCardViewModels(GOLDEN_SCENES.get("tree")!, "all").find(
      c => c.featureId === "search",
    )!;
    expect(JSON.stringify(treeSearch)).not.toContain("输入关键字即可找到对应的记录。");
  });

  test("trunk, branch nodes, branch rail (in place order), and L1 branch link conform across all six goldens", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);
    expect(cssRules.get(".board-trunk-bar")).toBeDefined();
    expect(cssRules.get(".board-branch-divider")?.get("border-top")).toContain("dashed");
    expect(cssRules.get(".board-branch-connector line")?.get("stroke")).toBe("var(--border-strong)");
    expect(cssRules.get(".board-branch-node")?.get("border-left")).toContain("3px solid");

    // Trunk rendered when present, omitted when empty
    for (const name of ["calm", "failed", "busy", "twelve", "tree"] as const) {
      const scene = GOLDEN_SCENES.get(name)!;
      const trunk = buildTrunkViewModel(scene, "Yggdrasill");
      expect(trunk, name).toEqual({
        projectName: "Yggdrasill",
        sentence: scene.map.trunk,
      });
    }
    expect(buildTrunkViewModel(GOLDEN_SCENES.get("stale-reasons")!, "Yggdrasill")).toBeNull();
    const whitespaceTrunk = structuredClone(GOLDEN_SCENES.get("calm")!);
    whitespaceTrunk.map.trunk = "   ";
    expect(buildTrunkViewModel(whitespaceTrunk, "Yggdrasill")).toBeNull();

    // Branch nodes and branch rail view-models across all six goldens (incl. Unsorted)
    for (const [name, scene] of GOLDEN_SCENES) {
      const branchNodes = buildBranchNodeViewModels(scene, "all");
      expect(branchNodes, name).toHaveLength(scene.map.branches.length);

      for (const rawBranch of scene.map.branches) {
        const node = branchNodes.find(b => b.branchId === rawBranch.branchId)!;
        expect(node.name).toBe(rawBranch.name);
        expect(node.statusLine).toBe(rawBranch.statusLine);
        expect(node.selectIntent?.code).toBe("zoom_to_branch");

        const railBranch = buildBranchRailViewModel(scene, rawBranch.branchId)!;
        const expectedPlaces = scene.map.leaves
          .filter(leaf => leaf.branchId === rawBranch.branchId)
          .sort((a, b) => a.place - b.place)
          .map(leaf => ({ featureId: leaf.featureId, place: leaf.place }));
        expect(
          railBranch.leaves.map(l => ({ featureId: l.featureId, place: l.place })),
          `${name}:${rawBranch.branchId} place order`,
        ).toEqual(expectedPlaces);
        for (const leaf of railBranch.leaves) {
          expect(leaf.intent.code).toBe("zoom_to_feature");
        }
      }
    }

    // Verify branch rail explicitly sorts by map leaf place even if rail.branches leaves are unsorted
    const shuffledTree = structuredClone(GOLDEN_SCENES.get("tree")!);
    shuffledTree.rail.branches[0]!.leaves.reverse();
    const sortedRecordsRail = buildBranchRailViewModel(shuffledTree, "records")!;
    expect(sortedRecordsRail.name).toBe("共享记录查阅和管理");
    expect(sortedRecordsRail.summary).toBe("查找、编辑和归档共享记录。");
    expect(sortedRecordsRail.statusLine).toBe("6 项 · 1 项失败 · 1 项已过期 · 1 项没测");
    expect(sortedRecordsRail.leaves.map(l => [l.featureId, l.place])).toEqual([
      ["search", 0],
      ["lookup", 1],
      ["edit", 3],
      ["add", 4],
      ["archive", 5],
      ["restore", 6],
    ]);

    // Unsorted branch works like any other branch
    const unsortedRail = buildBranchRailViewModel(shuffledTree, "_unsorted")!;
    expect(unsortedRail.name).toBe("未分类");
    expect(unsortedRail.leaves.map(l => l.featureId)).toEqual(["import"]);

    // L1 header exposes branch link back, summary, sample counts, primary reason, and localized titles
    const treeL1 = buildL1RailViewModel(shuffledTree, "search")!;
    expect(treeL1.header.branch).toEqual({
      text: "共享记录查阅和管理",
      intent: {
        code: "zoom_to_branch",
        params: { branchId: "records" },
        enabled: true,
        disabledReason: null,
      },
    });
    expect(treeL1.header.summary).toBe("输入关键字即可找到对应的记录。");
    expect(treeL1.header.sampleCounts).toEqual([
      { code: "stale", count: 1, visual: getStatusVisual("stale") },
    ]);
    expect(treeL1.header.primaryReason).toEqual({
      code: "feature_code_changed_since_run",
      text: "功能代码在测试运行后发生了变化。",
    });
    expect(treeL1.titles.samples).toBe("样例");
  });

  test("attention lens changes card and branch salience presentation only, never positions or raw counts", () => {
    const busy = GOLDEN_SCENES.get("busy")!;
    const allCards = buildCardViewModels(busy, "all");
    const attentionCards = buildCardViewModels(busy, "attention");

    const byIdAll = new Map(allCards.map(c => [c.featureId, c]));
    const byIdAttention = new Map(attentionCards.map(c => [c.featureId, c]));

    expect(byIdAll.get("archive")?.effectiveSalience).toBe("normal");
    expect(byIdAttention.get("archive")?.effectiveSalience).toBe("quiet");
    expect(byIdAttention.get("cache")?.effectiveSalience).toBe("active");
    expect(byIdAttention.get("filter")?.effectiveSalience).toBe("changed");
    expect(resolveCardSalience("urgent", "attention")).toBe("urgent");
    expect(resolveCardSalience("normal", "all")).toBe("normal");

    const twelveAllBranches = buildBranchNodeViewModels(GOLDEN_SCENES.get("twelve")!, "all");
    const twelveAttBranches = buildBranchNodeViewModels(GOLDEN_SCENES.get("twelve")!, "attention");
    expect(twelveAllBranches.every(b => b.effectiveSalience === "normal")).toBe(true);
    expect(twelveAttBranches.every(b => b.effectiveSalience === "quiet")).toBe(true);
  });

  test("L0 card line 1 renders title + symbol-only status while exposing accessible status label, and L1/L2 keep full labels", () => {
    const expectedSymbols: Record<SceneStatusCode, StatusVisual["symbol"]> = {
      failed: "cross",
      passed_unfalsified: "hollow-tick",
      stale: "clock",
      untested: "hollow-circle",
      passed_verified: "solid-tick",
    };

    for (const [name, scene] of GOLDEN_SCENES) {
      const cards = buildCardViewModels(scene, "all");
      for (let i = 0; i < scene.map.leaves.length; i += 1) {
        const raw = scene.map.leaves[i]!;
        const vm = cards[i]!;
        const line1 = vm.visibleLines[0]!;
        expect(line1.kind).toBe("title_status");
        if (line1.kind !== "title_status") continue;

        expect(line1.title).toBe(raw.name);
        expect(line1.status.display, `${name}:${raw.featureId}`).toBe("symbol_only");
        expect(line1.status.visibleText, `${name}:${raw.featureId}`).toBeNull();
        expect(line1.status.accessibleLabel, `${name}:${raw.featureId}`).toBe(
          raw.status.text,
        );
        expect(line1.status.visual.symbol, `${name}:${raw.featureId}`).toBe(
          expectedSymbols[raw.status.code],
        );
        if (raw.status.code === "passed_unfalsified") {
          expect(line1.status.accessibleLabel).toBe(
            name === "tree" ? "通过 · 未证伪" : "passed · not falsified",
          );
          expect(line1.status.visual.filled).toBe(false);
          expect(line1.status.visual.borderStyle).toBe("dashed");
        }
      }
    }

    const calmScene = GOLDEN_SCENES.get("calm")!;
    const calmL1 = buildL1RailViewModel(calmScene, "lookup")!;
    expect(calmL1.header.status.token.text).toBe("passed · not falsified");
    expect(calmL1.samples.items[0]?.status.token.text).toBe("passed · not falsified");

    const sampleL2 = buildL2RailViewModel(makeSampleScene());
    expect(sampleL2.status.token.text).toBe("failed");
  });
});

describe("Semantic token visuals & layer visibility (§5 & §8)", () => {
  test("maps status codes to required visual properties and never renders passed_unfalsified as solid", () => {
    const passed = getStatusVisual("passed_unfalsified");
    expect(passed).toEqual({
      code: "passed_unfalsified",
      tone: "positive",
      symbol: "hollow-tick",
      filled: false,
      borderStyle: "dashed",
    });

    expect(getStatusVisual("failed")).toMatchObject({
      tone: "danger",
      symbol: "cross",
    });
    expect(getStatusVisual("stale")).toMatchObject({
      tone: "warning",
      symbol: "clock",
    });
    expect(getStatusVisual("untested")).toMatchObject({
      tone: "neutral",
      symbol: "hollow-circle",
    });
  });

  test("inference items never produce a visible layer label across L1 and L2", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      for (const feature of scene.rail.features) {
        const l1 = buildL1RailViewModel(scene, feature.featureId)!;
        for (const item of [...l1.behaviours.items, ...l1.samples.items]) {
          if (item.layer.code === "inference" || item.layer.code === "intent") {
            expect(item.layer.visibleLabel, `${name}:${feature.featureId}:${item.id}`).toBeNull();
          } else {
            expect(
              item.layer.visibleLabel,
              `${name}:${feature.featureId}:${item.id}`,
            ).not.toBeNull();
          }
        }
      }
    }

    const inferenceSample = makeSampleScene({ layer: { code: "inference", text: null } });
    expect(buildL2RailViewModel(inferenceSample).layer).toEqual({
      code: "inference",
      visibleLabel: null,
      railStyle: "dotted",
    });

    expect(getLayerVisual({ code: "fact", text: "fact" })).toEqual({
      code: "fact",
      visibleLabel: "fact",
      railStyle: "solid",
    });
    expect(getLayerVisual({ code: "hypothesis", text: "unverified" })).toEqual({
      code: "hypothesis",
      visibleLabel: "unverified",
      railStyle: "dashed",
    });
    expect(getLayerVisual({ code: "verdict", text: "decided by human" })).toEqual({
      code: "verdict",
      visibleLabel: "decided by human",
      railStyle: "strong",
    });
  });

  test("every stale feature and sample exposes reason text in the rails", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      for (const branch of scene.rail.branches) {
        for (const leaf of branch.leaves) {
          if (leaf.status.code === "stale") expect(leaf.line?.trim().length, `${name}:${leaf.featureId}`).toBeGreaterThan(0);
        }
      }

      for (const feature of scene.rail.features) {
        const l1 = buildL1RailViewModel(scene, feature.featureId)!;
        for (const sample of l1.samples.items) {
          if (sample.status.token.code === "stale") {
            expect(sample.reasons.length, `${name}:${feature.featureId}:${sample.id}`).toBeGreaterThan(0);
            for (const reason of sample.reasons) {
              expect(reason.text.trim().length).toBeGreaterThan(0);
            }
            expect(sample.summary?.trim().length).toBeGreaterThan(0);
          }
        }
      }
    }

    const staleL2 = buildL2RailViewModel(
      makeSampleScene({
        status: { code: "stale", text: "stale" },
        failureMessage: null,
        reasons: [
          { code: "test_changed_since_binding", text: "The test changed after it was bound." },
          { code: "run_had_uncommitted_changes", text: "The test run included uncommitted changes." },
        ],
      }),
    );
    expect(staleL2.reasons.map(r => r.text)).toEqual([
      "The test changed after it was bound.",
      "The test run included uncommitted changes.",
    ]);
  });
});

describe("Intent conformance & dispatchBoardIntent (§7 & §8)", () => {
  test("every rendered interactive control emits an intent that exists verbatim in the scene", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      const sceneIntents = collectAllSceneIntents(scene);

      for (const lens of ["all", "attention"] as const) {
        const l0Controls = collectRenderedControlIntents(scene, { level: "L0" }, lens);
        for (const intent of l0Controls) {
          expect(sceneIntents, `${name} L0 ${intent.code}`).toContainEqual(intent);
        }

        for (const branch of scene.rail.branches) {
          const branchControls = collectRenderedControlIntents(
            scene,
            { level: "branch", branchId: branch.branchId },
            lens,
          );
          for (const intent of branchControls) {
            expect(sceneIntents, `${name} branch ${branch.branchId} ${intent.code}`).toContainEqual(
              intent,
            );
          }
        }

        for (const feature of scene.rail.features) {
          const l1Controls = collectRenderedControlIntents(
            scene,
            { level: "L1", featureId: feature.featureId },
            lens,
          );
          for (const intent of l1Controls) {
            expect(sceneIntents, `${name} L1 ${feature.featureId} ${intent.code}`).toContainEqual(
              intent,
            );
          }

          for (const sample of feature.samples.items) {
            const sampleScene = makeSampleScene({
              featureId: feature.featureId,
              id: sample.id,
              intents: [
                {
                  code: "zoom_to_feature",
                  params: { featureId: feature.featureId },
                  enabled: true,
                  disabledReason: null,
                },
                { code: "zoom_out", enabled: true, disabledReason: null },
                {
                  code: "ask_agent",
                  params: { anchor: { featureId: feature.featureId, sampleId: sample.id } },
                  enabled: true,
                  disabledReason: null,
                },
              ],
            });
            const allWithL2 = collectAllSceneIntents(scene, sampleScene);
            const l2Controls = collectRenderedControlIntents(
              scene,
              { level: "L2", featureId: feature.featureId, sampleId: sample.id },
              lens,
              sampleScene,
            );
            for (const intent of l2Controls) {
              expect(
                allWithL2,
                `${name} L2 ${feature.featureId}:${sample.id} ${intent.code}`,
              ).toContainEqual(intent);
            }
          }
        }
      }
    }
  });

  test("dispatchBoardIntent maps board renderer intent codes, respects disabledReason, and handles 409 conflicts", async () => {
    const scene = GOLDEN_SCENES.get("failed")!;
    const sampleScene = makeSampleScene();
    const calls: string[] = [];
    let navigated: BoardNavState | null = null;
    let lensSet: BoardLens | null = null;
    let askedPrompt: string | null = null;
    let conflictMsg: string | null = null;
    let errorMsg: string | null = null;
    let moveTarget: { featureId: string; expectedRev: number } | null = null;
    let draftDialogOpened = false;
    let draftStartedSession: string | null = null;
    let zoomOutCount = 0;
    let refetchCount = 0;

    let nextMutationResult: "ok" | "conflict" | "error" = "ok";

    const api: BoardIntentApi = {
      async runBoardTests(projectId) {
        calls.push(`runBoardTests:${projectId}`);
        return { status: "started", runId: "run-9" };
      },
      async markBoardSeen(projectId, payload) {
        calls.push(`markBoardSeen:${projectId}:${payload.eventSeq}:${payload.commit}`);
      },
      async draftBoard(projectId, profileId) {
        calls.push(`draftBoard:${projectId}:${profileId}`);
        return { sessionId: "sess-draft" };
      },
      async moveBoardFeature(projectId, featureId, slot, expectedRev) {
        calls.push(`moveBoardFeature:${projectId}:${featureId}:${slot.branchId},${slot.place}:${expectedRev}`);
        if (nextMutationResult === "conflict") {
          return { status: "conflict", message: BOARD_CONFLICT_NOTICE };
        }
        if (nextMutationResult === "error") {
          return { status: "error", message: "Server error" };
        }
        return { status: "ok", boardRev: expectedRev + 1 };
      },
    };

    const context: BoardIntentContext = {
      projectId: "proj-1",
      scene,
      sampleScene,
      lastSeq: 42,
      api,
      navigate: next => {
        navigated = next;
      },
      zoomOut: () => {
        zoomOutCount += 1;
      },
      setLens: lens => {
        lensSet = lens;
      },
      openDraftDialog: () => {
        draftDialogOpened = true;
      },
      onDraftStarted: sessionId => {
        draftStartedSession = sessionId;
      },
      openMoveDialog: (featureId, expectedRev) => {
        moveTarget = { featureId, expectedRev };
      },
      onAskAgent: prompt => {
        askedPrompt = prompt;
      },
      refetchScene: async () => {
        refetchCount += 1;
      },
      onConflict: message => {
        conflictMsg = message;
      },
      onError: message => {
        errorMsg = message;
      },
    };

    // Disabled intent does not invoke API or callbacks
    const disabled: BoardIntent = {
      code: "run_tests",
      enabled: false,
      disabledReason: "Tests are already running.",
    };
    expect(await dispatchBoardIntent(disabled, context)).toEqual({
      ok: false,
      disabledReason: "Tests are already running.",
    });
    expect(calls).toEqual([]);

    // Navigation & lens
    await dispatchBoardIntent({ code: "zoom_to_map", enabled: true, disabledReason: null }, context);
    expect(navigated as BoardNavState | null).toEqual({ level: "L0" });

    await dispatchBoardIntent(
      { code: "zoom_to_branch", params: { branchId: "failed" }, enabled: true, disabledReason: null },
      context,
    );
    expect(navigated as BoardNavState | null).toEqual({ level: "branch", branchId: "failed" });

    await dispatchBoardIntent(
      { code: "zoom_to_feature", params: { featureId: "move" }, enabled: true, disabledReason: null },
      context,
    );
    expect(navigated as BoardNavState | null).toEqual({ level: "L1", featureId: "move" });

    await dispatchBoardIntent(
      {
        code: "zoom_to_sample",
        params: { featureId: "move", sampleId: "replay" },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(navigated as BoardNavState | null).toEqual({
      level: "L2",
      featureId: "move",
      sampleId: "replay",
    });

    await dispatchBoardIntent({ code: "zoom_out", enabled: true, disabledReason: null }, context);
    expect(zoomOutCount).toBe(1);

    await dispatchBoardIntent(
      { code: "set_lens", params: { lens: "attention" }, enabled: true, disabledReason: null },
      context,
    );
    expect(lensSet as BoardLens | null).toBe("attention");

    // Server actions
    await dispatchBoardIntent({ code: "run_tests", enabled: true, disabledReason: null }, context);
    await dispatchBoardIntent({ code: "mark_seen", enabled: true, disabledReason: null }, context);
    await dispatchBoardIntent(
      { code: "draft_board", params: {}, enabled: true, disabledReason: null },
      context,
    );
    expect(draftDialogOpened).toBe(true);
    await dispatchBoardIntent(
      { code: "draft_board", params: { profileId: "default:claude" }, enabled: true, disabledReason: null },
      context,
    );
    expect(draftStartedSession as string | null).toBe("sess-draft");

    await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "failed", place: 0, expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(moveTarget as { featureId: string; expectedRev: number } | null).toEqual({
      featureId: "move",
      expectedRev: 12,
    });

    await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "failed", place: 2, expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );

    await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "other-branch", place: 0, expectedRev: 13 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );

    await dispatchBoardIntent(
      {
        code: "ask_agent",
        params: { anchor: { featureId: "move", sampleId: "replay" } },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(askedPrompt as string | null).toContain("@Move a card @A replay keeps the card in place.");
    expect(askedPrompt as string | null).toContain("apps/server/test/board.test.ts:10-14");

    expect(calls).toEqual([
      "runBoardTests:proj-1",
      `markBoardSeen:proj-1:42:${scene.hud.head}`,
      "draftBoard:proj-1:default:claude",
      "moveBoardFeature:proj-1:move:failed,2:12",
      "moveBoardFeature:proj-1:move:other-branch,0:13",
    ]);
    expect(refetchCount).toBe(4);
    expect(errorMsg).toBeNull();

    // 409 conflict refetches scene and notifies onConflict
    nextMutationResult = "conflict";
    const conflictRes = await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "failed", place: 2, expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(conflictRes).toEqual({
      ok: false,
      conflict: true,
      error: BOARD_CONFLICT_NOTICE,
    });
    expect(conflictMsg as string | null).toBe(BOARD_CONFLICT_NOTICE);
    expect(refetchCount).toBe(5);
  });
});

describe("HUD, Rail, and Move dialog view-models", () => {
  test("HUD emphasizes non-zero failed counts and formats lastRun timestamps cleanly", () => {
    const failedScene = GOLDEN_SCENES.get("failed")!;
    const failedHud = buildHudViewModel(failedScene, "all", { timeZone: "UTC" });
    const failed = failedHud.counts.find(c => c.key === "failed");
    const passed = failedHud.counts.find(c => c.key === "passed");
    expect(failed?.emphasized).toBe(true);
    expect(passed?.emphasized).toBe(false);
    expect(failedHud.lastRun?.isFailure).toBe(true);
    expect(failedHud.lastRun?.startedAt).toBe("2026-11-26T04:00:00.000Z");
    expect(failedHud.lastRun?.text).toBe(
      "Last run failed (exit 1) · abcdef0 · Nov 26, 04:00 · 9 results",
    );

    const calmHud = buildHudViewModel(GOLDEN_SCENES.get("calm")!, "attention", {
      timeZone: "Asia/Shanghai",
    });
    expect(calmHud.counts.every(c => !c.emphasized)).toBe(true);
    expect(calmHud.lastRun?.isFailure).toBe(false);
    expect(calmHud.lastRun?.startedAt).toBe("2026-11-26T04:00:00.000Z");
    expect(calmHud.lastRun?.text).toBe(
      "Last run completed · abcdef0 · Nov 26, 12:00 · 2 results",
    );
    expect(calmHud.lensControls.find(c => c.lens === "attention")?.active).toBe(true);
  });

  test("L0 rail shows empty block with formatted lastRunLine on calm boards and attention list on busy boards", () => {
    const calmRail = buildL0RailViewModel(GOLDEN_SCENES.get("calm")!, { timeZone: "UTC" });
    expect(calmRail.attention).toEqual([]);
    expect(calmRail.empty?.text).toBe("Nothing needs you.");
    expect(calmRail.empty?.lastRunLine).toBe(
      "Last run completed · abcdef0 · Nov 26, 04:00 · 2 results",
    );

    const busyRail = buildL0RailViewModel(GOLDEN_SCENES.get("busy")!);
    expect(busyRail.empty).toBeNull();
    expect(busyRail.attention.map(item => item.code)).toEqual([
      "active",
      "active",
      "changed_since_seen",
      "changed_since_seen",
    ]);
  });

  test("L1 rail preserves collapsed limits (8 behaviours/samples, 0 paths) and L2 splits source lines and formats history timestamps", () => {
    const twelve = GOLDEN_SCENES.get("twelve")!;
    const l1 = buildL1RailViewModel(twelve, "feature-1")!;
    expect(l1.behaviours.count).toBe(9);
    expect(l1.behaviours.visibleCount).toBe(8);
    expect(l1.samples.count).toBe(9);
    expect(l1.samples.visibleCount).toBe(8);
    expect(l1.paths.count).toBe(3);
    expect(l1.paths.visibleCount).toBe(0);

    const l2Found = buildL2RailViewModel(
      makeSampleScene(),
      GOLDEN_SCENES.get("failed")!,
      { timeZone: "Asia/Shanghai" },
    );
    expect(l2Found.featureTitle).toBe("Move a card");
    expect(l2Found.source).toEqual({
      code: "found",
      file: "apps/server/test/board.test.ts",
      startLine: 10,
      endLine: 14,
      commit: "abcdef0123456789abcdef0123456789abcdef01",
      lines: [
        { lineNumber: 10, text: "test('replay keeps card', () => {" },
        { lineNumber: 11, text: "  expect(true).toBe(false);" },
        { lineNumber: 12, text: "});" },
      ],
    });
    expect(l2Found.history[0]?.startedAt).toBe("2026-11-26T04:00:00.000Z");
    expect(l2Found.history[0]?.startedAtLabel).toBe("Nov 26, 12:00");
    expect(l2Found.history[0]?.durationLabel).toBe("12.3 ms");

    const l2Missing = buildL2RailViewModel(
      makeSampleScene({ source: { code: "not_found", text: "Source not found." } }),
    );
    expect(l2Missing.source).toEqual({ code: "not_found", text: "Source not found." });
  });

  test("buildMoveSlotOptions produces coordinate-free choices grouped by branch for tree places", () => {
    const scene = GOLDEN_SCENES.get("calm")!;
    const moveGrid = buildMoveSlotOptions(scene, "lookup");
    expect(moveGrid.rows).toBe(1);
    expect(moveGrid.cols).toBe(6);
    expect(moveGrid.branches).toEqual([
      { branchId: "calm", branchName: "Catalog", startIndex: 0, count: 6 },
    ]);
    expect(moveGrid.options).toHaveLength(6);
    expect(moveGrid.options.filter(o => o.kind === "current").map(o => o.slot)).toEqual([
      { branchId: "calm", place: 0 },
    ]);
    expect(moveGrid.options.filter(o => o.kind === "occupied").map(o => o.label)).toEqual([
      "Swap with Catalog search",
    ]);
    expect(moveGrid.options.filter(o => o.kind === "free")).toHaveLength(2);
    for (const option of moveGrid.options) {
      expect(option.label).not.toMatch(/\d+\s*,\s*\d+/);
    }

    const treeScene = GOLDEN_SCENES.get("tree")!;
    const treeGrid = buildMoveSlotOptions(treeScene, "search");
    expect(treeGrid.branches.map(b => [b.branchId, b.branchName, b.count])).toEqual([
      ["records", "共享记录查阅和管理", 12],
      ["reports", "报告", 6],
      ["_unsorted", "未分类", 6],
    ]);
    expect(treeGrid.options.filter(o => o.kind === "free").map(o => o.slot)).toEqual([
      { branchId: "records", place: 2 },
      { branchId: "records", place: 7 },
      { branchId: "reports", place: 1 },
      { branchId: "_unsorted", place: 1 },
    ]);
  });
});

describe("navigation state machine L0 -> branch -> L1 -> L2, zoom_out order, and scene reconciliation", () => {
  const scene = GOLDEN_SCENES.get("failed")!;

  test("transitions L0 -> branch -> L1 -> L2, zoom_out follows L2 -> L1 -> branch -> map, and reconciles missing branches/features/samples", () => {
    let nav = initialBoardNav;
    expect(nav).toEqual({ level: "L0" });

    nav = reduceBoardNav(nav, { type: "select_branch", branchId: "failed" });
    expect(nav).toEqual({ level: "branch", branchId: "failed" });

    nav = reduceBoardNav(nav, { type: "select_feature", featureId: "move" });
    expect(nav).toEqual({ level: "L1", featureId: "move" });

    nav = reduceBoardNav(nav, { type: "select_sample", featureId: "move", sampleId: "replay" });
    expect(nav).toEqual({ level: "L2", featureId: "move", sampleId: "replay" });

    expect(reduceBoardNav(nav, { type: "reconcile", scene })).toEqual({
      level: "L2",
      featureId: "move",
      sampleId: "replay",
    });

    expect(reduceBoardNav({ level: "branch", branchId: "failed" }, { type: "reconcile", scene })).toEqual({
      level: "branch",
      branchId: "failed",
    });

    const withoutBranch = structuredClone(scene);
    withoutBranch.rail.branches = [];
    withoutBranch.map.branches = [];
    expect(
      reduceBoardNav({ level: "branch", branchId: "failed" }, { type: "reconcile", scene: withoutBranch }),
    ).toEqual({ level: "L0" });

    const withoutSample = structuredClone(scene);
    const moveFeat = withoutSample.rail.features.find(f => f.featureId === "move")!;
    moveFeat.samples.items = moveFeat.samples.items.filter(s => s.id !== "replay");
    expect(reduceBoardNav(nav, { type: "reconcile", scene: withoutSample })).toEqual({
      level: "L1",
      featureId: "move",
    });

    const withoutFeature = structuredClone(scene);
    withoutFeature.rail.features = withoutFeature.rail.features.filter(f => f.featureId !== "move");
    expect(reduceBoardNav(nav, { type: "reconcile", scene: withoutFeature })).toEqual({
      level: "L0",
    });

    // zoom_out order: L2 -> L1 -> branch -> map
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "L1", featureId: "move" });
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "branch", branchId: "failed" });
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "L0" });
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "L0" });

    // Also works when feature is in _unsorted
    const treeScene = GOLDEN_SCENES.get("tree")!;
    const fromL2 = stepOutBoardNav({ level: "L2", featureId: "import", sampleId: "sample" }, treeScene);
    expect(fromL2).toEqual({ level: "L1", featureId: "import" });
    const fromL1 = stepOutBoardNav(fromL2, treeScene);
    expect(fromL1).toEqual({ level: "branch", branchId: "_unsorted" });
    const fromBranch = stepOutBoardNav(fromL1, treeScene);
    expect(fromBranch).toEqual({ level: "L0" });
  });
});

describe("still-used helpers: Ask agent, drafting, WS debouncing, formatting", () => {
  test("buildAskAgentPromptFromScene and resolveAskAgentSessionId", () => {
    const scene = GOLDEN_SCENES.get("failed")!;
    expect(buildAskAgentPromptFromScene({ featureId: "move" }, scene)).toBe(
      "@Move a card\n1 of 2 samples failed.",
    );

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

  test("deriveDraftEligibleProfiles & findDraftSession", () => {
    const agents: AgentCatalogEntry[] = [
      { id: "claude", name: "Claude Code", available: true },
      { id: "codex", name: "Codex", available: false, reason: "npx not found" },
    ];
    const profiles: Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
    ];
    const eligible = deriveDraftEligibleProfiles(profiles, agents);
    expect(eligible.map(choice => choice.profile.id)).toEqual(["default:claude"]);
    expect(deriveDraftEligibleProfiles(profiles, [])).toEqual([]);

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
    ];
    expect(findDraftSession(sessions, "s-old")?.session.id).toBe("s-old");
    expect(findDraftSession(sessions, null)?.session.id).toBe("s-new");
  });

  test("WS board message parsing and debounced refetch", () => {
    const msgCurrent = parseBoardWsMessage({ type: "board", projectId: "proj-1", rev: 7 });
    const msgOther = parseBoardWsMessage({ type: "board", projectId: "proj-2", rev: 12 });
    expect(msgCurrent).toEqual({ type: "board", projectId: "proj-1", rev: 7 });
    expect(parseBoardWsMessage({ type: "run", projectId: "proj-1", rev: 1 })).toBeNull();
    expect(shouldRefetchBoardOnWsMessage(msgOther!, "proj-1")).toBe(false);
    expect(decideBoardRefetch(msgCurrent!, "proj-1")).toEqual({
      action: "schedule",
      projectId: "proj-1",
      rev: 7,
      delayMs: BOARD_REFETCH_DEBOUNCE_MS,
    });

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
    expect(refetcher.onWsMessage(msgCurrent!, "proj-1")).toBe(true);
    expect(refetcher.onWsMessage({ type: "board", projectId: "proj-1", rev: 8 }, "proj-1")).toBe(
      true,
    );
    expect(scheduled.size).toBe(1);
    [...scheduled.values()][0]!.cb();
    expect(refetched).toEqual(["proj-1"]);
  });

  test("formatBoardTimestamp and formatSceneLastRunText format ISO timestamps into local short date-time", () => {
    expect(formatBoardTimestamp("2026-11-26T11:05:21.404Z", { timeZone: "Asia/Shanghai" })).toBe(
      "Nov 26, 19:05",
    );
    expect(formatBoardTimestamp("2026-11-26T11:05:21.404Z", { timeZone: "UTC" })).toBe(
      "Nov 26, 11:05",
    );
    expect(formatBoardTimestamp("2026-11-26T16:05:00.000Z", { timeZone: "Asia/Shanghai" })).toBe(
      "Nov 27, 00:05",
    );
    expect(formatBoardTimestamp("2026-01-05T00:05:00.000Z", { timeZone: "Asia/Shanghai" })).toBe(
      "Jan 5, 08:05",
    );
    expect(formatBoardTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatBoardTimestamp("")).toBe("");

    expect(
      formatSceneLastRunText(
        "Last run failed (exit 1) · abcdef0 · 2026-11-26T11:05:21.404Z · 9 results · Error: timed out",
        "2026-11-26T11:05:21.404Z",
        { timeZone: "Asia/Shanghai" },
      ),
    ).toBe("Last run failed (exit 1) · abcdef0 · Nov 26, 19:05 · 9 results · Error: timed out");

    expect(
      formatSceneLastRunText(
        "Last run completed · abcdef0 · 2 results",
        "2026-11-26T11:05:21.404Z",
        { timeZone: "UTC" },
      ),
    ).toBe("Last run completed · abcdef0 · 2 results");
  });

  test("formatDurationMs, formatShortSha, and parseBoardTestRunResponse", () => {
    expect(formatDurationMs(6.936999999999999)).toBe("6.9 ms");
    expect(formatDurationMs(75000)).toBe("1m 15s");
    expect(formatDurationMs(-1)).toBe("—");
    expect(formatShortSha("abcdef012345")).toBe("abcdef0");
    expect(formatShortSha(undefined)).toBe("—");
    expect(parseBoardTestRunResponse({ runId: "run-1" })).toEqual({ runId: "run-1" });
    expect(parseBoardTestRunResponse({ runId: "" })).toBeNull();
  });
});
