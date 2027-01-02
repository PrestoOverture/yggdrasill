import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileBoardScene,
  type BoardM8Decision,
  type BoardScene,
  type BoardView as BoardViewData,
  type ConversationCardEntry,
  type ConversationEntry,
  type PendingDecisionEntry,
  type Project,
  type ProjectConversation,
  type WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime, DEMO_SHORT_ANSWER_QUESTION_ID, parseDemoConfig } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { BoardM8DecisionCard } from "../views/BoardM8Cards.js";
import { BoardView, L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { Sidebar } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { buildBoardFilterHud } from "./board-filters.js";
import { createBoardSceneM8State } from "./board-m8.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
  buildHudViewModel,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildTrunkNodeViewModel,
} from "./board-scene.js";
import {
  buildCheckHealthView,
  buildDecisionSummary,
  buildProjectUnlinkedTestsView,
  createCoordinatorRequestStore,
} from "./board-truth.js";
import { buildDecisionsTrayViewModel } from "./m8-legibility.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import { localizeServerMessage } from "./server-messages.js";

afterEach(() => setUiLocale("en"));

const LOCALES: readonly UiLocale[] = ["en", "zh"];

const PROJECT: Project = {
  id: "ufo",
  name: "ufo",
  path: "/tmp/ufo",
  addedAt: "2027-01-02T00:00:00.000Z",
};

const DRAFTING_CONVERSATION: ProjectConversation = {
  projectId: "ufo",
  coordinator: {
    profileId: "default:claude",
    sessionId: "s-coord",
    status: "running",
    activeTurnId: "turn-draft",
  },
  waitingMessageIds: [],
};

const DRAFTING_ENTRIES: ConversationEntry[] = [
  {
    id: "m-draft",
    projectId: "ufo",
    seq: 1,
    createdAt: "2027-01-02T05:00:00.000Z",
    kind: "message",
    message: {
      role: "user",
      text: "Draft the board and bind existing tests.",
      intent: "draft_board",
      anchors: [],
    },
  },
];

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

const noop = () => {};
const noopAsync = async () => {};
const noopLand = async () => ({ status: "accepted" as const });
const NOOP_CARD_CALLBACKS: CardActionCallbacks = {
  onOpenTask: noop,
  onResolveApproval: noopAsync,
  onAnswerQuestion: noopAsync,
  onReassignRoute: noopAsync,
  onLandTask: noopLand,
  onRunHostCheckTask: noopAsync,
  onRebaseRetestTask: noopAsync,
  onCancelTask: noopAsync,
  onDiscardTask: noopAsync,
};

function makeTenFeatureMidDraftScene(locale: UiLocale): BoardScene {
  const head = "f06c800".padEnd(40, "0");
  const view: BoardViewData = {
    head,
    boardRev: 2,
    hasTestCommand: false,
    trunk: "URL utilities",
    language: locale,
    branches: [
      { id: "parse", name: "Parsing" },
      { id: "path", name: "Paths" },
    ],
    features: Array.from({ length: 10 }, (_, idx) => {
      const hasSamples = idx < 3;
      const featureId = `f-${idx + 1}`;
      return {
        id: featureId,
        title: `Feature ${idx + 1}`,
        shortName: `Feat ${idx + 1}`,
        branchId: idx < 3 ? "parse" : "path",
        place: idx < 3 ? idx : idx - 3,
        paths: [`src/f${idx + 1}.ts`],
        behaviours: hasSamples ? [{ id: `b-${idx + 1}`, text: "Parses input", layer: "inference" }] : [],
        samples: hasSamples
          ? [
              {
                id: `s-${idx + 1}`,
                text: `Sample ${idx + 1}`,
                layer: "inference",
                status: "untested",
                reasons: ["no_run_yet"],
                test: { file: "test/parse.test.ts", name: `parses ${idx + 1}` },
              },
            ]
          : [],
        unboundTests: hasSamples ? [{ file: "test/parse.test.ts", name: `extra test ${idx + 1}` }] : undefined,
        status: "untested",
        changedSinceSeen: false,
        active: false,
      };
    }),
    relations: [],
    unlinked: { files: [], commits: [] },
    unboundTests: [{ file: "test/extra.test.ts", name: "extra project test" }],
    coverageGap: { count: 0, paths: [] },
    sinceLastSeen: null,
  };
  return compileBoardScene(view, {
    hasTestCommand: false,
    m8: {
      revision: 1,
      workItems: [],
      cards: [],
      includeWorkStatus: true,
    },
  });
}

