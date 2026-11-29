import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  boardSampleSceneSchema,
  boardSceneSchema,
  boardSchema,
  compileBoardScene,
  SAMPLE_PITCH,
  SAMPLE_Y_OFFSET,
  type BoardIntent,
  type BoardSampleScene,
  type BoardScene,
  type BoardView,
  type Profile,
} from "@ygg/protocol";
import { createApiClient } from "../api/client.js";
import {
  BOARD_CONFLICT_NOTICE,
  BOARD_EDGE_WEIGHT_WIDTH_PX,
  BOARD_HEADER_HEIGHT_PX,
  BOARD_MAP_PADDING_X_PX,
  BOARD_MAX_PX_PER_GU,
  BOARD_MIN_PX_PER_GU,
  BOARD_RAIL_WIDTH_PX,
  BOARD_REFETCH_DEBOUNCE_MS,
  BOARD_TOPBAR_HEIGHT_PX,
  BOARD_TRUNK_LINE_HEIGHT_PX,
  buildAskAgentPromptFromScene,
  buildBoardHeaderViewModel,
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildEdgeViewModels,
  buildFeatureNodeViewModels,
  buildHudViewModel,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  buildMoveSlotOptions,
  buildTrunkNodeViewModel,
  buildTrunkSentence,
  collectAllSceneIntents,
  collectRenderedControlIntents,
  computeBoardAreas,
  computeHighlightedPath,
  computeSampleTooltipPosition,
  computeTreeTabIndices,
  createDebouncedBoardRefetcher,
  decideBoardRefetch,
  deriveDraftEligibleProfiles,
  dispatchBoardIntent,
  findDraftSession,
  formatBoardTimestamp,
  formatDurationMs,
  formatSceneLastRunText,
  formatShortSha,
  getEdgeStrokeWidthPx,
  getLayerVisual,
  getSampleDotVisual,
  getStatusVisual,
  getTreeNodeActivationIntent,
  initialBoardNav,
  layoutBoardScene,
  mergeBoardViewportMeasurement,
  moveDialogFocus,
  moveTreeFocus,
  parseBoardTestRunResponse,
  parseBoardWsMessage,
  readBoardViewportMeasurement,
  reconcileTreeFocus,
  reduceBoardNav,
  resolveAskAgentSessionId,
  resolveBoardLayoutInput,
  resolveSalience,
  resolveSampleMetadata,
  sampleNodeKey,
  shouldRefetchBoardOnWsMessage,
  stepOutBoardNav,
  treeNodeKey,
  type BoardIntentApi,
  type BoardIntentContext,
  type BoardLens,
  type BoardLevel,
  type BoardNavState,
  type SampleDotShape,
  type SceneStatusCode,
  type StatusVisual,
  type TreeNodeId,
} from "./board.js";
import type { AgentCatalogEntry } from "./catalog.js";

