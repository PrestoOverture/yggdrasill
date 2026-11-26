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
  BOARD_RAIL_WIDTH_PX,
  BOARD_REFETCH_DEBOUNCE_MS,
  buildAskAgentPromptFromScene,
  buildCardViewModels,
  buildHudViewModel,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  buildMoveSlotOptions,
  collectAllSceneIntents,
  collectRenderedControlIntents,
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
  parseBoardTestRunResponse,
  parseBoardWsMessage,
  reduceBoardNav,
  resolveAskAgentSessionId,
  resolveCardSalience,
  shouldRefetchBoardOnWsMessage,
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
  "failed-and-decision",
  "busy",
  "twelve",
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

function makeSampleScene(overrides: Partial<BoardSampleScene> = {}): BoardSampleScene {
  return boardSampleSceneSchema.parse({
    version: 1,
    featureId: "move",
    id: "replay",
    text: "A replay keeps the card in place.",
    layer: { code: "inference", text: null },
    proposalLabel: null,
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
  test("layoutBoardScene keeps card rects, scale, and non-overlapping map/rail areas identical across L0, L1, L2 and both lenses", () => {
    const levels: readonly BoardLevel[] = ["L0", "L1", "L2"];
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
            expect(current.cards, `${name} ${width}px ${level} ${lens}`).toEqual(baseline.cards);
            expect(current.freeSlots, `${name} ${width}px ${level} ${lens}`).toEqual(
              baseline.freeSlots,
            );
          }
        }
      }
    }
  });
});