describe("fresh-clone web (SC 5)", () => {
  test.each(LOCALES)("5.1 failed run reason stands once in the rail over several lines, not 'check run failed' twice (%s)", locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const reason = [
      "ERR_PNPM_BAD_PM_VERSION This project is configured to use v10.33.2 of pnpm.",
      "Your current pnpm is v9.0.0.",
    ].join("\n");

    const head = "f06c800".padEnd(40, "0");
    const view: BoardViewData = {
      head,
      boardRev: 1,
      hasTestCommand: true,
      trunk: "URL utilities",
      language: locale,
      branches: [{ id: "parse", name: "Parsing" }],
      features: [
        {
          id: "f-1",
          title: "Parse URL",
          branchId: "parse",
          place: 0,
          paths: ["src/parse.ts"],
          behaviours: [],
          samples: [
            {
              id: "s-1",
              text: "Parses host",
              layer: "inference",
              status: "untested",
              reasons: ["no_run_yet"],
              test: { file: "test/parse.test.ts", name: "parses host" },
            },
          ],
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
        id: "run-pnpm",
        commit: head,
        startedAt: "2027-01-02T08:58:00.000Z",
        exitCode: 1,
        resultCount: 0,
        runnerError: true,
        error: reason,
      },
    };
    const scene = compileBoardScene(view, {
      hasTestCommand: true,
      m8: { revision: 1, workItems: [], cards: [], includeWorkStatus: true },
    });

    const health = buildCheckHealthView(scene, locale)!;
    expect(health.state).toBe("runner_error");
    expect(health.title).toBe(strings.boardTruth.runnerError);
    expect(health.detail).toBe(reason);
    expect(health.message).toContain("ERR_PNPM_BAD_PM_VERSION");
    expect(health.message).toContain("v9.0.0");

    const l0 = buildL0RailViewModel(scene, { timeZone: "UTC" });
    expect(l0.lastRunLine).not.toContain("ERR_PNPM_BAD_PM_VERSION");

    const store = createCoordinatorRequestStore(async () => {});
    const railHtml = renderToStaticMarkup(
      <L0AttentionRail
        rail={l0}
        truth={{
          scene,
          health,
          unbound: null,
          activeFact: null,
          showProjectProblems: false,
          onSelectFact: noop,
          ask: { store, projectId: PROJECT.id, onOpenAgentSettings: noop },
        }}
        onDispatchIntent={noop}
      />,
    );
    const visibleRailText = railHtml.replace(/<[^>]+>/g, "\n");
    expect(countOccurrences(visibleRailText, "ERR_PNPM_BAD_PM_VERSION")).toBe(1);
    expect(countOccurrences(visibleRailText, "Your current pnpm is v9.0.0.")).toBe(1);
    expect(visibleRailText).toContain(reason);
    expect(countOccurrences(visibleRailText, strings.boardTruth.runnerError)).toBe(1);
    expect(visibleRailText).toContain(strings.boardTruth.askFix);
    expect(health.requestKey).not.toContain("\n");

    // Without lastRun.error, generic runner_error text does not repeat the title.
    const genericScene: BoardScene = {
      ...scene,
      hud: {
        ...scene.hud,
        lastRun: { ...scene.hud.lastRun!, error: undefined },
        checkHealth: {
          state: "runner_error",
          text: locale === "zh" ? "检查运行出错" : "The check runner failed.",
        },
      },
    };
    const genericHealth = buildCheckHealthView(genericScene, locale)!;
    expect(genericHealth.title).toBe(strings.boardTruth.runnerError);
    expect(genericHealth.detail).toBeNull();

    // CSS preserves line breaks in .board-truth-detail.
    const stylesCss = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    expect(stylesCss).toMatch(/\.board-truth-detail\s*\{[^}]*white-space:\s*pre-wrap;/su);
  });

  test.each(LOCALES)("5.2 during a draft: no Run tests, no bind requests, no 'not run yet' or 'not tested' (%s)", locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const scene = makeTenFeatureMidDraftScene(locale);
    const sceneWithUnlinked: BoardScene = {
      ...scene,
      hud: {
        ...scene.hud,
        lastRun: null,
        unboundTests: [{ file: "test/extra.test.ts", name: "extra project test" }],
      },
    };

    // Header & More menu: no Run tests button, no Untested/Not-run-yet filter during draft.
    const hudDrafting = buildHudViewModel(sceneWithUnlinked, "all", undefined, null, true);
    expect(hudDrafting.actionControls.some(c => c.intent.code === "run_tests")).toBe(false);
    expect(hudDrafting.moreFilters.some(f => f.key === "untested")).toBe(false);
    expect(buildBoardFilterHud(sceneWithUnlinked, null, strings, true).moreFilters.some(f => f.key === "untested")).toBe(false);

    // L0 summary and unlinked tests: nothing to do during draft.
    expect(buildDecisionSummary(sceneWithUnlinked, locale, undefined, { drafting: true })!.facts).toEqual([]);
    expect(buildCheckHealthView(sceneWithUnlinked, locale, { drafting: true })).toBeNull();
    expect(buildProjectUnlinkedTestsView(sceneWithUnlinked, locale, { drafting: true })).toBeNull();

    const l0Drafting = buildL0RailViewModel(sceneWithUnlinked, undefined, undefined, true);
    expect(l0Drafting.lastRunLine).toBe(strings.board.empty.draftBranchesProgress);
    expect(l0Drafting.lastRunLine).not.toContain(strings.board.noRunsYet);

    // Trunk, branches, and feature nodes (including the 3 features that ALREADY have samples):
    const trunk = buildTrunkNodeViewModel(sceneWithUnlinked, "all", PROJECT.name, true);
    expect(trunk.ariaLabel).toContain(strings.boardStatus.drafting);
    expect(trunk.ariaLabel).not.toContain(strings.boardStatus.notRunYet);

    const branches = buildBranchNodeViewModels(sceneWithUnlinked, "all", true);
    for (const branch of branches) {
      expect(branch.statusLine).not.toContain(strings.boardStatus.notRunYet);
      expect(branch.statusLine).not.toContain(strings.boardStatus.untested);
      expect(branch.statusLine).not.toContain("not run yet");
      expect(branch.statusLine).not.toContain("还没运行");
      expect(branch.statusLine).not.toContain("没测");
      expect(branch.ariaLabel).toContain(strings.boardStatus.drafting);
    }

    const nodes = buildFeatureNodeViewModels(sceneWithUnlinked, "all", null, false, undefined, undefined, true);
    for (const node of nodes) {
      expect(node.ariaLabel).toContain(strings.boardStatus.drafting);
      expect(node.ariaLabel).not.toContain(strings.boardStatus.notRunYet);
      expect(node.ariaLabel).not.toContain(strings.boardStatus.untested);
      expect(node.ariaLabel).not.toContain(strings.boardStatus.noTest);
    }

    const parseBranchRail = buildBranchRailViewModel(sceneWithUnlinked, "parse", undefined, true)!;
    expect(parseBranchRail.status.label).toBe(strings.boardStatus.drafting);
    expect(parseBranchRail.statusLine).not.toContain("还没运行");
    expect(parseBranchRail.statusLine).not.toContain("not run yet");
    for (const leaf of parseBranchRail.leaves) {
      expect(leaf.status.label).toBe(strings.boardStatus.drafting);
    }

    // L1 feature that ALREADY has a sample and an unbound test: no Run tests, no not-run-yet, no bind.
    const l1Drafting = buildL1RailViewModel(sceneWithUnlinked, "f-1", undefined, true)!;
    expect(l1Drafting.header.actionControls.some(c => c.intent.code === "run_tests")).toBe(false);
    expect(l1Drafting.header.status.label).toBe(strings.boardStatus.drafting);
    expect(l1Drafting.header.statusSentence).toBeNull();
    expect(l1Drafting.header.primaryReason).toBeNull();
    expect(l1Drafting.samples.items[0]!.status.label).toBe(strings.boardStatus.drafting);
    expect(l1Drafting.samples.items[0]!.reasons).toEqual([]);

    const l1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={l1Drafting}
        mutationBusy={false}
        onDispatchIntent={noop}
        onJumpToSession={noop}
      />,
    );
    expect(l1Html).not.toContain(strings.board.actions.runTests);
    expect(l1Html).not.toContain(strings.boardTruth.askBind);
    expect(l1Html).not.toContain(strings.boardStatus.notRunYet);
    expect(l1Html).not.toContain(strings.boardStatus.untested);

    // Full BoardView during draft: L0 rail says draft goes on, no Run tests, no bind, no not-run-yet.
    const stub = createM8StubRuntime();
    const boardHtml = renderToStaticMarkup(
      <BoardView
        api={stub.api}
        project={PROJECT}
        view="tree"
        onSetView={noop}
        lastSeq={1}
        profiles={[]}
        agents={[]}
        sessions={[]}
        boardSignal={null}
        modalOpen={false}
        onOpenAddProject={noop}
        onAskAgent={noop}
        onJumpToSession={noop}
        conversation={DRAFTING_CONVERSATION}
        conversationEntries={DRAFTING_ENTRIES}
        cachedBoardState={{ kind: "ready", m8State: createBoardSceneM8State(sceneWithUnlinked, 1) }}
      />,
    );
    expect(boardHtml).toContain(strings.board.empty.draftBranchesProgress);
    expect(boardHtml).not.toContain(strings.board.actions.runTests);
    expect(boardHtml).not.toContain(strings.boardTruth.askBind);
    expect(boardHtml).not.toContain(strings.boardTruth.notRunYet(3));
    expect(boardHtml).not.toContain(strings.boardTruth.untested(10));
    expect(boardHtml).not.toContain(strings.board.noRunsYet);

    // Once drafting finishes, Run tests and not-run-yet return.
    const l1After = buildL1RailViewModel(sceneWithUnlinked, "f-1", undefined, false)!;
    expect(l1After.header.actionControls.some(c => c.intent.code === "run_tests")).toBe(true);
    expect(l1After.header.status.label).toBe(strings.boardStatus.notRunYet);
    expect(buildDecisionSummary(sceneWithUnlinked, locale, undefined, { drafting: false })!.facts.some(f => f.key === "untested")).toBe(true);
  });

  test.each(LOCALES)("5.3 sidebar with 25 projects splits projects and tasks into separate scroll areas (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    expect(parseDemoConfig("?demo=m8&projects=many")?.board?.projects).toBe("many");

    const stub = createM8StubRuntime({ projects: "many" });
    const { data: projects } = await stub.api.listProjects();
    expect(projects).toHaveLength(25);
    const recordsProject = projects.find(p => p.id === "records")!;
    expect(projects.indexOf(recordsProject)).toBe(23);
    const { workItems } = await stub.m8.listWorkItems("records");
    expect(workItems.length).toBeGreaterThan(0);

    const groups = groupWorkItemsForSidebar(workItems);
    const html = renderToStaticMarkup(
      <Sidebar
        projects={projects}
        selectedProjectId="records"
        taskGroups={groups}
        selectedTaskId={null}
        sidebarMode="expanded"
        canToggleExpandInPlace={true}
        onToggleExpandInPlace={noop}
        onSelectProject={noop}
        onOpenAddProject={noop}
        onSelectTask={noop}
        onOpenSettings={noop}
        connectionStatus="Connected"
        isDemoMode={true}
      />,
    );
    expect(html).toContain('data-sidebar-scroll="projects"');
    expect(html).toContain('data-sidebar-scroll="tasks"');
    expect(html).toContain(strings.sidebar.projectsHeading);
    expect(html).toContain(strings.sidebar.tasksHeading);
    expect(html).toContain(workItems[0]!.title);

    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(shellCss).toMatch(/\.m8-sidebar-projects\s*\{[^}]*max-height:/su);
    expect(shellCss).toMatch(/\.m8-sidebar-tasks\s*\{[^}]*flex:\s*1\s+1\s+0;/su);
    expect(shellCss).toMatch(/\.m8-sidebar-section-scroll\s*\{[^}]*overflow-y:\s*auto;/su);
  });

  test.each(LOCALES)("5.4 coordinator question card offers a quiet decline button sending the person's words (%s)", async locale => {
    setUiLocale(locale);
    const strings = getStrings(locale);
    const expectedAnswer = locale === "zh" ? "算了，先不做。" : "Never mind, leave it.";
    expect(strings.cards.questionDeclineAnswer).toBe(expectedAnswer);

    const coordinatorQuestion: PendingDecisionEntry = {
      id: "q-coord-1",
      projectId: "records",
      seq: 10,
      createdAt: "2027-01-02T05:00:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-1",
        text: "Should I update every function to accept URL objects?",
        shortAnswer: locale === "zh" ? "好的" : "Sounds good",
        resolution: null,
      },
    };
    const workerQuestion: PendingDecisionEntry = {
      id: "q-worker-1",
      projectId: "records",
      seq: 11,
      createdAt: "2027-01-02T05:01:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        workItemId: "task-1",
        sessionId: "worker-1",
        text: "Which default port should I use?",
        resolution: null,
      },
    };

    // Pending decisions tray: coordinator question has quiet decline button; worker question does not.
    const trayHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={buildDecisionsTrayViewModel({ pendingDecisions: [coordinatorQuestion], workItems: [] })}
        disconnected={false}
        onResolveApproval={noopAsync}
        onAnswerQuestion={noopAsync}
      />,
    );
    expect(countOccurrences(trayHtml, 'data-action="decline-question"')).toBe(1);
    expect(trayHtml).toContain(`data-decline-answer="${expectedAnswer}"`);
    expect(trayHtml).toContain(`>${strings.cards.questionDeclineLabel}</button>`);
    expect(trayHtml).toMatch(/class="[^"]*btn-subtle[^"]*m8-question-decline-btn"/);
    expect(trayHtml).not.toMatch(/data-action="decline-question"[^>]*disabled/);

    // Disconnected disables decline button.
    const offlineTrayHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={buildDecisionsTrayViewModel({ pendingDecisions: [coordinatorQuestion], workItems: [] })}
        disconnected={true}
        onResolveApproval={noopAsync}
        onAnswerQuestion={noopAsync}
      />,
    );
    expect(offlineTrayHtml).toMatch(/data-action="decline-question"[^>]*disabled/);

    // Worker question does not show the coordinator decline button.
    const workerTrayHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={buildDecisionsTrayViewModel({ pendingDecisions: [workerQuestion], workItems: [] })}
        disconnected={false}
        onResolveApproval={noopAsync}
        onAnswerQuestion={noopAsync}
      />,
    );
    expect(workerTrayHtml).not.toContain('data-action="decline-question"');

    // Conversation card view: coordinator question has decline button; task confirmation does not.
    const cardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={coordinatorQuestion as ConversationCardEntry}
        workItemsById={new Map()}
        callbacks={NOOP_CARD_CALLBACKS}
      />,
    );
    expect(countOccurrences(cardHtml, 'data-action="decline-question"')).toBe(1);

    const confirmCard: ConversationCardEntry = {
      id: "q-confirm-1",
      projectId: "records",
      seq: 12,
      createdAt: "2027-01-02T05:02:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-1",
        text: "Start another Task?",
        taskConfirmation: { title: "Refactor parser" },
        resolution: null,
      },
    };
    const confirmHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={confirmCard}
        workItemsById={new Map()}
        callbacks={NOOP_CARD_CALLBACKS}
      />,
    );
    expect(confirmHtml).not.toContain('data-action="decline-question"');

    // Board rail decision card: coordinator question has decline button; Task question does not.
    const boardCoordDecision: BoardM8Decision = {
      cardId: "q-coord-1",
      kind: "question",
      text: "Should I update every function?",
      question: "Should I update every function?",
      featureIds: [],
      intent: {
        code: "answer_question",
        params: { cardId: "q-coord-1" },
        enabled: true,
        disabledReason: null,
      },
    };
    const boardCoordHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={boardCoordDecision}
        features={[]}
        boardLocale={locale}
        mutationBusy={false}
        onDispatchIntent={noop}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    expect(countOccurrences(boardCoordHtml, 'data-action="decline-question"')).toBe(1);
    expect(boardCoordHtml).toContain(`data-decline-answer="${expectedAnswer}"`);

    const boardTaskDecision: BoardM8Decision = {
      ...boardCoordDecision,
      cardId: "q-worker-1",
      task: {
        workItemId: "task-1",
        number: 1,
        label: "#1",
        title: "Add parser",
        openIntent: { code: "open_task", params: { workItemId: "task-1" }, enabled: true, disabledReason: null },
      },
    };
    const boardTaskHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={boardTaskDecision}
        features={[]}
        boardLocale={locale}
        mutationBusy={false}
        onDispatchIntent={noop}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />,
    );
    expect(boardTaskHtml).not.toContain('data-action="decline-question"');

    // Demo stub end-to-end: answering with the decline text closes the card cleanly.
    const stub = createM8StubRuntime({ decisions: "short-answer" });
    await stub.m8.answerQuestionCard("records", DEMO_SHORT_ANSWER_QUESTION_ID, {
      text: expectedAnswer,
    });
    const after = await stub.m8.getConversation("records");
    const closed = after.entries.find(
      (e): e is ConversationCardEntry =>
        e.kind === "card" && e.card.kind === "question" && e.id === DEMO_SHORT_ANSWER_QUESTION_ID,
    );
    expect(closed?.card.kind === "question" && closed.card.resolution?.status).toBe("answered");
    const msg = after.entries.find(
      e => e.kind === "message" && e.message.role === "user" && e.message.questionCardId === DEMO_SHORT_ANSWER_QUESTION_ID,
    );
    expect(msg?.kind === "message" && msg.message.text).toBe(expectedAnswer);
  });

  test.each(LOCALES)("5.5 'Building the integration candidate' is localized in Chinese (%s)", locale => {
    setUiLocale(locale);
    const localized = localizeServerMessage("Building the integration candidate", locale);
    if (locale === "zh") {
      expect(localized).toBe(STRINGS_ZH.serverMessages.buildingIntegrationCandidate);
      expect(localized).not.toContain("Building the integration candidate");
      expect(/[\u4e00-\u9fff]/.test(localized)).toBe(true);
    } else {
      expect(localized).toBe("Building the integration candidate");
    }

    const workItem: WorkItem = {
      id: "wi-int-1",
      projectId: "ufo",
      number: 1,
      title: "Add subdomain helper",
      brief: "Add getSubdomain(url)",
      state: "working",
      phase: "integrating",
      detail: "Building the integration candidate",
      branch: "ygg/task-1",
      baseSha: "a".repeat(40),
      targetBranch: "main",
      profileId: "default:claude",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2027-01-02T05:00:00.000Z",
      updatedAt: "2027-01-02T05:01:00.000Z",
    };
    const panelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={workItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[workItem]}
        profiles={[]}
        agents={[]}
        activeTab="thread"
        onChangeTab={noop}
        onBoardMode={false}
        onClose={noop}
        onSendMessage={noopAsync}
        onCancel={noopAsync}
        onDiscard={noopAsync}
        onRebaseRetest={noopAsync}
        onLand={noopLand}
        cardCallbacks={NOOP_CARD_CALLBACKS}
      />,
    );
    if (locale === "zh") {
      expect(panelHtml).toContain(STRINGS_ZH.serverMessages.buildingIntegrationCandidate);
      expect(panelHtml).not.toContain("Building the integration candidate");
    } else {
      expect(panelHtml).toContain("Building the integration candidate");
    }
  });

  test("new Chinese UI strings avoid the forbidden character '说'", () => {
    const zhSamples = [
      STRINGS_ZH.cards.questionDeclineLabel,
      STRINGS_ZH.cards.questionDeclineAnswer,
      STRINGS_ZH.serverMessages.buildingIntegrationCandidate,
    ];
    for (const s of zhSamples) {
      expect(s).not.toContain("说");
    }
    expect(STRINGS_EN.cards.questionDeclineAnswer).toBe("Never mind, leave it.");
    expect(STRINGS_ZH.cards.questionDeclineAnswer).toBe("算了，先不做。");
  });
});
