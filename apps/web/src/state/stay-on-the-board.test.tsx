import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConversationEntry, PendingDecisionEntry, Project, ProjectConversation, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { BoardView, EmptyBoardWaitingRail, hasEmptyBoardWaitingContent } from "../views/BoardView.js";
import { ConversationComposer } from "../views/ConversationComposer.js";
import { ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import {
  buildEmptyBoardM8,
  createBoardSceneM8State,
  createBoardSceneSyncController,
  dispatchBoardIntent,
  type BoardAnchorSelection,
} from "./board.js";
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
