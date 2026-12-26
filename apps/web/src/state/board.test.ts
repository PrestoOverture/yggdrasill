import { describe, expect, test } from "bun:test";
import { setUiLocale } from "../i18n/strings.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  boardSampleSceneSchema,
  boardSceneSchema,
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
  BOARD_SAMPLE_TOOLTIP_MAX_WIDTH_PX,
  BOARD_TOPBAR_HEIGHT_PX,
  BOARD_TREE_STATUS_MARK_BOX_PX,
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
  computeSampleRowBandPx,
  computeSampleTooltipPosition,
  computeTreeTabIndices,
  createDebouncedBoardRefetcher,
  decideBoardRefetch,
  deriveDraftEligibleProfiles,
  deriveL2VerifyControl,
  describeL2FailureKind,
  describeL2Verification,
  dispatchBoardIntent,
  executeBoardSampleVerify,
  findDraftSession,
  formatBoardTimestamp,
  formatDurationMs,
  formatL2HistoryResultText,
  formatSceneLastRunText,
  formatShortSha,
  getEdgeStrokeWidthPx,
  getLayerVisual,
  getSampleDotVisual,
  getSelectedTreeNode,
  getStatusVisual,
  getTreeNodeActivationIntent,
  getTreeNodeLabelXOffsetPx,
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
  resolveTooltipSampleTarget,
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
import { layoutBoardGraph } from "./board-graph.js";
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
              verifyIntent: {
                code: "verify_sample",
                params: { featureId: feature.featureId, sampleId: sample.id },
                enabled: true,
                disabledReason: null,
              },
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
      async rearrangeBoardGraph() {
        throw new Error("Unexpected Graph rearrange");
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
      setView: () => {},
      confirmGraphRearrange: () => false,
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
    expect((updatedFromConflict as unknown as BoardScene).version).toBe(4);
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

describe("1280x800 fit & >= 13px dot pitch on frozen 12-feature, 180-sample board fixture (SC6 & Finding 6)", () => {
  function buildFrozenTwelveFeatureBoardView(): BoardView {
    const branches = [
      { id: "launch", name: "启动与配置", summary: "本机安全启动与配置。" },
      { id: "chat", name: "多智能体对话", summary: "多智能体对话与断线重连。" },
      { id: "runs", name: "编排运行", summary: "多智能体预设运行与工作树。" },
      { id: "board", name: "项目地图", summary: "位置稳定的树状地图。" },
      { id: "evidence", name: "测试与变化", summary: "测试运行与上次查看以来的变化。" },
    ];

    const featureSpecs: readonly {
      id: string;
      branchId: string;
      place: number;
      shortName: string;
      sampleCount: number;
    }[] = [
      { id: "server-auth", branchId: "launch", place: 0, shortName: "本地安全", sampleCount: 3 },
      { id: "agent-profiles", branchId: "launch", place: 1, shortName: "配置管理", sampleCount: 13 },
      { id: "event-replay", branchId: "chat", place: 0, shortName: "断线重连", sampleCount: 5 },
      { id: "agent-sessions", branchId: "chat", place: 1, shortName: "多会话", sampleCount: 12 },
      { id: "web-workspace", branchId: "chat", place: 2, shortName: "流式输出", sampleCount: 11 },
      { id: "approvals-modes", branchId: "chat", place: 3, shortName: "审批模式", sampleCount: 8 },
      { id: "orchestration-runs", branchId: "runs", place: 0, shortName: "编排预设", sampleCount: 24 },
      { id: "worker-worktrees", branchId: "runs", place: 1, shortName: "工作树", sampleCount: 7 },
      { id: "board-map", branchId: "board", place: 0, shortName: "树状地图", sampleCount: 42 },
      { id: "agent-drafted-board", branchId: "board", place: 1, shortName: "起草地图", sampleCount: 28 },
      { id: "run-tests", branchId: "evidence", place: 0, shortName: "运行测试", sampleCount: 17 },
      { id: "since-last-seen", branchId: "evidence", place: 1, shortName: "变化追踪", sampleCount: 10 },
    ];

    return {
      head: "a".repeat(40),
      boardRev: 12,
      trunk: "Yggdrasill 是一个本地 Web 应用：在一个窗口里通过 ACP 运行多个编码智能体，并用一张持久的特性树状地图追踪每个 Git 仓库的变化与测试证据。",
      language: "zh-CN",
      branches,
      features: featureSpecs.map(spec => ({
        id: spec.id,
        title: spec.shortName,
        shortName: spec.shortName,
        branchId: spec.branchId,
        place: spec.place,
        paths: [`src/${spec.id}.ts`],
        behaviours: [{ id: `${spec.id}-b0`, text: `${spec.shortName} behaviour`, layer: "intent" as const }],
        samples: Array.from({ length: spec.sampleCount }, (_, idx) => ({
          id: `${spec.id}-s${idx}`,
          text: `${spec.shortName} sample ${idx}`,
          layer: "intent" as const,
          place: idx,
          status: "passed_unfalsified" as const,
          reasons: [],
        })),
        status: "passed_unfalsified" as const,
        changedSinceSeen: false,
        active: false,
      })),
      unlinked: { files: [], commits: [] },
      coverageGap: { count: 0, paths: [] },
      sinceLastSeen: null,
    };
  }

  test("frozen 5-branch, 12-feature, 180-sample board fits 1280x800 with rail open, zero scroll, and >= 13px dot pitch (independent of live .yggdrasill/board.json)", () => {
    const scene = compileBoardScene(buildFrozenTwelveFeatureBoardView());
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

describe("Live-page rework findings (Findings 1-5)", () => {
  const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
  const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
  const cssRules = parseCssRules(stylesText);

  function parseHorizontalPadding(raw: string | undefined): { left: number; right: number } {
    if (!raw) return { left: 0, right: 0 };
    const parts = raw.trim().split(/\s+/u).map(part => parsePxValue(part, 0));
    if (parts.length === 1) return { left: parts[0]!, right: parts[0]! };
    if (parts.length === 2 || parts.length === 3) return { left: parts[1]!, right: parts[1]! };
    return { left: parts[3] ?? 0, right: parts[1] ?? 0 };
  }

  function hasGlobalPassedDashedBorderLeak(): boolean {
    const dashed = cssRules.get('[data-board-status="passed_unfalsified"]')?.get("border-style");
    const markBorder = cssRules.get(".board-tree-status-mark")?.get("border");
    return dashed === "dashed" && markBorder !== "0" && markBorder !== "none";
  }

  function computeNodeLabelXOffset(
    kind: "trunk" | "branch" | "feature",
    status: SceneStatusCode,
  ): number {
    const containerSel =
      kind === "trunk"
        ? ".board-tree-trunk"
        : kind === "branch"
          ? ".board-tree-branch"
          : ".board-tree-feature-btn";
    const rowSel =
      kind === "trunk"
        ? ".board-tree-trunk"
        : kind === "branch"
          ? ".board-tree-branch-line-1"
          : ".board-tree-feature-line-1";
    const pad = parseHorizontalPadding(cssRules.get(containerSel)?.get("padding"));
    const markRule = cssRules.get(".board-tree-status-mark");
    const kindMarkRule =
      kind === "trunk" ? cssRules.get(".board-tree-trunk .board-tree-status-mark") : undefined;
    const markWidth = parsePxValue(
      kindMarkRule?.get("width") ?? markRule?.get("width") ?? cssRules.get(".board-status-icon")?.get("width"),
      13,
    );
    const extraPassedBorder =
      status === "passed_unfalsified" && hasGlobalPassedDashedBorderLeak() ? 6 : 0;
    const gap =
      parsePxValue(kindMarkRule?.get("margin-right") ?? markRule?.get("margin-right"), 0) ||
      parsePxValue(cssRules.get(rowSel)?.get("gap"), 0);
    return pad.left + markWidth + extraPassedBorder + gap;
  }

  test("Finding 1: 10-character trunk name (yggdrasill) fits without clipping at 1280x800 and longer names ellipsize with tooltip", () => {
    const dense = GOLDEN_SCENES.get("dense")!;
    const layout = layoutBoardScene(dense, 1280, "L0", "all", { scrollbarGutterPx: 15 });
    const trunkWidthPx = layout.trunkNode.pxRect.width;

    const trunkRule = cssRules.get(".board-tree-trunk");
    const trunkNameRule = cssRules.get(".board-tree-trunk-name");
    const pad = parseHorizontalPadding(trunkRule?.get("padding"));
    const labelOffsetX = computeNodeLabelXOffset("trunk", "passed_unfalsified");
    const nameMarginRight = parsePxValue(trunkNameRule?.get("margin-right"), 0);
    const availableNameWidthPx = trunkWidthPx - labelOffsetX - pad.right - nameMarginRight;

    // Conservative sans-serif width for "yggdrasill" (~4.9x font-size across SF Pro / Arial / DejaVu Sans)
    const fontSizePx = parsePxValue(trunkNameRule?.get("font-size"), 13);
    const estimatedYggdrasillWidthPx = fontSizePx * 4.95;

    expect(availableNameWidthPx).toBeGreaterThanOrEqual(estimatedYggdrasillWidthPx);
    expect(trunkNameRule?.get("white-space")).toBe("nowrap");
    expect(trunkNameRule?.get("overflow")).toBe("hidden");
    expect(trunkNameRule?.get("text-overflow")).toBe("ellipsis");
    expect(boardViewText).toContain('<span className="board-tree-trunk-name" title={trunkNode.label}>');
  });

  test("Finding 2 & SC4: trunk, branch, feature, and dots share one 4-shape status vocabulary in a fixed-size box with status-invariant label x-offset", () => {
    // Tree nodes use the unified SampleDotGlyph shapes, never StatusIcon (clock / dashed tick)
    const trunkFn = boardViewText.slice(
      boardViewText.indexOf("function TrunkNode("),
      boardViewText.indexOf("const openTaskIntent"),
    );
    const treeNodesText = readFileSync(resolve(import.meta.dir, "../views/BoardTreeNodes.tsx"), "utf8");
    const branchFn = treeNodesText.slice(
      treeNodesText.indexOf("function BranchNode("),
      treeNodesText.indexOf("function FeatureNode("),
    );
    const featureFn = treeNodesText.slice(treeNodesText.indexOf("function FeatureNode("));
    expect(trunkFn).not.toContain("<StatusIcon");
    expect(branchFn).not.toContain("<StatusIcon");
    expect(featureFn).not.toContain("<StatusIcon");
    expect(trunkFn).toContain("<TreeStatusGlyph");
    expect(branchFn).toContain("<TreeStatusGlyph");
    expect(featureFn).toContain("<TreeStatusGlyph");

    // View models expose the unified 4-shape dotVisual for trunk, branch, feature, and sample dots
    for (const [name, scene] of GOLDEN_SCENES) {
      const trunkVm = buildTrunkNodeViewModel(scene, "all", "yggdrasill");
      expect(trunkVm.status.dotVisual, `${name} trunk dotVisual`).toEqual(
        getSampleDotVisual(scene.map.trunkNode.status.code),
      );
      for (const branchVm of buildBranchNodeViewModels(scene, "all")) {
        expect(branchVm.status.dotVisual, `${name} branch ${branchVm.branchId}`).toEqual(
          getSampleDotVisual(branchVm.status.token.code),
        );
      }
      for (const featureVm of buildFeatureNodeViewModels(scene, "all")) {
        const line1 = featureVm.visibleLines[0]!;
        if (line1.kind === "title_status") {
          expect(line1.status.dotVisual, `${name} feature ${featureVm.featureId}`).toEqual(
            getSampleDotVisual(line1.status.token.code),
          );
        }
      }
    }

    // All four live shapes are distinct in grayscale (distinct shape geometries)
    const liveStatuses = ["failed", "stale", "untested", "passed_unfalsified"] as const;
    const shapes = new Set(liveStatuses.map(code => getSampleDotVisual(code).shape));
    expect(shapes.size).toBe(4);
    expect([...shapes].sort()).toEqual(["cross", "hollow-ring-tick", "small-hollow-ring", "triangle"]);

    const markRule = cssRules.get(".board-tree-status-mark");
    expect(markRule?.get("border")).toBe("0");
    expect(parsePxValue(markRule?.get("width"), 0)).toBe(BOARD_TREE_STATUS_MARK_BOX_PX);
    expect(parsePxValue(markRule?.get("height"), 0)).toBe(BOARD_TREE_STATUS_MARK_BOX_PX);
    expect(hasGlobalPassedDashedBorderLeak()).toBe(false);

    // Label x-offset for trunk, branch, and feature is identical across all status codes (CSS + helper)
    const allStatuses: readonly SceneStatusCode[] = [
      "failed",
      "stale",
      "untested",
      "passed_unfalsified",
      "passed_verified",
    ];
    for (const kind of ["trunk", "branch", "feature"] as const) {
      const cssOffsets = allStatuses.map(status => computeNodeLabelXOffset(kind, status));
      const helperOffsets = allStatuses.map(status => getTreeNodeLabelXOffsetPx(kind, status));
      for (let i = 0; i < allStatuses.length; i += 1) {
        expect(cssOffsets[i], `${kind} CSS label x-offset (${allStatuses[i]})`).toBe(cssOffsets[0]!);
        expect(helperOffsets[i], `${kind} helper label x-offset (${allStatuses[i]})`).toBe(
          helperOffsets[0]!,
        );
      }
    }
  });

  test("Finding 3: neutral internal leader closes text-to-anchor gap and bridges feature right anchor to twig start without changing scene geometry", () => {
    const leaderRule = cssRules.get(".board-tree-leader");
    expect(leaderRule).toBeDefined();
    expect(leaderRule?.get("background")).toBe("var(--border-strong)");
    expect(parsePxValue(leaderRule?.get("height"), 0)).toBeGreaterThan(0);

    // Node right padding is 0 so the internal leader meets the outgoing edge/bridge at the right anchor
    expect(parseHorizontalPadding(cssRules.get(".board-tree-trunk")?.get("padding")).right).toBe(0);
    expect(parseHorizontalPadding(cssRules.get(".board-tree-branch")?.get("padding")).right).toBe(0);
    expect(parseHorizontalPadding(cssRules.get(".board-tree-feature-btn")?.get("padding")).right).toBe(0);

    // BoardView renders leaders in tree nodes and bridges feature right edge (x=17.0) to twig start (x=17.25)
    expect(boardViewText).toContain("board-tree-leader");
    expect(boardViewText).toContain("twigBridge");

    // Layout computes exact neutral twig bridge from feature right anchor (17.0) to twig start (17.25)
    const dense = GOLDEN_SCENES.get("dense")!;
    const denseLayout = layoutBoardScene(dense, 1280, "L0", "all");
    const checks = denseLayout.features.find(f => f.featureId === "checks")!;
    expect(checks.twigBridge).not.toBeNull();
    expect(checks.twigBridge!.guFrom).toEqual({ x: 17, y: 0.75 });
    expect(checks.twigBridge!.guTo).toEqual({ x: 17.25, y: 0.75 });
    expect(checks.twigBridge!.pxFrom.x).toBeCloseTo(
      checks.pxRect.left + checks.pxRect.width,
      8,
    );
    expect(checks.twigBridge!.pxTo).toEqual(checks.twigs[0]!.pxFrom);
    // Scene geometry stays untouched
    expect(checks.guRect).toEqual(dense.map.features[0]!.rect);
    expect(checks.twigs.map(t => ({ from: t.guFrom, to: t.guTo }))).toEqual(
      dense.map.features[0]!.twigs,
    );
  });

  test("Finding 4: no filled rectangles on tree nodes, selection outline on selected node only, and nothing selected at map level", () => {
    // No background fills on hover, selection, or path highlight for tree nodes
    const forbiddenFillSelectors = [
      ".board-tree-trunk:hover:not(:disabled)",
      ".board-tree-branch:hover:not(:disabled)",
      ".board-tree-feature:hover",
      ".board-tree-trunk.is-selected",
      ".board-tree-branch.is-selected",
      ".board-tree-feature.is-selected",
      ".board-tree-trunk.is-path-highlighted:not(.is-selected)",
      ".board-tree-branch.is-path-highlighted:not(.is-selected)",
      ".board-tree-feature.is-path-highlighted:not(.is-selected)",
    ];
    for (const selector of forbiddenFillSelectors) {
      const bg = cssRules.get(selector)?.get("background");
      expect(bg === undefined || bg === "transparent" || bg === "none", `${selector} background=${bg}`).toBe(
        true,
      );
    }

    // Selection is an outline only; map level selects nothing; L2 selects only the sample dot (not feature)
    expect(cssRules.get(".board-tree-branch.is-selected")?.get("outline")).toContain("var(--accent)");
    expect(cssRules.get(".board-tree-leader.is-path-highlighted")?.get("background")).toBe("var(--accent)");
    expect(boardViewText).not.toContain('selected={nav.level === "L0"}');
    const mapCanvasSection = boardViewText.slice(boardViewText.indexOf('className={`board-map-canvas'));
    expect(mapCanvasSection).not.toContain('(nav.level === "L1" || nav.level === "L2")');
    expect(boardViewText).toContain("getSelectedTreeNode(nav)");

    // Pure selection model: L0 selects nothing, branch/L1/L2 each select exactly one node
    expect(getSelectedTreeNode({ level: "L0" })).toBeNull();
    expect(getSelectedTreeNode({ level: "branch", branchId: "work" })).toEqual({
      kind: "branch",
      branchId: "work",
    });
    expect(getSelectedTreeNode({ level: "L1", featureId: "checks" })).toEqual({
      kind: "feature",
      featureId: "checks",
    });
    expect(
      getSelectedTreeNode({ level: "L2", featureId: "checks", sampleId: "check-49" }),
    ).toEqual({
      kind: "sample",
      featureId: "checks",
      sampleId: "check-49",
    });
  });

  test("Finding 5: sample tooltip sits above or below the row without covering feature label or row dots, stays inside canvas, and closes when selected", () => {
    const dense = GOLDEN_SCENES.get("dense")!;
    const layout = layoutBoardScene(dense, 1280, "L0", "all", { scrollbarGutterPx: 15 });
    const estTooltipHeight = 64;

    // Check top-row upper dot (place 0) and lower dot (place 1), rightmost dots (22, 23), wrapped row dots (48, 49), and bottom-row dot
    const checks = layout.features.find(f => f.featureId === "checks")!;
    const reports = layout.features.find(f => f.featureId === "reports")!;
    const targets = [
      ...[0, 1, 22, 23, 48, 49].map(idx => ({ feature: checks, sample: checks.samples[idx]! })),
      { feature: reports, sample: reports.samples[0]! },
    ];

    for (const { feature, sample } of targets) {
      const rowBand = computeSampleRowBandPx(feature.pxRect, sample.place);
      const pos = computeSampleTooltipPosition(sample.pxPoint, layout.canvas, rowBand);
      const tooltipTop = pos.placeY === "above" ? pos.topPx - estTooltipHeight : pos.topPx;
      const tooltipBottom = pos.placeY === "above" ? pos.topPx : pos.topPx + estTooltipHeight;

      // Must sit strictly above rowBand.topPx OR strictly below rowBand.bottomPx (covers neither label nor row dots)
      const disjointFromRow =
        tooltipBottom <= rowBand.topPx || tooltipTop >= rowBand.bottomPx;
      expect(
        disjointFromRow,
        `sample ${sample.sampleId}: tooltip [${tooltipTop.toFixed(1)}, ${tooltipBottom.toFixed(1)}] overlaps row [${rowBand.topPx.toFixed(1)}, ${rowBand.bottomPx.toFixed(1)}]`,
      ).toBe(true);

      // Must remain horizontally inside canvas
      const tooltipLeft = pos.alignX === "right" ? pos.leftPx - pos.maxWidthPx : pos.leftPx;
      const tooltipRight = pos.alignX === "right" ? pos.leftPx : pos.leftPx + pos.maxWidthPx;
      expect(pos.maxWidthPx).toBeLessThanOrEqual(BOARD_SAMPLE_TOOLTIP_MAX_WIDTH_PX);
      expect(tooltipLeft, `sample ${sample.sampleId} left >= 0`).toBeGreaterThanOrEqual(0);
      expect(tooltipRight, `sample ${sample.sampleId} right <= canvas`).toBeLessThanOrEqual(
        layout.canvas.widthPx,
      );
      expect(tooltipTop, `sample ${sample.sampleId} top >= 0`).toBeGreaterThanOrEqual(0);
      expect(tooltipBottom, `sample ${sample.sampleId} bottom <= canvas`).toBeLessThanOrEqual(
        layout.canvas.heightPx,
      );
    }

    // Bottom row prefers above; top row prefers below
    const topPos = computeSampleTooltipPosition(
      checks.samples[0]!.pxPoint,
      layout.canvas,
      computeSampleRowBandPx(checks.pxRect, 0),
    );
    const bottomPos = computeSampleTooltipPosition(
      reports.samples[0]!.pxPoint,
      layout.canvas,
      computeSampleRowBandPx(reports.pxRect, 0),
    );
    expect(topPos.placeY).toBe("below");
    expect(bottomPos.placeY).toBe("above");

    // Edge clamping on extreme left/right points
    const farLeft = computeSampleTooltipPosition({ x: 10, y: 180 }, { widthPx: 900, heightPx: 300 }, { topPx: 158, bottomPx: 202 });
    expect(farLeft.alignX).toBe("left");
    expect(farLeft.leftPx).toBeGreaterThanOrEqual(8);
    expect(farLeft.leftPx + farLeft.maxWidthPx).toBeLessThanOrEqual(892);

    const farRight = computeSampleTooltipPosition({ x: 895, y: 180 }, { widthPx: 900, heightPx: 300 }, { topPx: 158, bottomPx: 202 });
    expect(farRight.alignX).toBe("right");
    expect(farRight.leftPx).toBeLessThanOrEqual(892);
    expect(farRight.leftPx - farRight.maxWidthPx).toBeGreaterThanOrEqual(8);

    // Tooltip closes immediately once that sample is the selected L2 sample, while still showing for other hovered samples
    expect(boardViewText).toContain("resolveTooltipSampleTarget");
    const hoveredSample: TreeNodeId = {
      kind: "sample",
      featureId: "checks",
      sampleId: "check-49",
    };
    expect(resolveTooltipSampleTarget(hoveredSample, { level: "L0" })).toEqual({
      featureId: "checks",
      sampleId: "check-49",
    });
    expect(
      resolveTooltipSampleTarget(hoveredSample, { level: "L1", featureId: "checks" }),
    ).toEqual({
      featureId: "checks",
      sampleId: "check-49",
    });
    expect(
      resolveTooltipSampleTarget(hoveredSample, {
        level: "L2",
        featureId: "checks",
        sampleId: "check-49",
      }),
    ).toBeNull();
    expect(
      resolveTooltipSampleTarget(hoveredSample, {
        level: "L2",
        featureId: "checks",
        sampleId: "check-0",
      }),
    ).toEqual({
      featureId: "checks",
      sampleId: "check-49",
    });
    expect(resolveTooltipSampleTarget({ kind: "feature", featureId: "checks" }, { level: "L0" })).toBeNull();
  });
});

describe("Restored scene v3 coverage from main (Finding 7)", () => {
  test("HUD emphasizes non-zero failed counts and formats lastRun timestamps cleanly", () => {
    const failedScene = GOLDEN_SCENES.get("failed")!;
    const failedHud = buildHudViewModel(failedScene, "all", { timeZone: "UTC" });
    const failed = failedHud.counts.find(c => c.key === "failed");
    const verified = failedHud.counts.find(c => c.key === "passed_verified");
    const unfalsified = failedHud.counts.find(c => c.key === "passed_unfalsified");
    expect(failed?.emphasized).toBe(true);
    expect(verified?.emphasized).toBe(false);
    expect(unfalsified?.emphasized).toBe(false);
    expect(failedHud.counts.some(c => c.key === "passed")).toBe(false);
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
    expect(calmRail.empty?.text).toBe("No decisions pending");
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

  test("buildBoardHeaderViewModel keeps a fixed single-line breadcrumb with branch level, ellipsized middle segments, full title tooltips, and level-invariant HUD controls", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const boardViewText = readFileSync(resolve(import.meta.dir, "../views/BoardView.tsx"), "utf8");
    const cssRules = parseCssRules(stylesText);

    expect(cssRules.get(".board-breadcrumbs")?.get("flex-wrap")).toBe("nowrap");
    expect(cssRules.get(".board-breadcrumbs")?.get("overflow")).toBe("hidden");
    expect(cssRules.get(".board-crumb-btn")?.get("overflow")).toBe("hidden");
    expect(cssRules.get(".board-crumb-btn")?.get("text-overflow")).toBe("ellipsis");
    expect(cssRules.get(".board-crumb-btn")?.get("white-space")).toBe("nowrap");
    expect(cssRules.get(".board-counts")?.get("flex-wrap")).toBe("nowrap");
    expect(cssRules.get(".board-header-actions")?.get("flex-wrap")).toBe("nowrap");
    expect(boardViewText).toContain("title={crumb.title}");

    const longFeatureTitle = "Trust each sample's pass, fail, stale or untested status";
    const longSampleText =
      "A request with no token or from another site's Origin gets 401/403 and never touches any project.";
    const longTwelve = structuredClone(GOLDEN_SCENES.get("twelve")!);
    longTwelve.map.features[0]!.name = longFeatureTitle;
    longTwelve.rail.features[0]!.title = longFeatureTitle;
    longTwelve.rail.features[0]!.samples.items[0]!.text = longSampleText;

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

  test("maps status codes to required visual properties, never renders passed_unfalsified as solid, and covers layer visuals and stale reasons", () => {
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

    expect(getSampleDotVisual("passed_unfalsified")).toMatchObject({
      tone: "positive",
      shape: "hollow-ring-tick",
      filled: false,
    });

    const expectedSymbols: Record<SceneStatusCode, StatusVisual["symbol"]> = {
      failed: "cross",
      passed_unfalsified: "hollow-tick",
      stale: "clock",
      untested: "hollow-circle",
      passed_verified: "solid-tick",
    };

    for (const [name, scene] of GOLDEN_SCENES) {
      const features = buildFeatureNodeViewModels(scene, "all");
      for (let i = 0; i < scene.map.features.length; i += 1) {
        const raw = scene.map.features[i]!;
        const vm = features[i]!;
        const line1 = vm.visibleLines[0]!;
        expect(line1.kind).toBe("title_status");
        if (line1.kind !== "title_status") continue;

        expect(line1.title).toBe(raw.name);
        expect(line1.status.display, `${name}:${raw.featureId}`).toBe("symbol_only");
        expect(line1.status.visibleText, `${name}:${raw.featureId}`).toBeNull();
        expect(line1.status.accessibleLabel, `${name}:${raw.featureId}`).toBe(raw.status.text);
        expect(line1.status.visual.symbol, `${name}:${raw.featureId}`).toBe(
          expectedSymbols[raw.status.code],
        );
        if (raw.status.code === "passed_unfalsified") {
          expect(line1.status.accessibleLabel).toBe(
            name === "tree" ? "通过 · 未证伪" : "passed · not falsified",
          );
          expect(line1.status.visual.filled).toBe(false);
          expect(line1.status.visual.borderStyle).toBe("dashed");
          expect(line1.status.dotVisual.filled).toBe(false);
        }
      }

      for (const branch of scene.rail.branches) {
        for (const leaf of branch.leaves) {
          if (leaf.status.code === "stale") {
            expect(leaf.line?.trim().length, `${name}:${leaf.featureId}`).toBeGreaterThan(0);
          }
        }
      }
    }

    const calmScene = GOLDEN_SCENES.get("calm")!;
    const calmL1 = buildL1RailViewModel(calmScene, "lookup")!;
    expect(calmL1.header.status.token.text).toBe("passed · not falsified");
    expect(calmL1.samples.items[0]?.status.token.text).toBe("passed · not falsified");

    const sampleL2 = buildL2RailViewModel(makeSampleScene());
    expect(sampleL2.status.token.text).toBe("failed");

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

  test("tree nodes take feature and branch names from the scene with ellipsis styling and place-ordered branch rails", () => {
    const stylesText = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const cssRules = parseCssRules(stylesText);

    const titleRule = cssRules.get(".board-tree-feature-name");
    expect(titleRule?.get("display")).toBe("-webkit-box");
    expect(titleRule?.get("-webkit-line-clamp")).toBe("2");
    expect(titleRule?.get("-webkit-box-orient")).toBe("vertical");
    expect(titleRule?.get("overflow")).toBe("hidden");
    expect(titleRule?.get("text-overflow")).toBe("ellipsis");
    expect(titleRule?.get("white-space")).not.toBe("nowrap");

    const mutated = structuredClone(GOLDEN_SCENES.get("calm")!);
    mutated.map.features[0]!.name = "Only my browser can drive local agents";
    mutated.map.branches[0]!.name = "Custom branch from scene";
    const features = buildFeatureNodeViewModels(mutated, "all");
    expect(features[0]!.visibleLines.map(l => l.line)).toEqual([1]);
    expect(features[0]!.visibleLines[0]).toMatchObject({
      line: 1,
      kind: "title_status",
      title: "Only my browser can drive local agents",
    });
    expect(buildBranchNodeViewModels(mutated, "all")[0]!.name).toBe("Custom branch from scene");

    // Branch nodes and place-ordered branch rails across all goldens
    for (const [name, scene] of GOLDEN_SCENES) {
      const branchNodes = buildBranchNodeViewModels(scene, "all");
      expect(branchNodes, name).toHaveLength(scene.map.branches.length);

      for (const rawBranch of scene.map.branches) {
        const node = branchNodes.find(b => b.branchId === rawBranch.branchId)!;
        expect(node.name).toBe(rawBranch.branchId === "_unsorted" ? "Unsorted" : rawBranch.name);
        if (scene.language === "en") {
          // The web also counts passes without proof when none is verified, which the shared scene text leaves out.
          const unverified = scene.map.features.filter(feature => feature.branchId === rawBranch.branchId)
            .reduce((sum, { featureId }) =>
              sum + scene.rail.features.find(feature => feature.featureId === featureId)!.sampleCounts.passed_unfalsified, 0);
          expect(node.statusLine).toBe(rawBranch.statusLine + (unverified && !rawBranch.statusLine.includes("unfalsified")
            ? ` · ${unverified} unverified` : ""));
        } else {
          expect(node.statusLine).toMatch(/\bfeatures?\b/);
        }
        expect(node.selectIntent?.code).toBe("zoom_to_branch");

        const railBranch = buildBranchRailViewModel(scene, rawBranch.branchId)!;
        const expectedPlaces = scene.map.features
          .filter(feature => feature.branchId === rawBranch.branchId)
          .sort((a, b) => a.place - b.place)
          .map(feature => ({ featureId: feature.featureId, place: feature.place }));
        expect(
          railBranch.leaves.map(l => ({ featureId: l.featureId, place: l.place })),
          `${name}:${rawBranch.branchId} place order`,
        ).toEqual(expectedPlaces);
      }
    }

    // Verify branch rail explicitly sorts by map feature place even if rail.branches leaves are reversed.
    // Agent-written Chinese branch name/summary stay Chinese while UI chrome follows the active UI locale.
    const shuffledTree = structuredClone(GOLDEN_SCENES.get("tree")!);
    shuffledTree.rail.branches[0]!.leaves.reverse();
    const sortedRecordsRail = buildBranchRailViewModel(shuffledTree, "records")!;
    expect(sortedRecordsRail.name).toBe("共享记录查阅和管理");
    expect(sortedRecordsRail.summary).toBe("查找、编辑和归档共享记录。");
    expect(sortedRecordsRail.statusLine).toBe("6 features · 1 failed · 1 stale · 1 untested · 3 unverified");
    expect(sortedRecordsRail.leaves.map(l => [l.featureId, l.place])).toEqual([
      ["search", 0],
      ["lookup", 1],
      ["edit", 3],
      ["add", 4],
      ["archive", 5],
      ["restore", 6],
    ]);

    const unsortedRail = buildBranchRailViewModel(shuffledTree, "_unsorted")!;
    expect(unsortedRail.name).toBe("Unsorted");
    expect(unsortedRail.leaves.map(l => l.featureId)).toEqual(["import"]);

    setUiLocale("zh");
    try {
      expect(buildBranchRailViewModel(shuffledTree, "records")!.statusLine).toBe(
        "6 项 · 1 项失败 · 1 项已过期 · 1 项没测 · 3 项未验证",
      );
      expect(buildBranchRailViewModel(shuffledTree, "_unsorted")!.name).toBe("未分类");
    } finally {
      setUiLocale("en");
    }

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
      text: "The feature code changed after the test ran.",
    });
    expect(treeL1.titles.samples).toBe("Samples");

    setUiLocale("zh");
    try {
      const treeL1Zh = buildL1RailViewModel(shuffledTree, "search")!;
      expect(treeL1Zh.header.summary).toBe("输入关键字即可找到对应的记录。");
      expect(treeL1Zh.header.primaryReason).toEqual({
        code: "feature_code_changed_since_run",
        text: "功能代码在测试运行后发生了变化。",
      });
      expect(treeL1Zh.titles.samples).toBe("样例");
    } finally {
      setUiLocale("en");
    }
  });

  test("dispatchBoardIntent maps every board renderer intent code, respects disabledReason, and handles 409 conflicts", async () => {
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
      async rearrangeBoardGraph() {
        throw new Error("Unexpected Graph rearrange");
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
      setView: () => {},
      confirmGraphRearrange: () => false,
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

  test("reduceBoardNav reconciles missing branches, samples, and features cleanly", () => {
    const scene = GOLDEN_SCENES.get("failed")!;
    const l2: BoardNavState = { level: "L2", featureId: "move", sampleId: "replay" };

    expect(reduceBoardNav(l2, { type: "reconcile", scene })).toEqual(l2);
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
    expect(reduceBoardNav(l2, { type: "reconcile", scene: withoutSample })).toEqual({
      level: "L1",
      featureId: "move",
    });

    const withoutFeature = structuredClone(scene);
    withoutFeature.rail.features = withoutFeature.rail.features.filter(f => f.featureId !== "move");
    expect(reduceBoardNav(l2, { type: "reconcile", scene: withoutFeature })).toEqual({
      level: "L0",
    });

    expect(reduceBoardNav({ level: "L0" }, { type: "escape", scene })).toEqual({ level: "L0" });
    expect(formatBoardTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatBoardTimestamp("")).toBe("");
    expect(formatBoardTimestamp("2026-11-26T16:05:00.000Z", { timeZone: "Asia/Shanghai" })).toBe(
      "Nov 27, 00:05",
    );
  });

  test("L2 failureKind distinguishes assertion failure, error (did not reach assertion), and absent", () => {
    expect(describeL2FailureKind("error")).toEqual({
      kind: "error",
      label: "Error (did not reach assertion)",
      description: "Error — the test threw an error and did not reach its assertion.",
    });
    expect(describeL2FailureKind("assertion")).toEqual({
      kind: "assertion",
      label: "Assertion failure",
      description: "Assertion failure — the test reached its assertion and failed.",
    });
    expect(describeL2FailureKind(undefined)).toBeNull();
    expect(describeL2FailureKind(null)).toBeNull();

    expect(formatL2HistoryResultText({ code: "failed", text: "failed", failureKind: "error" })).toBe(
      "error (did not reach assertion)",
    );
    expect(
      formatL2HistoryResultText({ code: "failed", text: "failed", failureKind: "assertion" }),
    ).toBe("assertion failure");
    expect(formatL2HistoryResultText({ code: "failed", text: "failed" })).toBe("failed");
    expect(formatL2HistoryResultText({ code: "passed", text: "passed", failureKind: "error" })).toBe(
      "passed",
    );

    const baseSample = makeSampleScene();

    // 1. Absent failureKind -> today's exact text
    const legacyVm = buildL2RailViewModel(baseSample, GOLDEN_SCENES.get("failed")!);
    expect(legacyVm.failureKind).toBeNull();
    expect(legacyVm.failureMessage).toBe("Expected original slot, received swapped slot");
    expect(legacyVm.history[0]?.result).toEqual({ code: "failed", text: "failed" });

    // 2. failureKind: "assertion"
    const assertionSample = boardSampleSceneSchema.parse({
      ...baseSample,
      failureKind: "assertion",
      history: [
        {
          ...baseSample.history[0]!,
          result: { code: "failed", text: "failed", failureKind: "assertion" },
        },
      ],
    });
    const assertionVm = buildL2RailViewModel(assertionSample, GOLDEN_SCENES.get("failed")!);
    expect(assertionVm.failureKind?.kind).toBe("assertion");
    expect(assertionVm.failureKind?.label).toBe("Assertion failure");
    expect(assertionVm.history[0]?.result).toEqual({
      code: "failed",
      text: "assertion failure",
      failureKind: "assertion",
    });

    // 3. failureKind: "error"
    const errorSample = boardSampleSceneSchema.parse({
      ...baseSample,
      failureKind: "error",
      failureMessage: "TypeError: Cannot read properties of undefined",
      history: [
        {
          ...baseSample.history[0]!,
          result: { code: "failed", text: "failed", failureKind: "error" },
        },
      ],
    });
    const errorVm = buildL2RailViewModel(errorSample, GOLDEN_SCENES.get("failed")!);
    expect(errorVm.failureKind?.kind).toBe("error");
    expect(errorVm.failureKind?.label).toBe("Error (did not reach assertion)");
    expect(errorVm.failureKind?.description).toContain("did not reach its assertion");
    expect(errorVm.history[0]?.result).toEqual({
      code: "failed",
      text: "error (did not reach assertion)",
      failureKind: "error",
    });

    // 4. Non-failed samples ignore any failureKind
    const passedSample = boardSampleSceneSchema.parse({
      ...baseSample,
      status: { code: "passed_unfalsified", text: "passed · not falsified" },
      failureKind: "error",
      failureMessage: null,
      history: [
        {
          ...baseSample.history[0]!,
          result: { code: "passed", text: "passed", failureKind: "error" },
        },
      ],
    });
    const passedVm = buildL2RailViewModel(passedSample, GOLDEN_SCENES.get("failed")!);
    expect(passedVm.failureKind).toBeNull();
    expect(passedVm.history[0]?.result).toEqual({ code: "passed", text: "passed" });
  });
});

describe("M9.2 solid green, counts split, L2 verification provenance, Verify, and layout invariance (15.5)", () => {
  test("promoting passed_unfalsified to passed_verified changes no Tree, Graph, header, or dot rect/size while switching visual tokens", () => {
    const baseView = loadGoldenView("calm");
    const promotedView: BoardView = structuredClone(baseView);
    for (const feature of promotedView.features) {
      feature.status = "passed_verified";
      for (const sample of feature.samples) {
        sample.status = "passed_verified";
        sample.verification = {
          state: "verified",
          source: "acceptance",
          commit: promotedView.head,
          candidateSha: promotedView.head,
        };
      }
    }

    const baseScene = compileBoardScene(baseView);
    const verifiedScene = compileBoardScene(promotedView);
    expect(baseScene.map.trunkNode.status.code).toBe("passed_unfalsified");
    expect(verifiedScene.map.trunkNode.status.code).toBe("passed_verified");

    const levels: BoardNavState[] = [
      { level: "L0" },
      { level: "branch", branchId: baseScene.map.branches[0]!.branchId },
      { level: "L1", featureId: baseScene.map.features[0]!.featureId },
      {
        level: "L2",
        featureId: baseScene.map.features[0]!.featureId,
        sampleId: baseScene.map.features[0]!.samples[0]!.sampleId,
      },
    ];
    for (const level of levels) {
      for (const lens of ["all", "attention"] as const) {
        const beforeLayout = layoutBoardScene(baseScene, 1280, level.level, lens, {
          mapClientWidthPx: 925,
        });
        const afterLayout = layoutBoardScene(verifiedScene, 1280, level.level, lens, {
          mapClientWidthPx: 925,
        });
        expect(afterLayout).toEqual(beforeLayout);
      }
    }

    expect(layoutBoardGraph(verifiedScene.graph, 925)).toEqual(
      layoutBoardGraph(baseScene.graph, 925),
    );
    expect(
      getTreeNodeLabelXOffsetPx("feature", "passed_verified"),
    ).toBe(getTreeNodeLabelXOffsetPx("feature", "passed_unfalsified"));
    expect(getSampleDotVisual("passed_verified").sizePx).toBe(
      getSampleDotVisual("passed_unfalsified").sizePx,
    );
    expect(buildBoardHeaderViewModel(verifiedScene, { level: "L0" }, "all").heightPx).toBe(
      BOARD_HEADER_HEIGHT_PX,
    );

    const unfalsifiedVisual = getStatusVisual("passed_unfalsified");
    const verifiedVisual = getStatusVisual("passed_verified");
    expect(unfalsifiedVisual).toEqual({
      code: "passed_unfalsified",
      tone: "positive",
      symbol: "hollow-tick",
      filled: false,
      borderStyle: "dashed",
    });
    expect(verifiedVisual).toEqual({
      code: "passed_verified",
      tone: "positive",
      symbol: "solid-tick",
      filled: true,
      borderStyle: "solid",
    });
    expect(getSampleDotVisual("passed_unfalsified")).toMatchObject({
      shape: "hollow-ring-tick",
      filled: false,
    });
    expect(getSampleDotVisual("passed_verified")).toMatchObject({
      shape: "solid-ring-tick",
      filled: true,
    });
  });

  test("HUD, L1, and branch rails count verified and unfalsified passed samples separately", () => {
    const view: BoardView = structuredClone(loadGoldenView("twelve"));
    const firstFeature = view.features[0]!;
    const secondFeature = view.features[1]!;
    firstFeature.samples[0]!.status = "passed_verified";
    firstFeature.samples[1]!.status = "passed_unfalsified";
    firstFeature.status = "passed_unfalsified";
    for (const s of secondFeature.samples) {
      s.status = "passed_verified";
    }
    secondFeature.status = "passed_verified";

    const scene = compileBoardScene(view);
    const hud = buildHudViewModel(scene, "all");
    const verifiedHud = hud.counts.find(c => c.key === "passed_verified");
    const unfalsifiedHud = hud.counts.find(c => c.key === "passed_unfalsified");
    expect(verifiedHud).toEqual({
      key: "passed_verified",
      label: "Verified",
      count: scene.hud.counts.passed_verified ?? 0,
      emphasized: false,
      statusCode: "passed_verified",
    });
    expect(unfalsifiedHud).toEqual({
      key: "passed_unfalsified",
      label: "Unverified",
      count: scene.hud.counts.passed_unfalsified ?? 0,
      emphasized: false,
      statusCode: "passed_unfalsified",
    });
    expect(hud.counts.some(c => c.key === "passed")).toBe(false);

    // Fallback when older/synthetic scenes omit passed_verified / passed_unfalsified
    const legacyScene = structuredClone(scene);
    delete legacyScene.hud.counts.passed_verified;
    delete legacyScene.hud.counts.passed_unfalsified;
    legacyScene.hud.counts.passed = 5;
    const legacyHud = buildHudViewModel(legacyScene, "all");
    expect(legacyHud.counts.find(c => c.key === "passed_verified")?.count).toBe(0);
    expect(legacyHud.counts.find(c => c.key === "passed_unfalsified")?.count).toBe(5);

    const l1 = buildL1RailViewModel(scene, firstFeature.id)!;
    expect(l1.header.sampleCounts.map(item => [item.code, item.count])).toEqual([
      ["passed_verified", 1],
      ["passed_unfalsified", l1.header.sampleCountTotals.passed_unfalsified],
    ]);

    const branchId = scene.map.features.find(f => f.featureId === firstFeature.id)!.branchId;
    const branch = buildBranchRailViewModel(scene, branchId)!;
    expect(branch.sampleCountTotals.passed_verified).toBeGreaterThan(0);
    expect(branch.sampleCountTotals.passed_unfalsified).toBeGreaterThan(0);
    expect(branch.sampleCounts.find(item => item.code === "passed_verified")?.count).toBe(
      branch.sampleCountTotals.passed_verified,
    );
    expect(branch.sampleCounts.find(item => item.code === "passed_unfalsified")?.count).toBe(
      branch.sampleCountTotals.passed_unfalsified,
    );
    const branchStatusLine = scene.rail.branches.find(b => b.branchId === branchId)!.statusLine;
    expect(branchStatusLine).toContain("verified");
    expect(branchStatusLine).toContain("unfalsified");
    // The web says "unverified" for what the shared scene text still calls "unfalsified".
    const shown = branchStatusLine.replace("unfalsified", "unverified");
    expect(branch.statusLine).toBe(shown);
    const branchNode = buildBranchNodeViewModels(scene, "all").find(b => b.branchId === branchId)!;
    expect(branchNode.statusLine).toBe(shown);
  });

  test("L2 verification provenance formats all 6 verification states and absent", () => {
    const shaA = "a".repeat(40);
    const shaB = "b".repeat(40);
    const taskNumbers = new Map<string, number>([["task-8", 8]]);

    expect(describeL2Verification(undefined, taskNumbers)).toBeNull();

    expect(
      describeL2Verification(
        { state: "verified", source: "revert", commit: shaA, candidateSha: shaA, workItemId: "task-8" },
        taskNumbers,
      ),
    ).toEqual({
      state: "verified",
      referenceLabel: "Revert evidence",
      headline: "Revert-checked @aaaaaaa (reference only)",
      taskNumber: 8,
      taskLabel: "via Task #8",
      workItemId: "task-8",
      fullText: "Revert-checked @aaaaaaa (reference only) via Task #8",
      detail: null,
    });

    expect(
      describeL2Verification(
        { state: "verified", source: "revert", commit: shaA, workItemId: "unknown-task" },
        taskNumbers,
      ),
    ).toEqual({
      state: "verified",
      referenceLabel: "Revert evidence",
      headline: "Revert-checked @aaaaaaa (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert-checked @aaaaaaa (reference only)",
      detail: null,
    });

    expect(
      describeL2Verification(
        { state: "unfalsified", source: "revert", commit: shaB, reason: "A bound case still passed on the control" },
        taskNumbers,
      ),
    ).toEqual({
      state: "unfalsified",
      referenceLabel: "Revert evidence",
      headline: "Revert check @bbbbbbb (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert check @bbbbbbb (reference only)",
      detail: "A bound case still passed on the control",
    });

    expect(
      describeL2Verification({
        state: "error",
        source: "revert",
        commit: shaB,
        reason: "The confined control check timed out",
      }),
    ).toEqual({
      state: "error",
      referenceLabel: "Revert evidence",
      headline: "Revert check @bbbbbbb (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert check @bbbbbbb (reference only)",
      detail: "The confined control check timed out",
    });

    expect(
      describeL2Verification({
        state: "missing",
        source: "revert",
        commit: shaB,
        reason: "A bound case did not have comparable candidate and control results",
      }),
    ).toEqual({
      state: "missing",
      referenceLabel: "Revert evidence",
      headline: "Revert check @bbbbbbb (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert check @bbbbbbb (reference only)",
      detail: "A bound case did not have comparable candidate and control results",
    });

    expect(
      describeL2Verification({
        state: "declined",
        source: "revert",
        commit: shaB,
        reason: "The verification range changes test entry points or runner configuration",
      }),
    ).toEqual({
      state: "declined",
      referenceLabel: "Revert evidence",
      headline: "Revert check @bbbbbbb (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert check @bbbbbbb (reference only)",
      detail: "The verification range changes test entry points or runner configuration",
    });

    expect(
      describeL2Verification({
        state: "changed_since",
        source: "revert",
        commit: shaB,
        reason: "The feature paths or bound test file changed",
      }),
    ).toEqual({
      state: "changed_since",
      referenceLabel: "Revert evidence",
      headline: "Revert check @bbbbbbb (reference only)",
      taskNumber: null,
      taskLabel: null,
      workItemId: null,
      fullText: "Revert check @bbbbbbb (reference only)",
      detail: "The feature paths or bound test file changed",
    });
  });

  test("L2 Verify control is driven entirely by sampleScene.verifyIntent and scene/sample runningVerify", () => {
    const shaHead = "e".repeat(40);
    const shaBase = "c".repeat(40);

    // Absent verifyIntent and no runningVerify => no Verify control
    const legacySample = makeSampleScene({
      featureId: "lookup",
      id: "exact-match",
      boundBy: "test/records.test.ts :: matches exact record ID",
    });
    expect(deriveL2VerifyControl(legacySample)).toBeNull();

    // Enabled verifyIntent => idle & enabled, carrying the scene intent verbatim
    const enabledIntent = {
      code: "verify_sample" as const,
      params: { featureId: "lookup", sampleId: "exact-match" },
      enabled: true as const,
      disabledReason: null,
    };
    const enabledSample = makeSampleScene({
      featureId: "lookup",
      id: "exact-match",
      verifyIntent: enabledIntent,
    });
    expect(deriveL2VerifyControl(enabledSample)).toEqual({
      state: "idle",
      enabled: true,
      label: "Verify",
      disabledReason: null,
      statusNote: null,
      error: null,
      intent: enabledIntent,
    });

    // Disabled verifyIntent => disabled button with scene's disabledReason (no web-side rules)
    const noCommandIntent = {
      code: "verify_sample" as const,
      params: { featureId: "lookup", sampleId: "exact-match" },
      enabled: false as const,
      disabledReason: "Board has no test command",
    };
    const noCommandSample = makeSampleScene({
      featureId: "lookup",
      id: "exact-match",
      boundBy: "test/records.test.ts :: matches exact record ID",
      verifyIntent: noCommandIntent,
    });
    expect(deriveL2VerifyControl(noCommandSample)).toEqual({
      state: "disabled",
      enabled: false,
      label: "Verify",
      disabledReason: "Board has no test command",
      statusNote: "Board has no test command",
      error: null,
      intent: noCommandIntent,
    });

    const unboundIntent = {
      code: "verify_sample" as const,
      params: { featureId: "csv", sampleId: "csv-row" },
      enabled: false as const,
      disabledReason: "The sample has no bound test",
    };
    const unboundSample = makeSampleScene({
      featureId: "csv",
      id: "csv-row",
      boundBy: null,
      reasons: [{ code: "no_test_bound", text: "No test is bound to this sample." }],
      source: { code: "not_found", text: "Source not found." },
      verifyIntent: unboundIntent,
    });
    expect(deriveL2VerifyControl(unboundSample)).toEqual({
      state: "disabled",
      enabled: false,
      label: "Verify",
      disabledReason: "The sample has no bound test",
      statusNote: "The sample has no bound test",
      error: null,
      intent: unboundIntent,
    });

    // While Verify runs on this sample (from sampleScene.runningVerify)
    const runningVerify = {
      id: "v1",
      startedAt: "2026-12-03T10:00:00Z",
      featureId: "lookup",
      sampleId: "exact-match",
      head: shaHead,
      baseSha: shaBase,
    };
    const busyIntent = {
      code: "verify_sample" as const,
      params: { featureId: "lookup", sampleId: "exact-match" },
      enabled: false as const,
      disabledReason: "Board verification is already running",
    };
    const runningSample = makeSampleScene({
      featureId: "lookup",
      id: "exact-match",
      runningVerify,
      verifyIntent: busyIntent,
    });
    expect(deriveL2VerifyControl(runningSample)).toEqual({
      state: "running",
      enabled: false,
      label: "Verifying…",
      disabledReason: "Board verification is already running",
      statusNote: "Verifying @eeeeeee against @ccccccc…",
      error: null,
      intent: busyIntent,
    });

    // While Verify runs on this sample (from scene.hud.runningVerify fallback)
    const viewWithVerify: BoardView = {
      ...structuredClone(loadGoldenView("twelve")),
      runningVerify,
    };
    const sceneWithVerify = compileBoardScene(viewWithVerify);
    expect(sceneWithVerify.hud.runningVerify).toEqual(runningVerify);
    expect(
      deriveL2VerifyControl(
        makeSampleScene({
          featureId: "lookup",
          id: "exact-match",
          verifyIntent: busyIntent,
        }),
        sceneWithVerify,
      ),
    ).toEqual({
      state: "running",
      enabled: false,
      label: "Verifying…",
      disabledReason: "Board verification is already running",
      statusNote: "Verifying @eeeeeee against @ccccccc…",
      error: null,
      intent: busyIntent,
    });

    // While Verify runs on a DIFFERENT sample, selected sample uses verifyIntent.disabledReason
    const otherBusyIntent = {
      code: "verify_sample" as const,
      params: { featureId: "edit", sampleId: "save-title" },
      enabled: false as const,
      disabledReason: "Board verification is already running",
    };
    const otherSample = makeSampleScene({
      featureId: "edit",
      id: "save-title",
      runningVerify,
      verifyIntent: otherBusyIntent,
    });
    expect(deriveL2VerifyControl(otherSample, sceneWithVerify)).toEqual({
      state: "disabled",
      enabled: false,
      label: "Verify",
      disabledReason: "Board verification is already running",
      statusNote: "Board verification is already running",
      error: null,
      intent: otherBusyIntent,
    });

    // While Verify runs, HUD and L1 Run tests are disabled with the scene's reason
    const hud = buildHudViewModel(sceneWithVerify, "all");
    expect(hud.running).toBe(true);
    expect(hud.runningVerify).toEqual(runningVerify);
    const hudRunTests = hud.actionControls.find(c => c.intent.code === "run_tests")!;
    expect(hudRunTests.label).toBe("Run tests");
    expect(hudRunTests.intent.enabled).toBe(false);
    expect(hudRunTests.intent.disabledReason).toBe("Board verification is already running.");

    const firstFeatureId = sceneWithVerify.rail.features[0]!.featureId;
    const l1 = buildL1RailViewModel(sceneWithVerify, firstFeatureId)!;
    const l1RunTests = l1.header.actionControls.find(c => c.intent.code === "run_tests")!;
    expect(l1RunTests.label).toBe("Run tests");
    expect(l1RunTests.intent.enabled).toBe(false);
    expect(l1RunTests.intent.disabledReason).toBe("Board verification is already running.");
  });

  test("refused Verify (409 conflict and 400) reports server message then refetches scene, and WS board broadcast refetches", async () => {
    const originalFetch = globalThis.fetch;
    const calls: { url: string; method?: string; body?: string }[] = [];
    let nextResponse: () => Response = () =>
      Response.json({ verifyId: "verify-123" }, { status: 202 });

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({
        url,
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return nextResponse();
    }) as typeof fetch;

    try {
      const client = createApiClient("tok");
      const events: string[] = [];
      const refetchScene = async () => {
        events.push("refetch");
      };
      const onError = (message: string) => {
        events.push(`error:${message}`);
      };

      const started = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(started).toEqual({ ok: true, verifyId: "verify-123" });
      expect(events).toEqual(["refetch"]);
      expect(calls[0]).toEqual({
        url: "/api/projects/proj-1/board/verify",
        method: "POST",
        body: JSON.stringify({ featureId: "lookup", sampleId: "exact-match" }),
      });

      // 400 with { error } => shows server message then refetches scene
      events.length = 0;
      nextResponse = () =>
        Response.json(
          { error: "No first-parent base for this feature. Provide a base commit" },
          { status: 400 },
        );
      const badReq = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(badReq).toEqual({
        ok: false,
        error: "No first-parent base for this feature. Provide a base commit",
      });
      expect(events).toEqual([
        "error:No first-parent base for this feature. Provide a base commit",
        "refetch",
      ]);

      // 400 with { message } => shows server message then refetches scene
      events.length = 0;
      nextResponse = () =>
        Response.json(
          { message: "Committed Board has no bound test for this sample" },
          { status: 400 },
        );
      const badReqMessage = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(badReqMessage).toEqual({
        ok: false,
        error: "Committed Board has no bound test for this sample",
      });
      expect(events).toEqual([
        "error:Committed Board has no bound test for this sample",
        "refetch",
      ]);

      // 409 verify conflict with server message => shows server message then refetches scene
      events.length = 0;
      nextResponse = () =>
        Response.json(
          { verifyId: "v-busy", message: "Verification already in progress on another sample" },
          { status: 409 },
        );
      const verifyConflictCustom = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(verifyConflictCustom).toEqual({
        ok: false,
        conflict: true,
        error: "Verification already in progress on another sample",
      });
      expect(events).toEqual([
        "error:Verification already in progress on another sample",
        "refetch",
      ]);

      // 409 verify conflict with { verifyId } only => shows conflict message then refetches scene
      events.length = 0;
      nextResponse = () => Response.json({ verifyId: "v-busy" }, { status: 409 });
      const verifyConflict = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(verifyConflict).toEqual({
        ok: false,
        conflict: true,
        error: "Board verification is already running.",
      });
      expect(events).toEqual([
        "error:Board verification is already running.",
        "refetch",
      ]);

      // 409 test run conflict with { runId } => shows conflict message then refetches scene
      events.length = 0;
      nextResponse = () => Response.json({ runId: "r-busy" }, { status: 409 });
      const runConflict = await executeBoardSampleVerify({
        projectId: "proj-1",
        featureId: "lookup",
        sampleId: "exact-match",
        api: client,
        refetchScene,
        onError,
      });
      expect(runConflict).toEqual({
        ok: false,
        conflict: true,
        error: "Board tests are already running.",
      });
      expect(events).toEqual([
        "error:Board tests are already running.",
        "refetch",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Board broadcast triggers refetch on completion
    const refetchedProjects: string[] = [];
    const scheduled: (() => void)[] = [];
    const refetcher = createDebouncedBoardRefetcher<number>(
      pid => refetchedProjects.push(pid),
      300,
      {
        schedule: cb => {
          scheduled.push(cb);
          return scheduled.length;
        },
        cancel: () => {},
      },
    );
    refetcher.onWsMessage({ type: "board", projectId: "proj-1", rev: 9 }, "proj-1");
    expect(scheduled).toHaveLength(1);
    scheduled[0]!();
    expect(refetchedProjects).toEqual(["proj-1"]);
  });

  test("card and node rects are identical with and without a running Verify across tree and graph layouts", () => {
    const baseView: BoardView = structuredClone(loadGoldenView("twelve"));
    delete baseView.runningVerify;
    const firstFeature = baseView.features[0]!;
    const firstSample = firstFeature.samples[0]!;
    const runningView: BoardView = {
      ...structuredClone(baseView),
      runningVerify: {
        id: "verify-rect-check",
        startedAt: "2026-12-03T10:15:00.000Z",
        featureId: firstFeature.id,
        sampleId: firstSample.id,
        head: "e".repeat(40),
        baseSha: "c".repeat(40),
      },
    };

    const idleScene = compileBoardScene(baseView);
    const runningScene = compileBoardScene(runningView);
    expect(idleScene.hud.runningVerify).toBeUndefined();
    expect(runningScene.hud.runningVerify).toEqual(runningView.runningVerify);

    const levels: readonly BoardLevel[] = ["L0", "branch", "L1", "L2"];
    const lenses: readonly BoardLens[] = ["all", "attention"];
    for (const level of levels) {
      for (const lens of lenses) {
        const idleLayout = layoutBoardScene(idleScene, 1280, level, lens, {
          mapClientWidthPx: 925,
        });
        const runningLayout = layoutBoardScene(runningScene, 1280, level, lens, {
          mapClientWidthPx: 925,
        });

        expect(runningLayout.canvas).toEqual(idleLayout.canvas);
        expect(runningLayout.trunkNode).toEqual(idleLayout.trunkNode);
        expect(runningLayout.branches).toEqual(idleLayout.branches);
        expect(runningLayout.features).toEqual(idleLayout.features);
        expect(runningLayout.freePlaces).toEqual(idleLayout.freePlaces);
      }
    }

    const idleGraph = layoutBoardGraph(idleScene.graph, 925);
    const runningGraph = layoutBoardGraph(runningScene.graph, 925);
    expect(runningGraph.canvas).toEqual(idleGraph.canvas);
    expect(runningGraph.nodes.map(n => ({ featureId: n.featureId, rect: n.rect, pxRect: n.pxRect }))).toEqual(
      idleGraph.nodes.map(n => ({ featureId: n.featureId, rect: n.rect, pxRect: n.pxRect })),
    );
  });

  test("narrow widths stack the Board rail below the map so it never covers the map, and Verify 409 avoids duplicate messages (Task 16.12)", () => {
    const narrow390 = computeBoardAreas(342, "L0");
    expect(narrow390.stacked).toBe(true);
    expect(narrow390.railOverlaysMap).toBe(false);
    expect(narrow390.mapArea.width).toBe(342);
    expect(narrow390.railArea.width).toBe(342);

    const narrow800 = computeBoardAreas(752, "L0");
    expect(narrow800.stacked).toBe(true);
    expect(narrow800.railOverlaysMap).toBe(false);
    expect(narrow800.mapArea.width).toBe(752);

    const desktop1280 = computeBoardAreas(1232, "L0");
    expect(desktop1280.stacked).toBe(false);
    expect(desktop1280.railArea.width).toBe(BOARD_RAIL_WIDTH_PX);
    expect(desktop1280.mapArea.width).toBe(1232 - BOARD_RAIL_WIDTH_PX);

    // Verify 409: when scene refreshes with disabledReason alongside verifyError, suppress duplicate statusNote
    const conflictSample = makeSampleScene({
      featureId: "lookup",
      id: "exact-match",
      verifyIntent: {
        code: "verify_sample",
        params: { featureId: "lookup", sampleId: "exact-match" },
        enabled: false,
        disabledReason: "Board tests are already running",
      },
    });
    const controlWith409 = deriveL2VerifyControl(conflictSample, null, {
      verifyError: "Board tests are already running.",
    });
    expect(controlWith409?.state).toBe("disabled");
    expect(controlWith409?.statusNote).toBeNull();
    expect(controlWith409?.error).toBe("Board tests are already running.");
  });
});
