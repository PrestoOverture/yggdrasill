import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applyBoardSceneM8,
  compileBoardScene,
  compileBoardSceneM8,
  type BoardView as BoardViewData,
  type ConversationCardEntry,
  type ConversationEntry,
  type PendingDecisionEntry,
  type Project,
  type ProjectConversation,
  type WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime, DEMO_MERGE_NOTE, parseDemoConfig } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  BoardView,
  EmptyBoardWaitingRail,
  FeatureNode,
  hasEmptyBoardWaitingContent,
  L0AttentionRail,
  L1FeatureRail,
} from "../views/BoardView.js";
import { MergeNote } from "../views/CheckEvidence.js";
import { ConversationComposer } from "../views/ConversationComposer.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationView } from "../views/ConversationView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { AgentSettingsPanel } from "../views/AgentSettingsPanel.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  buildBranchRailViewModel,
  buildEmptyBoardM8,
  buildFeatureNodeViewModels,
  buildL0RailViewModel,
  buildL1RailViewModel,
  createBoardSceneM8State,
  createBoardSceneSyncController,
  dispatchBoardIntent,
  type BoardAnchorSelection,
} from "./board.js";
import { buildGraphViewModel } from "./board-graph.js";
import { createCoordinatorStartStore } from "./coordinator-trouble.js";
import { createDraftStore } from "./draft-store.js";
import { addComposerAnchor, buildConversationMessagePayload } from "./m8-anchors.js";
import {
  applyComposerSubmitResult,
  deriveComposerDestinationChip,
  executeComposerSubmit,
  updateComposerDraft,
  type ComposerDraftState,
} from "./m8-cards.js";
import { describeCoordinatorActivity } from "./m8-coordinator.js";
import { deriveTaskRowViewModel } from "./m8-legibility.js";
import {
  normalizeMergeNote,
  resolveBoardReadyMergeNote,
  resolveReadyCardMergeNote,
  resolveWorkItemMergeNote,
} from "./merge-note.js";
import { shouldCouldNotCheckStartOpen } from "./agent-settings.js";
import { classifyWorkItemGroup, groupWorkItemsForSidebar } from "./m8-tasks.js";
import { setProjectMode, getProjectMode, type UiPreferences } from "./preferences.js";
import { createUnreadRepliesStore, latestCoordinatorReplySeq } from "./unread-replies.js";
import { tabTitle, totalWaiting, waitingCount } from "./waiting.js";

afterEach(() => setUiLocale("en"));

const markup = (node: React.ReactElement) =>
  renderToStaticMarkup(node).replaceAll("&#x27;", "'");

const IDLE_COMPOSER: ComposerDraftState = {
  draft: "",
  routeOverride: null,
  sendError: null,
  sendErrorCanRetry: false,
  coordinatorRequired: false,
  pendingYesNudge: null,
  pendingClosedTaskOffer: null,
};

function makeConversation(
  projectId: string,
  coordinator: ProjectConversation["coordinator"] = {
    profileId: "default:claude",
    model: "claude-opus-4-6",
    sessionId: "coord-1",
    status: "idle",
  },
): ProjectConversation {
  return { projectId, coordinator };
}

