import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileBoardScene,
  reportProblem,
  type BoardSampleScene,
  type BoardScene,
  type BoardView as BoardViewData,
  type PendingDecisionEntry,
  type Project,
  type ProjectConversation,
  type TestCounts,
  type WorkItem,
} from "@ygg/protocol";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { BoardGraph } from "../views/BoardGraph.js";
import { BoardHealthBadge } from "../views/BoardTruth.js";
import {
  BoardView,
  BranchRail,
  EmptyBoardWaitingRail,
  hasEmptyBoardWaitingContent,
  L0AttentionRail,
  L1FeatureRail,
  L2SampleRail,
} from "../views/BoardView.js";
import { SampleTooltipContent } from "../views/BoardNodeContent.js";
import { CheckSkipsEvidence } from "../views/CheckEvidence.js";
import { CoordinatorNotice } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { LiveConversationLiveBar, PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { SidebarContent, SidebarView } from "../views/Sidebar.js";
import { buildBoardFilterHud } from "./board-filters.js";
import { buildGraphViewModel } from "./board-graph.js";
import { localizeBoardDisabledReason } from "./board-m8.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildHudViewModel,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2GroupTestsViewModel,
  buildL2RailViewModel,
  buildTrunkNodeViewModel,
  createBoardSceneM8State,
  deriveL2VerifyControl,
  describeL2Verification,
  resolveSampleMetadata,
} from "./board-scene.js";
import {
  buildCheckHealthView,
  buildDecisionSummary,
  buildProjectProblems,
  buildProjectUnlinkedTestsView,
} from "./board-truth.js";
import {
  describeCoordinatorActivity,
  formatCoordinatorLiveBarText,
  isCoordinatorActivityInLiveBar,
} from "./m8-coordinator.js";
import {
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
} from "./m8-legibility.js";
import { groupWorkItemsForSidebar, summarizeNeedsYou } from "./m8-tasks.js";
import { localizeServerMessage } from "./server-messages.js";
import { tabTitle, totalWaiting, waitingCount } from "./waiting.js";

afterEach(() => setUiLocale("en"));

const LOCALES: readonly UiLocale[] = ["en", "zh"];

const plainText = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

function makeUnboundTests(count: number, file = "url_test.go") {
  return Array.from({ length: count }, (_, idx) => ({
    file,
    name: `TestUnlinked_${idx + 1}`,
  }));
}

function makeBoardScene(options: {
  hudTests?: TestCounts;
  runCounts?: TestCounts;
  unlinkedCount?: number;
  resultCount: number;
  featureUnboundCount?: number;
  looseUnboundCount?: number;
  mergedFeatures?: number;
  mergedTasks?: number;
  withoutTest?: number;
}): BoardScene {
  const {
    hudTests,
    runCounts,
    unlinkedCount,
    resultCount,
    featureUnboundCount = 0,
    looseUnboundCount = 0,
    mergedFeatures = 4,
    mergedTasks = 6,
    withoutTest = 0,
  } = options;

  const featureUnbound = makeUnboundTests(featureUnboundCount, "main_test.go");
  const looseUnbound = makeUnboundTests(looseUnboundCount, "url_test.go");
  const allUnbound = [...featureUnbound, ...looseUnbound];
  const head = "0f741ee".padEnd(40, "a");

  const features: BoardViewData["features"] = Array.from({ length: mergedFeatures }, (_, idx) => ({
    id: `f-${idx + 1}`,
    title: `Feature ${idx + 1}`,
    shortName: `Feat ${idx + 1}`,
    branchId: "core",
    place: idx,
    paths: ["main.go"],
    behaviours: [],
    samples: [
      {
        id: `s-${idx + 1}`,
        text: `Sample ${idx + 1}`,
        layer: "intent",
        place: 0,
        status: idx < withoutTest ? "untested" : "passed_unfalsified",
        reasons: idx < withoutTest ? ["no_test_bound"] : [],
        ...(idx === 0 && hudTests ? { tests: hudTests } : {}),
      },
    ],
    status: idx < withoutTest ? "untested" : "passed_unfalsified",
    changedSinceSeen: false,
    active: false,
    scope: { state: "complete", candidateSha: head },
    ...(idx === 0 && featureUnbound.length ? { unboundTests: featureUnbound } : {}),
  }));

  const workItems: WorkItem[] = Array.from({ length: mergedTasks }, (_, idx) => ({
    id: `task-${idx + 1}`,
    projectId: "gron",
    number: idx + 1,
    title: `Task ${idx + 1}`,
    brief: `Task ${idx + 1}`,
    profileId: "default:codex",
    state: "landed",
    createdAt: `2027-01-02T03:0${idx}:00.000Z`,
    updatedAt: `2027-01-02T04:0${idx}:00.000Z`,
    landedAt: `2027-01-02T04:0${idx}:00.000Z`,
    branch: `ygg/task-${idx + 1}`,
    targetBranch: "main",
    featureIds: idx < mergedFeatures ? [`f-${idx + 1}`] : [],
    dependsOn: [],
    overlappingWorkItemIds: [],
    candidateSha: head,
    baseSha: "b".repeat(40),
    tipSha: head,
    targetSha: "b".repeat(40),
    diffStat: "1 file changed",
    checks: {
      outcome: "passed",
      candidateSha: head,
      command: "go test ./...",
      cwd: ".",
      timeoutSec: 60,
      exitCode: 0,
      finishedAt: `2027-01-02T04:0${idx}:00.000Z`,
    },
  }));

  const tasksMap = new Map(
    workItems.map(item => [
      item.id,
      {
        touchedFeatureIds: item.featureIds,
        mergedFeatureIds: item.featureIds,
      },
    ]),
  );

  const view: BoardViewData = {
    head,
    boardRev: 1,
    hasTestCommand: true,
    trunk: "gron makes JSON greppable",
    language: "zh",
    branches: [{ id: "core", name: "Core" }],
    features,
    relations: [],
    unlinked: { files: [], commits: [] },
    coverageGap: { count: 0, paths: [] },
    sinceLastSeen: null,
    lastRun: {
      id: "run-1",
      commit: head,
      startedAt: "2027-01-02T04:04:00.000Z",
      exitCode: 0,
      resultCount,
      ...(runCounts ? { counts: runCounts } : {}),
      ...(unlinkedCount !== undefined ? { unlinkedCount } : {}),
    },
    ...(hudTests ? { tests: { all: hudTests, branches: { core: hudTests } } } : {}),
    ...(allUnbound.length ? { unboundTests: allUnbound } : {}),
  };

  return compileBoardScene(view, {
    hasTestCommand: true,
    m8: {
      revision: 1,
      workItems,
      cards: [],
      tasks: tasksMap,
      includeWorkStatus: true,
      finishedFeatureIds: features.map(f => f.id),
    },
  });
}

