import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  projectConversationSchema,
  type ConversationEntry,
  type Project,
} from "@ygg/protocol";
import {
  buildDemoAnsweredLongQuestion,
  createM8StubRuntime,
  DEMO_ANSWERED_HELD_QUESTION_ID,
  DEMO_ANSWERED_LONG_QUESTION_ID,
  DEMO_ANSWERED_NEWEST_MSG_ID,
  parseDemoConfig,
} from "../api/m8-stub.js";
import {
  getStrings,
  setUiLocale,
  STRINGS_EN,
  STRINGS_ZH,
  type UiLocale,
} from "../i18n/strings.js";
import { CollapsedQaLine, ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { MergedTasksLine } from "../views/BoardTruth.js";
import { SidebarContent, SidebarView } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { WaitingClockContext } from "../views/WaitingTime.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import {
  captureTranscriptReadingAnchor,
  createConversationScrollState,
  reduceTranscriptResize,
  resolveAnchoredScrollTop,
} from "./conversation-scroll.js";
import {
  buildConversationTimeline,
  firstQuestionSummaryLine,
} from "./m8-legibility.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import {
  formatProjectDisplayName,
  resolveProjectParentLabels,
} from "./project-labels.js";

afterEach(() => setUiLocale("en"));

const noopCards: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

const noopDispatchM8 = async () => ({ ok: true as const, kind: "opened" as const });

function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

describe("heard-at-once 2.1: queuedMessage copy", () => {
  test("uses exact EN and ZH wording while keeping held and stopped texts unchanged", () => {
    expect(STRINGS_EN.conversation.queuedMessage).toBe("Queued, the coordinator gets to it soon");
    expect(STRINGS_ZH.conversation.queuedMessage).toBe("已排队，主 Agent 很快会看到");
    expect(STRINGS_ZH.conversation.queuedMessage).not.toContain("说");
    expect(STRINGS_ZH.conversation.queuedMessage).not.toContain("协调器");
    expect(STRINGS_EN.conversation.heldMessage).toBe("Held, goes along with your next message");
    expect(STRINGS_ZH.conversation.heldMessage).toBe("已留着，随你下一条消息一起处理");
    expect(STRINGS_EN.conversation.stoppedMessage).toBe("Stopped, won't be answered");
    expect(STRINGS_ZH.conversation.stoppedMessage).toBe("已停止，不会再回答");
  });

  test.each(["en", "zh"] as UiLocale[])(
    "renders the queued line in ConversationView while running and drops it when delivered (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const stub = createM8StubRuntime({ coordinator: "running-queued" });
      const { conversation, entries } = await stub.m8.getConversation("records");

      const runningHtml = renderToStaticMarkup(
        <ConversationView
          conversation={conversation}
          entries={entries}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCards}
        />,
      );
      expect(runningHtml).toContain('data-message-queued="true"');
      expect(plainText(runningHtml)).toContain(strings.conversation.queuedMessage);

      // Once delivered (not in waitingMessageIds), the queued line disappears.
      const deliveredHtml = renderToStaticMarkup(
        <ConversationView
          conversation={{ ...conversation, waitingMessageIds: [] }}
          entries={entries}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCards}
        />,
      );
      expect(deliveredHtml).not.toContain('data-message-queued="true"');
    },
  );
});