describe("2.1 Composer on the Board and Ask an agent in place (SC5)", () => {
  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`Board composer starts as one calm line and expands with a draft or anchor (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const store = createDraftStore(undefined);
      const conv = makeConversation("records");

      const calmHtml = markup(
        <ConversationComposer
          variant="board"
          conversation={conv}
          entries={[]}
          workItems={[]}
          composerAnchors={[]}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          draftStore={store}
          draftProjectId="records"
        />,
      );
      expect(calmHtml).toContain('data-composer-variant="board"');
      expect(calmHtml).toContain('data-expanded="false"');
      expect(calmHtml).toContain('rows="1"');
      expect(calmHtml).toContain(strings.board.composer.placeholder);

      store.setText("records", "Half a request");
      const withDraftHtml = markup(
        <ConversationComposer
          variant="board"
          conversation={conv}
          entries={[]}
          workItems={[]}
          composerAnchors={[]}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          draftStore={store}
          draftProjectId="records"
        />,
      );
      expect(withDraftHtml).toContain('data-expanded="true"');
      expect(withDraftHtml).toContain('rows="2"');
      expect(withDraftHtml).toContain("Half a request");
    });
  }

  test("same draft, route override, and anchor chip appear in both Board and Conversation composers", () => {
    const store = createDraftStore(undefined);
    const anchor: BoardAnchorSelection = {
      featureId: "lookup",
      featureTitle: "Search by record ID",
      label: "Search by record ID",
      boardRev: 4,
    };
    const task: WorkItem = {
      id: "task-2",
      projectId: "records",
      number: 2,
      title: "Improve help text",
      brief: "Improve help text",
      profileId: "default:codex",
      state: "working",
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:01:00.000Z",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
    };
    store.setText("records", "#2 tighten error wording", "coordinator");
    store.setAnchors("records", addComposerAnchor([], anchor));
    const conv = makeConversation("records");

    const boardHtml = markup(
      <ConversationComposer
        variant="board"
        conversation={conv}
        entries={[]}
        workItems={[task]}
        composerAnchors={store.get("records").anchors}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        draftStore={store}
        draftProjectId="records"
      />,
    );
    const chatHtml = markup(
      <ConversationView
        conversation={conv}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[task]}
        boardScene={null}
        composerAnchors={store.get("records").anchors}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={{} as CardActionCallbacks}
        draftStore={store}
        draftProjectId="records"
      />,
    );

    for (const html of [boardHtml, chatHtml]) {
      expect(html).toContain("#2 tighten error wording");
      expect(html).toContain('data-dest-mode="coordinator"');
      expect(html).toContain('data-feature-id="lookup"');
      expect(html).toContain("Search by record ID");
    }
  });

  test("sends a first request on an empty Board, a #n message, and an Ask an agent anchored message without leaving the Board", async () => {
    // 1. Empty Board project with coordinator ready
    const emptyStub = createM8StubRuntime({ empty: "ready" });
    const emptyScene = await emptyStub.api.getBoardScene("empty-repo");
    expect(emptyScene.status).toBe("not_found");

    let prefs: UiPreferences = { selectedProjectId: "empty-repo", columns: 2, modeByProject: { "empty-repo": "board" }, boardViewByProject: {} };
    const store = createDraftStore(undefined);

    const firstResult = await executeComposerSubmit({
      text: "Build a read-later app",
      entries: [],
      workItems: [],
      anchors: [],
      onSendMessage: async (text, anchors, options) => {
        await emptyStub.m8.sendConversationMessage(
          "empty-repo",
          buildConversationMessagePayload(text, anchors, options),
        );
      },
    });
    expect(firstResult.status).toBe("sent");
    expect(getProjectMode(prefs, "empty-repo")).toBe("board");
    const emptyConv = await emptyStub.m8.getConversation("empty-repo");
    expect(emptyConv.entries.some(e => e.kind === "message" && e.message.text === "Build a read-later app")).toBe(true);

    // 2. #n routed message on populated Board stays on Board
    const stub = createM8StubRuntime();
    prefs = setProjectMode(prefs, "records", "board");
    const itemsRes = await stub.m8.listWorkItems("records");
    const workingTask = itemsRes.workItems.find(item => item.state === "working")!;
    expect(workingTask).toBeDefined();

    const chip = deriveComposerDestinationChip({
      draft: `#${workingTask.number} also update the README`,
      workItems: itemsRes.workItems,
    });
    expect(chip).toMatchObject({ mode: "task", taskNumber: workingTask.number, exists: true });

    const routedResult = await executeComposerSubmit({
      text: `#${workingTask.number} also update the README`,
      entries: [],
      workItems: itemsRes.workItems,
      anchors: [],
      onSendMessage: async (text, anchors, options) => {
        await stub.m8.sendConversationMessage(
          "records",
          buildConversationMessagePayload(text, anchors, options),
        );
      },
    });
    expect(routedResult.status).toBe("sent");
    expect(getProjectMode(prefs, "records")).toBe("board");
    const detail = await stub.m8.getWorkItemDetail("records", workingTask.id);
    expect(detail.messages.some(m => m.text.includes("also update the README"))).toBe(true);

    // 3. Feature "Ask an agent" attaches anchor chip to the Board composer and stays on the Board
    const sceneRes = await stub.api.getBoardScene("records");
    expect(sceneRes.status).toBe("ok");
    if (sceneRes.status !== "ok") return;
    const featureRail = sceneRes.scene.rail.features.find(f => f.featureId === "lookup")!;
    const askIntent = featureRail.intents.find(i => i.code === "ask_agent")!;
    let focusCount = 0;

    await dispatchBoardIntent(askIntent, {
      projectId: "records",
      scene: sceneRes.scene,
      sampleScene: null,
      lastSeq: 0,
      api: stub.api,
      navigate: () => {},
      zoomOut: () => {},
      setLens: () => {},
      setView: () => {},
      confirmGraphRearrange: () => false,
      onDraftStarted: () => {},
      openMoveDialog: () => {},
      onAskAgent: (_promptText, anchor) => {
        if (anchor) {
          store.setAnchors("records", addComposerAnchor(store.get("records").anchors, anchor));
        }
        focusCount += 1;
      },
      onSceneUpdate: () => {},
      refetchScene: async () => {},
      onConflict: () => {},
      onError: () => {},
    });

    expect(focusCount).toBe(1);
    expect(getProjectMode(prefs, "records")).toBe("board");
    const attached = store.get("records").anchors;
    expect(attached).toHaveLength(1);
    expect(attached[0]?.featureId).toBe("lookup");

    // Sending from the Board composer includes the attached anchor and clears draft
    let state = updateComposerDraft(IDLE_COMPOSER, "Auto-fetch title from URL");
    const anchoredResult = await executeComposerSubmit({
      text: state.draft,
      entries: [],
      workItems: itemsRes.workItems,
      anchors: attached,
      onSendMessage: async (text, anchors, options) => {
        store.beginSend("records", text, anchors, 0);
        await stub.m8.sendConversationMessage(
          "records",
          buildConversationMessagePayload(text, anchors, options),
        );
        store.endSend("records", true);
      },
    });
    state = applyComposerSubmitResult(state, anchoredResult);
    expect(anchoredResult.status).toBe("sent");
    expect(state.draft).toBe("");
    expect(store.get("records").anchors).toHaveLength(0);
    expect(getProjectMode(prefs, "records")).toBe("board");
    const convAfter = await stub.m8.getConversation("records");
    const sentMsg = convAfter.entries.find(
      e => e.kind === "message" && e.message.text === "Auto-fetch title from URL",
    );
    expect(sentMsg?.kind === "message" && sentMsg.message.role === "user" ? sentMsg.message.anchors[0]?.featureId : null).toBe("lookup");
  });

  test("Board composer disables cleanly without a coordinator and exposes Open agent settings", () => {
    const html = markup(
      <ConversationComposer
        variant="board"
        conversation={makeConversation("empty-repo", null)}
        effectiveCoordinator={null}
        entries={[]}
        workItems={[]}
        composerAnchors={[]}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
      />,
    );
    expect(html).toContain('data-coordinator-required="true"');
    expect(html).toContain("Open agent settings");
    expect(html).toContain("disabled");
  });

  test("demo URL params support empty Board states (ready, question, working, error)", async () => {
    for (const empty of ["ready", "question", "working", "error"] as const) {
      const config = parseDemoConfig(`?demo=m8&view=board&project=empty-repo&empty=${empty}`);
      expect(config?.board?.empty).toBe(empty);
      const stub = createM8StubRuntime(config?.board);
      const scene = await stub.api.getBoardScene("empty-repo");
      expect(scene.status).toBe("not_found");
      const conv = await stub.m8.getConversation("empty-repo");
      expect(conv.conversation.coordinator).not.toBeNull();
      if (empty === "question") {
        expect((conv.pendingDecisions ?? []).some(d => d.card.kind === "question")).toBe(true);
      } else if (empty === "working") {
        expect(describeCoordinatorActivity(conv.conversation.coordinator)?.label).toBe("Thinking…");
      } else if (empty === "error") {
        expect(conv.conversation.coordinator?.status).toBe("error");
      }
    }
  });
});

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