describe("runs-the-tests 3.2 & 3.4: Board run numbers from server lastRun.counts and lastRun.unlinkedCount", () => {
  for (const locale of LOCALES) {
    test(`uses lastRun.counts and lastRun.unlinkedCount for one total (250 passed, 27 not linked, no 250 results) (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      // 250 passing tests in the run, 223 linked to features, 27 not linked (16 in feature paths + 11 loose).
      const scene = makeBoardScene({
        hudTests: { passed: 223, failed: 0, skipped: 0 },
        runCounts: { passed: 250, failed: 0, skipped: 0 },
        unlinkedCount: 27,
        resultCount: 250,
        featureUnboundCount: 16,
        looseUnboundCount: 11,
        mergedFeatures: 4,
        mergedTasks: 6,
      });

      const hud = buildHudViewModel(scene, "all", { timeZone: "UTC" });
      expect(hud.tally).toBe(
        locale === "zh" ? "250 项通过 · 27 项未绑定" : "250 passed · 27 not linked",
      );
      expect(hud.lastRun?.text).not.toContain("250 results");
      expect(hud.lastRun?.text).not.toContain("250 条结果");
      expect(hud.tally).not.toContain("223");

      const l0 = buildL0RailViewModel(scene, { timeZone: "UTC" });
      expect(l0.lastRunLine).not.toContain("250 results");
      expect(l0.lastRunLine).not.toContain("250 条结果");

      // Server's unlinkedCount drives the L0 unlinked summary.
      const unboundView = buildProjectUnlinkedTestsView(scene, locale)!;
      expect(unboundView.tests).toHaveLength(27);
      expect(unboundView.summary).toBe(
        locale === "zh" ? "27 项测试未绑定到功能" : "27 tests not linked to a feature",
      );

      // Merged features (4) vs merged Tasks (6) stay visually and textually distinct.
      const stub = createM8StubRuntime();
      const boardHtml = renderToStaticMarkup(
        <BoardView
          api={stub.api}
          project={{
            id: "gron",
            name: "gron",
            path: "/w/gron",
            addedAt: "2027-01-02T03:00:00.000Z",
          }}
          view="tree"
          onSetView={() => {}}
          lastSeq={0}
          profiles={[]}
          agents={[]}
          sessions={[]}
          boardSignal={null}
          modalOpen={false}
          onOpenAddProject={() => {}}
          onAskAgent={() => {}}
          onJumpToSession={() => {}}
          cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(scene, 1) }}
        />,
      );
      expect(boardHtml).toContain('data-board-filter-unit="features"');
      expect(boardHtml).toContain(strings.boardFilters.featuresPrefix);
      expect(boardHtml).toContain(
        `title="${strings.boardFilters.featurePillTitle(strings.boardFilters.merged, 4)}"`,
      );
      expect(boardHtml).toContain(strings.boardTruth.tasksMerged(6));
      expect(boardHtml).toContain(unboundView.summary);
      expect(boardHtml).toContain(hud.tally!);
      expect(boardHtml).not.toContain("250 results");
      expect(boardHtml).not.toContain("250 条结果");
      if (locale === "zh") {
        expect(strings.boardTruth.tasksMerged(6)).toBe("6 个任务已合并");
      } else {
        expect(strings.boardTruth.tasksMerged(6)).toBe("6 Tasks merged");
      }
    });

    test(`562-result run (531 passed, 31 skipped, 17 not linked) adds up without missing 17 (${locale})`, () => {
      setUiLocale(locale);
      // 514 passed + 31 skipped linked (545) + 17 passed not linked = 562 whole-run results.
      const scene = makeBoardScene({
        hudTests: { passed: 514, failed: 0, skipped: 31 },
        runCounts: { passed: 531, failed: 0, skipped: 31 },
        unlinkedCount: 17,
        resultCount: 562,
        looseUnboundCount: 15,
      });

      const hud = buildHudViewModel(scene, "all", { timeZone: "UTC" });
      expect(hud.tally).toBe(
        locale === "zh"
          ? "531 项通过 · 31 项跳过 · 17 项未绑定"
          : "531 passed · 31 skipped · 17 not linked",
      );
      expect(hud.lastRun?.text).not.toContain("562 results");
      expect(hud.lastRun?.text).not.toContain("562 条结果");
      expect(hud.tally).not.toContain("514");

      // Even when 2 of the 17 unlinked results were unlocated (only 15 in unboundTests), L0 uses 17.
      const unlinked = buildProjectUnlinkedTestsView(scene, locale)!;
      expect(unlinked.summary).toBe(
        locale === "zh" ? "17 项测试未绑定到功能" : "17 tests not linked to a feature",
      );
    });

    test(`without lastRun.counts / lastRun.unlinkedCount, leaves out the not-linked part and partial linked totals (${locale})`, () => {
      setUiLocale(locale);
      const scene = makeBoardScene({
        hudTests: { passed: 223, failed: 0, skipped: 0 },
        resultCount: 250,
        featureUnboundCount: 16,
        looseUnboundCount: 11,
      });

      const hud = buildHudViewModel(scene, "all", { timeZone: "UTC" });
      expect(hud.tally).toBeNull();
      expect(hud.lastRun?.text).toContain(locale === "zh" ? "250 条结果" : "250 results");
      expect(hud.lastRun?.text).not.toContain("223");
      expect(buildProjectUnlinkedTestsView(scene, locale)).toBeNull();

      // If a sample lacks a test, only the sample warning stays in tally.
      const sceneWithGap = makeBoardScene({
        hudTests: { passed: 223, failed: 0, skipped: 0 },
        resultCount: 250,
        looseUnboundCount: 27,
        withoutTest: 1,
      });
      const gapHud = buildHudViewModel(sceneWithGap, "all", { timeZone: "UTC" });
      expect(gapHud.tally).toBe(locale === "zh" ? "1 项没有测试" : "1 without a test");
      expect(gapHud.tally).not.toContain("223");
      expect(gapHud.lastRun?.text).toContain(locale === "zh" ? "250 条结果" : "250 results");
    });
  }
});

describe("runs-the-tests 3.2: one count of what waits for the person across tray, sidebar, bar, rail, and project list", () => {
  const project: Project = {
    id: "gron",
    name: "gron",
    path: "/w/gron",
    addedAt: "2027-01-02T03:00:00.000Z",
    waiting: { approvals: 0, questions: 1, ready: 0 },
  };

  const interruptedTask: WorkItem = {
    id: "task-6",
    projectId: "gron",
    number: 6,
    title: "Support YAML input",
    brief: "Support YAML input",
    profileId: "default:codex",
    state: "interrupted",
    detail: "Offline check could not download module",
    createdAt: "2027-01-02T03:45:00.000Z",
    updatedAt: "2027-01-02T03:58:00.000Z",
    branch: "ygg/task-6",
    targetBranch: "main",
    featureIds: [],
    dependsOn: [],
    overlappingWorkItemIds: [],
  };

  const coordinatorQuestion: PendingDecisionEntry = {
    id: "q-vendor",
    projectId: "gron",
    seq: 42,
    createdAt: "2027-01-02T03:58:00.000Z",
    kind: "card",
    card: {
      kind: "question",
      sessionId: "coord-1",
      text: "Vendor gopkg.in/yaml.v3 so offline checks pass?",
      resolution: null,
    },
  };

  for (const locale of LOCALES) {
    test(`trial s scenario (#6 interrupted + 1 coordinator question) shows 2 in tray, sidebar, bar, collapsed rail, and project list (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const workItems = [interruptedTask];
      const pendingDecisions = [coordinatorQuestion];

      const summary = summarizeNeedsYou(workItems, pendingDecisions);
      const groups = groupWorkItemsForSidebar(workItems, pendingDecisions);
      const tray = buildDecisionsTrayViewModel({ pendingDecisions, workItems, strings });
      const liveBar = buildLiveBarViewModel({
        coordinator: null,
        workItems,
        pendingDecisions,
        strings,
      });

      expect(summary.count).toBe(2);
      expect(summary.tasks).toHaveLength(1);
      expect(summary.tasksWithoutCard).toHaveLength(1);
      expect(summary.decisions).toHaveLength(1);
      expect(summary.extraDecisions).toHaveLength(1);

      // All five surfaces agree on 2.
      expect(tray.totalCount).toBe(2);
      expect(tray.remainingCount).toBe(1);
      expect(groups.attentionCount).toBe(2);
      expect(liveBar.needsYouCount).toBe(2);
      const projectBadgeCount = groups.attentionCount + groups.readyCount;
      expect(projectBadgeCount).toBe(2);

      // Collapsed tray shows primary card + "+1 more · Show all (2)" and heading "2 needs you" / "2 项需要你".
      const collapsedTrayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={tray}
          disconnected={false}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
        />,
      );
      expect(collapsedTrayHtml).toContain(strings.legibility.decisionsTray.heading(2));
      expect(collapsedTrayHtml).toContain(strings.legibility.decisionsTray.showAll(2));
      expect(collapsedTrayHtml).toContain('data-tray-decision="q-vendor"');
      expect(collapsedTrayHtml).not.toContain('data-tray-task="task-6"');

      // Expanded tray reveals the interrupted Task row too so heading count === rendered items.
      const expandedTrayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={tray}
          disconnected={false}
          initialShowAll={true}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
        />,
      );
      expect(expandedTrayHtml).toContain('data-tray-decision="q-vendor"');
      expect(expandedTrayHtml).toContain('data-tray-task="task-6"');
      expect(plainText(expandedTrayHtml)).toContain("Support YAML input");

      // Sidebar (expanded) and collapsed icon rail + project list all show 2.
      const sidebarHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[project]}
          selectedProjectId="gron"
          selectedProjectWaitingCount={projectBadgeCount}
          taskGroups={groups}
          selectedTaskId={null}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onOpenSettings={() => {}}
          onCollapse={() => {}}
          connectionStatus="Connected"
          isDemoMode={false}
        />,
      );
      expect(sidebarHtml).toContain(
        `<span>${strings.sidebar.groups.needs_you}</span><span class="m8-sidebar-count">2</span>`,
      );
      expect(sidebarHtml).toContain('data-project-waiting="2"');

      const railHtml = renderToStaticMarkup(
        <SidebarView
          projects={[project]}
          selectedProjectId="gron"
          selectedProjectWaitingCount={projectBadgeCount}
          taskGroups={groups}
          selectedTaskId={null}
          sidebarMode="rail"
          canToggleExpandInPlace={false}
          onToggleExpandInPlace={() => {}}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onOpenSettings={() => {}}
          connectionStatus="Connected"
          isDemoMode={false}
          drawerOpen={false}
          onSetDrawerOpen={() => {}}
        />,
      );
      expect(railHtml).toContain(`title="${strings.sidebar.groups.needs_you} (2)"`);
      expect(railHtml).toContain(`aria-label="gron · ${strings.waiting.project(2)}"`);

      // Live bar shows the same 2.
      expect(liveBar.countsText).toBe(strings.legibility.liveCounts.needsYou(2));
    });

    test(`only a failed/interrupted Task without a card shows 1 in the tray and everywhere else (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const tray = buildDecisionsTrayViewModel({
        pendingDecisions: [],
        workItems: [interruptedTask],
        strings,
      });
      expect(tray.totalCount).toBe(1);
      expect(tray.primary).toBeNull();
      expect(tray.tasks).toHaveLength(1);
      expect(tray.remainingCount).toBe(0);

      const html = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={tray}
          disconnected={false}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
        />,
      );
      expect(html).toContain(strings.legibility.decisionsTray.heading(1));
      expect(html).toContain('data-tray-task="task-6"');
    });
  }

  test("summarizeNeedsYou keeps exact parity even when a waiting Task has two open cards", () => {
    const waitingTask: WorkItem = {
      ...interruptedTask,
      id: "task-wait",
      number: 7,
      state: "waiting",
      wait: {
        reason: "approval",
        detail: "Waiting for approval",
        owner: { kind: "user" },
        since: "2027-01-02T03:58:00.000Z",
        nextCheckAt: "2027-01-02T03:59:00.000Z",
      },
    };
    const cardA: PendingDecisionEntry = {
      ...coordinatorQuestion,
      id: "c-a",
      seq: 10,
      card: { ...coordinatorQuestion.card, workItemId: "task-wait" },
    };
    const cardB: PendingDecisionEntry = {
      ...coordinatorQuestion,
      id: "c-b",
      seq: 11,
      card: { ...coordinatorQuestion.card, workItemId: "task-wait" },
    };
    const summary = summarizeNeedsYou([waitingTask, interruptedTask], [cardA, cardB]);
    expect(summary.count).toBe(3);
    expect(summary.tasks.length + summary.extraDecisions.length).toBe(summary.count);
    expect(summary.decisions.length + summary.tasksWithoutCard.length).toBe(summary.count);
  });
});

describe("runs-the-tests 3.1 (second half): Board rail does not repeat coordinator activity shown in the bar", () => {
  const draftingConversation: ProjectConversation = {
    projectId: "empty-repo",
    coordinator: {
      profileId: "default:claude",
      model: "claude-opus-4-6",
      sessionId: "coord-draft",
      status: "running",
      activeTurnId: "turn-draft-1",
      activity: { kind: "thinking", turnStartedAt: "2027-01-02T04:00:00.000Z" },
    },
  };

  for (const locale of LOCALES) {
    test(`while drafting the Board, activity and Stop stand in the bar and header pill, not repeated in the rail (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      expect(isCoordinatorActivityInLiveBar(draftingConversation.coordinator)).toBe(true);
      expect(describeCoordinatorActivity(draftingConversation.coordinator, false, locale)).not.toBeNull();

      // Bar above Board composer shows coordinator activity and Stop.
      const barHtml = renderToStaticMarkup(
        <LiveConversationLiveBar
          conversation={draftingConversation}
          coordinatorOnly={true}
          propNowMs={Date.parse("2027-01-02T04:00:15.000Z")}
          onStop={() => {}}
        />,
      );
      expect(barHtml).toContain(strings.coordinatorActivity.thinkingShort);
      expect(barHtml).toContain('data-action="stop-coordinator"');

      // Header pill still shows the coordinator's activity.
      const headerHtml = renderToStaticMarkup(
        <MiddleHeader
          project={{
            id: "empty-repo",
            name: "New Project",
            path: "/w/empty-repo",
            addedAt: "2027-01-02T03:00:00.000Z",
          }}
          coordinator={draftingConversation.coordinator}
          mode="board"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(headerHtml).toContain('data-coordinator-activity="running"');
      expect(headerHtml).toContain(strings.coordinatorActivity.thinking);

      // Rail CoordinatorNotice does NOT repeat it.
      const railNoticeHtml = renderToStaticMarkup(
        <CoordinatorNotice
          conversation={draftingConversation}
          placement="rail"
          onOpenAgentSettings={() => {}}
          focusTarget=".board-rail-title"
          locale={locale}
        />,
      );
      expect(railNoticeHtml).toBe("");

      // Empty Board does not open an empty rail solely for activity already in the bar.
      expect(
        hasEmptyBoardWaitingContent({
          conversation: draftingConversation,
          workItems: [],
          pendingDecisions: [],
        }),
      ).toBe(false);

      // Populated Board L0 rail shows only what needs attention, without repeating coordinator activity.
      const stub = createM8StubRuntime({ draft: "running" });
      const sceneRes = await stub.api.getBoardScene("empty-repo");
      if (sceneRes.status !== "ok") throw new Error("expected drafting board scene");
      const l0Html = renderToStaticMarkup(
        <L0AttentionRail
          rail={buildL0RailViewModel(sceneRes.scene)}
          truth={{
            scene: sceneRes.scene,
            health: null,
            unbound: null,
            activeFact: null,
            showProjectProblems: false,
            onSelectFact: () => {},
            coordinatorNotice: (
              <CoordinatorNotice
                conversation={draftingConversation}
                placement="rail"
                onOpenAgentSettings={() => {}}
                focusTarget=".board-rail-title"
                locale={locale}
              />
            ),
          }}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l0Html).not.toContain("data-coordinator-activity");

      // EmptyBoardWaitingRail with a pending question keeps the question and does not repeat activity.
      const emptyRailHtml = renderToStaticMarkup(
        <EmptyBoardWaitingRail
          workItems={[]}
          pendingDecisions={[
            {
              id: "q-1",
              projectId: "empty-repo",
              seq: 1,
              createdAt: "2027-01-02T04:00:00.000Z",
              kind: "card",
              card: { kind: "question", sessionId: "coord-draft", text: "Continue?", resolution: null },
            },
          ]}
          conversation={draftingConversation}
        />,
      );
      expect(emptyRailHtml).toContain("Continue?");
      expect(emptyRailHtml).not.toContain("data-coordinator-activity");
    });

    test(`when coordinator is starting without an activeTurnId (bar hidden), the rail still says Starting (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const startingWithoutTurn: ProjectConversation = {
        projectId: "records",
        waitingMessageIds: ["m1"],
        coordinator: {
          profileId: "default:claude",
          sessionId: null,
          status: "starting",
        },
      };
      expect(isCoordinatorActivityInLiveBar(startingWithoutTurn.coordinator)).toBe(false);
      const railHtml = renderToStaticMarkup(
        <CoordinatorNotice
          conversation={startingWithoutTurn}
          placement="rail"
          onOpenAgentSettings={() => {}}
          focusTarget=".board-rail-title"
          locale={locale}
        />,
      );
      expect(railHtml).toContain('data-coordinator-activity="starting"');
      expect(railHtml).toContain(strings.coordinatorActivity.starting);
    });
  }
});

describe("runs-the-tests 3.1 (first half): coordinator activity testing: true says tests are running", () => {
  const testingConversation: ProjectConversation = {
    projectId: "gron",
    coordinator: {
      profileId: "default:claude",
      model: "claude-opus-4-6",
      sessionId: "coord-test",
      status: "running",
      activeTurnId: "turn-test-1",
      activity: {
        kind: "tool",
        toolKind: "execute",
        testing: true,
        turnStartedAt: "2027-01-02T04:00:00.000Z",
        lastStep: { kind: "looked", at: "2027-01-02T04:00:05.000Z" },
      },
    },
  };

  for (const locale of LOCALES) {
    test(`activity bar and header pill show running tests with elapsed time instead of generic tool (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const nowMs = Date.parse("2027-01-02T04:00:12.000Z");

      const bar = formatCoordinatorLiveBarText(testingConversation.coordinator, {
        nowMs,
        canStop: true,
        strings,
      });
      const expectedShort = locale === "zh" ? "正在运行测试" : "Running the tests";
      const expectedElapsed = locale === "zh" ? "12 秒" : "12s";
      expect(bar?.text).toContain(expectedShort);
      expect(bar?.text).toContain(expectedElapsed);
      expect(bar?.text).not.toContain(strings.toolKinds.execute);

      // Without elapsed/step details, still says running tests.
      const minimalBar = formatCoordinatorLiveBarText(
        {
          status: "running",
          activity: { kind: "tool", toolKind: "execute", testing: true },
        },
        { nowMs, strings },
      );
      expect(minimalBar?.text).toBe(locale === "zh" ? "正在运行测试…" : "Running the tests…");

      const barHtml = renderToStaticMarkup(
        <LiveConversationLiveBar
          conversation={testingConversation}
          coordinatorOnly={true}
          propNowMs={nowMs}
          onStop={() => {}}
        />,
      );
      expect(barHtml).toContain(expectedShort);
      expect(barHtml).toContain(expectedElapsed);

      const badge = describeCoordinatorActivity(testingConversation.coordinator, false, locale);
      expect(badge?.label).toBe(locale === "zh" ? "正在运行测试…" : "Running the tests…");

      const headerHtml = renderToStaticMarkup(
        <MiddleHeader
          project={{
            id: "gron",
            name: "gron",
            path: "/w/gron",
            addedAt: "2027-01-02T03:00:00.000Z",
          }}
          coordinator={testingConversation.coordinator}
          mode="board"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(headerHtml).toContain(expectedShort);
    });
  }
});

