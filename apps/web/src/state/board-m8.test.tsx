import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BOARD_SCENE_BASE_SEQ_HEADER,
  boardM8SignalSchema,
  boardSceneM8RefreshResponseSchema,
  boardSceneSchema,
  boardViewSchema,
  compileBoardScene,
  conversationCardEntrySchema,
  workItemSchema,
  type BoardIntent,
  type BoardM8Signal,
  type BoardM8Snapshot,
  type BoardScene,
  type BoardSceneBase,
  type BoardSceneM8RefreshResponse,
  type BoardView,
  type ConversationCardEntry,
  type ConversationMessageEntry,
  type ResolveApprovalCardResponse,
  type WorkItem,
} from "@ygg/protocol";
import { createApiClient, parseBoardSceneBaseSeqHeader } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import type { M8Client } from "../api/m8-client.js";
import {
  connectSocketController,
  type SocketLike,
  type WebServerMessage,
} from "../api/socket.js";
import { setUiLocale, STRINGS } from "../i18n/strings.js";
import { BoardGraph } from "../views/BoardGraph.js";
import { BoardNodeMarkers, ConcernMarker } from "../views/BoardNodeContent.js";
import { FeatureNode, L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { buildGraphViewModel, layoutBoardGraph } from "./board-graph.js";
import {
  applyBoardSceneM8Refresh,
  buildFeatureMarkersViewModel,
  buildL0AttentionEntries,
  buildL0ReadyGroup,
  buildL0RailViewModel,
  buildL1ComingUp,
  buildL1RailViewModel,
  buildL1WaitingForYou,
  classifyBoardWsRefresh,
  collectAllSceneIntents,
  collectRenderedControlIntents,
  createBoardM8IntentHandlersFromClient,
  createBoardSceneM8State,
  createBoardSceneSyncController,
  didBoardSceneBaseChange,
  dispatchBoardM8Intent,
  buildFeatureNodeViewModels,
  layoutBoardScene,
  parseBoardM8Signal,
  resolveSalience,
  shouldRefreshBoardForM8Update,
  type BoardViewportMeasurement,
} from "./board.js";

const FIXTURES_DIR = resolve(
  import.meta.dir,
  "../../../../packages/protocol/fixtures/board-scene",
);

function readJson(relPath: string): unknown {
  return JSON.parse(readFileSync(resolve(FIXTURES_DIR, relPath), "utf8"));
}

function loadFailedView(): BoardView {
  return boardViewSchema.parse(readJson("failed/view.json"));
}

function loadM8Snapshot(): BoardM8Snapshot {
  const raw = readJson("m8/snapshot.json") as {
    revision: number;
    workItems: unknown[];
    cards: unknown[];
    tasks: Record<string, NonNullable<BoardM8Snapshot["tasks"]> extends ReadonlyMap<string, infer T> ? T : never>;
  };
  return {
    revision: raw.revision,
    workItems: raw.workItems.map(item => workItemSchema.parse(item)),
    cards: raw.cards.map(card => conversationCardEntrySchema.parse(card)),
    tasks: new Map(Object.entries(raw.tasks)),
  };
}

function loadM8GoldenScene(): BoardScene {
  return boardSceneSchema.parse(readJson("m8/scene.json"));
}

const VIEWPORTS: readonly BoardViewportMeasurement[] = [
  { containerWidthPx: 1280, mapClientWidthPx: 820 },
  { containerWidthPx: 1440, mapClientWidthPx: 960 },
];

const noop = () => {};

afterEach(() => {
  setUiLocale("en");
});

describe("M12 Board state (18.3)", () => {
  test("SC1: maps Tree & Graph markers from scene, preserves needs_you under attention lens, and omits markers on base scenes", () => {
    const baseScene = compileBoardScene(loadFailedView());
    const m8Scene = loadM8GoldenScene();

    const baseTree = buildFeatureNodeViewModels(baseScene, "all");
    const baseGraph = buildGraphViewModel(baseScene, { level: "L0" }, "all");
    expect(baseTree.every(node => node.markers === undefined)).toBe(true);
    expect(baseGraph.nodes.every(node => node.markers === undefined)).toBe(true);

    const m8TreeAll = buildFeatureNodeViewModels(m8Scene, "all");
    const m8TreeAttn = buildFeatureNodeViewModels(m8Scene, "attention");
    const m8GraphAttn = buildGraphViewModel(m8Scene, { level: "L0" }, "attention");

    expect(resolveSalience("needs_you", "all")).toBe("needs_you");
    expect(resolveSalience("needs_you", "attention")).toBe("needs_you");

    for (const sceneFeature of m8Scene.map.features) {
      const expectedMarkers = buildFeatureMarkersViewModel(sceneFeature.markers);
      const treeNode = m8TreeAll.find(node => node.featureId === sceneFeature.featureId)!;
      const attnTreeNode = m8TreeAttn.find(node => node.featureId === sceneFeature.featureId)!;
      const graphNodeScene = m8Scene.graph.nodes.find(n => n.featureId === sceneFeature.featureId)!;
      const graphNode = m8GraphAttn.nodes.find(n => n.featureId === sceneFeature.featureId)!;

      expect(treeNode.markers).toEqual(expectedMarkers);
      expect(graphNode.markers).toEqual(buildFeatureMarkersViewModel(graphNodeScene.markers));

      if (sceneFeature.salience === "needs_you") {
        expect(attnTreeNode.effectiveSalience).toBe("needs_you");
        expect(graphNode.salience).toBe("needs_you");
      }
      if (expectedMarkers?.needsYou) {
        expect(treeNode.ariaLabel).toContain(expectedMarkers.needsYou.text);
      }
      if (expectedMarkers?.upcoming) {
        expect(treeNode.ariaLabel).toContain(expectedMarkers.upcoming.text);
      }
    }
  });

  test("SC1: L0 groups pending_decision attention separate from calm Ready to merge with card deduplication & unscoped L0-only cards", () => {
    const scene = loadM8GoldenScene();
    const l0 = buildL0RailViewModel(scene);

    // Confirm attention items & ready group remain separate and decisions deduplicate by cardId.
    const decisionEntries = l0.attentionEntries.filter(
      (e): e is Extract<typeof e, { kind: "decision" }> => e.kind === "decision",
    );
    const cardIds = decisionEntries.map(e => e.decision.cardId);
    expect(new Set(cardIds).size).toBe(cardIds.length);
    expect(cardIds).toEqual(scene.m8!.decisions.map(d => d.cardId));

    // Unscoped decisions appear in L0 only, never in any feature's L1 rail.
    const unscoped = scene.m8!.decisions.filter(d => d.featureIds.length === 0);
    expect(unscoped.length).toBeGreaterThan(0);
    for (const d of unscoped) {
      expect(cardIds).toContain(d.cardId);
      for (const f of scene.rail.features) {
        const l1 = buildL1RailViewModel(scene, f.featureId);
        expect(l1?.waitingForYou?.decisions.some(item => item.cardId === d.cardId) ?? false).toBe(
          false,
        );
      }
    }

    // Simulated duplicate pending_decision items in rail.attention still deduplicate cleanly in UI VM.
    const dupScene: BoardScene = {
      ...scene,
      rail: {
        ...scene.rail,
        attention: [
          ...scene.rail.attention,
          ...scene.rail.attention.filter(item => item.code === "pending_decision"),
        ],
      },
    };
    const dedupedDecisions = buildL0AttentionEntries(dupScene).filter(e => e.kind === "decision");
    expect(dedupedDecisions.map(e => e.decision.cardId)).toEqual(cardIds);

    const readyGroup = buildL0ReadyGroup(scene);
    expect(readyGroup).not.toBeNull();
    expect(readyGroup!.title).toBe(scene.m8!.titles.readyToMerge);
    expect(readyGroup!.items.map(r => r.workItemId)).toEqual(scene.m8!.ready.map(r => r.workItemId));
    expect(l0.attentionEntries.every(e => e.kind !== "decision" || !("candidateSha" in e.decision))).toBe(
      true,
    );
  });

  test("SC1: L1 Waiting for you and Coming up resolve from rail.features[] references into scene.m8 with also-affects chips", () => {
    const scene = loadM8GoldenScene();
    const targetFeature = scene.rail.features.find(
      f => (f.waitingForYou?.items.length ?? 0) > 0 && (f.comingUp?.items.length ?? 0) > 0,
    );
    expect(targetFeature).toBeDefined();

    const waiting = buildL1WaitingForYou(scene, targetFeature!);
    const coming = buildL1ComingUp(scene, targetFeature!);
    const l1 = buildL1RailViewModel(scene, targetFeature!.featureId);

    expect(waiting).not.toBeNull();
    expect(coming).not.toBeNull();
    expect(l1?.waitingForYou).toEqual(waiting);
    expect(l1?.comingUp).toEqual(coming);

    const multiFeatureDecision = waiting!.decisions.find(d => d.featureIds.length > 1);
    expect(multiFeatureDecision).toBeDefined();
    expect(multiFeatureDecision!.otherFeatures.length).toBe(
      multiFeatureDecision!.featureIds.length - 1,
    );
    expect(
      multiFeatureDecision!.otherFeatures.every(
        link => link.featureId !== targetFeature!.featureId && link.intent?.code === "zoom_to_feature",
      ),
    ).toBe(true);

    // Conformance: every rendered intent across L0/branch/L1 in M8 scene is listed in collectAllSceneIntents.
    const allIntents = collectAllSceneIntents(scene);
    for (const lens of ["all", "attention"] as const) {
      for (const nav of [
        { level: "L0" as const },
        { level: "branch" as const, branchId: scene.map.branches[0]!.branchId },
        { level: "L1" as const, featureId: targetFeature!.featureId },
      ]) {
        const rendered = collectRenderedControlIntents(scene, nav, lens);
        for (const intent of rendered) {
          expect(allIntents).toContainEqual(intent);
        }
      }
    }
  });

  test("SC1: M8 refresh state uses server base.seq and revision to apply newer scenes and drop stale responses", () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const clearedM8Snapshot: BoardM8Snapshot = {
      revision: initialM8.revision + 1,
      workItems: [],
      cards: [],
    };
    const sceneRev2 = compileBoardScene(view, { m8: clearedM8Snapshot });

    const makeBase = (seq: number): BoardSceneBase => ({
      seq,
      head: view.head,
      boardRev: view.boardRev,
      runId: view.lastRun?.id ?? null,
      seenCommit: null,
    });

    const state1 = createBoardSceneM8State(sceneRev1, 100);
    expect(state1.baseSeq).toBe(100);
    expect(state1.m8Revision).toBe(initialM8.revision);

    // Lower revision is dropped even on same or higher base.seq.
    const lowerRevSameBase = applyBoardSceneM8Refresh(state1, {
      kind: "m8_refresh",
      response: {
        base: makeBase(100),
        revision: initialM8.revision - 1,
        scene: sceneRev1,
      },
    });
    expect(lowerRevSameBase).toBe(state1);

    const lowerRevHigherBase = applyBoardSceneM8Refresh(state1, {
      kind: "m8_refresh",
      response: {
        base: makeBase(105),
        revision: initialM8.revision - 1,
        scene: sceneRev1,
      },
    });
    expect(lowerRevHigherBase).toBe(state1);

    // Lower base.seq is dropped even with higher M8 revision.
    const lowerBaseHigherRev = applyBoardSceneM8Refresh(state1, {
      kind: "m8_refresh",
      response: {
        base: makeBase(99),
        revision: initialM8.revision + 5,
        scene: sceneRev2,
      },
    });
    expect(lowerBaseHigherRev).toBe(state1);

    // Same base.seq with higher revision replaces the scene cleanly without changing base.
    const state2 = applyBoardSceneM8Refresh(state1, {
      kind: "m8_refresh",
      response: {
        base: makeBase(100),
        revision: clearedM8Snapshot.revision,
        scene: sceneRev2,
      },
    });
    expect(state2).not.toBe(state1);
    expect(state2.baseSeq).toBe(100);
    expect(state2.m8Revision).toBe(clearedM8Snapshot.revision);
    expect(didBoardSceneBaseChange(state1, state2)).toBe(false);
    expect(state2.scene.m8?.decisions).toEqual([]);
    expect(
      state2.scene.rail.attention.some(item => item.code === "pending_decision"),
    ).toBe(false);
    expect(state2.scene.map.features.some(f => f.salience === "needs_you")).toBe(false);
    expect(state2.scene.map.features.every(f => !f.markers?.needsYou)).toBe(true);

    // Newer base.seq with equal revision replaces the scene and marks baseChanged.
    const state3 = applyBoardSceneM8Refresh(state2, {
      kind: "m8_refresh",
      response: {
        base: makeBase(101),
        revision: clearedM8Snapshot.revision,
        scene: sceneRev2,
      },
    });
    expect(state3.baseSeq).toBe(101);
    expect(didBoardSceneBaseChange(state2, state3)).toBe(true);

    // Full scene reload with lower baseSeq is dropped; newer baseSeq updates held baseSeq.
    expect(
      applyBoardSceneM8Refresh(state3, {
        kind: "full_scene",
        scene: sceneRev2,
        baseSeq: 100,
      }),
    ).toBe(state3);
    const state4 = applyBoardSceneM8Refresh(state3, {
      kind: "full_scene",
      scene: sceneRev2,
      baseSeq: 110,
    });
    expect(state4.baseSeq).toBe(110);

    // Fallback when no server baseSeq is present still drops lower m8.revision on same base.
    const fallbackState = createBoardSceneM8State(sceneRev2, null);
    expect(fallbackState.baseSeq).toBeNull();
    expect(
      applyBoardSceneM8Refresh(fallbackState, {
        kind: "full_scene",
        scene: sceneRev1,
        baseSeq: null,
      }),
    ).toBe(fallbackState);

    // WS M8 refresh filter: board_m8 for active project + m8_ready only; ordinary M8 frames do not refetch.
    expect(
      shouldRefreshBoardForM8Update({ type: "board_m8", projectId: "records", revision: 5 }, "records"),
    ).toBe(true);
    expect(
      shouldRefreshBoardForM8Update({ type: "board_m8", projectId: "other", revision: 5 }, "records"),
    ).toBe(false);
    expect(shouldRefreshBoardForM8Update({ type: "m8_ready" }, "records")).toBe(true);
    expect(shouldRefreshBoardForM8Update({ type: "m8_ready" }, null)).toBe(false);
    expect(
      shouldRefreshBoardForM8Update(
        {
          type: "m8_project_settings",
          revision: 2,
          settings: {
            projectId: "records",
            coordinatorProfileId: null,
            instructions: "",
            decisions: "",
            maxConcurrentTasks: 1,
          },
        },
        "records",
      ),
    ).toBe(false);
    expect(
      shouldRefreshBoardForM8Update(
        {
          type: "m8_work_item",
          revision: 3,
          workItem: initialM8.workItems[0]!,
        },
        initialM8.workItems[0]!.projectId,
      ),
    ).toBe(false);
    expect(
      shouldRefreshBoardForM8Update(
        {
          type: "m8_conversation_entry",
          revision: 4,
          entry: initialM8.cards[0]!,
        },
        initialM8.cards[0]!.projectId,
      ),
    ).toBe(false);
  });

  test("SC2: Tree leaf/branch/trunk rects, sample points, and Graph node rects are identical with and without m8", () => {
    const view = loadFailedView();
    const baseScene = compileBoardScene(view);
    const m8Scene = compileBoardScene(view, { m8: loadM8Snapshot() });
    const navs = [
      { level: "L0" as const },
      { level: "branch" as const, branchId: baseScene.map.branches[0]!.branchId },
      { level: "L1" as const, featureId: baseScene.map.features[0]!.featureId },
    ];

    for (const viewport of VIEWPORTS) {
      const baseGraph = layoutBoardGraph(baseScene.graph, viewport.mapClientWidthPx);
      const m8Graph = layoutBoardGraph(m8Scene.graph, viewport.mapClientWidthPx);
      expect(m8Graph.canvas).toEqual(baseGraph.canvas);
      expect(m8Graph.pxPerGu).toBe(baseGraph.pxPerGu);
      expect(
        m8Graph.nodes.map(({ featureId, cell, rect, pxRect, checkNext }) => ({
          featureId,
          cell,
          rect,
          pxRect,
          checkNext,
        })),
      ).toEqual(
        baseGraph.nodes.map(({ featureId, cell, rect, pxRect, checkNext }) => ({
          featureId,
          cell,
          rect,
          pxRect,
          checkNext,
        })),
      );

      for (const nav of navs) {
        for (const lens of ["all", "attention"] as const) {
          const baseTree = layoutBoardScene(baseScene, viewport.containerWidthPx, nav.level, lens, viewport);
          const m8Tree = layoutBoardScene(m8Scene, viewport.containerWidthPx, nav.level, lens, viewport);
          expect(m8Tree.trunkNode).toEqual(baseTree.trunkNode);
          expect(m8Tree.branches).toEqual(baseTree.branches);
          expect(m8Tree.features).toEqual(baseTree.features);
        }
      }
    }
  });

  test("SC3: intents map to existing client calls with exact params and enforce inline Merge confirmations", async () => {
    const scene = loadM8GoldenScene();
    const m8 = scene.m8!;
    const calls: {
      approvals: unknown[];
      questions: unknown[];
      lands: unknown[];
      opened: unknown[];
    } = { approvals: [], questions: [], lands: [], opened: [] };

    const stubWorkItem = loadM8Snapshot().workItems[0]!;
    let nextLandBehavior: "accept" | "confirm_unreviewed" | "candidate_changed" | "throw" = "accept";

    const fakeClient: Pick<
      M8Client,
      "resolveApprovalCard" | "answerQuestionCard" | "landWorkItem"
    > = {
      async resolveApprovalCard(projectId, cardId, payload) {
        calls.approvals.push({ projectId, cardId, payload });
        return conversationCardEntrySchema.parse({
          id: cardId,
          projectId,
          seq: 99,
          createdAt: "2026-12-06T00:00:00.000Z",
          kind: "card",
          card: {
            kind: "approval",
            workItemId: "task-1",
            sessionId: "worker-1",
            requestId: "permission-1",
            title: "Approved",
            options: [{ optionId: payload.optionId, name: "Allow", kind: "allow_once" }],
            resolution: {
              optionId: payload.optionId,
              resolvedAt: "2026-12-06T00:00:00.000Z",
            },
          },
        }) as ResolveApprovalCardResponse;
      },
      async answerQuestionCard(projectId, cardId, payload) {
        calls.questions.push({ projectId, cardId, payload });
        return {
          id: "ans-1",
          projectId,
          seq: 100,
          createdAt: "2026-12-06T00:00:00.000Z",
          kind: "message",
          message: {
            role: "user",
            text: payload.text,
            anchors: [],
            questionCardId: cardId,
          },
        } satisfies ConversationMessageEntry;
      },
      async landWorkItem(projectId, workItemId, payload) {
        calls.lands.push({ projectId, workItemId, payload });
        if (nextLandBehavior === "throw") {
          throw new Error("Server unreachable");
        }
        if (nextLandBehavior === "candidate_changed") {
          return {
            status: "candidate_changed",
            error: {
              error: "Candidate updated before merge",
              code: "candidate_changed",
              candidateSha: "f".repeat(40),
            },
          };
        }
        if (nextLandBehavior === "confirm_unreviewed") {
          return {
            status: "confirmation_required",
            confirmation: {
              error: "Task is not reviewed yet",
              code: "unreviewed_confirmation_required",
              candidateSha: payload.candidateSha,
              outcome: "not_reviewed",
            },
          };
        }
        return {
          status: "accepted",
          workItem: { ...stubWorkItem, id: workItemId, state: "landing" } as WorkItem,
        };
      },
    };

    const handlers = createBoardM8IntentHandlersFromClient(fakeClient, {
      onOpenTask(workItemId, tab) {
        calls.opened.push({ workItemId, tab });
      },
    });

    // 1. Approval option click -> resolveApprovalCard with exact cardId & optionId
    const approvalDecision = m8.decisions.find(d => d.kind === "approval")!;
    const opt = approvalDecision.options[0]!;
    expect(
      await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: opt.intent,
        handlers,
      }),
    ).toEqual({ ok: true, kind: "resolved" });
    expect(calls.approvals).toEqual([
      {
        projectId: "proj-1",
        cardId: approvalDecision.cardId,
        payload: { optionId: opt.optionId },
      },
    ]);

    // 2. Question answer -> rejects empty, trims & sends { text }
    const questionDecision = m8.decisions.find(d => d.kind === "question")!;
    const emptyRes = await dispatchBoardM8Intent({
      projectId: "proj-1",
      intent: questionDecision.intent,
      handlers,
      answerText: "   ",
    });
    expect(emptyRes.ok).toBe(false);
    expect(calls.questions).toHaveLength(0);

    expect(
      await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: questionDecision.intent,
        handlers,
        answerText: "  Use ascending order  ",
      }),
    ).toEqual({ ok: true, kind: "answered" });
    expect(calls.questions).toEqual([
      {
        projectId: "proj-1",
        cardId: questionDecision.cardId,
        payload: { text: "Use ascending order" },
      },
    ]);

    // 3. Merge with requiredConfirmations -> blocked until all accepted, then sends exact intent params
    const confirmReady = m8.ready.find(r => r.requiredConfirmations.length > 0 && r.mergeIntent.enabled)!;
    const unconfirmedRes = await dispatchBoardM8Intent({
      projectId: "proj-1",
      intent: confirmReady.mergeIntent,
      handlers,
      requiredConfirmations: confirmReady.requiredConfirmations,
      acceptedConfirmations: {},
    });
    expect(unconfirmedRes.ok).toBe(false);
    expect(calls.lands).toHaveLength(0);

    const allAccepted = Object.fromEntries(
      confirmReady.requiredConfirmations.map(c => [c.flag, true]),
    );
    expect(
      await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: confirmReady.mergeIntent,
        handlers,
        requiredConfirmations: confirmReady.requiredConfirmations,
        acceptedConfirmations: allAccepted,
      }),
    ).toEqual({ ok: true, kind: "merged" });
    const { workItemId: expectedWorkItemId, ...expectedBody } = confirmReady.mergeIntent.params;
    expect(calls.lands[0]).toEqual({
      projectId: "proj-1",
      workItemId: expectedWorkItemId,
      payload: expectedBody,
    });

    // Server confirmation_required + extraConfirm, candidate_changed, and error handling
    nextLandBehavior = "confirm_unreviewed";
    const confReq = await dispatchBoardM8Intent({
      projectId: "proj-1",
      intent: confirmReady.mergeIntent,
      handlers,
      requiredConfirmations: confirmReady.requiredConfirmations,
      acceptedConfirmations: allAccepted,
    });
    expect(confReq.ok).toBe(false);
    if (!confReq.ok) {
      expect(confReq.confirmation?.code).toBe("unreviewed_confirmation_required");
    }

    nextLandBehavior = "accept";
    expect(
      await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: confirmReady.mergeIntent,
        handlers,
        requiredConfirmations: confirmReady.requiredConfirmations,
        acceptedConfirmations: allAccepted,
        extraConfirm: { confirmUnreviewed: true },
      }),
    ).toEqual({ ok: true, kind: "merged" });
    expect(calls.lands[2]).toEqual({
      projectId: "proj-1",
      workItemId: expectedWorkItemId,
      payload: { ...expectedBody, confirmUnreviewed: true },
    });

    nextLandBehavior = "candidate_changed";
    const changedRes = await dispatchBoardM8Intent({
      projectId: "proj-1",
      intent: confirmReady.mergeIntent,
      handlers,
      requiredConfirmations: confirmReady.requiredConfirmations,
      acceptedConfirmations: allAccepted,
    });
    expect(changedRes).toMatchObject({
      ok: false,
      error: "Candidate updated before merge",
    });

    nextLandBehavior = "throw";
    const errRes = await dispatchBoardM8Intent({
      projectId: "proj-1",
      intent: confirmReady.mergeIntent,
      handlers,
      requiredConfirmations: confirmReady.requiredConfirmations,
      acceptedConfirmations: allAccepted,
    });
    expect(errRes).toEqual({ ok: false, error: "Server unreachable" });

    // 4. Open Task + Diff tab
    expect(
      await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: confirmReady.diffIntent,
        handlers,
      }),
    ).toEqual({ ok: true, kind: "opened" });
    expect(calls.opened).toEqual([
      { workItemId: confirmReady.workItemId, tab: "diff" },
    ]);
  });

  test("SC4: SSR renders grayscale-distinct markers, L0 groups, and L1 sections in EN and ZH", () => {
    const view = loadFailedView();
    const snapshot = loadM8Snapshot();
    const viewport = VIEWPORTS[0]!;

    for (const [locale, language] of [
      ["en", "en"],
      ["zh", "zh-CN"],
    ] as const) {
      setUiLocale(locale);
      const scene = compileBoardScene({ ...view, language }, { m8: snapshot });
      const l0 = buildL0RailViewModel(scene);
      const l1Feature = scene.rail.features.find(
        f => (f.waitingForYou?.items.length ?? 0) > 0 && (f.comingUp?.items.length ?? 0) > 0,
      )!;
      const l1 = buildL1RailViewModel(scene, l1Feature.featureId)!;

      // Markers: grayscale-distinct SVGs, signal-only (no counts, buttons, inputs, popovers).
      const treeFeatures = buildFeatureNodeViewModels(scene, "all");
      const markerFeature = treeFeatures.find(f => f.markers?.needsYou && f.markers?.upcoming)!;
      const treeLayout = layoutBoardScene(scene, viewport.containerWidthPx, "L0", "all", viewport);
      const positioned = treeLayout.features.find(f => f.featureId === markerFeature.featureId)!;

      const treeHtml = renderToStaticMarkup(
        <FeatureNode
          feature={markerFeature}
          positioned={positioned}
          selected={false}
          highlighted={false}
          leaderHighlighted={false}
          tabIndex={0}
          mutationBusy={false}
          isDragging={false}
          isDropTarget={false}
          setNodeRef={noop}
          onDispatchIntent={noop}
          onKeyDown={noop}
          onMouseEnter={noop}
          onMouseLeave={noop}
          onFocus={noop}
          onDragStart={noop}
          onDragOver={noop}
          onDragLeave={noop}
          onDrop={noop}
          onDragEnd={noop}
        />,
      );
      const graphHtml = renderToStaticMarkup(
        <BoardGraph
          scene={scene}
          nav={{ level: "L0" }}
          lens="attention"
          viewport={viewport}
          paneRef={{ current: null }}
          projectName="failed"
          mutationBusy={false}
          onDispatchIntent={noop}
        />,
      );

      for (const mapHtml of [treeHtml, graphHtml]) {
        expect(mapHtml).toContain('data-board-marker="needs-you"');
        expect(mapHtml).toContain('data-board-marker="upcoming"');
        expect(mapHtml).toContain(`aria-label="${scene.m8!.titles.needsYou}"`);
        expect(mapHtml).toContain(`aria-label="${scene.m8!.titles.upcomingMarker}"`);
      }

      // Marker HTML itself has no buttons/inputs and no numeric count inside the marker spans.
      const markersOnlyHtml = renderToStaticMarkup(
        <BoardNodeMarkers markers={markerFeature.markers} />,
      );
      expect(markersOnlyHtml).not.toContain("<button");
      expect(markersOnlyHtml).not.toContain("<input");
      expect(markersOnlyHtml.replace(/<svg[\s\S]*?<\/svg>/g, "")).not.toMatch(/\d+/);

      // Grayscale distinction: NeedsYou speech bubble !== Upcoming dashed rect !== ConcernMarker diamond.
      const needsSvg = renderToStaticMarkup(
        <BoardNodeMarkers markers={{ needsYou: { count: 2, text: "n" }, upcoming: null }} />,
      );
      const upcomingSvg = renderToStaticMarkup(
        <BoardNodeMarkers markers={{ needsYou: null, upcoming: { count: 2, text: "u" } }} />,
      );
      const concernSvg = renderToStaticMarkup(
        <ConcernMarker
          concern={{ code: "acceptance_overridden", label: "concern", emphasized: true }}
        />,
      );
      expect(needsSvg).toContain("<path");
      expect(upcomingSvg).toContain('stroke-dasharray="2.2 1.5"');
      expect(concernSvg).toContain("M8 1.5L14.5 8");
      expect(needsSvg).not.toBe(upcomingSvg);
      expect(needsSvg).not.toBe(concernSvg);

      // L0 Rail: pending_decision tag, inline approvals & question input, unscoped label, calm Ready section, disabled Merge before confirm
      const l0Html = renderToStaticMarkup(
        <L0AttentionRail rail={l0} onDispatchIntent={noop as (intent: BoardIntent) => void} />,
      );
      expect(l0Html).toContain(STRINGS.board.attentionTags.pending_decision);
      expect(l0Html).toContain(STRINGS.board.m8.unscopedLabel);
      expect(l0Html).toContain('class="approval-actions"');
      expect(l0Html).toContain('class="m8-question-form"');
      expect(l0Html).toContain('data-board-section="ready-to-merge"');
      expect(l0Html).toContain(scene.m8!.titles.readyToMerge);
      expect(l0Html).toContain('type="checkbox"');
      expect(l0Html).toContain(STRINGS.board.m8.diffLinkLabel);
      expect(l0Html).toContain(STRINGS.task.actions.land);

      // L1 Rail: Waiting for you + Also affects + Coming up before Since you last looked
      const l1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={l1}
          mutationBusy={false}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
          onJumpToSession={noop}
        />,
      );
      expect(l1Html).toContain('data-board-section="waiting-for-you"');
      expect(l1Html).toContain(scene.m8!.titles.waitingForYou);
      expect(l1Html).toContain(scene.m8!.titles.alsoAffects);
      expect(l1Html).toContain('data-board-section="coming-up"');
      expect(l1Html).toContain(scene.m8!.titles.comingUp);
      const waitingIdx = l1Html.indexOf('data-board-section="waiting-for-you"');
      const comingIdx = l1Html.indexOf('data-board-section="coming-up"');
      const sinceIdx = l1Html.indexOf(scene.rail.titles.sinceLastSeen);
      expect(waitingIdx).toBeGreaterThan(-1);
      expect(comingIdx).toBeGreaterThan(waitingIdx);
      if (sinceIdx !== -1) {
        expect(comingIdx).toBeLessThan(sinceIdx);
      }

      if (locale === "zh") {
        expect(l0Html).toContain("等你处理");
        expect(l0Html).toContain("全项目");
        expect(l0Html).toContain("可合并");
        expect(l0Html).toContain("合并");
        expect(l0Html).toContain("改动");
        expect(l1Html).toContain("也影响");
        expect(l1Html).toContain("即将开始");
      }
    }
  });

  test("SC5: Demo stub provides multi-feature approval, partial Ready Task, queued & dependency-waiting Tasks, and unscoped question, and clearing resolves everywhere", async () => {
    const stub = createM8StubRuntime();
    const initial = await stub.api.getBoardScene("records");
    expect(initial.status).toBe("ok");
    if (initial.status !== "ok") return;

    const m8 = initial.scene.m8;
    expect(m8).toBeDefined();

    // 1. Multi-feature approval (task-3 covers lookup & links)
    const multiApproval = m8!.decisions.find(
      d => d.kind === "approval" && d.featureIds.includes("lookup") && d.featureIds.includes("links"),
    );
    expect(multiApproval).toBeDefined();

    // 2. Unscoped coordinator question in L0 only
    const unscopedQuestion = m8!.decisions.find(
      d => d.kind === "question" && d.featureIds.length === 0,
    );
    expect(unscopedQuestion).toBeDefined();

    // 3. Ready Task with partial checks and inline confirmation flag
    const partialReady = m8!.ready.find(
      r => r.checks.code === "partial" && r.requiredConfirmations.some(c => c.flag === "confirmPartialChecks"),
    );
    expect(partialReady).toBeDefined();

    // 4. Queued Task (including summary planned marker) and dependency-waiting Task
    const queued = m8!.upcoming.find(
      u => u.state.code === "queued" && u.featureIds.includes("summary"),
    );
    const waiting = m8!.upcoming.find(
      u => u.state.code === "waiting" && u.blocker !== undefined,
    );
    expect(queued).toBeDefined();
    expect(waiting).toBeDefined();
    expect(
      initial.scene.map.features.find(f => f.featureId === "summary")?.markers?.upcoming?.count,
    ).toBeGreaterThan(0);

    // 5. Resolving the approval via M8 API emits board_m8 and removes it from both conversation & Board scene
    const initialM8Refresh = await stub.api.getBoardSceneM8("records");
    expect(initialM8Refresh.status).toBe("ok");
    if (initialM8Refresh.status !== "ok") return;
    expect(boardSceneM8RefreshResponseSchema.parse(initialM8Refresh.data)).toEqual(
      initialM8Refresh.data,
    );
    expect(initial.baseSeq).toBe(initialM8Refresh.data.base.seq);

    const emittedSignals: BoardM8Signal[] = [];
    const disconnect = stub.connect(
      msg => {
        if (msg.type === "board_m8") emittedSignals.push(msg);
      },
      () => {},
    );

    const resolvedOptionId =
      multiApproval!.kind === "approval" ? multiApproval!.options[0]!.optionId : "allow";
    try {
      await stub.m8.resolveApprovalCard("records", multiApproval!.cardId, {
        optionId: resolvedOptionId,
      });
    } finally {
      disconnect();
    }

    expect(emittedSignals.length).toBe(1);
    expect(emittedSignals[0]!.projectId).toBe("records");
    expect(emittedSignals[0]!.revision).toBeGreaterThan(initialM8Refresh.data.revision);

    const conv = await stub.m8.getConversation("records");
    const convCard = conv.entries.find(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" && entry.id === multiApproval!.cardId,
    );
    expect(convCard?.card.kind === "approval" && convCard.card.resolution?.optionId).toBe(
      resolvedOptionId,
    );

    const afterM8 = await stub.api.getBoardSceneM8("records");
    expect(afterM8.status).toBe("ok");
    if (afterM8.status === "ok") {
      expect(afterM8.data.base.seq).toBe(initialM8Refresh.data.base.seq);
      expect(afterM8.data.revision).toBeGreaterThan(initialM8Refresh.data.revision);
      expect(
        afterM8.data.scene.m8!.decisions.some(d => d.cardId === multiApproval!.cardId),
      ).toBe(false);
    }

    const after = await stub.api.getBoardScene("records");
    expect(after.status).toBe("ok");
    if (after.status === "ok") {
      expect(after.baseSeq).toBeGreaterThan(initialM8Refresh.data.base.seq);
      expect(
        after.scene.m8!.decisions.some(d => d.cardId === multiApproval!.cardId),
      ).toBe(false);
    }
  });
});

