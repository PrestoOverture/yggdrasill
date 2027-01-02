import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileBoardScene,
  type BoardScene,
  type BoardView as BoardViewData,
  type PendingDecisionEntry,
  type Project,
  type ProjectConversation,
  type WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import {
  BoardView,
  EmptyBoardWaitingRail,
  hasEmptyBoardWaitingContent,
  L0AttentionRail,
} from "../views/BoardView.js";
import { CoordinatorNotice } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { LiveConversationLiveBar, PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { SidebarContent, SidebarView } from "../views/Sidebar.js";
import {
  buildHudViewModel,
  buildL0RailViewModel,
  createBoardSceneM8State,
  hasWholeRunTestCounts,
} from "./board-scene.js";
import { buildUnboundTestsView, projectUnboundTests } from "./board-truth.js";
import {
  describeCoordinatorActivity,
  isCoordinatorActivityInLiveBar,
} from "./m8-coordinator.js";
import {
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
} from "./m8-legibility.js";
import { groupWorkItemsForSidebar, summarizeNeedsYou } from "./m8-tasks.js";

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
  hudTests?: { passed: number; failed: number; skipped: number };
  resultCount: number;
  featureUnboundCount?: number;
  looseUnboundCount?: number;
  mergedFeatures?: number;
  mergedTasks?: number;
  withoutTest?: number;
}): BoardScene {
  const {
    hudTests,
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

describe("runs-the-tests 3.2: Board run numbers add up and features vs Tasks stay distinct", () => {
  for (const locale of LOCALES) {
    test(`whole-run counts show one total (250 passed, no 250 results) and all 27 unlinked tests once in L0 (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      // 250 passing tests in the run, 27 not linked to a feature (16 in feature paths + 11 loose).
      const scene = makeBoardScene({
        hudTests: { passed: 250, failed: 0, skipped: 0 },
        resultCount: 250,
        featureUnboundCount: 16,
        looseUnboundCount: 11,
        mergedFeatures: 4,
        mergedTasks: 6,
      });

      expect(hasWholeRunTestCounts(scene.hud)).toBe(true);
      const hud = buildHudViewModel(scene, "all", { timeZone: "UTC" });
      expect(hud.tally).toBe(locale === "zh" ? "250 项通过" : "250 passed");
      expect(hud.lastRun?.text).not.toContain("250 results");
      expect(hud.lastRun?.text).not.toContain("250 条结果");

      const l0 = buildL0RailViewModel(scene, { timeZone: "UTC" });
      expect(l0.lastRunLine).not.toContain("250 results");
      expect(l0.lastRunLine).not.toContain("250 条结果");

      // All 27 unlinked tests appear once at L0 where the person can ask the coordinator to bind them.
      const unlinked = projectUnboundTests(scene);
      expect(unlinked).toHaveLength(27);
      const unboundView = buildUnboundTestsView(unlinked, undefined, locale)!;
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

    test(`partial linked-only hud.tests (223 of 250) is not shown beside 250 results in the header (${locale})`, () => {
      setUiLocale(locale);
      // Matches the current server scene when 223 tests are linked and 27 aren't.
      const scene = makeBoardScene({
        hudTests: { passed: 223, failed: 0, skipped: 0 },
        resultCount: 250,
        featureUnboundCount: 16,
        looseUnboundCount: 11,
      });

      expect(hasWholeRunTestCounts(scene.hud)).toBe(false);
      const hud = buildHudViewModel(scene, "all", { timeZone: "UTC" });
      expect(hud.tally).toBeNull();
      expect(hud.lastRun?.text).toContain(locale === "zh" ? "250 条结果" : "250 results");
      expect(hud.lastRun?.text).not.toContain("223");

      // If a sample lacks a test, only the sample warning stays in tally—never the partial 223.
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

describe("runs-the-tests 3.3: Chinese UI wording stays clean", () => {
  test("updated Chinese strings use 主 Agent / 合并 and never contain 说", () => {
    const samples = [
      STRINGS_ZH.boardTruth.tasksMerged(6),
      STRINGS_ZH.boardTruth.unlinkedCount(27),
      STRINGS_ZH.boardFilters.featuresPrefix,
      STRINGS_ZH.boardFilters.featurePillTitle(STRINGS_ZH.boardFilters.merged, 4),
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
    expect(STRINGS_ZH.boardTruth.tasksMerged(6)).toContain("合并");
    expect(STRINGS_ZH.boardTruth.askBind).toContain("主 Agent");
  });
});