describe("BoardScene L0 card budget conformance (§4.2 & §8)", () => {
  test("L0 cards render exact card.lines and omit line 4 when signal is null", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      const cards = buildCardViewModels(scene, "all");
      expect(cards).toHaveLength(scene.map.cards.length);

      for (let i = 0; i < scene.map.cards.length; i += 1) {
        const raw = scene.map.cards[i]!;
        const vm = cards[i]!;
        const [line1, line2, line3, line4] = raw.lines;

        if (line4.signal === null) {
          expect(vm.visibleLines, `${name}:${raw.featureId}`).toHaveLength(3);
        } else {
          expect(vm.visibleLines, `${name}:${raw.featureId}`).toHaveLength(4);
          expect(vm.visibleLines[3]).toEqual({ line: 4, kind: "signal", signal: line4.signal });
        }

        expect(vm.visibleLines[0]).toMatchObject({
          line: 1,
          kind: "title_status",
          title: line1.title,
          status: { token: line1.status },
        });
        expect(vm.visibleLines[1]).toEqual({
          line: 2,
          kind: "one_line",
          text: line2.oneLine,
        });

        const line3Vm = vm.visibleLines[2]!;
        expect(line3Vm.kind).toBe("samples_reason");
        if (line3Vm.kind === "samples_reason") {
          expect(line3Vm.primaryReason).toEqual(line3.primaryReason);
          const totalInCounts = Object.values(line3.sampleCounts).reduce((a, b) => a + b, 0);
          const totalInChips = line3Vm.sampleCounts.reduce((a, chip) => a + chip.count, 0);
          expect(totalInChips).toBe(totalInCounts);
        }
      }
    }
  });

  test("attention lens changes card salience presentation only, never positions or raw counts", () => {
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
      for (let i = 0; i < scene.map.cards.length; i += 1) {
        const raw = scene.map.cards[i]!;
        const vm = cards[i]!;
        const line1 = vm.visibleLines[0]!;
        expect(line1.kind).toBe("title_status");
        if (line1.kind !== "title_status") continue;

        expect(line1.title).toBe(raw.lines[0].title);
        expect(line1.status.display, `${name}:${raw.featureId}`).toBe("symbol_only");
        expect(line1.status.visibleText, `${name}:${raw.featureId}`).toBeNull();
        expect(line1.status.accessibleLabel, `${name}:${raw.featureId}`).toBe(
          raw.lines[0].status.text,
        );
        expect(line1.status.visual.symbol, `${name}:${raw.featureId}`).toBe(
          expectedSymbols[raw.lines[0].status.code],
        );
        if (raw.lines[0].status.code === "passed_unfalsified") {
          expect(line1.status.accessibleLabel).toBe("passed · not falsified");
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

  test("every stale card and stale sample exposes non-empty reason text across L0, L1, and L2", () => {
    for (const [name, scene] of GOLDEN_SCENES) {
      for (const card of buildCardViewModels(scene, "all")) {
        const line1 = card.visibleLines[0]!;
        const line3 = card.visibleLines[2]!;
        if (line1.kind === "title_status" && line1.status.token.code === "stale") {
          expect(line3.kind).toBe("samples_reason");
          if (line3.kind === "samples_reason") {
            expect(line3.primaryReason?.text.trim().length, `${name}:${card.featureId}`).toBeGreaterThan(0);
          }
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

  test("dispatchBoardIntent maps all 15 intent codes, respects disabledReason, and handles 409 conflicts", async () => {
    const scene = GOLDEN_SCENES.get("failed-and-decision")!;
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
      async confirmBoardFeature(projectId, featureId, expectedRev) {
        calls.push(`confirmBoardFeature:${projectId}:${featureId}:${expectedRev}`);
        if (nextMutationResult === "conflict") {
          return { status: "conflict", message: BOARD_CONFLICT_NOTICE };
        }
        if (nextMutationResult === "error") {
          return { status: "error", message: "Server error" };
        }
        return { status: "ok", boardRev: expectedRev + 1 };
      },
      async rejectBoardFeature(projectId, featureId, expectedRev) {
        calls.push(`rejectBoardFeature:${projectId}:${featureId}:${expectedRev}`);
        return { status: "ok", boardRev: expectedRev + 1 };
      },
      async confirmBoardItem(projectId, featureId, itemId, expectedRev) {
        calls.push(`confirmBoardItem:${projectId}:${featureId}:${itemId}:${expectedRev}`);
        return { status: "ok", boardRev: expectedRev + 1 };
      },
      async rejectBoardItem(projectId, featureId, itemId, expectedRev) {
        calls.push(`rejectBoardItem:${projectId}:${featureId}:${itemId}:${expectedRev}`);
        return { status: "ok", boardRev: expectedRev + 1 };
      },
      async moveBoardFeature(projectId, featureId, slot, expectedRev) {
        calls.push(`moveBoardFeature:${projectId}:${featureId}:${slot.row},${slot.col}:${expectedRev}`);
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
        code: "confirm_feature",
        params: { featureId: "draft", expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    await dispatchBoardIntent(
      {
        code: "reject_feature",
        params: { featureId: "draft", expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    await dispatchBoardIntent(
      {
        code: "confirm_all_drafts",
        params: { expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    await dispatchBoardIntent(
      {
        code: "confirm_intent",
        params: { featureId: "move", itemId: "vacancy", expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );
    await dispatchBoardIntent(
      {
        code: "reject_intent",
        params: { featureId: "move", itemId: "cancel", expectedRev: 12 },
        enabled: true,
        disabledReason: null,
      },
      context,
    );

    await dispatchBoardIntent(
      {
        code: "move_feature",
        params: { featureId: "move", expectedRev: 12 },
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
        params: { featureId: "move", slot: { row: 1, col: 2 }, expectedRev: 12 },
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
      "confirmBoardFeature:proj-1:draft:12",
      "rejectBoardFeature:proj-1:draft:12",
      "confirmBoardFeature:proj-1:draft:12",
      "confirmBoardItem:proj-1:move:vacancy:12",
      "rejectBoardItem:proj-1:move:cancel:12",
      "moveBoardFeature:proj-1:move:1,2:12",
    ]);
    expect(refetchCount).toBe(8);
    expect(errorMsg).toBeNull();

    // 409 conflict refetches scene and notifies onConflict
    nextMutationResult = "conflict";
    const conflictRes = await dispatchBoardIntent(
      {
        code: "confirm_feature",
        params: { featureId: "draft", expectedRev: 12 },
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
    expect(refetchCount).toBe(9);
  });
});

describe("HUD, Rail, and Move dialog view-models", () => {
  test("HUD emphasizes non-zero needsDecision and failed counts and formats lastRun timestamps cleanly", () => {
    const failedScene = GOLDEN_SCENES.get("failed-and-decision")!;
    const failedHud = buildHudViewModel(failedScene, "all", { timeZone: "UTC" });
    const decisions = failedHud.counts.find(c => c.key === "needsDecision");
    const failed = failedHud.counts.find(c => c.key === "failed");
    const passed = failedHud.counts.find(c => c.key === "passed");
    expect(decisions?.emphasized).toBe(true);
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
      "coverage_gap",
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
      GOLDEN_SCENES.get("failed-and-decision")!,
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

  test("buildMoveSlotOptions produces coordinate-free spatial slots matching map.bounds and freeSlots", () => {
    const scene = GOLDEN_SCENES.get("calm")!;
    const moveGrid = buildMoveSlotOptions(scene, "lookup");
    expect(moveGrid.rows).toBe(2);
    expect(moveGrid.cols).toBe(4);
    expect(moveGrid.options).toHaveLength(8);
    expect(moveGrid.options.filter(o => o.kind === "current").map(o => o.slot)).toEqual([
      { row: 0, col: 0 },
    ]);
    expect(moveGrid.options.filter(o => o.kind === "occupied").map(o => o.label)).toEqual([
      "Swap with Search the indexed catalog",
    ]);
    expect(moveGrid.options.filter(o => o.kind === "free")).toHaveLength(6);
    for (const option of moveGrid.options) {
      expect(option.label).not.toMatch(/\d+\s*,\s*\d+/);
    }
  });
});

describe("navigation state machine L0 -> L1 -> L2, Escape, and scene reconciliation", () => {
  const scene = GOLDEN_SCENES.get("failed-and-decision")!;

  test("transitions L0 -> L1 -> L2, steps up on Escape, and reconciles when features or samples disappear", () => {
    let nav = initialBoardNav;
    expect(nav).toEqual({ level: "L0" });

    nav = reduceBoardNav(nav, { type: "select_feature", featureId: "move" });
    expect(nav).toEqual({ level: "L1", featureId: "move" });

    nav = reduceBoardNav(nav, { type: "select_sample", featureId: "move", sampleId: "replay" });
    expect(nav).toEqual({ level: "L2", featureId: "move", sampleId: "replay" });

    expect(reduceBoardNav(nav, { type: "reconcile", scene })).toEqual({
      level: "L2",
      featureId: "move",
      sampleId: "replay",
    });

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

    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L1", featureId: "move" });
    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L0" });
    nav = reduceBoardNav(nav, { type: "escape" });
    expect(nav).toEqual({ level: "L0" });
  });
});

describe("still-used helpers: Ask agent, drafting, WS debouncing, formatting", () => {
  test("buildAskAgentPromptFromScene and resolveAskAgentSessionId", () => {
    const scene = GOLDEN_SCENES.get("failed-and-decision")!;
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