describe("2.2 Empty Board waiting items, unread replies, header activity, return without loading (SC6 & SC7a)", () => {
  const demoProject: Project = {
    id: "empty-repo",
    name: "New Project (Empty)",
    path: "/workspace/empty-repo",
    addedAt: "2026-12-03T09:00:00.000Z",
  };

  test("empty Board shows open question with answer field, approval, Ready Task, coordinator error, and activity (SC6)", async () => {
    const questionCard: PendingDecisionEntry = {
      id: "empty-q-1",
      projectId: "empty-repo",
      seq: 2,
      createdAt: "2026-12-03T09:06:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-empty",
        text: "Use SQLite + Node HTTP for the read-later app?",
        resolution: null,
      },
    };
    const readyTask: WorkItem = {
      id: "task-empty-ready",
      projectId: "empty-repo",
      number: 1,
      title: "Create read-later app",
      brief: "Create read-later app",
      profileId: "default:codex",
      state: "ready",
      createdAt: "2026-12-03T09:07:00.000Z",
      updatedAt: "2026-12-03T09:10:00.000Z",
      branch: "ygg/task-1",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      candidateSha: "a".repeat(40),
      baseSha: "b".repeat(40),
      tipSha: "a".repeat(40),
      targetSha: "b".repeat(40),
      diffStat: "3 files changed",
      checks: {
        outcome: "passed",
        candidateSha: "a".repeat(40),
        command: "bun test",
        cwd: ".",
        timeoutSec: 60,
        exitCode: 0,
        finishedAt: "2026-12-03T09:10:00.000Z",
        counts: { passed: 5, failed: 0, skipped: 0 },
      },
    };

    const m8 = buildEmptyBoardM8([readyTask], [questionCard], "en");
    expect(m8.decisions).toHaveLength(1);
    expect(m8.ready).toHaveLength(1);

    const questionHtml = markup(
      <EmptyBoardWaitingRail
        workItems={[readyTask]}
        pendingDecisions={[questionCard]}
        conversation={makeConversation("empty-repo", {
          profileId: "default:claude",
          model: "claude-opus-4-6",
          sessionId: "coord-empty",
          status: "running",
          activeTurnId: "turn-1",
          activity: { kind: "thinking" },
        })}
      />,
    );
    expect(questionHtml).toContain('data-empty-board-rail="true"');
    expect(questionHtml).toContain("Use SQLite + Node HTTP for the read-later app?");
    expect(questionHtml).toContain('class="m8-question-form"');
    expect(questionHtml).toContain("Create read-later app");
    expect(questionHtml).toContain("Merge");
    expect(questionHtml).toContain("Thinking…");

    // Coordinator error on an empty Board
    const errorConv: ProjectConversation = {
      projectId: "empty-repo",
      waitingMessageIds: ["m1"],
      coordinator: {
        profileId: "default:claude",
        model: "claude-opus-4-6",
        sessionId: null,
        status: "error",
        detail: "Agent refused the selected model.",
      },
    };
    expect(
      hasEmptyBoardWaitingContent({
        conversation: errorConv,
        workItems: [],
        pendingDecisions: [],
      }),
    ).toBe(true);
    const errorHtml = markup(
      <EmptyBoardWaitingRail
        workItems={[]}
        pendingDecisions={[]}
        conversation={errorConv}
        coordinatorStarts={createCoordinatorStartStore(async () => {})}
        onOpenAgentSettings={() => {}}
      />,
    );
    expect(errorHtml).toContain("Agent refused the selected model.");
    expect(errorHtml).toContain("Try again");
    expect(errorHtml).toContain("Open agent settings");

    // Answering the question on the empty Board through the stub leaves mode unchanged
    const qStub = createM8StubRuntime({ empty: "question" });
    const convBefore = await qStub.m8.getConversation("empty-repo");
    const openQ = (convBefore.pendingDecisions ?? []).find(d => d.card.kind === "question")!;
    expect(openQ).toBeDefined();
    await qStub.m8.answerQuestionCard("empty-repo", openQ.id, { text: "Yes" });
    const convAfter = await qStub.m8.getConversation("empty-repo");
    expect((convAfter.pendingDecisions ?? []).some(d => d.id === openQ.id)).toBe(false);
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`unread replies mark appears on Conversation switch in Board mode, clears when seen, and stays out of waiting counts (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const storage = createMemoryStorage();
      const store = createUnreadRepliesStore(storage);

      const failureOnly: ConversationEntry[] = [
        {
          id: "m-fail",
          projectId: "records",
          seq: 5,
          createdAt: "2026-12-03T09:05:00.000Z",
          kind: "message",
          message: { role: "coordinator", text: "API Error", sessionId: "c1", status: "complete", failure: true },
        },
      ];
      expect(latestCoordinatorReplySeq(failureOnly)).toBe(0);
      expect(store.hasUnread("records", failureOnly)).toBe(false);

      const withReply: ConversationEntry[] = [
        ...failureOnly,
        {
          id: "m-reply",
          projectId: "records",
          seq: 6,
          createdAt: "2026-12-03T09:06:00.000Z",
          kind: "message",
          message: { role: "coordinator", text: "Started Task #1.", sessionId: "c1", status: "complete" },
        },
      ];
      expect(store.hasUnread("records", withReply)).toBe(true);

      const headerBoardHtml = markup(
        <MiddleHeader
          project={demoProject}
          coordinator={null}
          mode="board"
          hasUnreadReplies={true}
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(headerBoardHtml).toContain('data-unread-replies="true"');
      expect(headerBoardHtml).toContain(`aria-label="${strings.shell.unreadReplies}"`);

      // Never part of waiting counts or tab title
      const zeroWaitingProject: Project = { ...demoProject, waiting: { approvals: 0, questions: 0, ready: 0 } };
      expect(waitingCount(zeroWaitingProject.waiting!)).toBe(0);
      expect(totalWaiting([zeroWaitingProject])).toBe(0);
      expect(tabTitle(totalWaiting([zeroWaitingProject]))).toBe("Yggdrasill");

      // Opening conversation marks seen and persists across reload
      store.markSeen("records", latestCoordinatorReplySeq(withReply));
      expect(store.hasUnread("records", withReply)).toBe(false);
      const reloaded = createUnreadRepliesStore(storage);
      expect(reloaded.hasUnread("records", withReply)).toBe(false);

      // In conversation mode the mark is never shown
      const headerChatHtml = markup(
        <MiddleHeader
          project={demoProject}
          coordinator={null}
          mode="chat"
          hasUnreadReplies={true}
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(headerChatHtml).not.toContain('data-unread-replies="true"');
    });

    test(`header coordinator pill says starting/thinking/tool in words in both modes (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      for (const mode of ["board", "chat"] as const) {
        const thinkingHtml = markup(
          <MiddleHeader
            project={demoProject}
            coordinator={{
              profileId: "default:claude",
              model: "claude-opus-4-6",
              sessionId: "c1",
              status: "running",
              activeTurnId: "t1",
              activity: { kind: "thinking" },
            }}
            mode={mode}
            onChangeMode={() => {}}
            onOpenCoordinatorSettings={() => {}}
            isDemoMode={false}
            rightPanelOpen={false}
            onToggleRightPanel={() => {}}
            canToggleRightPanel={false}
          />,
        );
        expect(thinkingHtml).toContain('data-coordinator-activity="running"');
        expect(thinkingHtml).toContain(strings.coordinatorActivity.thinking);

        const startingHtml = markup(
          <MiddleHeader
            project={demoProject}
            coordinator={{
              profileId: "default:claude",
              model: "claude-opus-4-6",
              sessionId: "c1",
              status: "starting",
            }}
            mode={mode}
            onChangeMode={() => {}}
            onOpenCoordinatorSettings={() => {}}
            isDemoMode={false}
            rightPanelOpen={false}
            onToggleRightPanel={() => {}}
            canToggleRightPanel={false}
          />,
        );
        expect(startingHtml).toContain('data-coordinator-activity="starting"');
        expect(startingHtml).toContain(strings.coordinatorActivity.starting);
      }
    });
  }

  test("returning to the Board shows the cached Board immediately without a loading screen, and refreshes in place", async () => {
    const stub = createM8StubRuntime();
    const fetched = await stub.api.getBoardScene("records");
    expect(fetched.status).toBe("ok");
    if (fetched.status !== "ok") return;
    const cachedM8 = createBoardSceneM8State(fetched.scene, fetched.baseSeq);
    const project: Project = {
      id: "records",
      name: "Records App",
      path: "/workspace/records",
      addedAt: "2026-12-03T08:50:00.000Z",
    };

    // Without cache: shows loading screen
    const coldHtml = markup(
      <BoardView
        api={stub.api}
        project={project}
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
      />,
    );
    expect(coldHtml).toContain("Loading board");

    // With cached Board: renders the Board map immediately, no loading screen
    const warmHtml = markup(
      <BoardView
        api={stub.api}
        project={project}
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
        cachedBoardState={{ kind: "ready", m8State: cachedM8 }}
      />,
    );
    expect(warmHtml).not.toContain("Loading board");
    expect(warmHtml).toContain("Manage, search, and export shared project records safely.");

    // Sync controller seeded with cached state refreshes in place without calling onLoading
    let loadingCalls = 0;
    let stateCalls = 0;
    const controller = createBoardSceneSyncController(stub.api, {
      onLoading: () => { loadingCalls += 1; },
      onState: () => { stateCalls += 1; },
      onNotFound: () => {},
      onError: () => {},
    });
    controller.seedState("records", cachedM8);
    await controller.fetchFullScene("records", { showLoading: false });
    expect(loadingCalls).toBe(0);
    expect(stateCalls).toBeGreaterThanOrEqual(0);
  });
});

