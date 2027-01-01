import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProjectConversation, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { ConversationComposer } from "../views/ConversationComposer.js";
import { ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { dispatchBoardIntent, type BoardAnchorSelection } from "./board.js";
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