const FIXTURE_NAMES = [
  "calm",
  "stale-reasons",
  "failed",
  "busy",
  "twelve",
  "tree",
  "dense",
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

function loadGoldenView(name: (typeof FIXTURE_NAMES)[number]): BoardView {
  const fixturePath = resolve(
    import.meta.dir,
    "../../../../packages/protocol/fixtures/board-scene",
    name,
    "view.json",
  );
  return JSON.parse(readFileSync(fixturePath, "utf8")) as BoardView;
}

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

describe("Scene v3 samples, dense wrapping, and tree gaps (SC1)", () => {
  test("every golden map.features[].samples[] entry renders once at point * scale with distinct crisp dot glyphs", () => {
    const expectedShapes: Record<SceneStatusCode, SampleDotShape> = {
      failed: "cross",
      stale: "triangle",
      passed_unfalsified: "hollow-ring-tick",
      untested: "small-hollow-ring",
      passed_verified: "solid-ring-tick",
    };

    expect(getSampleDotVisual("failed").sizePx).toBeGreaterThan(getSampleDotVisual("stale").sizePx);
    expect(getSampleDotVisual("untested").sizePx).toBeLessThan(
      getSampleDotVisual("passed_unfalsified").sizePx,
    );
    expect(getSampleDotVisual("passed_unfalsified").filled).toBe(false);

    for (const [name, scene] of GOLDEN_SCENES) {
      const layout = layoutBoardScene(scene, 1280, "L0", "all");
      const featureVms = buildFeatureNodeViewModels(scene, "all");

      expect(layout.features).toHaveLength(scene.map.features.length);
      expect(featureVms).toHaveLength(scene.map.features.length);

      for (let fIdx = 0; fIdx < scene.map.features.length; fIdx += 1) {
        const rawFeature = scene.map.features[fIdx]!;
        const posFeature = layout.features[fIdx]!;
        const vmFeature = featureVms[fIdx]!;

        expect(posFeature.samples).toHaveLength(rawFeature.samples.length);
        expect(vmFeature.samples).toHaveLength(rawFeature.samples.length);

        const seenIds = new Set<string>();
        for (let sIdx = 0; sIdx < rawFeature.samples.length; sIdx += 1) {
          const rawSample = rawFeature.samples[sIdx]!;
          const posSample = posFeature.samples[sIdx]!;
          const vmSample = vmFeature.samples[sIdx]!;

          expect(seenIds.has(rawSample.sampleId)).toBe(false);
          seenIds.add(rawSample.sampleId);

          expect(posSample.sampleId).toBe(rawSample.sampleId);
          expect(posSample.guPoint).toEqual(rawSample.point);
          expect(posSample.pxPoint.x).toBeCloseTo(
            layout.origin.x + (rawSample.point.x - scene.map.bounds.x) * layout.pxPerGu,
            8,
          );
          expect(posSample.pxPoint.y).toBeCloseTo(
            layout.origin.y + (rawSample.point.y - scene.map.bounds.y) * layout.pxPerGu,
            8,
          );
          expect(Math.abs(posSample.alignedPoint.x - posSample.pxPoint.x)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(posSample.alignedPoint.y - posSample.pxPoint.y)).toBeLessThanOrEqual(0.5);

          expect(vmSample.dotVisual.shape, `${name}:${rawFeature.featureId}:${rawSample.sampleId}`).toBe(
            expectedShapes[rawSample.status.code],
          );
          expect(vmSample.dotVisual.filled).toBe(false);
        }
      }
    }
  });

  test("dense golden renders all 50 samples and highlights the late failed sample check-49 as urgent cross", () => {
    const dense = GOLDEN_SCENES.get("dense")!;
    const layout = layoutBoardScene(dense, 1280, "L0", "all");
    const vmsAll = buildFeatureNodeViewModels(dense, "all");
    const vmsAttention = buildFeatureNodeViewModels(dense, "attention");

    const posChecks = layout.features.find(f => f.featureId === "checks")!;
    const vmChecksAll = vmsAll.find(f => f.featureId === "checks")!;
    const vmChecksAtt = vmsAttention.find(f => f.featureId === "checks")!;

    expect(posChecks.samples).toHaveLength(50);
    expect(vmChecksAll.samples).toHaveLength(50);

    const posLate = posChecks.samples.find(s => s.sampleId === "check-49")!;
    const vmLateAll = vmChecksAll.samples.find(s => s.sampleId === "check-49")!;
    const vmLateAtt = vmChecksAtt.samples.find(s => s.sampleId === "check-49")!;

    expect(posLate.place).toBe(49);
    expect(posLate.guPoint).toEqual({ x: 17.75, y: 2.55 });
    expect(posLate.pxPoint.x).toBeCloseTo(layout.origin.x + 17.75 * layout.pxPerGu, 8);
    expect(posLate.pxPoint.y).toBeCloseTo(layout.origin.y + 2.55 * layout.pxPerGu, 8);
    expect(vmLateAll.dotVisual).toMatchObject({ shape: "cross", tone: "danger", filled: false });
    expect(vmLateAll.effectiveSalience).toBe("urgent");
    expect(vmLateAtt.effectiveSalience).toBe("urgent");

    // Earlier passing samples become quiet beside urgent check-49
    expect(vmChecksAll.samples[0]!.effectiveSalience).toBe("quiet");
    expect(vmChecksAtt.samples[0]!.effectiveSalience).toBe("quiet");
  });

  test("tree golden leaves gap row empty space with no feature or samples", () => {
    const tree = GOLDEN_SCENES.get("tree")!;
    const layout = layoutBoardScene(tree, 1280, "L0", "all");

    const recordsFeatures = layout.features.filter(f => f.branchId === "records");
    expect(recordsFeatures.map(f => f.place)).toEqual([0, 1, 3, 4, 5, 6]);

    // Gap at place 2 occupies gu y = [3, 4.5) in records
    const gapPlace = layout.freePlaces.find(
      fp => fp.slot.branchId === "records" && fp.slot.place === 2,
    );
    expect(gapPlace?.guRect).toEqual({ x: 11.4, y: 3, w: 5.6, h: 1.5 });

    for (const feature of layout.features) {
      expect(feature.guRect.y).not.toBe(3);
      for (const sample of feature.samples) {
        expect(sample.guPoint.y < 3 || sample.guPoint.y >= 4.5).toBe(true);
      }
    }
  });
});

describe("BoardScene v3 layout conformance (§3, §4.2, §5, §8)", () => {
  test("trunk, branch, and feature rects plus sample points are identical across L0, branch, L1, L2 and both lenses with no horizontal scroll at widths >= 1100px", () => {
    const levels: readonly BoardLevel[] = ["L0", "branch", "L1", "L2"];
    const lenses: readonly BoardLens[] = ["all", "attention"];
    const widths = [1100, 1150, 1280, 1440, 1600, 1920];

    for (const [name, scene] of GOLDEN_SCENES) {
      for (const width of widths) {
        for (const gutter of [0, 15]) {
          const baseline = layoutBoardScene(scene, width, "L0", "all", {
            scrollbarGutterPx: gutter,
          });

          expect(baseline.areas.railVisible).toBe(true);
          expect(baseline.areas.railOverlaysMap).toBe(false);
          expect(baseline.areas.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
          expect(baseline.areas.mapArea.x + baseline.areas.mapArea.width).toBeLessThanOrEqual(
            baseline.areas.railArea.x,
          );
          expect(baseline.pxPerGu, `${name} ${width}px g=${gutter}`).toBeGreaterThanOrEqual(
            BOARD_MIN_PX_PER_GU,
          );
          expect(baseline.pxPerGu, `${name} ${width}px g=${gutter}`).toBeLessThanOrEqual(
            BOARD_MAX_PX_PER_GU,
          );
          expect(baseline.canvas.widthPx, `${name} ${width}px g=${gutter} canvas fits`).toBeLessThanOrEqual(
            baseline.areas.mapArea.clientWidth,
          );

          expect(baseline.trunkNode.guRect).toEqual(scene.map.trunkNode.rect);
          expect(baseline.trunkNode.pxRect.left + baseline.trunkNode.pxRect.width).toBeLessThanOrEqual(
            baseline.areas.mapArea.clientWidth,
          );
          expect(baseline.branches).toHaveLength(scene.map.branches.length);
          expect(baseline.features).toHaveLength(scene.map.features.length);
          expect(baseline.edges).toHaveLength(scene.map.edges.length);

          for (const branch of baseline.branches) {
            expect(branch.pxRect.left + branch.pxRect.width).toBeLessThanOrEqual(
              baseline.areas.mapArea.clientWidth,
            );
          }

          for (const feature of baseline.features) {
            expect(feature.pxRect.left + feature.pxRect.width).toBeLessThanOrEqual(
              baseline.areas.mapArea.clientWidth,
            );
            for (const sample of feature.samples) {
              expect(sample.pxPoint.x).toBeLessThanOrEqual(baseline.canvas.widthPx);
            }
          }

          for (const level of levels) {
            for (const lens of lenses) {
              const current = layoutBoardScene(scene, width, level, lens, {
                scrollbarGutterPx: gutter,
              });
              expect(current, `${name} ${width}px g=${gutter} ${level} ${lens}`).toEqual(baseline);
            }
          }
        }
      }
    }
  });

  test("rail never overlays or shrinks the map area at branch level and layout measures before first paint", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    for (const [name, scene] of GOLDEN_SCENES) {
      for (const width of [1100, 1280, 1440]) {
        const atL0 = computeBoardAreas(width, "L0");
        const atBranch = computeBoardAreas(width, "branch");
        expect(atBranch, `${name} ${width}px areas`).toEqual(atL0);
        expect(atBranch.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
      }
    }

    const bodyRule = cssRules.get(".board-body");
    expect(bodyRule?.get("display")).toBe("flex");
    expect(bodyRule?.get("flex-direction")).toBe("row");

    const railRule = cssRules.get(".board-rail-pane");
    expect(railRule?.get("width")).toBe(`min(${BOARD_RAIL_WIDTH_PX}px, 50%)`);
    expect(railRule?.get("flex-shrink")).toBe("0");
    expect(railRule?.get("position")).not.toBe("absolute");
    expect(railRule?.get("position")).not.toBe("fixed");

    expect(cssRules.get(".board-map-pane")?.get("overflow-x")).toBe("hidden");
    expect(cssRules.get(".board-map-pane")?.get("scrollbar-gutter")).toBe("stable");

    for (const selector of cssRules.keys()) {
      expect(selector).not.toContain('data-zoom-level="branch"');
      expect(selector).not.toContain("data-zoom-level='branch'");
    }

    expect(boardViewText).toContain('<aside\n          className="board-rail-pane"');
    expect(boardViewText).toContain("useLayoutEffect");
    expect(boardViewText).toContain("readBoardViewportMeasurement");
    expect(boardViewText).toContain("resolveBoardLayoutInput");
    expect(boardViewText).toContain("ResizeObserver");
    expect(boardViewText).toContain("mapClientWidthPx");
    expect(boardViewText).not.toContain("useState(1280)");

    const layoutMemoMatch = boardViewText.match(
      /const layout = useMemo\([\s\S]*?\n  \}, \[([^\]]*)\]\);/u,
    );
    expect(layoutMemoMatch?.[1]?.trim()).toBe("scene, viewport");

    expect(resolveBoardLayoutInput(null)).toBeNull();
    expect(resolveBoardLayoutInput({ containerWidthPx: 0, mapClientWidthPx: 940 })).toBeNull();
    expect(resolveBoardLayoutInput({ containerWidthPx: 1280, mapClientWidthPx: 0 })).toBeNull();
    expect(
      readBoardViewportMeasurement({ clientWidth: 1280.9 }, { clientWidth: 925.4 }),
    ).toEqual({
      containerWidthPx: 1280,
      mapClientWidthPx: 925,
    });

    const initial = { containerWidthPx: 1280, mapClientWidthPx: 925 };
    expect(mergeBoardViewportMeasurement(initial, null)).toBe(initial);
    expect(
      mergeBoardViewportMeasurement(initial, { containerWidthPx: 1280, mapClientWidthPx: 925 }),
    ).toBe(initial);
  });

  test("board header keeps height constant across L0, branch, L1, L2 with long titles", () => {
    const longFeatureTitle = "Trust each sample's pass, fail, stale or untested status";
    const longSampleText =
      "A request with no token or from another site's Origin gets 401/403 and never touches any project.";
    const longTwelve = structuredClone(GOLDEN_SCENES.get("twelve")!);
    longTwelve.map.features[0]!.name = longFeatureTitle;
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
    for (const level of ["branch", "L1", "L2"] as const) {
      expect(
        computeRenderedHeaderHeightPx(
          cssRules,
          boardViewText,
          1280,
          level,
          longFeatureTitle,
          longSampleText,
        ),
      ).toBe(topL0);
    }

    const sampleScene = makeSampleScene({
      featureId: "feature-1",
      id: "sample-1",
      text: longSampleText,
      intents: [
        { code: "zoom_to_feature", params: { featureId: "feature-1" }, enabled: true, disabledReason: null },
        { code: "zoom_out", enabled: true, disabledReason: null },
        {
          code: "ask_agent",
          params: { anchor: { featureId: "feature-1", sampleId: "sample-1" } },
          enabled: true,
          disabledReason: null,
        },
      ],
    });

    const base = buildBoardHeaderViewModel(longTwelve, { level: "L0" }, "all");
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

    for (const vm of [base, branchHeader, l1, l2]) {
      expect(vm.breadcrumbLineCount).toBe(1);
      expect(vm.rowCount).toBe(2);
      expect(vm.heightPx).toBe(BOARD_HEADER_HEIGHT_PX);
      expect(vm.hud).toEqual(base.hud);
    }
    expect(l2.breadcrumbs.map(c => c.kind)).toEqual(["root", "branch", "feature", "sample"]);
  });

  test("feature and branch nodes are lightweight text (not cards), feature nodes stay <= 2 lines, and trunk node shows project name while trunk sentence omits it", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);

    // Feature and branch nodes have no heavy card boxes
    expect(cssRules.get(".board-tree-branch")?.get("border")).toBe("0");
    expect(cssRules.get(".board-tree-branch")?.get("background")).toBe("transparent");
    expect(cssRules.get(".board-tree-feature")?.get("border")).toBe("0");
    expect(cssRules.get(".board-tree-feature")?.get("background")).toBe("transparent");
    expect(cssRules.get(".board-tree-trunk")?.get("border")).toBe("0");
    expect(cssRules.get(".board-tree-trunk")?.get("background")).toBe("transparent");
    expect(cssRules.get(".board-tree-feature-name")?.get("-webkit-line-clamp")).toBe("2");
    expect(cssRules.get(".board-tree-feature.has-signal .board-tree-feature-name")?.get("-webkit-line-clamp")).toBe("1");

    // Trunk node shows project name; trunk sentence has no project name prefix
    for (const name of ["calm", "failed", "busy", "twelve", "tree", "dense"] as const) {
      const scene = GOLDEN_SCENES.get(name)!;
      const trunkSentence = buildTrunkSentence(scene);
      expect(trunkSentence).toBe(scene.map.trunk);
      expect(trunkSentence).not.toContain("Yggdrasill");

      const trunkNode = buildTrunkNodeViewModel(scene, "all", "Yggdrasill");
      expect(trunkNode.label).toBe("Yggdrasill");
      expect(trunkNode.selectIntent?.code).toBe("zoom_to_map");
    }
    expect(buildTrunkSentence(GOLDEN_SCENES.get("stale-reasons")!)).toBeNull();

    for (const [name, scene] of GOLDEN_SCENES) {
      const features = buildFeatureNodeViewModels(scene, "all");
      expect(features).toHaveLength(scene.map.features.length);

      for (let i = 0; i < scene.map.features.length; i += 1) {
        const raw = scene.map.features[i]!;
        const vm = features[i]!;
        expect(vm.visibleLines.length, `${name}:${raw.featureId}`).toBeLessThanOrEqual(2);
        expect(vm.visibleLines).toHaveLength(raw.signal ? 2 : 1);
        expect(vm.visibleLines[0]).toMatchObject({
          line: 1,
          kind: "title_status",
          title: raw.name,
          status: { token: raw.status, display: "symbol_only", visibleText: null },
        });
        if (raw.signal) {
          expect(vm.visibleLines[1]).toEqual({ line: 2, kind: "signal", signal: raw.signal });
        }

        const detail = scene.rail.features.find(f => f.featureId === raw.featureId);
        if (detail?.summary?.trim()) {
          expect(JSON.stringify(vm.visibleLines)).not.toContain(detail.summary.trim());
        }
      }
    }
  });

  test("lenses change salience only, inference never emits a layer label, stale samples always show reasons, and every control emits a scene intent", () => {
    const busy = GOLDEN_SCENES.get("busy")!;
    const allFeatures = buildFeatureNodeViewModels(busy, "all");
    const attFeatures = buildFeatureNodeViewModels(busy, "attention");
    expect(allFeatures.find(f => f.featureId === "archive")?.effectiveSalience).toBe("normal");
    expect(attFeatures.find(f => f.featureId === "archive")?.effectiveSalience).toBe("quiet");
    expect(attFeatures.find(f => f.featureId === "cache")?.effectiveSalience).toBe("active");
    expect(attFeatures.find(f => f.featureId === "filter")?.effectiveSalience).toBe("changed");
    expect(resolveSalience("urgent", "attention")).toBe("urgent");

    for (const [name, scene] of GOLDEN_SCENES) {
      // No layer label for inference; every stale sample shows a reason in L1 & tooltip
      for (const feature of scene.rail.features) {
        const l1 = buildL1RailViewModel(scene, feature.featureId)!;
        for (const item of [...l1.behaviours.items, ...l1.samples.items]) {
          if (item.layer.code === "inference" || item.layer.code === "intent") {
            expect(item.layer.visibleLabel, `${name}:${feature.featureId}:${item.id}`).toBeNull();
          } else {
            expect(item.layer.visibleLabel, `${name}:${feature.featureId}:${item.id}`).not.toBeNull();
          }
        }
        for (const sample of l1.samples.items) {
          if (sample.status.token.code === "stale") {
            expect(sample.reasons.length, `${name}:${feature.featureId}:${sample.id}`).toBeGreaterThan(0);
            expect(sample.reasons[0]!.text.trim().length).toBeGreaterThan(0);
            const tooltipMeta = resolveSampleMetadata(scene, feature.featureId, sample.id)!;
            expect(tooltipMeta.primaryReason?.trim().length).toBeGreaterThan(0);
          }
        }
      }

      // Every rendered interactive control emits an intent listed verbatim in the scene
      const sceneIntents = collectAllSceneIntents(scene);
      for (const lens of ["all", "attention"] as const) {
        for (const intent of collectRenderedControlIntents(scene, { level: "L0" }, lens)) {
          expect(sceneIntents, `${name} L0 ${intent.code}`).toContainEqual(intent);
        }
        for (const branch of scene.rail.branches) {
          for (const intent of collectRenderedControlIntents(
            scene,
            { level: "branch", branchId: branch.branchId },
            lens,
          )) {
            expect(sceneIntents, `${name} branch ${branch.branchId} ${intent.code}`).toContainEqual(intent);
          }
        }
        for (const feature of scene.rail.features) {
          for (const intent of collectRenderedControlIntents(
            scene,
            { level: "L1", featureId: feature.featureId },
            lens,
          )) {
            expect(sceneIntents, `${name} L1 ${feature.featureId} ${intent.code}`).toContainEqual(intent);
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
            for (const intent of collectRenderedControlIntents(
              scene,
              { level: "L2", featureId: feature.featureId, sampleId: sample.id },
              lens,
              sampleScene,
            )) {
              expect(allWithL2, `${name} L2 ${feature.featureId}:${sample.id} ${intent.code}`).toContainEqual(
                intent,
              );
            }
          }
        }
      }
    }

    expect(getStatusVisual("passed_unfalsified")).toMatchObject({
      tone: "positive",
      symbol: "hollow-tick",
      filled: false,
      borderStyle: "dashed",
    });
    expect(getLayerVisual({ code: "inference", text: null })).toEqual({
      code: "inference",
      visibleLabel: null,
      railStyle: "dotted",
    });
  });
});