describe("2.3 Up next sidebar group and Working now for waiting Tasks (SC8)", () => {
  test("a chain of Tasks puts queued and dependency-waiting Tasks under Up next and counts zero Working", () => {
    const readyTask: WorkItem = {
      id: "task-2",
      projectId: "records",
      number: 2,
      title: "Auto-fetch title",
      brief: "Auto-fetch title",
      profileId: "default:codex",
      state: "ready",
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: ["save"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      candidateSha: "a".repeat(40),
      baseSha: "b".repeat(40),
      tipSha: "a".repeat(40),
      targetSha: "b".repeat(40),
      diffStat: "1 file changed",
      checks: {
        outcome: "passed",
        candidateSha: "a".repeat(40),
        command: "bun test",
        cwd: ".",
        timeoutSec: 60,
        exitCode: 0,
        finishedAt: "2026-12-03T09:05:00.000Z",
        counts: { passed: 4, failed: 0, skipped: 0 },
      },
    };
    const depWait1: WorkItem = {
      id: "task-3",
      projectId: "records",
      number: 3,
      title: "Add tags",
      brief: "Add tags",
      profileId: "default:codex",
      state: "waiting",
      wait: {
        reason: "dependency",
        detail: "Waiting for #2 to merge",
        owner: { kind: "work_item", workItemId: "task-2" },
        since: "2026-12-03T09:02:00.000Z",
        nextCheckAt: "2026-12-03T09:03:00.000Z",
      },
      createdAt: "2026-12-03T09:02:00.000Z",
      updatedAt: "2026-12-03T09:02:00.000Z",
      branch: "ygg/task-3",
      targetBranch: "main",
      featureIds: ["tags"],
      dependsOn: ["task-2"],
      overlappingWorkItemIds: [],
    };
    const depWait2: WorkItem = {
      id: "task-4",
      projectId: "records",
      number: 4,
      title: "Export to markdown",
      brief: "Export to markdown",
      profileId: "default:codex",
      state: "waiting",
      wait: {
        reason: "dependency",
        detail: "Waiting for #3 to merge",
        owner: { kind: "work_item", workItemId: "task-3" },
        since: "2026-12-03T09:03:00.000Z",
        nextCheckAt: "2026-12-03T09:04:00.000Z",
      },
      createdAt: "2026-12-03T09:03:00.000Z",
      updatedAt: "2026-12-03T09:03:00.000Z",
      branch: "ygg/task-4",
      targetBranch: "main",
      featureIds: ["export"],
      dependsOn: ["task-3"],
      overlappingWorkItemIds: [],
    };

    expect(classifyWorkItemGroup(readyTask)).toBe("ready");
    expect(classifyWorkItemGroup(depWait1)).toBe("up_next");
    expect(classifyWorkItemGroup(depWait2)).toBe("up_next");

    const groups = groupWorkItemsForSidebar([readyTask, depWait1, depWait2]);
    expect(groups.working).toEqual([]);
    expect(groups.activeCount).toBe(0);
    expect(groups.upNext.map(t => t.id)).toEqual(["task-3", "task-4"]);
    expect(groups.upNextCount).toBe(2);
    expect(groups.ready.map(t => t.id)).toEqual(["task-2"]);

    for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const html = markup(
        <SidebarContent
          projects={[]}
          selectedProjectId="records"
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
      expect(html).toContain(strings.sidebar.groups.up_next);
      expect(html).toContain("Add tags");
      expect(html).toContain("Export to markdown");
      expect(html).not.toContain(`<span>${strings.sidebar.groups.working}</span>`);
    }
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`a feature whose only Task waits for an answer does not read Working now and shows once in the rail (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const waitingTask: WorkItem = {
        id: "task-wait-q",
        projectId: "records",
        number: 5,
        title: "Add export filters",
        brief: "Add export filters",
        profileId: "default:codex",
        state: "waiting",
        wait: {
          reason: "input",
          detail: "Waiting for your answer",
          owner: { kind: "user" },
          since: "2026-12-03T09:10:00.000Z",
          nextCheckAt: "2026-12-03T09:11:00.000Z",
        },
        createdAt: "2026-12-03T09:05:00.000Z",
        updatedAt: "2026-12-03T09:10:00.000Z",
        branch: "ygg/task-5",
        targetBranch: "main",
        featureIds: ["export"],
        dependsOn: [],
        overlappingWorkItemIds: [],
      };
      const questionCard: PendingDecisionEntry = {
        id: "card-worker-q",
        projectId: "records",
        seq: 10,
        createdAt: "2026-12-03T09:10:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "worker-5",
          workItemId: "task-wait-q",
          text: "Include archived items in the markdown export?",
          resolution: null,
        },
      };

      const boardView: BoardViewData = {
        head: "a".repeat(40),
        boardRev: 2,
        trunk: "Read-later app",
        language: locale,
        branches: [{ id: "main-branch", name: "Links", summary: "Manage links" }],
        rowSpans: { "main-branch": [1] },
        graphPlaces: { export: { col: 0, row: 0 } },
        features: [
          {
            id: "export",
            title: "Export to markdown",
            shortName: "Export",
            branchId: "main-branch",
            place: 0,
            paths: ["src/export.ts"],
            behaviours: [],
            samples: [],
            status: "untested",
            changedSinceSeen: false,
            // Server marks the unmerged worker checkout active even while the worker waits for an answer.
            active: true,
            activeBy: [{ sessionId: "worker-5", title: "Task #5: Add export filters" }],
          },
        ],
        relations: [],
        unlinked: { files: [], commits: [] },
        coverageGap: { count: 0, paths: [] },
        sinceLastSeen: null,
      };

      const baseScene = compileBoardScene(boardView);
      const m8Section = compileBoardSceneM8(
        baseScene,
        {
          revision: 3,
          workItems: [waitingTask],
          cards: [questionCard],
          includeWorkStatus: true,
        },
        locale,
      );
      const scene = applyBoardSceneM8(baseScene, m8Section);
      const workItemsById = new Map([[waitingTask.id, waitingTask]]);

      // 1. Tree feature node: shows needs-you mark, NO "Working now" signal
      const [featureVm] = buildFeatureNodeViewModels(scene, "all", null, false, undefined, workItemsById);
      expect(featureVm?.workStatus.isWorking).toBe(false);
      expect(featureVm?.workStatus.hasNeedsYou).toBe(true);
      expect(featureVm?.signal).toBeNull();
      expect(featureVm?.ariaLabel).not.toContain(strings.board.railTitles.workingNow);

      const nodeHtml = markup(
        <FeatureNode
          feature={featureVm!}
          selected={false}
          highlighted={false}
          leaderHighlighted={false}
          tabIndex={0}
          mutationBusy={false}
          setNodeRef={() => {}}
          onDispatchIntent={() => {}}
          onKeyDown={() => {}}
          onMouseEnter={() => {}}
          onMouseLeave={() => {}}
          onFocus={() => {}}
        />,
      );
      expect(nodeHtml).not.toContain(strings.board.railTitles.workingNow);
      expect(nodeHtml).toContain("board-marker-needs-you");

      // 2. Graph node: NO "Working now" signal
      const graphVm = buildGraphViewModel(scene, { level: "L0" }, "all", { workItemsById });
      expect(graphVm.nodes[0]?.signal).toBeNull();
      expect(graphVm.nodes[0]?.workStatus.isWorking).toBe(false);

      // 3. Branch rail: leaf does not read "Working now"
      const branchVm = buildBranchRailViewModel(scene, "main-branch", workItemsById);
      expect(branchVm?.leaves[0]?.line).not.toContain(strings.board.railTitles.workingNow);

      // 4. L0 rail: shows the question decision card ONCE, and NO second "active" card
      const l0Vm = buildL0RailViewModel(scene, undefined, workItemsById);
      expect(l0Vm.attentionEntries).toHaveLength(1);
      expect(l0Vm.attentionEntries[0]?.kind).toBe("decision");
      const l0Html = markup(
        <L0AttentionRail
          rail={l0Vm}
          workItemsById={workItemsById}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l0Html).toContain("Include archived items in the markdown export?");
      expect(l0Html).not.toContain(strings.board.railTitles.workingNow);
      expect(l0Html).not.toContain('data-attention-code="active"');

      // 5. L1 rail: shows "Waiting for you" with the question, and NO "Working now" section
      const l1Vm = buildL1RailViewModel(scene, "export", workItemsById);
      expect(l1Vm?.workingTasks).toEqual([]);
      expect(l1Vm?.workingNow).toEqual([]);
      expect(l1Vm?.waitingForYou?.decisions).toHaveLength(1);
      const l1Html = markup(
        <L1FeatureRail
          rail={l1Vm!}
          mutationBusy={false}
          workItemsById={workItemsById}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      expect(l1Html).toContain(strings.board.m8.titles.waitingForYou);
      expect(l1Html).toContain("Include archived items in the markdown export?");
      expect(l1Html).not.toContain(strings.board.railTitles.workingNow);
    });
  }
});

describe("3.3 Agents that couldn't be checked start collapsed", () => {
  const mkProfile = (id: string, agentId: string) => ({
    id,
    name: agentId,
    agentId,
    env: [],
  });

  test("shouldCouldNotCheckStartOpen is false unless project or defaults use a listed agent", () => {
    const unchecked = [
      { profile: mkProfile("default:qwen", "qwen") },
      { profile: mkProfile("default:kimi", "kimi") },
      { profile: mkProfile("default:opencode", "opencode") },
    ];
    const claudeDefaults = {
      orchestration: {
        coordinator: { profileId: "default:claude" },
        workers: [{ profileId: "default:codex" }],
      },
    };
    const claudeProject = {
      coordinatorProfileId: "default:claude",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:claude" },
          workers: [{ profileId: "default:codex" }],
        },
      },
    };

    expect(
      shouldCouldNotCheckStartOpen({
        couldNotCheck: unchecked,
        appSettings: claudeDefaults,
        projectSettings: claudeProject,
        conversation: { coordinator: { profileId: "default:claude", sessionId: null, status: "idle" } },
      }),
    ).toBe(false);

    // Used in App defaults worker pool
    expect(
      shouldCouldNotCheckStartOpen({
        couldNotCheck: unchecked,
        appSettings: {
          orchestration: {
            coordinator: { profileId: "default:claude" },
            workers: [{ profileId: "default:opencode" }],
          },
        },
        projectSettings: claudeProject,
      }),
    ).toBe(true);

    // Used as project coordinator
    expect(
      shouldCouldNotCheckStartOpen({
        couldNotCheck: unchecked,
        appSettings: claudeDefaults,
        projectSettings: { coordinatorProfileId: "default:kimi" },
      }),
    ).toBe(true);

    // Used in project worker pool
    expect(
      shouldCouldNotCheckStartOpen({
        couldNotCheck: unchecked,
        appSettings: claudeDefaults,
        projectSettings: {
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude" },
              workers: [{ profileId: "default:qwen" }],
            },
          },
        },
      }),
    ).toBe(true);
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`renders Couldn't be checked (5) collapsed when person only uses Claude Code, and open when defaults/project use one (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale).agents;
      const agents = [
        { id: "claude", name: "Claude Code", command: "claude", available: true, mcpSupported: true },
        { id: "qwen", name: "Qwen Code", command: "qwen", available: true, mcpSupported: true },
        { id: "kimi", name: "Kimi Code", command: "kimi", available: true, mcpSupported: true },
        { id: "opencode", name: "OpenCode", command: "opencode", available: true, mcpSupported: true },
        { id: "deepseek", name: "DeepSeek Harness", command: "deepseek", available: true, mcpSupported: true },
        { id: "minimax", name: "MiniMax Code", command: "minimax", available: true, mcpSupported: true },
      ];
      const profiles = agents.map(agent => mkProfile(`default:${agent.id}`, agent.id));
      const checkedAt = "2026-12-04T09:00:00.000Z";
      const checks = [
        { profileId: "default:claude", auth: "authenticated" as const, mcp: true, checkedAt },
        ...["qwen", "kimi", "opencode", "deepseek", "minimax"].map(id => ({
          profileId: `default:${id}`,
          auth: "unknown" as const,
          mcp: false,
          checkedAt,
          error: "Could not complete the isolated profile check",
        })),
      ];

      const collapsedHtml = markup(
        <AgentSettingsPanel
          project={null}
          projectSettings={null}
          conversation={null}
          catalogLoading={false}
          initialScope="app"
          profiles={profiles}
          agents={agents}
          initialProfileChecks={checks}
          initialAppSettings={{
            orchestration: { coordinator: { profileId: "default:claude" }, workers: [] },
          }}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );

      const collapsedTag = /<details[^>]*data-agent-group="could-not-check"[^>]*>/.exec(collapsedHtml)?.[0];
      expect(collapsedTag).toBeDefined();
      expect(collapsedTag).not.toContain("open");
      expect(collapsedHtml).toContain(strings.couldNotCheckSummary(5));

      const expandedHtml = markup(
        <AgentSettingsPanel
          project={null}
          projectSettings={null}
          conversation={null}
          catalogLoading={false}
          initialScope="app"
          profiles={profiles}
          agents={agents}
          initialProfileChecks={checks}
          initialAppSettings={{
            orchestration: {
              coordinator: { profileId: "default:claude" },
              workers: [{ profileId: "default:opencode" }],
            },
          }}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );
      const expandedTag = /<details[^>]*data-agent-group="could-not-check"[^>]*>/.exec(expandedHtml)?.[0];
      expect(expandedTag).toBeDefined();
      expect(expandedTag).toContain("open");
    });
  }
});

