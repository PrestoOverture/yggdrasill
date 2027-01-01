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
import { ApiClientError, createApiClient, parseBoardSceneBaseSeqHeader } from "../api/client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { createHttpM8Client, type M8Client } from "../api/m8-client.js";
import {
  connectSocketController,
  type SocketLike,
  type WebServerMessage,
} from "../api/socket.js";
import { setUiLocale, STRINGS } from "../i18n/strings.js";
import { BoardGraph } from "../views/BoardGraph.js";
import { BoardM8DecisionCard } from "../views/BoardM8Cards.js";
import { BoardNodeMarkers, ConcernMarker } from "../views/BoardNodeContent.js";
import {
  BoardNotFoundState,
  BranchRail,
  FeatureNode,
  L0AttentionRail,
  L1FeatureRail,
  L2SampleRail,
} from "../views/BoardView.js";
import { buildGraphViewModel, layoutBoardGraph } from "./board-graph.js";
import {
  applyBoardSceneM8Refresh,
  buildBranchRailViewModel,
  buildFeatureMarkersViewModel,
  buildHudViewModel,
  buildL0AttentionEntries,
  buildL0ReadyGroup,
  buildL0RailViewModel,
  buildL1ComingUp,
  buildL1RailViewModel,
  buildL1WaitingForYou,
  buildL2RailViewModel,
  classifyBoardWsRefresh,
  collectAllSceneIntents,
  collectRenderedControlIntents,
  createBoardM8IntentHandlersFromClient,
  createBoardSceneM8State,
  createBoardSceneSyncController,
  deriveBoardSceneLocale,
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
        expect(mapHtml).toContain('data-board-marker="planned"');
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

      // L0 Rail: pending_decision tag uses compiler title, inline approvals & question input, unscoped label, calm Ready section, disabled Merge before confirm
      const l0Html = renderToStaticMarkup(
        <L0AttentionRail rail={l0} onDispatchIntent={noop as (intent: BoardIntent) => void} />,
      );
      expect(l0Html).toContain(scene.m8!.titles.needsYou);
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
        expect(l0Html).toContain("需要你处理");
        expect(l0Html).toContain("全项目");
        expect(l0Html).toContain("可合并");
        expect(l0Html).toContain("合并");
        expect(l0Html).toContain("改动");
        expect(l1Html).toContain("等你处理");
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
      sync.setActiveProject(null);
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

describe("M12 Board rail UI fixes (m1–m3)", () => {
  test("SC1 (m1): a 409 from Board approval, question answer, or Merge triggers exactly one immediate /board/scene/m8 call while keeping the inline error", async () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const sceneCleared = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 1, workItems: [], cards: [] },
    });

    const m8RefreshUrls: string[] = [];
    let currentM8Revision = initialM8.revision;
    let nextApprovalResponse = { status: 409, body: { error: "Approval was already settled" } };
    let nextQuestionResponse = { status: 409, body: { error: "Question was already settled" } };
    let nextLandResponse: { status: number; body: unknown } = {
      status: 409,
      body: { error: "The Task is not ready" },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "/api/projects/proj-1/board/scene") {
        return new Response(JSON.stringify(sceneRev1), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            [BOARD_SCENE_BASE_SEQ_HEADER]: "400",
          },
        });
      }
      if (url === "/api/projects/proj-1/board/scene/m8") {
        m8RefreshUrls.push(url);
        currentM8Revision += 1;
        const payload: BoardSceneM8RefreshResponse = {
          base: {
            seq: 400,
            head: view.head,
            boardRev: view.boardRev,
            runId: view.lastRun?.id ?? null,
            seenCommit: null,
          },
          revision: currentM8Revision,
          scene: sceneCleared,
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/approval")) {
        return new Response(JSON.stringify(nextApprovalResponse.body), {
          status: nextApprovalResponse.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/answer")) {
        return new Response(JSON.stringify(nextQuestionResponse.body), {
          status: nextQuestionResponse.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/land")) {
        return new Response(JSON.stringify(nextLandResponse.body), {
          status: nextLandResponse.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    }) as typeof fetch;

    try {
      const api = createApiClient("test-token");
      const m8Client = createHttpM8Client("test-token");
      const handlers = createBoardM8IntentHandlersFromClient(m8Client, { onOpenTask: noop });
      const pendingRefreshes: Promise<void>[] = [];
      const sync = createBoardSceneSyncController(api, {
        onState: noop,
        onNotFound: noop,
        onError: noop,
      });

      await sync.fetchFullScene("proj-1", { showLoading: true });
      const triggerRefresh = (id: string) => {
        const p = sync.refreshM8(id);
        pendingRefreshes.push(p);
        return p;
      };

      const m8 = sceneRev1.m8!;
      const approval = m8.decisions.find(d => d.kind === "approval")!;
      const question = m8.decisions.find(d => d.kind === "question")!;
      const ready = m8.ready.find(r => r.mergeIntent.enabled)!;
      const accepted = Object.fromEntries(ready.requiredConfirmations.map(c => [c.flag, true]));

      // 1. Approval 409 ("Approval was already settled") -> exactly one immediate /board/scene/m8 call.
      const approvalRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: approval.options[0]!.intent,
        handlers,
        onRefreshM8: triggerRefresh,
      });
      await Promise.all(pendingRefreshes.splice(0));
      expect(approvalRes).toEqual({
        ok: false,
        error: "Approval was already settled",
        conflict: true,
      });
      expect(m8RefreshUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);
      expect(sync.getState()?.scene.m8?.decisions).toEqual([]);

      // 2. Question 409 ("Question was already settled") -> exactly one immediate /board/scene/m8 call.
      m8RefreshUrls.length = 0;
      const questionRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: question.intent,
        handlers,
        answerText: "Yes",
        onRefreshM8: triggerRefresh,
      });
      await Promise.all(pendingRefreshes.splice(0));
      expect(questionRes).toEqual({
        ok: false,
        error: "Question was already settled",
        conflict: true,
      });
      expect(m8RefreshUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);

      // 3. Merge 409 ("The Task is not ready") -> exactly one immediate /board/scene/m8 call.
      m8RefreshUrls.length = 0;
      const notReadyRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: ready.mergeIntent,
        handlers,
        requiredConfirmations: ready.requiredConfirmations,
        acceptedConfirmations: accepted,
        onRefreshM8: triggerRefresh,
      });
      await Promise.all(pendingRefreshes.splice(0));
      expect(notReadyRes).toEqual({
        ok: false,
        error: "The Task is not ready",
        conflict: true,
      });
      expect(m8RefreshUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);

      // 4. Merge 409 (`candidate_changed`) -> exactly one immediate /board/scene/m8 call.
      m8RefreshUrls.length = 0;
      nextLandResponse = {
        status: 409,
        body: {
          error: "Candidate changed before merge",
          code: "candidate_changed",
          candidateSha: "f".repeat(40),
        },
      };
      const changedRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: ready.mergeIntent,
        handlers,
        requiredConfirmations: ready.requiredConfirmations,
        acceptedConfirmations: accepted,
        onRefreshM8: triggerRefresh,
      });
      await Promise.all(pendingRefreshes.splice(0));
      expect(changedRes).toMatchObject({
        ok: false,
        error: "Candidate changed before merge",
        conflict: true,
        candidateChanged: { code: "candidate_changed", candidateSha: "f".repeat(40) },
      });
      expect(m8RefreshUrls).toEqual(["/api/projects/proj-1/board/scene/m8"]);

      // 5. Non-409 error (500) keeps inline error and does NOT trigger /board/scene/m8.
      m8RefreshUrls.length = 0;
      nextApprovalResponse = { status: 500, body: { error: "Internal server error" } };
      const errRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: approval.options[0]!.intent,
        handlers,
        onRefreshM8: triggerRefresh,
      });
      await Promise.all(pendingRefreshes.splice(0));
      expect(errRes).toEqual({ ok: false, error: "Internal server error" });
      expect(m8RefreshUrls).toEqual([]);

      // Also verify direct ApiClientError(409) through custom handlers triggers refresh once.
      const customRefreshCalls: string[] = [];
      const customRes = await dispatchBoardM8Intent({
        projectId: "proj-1",
        intent: approval.options[0]!.intent,
        handlers: {
          ...handlers,
          resolveApproval: async () => {
            throw new ApiClientError(409, "Approval was already settled");
          },
        },
        onRefreshM8: id => {
          customRefreshCalls.push(id);
        },
      });
      expect(customRes).toEqual({
        ok: false,
        error: "Approval was already settled",
        conflict: true,
      });
      expect(customRefreshCalls).toEqual(["proj-1"]);
      sync.setActiveProject(null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("SC1 (m1): failed /board/scene/m8 refresh retries with bounded backoff, stops after success, and retries on next board_m8 or reconnect", async () => {
    const view = loadFailedView();
    const initialM8 = loadM8Snapshot();
    const sceneRev1 = compileBoardScene(view, { m8: initialM8 });
    const sceneRev2 = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 1, workItems: [], cards: [] },
    });
    const sceneRev3 = compileBoardScene(view, {
      m8: { revision: initialM8.revision + 2, workItems: [], cards: [] },
    });

    type ScheduledTimer = { id: number; delayMs: number; cb: () => void; cancelled: boolean };
    let nextTimerId = 0;
    const scheduled: ScheduledTimer[] = [];
    const activeTimers = () => scheduled.filter(t => !t.cancelled);

    let m8Calls = 0;
    let m8OutcomeQueue: (
      | { status: "ok"; data: BoardSceneM8RefreshResponse }
      | { status: "error"; message: string }
      | { status: "unavailable"; message: string }
    )[] = [];

    const makeResponse = (revision: number, scene: BoardScene): BoardSceneM8RefreshResponse => ({
      base: {
        seq: 600,
        head: view.head,
        boardRev: view.boardRev,
        runId: view.lastRun?.id ?? null,
        seenCommit: null,
      },
      revision,
      scene,
    });

    const sync = createBoardSceneSyncController(
      {
        getBoardScene: async () => ({ status: "ok", scene: sceneRev1, baseSeq: 600 }),
        getBoardSceneM8: async () => {
          m8Calls += 1;
          return m8OutcomeQueue.shift() ?? { status: "error", message: "Transient failure" };
        },
      },
      {
        onState: noop,
        onNotFound: noop,
        onError: noop,
      },
      {
        retryBaseDelayMs: 1_000,
        retryMaxDelayMs: 15_000,
        retryFactor: 2,
        maxRetryAttempts: 5,
        timers: {
          schedule: (cb, delayMs) => {
            const entry: ScheduledTimer = { id: ++nextTimerId, delayMs, cb, cancelled: false };
            scheduled.push(entry);
            return entry.id;
          },
          cancel: id => {
            const found = scheduled.find(t => t.id === id);
            if (found) found.cancelled = true;
          },
        },
      },
    );

    const fireNextTimer = async () => {
      const next = activeTimers()[0];
      expect(next).toBeDefined();
      next!.cancelled = true;
      next!.cb();
      await Promise.resolve();
      await Promise.resolve();
    };

    await sync.fetchFullScene("proj-1", { showLoading: true });

    // Part A: 2 failures followed by success -> retries with backoff 1000ms, 2000ms, then stops!
    m8OutcomeQueue = [
      { status: "unavailable", message: "503" },
      { status: "error", message: "500" },
      { status: "ok", data: makeResponse(initialM8.revision + 1, sceneRev2) },
    ];
    await sync.refreshM8("proj-1");
    expect(m8Calls).toBe(1);
    expect(activeTimers().map(t => t.delayMs)).toEqual([1_000]);

    await fireNextTimer();
    expect(m8Calls).toBe(2);
    expect(activeTimers().map(t => t.delayMs)).toEqual([2_000]);

    await fireNextTimer();
    expect(m8Calls).toBe(3);
    expect(sync.getState()?.m8Revision).toBe(initialM8.revision + 1);
    expect(sync.getState()?.scene.m8?.decisions).toEqual([]);
    // Stopped after success: no retry timer scheduled.
    expect(activeTimers()).toHaveLength(0);

    // Part B: repeated failures are bounded by maxRetryAttempts (5) with exponential backoff (no tight loop).
    m8Calls = 0;
    scheduled.length = 0;
    m8OutcomeQueue = [];
    await sync.refreshM8("proj-1");
    const observedDelays: number[] = [];
    while (activeTimers().length > 0) {
      const delay = activeTimers()[0]!.delayMs;
      observedDelays.push(delay);
      await fireNextTimer();
    }
    expect(observedDelays).toEqual([1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(m8Calls).toBe(6); // 1 initial + 5 bounded retries
    expect(activeTimers()).toHaveLength(0);

    // Part C: after retries stop, next board_m8 triggers a new refresh; if that fails, reconnect (m8_ready)
    // cancels the pending retry timer and refreshes immediately, then stops on success.
    m8Calls = 0;
    m8OutcomeQueue = [
      { status: "error", message: "Still flaky" },
      { status: "ok", data: makeResponse(initialM8.revision + 2, sceneRev3) },
    ];
    await sync.handleWsMessage({ type: "board_m8", projectId: "proj-1" });
    expect(m8Calls).toBe(1);
    expect(activeTimers().map(t => t.delayMs)).toEqual([1_000]);

    await sync.handleWsMessage({ type: "m8_ready" });
    expect(m8Calls).toBe(2);
    expect(sync.getState()?.m8Revision).toBe(initialM8.revision + 2);
    expect(activeTimers()).toHaveLength(0);

    // Part D: switching/clearing active project cancels any pending retry timer immediately.
    m8OutcomeQueue = [{ status: "error", message: "Down" }];
    await sync.refreshM8("proj-1");
    expect(activeTimers()).toHaveLength(1);
    sync.setActiveProject(null);
    expect(activeTimers()).toHaveLength(0);
  });

  test("SC2 (m2): rendered decision card contains the Task pointer once and question text once (no truncated subtitle duplicate)", () => {
    const view = loadFailedView();
    const baseSnapshot = loadM8Snapshot();
    const longZhQuestion =
      "导出格式需要同时兼容旧版 CSV 字段名与新版 JSON 字段名，还是统一迁移到新版字段名并在导出页给出迁移提示，另外旧版客户端的导入脚本是否需要保留兼容别名？这是需要明确确认的长问题内容。";

    const zhSnapshot: BoardM8Snapshot = {
      ...baseSnapshot,
      cards: baseSnapshot.cards.map(entry =>
        entry.id === "card-task-question" && entry.card.kind === "question"
          ? { ...entry, card: { ...entry.card, text: longZhQuestion } }
          : entry,
      ),
    };

    const zhScene = compileBoardScene({ ...view, language: "zh-CN" }, { m8: zhSnapshot });
    const zhTaskQuestion = zhScene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => d.cardId === "card-task-question",
    )!;
    const zhUnscopedQuestion = zhScene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => d.cardId === "card-question",
    )!;
    const zhApproval = zhScene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "approval" }> => d.cardId === "card-approval",
    )!;

    // Sanity check: protocol compiler still populates truncated `decision.text` starting with "任务 #1 · ".
    expect(zhTaskQuestion.text.startsWith("任务 #1 · ")).toBe(true);
    expect(zhTaskQuestion.text.endsWith("…")).toBe(true);

    const stripTags = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const countOccurrences = (haystack: string, needle: string) =>
      needle ? haystack.split(needle).length - 1 : 0;

    // 1. Task-scoped question card (zh-CN long question)
    const taskQuestionHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={zhTaskQuestion}
        features={[]}
        needsYouTitle={zhScene.m8!.titles.needsYou}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    const taskQuestionText = stripTags(taskQuestionHtml);
    expect(countOccurrences(taskQuestionHtml, longZhQuestion)).toBe(1);
    expect(countOccurrences(taskQuestionText, longZhQuestion)).toBe(1);
    expect(countOccurrences(taskQuestionText, longZhQuestion.slice(0, 20))).toBe(1);
    expect(countOccurrences(taskQuestionText, zhTaskQuestion.task!.label)).toBe(1);
    expect(countOccurrences(taskQuestionText, zhTaskQuestion.task!.title)).toBe(1);
    expect(taskQuestionHtml).not.toContain("board-m8-card-subtitle");
    expect(taskQuestionHtml).not.toContain("任务 #1 ·");
    expect(taskQuestionHtml).toContain("aria-labelledby=");

    // 2. Unscoped question card (no task)
    const unscopedHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={zhUnscopedQuestion}
        features={[]}
        needsYouTitle={zhScene.m8!.titles.needsYou}
        showUnscoped={true}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    expect(countOccurrences(unscopedHtml, zhUnscopedQuestion.question)).toBe(1);
    expect(countOccurrences(stripTags(unscopedHtml), zhUnscopedQuestion.question)).toBe(1);
    expect(unscopedHtml).not.toContain("board-m8-card-subtitle");

    // 3. Approval card (task pointer once, approval title once)
    const approvalHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={zhApproval}
        features={[]}
        needsYouTitle={zhScene.m8!.titles.needsYou}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "resolved" })}
      />,
    );
    const approvalText = stripTags(approvalHtml);
    expect(countOccurrences(approvalText, zhApproval.title)).toBe(1);
    expect(countOccurrences(approvalText, zhApproval.task!.label)).toBe(1);
    expect(countOccurrences(approvalText, zhApproval.task!.title)).toBe(1);
    expect(approvalHtml).not.toContain("任务 #1 ·");

    // 4. Inside full L0 & L1 rails with EN golden scene (multiline question)
    const enScene = loadM8GoldenScene();
    const enTaskQuestion = enScene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => d.cardId === "card-task-question",
    )!;
    const l0Html = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(enScene)}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
      />,
    );
    expect(countOccurrences(l0Html, enTaskQuestion.question)).toBe(1);
    expect(l0Html).not.toContain("Task #1 · Keep the draft format");

    const l1Feature = enScene.rail.features.find(f =>
      f.waitingForYou?.items.some(i => i.kind === "decision" && i.cardId === "card-task-question"),
    )!;
    const l1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={buildL1RailViewModel(enScene, l1Feature.featureId)!}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onJumpToSession={noop}
      />,
    );
    expect(countOccurrences(l1Html, enTaskQuestion.question)).toBe(1);
    expect(l1Html).not.toContain("Task #1 · Keep the draft format");
  });

  test("q4 (SC1): Board rail headings, coordinator origin, chips, and controls follow the Board language in both EN UI + ZH Board and ZH UI + EN Board", () => {
    const view = loadFailedView();
    const baseSnapshot = loadM8Snapshot();
    const scopedFeatureId = view.features[0]!.id;
    const waitingTemplate = baseSnapshot.workItems.find(
      (w): w is Extract<WorkItem, { state: "waiting" }> => w.id === "t4" && w.state === "waiting",
    )!;
    const unblockedWaitingTask = workItemSchema.parse({
      ...waitingTemplate,
      id: "t6",
      number: 6,
      title: "Follow-up polish",
      branch: "ygg/task-6",
      dependsOn: ["t2"],
      wait: {
        reason: "dependency",
        detail: "Waiting for #2",
        owner: { kind: "server" },
        since: waitingTemplate.wait.since,
        nextCheckAt: waitingTemplate.wait.nextCheckAt,
      },
    });
    const snapshot: BoardM8Snapshot = {
      ...baseSnapshot,
      workItems: [...baseSnapshot.workItems, unblockedWaitingTask],
      cards: [
        ...baseSnapshot.cards,
        conversationCardEntrySchema.parse({
          id: "card-scoped-coord-q",
          projectId: "proj-1",
          seq: 99,
          createdAt: "2026-12-07T01:00:00.000Z",
          kind: "card",
          card: {
            kind: "question",
            sessionId: "sess-coord",
            text: "Should this feature keep compatibility aliases?",
            featureIds: [scopedFeatureId],
            resolution: null,
          },
        }),
      ],
    };

    const zhScene = compileBoardScene({ ...view, language: "zh-CN" }, { m8: snapshot });
    const enScene = compileBoardScene({ ...view, language: "en" }, { m8: snapshot });

    const { language: _zhLanguage, ...legacyZhScene } = zhScene;
    const { language: _enLanguage, ...legacyEnScene } = enScene;
    expect(deriveBoardSceneLocale({ ...enScene, language: "zh" })).toBe("zh");
    expect(deriveBoardSceneLocale({ ...zhScene, language: "en" })).toBe("en");
    expect(deriveBoardSceneLocale(legacyZhScene)).toBe("zh");
    expect(deriveBoardSceneLocale(legacyEnScene)).toBe("en");

    // Confirm compiler titles are Chinese while UI locale is English.
    expect(zhScene.m8!.titles).toEqual({
      needsYou: "需要你处理",
      readyToMerge: "可合并",
      waitingForYou: "等你处理",
      comingUp: "即将开始",
      alsoAffects: "也影响",
      upcomingMarker: "计划中的工作即将开始",
      projectWide: "全项目",
      coordinator: "协调者",
    });

    // 1. Chinese UI locale (?lang=zh) + English Board scene -> UI chrome is Chinese while English board content stays English
    setUiLocale("zh");
    try {
      const enBoardZhUiVm = buildL0RailViewModel(enScene);
      expect(enBoardZhUiVm.boardLocale).toBe("zh");
      const enBoardZhUiHtml = renderToStaticMarkup(
        <L0AttentionRail rail={enBoardZhUiVm} onDispatchIntent={noop as (intent: BoardIntent) => void} />,
      );
      expect(enBoardZhUiHtml).toContain("需要关注");
      expect(enBoardZhUiHtml).toContain("需要你处理");
      expect(enBoardZhUiHtml).toContain("可合并");
      expect(enBoardZhUiHtml).toContain('data-card-origin="coordinator">主 Agent<');
      expect(enBoardZhUiHtml).not.toContain('data-card-origin="coordinator">Coordinator<');
      expect(enBoardZhUiHtml).toContain('placeholder="输入你的回复…"');
      expect(enBoardZhUiHtml).toContain(">回复<");
      expect(enBoardZhUiHtml).toContain(">合并<");
      expect(enBoardZhUiHtml).toContain(">改动<");
      expect(enBoardZhUiHtml).toContain('aria-label="合并确认"');
      expect(enBoardZhUiHtml).toContain('title="请先逐项确认后再合并。"');
      expect(enBoardZhUiHtml).toContain('title="打开功能:');
      expect(enBoardZhUiHtml).toContain(">全项目<");
      expect(enBoardZhUiHtml).toContain("任务 #1");
      expect(enBoardZhUiHtml).toContain("任务 #2");
      expect(enBoardZhUiHtml).not.toContain(">Needs your attention<");
      expect(enBoardZhUiHtml).not.toContain(">Ready to merge<");
      expect(enBoardZhUiHtml).not.toContain(">Answer<");
      expect(enBoardZhUiHtml).not.toContain('placeholder="Type your answer…"');
      expect(enBoardZhUiHtml).not.toContain(">Merge<");
      expect(enBoardZhUiHtml).not.toContain(">Diff<");
      expect(enBoardZhUiHtml).not.toContain(">Project-wide<");
      expect(enBoardZhUiHtml).not.toContain(">needs you<");
      expect(enBoardZhUiHtml).not.toContain(">NEEDS YOU<");
      // Plain agent approval options localize to the UI language while keeping original wording on hover
      expect(enBoardZhUiHtml).toContain('title="Allow once"');
      expect(enBoardZhUiHtml).toContain(">允许一次<");
      expect(enBoardZhUiHtml).toContain('title="Reject"');
      expect(enBoardZhUiHtml).toContain(">拒绝一次<");
      // Agent-written English board content (feature names, question text, task titles) stays English
      expect(enBoardZhUiHtml).toContain("Move a card");
      expect(enBoardZhUiHtml).toContain("Should exports keep the old file names as aliases?");
      expect(enBoardZhUiHtml).toContain("Rename exports");

      // L1 rail (Waiting for you + Coming up + scoped coordinator question) under ZH UI + EN Board
      const l1BothFeature = enScene.rail.features.find(
        f => (f.waitingForYou?.items.length ?? 0) > 0 && (f.comingUp?.items.length ?? 0) > 0,
      )!;
      const enBoardZhL1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={buildL1RailViewModel(enScene, l1BothFeature.featureId)!}
          mutationBusy={false}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
          onJumpToSession={noop}
        />,
      );
      expect(enBoardZhL1Html).toContain("等你处理");
      expect(enBoardZhL1Html).toContain("需要你处理");
      expect(enBoardZhL1Html).toContain("也影响");
      expect(enBoardZhL1Html).toContain("即将开始");
      expect(enBoardZhL1Html).toContain("前置任务:");
      expect(enBoardZhL1Html).toContain('placeholder="输入你的回复…"');
      expect(enBoardZhL1Html).toContain(">回复<");
      expect(enBoardZhL1Html).toContain(">合并<");
      expect(enBoardZhL1Html).toContain(">改动<");
      expect(enBoardZhL1Html).toContain("预期行为");
      expect(enBoardZhL1Html).toContain("样例");
      expect(enBoardZhL1Html).toContain("路径");
      expect(enBoardZhL1Html).not.toContain(">Waiting for you<");
      expect(enBoardZhL1Html).not.toContain(">Coming up<");
      expect(enBoardZhL1Html).not.toContain(">Answer<");
      expect(enBoardZhL1Html).not.toContain(">Merge<");
      expect(enBoardZhL1Html).not.toContain(">Diff<");
      expect(enBoardZhL1Html).not.toContain("After:");
      expect(enBoardZhL1Html).not.toContain(">Also affects<");

      const enBoardZhScopedL1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={buildL1RailViewModel(enScene, scopedFeatureId)!}
          mutationBusy={false}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
          onJumpToSession={noop}
        />,
      );
      expect(enBoardZhScopedL1Html).toContain('data-card-origin="coordinator">主 Agent<');

      // L1 rail with Coming up ONLY (no waitingForYou) still renders localized "也影响" and "前置任务："
      const comingUpOnlySnapshot: BoardM8Snapshot = {
        revision: snapshot.revision + 1,
        workItems: snapshot.workItems.filter(w => w.state === "queued" || w.state === "waiting"),
        cards: [],
      };
      const enUpcomingOnlyScene = compileBoardScene(
        { ...view, language: "en" },
        { m8: comingUpOnlySnapshot },
      );
      const upcomingOnlyFeature = enUpcomingOnlyScene.rail.features.find(
        f => !f.waitingForYou && (f.comingUp?.items.length ?? 0) > 0,
      )!;
      const upcomingOnlyVm = buildL1RailViewModel(enUpcomingOnlyScene, upcomingOnlyFeature.featureId)!;
      expect(upcomingOnlyVm.waitingForYou).toBeNull();
      expect(upcomingOnlyVm.comingUp?.alsoAffectsTitle).toBe("也影响");
      const upcomingOnlyHtml = renderToStaticMarkup(
        <L1FeatureRail
          rail={upcomingOnlyVm}
          mutationBusy={false}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
          onJumpToSession={noop}
        />,
      );
      expect(upcomingOnlyHtml).toContain("即将开始");
      expect(upcomingOnlyHtml).toContain("也影响");
      expect(upcomingOnlyHtml).not.toContain("Also affects");

      // Branch rail & HUD under ZH UI + EN Board
      const enBranchId = enScene.rail.branches[0]!.branchId;
      const enBranchZhHtml = renderToStaticMarkup(
        <BranchRail
          rail={buildBranchRailViewModel(enScene, enBranchId)!}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
        />,
      );
      expect(enBranchZhHtml).toContain("← 看板");
      expect(enBranchZhHtml).toContain("个功能");
      expect(enBranchZhHtml).not.toContain("← Board");

      const hudZh = buildHudViewModel(enScene, "all");
      expect(hudZh.counts.some(c => c.label === "失败")).toBe(true);
      expect(hudZh.actionControls.some(c => c.label === "运行测试")).toBe(true);
    } finally {
      setUiLocale("en");
    }

    // 2. English UI locale (?lang=en) + zh-CN Board scene -> UI chrome is English while Chinese board content stays Chinese
    setUiLocale("en");
    const zhSceneWithChineseContent: BoardScene = {
      ...zhScene,
      rail: {
        ...zhScene.rail,
        features: zhScene.rail.features.map((f, idx) =>
          idx === 0 ? { ...f, title: "拖拽移动卡片" } : f,
        ),
        branches: zhScene.rail.branches.map((b, idx) =>
          idx === 0 ? { ...b, name: "看板交互", summary: "负责卡片拖拽与保存。" } : b,
        ),
      },
    };
    const zhBoardEnUiVm = buildL0RailViewModel(zhSceneWithChineseContent);
    expect(zhBoardEnUiVm.boardLocale).toBe("en");
    const zhBoardEnUiHtml = renderToStaticMarkup(
      <L0AttentionRail rail={zhBoardEnUiVm} onDispatchIntent={noop as (intent: BoardIntent) => void} />,
    );
    expect(zhBoardEnUiHtml).toContain("Needs your attention");
    expect(zhBoardEnUiHtml).toContain("Needs you");
    expect(zhBoardEnUiHtml).toContain("Ready to merge");
    expect(zhBoardEnUiHtml).toContain('data-card-origin="coordinator">Coordinator<');
    expect(zhBoardEnUiHtml).not.toContain(">协调者<");
    expect(zhBoardEnUiHtml).not.toContain(">主 Agent<");
    expect(zhBoardEnUiHtml).toContain('placeholder="Type your answer…"');
    expect(zhBoardEnUiHtml).toContain(">Answer<");
    expect(zhBoardEnUiHtml).toContain(">Merge<");
    expect(zhBoardEnUiHtml).toContain(">Diff<");
    expect(zhBoardEnUiHtml).toContain('aria-label="Merge confirmations"');
    expect(zhBoardEnUiHtml).toContain('title="Accept all confirmations to merge."');
    expect(zhBoardEnUiHtml).toContain('title="Open feature:');
    expect(zhBoardEnUiHtml).toContain(">Project-wide<");
    expect(zhBoardEnUiHtml).not.toContain(">回复<");
    expect(zhBoardEnUiHtml).not.toContain(">合并<");
    expect(zhBoardEnUiHtml).not.toContain(">改动<");
    expect(zhBoardEnUiHtml).not.toContain(">全项目<");

    const l1BothFeature = zhSceneWithChineseContent.rail.features.find(
      f => (f.waitingForYou?.items.length ?? 0) > 0 && (f.comingUp?.items.length ?? 0) > 0,
    )!;
    const zhBoardEnL1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={buildL1RailViewModel(zhSceneWithChineseContent, l1BothFeature.featureId)!}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onJumpToSession={noop}
      />,
    );
    expect(zhBoardEnL1Html).toContain("Waiting for you");
    expect(zhBoardEnL1Html).toContain("Coming up");
    expect(zhBoardEnL1Html).toContain("After:");
    expect(zhBoardEnL1Html).toContain(">Answer<");
    expect(zhBoardEnL1Html).toContain(">Merge<");
    expect(zhBoardEnL1Html).toContain(">Diff<");
    expect(zhBoardEnL1Html).not.toContain("前置任务");
    expect(zhBoardEnL1Html).not.toContain(">合并<");
    expect(zhBoardEnL1Html).not.toContain(">改动<");

    // Chinese agent-written branch name/summary stay Chinese in EN UI while rail chrome stays English
    const zhBranchId = zhSceneWithChineseContent.rail.branches[0]!.branchId;
    const zhBranchEnHtml = renderToStaticMarkup(
      <BranchRail
        rail={buildBranchRailViewModel(zhSceneWithChineseContent, zhBranchId)!}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
      />,
    );
    expect(zhBranchEnHtml).toContain("← Board");
    expect(zhBranchEnHtml).toContain("看板交互");
    expect(zhBranchEnHtml).toContain("负责卡片拖拽与保存。");
    expect(zhBranchEnHtml).toContain("features");

    const zhScopedL1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={buildL1RailViewModel(zhSceneWithChineseContent, scopedFeatureId)!}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onJumpToSession={noop}
      />,
    );
    expect(zhScopedL1Html).toContain('data-card-origin="coordinator">Coordinator<');
    expect(zhScopedL1Html).not.toContain(">主 Agent<");
  });

  test("q4 (SC1): missing titles.coordinator and titles.projectWide both follow UI locale; empty Board screen and L2 rail localize in EN and ZH", async () => {
    const view = loadFailedView();
    const snapshot = loadM8Snapshot();
    const zhScene = compileBoardScene({ ...view, language: "zh-CN" }, { m8: snapshot });
    const enScene = compileBoardScene({ ...view, language: "en" }, { m8: snapshot });

    const legacyZhTitles = { ...zhScene.m8!.titles };
    delete legacyZhTitles.projectWide;
    delete legacyZhTitles.coordinator;
    const legacyZhScene: BoardScene = {
      ...zhScene,
      m8: { ...zhScene.m8!, titles: legacyZhTitles },
    };

    const legacyEnTitles = { ...enScene.m8!.titles };
    delete legacyEnTitles.projectWide;
    delete legacyEnTitles.coordinator;
    const legacyEnScene: BoardScene = {
      ...enScene,
      m8: { ...enScene.m8!, titles: legacyEnTitles },
    };

    // EN UI + legacy ZH Board: both coordinator origin and unscoped chip use EN UI locale
    setUiLocale("en");
    const enUiZhBoardHtml = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(legacyZhScene)}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
      />,
    );
    expect(enUiZhBoardHtml).toContain('data-card-origin="coordinator">Coordinator<');
    expect(enUiZhBoardHtml).toContain(">Project-wide<");
    expect(enUiZhBoardHtml).not.toContain(">全项目<");

    // Empty Board screen in EN
    const demoProject = {
      id: "todo-app",
      name: "todo-app",
      path: "/tmp/todo-app",
      addedAt: "2026-12-03T09:00:00.000Z",
    };
    const emptyBoardEnHtml = renderToStaticMarkup(
      <BoardNotFoundState
        project={demoProject}
        onJumpToSession={noop}
        onOpenDraftPicker={noop}
        onRefresh={noop}
      />,
    );
    expect(emptyBoardEnHtml).toContain("No board for todo-app");
    expect(emptyBoardEnHtml).toContain(">Draft the board<");
    expect(emptyBoardEnHtml).toContain(">Refresh<");

    // ZH UI + legacy EN Board: both coordinator origin and unscoped chip use ZH UI locale
    setUiLocale("zh");
    try {
      const zhUiEnBoardHtml = renderToStaticMarkup(
        <L0AttentionRail
          rail={buildL0RailViewModel(legacyEnScene)}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
        />,
      );
      expect(zhUiEnBoardHtml).toContain('data-card-origin="coordinator">主 Agent<');
      expect(zhUiEnBoardHtml).toContain(">全项目<");
      expect(zhUiEnBoardHtml).not.toContain(">Project-wide<");

      // Empty Board screen in ZH
      const emptyBoardZhHtml = renderToStaticMarkup(
        <BoardNotFoundState
          project={demoProject}
          onJumpToSession={noop}
          onOpenDraftPicker={noop}
          onRefresh={noop}
        />,
      );
      expect(emptyBoardZhHtml).toContain("todo-app 暂无看板");
      expect(emptyBoardZhHtml).toContain(">起草看板<");
      expect(emptyBoardZhHtml).toContain(">刷新<");
      expect(emptyBoardZhHtml).not.toContain("No board for");
      expect(emptyBoardZhHtml).not.toContain("Draft the board");
      expect(emptyBoardZhHtml).not.toContain(">Refresh<");

      // L2 rail with English demo sample renders Chinese UI chrome while preserving English sample text
      const stub = createM8StubRuntime();
      const sampleRes = await stub.api.getBoardSampleScene("records", "links", "format-permalink");
      if (sampleRes.status !== "ok") throw new Error("Missing demo sample");
      const l2ZhHtml = renderToStaticMarkup(
        <L2SampleRail
          rail={buildL2RailViewModel(sampleRes.sample, null)}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
        />,
      );
      expect(l2ZhHtml).toContain("测试源码");
      expect(l2ZhHtml).toContain("运行历史");
      expect(l2ZhHtml).toContain("询问 Agent");
      expect(l2ZhHtml).toContain("回退检查记录");
      expect(l2ZhHtml).toContain("看板验证正在运行。");
      expect(l2ZhHtml).toContain(sampleRes.sample.text);
      expect(l2ZhHtml).not.toContain(">Test source<");
      expect(l2ZhHtml).not.toContain(">Ask an agent<");
      expect(l2ZhHtml).not.toContain("Board verification is already running");
    } finally {
      setUiLocale("en");
    }
  });

  test("Board decision card shows a quiet Coordinator origin label when no Task is attached and omits it on Task cards", () => {
    setUiLocale("en");
    const scene = loadM8GoldenScene();
    const coordinatorQuestion = scene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => !d.task,
    )!;
    const taskQuestion = scene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => Boolean(d.task),
    )!;
    const taskApproval = scene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "approval" }> => Boolean(d.task),
    )!;

    const coordHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={coordinatorQuestion}
        features={[]}
        needsYouTitle={scene.m8!.titles.needsYou}
        projectWideTitle={scene.m8!.titles.projectWide}
        showUnscoped={true}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    expect(coordHtml).toContain('data-card-origin="coordinator"');
    expect(coordHtml).toContain(">Coordinator<");
    expect(coordHtml).not.toContain('class="board-m8-task-link"');

    const taskQuestionHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={taskQuestion}
        features={[]}
        needsYouTitle={scene.m8!.titles.needsYou}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    expect(taskQuestionHtml).not.toContain('data-card-origin="coordinator"');
    expect(taskQuestionHtml).toContain('class="board-m8-task-link"');

    const taskApprovalHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={taskApproval}
        features={[]}
        needsYouTitle={scene.m8!.titles.needsYou}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "resolved" })}
      />,
    );
    expect(taskApprovalHtml).not.toContain('data-card-origin="coordinator"');
    expect(taskApprovalHtml).toContain('class="board-m8-task-link"');

    // In ZH UI locale, the Board origin label follows the UI locale string
    setUiLocale("zh");
    try {
      const zhCoordHtml = renderToStaticMarkup(
        <BoardM8DecisionCard
          decision={coordinatorQuestion}
          features={[]}
          needsYouTitle={scene.m8!.titles.needsYou}
          projectWideTitle={scene.m8!.titles.projectWide}
          showUnscoped={true}
          mutationBusy={false}
          onDispatchIntent={noop as (intent: BoardIntent) => void}
          onDispatchM8={async () => ({ ok: true, kind: "answered" })}
        />,
      );
      expect(zhCoordHtml).toContain('data-card-origin="coordinator"');
      expect(zhCoordHtml).toContain(">主 Agent<");
    } finally {
      setUiLocale("en");
    }
  });

  test("q1: Board decision card preserves line breaks in full question text without HTML injection", () => {
    setUiLocale("en");
    const scene = loadM8GoldenScene();
    const baseQuestion = scene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "question" }> => !d.task,
    )!;
    const baseApproval = scene.m8!.decisions.find(
      (d): d is Extract<typeof d, { kind: "approval" }> => Boolean(d.task),
    )!;
    const multilineQuestion: Extract<typeof baseQuestion, { kind: "question" }> = {
      ...baseQuestion,
      text: "Coordinator · Pick one: A) Keep <b>legacy</b> B) Rewrite",
      question: "Pick one:\nA) Keep <b>legacy</b>\nB) Rewrite\nC) Defer",
    };

    const questionHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={multilineQuestion}
        features={[]}
        needsYouTitle={scene.m8!.titles.needsYou}
        projectWideTitle={scene.m8!.titles.projectWide}
        showUnscoped={true}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );

    expect(questionHtml).toContain('class="board-m8-card-title board-m8-question-text"');
    expect(questionHtml).toContain(
      "Pick one:\nA) Keep &lt;b&gt;legacy&lt;/b&gt;\nB) Rewrite\nC) Defer",
    );
    expect(questionHtml).not.toContain("<b>legacy</b>");
    expect(questionHtml).not.toContain("Coordinator · Pick one:");

    const approvalHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={baseApproval}
        features={[]}
        needsYouTitle={scene.m8!.titles.needsYou}
        mutationBusy={false}
        onDispatchIntent={noop as (intent: BoardIntent) => void}
        onDispatchM8={async () => ({ ok: true, kind: "resolved" })}
      />,
    );
    expect(approvalHtml).toContain('class="board-m8-card-title"');
    expect(approvalHtml).not.toContain("board-m8-question-text");

    const stylesCss = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    expect(stylesCss).toMatch(/\.board-m8-question-text\s*\{[^}]*white-space:\s*pre-line;/su);
  });
});