describe("Edges, cubic control points, weightClass widths, and twigs (SC3)", () => {
  test("edges compute C (mx, y1), (mx, y2) control points, apply weightClass widths 1.5/2.5/4/6, and twigs match scene numerically", () => {
    expect(BOARD_EDGE_WEIGHT_WIDTH_PX).toEqual({ 1: 1.5, 2: 2.5, 3: 4, 4: 6 });
    expect(getEdgeStrokeWidthPx(1)).toBe(1.5);
    expect(getEdgeStrokeWidthPx(2)).toBe(2.5);
    expect(getEdgeStrokeWidthPx(3)).toBe(4);
    expect(getEdgeStrokeWidthPx(4)).toBe(6);

    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);
    const edgeRule = cssRules.get(".board-tree-edge");
    const sharedRule = cssRules.get(".board-tree-edge,\n.board-tree-twig") ?? cssRules.get(".board-tree-edge, .board-tree-twig");
    expect(sharedRule?.get("stroke") ?? edgeRule?.get("stroke")).toBe("var(--border-strong)");
    expect(sharedRule?.get("fill") ?? edgeRule?.get("fill")).toBe("none");

    const dense = GOLDEN_SCENES.get("dense")!;
    const denseLayout = layoutBoardScene(dense, 1280, "L0", "all");

    expect(denseLayout.edges).toHaveLength(4);
    const trunkToWork = denseLayout.edges.find(
      e => e.kind === "trunk_branch" && e.branchId === "work",
    )!;
    expect(trunkToWork.weightClass).toBe(4);
    expect(trunkToWork.strokeWidthPx).toBe(6);
    expect(trunkToWork.gu.from).toEqual({ x: 2.6, y: 4 });
    expect(trunkToWork.gu.to).toEqual({ x: 4.6, y: 3 });
    expect(trunkToWork.gu.mx).toBeCloseTo(3.6, 10);
    expect(trunkToWork.gu.cp1.x).toBe(trunkToWork.gu.mx);
    expect(trunkToWork.gu.cp1.y).toBe(4);
    expect(trunkToWork.gu.cp2.x).toBe(trunkToWork.gu.mx);
    expect(trunkToWork.gu.cp2.y).toBe(3);
    expect(trunkToWork.gu.pathD).toBe(
      `M 2.6 4 C ${trunkToWork.gu.mx} 4, ${trunkToWork.gu.mx} 3, 4.6 3`,
    );
    expect(trunkToWork.px.mx).toBeCloseTo(
      (trunkToWork.px.from.x + trunkToWork.px.to.x) / 2,
      8,
    );
    expect(trunkToWork.px.cp1).toEqual({ x: trunkToWork.px.mx, y: trunkToWork.px.from.y });
    expect(trunkToWork.px.cp2).toEqual({ x: trunkToWork.px.mx, y: trunkToWork.px.to.y });

    const reviewEdge = denseLayout.edges.find(
      e => e.kind === "trunk_branch" && e.branchId === "review",
    )!;
    expect(reviewEdge.weightClass).toBe(1);
    expect(reviewEdge.strokeWidthPx).toBe(1.5);

    // Twigs on `checks` include both row segments and the vertical wrap connector at x=17.25
    const checksLayout = denseLayout.features.find(f => f.featureId === "checks")!;
    expect(checksLayout.twigs).toHaveLength(3);
    expect(checksLayout.twigs.map(t => ({ from: t.guFrom, to: t.guTo }))).toEqual(
      dense.map.features[0]!.twigs,
    );
    expect(checksLayout.twigs[2]!.pxFrom.x).toBeCloseTo(
      denseLayout.origin.x + 17.25 * denseLayout.pxPerGu,
      8,
    );
    expect(checksLayout.twigs[2]!.pxFrom.y).toBeCloseTo(
      denseLayout.origin.y + 0.75 * denseLayout.pxPerGu,
      8,
    );
    expect(checksLayout.twigs[2]!.pxTo.y).toBeCloseTo(
      denseLayout.origin.y + 2.25 * denseLayout.pxPerGu,
      8,
    );

    // Check all 4 weightClasses (1..4) in a single compiled scene
    const makeSamples = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `s-${idx}`,
        text: `Sample ${idx}`,
        layer: "intent" as const,
        status: "passed_unfalsified" as const,
        reasons: [],
        place: idx,
      }));
    const multiWeightScene = compileBoardScene({
      head: "a".repeat(40),
      boardRev: 1,
      branches: [
        { id: "b1", name: "B1" },
        { id: "b2", name: "B2" },
        { id: "b3", name: "B3" },
        { id: "b4", name: "B4" },
      ],
      features: [
        { id: "f1", title: "F1", branchId: "b1", place: 0, paths: [], behaviours: [], samples: makeSamples(3), status: "passed_unfalsified", changedSinceSeen: false, active: false },
        { id: "f2", title: "F2", branchId: "b2", place: 0, paths: [], behaviours: [], samples: makeSamples(10), status: "passed_unfalsified", changedSinceSeen: false, active: false },
        { id: "f3", title: "F3", branchId: "b3", place: 0, paths: [], behaviours: [], samples: makeSamples(25), status: "passed_unfalsified", changedSinceSeen: false, active: false },
        { id: "f4", title: "F4", branchId: "b4", place: 0, paths: [], behaviours: [], samples: makeSamples(42), status: "passed_unfalsified", changedSinceSeen: false, active: false },
      ],
      unlinked: { files: [], commits: [] },
      coverageGap: { count: 0, paths: [] },
      sinceLastSeen: null,
    });
    const multiLayout = layoutBoardScene(multiWeightScene, 1280, "L0", "all");
    expect(
      multiLayout.edges
        .filter(e => e.kind === "branch_feature")
        .map(e => [e.featureId, e.weightClass, e.strokeWidthPx]),
    ).toEqual([
      ["f1", 1, 1.5],
      ["f2", 2, 2.5],
      ["f3", 3, 4],
      ["f4", 4, 6],
    ]);

    const edgeVms = buildEdgeViewModels(multiWeightScene, "all");
    expect(edgeVms.map(e => e.strokeWidthPx)).toEqual([1.5, 2.5, 4, 6, 1.5, 2.5, 4, 6]);
  });
});