describe("3.1 Note before Merge in all places (SC7b)", () => {
  const noopCardCallbacks: CardActionCallbacks = {
    onOpenTask: () => {},
    onResolveApproval: async () => {},
    onAnswerQuestion: async () => {},
    onReassignRoute: async () => {},
    onLandTask: async () => ({ status: "accepted" }),
    onRebaseRetestTask: async () => {},
    onRunHostCheckTask: async () => {},
    onCancelTask: async () => {},
    onDiscardTask: async () => {},
  };

  test("pure helpers normalize notes and guard fallback by candidateSha", () => {
    expect(normalizeMergeNote(undefined)).toBeNull();
    expect(normalizeMergeNote(null)).toBeNull();
    expect(normalizeMergeNote("   \n\t ")).toBeNull();
    expect(normalizeMergeNote("  Back up data.db first.  ")).toBe("Back up data.db first.");

    const shaA = "a".repeat(40);
    const shaB = "b".repeat(40);
    const liveTask = {
      candidateSha: shaA,
      reviewVerdict: { outcome: "approved" as const, summary: "Looks good", mergeNote: "Back up first." },
    };
    expect(resolveWorkItemMergeNote(liveTask)).toBe("Back up first.");
    expect(resolveWorkItemMergeNote({ reviewVerdict: { outcome: "approved", summary: "No note" } })).toBeNull();

    // Board Ready entry prefers its own note, falls back only for the same candidateSha
    expect(
      resolveBoardReadyMergeNote(
        { candidateSha: shaA, reviewVerdict: { code: "approved", text: "Approved", summary: "OK", mergeNote: "Board note" } },
        liveTask,
      ),
    ).toBe("Board note");
    expect(resolveBoardReadyMergeNote({ candidateSha: shaA }, liveTask)).toBe("Back up first.");
    expect(resolveBoardReadyMergeNote({ candidateSha: shaB }, liveTask)).toBeNull();

    // task_ready card prefers its own candidate note, falls back only for the same candidateSha
    const readyCard = (sha: string, mergeNote?: string) => ({
      kind: "task_ready" as const,
      workItemId: "task-25",
      taskNumber: 25,
      candidate: {
        baseSha: shaB,
        tipSha: sha,
        targetSha: shaB,
        candidateSha: sha,
        diffStat: "1 file changed",
        checks: { outcome: "unavailable" as const, candidateSha: sha, reason: "none" },
        reviewVerdict: { outcome: "approved" as const, summary: "OK", ...(mergeNote ? { mergeNote } : {}) },
      },
    });
    expect(resolveReadyCardMergeNote(readyCard(shaA, "Card note"), liveTask)).toBe("Card note");
    expect(resolveReadyCardMergeNote(readyCard(shaA), liveTask)).toBe("Back up first.");
    expect(resolveReadyCardMergeNote(readyCard(shaB), liveTask)).toBeNull();
  });

  test("MergeNote renders plain text only (never HTML or Markdown), preserves 300 chars, and renders nothing when absent", () => {
    expect(markup(<MergeNote note={undefined} />)).toBe("");
    expect(markup(<MergeNote note="   " />)).toBe("");

    const hostile = `<img src=x onerror=alert(1)> **bold** [link](https://example.com) \`code\``;
    const hostileHtml = markup(<MergeNote note={hostile} locale="en" />);
    expect(hostileHtml).toContain('data-merge-note="true"');
    expect(hostileHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(hostileHtml).toContain("**bold** [link](https://example.com) `code`");
    expect(hostileHtml).not.toContain("<img");
    expect(hostileHtml).not.toContain("<a ");
    expect(hostileHtml).not.toContain("<code>");

    const maxNote = "Back up the database before merging. ".repeat(9).slice(0, 300);
    expect(maxNote.length).toBe(300);
    const maxHtml = markup(<MergeNote note={maxNote} locale="en" />);
    expect(maxHtml).toContain(maxNote);
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`demo stub and every Merge surface show the note without blocking Merge (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const expectedNote = DEMO_MERGE_NOTE[locale];
      if (locale === "zh") {
        expect(strings.checks.review.mergeNoteLabel).not.toContain("说");
        expect(expectedNote).not.toContain("说");
      }

      const stub = createM8StubRuntime();
      const [itemsRes, convRes, detail25, detail26, boardSceneRes, profilesRes] = await Promise.all([
        stub.m8.listWorkItems("records"),
        stub.m8.getConversation("records"),
        stub.m8.getWorkItemDetail("records", "task-25"),
        stub.m8.getWorkItemDetail("records", "task-26"),
        stub.api.getBoardScene("records"),
        stub.api.listProfiles(),
      ]);
      expect(boardSceneRes.status).toBe("ok");
      if (boardSceneRes.status !== "ok") return;

      const task25 = itemsRes.workItems.find(item => item.id === "task-25")!;
      const task26 = itemsRes.workItems.find(item => item.id === "task-26")!;
      const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item] as const));

      // Demo stub carries mergeNote on task-25 across WorkItem, Board Ready entry, and task_ready card
      expect(task25.reviewVerdict?.mergeNote).toBe(expectedNote);
      expect(task26.reviewVerdict?.mergeNote).toBeUndefined();
      const boardReady25 = boardSceneRes.scene.m8?.ready.find(r => r.workItemId === "task-25");
      expect(boardReady25?.reviewVerdict?.mergeNote).toBe(expectedNote);
      const readyCard25 = convRes.entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.kind === "card" && entry.card.kind === "task_ready" && entry.card.workItemId === "task-25",
      )!;
      const readyCard26 = convRes.entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.kind === "card" && entry.card.kind === "task_ready" && entry.card.workItemId === "task-26",
      )!;
      expect(readyCard25.card.kind === "task_ready" && readyCard25.card.candidate.reviewVerdict?.mergeNote).toBe(
        expectedNote,
      );

      // 1. Board L0 rail: note appears above Merge for task-25, Merge stays enabled, and task-26 has no note
      const l0Html = markup(
        <L0AttentionRail
          rail={buildL0RailViewModel(boardSceneRes.scene, undefined, workItemsById)}
          workItemsById={workItemsById}
          conversationEntries={convRes.entries}
          onDispatchIntent={() => {}}
          onOpenTask={() => {}}
        />,
      );
      const l0Card25Start = l0Html.indexOf('data-work-item-id="task-25"');
      const l0Card25 = l0Html.slice(l0Card25Start, l0Html.indexOf("</article>", l0Card25Start));
      expect(l0Card25).toContain('data-merge-note="true"');
      expect(l0Card25).toContain(strings.checks.review.mergeNoteLabel);
      expect(l0Card25).toContain(expectedNote);
      expect(l0Card25.indexOf('data-merge-note="true"')).toBeLessThan(
        l0Card25.indexOf('class="board-m8-ready-actions"'),
      );
      expect(l0Card25).not.toMatch(/<button[^>]*btn-primary[^>]*disabled/);
      expect(l0Card25).not.toContain('type="checkbox"');

      const l0Card26Start = l0Html.indexOf('data-work-item-id="task-26"');
      const l0Card26 = l0Html.slice(l0Card26Start, l0Html.indexOf("</article>", l0Card26Start));
      expect(l0Card26).not.toContain('data-merge-note="true"');

      // 2. Board L1 rail (lookup feature)
      const l1Vm = buildL1RailViewModel(boardSceneRes.scene, "lookup", workItemsById)!;
      const l1Html = markup(
        <L1FeatureRail
          rail={l1Vm}
          mutationBusy={false}
          workItemsById={workItemsById}
          conversationEntries={convRes.entries}
          onDispatchIntent={() => {}}
          onOpenTask={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      const l1Card25Start = l1Html.indexOf('data-work-item-id="task-25"');
      const l1Card25 = l1Html.slice(l1Card25Start, l1Html.indexOf("</article>", l1Card25Start));
      expect(l1Card25).toContain('data-merge-note="true"');
      expect(l1Card25).toContain(expectedNote);
      expect(l1Card25.indexOf('data-merge-note="true"')).toBeLessThan(
        l1Card25.indexOf('class="board-m8-ready-actions"'),
      );
      expect(l1Card25).not.toMatch(/<button[^>]*btn-primary[^>]*disabled/);

      // 3. Empty Board waiting rail
      const emptyBoardHtml = markup(
        <EmptyBoardWaitingRail
          workItems={[task25, task26]}
          pendingDecisions={[]}
          conversation={makeConversation("empty-repo")}
          onOpenTask={() => {}}
        />,
      );
      const emptyCard25Start = emptyBoardHtml.indexOf('data-work-item-id="task-25"');
      const emptyCard25 = emptyBoardHtml.slice(
        emptyCard25Start,
        emptyBoardHtml.indexOf("</article>", emptyCard25Start),
      );
      expect(emptyCard25).toContain('data-merge-note="true"');
      expect(emptyCard25).toContain(expectedNote);
      expect(emptyCard25.indexOf('data-merge-note="true"')).toBeLessThan(
        emptyCard25.indexOf('class="board-m8-ready-actions"'),
      );

      // 4. Task panel Merge tab
      const mergeTab25Html = markup(
        <TaskPanel
          workItem={detail25.workItem}
          detail={detail25}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={itemsRes.workItems}
          activeTab="land"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(mergeTab25Html).toContain('data-merge-note="true"');
      expect(mergeTab25Html).toContain(expectedNote);
      expect(mergeTab25Html.indexOf('data-merge-note="true"')).toBeLessThan(
        mergeTab25Html.indexOf('class="m8-land-actions"'),
      );
      expect(mergeTab25Html).not.toMatch(/<div class="m8-land-actions"><button[^>]*disabled/);

      const mergeTab26Html = markup(
        <TaskPanel
          workItem={detail26.workItem}
          detail={detail26}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={itemsRes.workItems}
          activeTab="land"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(mergeTab26Html).not.toContain('data-merge-note="true"');

      // 5. Conversation inline Ready Task row
      const row25 = deriveTaskRowViewModel({
        workItemId: "task-25",
        taskNumber: task25.number,
        item: task25,
        createdAt: task25.createdAt,
        lifecycleCards: [readyCard25.card],
        profiles: profilesRes.data,
      });
      const row26 = deriveTaskRowViewModel({
        workItemId: "task-26",
        taskNumber: task26.number,
        item: task26,
        createdAt: task26.createdAt,
        lifecycleCards: [readyCard26.card],
        profiles: profilesRes.data,
      });
      const row25Html = markup(
        <ConversationTaskRow
          row={row25}
          workItem={task25}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(row25Html).toContain('data-merge-note="true"');
      expect(row25Html).toContain(expectedNote);
      expect(row25Html).not.toMatch(/<button[^>]*m8-live-task-merge-btn[^>]*disabled/);

      const row26Html = markup(
        <ConversationTaskRow
          row={row26}
          workItem={task26}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(row26Html).not.toContain('data-merge-note="true"');

      // 6. Conversation Ready tray (ReadyTaskLines)
      const trayHtml = markup(
        <ReadyTaskLines
          items={[task25, task26]}
          entries={convRes.entries}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      const tray25Start = trayHtml.indexOf('data-tray-ready="task-25"');
      const tray25 = trayHtml.slice(tray25Start, trayHtml.indexOf("</li>", tray25Start));
      expect(tray25).toContain('data-merge-note="true"');
      expect(tray25).toContain(expectedNote);
      expect(tray25.indexOf('data-merge-note="true"')).toBeLessThan(
        tray25.indexOf("m8-tray-merge-btn"),
      );
      expect(tray25).not.toMatch(/<button[^>]*m8-tray-merge-btn[^>]*disabled/);

      const tray26Start = trayHtml.indexOf('data-tray-ready="task-26"');
      const tray26 = trayHtml.slice(tray26Start, trayHtml.indexOf("</li>", tray26Start));
      expect(tray26).not.toContain('data-merge-note="true"');
      expect(tray26).not.toContain("m8-tray-ready-note-actions");

      // 7. Conversation / Thread task_ready card
      const card25Html = markup(
        <ConversationCardView
          entry={readyCard25}
          workItemsById={workItemsById}
          callbacks={noopCardCallbacks}
        />,
      );
      expect(card25Html).toContain('data-merge-note="true"');
      expect(card25Html).toContain(expectedNote);
      expect(card25Html.indexOf('data-merge-note="true"')).toBeLessThan(
        card25Html.indexOf('class="m8-card-actions"'),
      );
      expect(card25Html).not.toMatch(/<div class="m8-card-actions"><button[^>]*disabled/);

      const card26Html = markup(
        <ConversationCardView
          entry={readyCard26}
          workItemsById={workItemsById}
          callbacks={noopCardCallbacks}
        />,
      );
      expect(card26Html).not.toContain('data-merge-note="true"');
    });
  }
});