describe("heard-at-once 2.2: collapsed answered Q/A entry", () => {
  test("picks the first non-empty question line that isn't a fence or horizontal rule", () => {
    expect(firstQuestionSummaryLine("Case sensitive search?")).toBe("Case sensitive search?");
    expect(
      firstQuestionSummaryLine(
        [
          "",
          "   ",
          "### Plan for **annual view**",
          "",
          "1. First step of the twenty-line plan",
          "2. Second step with `code`",
        ].join("\n"),
      ),
    ).toBe("### Plan for **annual view**");

    expect(
      firstQuestionSummaryLine(["---", "***", "- - -", "```ts", "Confirm rollout?"].join("\r\n")),
    ).toBe("Confirm rollout?");

    expect(firstQuestionSummaryLine("~~~\n___\nPick option A or B?")).toBe("Pick option A or B?");
    expect(firstQuestionSummaryLine("\u001b[31mRed heading\u001b[0m\nLine two")).toBe("Red heading");
    expect(firstQuestionSummaryLine("   \n\n")).toBe("");
    expect(firstQuestionSummaryLine("---")).toBe("---");
  });

  test("styles the collapsed question for single-line CSS ellipsis and lets the answer follow", () => {
    const css = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(css).toMatch(/\.m8-qa-text\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/su);
    expect(css).toMatch(
      /\.m8-qa-question\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/su,
    );
    expect(css).toMatch(/\.m8-qa-answer\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/su);
  });

  test.each(["en", "zh"] as UiLocale[])(
    "shows first line + answer structure while closed, keeps stopped/held marks visible, and renders full Markdown when open (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const copy = buildDemoAnsweredLongQuestion(locale);
      const entries: ConversationEntry[] = [
        conversationEntrySchema.parse({
          id: "q-long",
          projectId: "records",
          seq: 1,
          createdAt: "2026-12-07T10:00:00.000Z",
          kind: "card",
          card: {
            kind: "question",
            sessionId: "coord-1",
            text: copy.longQuestion,
            resolution: {
              status: "answered",
              messageId: "a-long",
              resolvedAt: "2026-12-07T10:01:00.000Z",
            },
          },
        }),
        conversationEntrySchema.parse({
          id: "a-long",
          projectId: "records",
          seq: 2,
          createdAt: "2026-12-07T10:01:00.000Z",
          kind: "message",
          message: { role: "user", text: copy.longAnswer, anchors: [], questionCardId: "q-long" },
        }),
        conversationEntrySchema.parse({
          id: "q-held",
          projectId: "records",
          seq: 3,
          createdAt: "2026-12-07T10:02:00.000Z",
          kind: "card",
          card: {
            kind: "question",
            sessionId: "coord-1",
            text: `---\n${copy.heldQuestion.replace("\n", " [spec](https://example.com/spec)\n")}`,
            resolution: {
              status: "answered",
              messageId: "a-held",
              resolvedAt: "2026-12-07T10:03:00.000Z",
            },
          },
        }),
        conversationEntrySchema.parse({
          id: "a-held",
          projectId: "records",
          seq: 4,
          createdAt: "2026-12-07T10:03:00.000Z",
          kind: "message",
          message: {
            role: "user",
            text: copy.heldAnswer,
            anchors: [],
            questionCardId: "q-held",
            held: true,
          },
        }),
        conversationEntrySchema.parse({
          id: "q-stopped",
          projectId: "records",
          seq: 5,
          createdAt: "2026-12-07T10:04:00.000Z",
          kind: "card",
          card: {
            kind: "question",
            sessionId: "coord-1",
            text: `${copy.longQuestion}\n<script>bad()</script>`,
            resolution: {
              status: "answered",
              messageId: "a-stopped",
              resolvedAt: "2026-12-07T10:05:00.000Z",
            },
          },
        }),
        conversationEntrySchema.parse({
          id: "a-stopped",
          projectId: "records",
          seq: 6,
          createdAt: "2026-12-07T10:05:00.000Z",
          kind: "message",
          message: {
            role: "user",
            text: copy.longAnswer,
            anchors: [],
            questionCardId: "q-stopped",
            stopped: true,
          },
        }),
      ];

      const timeline = buildConversationTimeline({ entries, workItems: [] });
      const qaItems = timeline.filter(
        (item): item is Extract<(typeof timeline)[number], { kind: "qa_line" }> =>
          item.kind === "qa_line",
      );
      expect(qaItems).toHaveLength(3);

      // Default closed render in ConversationView:
      const closedHtml = renderToStaticMarkup(
        <ConversationView
          conversation={projectConversationSchema.parse({
            projectId: "records",
            coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "idle" },
          })}
          entries={entries}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCards}
        />,
      );

      // Closed state uses native button with aria-expanded="false" (supports click, Enter, Space).
      expect(closedHtml).toContain('data-qa-expanded="false"');
      expect(closedHtml).toContain('aria-expanded="false"');
      expect(closedHtml).not.toContain('data-qa-expanded-body="true"');
      // Question and answer render as sibling spans inside .m8-qa-text, with inline Markdown and inert links.
      expect(closedHtml).toContain('<span class="m8-qa-question">');
      expect(closedHtml).toContain('<span class="m8-qa-answer">');
      expect(closedHtml).toContain("<strong>");
      expect(closedHtml).toContain('<span class="md-link-inert">spec</span>');
      expect(closedHtml).not.toContain("<a ");
      // First line + answer appear, while step 12 of the plan does NOT appear while closed.
      expect(plainText(closedHtml)).toContain(copy.longAnswer);
      expect(plainText(closedHtml)).toContain(copy.heldAnswer);
      expect(plainText(closedHtml)).not.toContain(locale === "zh" ? "检查步骤 12" : "Step 12");
      // Held and stopped marks stay visible while closed.
      expect(closedHtml).toContain('data-message-held="true"');
      expect(plainText(closedHtml)).toContain(strings.conversation.heldMessage);
      expect(closedHtml).toContain('data-message-stopped="true"');
      expect(plainText(closedHtml)).toContain(strings.conversation.stoppedMessage);

      // Expanded render of the long question renders full Markdown (headings, list, link, escaped HTML).
      const expandedHtml = renderToStaticMarkup(
        <CollapsedQaLine item={qaItems[2]!} expanded={true} onToggle={() => {}} />,
      );
      expect(expandedHtml).toContain('data-qa-expanded="true"');
      expect(expandedHtml).toContain('aria-expanded="true"');
      expect(expandedHtml).toContain('data-qa-expanded-body="true"');
      expect(expandedHtml).toContain('class="md-heading md-h3"');
      expect(expandedHtml).toContain('class="md-list"');
      expect(expandedHtml).toContain('href="https://example.com/annual-spec"');
      expect(expandedHtml).toContain('target="_blank"');
      expect(plainText(expandedHtml)).toContain(locale === "zh" ? "检查步骤 12" : "Step 12");
      expect(expandedHtml).not.toMatch(/<script\b/i);
      expect(expandedHtml).toContain("&lt;script&gt;bad()&lt;/script&gt;");
      expect(expandedHtml).toContain('data-message-stopped="true"');
    },
  );

  test("expanding a Q/A keeps stickToBottom when at the bottom and keeps reading anchor when scrolled up", () => {
    // At the bottom: scrollHeight grows from 900 -> 1400 while scrollTop stays at 400.
    const bottomState = { stickToBottom: true, lastScrollTop: 400 };
    const afterExpandAtBottom = reduceTranscriptResize(
      bottomState,
      { clientWidth: 800, clientHeight: 500, scrollHeight: 900 },
      { clientWidth: 800, clientHeight: 500, scrollTop: 400, scrollHeight: 1400 },
    );
    expect(afterExpandAtBottom.stickToBottom).toBe(true);

    // Scrolled up: expanding an entry stays unstuck and preserves the reading anchor.
    const upState = { ...createConversationScrollState(), stickToBottom: false, lastScrollTop: 120 };
    const afterExpandUp = reduceTranscriptResize(
      upState,
      { clientWidth: 800, clientHeight: 500, scrollHeight: 900 },
      { clientWidth: 800, clientHeight: 500, scrollTop: 120, scrollHeight: 1400 },
    );
    expect(afterExpandUp.stickToBottom).toBe(false);

    const anchor = captureTranscriptReadingAnchor(
      [{ id: "qa:q-long", viewportTop: 40, viewportBottom: 70 }],
      120,
    );
    expect(
      resolveAnchoredScrollTop(anchor, 40, {
        scrollTop: 120,
        scrollHeight: 1400,
        clientHeight: 500,
      }),
    ).toBeNull();
  });
});

