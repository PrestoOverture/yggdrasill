import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applyBoardSceneM8,
  compileBoardScene,
  compileBoardSceneM8,
  conversationEntrySchema,
  type BoardM8TaskContext,
  type BoardView,
  type ConversationCardEntry,
  workItemSchema,
} from "@ygg/protocol";
import { setUiLocale } from "../i18n/strings.js";
import {
  buildBoardFilterHud,
  deriveBoardFeatureWorkStatus,
  doesFeatureMatchBoardFilter,
  toggleBoardFilter,
} from "./board-filters.js";
import {
  buildFeatureNodeViewModels,
  buildHudViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  getRevealedSampleFeatureIds,
  layoutBoardScene,
} from "./board-scene.js";
import { buildGraphViewModel, layoutBoardGraph } from "./board-graph.js";
import { getStatusVisual } from "./board-tree.js";
import { BoardNodeMarkers, StatusTokenBadge } from "../views/BoardNodeContent.js";
import { BoardGraph } from "../views/BoardGraph.js";
import { FeatureNode } from "../views/BoardView.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);

function makeSampleBoardView(language: "en" | "zh" = "en"): BoardView {
  return {
    head: SHA_D,
    boardRev: 7,
    trunk: "Manage customer records reliably.",
    language,
    branches: [
      { id: "core", name: "Core", summary: "Search and edit records" },
      { id: "export", name: "Export", summary: "Export records" },
    ],
    rowSpans: {
      core: [1, 1, 1],
      export: [1, 1],
    },
    graphPlaces: {
      lookup: { col: 0, row: 0 },
      staleFeature: { col: 1, row: 0 },
      verifiedFeature: { col: 2, row: 0 },
      plannedFeature: { col: 0, row: 1 },
      problemFeature: { col: 1, row: 1 },
    },
    features: [
      {
        id: "lookup",
        title: "Search records",
        shortName: "Search",
        summary: "Find by ID",
        branchId: "core",
        place: 0,
        paths: ["src/search.ts"],
        behaviours: [{ id: "b1", text: "Matches exact ID", layer: "intent" }],
        samples: [
          {
            id: "s1",
            text: "Exact match passes",
            layer: "intent",
            place: 0,
            status: "passed_unfalsified",
            reasons: [],
          },
        ],
        status: "passed_unfalsified",
        changedSinceSeen: true,
        active: true,
      },
      {
        id: "staleFeature",
        title: "Sort results",
        shortName: "Sort",
        summary: "Sort by timestamp",
        branchId: "core",
        place: 1,
        paths: ["src/sort.ts"],
        behaviours: [{ id: "b2", text: "Stable sort", layer: "intent" }],
        samples: [
          {
            id: "s2",
            text: "Sort stability",
            layer: "intent",
            place: 0,
            status: "stale",
            reasons: ["file_modified"],
          },
        ],
        status: "stale",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "verifiedFeature",
        title: "Audit exports",
        shortName: "Audit",
        summary: "Record audit trail",
        branchId: "core",
        place: 2,
        paths: ["src/audit.ts"],
        behaviours: [{ id: "b3", text: "Logs export", layer: "verdict" }],
        samples: [
          {
            id: "s3",
            text: "Audit log written",
            layer: "intent",
            place: 0,
            status: "passed_verified",
            reasons: [],
            verification: { state: "verified", source: "acceptance", commit: SHA_D },
          },
        ],
        status: "passed_verified",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "plannedFeature",
        title: "JSON export",
        shortName: "JSON",
        summary: "Planned export format",
        branchId: "export",
        place: 0,
        paths: [],
        behaviours: [{ id: "b4", text: "Exports JSON", layer: "intent" }],
        samples: [
          {
            id: "s4",
            text: "Untested JSON export",
            layer: "hypothesis",
            place: 0,
            status: "untested",
            reasons: ["no_test_bound"],
          },
        ],
        status: "untested",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "problemFeature",
        title: "CSV escaping",
        shortName: "CSV",
        summary: "Escape quotes in CSV",
        branchId: "export",
        place: 1,
        paths: ["src/csv.ts"],
        behaviours: [{ id: "b5", text: "Escapes commas", layer: "intent" }],
        samples: [
          {
            id: "s5",
            text: "Failing CSV test",
            layer: "intent",
            place: 0,
            status: "failed",
            reasons: ["test_failed"],
          },
        ],
        status: "failed",
        changedSinceSeen: false,
        active: false,
      },
    ],
    relations: [
      {
        featureId: "problemFeature",
        reliesOn: "lookup",
        text: "Uses lookup",
        verified: true,
        evidence: [],
      },
    ],
    unlinked: { files: [], commits: [] },
    coverageGap: { count: 1, paths: ["src/unmapped.ts"] },
    sinceLastSeen: {
      commits: [{ sha: SHA_D, subject: "feat: tweak search", files: ["src/search.ts"] }],
      changedFeatureIds: ["lookup"],
      sampleStatusChanges: [],
    },
  };
}