describe("runs-the-tests 3.4: ProjectWaiting.tasks and Go packageFailure", () => {
  test("waitingCount, totalWaiting, and tabTitle include optional ProjectWaiting.tasks", () => {
    expect(waitingCount({ approvals: 0, questions: 1, ready: 0 })).toBe(1);
    expect(waitingCount({ approvals: 0, questions: 1, ready: 0, tasks: 1 })).toBe(2);
    expect(waitingCount({ approvals: 1, questions: 2, ready: 3, tasks: 4 })).toBe(10);

    const projects: Project[] = [
      {
        id: "gron",
        name: "gron",
        path: "/w/gron",
        addedAt: "2027-01-02T03:00:00.000Z",
        waiting: { approvals: 0, questions: 1, ready: 0, tasks: 1 },
      },
      {
        id: "other",
        name: "other",
        path: "/w/other",
        addedAt: "2027-01-02T03:00:00.000Z",
        waiting: { approvals: 0, questions: 0, ready: 1 },
      },
    ];
    expect(totalWaiting(projects)).toBe(3);
    expect(tabTitle(totalWaiting(projects))).toBe("(3) Yggdrasill");
  });

  for (const locale of LOCALES) {
    test(`packageFailure on unlocated results is not worded as a test (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const head = "a".repeat(40);
      const problem = reportProblem("unlocated", locale, [
        {
          name: "github.com/tomnomnom/gron",
          files: [],
          status: "failed",
          failureKind: "error",
          message: "syntax error",
          packageFailure: true,
        },
      ]);
      const view: BoardViewData = {
        head,
        boardRev: 1,
        hasTestCommand: true,
        trunk: "gron",
        language: locale,
        branches: [{ id: "core", name: "Core" }],
        features: [
          {
            id: "f-1",
            title: "Flatten JSON",
            branchId: "core",
            place: 0,
            paths: ["main.go"],
            behaviours: [],
            samples: [],
            status: "untested",
            changedSinceSeen: false,
            active: false,
          },
        ],
        relations: [],
        unlinked: { files: [], commits: [] },
        coverageGap: { count: 0, paths: [] },
        sinceLastSeen: null,
        lastRun: {
          id: "run-pkg",
          commit: head,
          startedAt: "2027-01-02T04:04:00.000Z",
          exitCode: 1,
          resultCount: 1,
          counts: { passed: 0, failed: 1, skipped: 0 },
          unlinkedCount: 1,
          reportProblem: problem,
        },
      };
      const scene = compileBoardScene(view, {
        hasTestCommand: true,
        m8: {
          revision: 1,
          workItems: [],
          cards: [],
          includeWorkStatus: true,
        },
      });
      const health = buildCheckHealthView(scene, locale)!;
      expect(health.title).toBe(strings.boardTruth.reportProblems.packageFailure);
      expect(health.title).not.toBe(strings.boardTruth.reportProblems.unlocated);
      expect(health.detail).toContain("github.com/tomnomnom/gron");

      const badgeHtml = renderToStaticMarkup(<BoardHealthBadge health={health} locale={locale} />);
      expect(badgeHtml).toContain(strings.boardTruth.reportProblems.packageFailure);
      expect(badgeHtml).not.toContain(strings.boardTruth.reportProblems.unlocated);

      const problems = buildProjectProblems(scene, locale);
      expect(problems.map(entry => entry.text)).toContain(
        strings.boardTruth.reportProblems.packageFailure,
      );
      expect(problems.map(entry => entry.text)).not.toContain(
        strings.boardTruth.reportProblems.unlocated,
      );
    });
  }
});

describe("runs-the-tests 3.4: freshly drafted Board with linked tests and no run says 'not run yet', never 'not tested'", () => {
  function makeDraftedNoRunScene(locale: UiLocale): BoardScene {
    const head = "d".repeat(40);
    const features: BoardViewData["features"] = Array.from({ length: 9 }, (_, idx) => ({
      id: `f-${idx + 1}`,
      title: `Feature ${idx + 1}`,
      shortName: `Feat ${idx + 1}`,
      branchId: idx < 5 ? "core" : "io",
      place: idx < 5 ? idx : idx - 5,
      paths: [`f${idx + 1}.go`],
      behaviours: [],
      samples: [
        {
          id: `s-${idx + 1}-linked`,
          text: `Linked sample ${idx + 1}`,
          layer: "intent",
          place: 0,
          test: { file: `f${idx + 1}_test.go`, name: `TestFeature${idx + 1}` },
          status: "untested",
          reasons: ["no_run_yet"],
        },
        ...(idx === 0
          ? [
              {
                id: "s-1-notest",
                text: "Sample without a test",
                layer: "intent" as const,
                place: 1,
                status: "untested" as const,
                reasons: ["no_test_bound"],
              },
            ]
          : []),
      ],
      status: "untested",
      changedSinceSeen: false,
      active: false,
    }));

    const view: BoardViewData = {
      head,
      boardRev: 1,
      hasTestCommand: true,
      trunk: "Drafted project",
      language: locale,
      branches: [
        { id: "core", name: "Core" },
        { id: "io", name: "IO" },
      ],
      features,
      relations: [
        {
          featureId: "f-2",
          reliesOn: "f-1",
          text: "Feature 2 uses Feature 1.",
          evidence: [],
          verified: true,
        },
      ],
      unlinked: { files: [], commits: [] },
      coverageGap: { count: 0, paths: [] },
      sinceLastSeen: null,
    };

    return compileBoardScene(view, {
      hasTestCommand: true,
      m8: {
        revision: 1,
        workItems: [],
        cards: [],
        includeWorkStatus: true,
      },
    });
  }

  for (const locale of LOCALES) {
    test(`freshly drafted Board says not run yet everywhere and keeps 'no test' for unbound sample (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const scene = makeDraftedNoRunScene(locale);
      const forbidden = locale === "zh" ? ["没测", "未测", "未测试"] : ["untested", "not tested"];
      const expectedNotRunYet = locale === "zh" ? "还没运行" : "not run yet";
      const expectedNoTest = locale === "zh" ? "没有测试" : "no test";

      const assertNoUntestedWord = (surface: string, text: string) => {
        const lower = text.toLowerCase();
        for (const word of forbidden) {
          expect(lower.includes(word), `${surface} contained "${word}": ${text}`).toBe(false);
        }
      };

      // Trunk, branches, features, and samples on the Tree map
      const trunk = buildTrunkNodeViewModel(scene, "all", "gron");
      expect(trunk.ariaLabel.toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("trunk.ariaLabel", trunk.ariaLabel);

      const branches = buildBranchNodeViewModels(scene, "all");
      for (const branch of branches) {
        expect(branch.statusLine.toLowerCase()).toContain(expectedNotRunYet);
        expect(branch.ariaLabel.toLowerCase()).toContain(expectedNotRunYet);
        assertNoUntestedWord(`branch(${branch.branchId}).statusLine`, branch.statusLine);
        assertNoUntestedWord(`branch(${branch.branchId}).ariaLabel`, branch.ariaLabel);
      }

      const features = buildFeatureNodeViewModels(scene, "all");
      for (const feature of features) {
        expect(feature.ariaLabel.toLowerCase()).toContain(expectedNotRunYet);
        expect(feature.nodeMarks.evidenceMark.label.toLowerCase()).toContain(expectedNotRunYet);
        assertNoUntestedWord(`feature(${feature.featureId}).ariaLabel`, feature.ariaLabel);
        assertNoUntestedWord(
          `feature(${feature.featureId}).evidenceMark`,
          feature.nodeMarks.evidenceMark.label,
        );
      }

      // Sample metadata & tooltip: linked sample -> not run yet; sample without test -> no test
      const linkedMeta = resolveSampleMetadata(scene, "f-1", "s-1-linked", locale)!;
      expect(linkedMeta.ariaLabel.toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("linkedSample.ariaLabel", linkedMeta.ariaLabel);
      const linkedTooltipHtml = renderToStaticMarkup(
        <SampleTooltipContent meta={linkedMeta} locale={locale} />,
      );
      expect(plainText(linkedTooltipHtml).toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("linkedSample.tooltip", plainText(linkedTooltipHtml));

      const noTestMeta = resolveSampleMetadata(scene, "f-1", "s-1-notest", locale)!;
      expect(noTestMeta.ariaLabel.toLowerCase()).toContain(expectedNoTest);
      expect(noTestMeta.ariaLabel.toLowerCase()).not.toContain(expectedNotRunYet);
      assertNoUntestedWord("noTestSample.ariaLabel", noTestMeta.ariaLabel);
      const noTestTooltipHtml = renderToStaticMarkup(
        <SampleTooltipContent meta={noTestMeta} locale={locale} />,
      );
      expect(plainText(noTestTooltipHtml).toLowerCase()).toContain(expectedNoTest);
      assertNoUntestedWord("noTestSample.tooltip", plainText(noTestTooltipHtml));

      // Graph view nodes
      const graphVm = buildGraphViewModel(scene, { level: "L0" }, "all");
      for (const node of graphVm.nodes) {
        expect(node.nodeMarks.evidenceMark.label.toLowerCase()).toContain(expectedNotRunYet);
        assertNoUntestedWord(`graphNode(${node.featureId})`, node.nodeMarks.evidenceMark.label);
      }
      const graphHtml = renderToStaticMarkup(
        <BoardGraph
          scene={scene}
          nav={{ level: "L0" }}
          lens="all"
          viewport={{ containerWidthPx: 1200, mapClientWidthPx: 900 }}
          paneRef={{ current: null }}
          projectName="gron"
          mutationBusy={false}
          onDispatchIntent={() => {}}
        />,
      );
      assertNoUntestedWord("BoardGraph", plainText(graphHtml));

      // HUD counts & More filters & L0 decision summary
      const hud = buildHudViewModel(scene, "all");
      const untestedCount = hud.counts.find(c => c.key === "untested")!;
      expect(untestedCount.label.toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("hud.counts.untested", untestedCount.label);

      const filterHud = buildBoardFilterHud(scene, "untested_fact", strings);
      const moreUntested = filterHud.moreFilters.find(f => f.key === "untested")!;
      expect(moreUntested.label.toLowerCase()).toContain(expectedNotRunYet);
      expect(filterHud.activeMoreFilter?.label.toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("moreFilters.untested", moreUntested.label);

      const decisionSummary = buildDecisionSummary(scene, locale)!;
      const untestedFact = decisionSummary.facts.find(f => f.key === "untested")!;
      expect(untestedFact.text.toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("decisionSummary.untested", untestedFact.text);

      // L0, Branch, L1, L2 rails
      const l0Html = renderToStaticMarkup(
        <L0AttentionRail
          rail={buildL0RailViewModel(scene)}
          truth={{
            scene,
            health: null,
            unbound: null,
            activeFact: null,
            showProjectProblems: false,
            onSelectFact: () => {},
          }}
          onDispatchIntent={() => {}}
        />,
      );
      expect(plainText(l0Html).toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("L0AttentionRail", plainText(l0Html));

      const branchRail = buildBranchRailViewModel(scene, "core")!;
      const branchHtml = renderToStaticMarkup(
        <BranchRail rail={branchRail} onDispatchIntent={() => {}} />,
      );
      expect(plainText(branchHtml).toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("BranchRail", plainText(branchHtml));
      for (const titleMatch of branchHtml.matchAll(/title="([^"]*)"/g)) {
        assertNoUntestedWord("BranchRail[title]", titleMatch[1]!);
      }

      const l1Rail = buildL1RailViewModel(scene, "f-1")!;
      const l1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={l1Rail}
          mutationBusy={false}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      expect(plainText(l1Html).toLowerCase()).toContain(expectedNotRunYet);
      expect(plainText(l1Html).toLowerCase()).toContain(expectedNoTest);
      assertNoUntestedWord("L1FeatureRail", plainText(l1Html));
      for (const titleMatch of l1Html.matchAll(/title="([^"]*)"/g)) {
        assertNoUntestedWord("L1FeatureRail[title]", titleMatch[1]!);
      }

      // L2 rail: linked sample says not run yet; sample without a test says no test
      const linkedSampleScene: BoardSampleScene = {
        version: 1,
        featureId: "f-1",
        id: "s-1-linked",
        text: "Linked sample 1",
        layer: { code: "intent", text: null },
        status: { code: "untested", text: locale === "zh" ? "没测" : "untested" },
        reasons: [{ code: "no_run_yet", text: strings.board.reasons.no_run_yet }],
        boundBy: "Binding author unknown.",
        failureMessage: null,
        source: { code: "not_found", text: strings.board.l2.sourceNotFound },
        history: [],
        intents: [],
      };
      const l2LinkedHtml = renderToStaticMarkup(
        <L2SampleRail rail={buildL2RailViewModel(linkedSampleScene, scene)} onDispatchIntent={() => {}} />,
      );
      expect(plainText(l2LinkedHtml).toLowerCase()).toContain(expectedNotRunYet);
      assertNoUntestedWord("L2SampleRail(linked)", plainText(l2LinkedHtml));

      const noTestSampleScene: BoardSampleScene = {
        ...linkedSampleScene,
        id: "s-1-notest",
        text: "Sample without a test",
        reasons: [{ code: "no_test_bound", text: strings.board.reasons.no_test_bound }],
        boundBy: null,
      };
      const l2NoTestHtml = renderToStaticMarkup(
        <L2SampleRail rail={buildL2RailViewModel(noTestSampleScene, scene)} onDispatchIntent={() => {}} />,
      );
      expect(plainText(l2NoTestHtml).toLowerCase()).toContain(expectedNoTest);
      assertNoUntestedWord("L2SampleRail(noTest)", plainText(l2NoTestHtml));
    });

    test(`once a run is recorded, untested rules hold (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const scene = makeBoardScene({
        hudTests: { passed: 10, failed: 0, skipped: 0 },
        runCounts: { passed: 10, failed: 0, skipped: 0 },
        unlinkedCount: 0,
        resultCount: 10,
        withoutTest: 1,
      });
      const filterHud = buildBoardFilterHud(scene, null, strings);
      expect(filterHud.moreFilters.find(f => f.key === "untested")?.label).toBe(
        strings.boardFilters.untested,
      );
      const feature = buildFeatureNodeViewModels(scene, "all").find(f => f.featureId === "f-1")!;
      expect(feature.nodeMarks.evidenceMark.label).toBe(strings.boardStatus.untested);
    });
  }
});

describe("runs-the-tests 3.4: trial wording fixes and skipped test reason", () => {
  for (const locale of LOCALES) {
    test(`never shows raw server text for running Board tests or verification (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      for (const raw of [
        "Board tests are already running",
        "Board tests are already running.",
      ]) {
        const disabled = localizeBoardDisabledReason(raw, locale)!;
        const serverMsg = localizeServerMessage(raw, locale);
        expect(disabled).toBe(strings.board.disabledReasons.testsRunning);
        expect(serverMsg).toBe(strings.board.disabledReasons.testsRunning);
        expect(disabled).not.toContain("Board tests are already running");
        expect(serverMsg).not.toContain("Board tests are already running");
      }
      for (const raw of [
        "Board verification is already running",
        "Board verification is already running.",
      ]) {
        const disabled = localizeBoardDisabledReason(raw, locale)!;
        const serverMsg = localizeServerMessage(raw, locale);
        expect(disabled).toBe(strings.board.disabledReasons.verifyRunning);
        expect(serverMsg).toBe(strings.board.disabledReasons.verifyRunning);
        expect(disabled).not.toContain("Board verification is already running");
        expect(serverMsg).not.toContain("Board verification is already running");
      }

      const busySample: BoardSampleScene = {
        version: 1,
        featureId: "f-1",
        id: "s-1",
        text: "Exact match",
        layer: { code: "intent", text: null },
        status: { code: "passed_unfalsified", text: "passed" },
        reasons: [],
        boundBy: null,
        failureMessage: null,
        source: { code: "not_found", text: "Source not found." },
        history: [],
        intents: [],
        verifyIntent: {
          code: "verify_sample",
          params: { featureId: "f-1", sampleId: "s-1" },
          enabled: false,
          disabledReason: "Board tests are already running",
        },
      };
      const l2Html = renderToStaticMarkup(
        <L2SampleRail
          rail={buildL2RailViewModel(busySample, null, undefined, {
            verifyError: "Board tests are already running.",
          })}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l2Html).toContain(strings.board.disabledReasons.testsRunning);
      expect(l2Html).not.toContain("Board tests are already running");
    });

    test(`hides 'Binding author unknown.' / '绑定者未知。' and internal group-no-proof message & Verify action (${locale})`, () => {
      setUiLocale(locale);
      const groupSample: BoardSampleScene = {
        version: 1,
        featureId: "f-1",
        id: "s-group",
        text: "Covers parser suite",
        layer: { code: "intent", text: null },
        status: { code: "passed_unfalsified", text: "passed" },
        reasons: [],
        covers: { file: "parser_test.go" },
        tests: { passed: 12, failed: 0, skipped: 0 },
        boundBy: locale === "zh" ? "绑定者未知。" : "Binding author unknown.",
        failureMessage: null,
        verification: {
          state: "unfalsified",
          source: "acceptance",
          reason: "A group of tests gets no independent proof",
        },
        verifyIntent: {
          code: "verify_sample",
          params: { featureId: "f-1", sampleId: "s-group" },
          enabled: false,
          disabledReason: "A group of tests gets no independent proof",
        },
        source: { code: "not_found", text: "This sample stands for a group of tests." },
        history: [],
        intents: [],
      };

      expect(deriveL2VerifyControl(groupSample)).toBeNull();
      expect(describeL2Verification(groupSample.verification)?.detail).toBeNull();

      const l2 = buildL2RailViewModel(groupSample);
      expect(l2.boundBy).toBeNull();
      expect(l2.verify).toBeNull();

      const html = renderToStaticMarkup(<L2SampleRail rail={l2} onDispatchIntent={() => {}} />);
      expect(html).not.toContain("Binding author unknown.");
      expect(html).not.toContain("绑定者未知");
      expect(html).not.toContain("按组绑定的测试不支持独立验收证明");
      expect(html).not.toContain("A group of tests gets no independent proof");
      expect(html).not.toContain('data-action="verify-sample"');
    });

    test(`shows a skipped test's message on one line, cut with full text in title (${locale})`, () => {
      setUiLocale(locale);
      const longReason =
        "Requires live network access to upstream registry; skipped in offline test sandbox";
      const groupTests = buildL2GroupTestsViewModel({
        items: [
          {
            name: "TestFetch > test_live_url",
            status: "skipped",
            message: `${longReason}\nsecond line`,
          },
          { name: "TestFetch > test_local", status: "passed" },
        ],
        remaining: 0,
      })!;
      const expectedOneLine = `${longReason} second line`;
      expect(groupTests.attention[0]?.message).toBe(expectedOneLine);

      const sample: BoardSampleScene = {
        version: 1,
        featureId: "f-1",
        id: "s-group",
        text: "Fetch tests",
        layer: { code: "intent", text: null },
        status: { code: "passed_unfalsified", text: "passed" },
        reasons: [],
        covers: { file: "fetch_test.go" },
        tests: { passed: 1, failed: 0, skipped: 1 },
        boundBy: null,
        failureMessage: null,
        source: { code: "not_found", text: "This sample stands for a group of tests." },
        history: [],
        intents: [],
      };
      const l2 = { ...buildL2RailViewModel(sample), groupTests };
      const l2Html = renderToStaticMarkup(<L2SampleRail rail={l2} onDispatchIntent={() => {}} />);
      expect(l2Html).toContain('data-group-test-reason="true"');
      expect(l2Html).toContain(`title="${expectedOneLine}"`);
      expect(l2Html).toContain(expectedOneLine);

      // CheckSkipsEvidence also renders optional message on one line with full title.
      const skipsHtml = renderToStaticMarkup(
        <CheckSkipsEvidence
          skips={{
            tests: [
              {
                file: "fetch_test.go",
                name: "TestFetch",
                count: 1,
                change: "newly_skipped",
                message: expectedOneLine,
              } as never,
            ],
            omitted: 0,
            comparison: { state: "compared", targetSha: "a".repeat(40), known: 0, new: 1 },
          }}
          locale={locale}
        />,
      );
      expect(skipsHtml).toContain('data-skip-reason="true"');
      expect(skipsHtml).toContain(`title="${expectedOneLine}"`);

      // CSS enforces single-line ellipsis truncation on both reason elements.
      const boardCss = readFileSync(resolve(import.meta.dir, "../styles.css"), "utf8");
      const m8Css = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
      expect(boardCss).toMatch(/\.board-sample-group-test-reason\s*\{[^}]*text-overflow:\s*ellipsis/s);
      expect(boardCss).toMatch(/\.board-sample-group-test-reason\s*\{[^}]*white-space:\s*nowrap/s);
      expect(m8Css).toMatch(/\.m8-skips-reason-inline\s*\{[^}]*text-overflow:\s*ellipsis/s);
      expect(m8Css).toMatch(/\.m8-skips-reason-inline\s*\{[^}]*white-space:\s*nowrap/s);
    });
  }
});

describe("runs-the-tests 3.3: Chinese UI wording stays clean", () => {
  test("updated Chinese strings use 主 Agent / 合并 and never contain 说", () => {
    const samples = [
      STRINGS_ZH.coordinatorActivity.runningTests,
      STRINGS_ZH.coordinatorActivity.runningTestsShort,
      STRINGS_ZH.board.counts.notRunYet,
      STRINGS_ZH.board.counts.noTest,
      STRINGS_ZH.board.branchNotRunYet(9),
      STRINGS_ZH.board.branchNoTest(1),
      STRINGS_ZH.board.statusSentenceNotRunYet(3, 3),
      STRINGS_ZH.board.statusSentenceNoTest(1, 1),
      STRINGS_ZH.board.tally({ passed: 250, unlinked: 27 }),
      STRINGS_ZH.board.disabledReasons.testsRunning,
      STRINGS_ZH.board.disabledReasons.verifyRunning,
      STRINGS_ZH.board.l2.verifyAlreadyRunning,
      STRINGS_ZH.boardTruth.notRunYet(9),
      STRINGS_ZH.boardTruth.reportProblems.packageFailure,
      STRINGS_ZH.boardTruth.tasksMerged(6),
      STRINGS_ZH.boardTruth.unlinkedCount(27),
      STRINGS_ZH.boardFilters.notRunYet,
      STRINGS_ZH.boardFilters.featuresPrefix,
      STRINGS_ZH.boardFilters.featurePillTitle(STRINGS_ZH.boardFilters.merged, 4),
      STRINGS_ZH.boardStatus.notRunYet,
      STRINGS_ZH.boardStatus.noTest,
      STRINGS_ZH.legibility.decisionsTray.heading(2),
      STRINGS_ZH.board.lastRun({
        commit: "0f741ee",
        startedAtLabel: "1月2日 12:04",
        exitCode: 0,
        resultCount: 250,
        omitResultCount: true,
      }),
    ];
    for (const value of samples) {
      expect(value).not.toContain("说");
    }
    expect(STRINGS_EN.coordinatorActivity.runningTestsShort).toBe("Running the tests");
    expect(STRINGS_ZH.coordinatorActivity.runningTestsShort).toBe("正在运行测试");
    expect(STRINGS_ZH.boardTruth.tasksMerged(6)).toContain("合并");
    expect(STRINGS_ZH.boardTruth.askBind).toContain("主 Agent");
  });
});