describe("heard-at-once 2.3: Board and TaskPanel omit also-touched lines", () => {
  test("removes unused alsoTouches string from EN and ZH catalogs", () => {
    expect("alsoTouches" in STRINGS_EN.boardStatus).toBe(false);
    expect("alsoTouches" in STRINGS_ZH.boardStatus).toBe(false);
  });

  test.each(["en", "zh"] as UiLocale[])(
    "omits also-touched on running and merged Tasks even when protocol scene carries alsoTouched (%s)",
    async locale => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ merged: "recent" });
      const nowMs = stub.now();
      const [sceneRes, { workItems }] = await Promise.all([
        stub.api.getBoardScene("records"),
        stub.m8.listWorkItems("records"),
      ]);
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") throw new Error("expected board scene");
      const scene = sceneRes.scene;
      expect(scene.m8?.alsoTouched?.length).toBeGreaterThan(0);

      const mergedLineHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <MergedTasksLine
            tasks={scene.m8?.mergedTasks ?? []}
            onDispatchM8={noopDispatchM8}
            locale={locale}
            defaultExpanded={true}
          />
        </WaitingClockContext.Provider>,
      );
      expect(mergedLineHtml).not.toContain("data-also-touched");
      expect(plainText(mergedLineHtml)).not.toContain("Also touches");
      expect(plainText(mergedLineHtml)).not.toContain("也改动了");

      const l0Html = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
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
          />
        </WaitingClockContext.Provider>,
      );
      expect(l0Html).not.toContain("data-also-touched");

      const auditL1 = buildL1RailViewModel(scene, "audit-log")!;
      const l1Html = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L1FeatureRail
            rail={auditL1}
            scene={scene}
            mutationBusy={false}
            onDispatchIntent={() => {}}
            onJumpToSession={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(l1Html).not.toContain("data-also-touched");

      const task5 = workItems.find(item => item.id === "recent-5")!;
      const detail = await stub.m8.getWorkItemDetail("records", task5.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task5}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
          boardScene={scene}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={true}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCards}
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).not.toContain("data-also-touched");
      expect(plainText(panelHtml)).not.toContain("Also touches");
      expect(plainText(panelHtml)).not.toContain("也改动了");
    },
  );
});