describe("Tree interaction: sample hover/focus, path-to-trunk highlight, roving tab stop, arrow keys, and Esc (SC4)", () => {
  test("resolveSampleMetadata pulls text, status, and primary reason from rail by id pair and positions tooltip inside canvas", () => {
    const staleScene = GOLDEN_SCENES.get("stale-reasons")!;
    const meta = resolveSampleMetadata(staleScene, "bindings", "binding")!;
    expect(meta.text).toBe("Rebuild a stale binding.");
    expect(meta.status.token).toEqual({ code: "stale", text: "stale" });
    expect(meta.primaryReason).toBe("The test changed after it was bound.");
    expect(meta.detailLine).toBe("The test changed after it was bound.");
    expect(meta.ariaLabel).toContain("Rebuild a stale binding.");
    expect(meta.ariaLabel).toContain("stale");
    expect(meta.ariaLabel).toContain("The test changed after it was bound.");

    const dense = GOLDEN_SCENES.get("dense")!;
    const denseLate = resolveSampleMetadata(dense, "checks", "check-49")!;
    expect(denseLate.text).toBe("Checks check-49");
    expect(denseLate.status.token.code).toBe("failed");
    expect(denseLate.detailLine).toBe("The test failed.");

    const tree = GOLDEN_SCENES.get("tree")!;
    const treeSearch = resolveSampleMetadata(tree, "search", "sample")!;
    expect(treeSearch.text).toBe("在目录中搜索记录");
    expect(treeSearch.primaryReason).toBe("功能代码在测试运行后发生了变化。");

    expect(computeSampleTooltipPosition({ x: 800, y: 30 }, { widthPx: 900, heightPx: 300 })).toMatchObject({
      alignX: "right",
      placeY: "below",
    });
    expect(computeSampleTooltipPosition({ x: 300, y: 180 }, { widthPx: 900, heightPx: 300 })).toMatchObject({
      alignX: "left",
      placeY: "above",
    });
  });

  test("computeHighlightedPath highlights the full path from sample/feature/branch to trunk", () => {
    const tree = GOLDEN_SCENES.get("tree")!;

    const samplePath = computeHighlightedPath(tree, {
      kind: "sample",
      featureId: "edit",
      sampleId: "sample",
    });
    expect(samplePath.trunk).toBe(true);
    expect([...samplePath.branchIds]).toEqual(["records"]);
    expect([...samplePath.featureIds]).toEqual(["edit"]);
    expect([...samplePath.sampleKeys]).toEqual([sampleNodeKey("edit", "sample")]);
    expect([...samplePath.twigFeatureIds]).toEqual(["edit"]);
    expect([...samplePath.edgeKeys]).toEqual([
      "trunk_branch:records",
      "branch_feature:edit",
    ]);

    const featurePath = computeHighlightedPath(tree, { kind: "feature", featureId: "report" });
    expect(featurePath.trunk).toBe(true);
    expect([...featurePath.branchIds]).toEqual(["reports"]);
    expect([...featurePath.featureIds]).toEqual(["report"]);
    expect(featurePath.twigFeatureIds.size).toBe(0);
    expect([...featurePath.edgeKeys]).toEqual([
      "trunk_branch:reports",
      "branch_feature:report",
    ]);

    const branchPath = computeHighlightedPath(tree, { kind: "branch", branchId: "_unsorted" });
    expect(branchPath.trunk).toBe(true);
    expect([...branchPath.branchIds]).toEqual(["_unsorted"]);
    expect(branchPath.featureIds.size).toBe(0);
    expect([...branchPath.edgeKeys]).toEqual(["trunk_branch:_unsorted"]);

    const emptyPath = computeHighlightedPath(tree, null);
    expect(emptyPath.trunk).toBe(false);
    expect(emptyPath.edgeKeys.size).toBe(0);
  });

  test("tree has exactly one Tab stop, arrow keys traverse parent/child/siblings/samples, Enter activates node intent, Esc zooms out, and all nodes have aria names", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      const trunkVm = buildTrunkNodeViewModel(scene, "all", "Yggdrasill");
      const branchVms = buildBranchNodeViewModels(scene, "all");
      const featureVms = buildFeatureNodeViewModels(scene, "all");

      expect(trunkVm.ariaLabel.length, `${name} trunk aria`).toBeGreaterThan(0);
      for (const branch of branchVms) {
        expect(branch.ariaLabel.length, `${name} branch ${branch.branchId}`).toBeGreaterThan(0);
      }
      for (const feature of featureVms) {
        expect(feature.ariaLabel.length, `${name} feature ${feature.featureId}`).toBeGreaterThan(0);
        for (const sample of feature.samples) {
          expect(sample.ariaLabel.length, `${name} sample ${sample.sampleId}`).toBeGreaterThan(0);
        }
      }

      const tabIndices = computeTreeTabIndices(scene, { kind: "trunk" });
      const zeroCount = [...tabIndices.values()].filter(v => v === 0).length;
      expect(zeroCount, `${name} single Tab stop`).toBe(1);
    }

    const dense = GOLDEN_SCENES.get("dense")!;
    let focus: TreeNodeId = { kind: "trunk" };
    expect(getTreeNodeActivationIntent(dense, focus)?.code).toBe("zoom_to_map");

    // ArrowRight: trunk -> first branch -> first feature -> first sample -> next sample
    focus = moveTreeFocus(dense, focus, "ArrowRight");
    expect(focus).toEqual({ kind: "branch", branchId: "work" });
    expect(getTreeNodeActivationIntent(dense, focus)?.code).toBe("zoom_to_branch");

    // ArrowDown on branch -> sibling branch "review", ArrowUp back to "work"
    expect(moveTreeFocus(dense, focus, "ArrowDown")).toEqual({ kind: "branch", branchId: "review" });
    expect(moveTreeFocus(dense, { kind: "branch", branchId: "review" }, "ArrowUp")).toEqual({
      kind: "branch",
      branchId: "work",
    });

    focus = moveTreeFocus(dense, focus, "ArrowRight");
    expect(focus).toEqual({ kind: "feature", featureId: "checks" });
    expect(getTreeNodeActivationIntent(dense, focus)?.code).toBe("zoom_to_feature");

    focus = moveTreeFocus(dense, focus, "ArrowRight");
    expect(focus).toEqual({ kind: "sample", featureId: "checks", sampleId: "check-0" });
    expect(getTreeNodeActivationIntent(dense, focus)?.code).toBe("zoom_to_sample");

    // Single Tab stop moves with roving focus
    const denseTabs = computeTreeTabIndices(dense, focus);
    expect(denseTabs.get(treeNodeKey(focus))).toBe(0);
    expect([...denseTabs.values()].filter(v => v === 0)).toHaveLength(1);

    // ArrowRight / ArrowDown advance across samples in the twig; ArrowUp / ArrowLeft step back
    focus = moveTreeFocus(dense, focus, "ArrowRight");
    expect(focus).toEqual({ kind: "sample", featureId: "checks", sampleId: "check-1" });
    focus = moveTreeFocus(dense, focus, "ArrowDown");
    expect(focus).toEqual({ kind: "sample", featureId: "checks", sampleId: "check-2" });
    focus = moveTreeFocus(dense, focus, "ArrowUp");
    expect(focus).toEqual({ kind: "sample", featureId: "checks", sampleId: "check-1" });
    focus = moveTreeFocus(dense, focus, "ArrowLeft");
    expect(focus).toEqual({ kind: "sample", featureId: "checks", sampleId: "check-0" });
    focus = moveTreeFocus(dense, focus, "ArrowLeft");
    expect(focus).toEqual({ kind: "feature", featureId: "checks" });
    focus = moveTreeFocus(dense, focus, "ArrowLeft");
    expect(focus).toEqual({ kind: "branch", branchId: "work" });
    focus = moveTreeFocus(dense, focus, "ArrowLeft");
    expect(focus).toEqual({ kind: "trunk" });

    // Feature sibling Up/Down in `tree` skips the empty gap seamlessly in place order
    const tree = GOLDEN_SCENES.get("tree")!;
    expect(moveTreeFocus(tree, { kind: "feature", featureId: "lookup" }, "ArrowDown")).toEqual({
      kind: "feature",
      featureId: "edit",
    });
    expect(moveTreeFocus(tree, { kind: "feature", featureId: "edit" }, "ArrowUp")).toEqual({
      kind: "feature",
      featureId: "lookup",
    });

    // End / Home + reconciliation
    expect(moveTreeFocus(dense, { kind: "trunk" }, "End")).toEqual({
      kind: "sample",
      featureId: "reports",
      sampleId: "report",
    });
    expect(moveTreeFocus(dense, { kind: "sample", featureId: "reports", sampleId: "report" }, "Home")).toEqual({
      kind: "trunk",
    });
    expect(
      reconcileTreeFocus({ kind: "sample", featureId: "checks", sampleId: "missing" }, dense),
    ).toEqual({ kind: "feature", featureId: "checks" });
  });

  test("navigation state machine steps L2 -> L1 -> branch -> L0 on Esc and reconciles missing nodes", () => {
    const scene = GOLDEN_SCENES.get("failed")!;
    let nav = initialBoardNav;
    nav = reduceBoardNav(nav, { type: "select_branch", branchId: "failed" });
    nav = reduceBoardNav(nav, { type: "select_feature", featureId: "move" });
    nav = reduceBoardNav(nav, { type: "select_sample", featureId: "move", sampleId: "replay" });
    expect(nav).toEqual({ level: "L2", featureId: "move", sampleId: "replay" });

    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "L1", featureId: "move" });
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "branch", branchId: "failed" });
    nav = reduceBoardNav(nav, { type: "escape", scene });
    expect(nav).toEqual({ level: "L0" });

    const treeScene = GOLDEN_SCENES.get("tree")!;
    const fromL2 = stepOutBoardNav({ level: "L2", featureId: "import", sampleId: "sample" }, treeScene);
    expect(fromL2).toEqual({ level: "L1", featureId: "import" });
    expect(stepOutBoardNav(fromL2, treeScene)).toEqual({ level: "branch", branchId: "_unsorted" });
  });
});