function makeBoardWithWorkStatus(language: "en" | "zh" = "en") {
  const baseScene = compileBoardScene(makeSampleBoardView(language));
  const workItems = [
    workItemSchema.parse({
      id: "w-working",
      projectId: "proj-1",
      number: 1,
      title: "Speed up record lookup",
      brief: "Index lookup",
      profileId: "default:codex",
      branch: "ygg/w1",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T09:00:00.000Z",
      updatedAt: "2026-12-13T09:05:00.000Z",
      state: "working",
      phase: "worker",
    }),
    // It names no feature, so what it touches links it.
    workItemSchema.parse({
      id: "w-unnamed",
      projectId: "proj-1",
      number: 4,
      title: "Tidy the stale path",
      brief: "Tidy",
      profileId: "default:codex",
      branch: "ygg/w4",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T09:00:00.000Z",
      updatedAt: "2026-12-13T09:05:00.000Z",
      state: "working",
      phase: "worker",
    }),
    workItemSchema.parse({
      id: "w-planned",
      projectId: "proj-1",
      number: 2,
      title: "Add JSON stream export",
      brief: "Stream JSON",
      profileId: "default:codex",
      branch: "ygg/w2",
      targetBranch: "main",
      featureIds: ["plannedFeature"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T09:00:00.000Z",
      updatedAt: "2026-12-13T09:01:00.000Z",
      state: "queued",
    }),
    workItemSchema.parse({
      id: "w-merged",
      projectId: "proj-1",
      number: 3,
      title: "Verify audit log writes",
      brief: "Audit trail",
      profileId: "default:codex",
      branch: "ygg/w3",
      targetBranch: "main",
      featureIds: ["verifiedFeature"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T08:00:00.000Z",
      updatedAt: "2026-12-13T08:40:00.000Z",
      state: "landed",
      landedAt: "2026-12-13T08:40:00.000Z",
      baseSha: SHA_A,
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_D,
      diffStat: "1 file",
      checks: {
        outcome: "passed",
        candidateSha: SHA_D,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-13T08:35:00.000Z",
      },
    }),
  ];

  const tasks = new Map<string, BoardM8TaskContext>([
    ["w-working", { executing: true }],
    ["w-unnamed", { executing: true, observedFeatureIds: ["staleFeature"] }],
    ["w-merged", { mergedFeatureIds: ["verifiedFeature"] }],
  ]);

  const section = compileBoardSceneM8(
    baseScene,
    { revision: 1, workItems, cards: [], tasks, includeWorkStatus: true },
    language,
  );
  return applyBoardSceneM8(baseScene, section);
}

afterEach(() => {
  setUiLocale("en");
});

describe("Board legibility & work status filters (27.3)", () => {
  test("SC3: exposes the 5 primary pills with filterCounts, puts Failed/Stale/Untested/Changed/Unmapped under More, omits Unfalsified from top bar, and excludes Stale from Problems", () => {
    const scene = makeBoardWithWorkStatus("en");
    const hud = buildHudViewModel(scene, "all", undefined, null);

    expect(hud.primaryFilters.map(p => p.key)).toEqual([
      "working",
      "planned",
      "merged",
      "problems",
      "verified",
    ]);
    expect(hud.primaryFilters.map(p => [p.label, p.count])).toEqual([
      ["Working", 2],
      ["Planned", 1],
      ["Merged", 1],
      ["Problems", 1],
      ["Verified", 1],
    ]);

    expect(hud.moreFilters.map(m => [m.key, m.count])).toEqual([
      ["failed", 1],
      ["stale", 1],
      ["untested", 1],
      ["changed", 1],
      ["unmapped", 1],
    ]);

    // Stale is NEVER a Problem; Failed is a Problem
    expect(doesFeatureMatchBoardFilter(scene, "staleFeature", "problems")).toBe(false);
    expect(doesFeatureMatchBoardFilter(scene, "staleFeature", "stale")).toBe(true);
    expect(doesFeatureMatchBoardFilter(scene, "problemFeature", "problems")).toBe(true);
    // Declared + observed feature mapping on Working
    expect(doesFeatureMatchBoardFilter(scene, "lookup", "working")).toBe(true);
    expect(doesFeatureMatchBoardFilter(scene, "staleFeature", "working")).toBe(true);
    // Unfalsified stays out of Verified; passed_verified matches Verified
    expect(doesFeatureMatchBoardFilter(scene, "lookup", "verified")).toBe(false);
    expect(doesFeatureMatchBoardFilter(scene, "verifiedFeature", "verified")).toBe(true);

    // Toggle clears active filter when clicked twice
    const onWorking = toggleBoardFilter(null, "working");
    expect(onWorking).toBe("working");
    expect(toggleBoardFilter(onWorking, "working")).toBeNull();

    // Fallback when server omits filterCounts: builds identical primary counts from features
    const sceneWithoutCounts = {
      ...scene,
      m8: {
        ...scene.m8!,
        filterCounts: undefined,
      },
    };
    const fallbackFilterHud = buildBoardFilterHud(sceneWithoutCounts, null);
    expect(fallbackFilterHud.primaryFilters.map(p => [p.key, p.count])).toEqual([
      ["working", 2],
      ["planned", 1],
      ["merged", 1],
      ["problems", 1],
      ["verified", 1],
    ]);
  });

  test("SC3: filtering dims non-matching features in Tree and Graph without moving any rects", () => {
    const scene = makeBoardWithWorkStatus("en");
    const treeLayoutBefore = layoutBoardScene(scene, 1100, "L0");
    const treeLayoutAfter = layoutBoardScene(scene, 1100, "L0");
    expect(treeLayoutAfter.features).toEqual(treeLayoutBefore.features);

    const graphLayoutBefore = layoutBoardGraph(scene.graph, 1100);
    const graphLayoutAfter = layoutBoardGraph(scene.graph, 1100);
    expect(graphLayoutAfter.nodes).toEqual(graphLayoutBefore.nodes);

    const unfilteredNodes = buildFeatureNodeViewModels(scene, "all", null, false);
    expect(unfilteredNodes.every(n => !n.filterDimmed)).toBe(true);

    const problemsNodes = buildFeatureNodeViewModels(scene, "all", "problems", false);
    expect(problemsNodes.find(n => n.featureId === "problemFeature")?.filterDimmed).toBe(false);
    expect(problemsNodes.find(n => n.featureId === "verifiedFeature")?.filterDimmed).toBe(true);
    expect(problemsNodes.find(n => n.featureId === "staleFeature")?.filterDimmed).toBe(true);

    const graphVm = buildGraphViewModel(scene, { level: "L0" }, "all", {
      activeFilter: "merged",
    });
    expect(graphVm.nodes.find(n => n.featureId === "verifiedFeature")?.filterDimmed).toBe(false);
    expect(graphVm.nodes.find(n => n.featureId === "lookup")?.filterDimmed).toBe(true);

    const graphHtml = renderToStaticMarkup(
      <BoardGraph
        scene={scene}
        nav={{ level: "L0" }}
        lens="all"
        viewport={{ containerWidthPx: 1200, mapClientWidthPx: 900 }}
        paneRef={{ current: null }}
        projectName="Records"
        mutationBusy={false}
        activeFilter="merged"
        onDispatchIntent={() => {}}
      />,
    );
    expect(graphHtml).toContain('data-feature-id="verifiedFeature"');
    expect(graphHtml).toContain('data-filter-dimmed="true"');
  });

  test("SC3: Working pulses only while executing, stops when disconnected, nodes have no buttons, and reduced-motion CSS disables animations", () => {
    const scene = makeBoardWithWorkStatus("en");
    const connectedStatus = deriveBoardFeatureWorkStatus(scene, "lookup", false);
    expect(connectedStatus.isWorking).toBe(true);
    expect(connectedStatus.isExecuting).toBe(true);

    const disconnectedStatus = deriveBoardFeatureWorkStatus(scene, "lookup", true);
    expect(disconnectedStatus.isWorking).toBe(true);
    expect(disconnectedStatus.isExecuting).toBe(false);

    // Working + needsYou node never pulses
    const sceneWithNeedsYou = {
      ...scene,
      map: {
        ...scene.map,
        features: scene.map.features.map(f =>
          f.featureId === "lookup"
            ? { ...f, markers: { needsYou: { count: 1, text: "Needs you" } } }
            : f,
        ),
      },
    };
    const needsYouWorking = deriveBoardFeatureWorkStatus(sceneWithNeedsYou, "lookup", false);
    expect(needsYouWorking.hasNeedsYou).toBe(true);
    expect(needsYouWorking.isExecuting).toBe(false);

    // Signal-only node markers contain no buttons or inputs
    const markerHtml = renderToStaticMarkup(
      <BoardNodeMarkers workStatus={connectedStatus} locale="en" />,
    );
    expect(markerHtml).toContain('data-board-marker="working"');
    expect(markerHtml).toContain('data-executing="true"');
    expect(markerHtml).not.toContain("<button");
    expect(markerHtml).not.toContain("<input");

    // Reduced-motion & disconnect rules exist in CSS
    const stylesCss = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(stylesCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.board-marker-working svg[\s\S]*?animation:\s*none\s*!important;/su);
    expect(stylesCss).toMatch(/\.board-view\[data-disconnected="true"\][\s\S]*?animation:\s*none\s*!important;/su);
    expect(shellCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.m8-live-bar-dot\.is-animated[\s\S]*?animation:\s*none\s*!important;/su);
  });

  test("SC3 & SC5: L1/L2 show 'Passed' / '通过' and amber 'Re-check' in EN and ZH plus Declared/Observed working scope", () => {
    const enScene = makeBoardWithWorkStatus("en");
    const zhScene = makeBoardWithWorkStatus("zh");

    setUiLocale("en");
    const unfalsifiedBadgeEn = renderToStaticMarkup(
      <StatusTokenBadge
        token={{ code: "passed_unfalsified", text: "Passed · unfalsified" }}
        visual={getStatusVisual("passed_unfalsified")}
        locale="en"
      />,
    );
    const staleBadgeEn = renderToStaticMarkup(
      <StatusTokenBadge
        token={{ code: "stale", text: "Stale" }}
        visual={getStatusVisual("stale")}
        locale="en"
      />,
    );
    expect(unfalsifiedBadgeEn).toContain(">Passed<");
    expect(unfalsifiedBadgeEn).not.toContain("unverified");
    expect(staleBadgeEn).toContain("Re-check");

    setUiLocale("zh");
    const unfalsifiedBadgeZh = renderToStaticMarkup(
      <StatusTokenBadge
        token={{ code: "passed_unfalsified", text: "通过 · 未证伪" }}
        visual={getStatusVisual("passed_unfalsified")}
        locale="zh"
      />,
    );
    const staleBadgeZh = renderToStaticMarkup(
      <StatusTokenBadge
        token={{ code: "stale", text: "已过期" }}
        visual={getStatusVisual("stale")}
        locale="zh"
      />,
    );
    expect(unfalsifiedBadgeZh).toContain(">通过<");
    expect(unfalsifiedBadgeZh).not.toContain("未验证");
    expect(staleBadgeZh).toContain("待重检");

    const l1Declared = buildL1RailViewModel(enScene, "lookup");
    const l1Observed = buildL1RailViewModel(enScene, "staleFeature");
    const l1Merged = buildL1RailViewModel(zhScene, "verifiedFeature");
    expect(l1Declared?.workingTasks[0]?.declared).toBe(true);
    expect(l1Declared?.workingTasks[0]?.observed).toBe(false);
    expect(l1Observed?.workingTasks[0]?.declared).toBe(false);
    expect(l1Observed?.workingTasks[0]?.observed).toBe(true);
    expect(l1Merged?.mergedTasks).toHaveLength(1);
    expect(l1Merged?.mergedTasks[0]?.task.title).toBe("Verify audit log writes");

    const l2SampleScene = {
      version: 1 as const,
      featureId: "lookup",
      id: "s1",
      text: "Exact match passes",
      layer: { code: "intent" as const, text: "Intent" },
      boundBy: null,
      status: { code: "passed_unfalsified" as const, text: "Passed · unfalsified" },
      reasons: [],
      failureMessage: null,
      source: { code: "not_found" as const, text: "Missing" },
      history: [],
      intents: [],
    };
    const l2 = buildL2RailViewModel(l2SampleScene, zhScene);
    expect(l2.boardLocale).toBe("zh");
  });

  test("27.4 SC2: Board nodes strictly cap marks at 1 evidence + <=1 work + <=1 needs-you (decision only) in Tree & Graph, hide passive samples until hover/focus/select, and keep details reachable in L1", () => {
    const view = makeSampleBoardView("en");
    // Add an acceptance concern on plannedFeature (untested) and on problemFeature (failed)
    const baseScene = compileBoardScene(view);
    baseScene.map.features = baseScene.map.features.map(f =>
      f.featureId === "plannedFeature" || f.featureId === "problemFeature"
        ? {
            ...f,
            concern: {
              code: "acceptance_overridden" as const,
              workItemId: "w-force",
              taskNumber: 30,
              failingCount: 2,
            },
          }
        : f,
    );
    baseScene.graph.nodes = baseScene.graph.nodes.map(n =>
      n.featureId === "plannedFeature" || n.featureId === "problemFeature"
        ? {
            ...n,
            concern: {
              code: "acceptance_overridden" as const,
              workItemId: "w-force",
              taskNumber: 30,
              failingCount: 2,
            },
          }
        : n,
    );
    baseScene.rail.features = baseScene.rail.features.map(f =>
      f.featureId === "plannedFeature" || f.featureId === "problemFeature"
        ? {
            ...f,
            concern: {
              code: "acceptance_overridden" as const,
              workItemId: "w-force",
              taskNumber: 30,
              failingCount: 2,
            },
          }
        : f,
    );

    // Overlap EVERY possible state on `lookup`: working + planned + merged + pending approval decision + samples!
    // Give `problemFeature` a Ready task (NOT a pending decision) + executing working task.
    // Give `plannedFeature` a Ready task + planned task + merged task + acceptance concern.
    const workItems = [
      workItemSchema.parse({
        id: "w-working-1",
        projectId: "proj-1",
        number: 1,
        title: "Speed up record lookup",
        brief: "Index lookup",
        profileId: "default:codex",
        branch: "ygg/w1",
        targetBranch: "main",
        featureIds: ["lookup", "problemFeature"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-13T09:00:00.000Z",
        updatedAt: "2026-12-13T09:05:00.000Z",
        state: "working",
        phase: "worker",
      }),
      workItemSchema.parse({
        id: "w-planned-1",
        projectId: "proj-1",
        number: 2,
        title: "Add JSON stream export",
        brief: "Stream JSON",
        profileId: "default:codex",
        branch: "ygg/w2",
        targetBranch: "main",
        featureIds: ["lookup", "plannedFeature"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-13T09:00:00.000Z",
        updatedAt: "2026-12-13T09:01:00.000Z",
        state: "queued",
      }),
      workItemSchema.parse({
        id: "w-ready-only",
        projectId: "proj-1",
        number: 3,
        title: "Ready CSV tweak",
        brief: "CSV tweak",
        profileId: "default:codex",
        branch: "ygg/w3",
        targetBranch: "main",
        featureIds: ["problemFeature", "plannedFeature"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-13T08:00:00.000Z",
        updatedAt: "2026-12-13T08:20:00.000Z",
        state: "ready",
        baseSha: SHA_A,
        tipSha: SHA_B,
        targetSha: SHA_C,
        candidateSha: SHA_D,
        diffStat: "1 file",
        checks: {
          outcome: "passed",
          candidateSha: SHA_D,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: "2026-12-13T08:15:00.000Z",
        },
      }),
      workItemSchema.parse({
        id: "w-merged-1",
        projectId: "proj-1",
        number: 4,
        title: "Verify audit log writes",
        brief: "Audit trail",
        profileId: "default:codex",
        branch: "ygg/w4",
        targetBranch: "main",
        featureIds: ["lookup", "plannedFeature", "verifiedFeature"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-13T08:00:00.000Z",
        updatedAt: "2026-12-13T08:40:00.000Z",
        state: "landed",
        landedAt: "2026-12-13T08:40:00.000Z",
        baseSha: SHA_A,
        tipSha: SHA_B,
        targetSha: SHA_C,
        candidateSha: SHA_D,
        diffStat: "1 file",
        checks: {
          outcome: "passed",
          candidateSha: SHA_D,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: "2026-12-13T08:35:00.000Z",
        },
      }),
      workItemSchema.parse({
        id: "w-approval",
        projectId: "proj-1",
        number: 5,
        title: "Run index migration",
        brief: "Migrate index",
        profileId: "default:codex",
        sessionId: "worker-5",
        branch: "ygg/w5",
        targetBranch: "main",
        featureIds: ["lookup"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-13T09:02:00.000Z",
        updatedAt: "2026-12-13T09:03:00.000Z",
        state: "waiting",
        wait: {
          reason: "approval",
          detail: "Needs approval",
          owner: { kind: "user" },
          since: "2026-12-13T09:03:00.000Z",
          nextCheckAt: "2026-12-13T09:08:00.000Z",
        },
      }),
    ];

    const approvalCard = conversationEntrySchema.parse({
      id: "card-approval-5",
      projectId: "proj-1",
      seq: 1,
      createdAt: "2026-12-13T09:03:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        workItemId: "w-approval",
        sessionId: "worker-5",
        requestId: "req-5",
        title: "bun run migrate",
        toolKind: "execute",
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        resolution: null,
      },
    }) as ConversationCardEntry;

    const tasks = new Map<string, BoardM8TaskContext>([
      ["w-working-1", { executing: true }],
      ["w-merged-1", { mergedFeatureIds: ["lookup", "plannedFeature", "verifiedFeature"] }],
    ]);

    const section = compileBoardSceneM8(
      baseScene,
      { revision: 2, workItems, cards: [approvalCard], tasks, includeWorkStatus: true },
      "en",
    );
    const scene = applyBoardSceneM8(baseScene, section);

    // Passive view: Tree and Graph both enforce the mark budget
    const treeNodes = buildFeatureNodeViewModels(scene, "all", null, false);
    const graphVm = buildGraphViewModel(scene, { level: "L0" }, "all");

    const decisionFeatureIds = new Set(["lookup"]);
    for (const [mode, nodes] of [
      ["tree", treeNodes],
      ["graph", graphVm.nodes],
    ] as const) {
      for (const node of nodes) {
        const hasDecision = decisionFeatureIds.has(node.featureId);
        // Strictly 1 evidence mark + <= 1 work mark + (1 needs-you mark iff pending decision)
        expect(node.nodeMarks.evidenceMark, `${mode}:${node.featureId}`).toBeDefined();
        expect(Boolean(node.nodeMarks.needsYouMark), `${mode}:${node.featureId} needsYou`).toBe(
          hasDecision,
        );
        expect(node.nodeMarks.visibleMarkCount, `${mode}:${node.featureId} budget`).toBeLessThanOrEqual(
          hasDecision ? 3 : 2,
        );
        expect(node.nodeMarks.showSamples, `${mode}:${node.featureId} passive samples hidden`).toBe(
          false,
        );
      }

      // lookup: working > planned > merged -> 1 work mark ("working", static because decision pending) + 1 needs-you
      const lookupNode = nodes.find(n => n.featureId === "lookup")!;
      expect(lookupNode.nodeMarks.evidenceMark.kind).toBe("status");
      expect(lookupNode.nodeMarks.workMark).toMatchObject({ kind: "working", executing: false });
      expect(lookupNode.nodeMarks.needsYouMark?.kind).toBe("needs_you");
      expect(lookupNode.nodeMarks.visibleMarkCount).toBe(3);

      // problemFeature: failed + concern -> 1 evidence mark (failed status, not double!) + 1 work mark (working, executing!) + NO needs-you (Ready-only!)
      const problemNode = nodes.find(n => n.featureId === "problemFeature")!;
      expect(problemNode.nodeMarks.evidenceMark).toMatchObject({ kind: "status", code: "failed" });
      expect(problemNode.nodeMarks.workMark).toMatchObject({ kind: "working", executing: true });
      expect(problemNode.nodeMarks.needsYouMark).toBeNull();
      expect(problemNode.nodeMarks.visibleMarkCount).toBe(2);

      // plannedFeature: untested + concern -> 1 evidence mark (concern diamond replaces untested!) + 1 work mark (planned > merged) + NO needs-you (Ready-only!)
      const plannedNode = nodes.find(n => n.featureId === "plannedFeature")!;
      expect(plannedNode.nodeMarks.evidenceMark).toMatchObject({
        kind: "concern",
        code: "acceptance_overridden",
      });
      expect(plannedNode.nodeMarks.workMark?.kind).toBe("planned");
      expect(plannedNode.nodeMarks.needsYouMark).toBeNull();
      expect(plannedNode.nodeMarks.visibleMarkCount).toBe(2);

      // verifiedFeature: verified + merged -> 1 evidence mark + 1 work mark (merged) + NO needs-you
      const verifiedNode = nodes.find(n => n.featureId === "verifiedFeature")!;
      expect(verifiedNode.nodeMarks.evidenceMark).toMatchObject({
        kind: "status",
        code: "passed_verified",
      });
      expect(verifiedNode.nodeMarks.workMark?.kind).toBe("merged");
      expect(verifiedNode.nodeMarks.needsYouMark).toBeNull();
      expect(verifiedNode.nodeMarks.visibleMarkCount).toBe(2);

      // staleFeature: neutral (no tasks) -> 1 evidence mark only
      const staleNode = nodes.find(n => n.featureId === "staleFeature")!;
      expect(staleNode.nodeMarks.evidenceMark).toMatchObject({ kind: "status", code: "stale" });
      expect(staleNode.nodeMarks.workMark).toBeNull();
      expect(staleNode.nodeMarks.needsYouMark).toBeNull();
      expect(staleNode.nodeMarks.visibleMarkCount).toBe(1);
    }

    // Samples reveal ONLY for hovered / focused / selected feature in Tree view
    const revealed = getRevealedSampleFeatureIds({
      selectedNode: { kind: "feature", featureId: "lookup" },
      hoveredNode: { kind: "sample", featureId: "problemFeature", sampleId: "s5" },
      focusedNode: null,
    });
    const activeTreeNodes = buildFeatureNodeViewModels(scene, "all", null, false, revealed);
    expect(activeTreeNodes.find(n => n.featureId === "lookup")?.nodeMarks.showSamples).toBe(true);
    expect(activeTreeNodes.find(n => n.featureId === "problemFeature")?.nodeMarks.showSamples).toBe(
      true,
    );
    expect(activeTreeNodes.find(n => n.featureId === "verifiedFeature")?.nodeMarks.showSamples).toBe(
      false,
    );

    // SSR markup check: Tree FeatureNode renders strictly 1 evidence mark, <= 1 work mark, no duplicate "Working now" line 2, and no leader passively
    const treeLayout = layoutBoardScene(scene, 1100, "L0");
    const noop = () => {};
    for (const feature of treeNodes) {
      const positioned = treeLayout.features.find(f => f.featureId === feature.featureId)!;
      const html = renderToStaticMarkup(
        <FeatureNode
          feature={feature}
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
      expect((html.match(/data-evidence-mark="/g) ?? []).length, feature.featureId).toBe(1);
      expect((html.match(/data-work-mark="/g) ?? []).length, feature.featureId).toBeLessThanOrEqual(
        1,
      );
      expect((html.match(/data-needs-you-mark="/g) ?? []).length, feature.featureId).toBe(
        decisionFeatureIds.has(feature.featureId) ? 1 : 0,
      );
      expect(html, `${feature.featureId} passive leader hidden`).not.toContain("board-tree-leader");
      if (feature.nodeMarks.workMark?.kind === "working") {
        expect(html, `${feature.featureId} no duplicate Working now line`).not.toContain(
          "board-tree-feature-signal",
        );
      }
    }

    // SSR markup check: BoardGraph obeys the exact same mark budget per node
    const graphHtml = renderToStaticMarkup(
      <BoardGraph
        scene={scene}
        nav={{ level: "L0" }}
        lens="all"
        viewport={{ containerWidthPx: 1200, mapClientWidthPx: 900 }}
        paneRef={{ current: null }}
        projectName="Records"
        mutationBusy={false}
        onDispatchIntent={noop}
      />,
    );
    expect((graphHtml.match(/data-evidence-mark="/g) ?? []).length).toBe(graphVm.nodes.length);
    expect((graphHtml.match(/data-needs-you-mark="/g) ?? []).length).toBe(1);
    expect(graphHtml).not.toContain("board-graph-node-signal");

    // Moved details remain fully reachable in L1 inspector
    const l1Lookup = buildL1RailViewModel(scene, "lookup")!;
    expect(l1Lookup.waitingForYou?.decisions).toHaveLength(1);
    expect(l1Lookup.comingUp?.items).toHaveLength(1);
    expect(l1Lookup.workingTasks).toHaveLength(1);
    expect(l1Lookup.mergedTasks).toHaveLength(1);
    expect(l1Lookup.samples.items).toHaveLength(1);

    const l1Planned = buildL1RailViewModel(scene, "plannedFeature")!;
    expect(l1Planned.header.concern?.code).toBe("acceptance_overridden");
    expect(l1Planned.waitingForYou?.ready).toHaveLength(1);
    expect(l1Planned.comingUp?.items).toHaveLength(1);
    expect(l1Planned.mergedTasks).toHaveLength(1);
    expect(l1Planned.samples.items).toHaveLength(1);
  });
});