describe("M12 Board server feed refresh (18.3b)", () => {
  test("SC1: board_m8 parses with boardM8SignalSchema in socket layer and triggers exactly one /board/scene/m8 call for active project while ignoring other projects", async () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const sceneRev2 = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 1, workItems: [], cards: [] },
    });

    const validFrame = { type: "board_m8", projectId: "proj-1", revision: initialM8.revision + 1 };
    expect(parseBoardM8Signal(validFrame)).toEqual(boardM8SignalSchema.parse(validFrame));
    expect(parseBoardM8Signal({ type: "board_m8", projectId: "", revision: 1 })).toBeNull();
    expect(parseBoardM8Signal({ type: "board_m8", projectId: "proj-1", revision: -1 })).toBeNull();
    expect(parseBoardM8Signal({ type: "board_m8", projectId: "proj-1", revision: 1.5 })).toBeNull();

    const requestedUrls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url === "/api/projects/proj-1/board/scene/m8") {
        const body: BoardSceneM8RefreshResponse = {
          base: {
            seq: 500,
            head: view.head,
            boardRev: view.boardRev,
            runId: view.lastRun?.id ?? null,
            seenCommit: null,
          },
          revision: initialM8.revision + 1,
          scene: sceneRev2,
        };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/projects/proj-1/board/scene") {
        return new Response(JSON.stringify(sceneRev1), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            [BOARD_SCENE_BASE_SEQ_HEADER]: "500",
          },
        });
      }
      return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    }) as typeof fetch;

    let fakeSocket: SocketLike | null = null;
    const receivedMessages: WebServerMessage[] = [];
    const pendingSyncs: Promise<unknown>[] = [];

    try {
      const api = createApiClient("test-token");
      const sync = createBoardSceneSyncController(api, {
        onState: () => {},
        onNotFound: () => {},
        onError: () => {},
      });
      await sync.fetchFullScene("proj-1", { showLoading: true });
      expect(requestedUrls).toEqual(["/api/projects/proj-1/board/scene"]);
      expect(sync.getState()?.baseSeq).toBe(500);
      requestedUrls.length = 0;

      const controller = connectSocketController(
        "test-token",
        message => {
          receivedMessages.push(message);
          pendingSyncs.push(sync.handleWsMessage(message));
        },
        () => {},
        {
          baseHref: "http://127.0.0.1:4317/",
          createWebSocket: () => {
            fakeSocket = {
              onopen: null,
              onmessage: null,
              onclose: null,
              send: () => {},
              close: () => {},
            };
            return fakeSocket;
          },
        },
      );

      try {
        // Malformed board_m8 frame is silently dropped by socket parser.
        fakeSocket!.onmessage!({
          data: JSON.stringify({ type: "board_m8", projectId: "proj-1", revision: -3 }),
        });
        // Frame for another project is parsed but ignored by active-project routing.
        fakeSocket!.onmessage!({
          data: JSON.stringify({ type: "board_m8", projectId: "proj-other", revision: 99 }),
        });
        await Promise.all(pendingSyncs);
        expect(requestedUrls).toEqual([]);
        expect(receivedMessages).toEqual([
          { type: "board_m8", projectId: "proj-other", revision: 99 },
        ]);

        // Frame for active project triggers exactly one /board/scene/m8 call.
        fakeSocket!.onmessage!({ data: JSON.stringify(validFrame) });
        await Promise.all(pendingSyncs);
        expect(requestedUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);
        expect(sync.getState()?.m8Revision).toBe(initialM8.revision + 1);
        expect(sync.getState()?.baseSeq).toBe(500);
        expect(sync.getState()?.scene.m8?.decisions).toEqual([]);

        // Reconnect (m8_ready) triggers exactly one /board/scene/m8 call.
        requestedUrls.length = 0;
        fakeSocket!.onmessage!({ data: JSON.stringify({ type: "m8_ready" }) });
        await Promise.all(pendingSyncs);
        expect(requestedUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);
      } finally {
        controller.stop();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("SC2: full /board/scene sets held base seq from Ygg-Board-Base-Seq header, stale refreshes are dropped, and newer ones replace the scene", async () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const sceneRev2 = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 2, workItems: [], cards: [] },
    });
    const sceneRev3 = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 3, workItems: [], cards: [] },
    });

    expect(
      parseBoardSceneBaseSeqHeader(new Headers({ [BOARD_SCENE_BASE_SEQ_HEADER]: "1700000000123" })),
    ).toBe(1700000000123);
    expect(
      parseBoardSceneBaseSeqHeader(new Headers({ [BOARD_SCENE_BASE_SEQ_HEADER]: "not-a-number" })),
    ).toBeNull();
    expect(parseBoardSceneBaseSeqHeader(new Headers())).toBeNull();

    const makeBase = (seq: number): BoardSceneBase => ({
      seq,
      head: view.head,
      boardRev: view.boardRev,
      runId: view.lastRun?.id ?? null,
      seenCommit: null,
    });

    let nextFullResponse: { scene: BoardScene; baseSeq: number } = {
      scene: sceneRev1,
      baseSeq: 200,
    };
    let nextM8Response: BoardSceneM8RefreshResponse = {
      base: makeBase(200),
      revision: initialM8.revision,
      scene: sceneRev1,
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "/api/projects/proj-1/board/scene") {
        return new Response(JSON.stringify(nextFullResponse.scene), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            [BOARD_SCENE_BASE_SEQ_HEADER]: String(nextFullResponse.baseSeq),
          },
        });
      }
      if (url === "/api/projects/proj-1/board/scene/m8") {
        return new Response(JSON.stringify(nextM8Response), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    }) as typeof fetch;

    try {
      const api = createApiClient("test-token");
      const appliedEvents: { baseSeq: number | null; m8Revision: number | null; baseChanged: boolean }[] = [];
      const sync = createBoardSceneSyncController(api, {
        onState: (_projectId, state, { baseChanged }) => {
          appliedEvents.push({
            baseSeq: state.baseSeq,
            m8Revision: state.m8Revision,
            baseChanged,
          });
        },
        onNotFound: () => {},
        onError: () => {},
      });

      // 1. Full /board/scene sets held baseSeq from Ygg-Board-Base-Seq header.
      await sync.fetchFullScene("proj-1", { showLoading: true });
      expect(sync.getState()?.baseSeq).toBe(200);
      expect(sync.getState()?.m8Revision).toBe(initialM8.revision);
      expect(appliedEvents).toEqual([
        { baseSeq: 200, m8Revision: initialM8.revision, baseChanged: true },
      ]);

      // 2. Refresh with lower revision is dropped.
      nextM8Response = {
        base: makeBase(200),
        revision: initialM8.revision - 1,
        scene: sceneRev2,
      };
      await sync.refreshM8("proj-1");
      expect(appliedEvents).toHaveLength(1);
      expect(sync.getState()?.m8Revision).toBe(initialM8.revision);

      // 3. Refresh with lower base.seq is dropped even if revision is higher.
      nextM8Response = {
        base: makeBase(199),
        revision: initialM8.revision + 2,
        scene: sceneRev2,
      };
      await sync.refreshM8("proj-1");
      expect(appliedEvents).toHaveLength(1);
      expect(sync.getState()?.baseSeq).toBe(200);

      // 4. Refresh with same base.seq and higher revision replaces scene (baseChanged = false).
      nextM8Response = {
        base: makeBase(200),
        revision: initialM8.revision + 2,
        scene: sceneRev2,
      };
      await sync.refreshM8("proj-1");
      expect(appliedEvents).toHaveLength(2);
      expect(appliedEvents[1]).toEqual({
        baseSeq: 200,
        m8Revision: initialM8.revision + 2,
        baseChanged: false,
      });
      expect(sync.getState()?.scene.m8?.decisions).toEqual([]);

      // 5. Full /board/scene with newer header updates held baseSeq; older base.seq M8 refresh is then dropped.
      nextFullResponse = { scene: sceneRev2, baseSeq: 210 };
      await sync.fetchFullScene("proj-1", { showLoading: false });
      expect(sync.getState()?.baseSeq).toBe(210);
      expect(appliedEvents).toHaveLength(3);

      nextM8Response = {
        base: makeBase(205),
        revision: initialM8.revision + 3,
        scene: sceneRev3,
      };
      await sync.refreshM8("proj-1");
      expect(appliedEvents).toHaveLength(3);
      expect(sync.getState()?.baseSeq).toBe(210);

      // 6. Newer base.seq + newer revision replaces scene (baseChanged = true).
      nextM8Response = {
        base: makeBase(211),
        revision: initialM8.revision + 3,
        scene: sceneRev3,
      };
      await sync.refreshM8("proj-1");
      expect(appliedEvents).toHaveLength(4);
      expect(appliedEvents[3]).toEqual({
        baseSeq: 211,
        m8Revision: initialM8.revision + 3,
        baseChanged: true,
      });

      // 7. 503 unavailable on /board/scene/m8 preserves currently held scene, and fresh=1 passes query string.
      const extraUrls: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        extraUrls.push(url);
        return new Response(JSON.stringify({ error: "Task service is unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;
      await sync.refreshM8("proj-1", { fresh: true });
      expect(extraUrls).toEqual(["/api/projects/proj-1/board/scene/m8?fresh=1"]);
      expect(sync.getState()?.baseSeq).toBe(211);
      expect(sync.getState()?.m8Revision).toBe(initialM8.revision + 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("SC3: m8_work_item and m8_conversation_entry frames alone do not trigger a full or M8 scene refetch, while board frames still refetch /board/scene", async () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const workItem = initialM8.workItems[0]!;
    const cardEntry = initialM8.cards[0]!;
    const activeProjectId = workItem.projectId;

    expect(
      classifyBoardWsRefresh({ type: "m8_work_item" }, activeProjectId),
    ).toBe("none");
    expect(
      classifyBoardWsRefresh({ type: "m8_conversation_entry" }, activeProjectId),
    ).toBe("none");
    expect(
      classifyBoardWsRefresh({ type: "board", projectId: activeProjectId }, activeProjectId),
    ).toBe("full");
    expect(
      classifyBoardWsRefresh({ type: "board_m8", projectId: activeProjectId }, activeProjectId),
    ).toBe("m8");
    expect(classifyBoardWsRefresh({ type: "m8_ready" }, activeProjectId)).toBe("m8");

    const requestedUrls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      return new Response(JSON.stringify(sceneRev1), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          [BOARD_SCENE_BASE_SEQ_HEADER]: "301",
        },
      });
    }) as typeof fetch;

    let fakeSocket: SocketLike | null = null;
    const pendingSyncs: Promise<unknown>[] = [];

    try {
      const api = createApiClient("test-token");
      const sync = createBoardSceneSyncController(api, {
        onState: () => {},
        onNotFound: () => {},
        onError: () => {},
      });
      sync.setActiveProject(activeProjectId);

      const controller = connectSocketController(
        "test-token",
        message => {
          pendingSyncs.push(sync.handleWsMessage(message));
        },
        () => {},
        {
          baseHref: "http://127.0.0.1:4317/",
          createWebSocket: () => {
            fakeSocket = {
              onopen: null,
              onmessage: null,
              onclose: null,
              send: () => {},
              close: () => {},
            };
            return fakeSocket;
          },
        },
      );

      try {
        // Send m8_work_item and m8_conversation_entry frames alone -> zero scene fetches!
        fakeSocket!.onmessage!({
          data: JSON.stringify({
            type: "m8_work_item",
            revision: initialM8.revision + 1,
            workItem,
          }),
        });
        fakeSocket!.onmessage!({
          data: JSON.stringify({
            type: "m8_conversation_entry",
            revision: initialM8.revision + 2,
            entry: cardEntry,
          }),
        });
        await Promise.all(pendingSyncs);
        expect(requestedUrls).toEqual([]);

        // Ordinary board frame still triggers full /board/scene refetch.
        fakeSocket!.onmessage!({
          data: JSON.stringify({
            type: "board",
            projectId: activeProjectId,
            rev: view.boardRev + 1,
          }),
        });
        await Promise.all(pendingSyncs);
        expect(requestedUrls).toEqual([
          `/api/projects/${encodeURIComponent(activeProjectId)}/board/scene`,
        ]);
        expect(sync.getState()?.baseSeq).toBe(301);
      } finally {
        controller.stop();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