describe("Moving features: dialog columns, drag targets, move_feature + expectedRev, and 409 returned state (SC5)", () => {
  test("buildMoveSlotOptions builds one column per branch with current, occupied, gaps, and next place (no coordinates)", () => {
    const tree = GOLDEN_SCENES.get("tree")!;
    const grid = buildMoveSlotOptions(tree, "search");
    expect(grid.featureTitle).toBe("目录搜索");
    expect(grid.columns.map(col => col.branchId)).toEqual(["records", "reports", "_unsorted"]);

    const recordsCol = grid.columns[0]!;
    expect(recordsCol.options.map(o => [o.slot.place, o.kind, o.disabled])).toEqual([
      [0, "current", true],
      [1, "occupied", false],
      [2, "gap", false],
      [3, "occupied", false],
      [4, "occupied", false],
      [5, "occupied", false],
      [6, "occupied", false],
      [7, "next", false],
    ]);

    expect(grid.columns[1]!.options.map(o => [o.slot.place, o.kind])).toEqual([
      [0, "occupied"],
      [1, "next"],
    ]);
    expect(grid.columns[2]!.options.map(o => [o.slot.place, o.kind])).toEqual([
      [0, "occupied"],
      [1, "next"],
    ]);

    for (const option of grid.options) {
      expect(option.label).not.toMatch(/\d+\s*,\s*\d+/);
    }

    // Keyboard arrow navigation across rows and branch columns
    expect(moveDialogFocus(grid, { branchId: "records", place: 1 }, "ArrowDown")).toEqual({
      branchId: "records",
      place: 2,
    });
    expect(moveDialogFocus(grid, { branchId: "records", place: 1 }, "ArrowUp")).toEqual({
      branchId: "records",
      place: 1,
    }); // skips disabled place 0 ("current")
    expect(moveDialogFocus(grid, { branchId: "records", place: 1 }, "ArrowRight")).toEqual({
      branchId: "reports",
      place: 1,
    });
    expect(moveDialogFocus(grid, { branchId: "reports", place: 1 }, "ArrowLeft")).toEqual({
      branchId: "records",
      place: 1,
    });

    // Dense retained gap and BoardView drag drop targets
    const dense = GOLDEN_SCENES.get("dense")!;
    const denseGrid = buildMoveSlotOptions(dense, "checks");
    expect(denseGrid.columns[0]!.options.map(o => [o.slot.place, o.kind])).toEqual([
      [0, "current"],
      [1, "gap"],
      [2, "next"],
    ]);

    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    expect(boardViewText).toContain("layout.freePlaces.map");
    expect(boardViewText).toContain("handleSlotDrop(positioned.slot");
  });

  test("dispatchBoardIntent sends only move_feature with expectedRev and updates scene immediately on 409 returned BoardView", async () => {
    const failedScene = GOLDEN_SCENES.get("failed")!;
    const returnedView = loadGoldenView("calm");
    const calls: string[] = [];
    let updatedFromConflict: BoardScene | null = null;
    let conflictMsg: string | null = null;
    let refetchCount = 0;

    let nextMoveResult: "ok" | "conflict" = "ok";
    const api: BoardIntentApi = {
      async runBoardTests() {
        return { status: "started", runId: "run-1" };
      },
      async markBoardSeen() {},
      async draftBoard() {
        return { sessionId: "sess-1" };
      },
      async moveBoardFeature(projectId, featureId, slot, expectedRev) {
        calls.push(`move:${projectId}:${featureId}:${slot.branchId},${slot.place}:${expectedRev}`);
        if (nextMoveResult === "conflict") {
          return {
            status: "conflict",
            message: BOARD_CONFLICT_NOTICE,
            boardView: returnedView,
          };
        }
        return { status: "ok", boardRev: expectedRev + 1 };
      },
    };

    const context: BoardIntentContext = {
      projectId: "proj-1",
      scene: failedScene,
      sampleScene: makeSampleScene(),
      lastSeq: 10,
      api,
      navigate: () => {},
      zoomOut: () => {},
      setLens: () => {},
      openDraftDialog: () => {},
      onDraftStarted: () => {},
      openMoveDialog: () => {},
      onAskAgent: () => {},
      onSceneUpdate: scene => {
        updatedFromConflict = scene;
      },
      refetchScene: async () => {
        refetchCount += 1;
      },
      onConflict: msg => {
        conflictMsg = msg;
      },
      onError: () => {},
    };

    // Normal move sends move_feature with expectedRev
    const okRes = await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "failed", place: 5, expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(okRes).toEqual({ ok: true });
    expect(calls).toEqual(["move:proj-1:move:failed,5:12"]);
    expect(refetchCount).toBe(1);

    // 409 returns current BoardView -> compiled and passed to onSceneUpdate + returnedScene
    nextMoveResult = "conflict";
    const conflictRes = await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", branchId: "failed", place: 2, expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    expect(conflictRes.ok).toBe(false);
    expect(conflictMsg as string | null).toBe(BOARD_CONFLICT_NOTICE);
    expect(updatedFromConflict).not.toBeNull();
    expect((updatedFromConflict as unknown as BoardScene).version).toBe(3);
    expect((updatedFromConflict as unknown as BoardScene).map.features.map(f => f.featureId)).toEqual(
      returnedView.features.map(f => f.id),
    );
    if ("returnedScene" in conflictRes) {
      expect(conflictRes.returnedScene).toEqual(updatedFromConflict!);
    }

    // Verify client.ts parses 409 BoardView payload over fetch
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(returnedView), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;
    try {
      const client = createApiClient("tok");
      const res = await client.moveBoardFeature("proj-1", "move", { branchId: "failed", place: 2 }, 12);
      expect(res.status).toBe("conflict");
      if (res.status === "conflict") {
        expect(res.boardView?.boardRev).toBe(returnedView.boardRev);
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("1280x800 fit & >= 13px dot pitch on this repository's board (SC6)", () => {
  test(".yggdrasill/board.json (12 features, 180 samples) fits 1280x800 with rail open, zero scroll, and >= 13px dot pitch", () => {
    const boardRaw = JSON.parse(
      readFileSync(resolve(import.meta.dir, "../../../../.yggdrasill/board.json"), "utf8"),
    ) as unknown;
    const board = boardSchema.parse(boardRaw);
    const view: BoardView = {
      head: "a".repeat(40),
      boardRev: board.rev,
      trunk: board.trunk,
      language: board.language,
      branches: board.branches,
      rowSpans: board.rowSpans,
      features: board.features.map(feature => ({
        ...feature,
        status: "passed_unfalsified",
        changedSinceSeen: false,
        active: false,
        samples: feature.samples.map(sample => ({
          ...sample,
          status: "passed_unfalsified",
          reasons: [],
        })),
      })),
      unlinked: { files: [], commits: [] },
      coverageGap: { count: 0, paths: [] },
      sinceLastSeen: null,
    };

    const scene = compileBoardScene(view);
    expect(scene.map.branches).toHaveLength(5);
    expect(scene.map.features).toHaveLength(12);
    const totalSamples = scene.map.features.reduce((sum, f) => sum + f.samples.length, 0);
    expect(totalSamples).toBe(180);

    for (const gutter of [0, 15]) {
      const layout = layoutBoardScene(scene, 1280, "L0", "all", { scrollbarGutterPx: gutter });

      expect(layout.areas.railVisible).toBe(true);
      expect(layout.areas.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
      expect(layout.pxPerGu).toBeGreaterThanOrEqual(BOARD_MIN_PX_PER_GU);
      expect(layout.pxPerGu).toBeLessThanOrEqual(BOARD_MAX_PX_PER_GU);

      // No horizontal scrolling
      expect(layout.canvas.widthPx).toBeLessThanOrEqual(layout.areas.mapArea.clientWidth);

      // No vertical scrolling at 1280x800
      const totalHeightPx =
        BOARD_TOPBAR_HEIGHT_PX +
        BOARD_HEADER_HEIGHT_PX +
        BOARD_TRUNK_LINE_HEIGHT_PX +
        layout.canvas.heightPx;
      expect(totalHeightPx).toBeLessThanOrEqual(800);

      // Dot pitch >= 13px horizontally and vertically
      const horizontalPitchPx = SAMPLE_PITCH * layout.pxPerGu;
      const verticalPairPitchPx = SAMPLE_Y_OFFSET * 2 * layout.pxPerGu;
      expect(horizontalPitchPx).toBeGreaterThanOrEqual(13);
      expect(verticalPairPitchPx).toBeGreaterThanOrEqual(13);

      // Verify minimum pairwise center-to-center Euclidean distance across all rendered samples in every feature
      for (const feature of layout.features) {
        for (let i = 0; i < feature.samples.length; i += 1) {
          for (let j = i + 1; j < feature.samples.length; j += 1) {
            const a = feature.samples[i]!.pxPoint;
            const b = feature.samples[j]!.pxPoint;
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            expect(dist).toBeGreaterThanOrEqual(13);
          }
        }
      }
    }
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

  test("formatBoardTimestamp, formatSceneLastRunText, formatDurationMs, formatShortSha, and parseBoardTestRunResponse", () => {
    expect(formatBoardTimestamp("2026-11-26T11:05:21.404Z", { timeZone: "Asia/Shanghai" })).toBe(
      "Nov 26, 19:05",
    );
    expect(formatBoardTimestamp("2026-11-26T11:05:21.404Z", { timeZone: "UTC" })).toBe(
      "Nov 26, 11:05",
    );
    expect(
      formatSceneLastRunText(
        "Last run failed (exit 1) · abcdef0 · 2026-11-26T11:05:21.404Z · 9 results",
        "2026-11-26T11:05:21.404Z",
        { timeZone: "Asia/Shanghai" },
      ),
    ).toBe("Last run failed (exit 1) · abcdef0 · Nov 26, 19:05 · 9 results");
    expect(formatDurationMs(6.936999999999999)).toBe("6.9 ms");
    expect(formatDurationMs(75000)).toBe("1m 15s");
    expect(formatDurationMs(-1)).toBe("—");
    expect(formatShortSha("abcdef012345")).toBe("abcdef0");
    expect(formatShortSha(undefined)).toBe("—");
    expect(parseBoardTestRunResponse({ runId: "run-1" })).toEqual({ runId: "run-1" });
    expect(parseBoardTestRunResponse({ runId: "" })).toBeNull();
    expect(BOARD_MAP_PADDING_X_PX).toBe(12);
  });
});