describe("heard-at-once 2.4: same-name projects show parent folder in sidebar and icon rail", () => {
  test("computes shortest distinguishing parent suffix only for colliding project names", () => {
    const labels = resolveProjectParentLabels([
      { id: "r", name: "records", path: "/workspace/records" },
      { id: "m-o", name: "money", path: "/Users/kwang/projects/o/money" },
      { id: "m-p", name: "money", path: "/Users/kwang/projects/p/money" },
      { id: "a-w", name: "api", path: "/workspace/work/app/api" },
      { id: "a-p", name: "api", path: "/workspace/personal/app/api" },
      { id: "a-s", name: "api", path: "/workspace/solo/api" },
    ]);
    expect(labels.has("r")).toBe(false);
    expect(labels.get("m-o")).toBe("o/");
    expect(labels.get("m-p")).toBe("p/");
    expect(labels.get("a-w")).toBe("work/app/");
    expect(labels.get("a-p")).toBe("personal/app/");
    expect(labels.get("a-s")).toBe("solo/");

    // Handles prefix paths, root-level projects, and Windows separators.
    const edgeLabels = resolveProjectParentLabels([
      { id: "root", name: "app", path: "/app" },
      { id: "sub", name: "app", path: "/p/app" },
      { id: "w1", name: "notes", path: "C:\\work\\o\\notes" },
      { id: "w2", name: "notes", path: "C:\\work\\p\\notes" },
    ]);
    expect(edgeLabels.get("root")).toBe("/");
    expect(edgeLabels.get("sub")).toBe("p/");
    expect(edgeLabels.get("w1")).toBe("o/");
    expect(edgeLabels.get("w2")).toBe("p/");
    expect(formatProjectDisplayName("money", "p/")).toBe("p/money");
    expect(formatProjectDisplayName("records", null)).toBe("records");
  });

  test.each(["en", "zh"] as UiLocale[])(
    "renders muted parent beside colliding names, omits it for unique names, and updates accessible name + icon rail tooltip (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const projects: Project[] = [
        { id: "records", name: "Records", path: "/workspace/records", addedAt: "2026-12-03T09:00:00.000Z" },
        { id: "money-o", name: "money", path: "/workspace/o/money", addedAt: "2026-12-03T09:10:00.000Z" },
        {
          id: "money-p",
          name: "money",
          path: "/workspace/p/money",
          addedAt: "2026-12-03T09:11:00.000Z",
          waiting: { approvals: 1, questions: 0, ready: 0 },
        },
        { id: "api-work", name: "api", path: "/workspace/work/app/api", addedAt: "2026-12-03T09:12:00.000Z" },
        { id: "api-personal", name: "api", path: "/workspace/personal/app/api", addedAt: "2026-12-03T09:13:00.000Z" },
      ];
      const taskGroups = groupWorkItemsForSidebar([]);

      const expandedHtml = renderToStaticMarkup(
        <SidebarContent
          projects={projects}
          selectedProjectId="records"
          taskGroups={taskGroups}
          selectedTaskId={null}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onOpenSettings={() => {}}
          onCollapse={() => {}}
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(expandedHtml).toContain('data-project-parent="o/"');
      expect(expandedHtml).toContain('data-project-parent="p/"');
      expect(expandedHtml).toContain('data-project-parent="work/app/"');
      expect(expandedHtml).toContain('data-project-parent="personal/app/"');
      expect(expandedHtml).not.toContain('data-project-parent="workspace/"');
      expect(expandedHtml).toContain('aria-label="o/money"');
      expect(expandedHtml).toContain(`aria-label="p/money · ${strings.waiting.project(1)}"`);
      expect(expandedHtml).toContain('aria-label="work/app/api"');
      expect(expandedHtml).toContain('aria-label="personal/app/api"');

      // Icon rail tooltip and accessible name include the disambiguating parent folder.
      const railHtml = renderToStaticMarkup(
        <SidebarView
          projects={projects}
          selectedProjectId="records"
          taskGroups={taskGroups}
          selectedTaskId={null}
          sidebarMode="rail"
          canToggleExpandInPlace={false}
          onToggleExpandInPlace={() => {}}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onOpenSettings={() => {}}
          connectionStatus="Connected"
          isDemoMode={true}
          drawerOpen={false}
          onSetDrawerOpen={() => {}}
        />,
      );
      const expectedRailLabel = `p/money · ${strings.waiting.project(1)}`;
      expect(railHtml).toContain(`data-rail-project="money-p"`);
      expect(railHtml).toContain(`title="${expectedRailLabel}"`);
      expect(railHtml).toContain(`aria-label="${expectedRailLabel}"`);
    },
  );
});

describe("heard-at-once 2.5: demo URL parsing and stub states", () => {
  test.each(["en", "zh"] as UiLocale[])(
    "parses and seeds decisions=answered-long and projects=same-name (%s)",
    async locale => {
      setUiLocale(locale);
      const parsed = parseDemoConfig("?demo=m8&decisions=answered-long&projects=same-name");
      expect(parsed?.board).toEqual({
        decisions: "answered-long",
        projects: "same-name",
      });

      const stub = createM8StubRuntime(parsed!.board);
      const [{ data: projects }, conv] = await Promise.all([
        stub.api.listProjects(),
        stub.m8.getConversation("records"),
      ]);
      const moneyProjects = projects.filter(p => p.name === "money");
      expect(moneyProjects).toHaveLength(2);
      expect(moneyProjects.map(p => p.path)).toEqual(["/workspace/o/money", "/workspace/p/money"]);
      expect(projects.find(p => p.id === "money-p")?.waiting?.approvals).toBe(1);

      expect(conv.entries.some(e => e.id === DEMO_ANSWERED_LONG_QUESTION_ID)).toBe(true);
      expect(conv.entries.some(e => e.id === DEMO_ANSWERED_HELD_QUESTION_ID)).toBe(true);
      expect(conv.entries.some(e => e.id === DEMO_ANSWERED_NEWEST_MSG_ID)).toBe(true);
    },
  );
});
