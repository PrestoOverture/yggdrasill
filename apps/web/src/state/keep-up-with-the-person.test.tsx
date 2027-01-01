import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  workItemSchema,
  type BoardM8Decision,
  type ConversationCardEntry,
  type PendingDecisionEntry,
  type WorkItem,
} from "@ygg/protocol";
import {
  buildDemoLongQuestionProposal,
  createM8StubRuntime,
  DEMO_LONG_QUESTION_ID,
  parseDemoConfig,
} from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  createConversationScrollState,
  recordProgrammaticScrollToBottom,
  reduceTranscriptResize,
  reduceTranscriptScroll,
} from "./conversation-scroll.js";
import { deriveCardActions, isSelfTaskCard } from "./m8-cards.js";
import {
  BOARD_FOCUS_FALLBACKS,
  CONVERSATION_FOCUS_FALLBACKS,
  RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR,
  shouldCloseRightPanelOnEscape,
  updateTaskMessageDraft,
} from "./m8-layout.js";
import { buildDecisionsTrayViewModel, deriveTaskRowViewModel } from "./m8-legibility.js";
import {
  isLikelyLongQuestionText,
  measureQuestionScrollOverflow,
} from "./question-scroll.js";
import {
  createTaskActivityCoalescer,
  formatTaskActivityParts,
  formatTaskLastStep,
  TASK_ACTIVITY_COALESCE_MS,
  TASK_LAST_STEP_SILENT_MS,
  type TaskActivitySignalInput,
  type TaskActivitySnapshot,
} from "./task-activity.js";
import { BoardM8DecisionCard } from "../views/BoardM8Cards.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);

const noopCardCallbacks: CardActionCallbacks = {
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

function makeWorkItem(overrides: Partial<WorkItem> = {}): WorkItem {
  const state = overrides.state ?? "ready";
  const base = {
    id: "task-1",
    projectId: "records",
    number: 1,
    title: "Add query parser",
    brief: "Parse structured queries cleanly.",
    profileId: "default:codex",
    sessionId: "sess-w1",
    branch: "ygg/task-1",
    targetBranch: "main",
    featureIds: [],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:02:00.000Z",
    state,
    ...(state === "ready" || state === "landed"
      ? {
          baseSha: SHA_C,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_A,
          diffStat: " 1 file changed, 10 insertions(+)",
          checks: {
            outcome: "passed" as const,
            candidateSha: SHA_A,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0 as const,
            finishedAt: "2026-12-03T09:02:00.000Z",
            counts: { passed: 12, failed: 0, skipped: 0 },
          },
        }
      : {}),
    ...(state === "landed" ? { landedAt: "2026-12-03T09:05:00.000Z" } : {}),
    ...overrides,
  };
  return workItemSchema.parse(base);
}

const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");

afterEach(() => {
  setUiLocale("en");
});

describe("keep-up-with-the-person 2.1: reply field of a long question always in view", () => {
  it("measures vertical scroll overflow accurately across top, middle, bottom, and short content", () => {
    expect(
      measureQuestionScrollOverflow({ scrollTop: 0, scrollHeight: 120, clientHeight: 240 }),
    ).toEqual({ hasOverflow: false, hasMoreAbove: false, hasMoreBelow: false });

    expect(
      measureQuestionScrollOverflow({ scrollTop: 0, scrollHeight: 1200, clientHeight: 260 }),
    ).toEqual({ hasOverflow: true, hasMoreAbove: false, hasMoreBelow: true });

    expect(
      measureQuestionScrollOverflow({ scrollTop: 400, scrollHeight: 1200, clientHeight: 260 }),
    ).toEqual({ hasOverflow: true, hasMoreAbove: true, hasMoreBelow: true });

    expect(
      measureQuestionScrollOverflow({ scrollTop: 940, scrollHeight: 1200, clientHeight: 260 }),
    ).toEqual({ hasOverflow: true, hasMoreAbove: true, hasMoreBelow: false });

    expect(isLikelyLongQuestionText("Short question?")).toBe(false);
    expect(isLikelyLongQuestionText(buildDemoLongQuestionProposal("en"))).toBe(true);
    expect(isLikelyLongQuestionText(buildDemoLongQuestionProposal("zh"))).toBe(true);
  });

  it.each(["en", "zh"] as UiLocale[])(
    "renders a 60-line proposal inside a bounded scrollable body with an overflow cue and reply controls (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const proposal = buildDemoLongQuestionProposal(locale);
      expect(proposal.split("\n").length).toBe(60);
      if (locale === "zh") {
        expect(proposal).not.toContain("说");
        expect(proposal).toContain("主 Agent");
        expect(proposal).toContain("执行 Agent");
        expect(proposal).toContain("改动");
        expect(proposal).toContain("合并");
        expect(proposal).toContain("丢弃");
      }

      const longQuestionEntry: PendingDecisionEntry = {
        id: DEMO_LONG_QUESTION_ID,
        projectId: "records",
        seq: 42,
        createdAt: "2026-12-03T09:00:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: proposal,
          resolution: null,
        },
      };

      const shortQuestionEntry: PendingDecisionEntry = {
        id: "question-short-1",
        projectId: "records",
        seq: 43,
        createdAt: "2026-12-03T09:01:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: locale === "zh" ? "是否继续？" : "Should we continue?",
          resolution: null,
        },
      };

      // Pending decisions tray
      const trayVm = buildDecisionsTrayViewModel({
        pendingDecisions: [longQuestionEntry],
        workItems: [],
      });
      const trayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={trayVm}
          disconnected={false}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
        />,
      );
      expect(trayHtml).toContain('data-question-scroll="true"');
      expect(trayHtml).toContain('data-more-below="true"');
      expect(trayHtml).toContain('data-question-more-cue="true"');
      expect(trayHtml).toContain(strings.cards.questionMoreBelow);
      expect(trayHtml).toContain(`placeholder="${strings.cards.questionPlaceholder}"`);
      expect(trayHtml).toContain(`>${strings.cards.questionSubmit}</button>`);
      // Reply form comes AFTER the scroll wrapper so it stays pinned below the scrolled proposal.
      expect(trayHtml.indexOf("m8-question-scroll-wrap")).toBeLessThan(
        trayHtml.indexOf("m8-question-form"),
      );

      // Short question renders no overflow cue
      const shortTrayVm = buildDecisionsTrayViewModel({
        pendingDecisions: [shortQuestionEntry],
        workItems: [],
      });
      const shortTrayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={shortTrayVm}
          disconnected={false}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
        />,
      );
      expect(shortTrayHtml).toContain('data-more-below="false"');
      expect(shortTrayHtml).not.toContain('data-question-more-cue="true"');

      // Board rail question card also wraps long text in ScrollableQuestionText
      const boardDecision: BoardM8Decision = {
        cardId: DEMO_LONG_QUESTION_ID,
        kind: "question",
        question: proposal,
        text: proposal,
        since: "2026-12-03T09:00:00.000Z",
        featureIds: [],
        intent: {
          code: "answer_question",
          params: { cardId: DEMO_LONG_QUESTION_ID },
          enabled: true,
          disabledReason: null,
        },
      };
      const boardHtml = renderToStaticMarkup(
        <BoardM8DecisionCard
          decision={boardDecision}
          features={[]}
          boardLocale={locale}
          mutationBusy={false}
          onDispatchIntent={() => {}}
          onDispatchM8={async () => ({ ok: true, kind: "answered" })}
        />,
      );
      expect(boardHtml).toContain('data-question-scroll="true"');
      expect(boardHtml).toContain('data-more-below="true"');
      expect(boardHtml).toContain(strings.cards.questionMoreBelow);
      expect(boardHtml).toContain("m8-question-form");
    },
  );

  it("enforces CSS constraints keeping tray header unoverlapped and reply form pinned", () => {
    expect(shellCss).toMatch(/\.m8-decisions-tray\s*\{[^}]*overflow:\s*hidden;/su);
    expect(shellCss).toMatch(
      /\.m8-decisions-tray-bar\s*\{[^}]*flex-shrink:\s*0;[^}]*position:\s*relative;[^}]*z-index:\s*1;/su,
    );
    expect(shellCss).toMatch(
      /\.m8-question-scroll-body\s*\{[^}]*overflow-y:\s*auto;[^}]*max-height:/su,
    );
    expect(shellCss).toMatch(/\.m8-question-form\s*\{[^}]*flex-shrink:\s*0;/su);
  });

  it("exposes demo URL state decisions=long-question in EN and ZH", async () => {
    const config = parseDemoConfig("?demo=m8&decisions=long-question");
    expect(config?.board?.decisions).toBe("long-question");

    for (const locale of ["en", "zh"] as UiLocale[]) {
      setUiLocale(locale);
      const stub = createM8StubRuntime(config!.board);
      const conv = await stub.m8.getConversation("records");
      const openQuestions = conv.entries.filter(
        (entry): entry is ConversationCardEntry =>
          entry.kind === "card" && entry.card.kind === "question" && entry.card.resolution === null,
      );
      expect(openQuestions).toHaveLength(1);
      expect(openQuestions[0]!.id).toBe(DEMO_LONG_QUESTION_ID);
      if (openQuestions[0]!.card.kind === "question") {
        expect(openQuestions[0]!.card.text.split("\n").length).toBe(60);
      }
    }
  });
});

describe("keep-up-with-the-person 2.3 (first half): last finished step without 20s delay", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "shows the last finished step immediately at 0s and 5s without waiting 20s (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      expect(TASK_LAST_STEP_SILENT_MS).toBe(0);

      const nowMs = Date.parse("2026-12-03T09:02:05.000Z");
      const fiveSecAgo = "2026-12-03T09:02:00.000Z";
      const zeroSecAgo = "2026-12-03T09:02:05.000Z";
      const slightlyAheadClockSkew = "2026-12-03T09:02:05.500Z";

      expect(formatTaskLastStep({ kind: "edit", at: fiveSecAgo }, nowMs, strings)).toBe(
        locale === "zh" ? "上一步：改文件，5 秒前" : "Last step: edited files, 5s ago",
      );
      expect(formatTaskLastStep({ kind: "edit", at: zeroSecAgo }, nowMs, strings)).toBe(
        locale === "zh" ? "上一步：改文件，0 秒前" : "Last step: edited files, 0s ago",
      );
      // Small server clock skew ahead of client does not hide the step
      expect(formatTaskLastStep({ kind: "edit", at: slightlyAheadClockSkew }, nowMs, strings)).toBe(
        locale === "zh" ? "上一步：改文件，0 秒前" : "Last step: edited files, 0s ago",
      );

      const snapshot: TaskActivitySnapshot = {
        activity: "thinking",
        changedFiles: 4,
        lastStep: { kind: "edit", at: fiveSecAgo },
      };
      const parts = formatTaskActivityParts(snapshot, { nowMs, localeOrStrings: strings });
      expect(parts?.lastStepLabel).toBe(
        locale === "zh" ? "上一步：改文件，5 秒前" : "Last step: edited files, 5s ago",
      );

      const running = makeWorkItem({
        id: "task-2",
        number: 2,
        title: "Improve the help text",
        state: "working",
      });
      const row = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: snapshot,
        nowMs,
        strings,
      });
      const html = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={running}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(html).toContain('data-last-step="edit"');
      expect(html).toContain(parts!.lastStepLabel!);
    },
  );

  it("coalesces rapid step bursts so the Task row never flickers while clearing immediately", () => {
    let fakeNow = 1000;
    let nextTimerId = 1;
    const timers = new Map<number, { dueAt: number; fn: () => void }>();
    const committed: TaskActivitySignalInput[] = [];

    const coalescer = createTaskActivityCoalescer<number>({
      onCommit: signal => committed.push(signal),
      minIntervalMs: TASK_ACTIVITY_COALESCE_MS,
      now: () => fakeNow,
      setTimer: (fn, delayMs) => {
        const id = nextTimerId++;
        timers.set(id, { dueAt: fakeNow + delayMs, fn });
        return id;
      },
      clearTimer: id => {
        timers.delete(id);
      },
    });

    // Leading step commits immediately.
    coalescer.push({ projectId: "records", workItemId: "task-2", activity: "read" });
    expect(committed).toHaveLength(1);
    expect(committed[0]!.activity).toBe("read");

    // Four fast steps within 250ms coalesce instead of flickering the row 4 times.
    fakeNow = 1080;
    coalescer.push({
      projectId: "records",
      workItemId: "task-2",
      activity: "thinking",
      lastStep: { kind: "read", at: "2026-12-03T09:02:00.000Z" },
    });
    fakeNow = 1150;
    coalescer.push({ projectId: "records", workItemId: "task-2", activity: "edit", changedFiles: 2 });
    fakeNow = 1220;
    coalescer.push({
      projectId: "records",
      workItemId: "task-2",
      activity: "thinking",
      changedFiles: 2,
      lastStep: { kind: "edit", at: "2026-12-03T09:02:01.000Z" },
    });
    expect(committed).toHaveLength(1);
    expect(timers.size).toBe(1);

    // Once the dwell window elapses, the latest state commits cleanly.
    fakeNow = 1000 + TASK_ACTIVITY_COALESCE_MS;
    for (const [id, entry] of [...timers.entries()]) {
      if (entry.dueAt <= fakeNow) {
        timers.delete(id);
        entry.fn();
      }
    }
    expect(committed).toHaveLength(2);
    expect(committed[1]!.activity).toBe("thinking");
    expect(committed[1]!.lastStep?.kind).toBe("edit");

    // A pending update followed by `activity: null` cancels the timer and clears immediately.
    fakeNow += 50;
    coalescer.push({ projectId: "records", workItemId: "task-2", activity: "execute" });
    expect(timers.size).toBe(1);
    fakeNow += 20;
    coalescer.push({ projectId: "records", workItemId: "task-2", activity: null });
    expect(timers.size).toBe(0);
    expect(committed).toHaveLength(3);
    expect(committed[2]!.activity).toBeNull();
  });

  it("keeps Task row meta tabular and non-wrapping in CSS and supports tasks=recent-step demo", () => {
    expect(shellCss).toMatch(/\.m8-live-task-meta\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/su);
    expect(shellCss).toMatch(/\.m8-live-task-last-step\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/su);

    const config = parseDemoConfig("?demo=m8&tasks=recent-step");
    expect(config?.board?.tasks).toBe("recent-step");
    const stub = createM8StubRuntime(config!.board);
    const received: unknown[] = [];
    const disconnect = stub.connect(
      msg => {
        if (msg.type === "m8_task_activity") received.push(msg);
      },
      () => {},
    );
    disconnect();
    expect(received).toHaveLength(1);
    const signal = received[0] as { workItemId: string; activity: string; lastStep?: { kind: string; at: string } };
    expect(signal.workItemId).toBe("task-2");
    expect(signal.activity).toBe("thinking");
    expect(signal.lastStep?.kind).toBe("edit");
    const ageMs = stub.now() - Date.parse(signal.lastStep!.at);
    expect(ageMs).toBeGreaterThanOrEqual(5_000);
    expect(ageMs).toBeLessThan(6_000);
  });
});

describe("keep-up-with-the-person 2.4: Escape closes docked panel and no self Open Task inside Thread", () => {
  it("allows Escape to close a docked Task panel unless dialogs, menus, confirmations, IME, or select take it first", () => {
    // Docked panel (wide Conversation or Board) closes on Escape
    expect(
      shouldCloseRightPanelOnEscape({
        rightPanelIsDrawer: false,
        rightPanelOpen: true,
        eventKey: "Escape",
        eventDefaultPrevented: false,
        modalOpen: false,
      }),
    ).toBe(true);

    // Closed panel does nothing
    expect(
      shouldCloseRightPanelOnEscape({
        rightPanelIsDrawer: false,
        rightPanelOpen: false,
        eventKey: "Escape",
        eventDefaultPrevented: false,
        modalOpen: false,
      }),
    ).toBe(false);

    // Dialogs, menus, sidebar drawer, confirmations, IME composition, and native <select> take Escape first
    for (const blocker of [
      { modalOpen: true },
      { sidebarDrawerOpen: true },
      { hasOpenOverlayAbove: true },
      { hasOpenConfirmation: true },
      { eventDefaultPrevented: true },
      { eventIsComposing: true },
      { targetTagName: "SELECT" },
    ]) {
      expect(
        shouldCloseRightPanelOnEscape({
          rightPanelIsDrawer: false,
          rightPanelOpen: true,
          eventKey: "Escape",
          eventDefaultPrevented: false,
          modalOpen: false,
          ...blocker,
        }),
      ).toBe(false);
    }

    // Blocking selector covers dialogs, menus, listboxes, alertdialogs, and inline confirmations
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[role="dialog"][aria-modal="true"]');
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[role="menu"]');
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[role="alertdialog"]');
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain("[data-confirm-kind]");
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[data-always-confirm="true"]');
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[data-merge-line-list="true"]');
    expect(RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR).toContain('[data-discard-confirm="true"]');
    expect(CONVERSATION_FOCUS_FALLBACKS[0]).toContain(".m8-conversation");
    expect(BOARD_FOCUS_FALLBACKS[0]).toContain(".board-rail-pane");

    // Draft in the Task message field survives close/reopen
    const drafts = updateTaskMessageDraft({}, "task-1", "Keep this follow-up draft");
    expect(drafts["task-1"]).toBe("Keep this follow-up draft");
  });

  it.each(["en", "zh"] as UiLocale[])(
    "omits Open Task buttons and self-opening task chip buttons on every card inside the Task's own Thread (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const task1 = makeWorkItem({ id: "task-1", number: 1, title: "Add query parser", state: "ready" });
      const workItemsById = new Map([[task1.id, task1]]);

      const selfCards: ConversationCardEntry[] = [
        conversationEntrySchema.parse({
          id: "c-created",
          projectId: "records",
          seq: 1,
          createdAt: "2026-12-03T09:00:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: task1.id,
            taskNumber: 1,
            title: task1.title,
            overlappingWorkItemIds: [],
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-finished",
          projectId: "records",
          seq: 2,
          createdAt: "2026-12-03T09:01:00.000Z",
          kind: "card",
          card: {
            kind: "task_worker_finished",
            workItemId: task1.id,
            taskNumber: 1,
            baseSha: SHA_C,
            tipSha: SHA_B,
            diffStat: " 1 file changed, 10 insertions(+)",
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-ready",
          projectId: "records",
          seq: 3,
          createdAt: "2026-12-03T09:02:00.000Z",
          kind: "card",
          card: {
            kind: "task_ready",
            workItemId: task1.id,
            taskNumber: 1,
            candidate: {
              baseSha: SHA_C,
              tipSha: SHA_B,
              targetSha: SHA_C,
              candidateSha: SHA_A,
              diffStat: " 1 file changed, 10 insertions(+)",
              personInstructionCount: 2,
              checks: {
                outcome: "passed",
                candidateSha: SHA_A,
                command: "bun test",
                cwd: ".",
                timeoutSec: 900,
                exitCode: 0,
                finishedAt: "2026-12-03T09:02:00.000Z",
                counts: { passed: 12, failed: 0, skipped: 0 },
              },
            },
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-stalled",
          projectId: "records",
          seq: 4,
          createdAt: "2026-12-03T09:03:00.000Z",
          kind: "card",
          card: {
            kind: "task_stalled",
            workItemId: task1.id,
            taskNumber: 1,
            reason: "ready_overdue",
            since: "2026-12-03T09:03:00.000Z",
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-behind",
          projectId: "records",
          seq: 5,
          createdAt: "2026-12-03T09:04:00.000Z",
          kind: "card",
          card: {
            kind: "task_base_behind",
            workItemId: task1.id,
            taskNumber: 1,
            targetBranch: "main",
            targetSha: SHA_C,
            commitsBehind: 2,
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-failed",
          projectId: "records",
          seq: 6,
          createdAt: "2026-12-03T09:05:00.000Z",
          kind: "card",
          card: {
            kind: "task_failed",
            workItemId: task1.id,
            taskNumber: 1,
            detail: "Tests failed in query.test.ts",
          },
        }) as ConversationCardEntry,
        conversationEntrySchema.parse({
          id: "c-landed",
          projectId: "records",
          seq: 7,
          createdAt: "2026-12-03T09:06:00.000Z",
          kind: "card",
          card: {
            kind: "task_landed",
            workItemId: task1.id,
            taskNumber: 1,
            targetBranch: "main",
            candidateSha: SHA_A,
          },
        }) as ConversationCardEntry,
      ];

      for (const entry of selfCards) {
        expect(isSelfTaskCard(entry.card, task1.id)).toBe(true);
        expect(isSelfTaskCard(entry.card, "task-other")).toBe(false);
      }
      expect(deriveCardActions(selfCards[1]!, workItemsById, { openTaskId: task1.id })).toEqual({
        kind: "task_worker_finished",
        isSettled: true,
        canInspect: false,
      });
      expect(deriveCardActions(selfCards[6]!, workItemsById, { openTaskId: task1.id })).toEqual({
        kind: "task_landed",
        isSettled: true,
        canInspect: false,
      });

      const threadHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task1}
          detail={{
            revision: 1,
            workItem: task1,
            messages: [],
            cards: selfCards,
            diff: null,
          }}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[task1]}
          activeTab="thread"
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

      // Zero "Open Task" / "打开任务" buttons anywhere in the Thread tab
      expect(threadHtml).not.toContain(`>${strings.cards.inspectTask}<`);
      // Self-referencing task chips render as static spans, not clickable buttons
      expect(threadHtml).toContain('class="m8-task-chip is-static"');
      expect(threadHtml).not.toContain('<button type="button" class="m8-task-chip"');

      // Outside the Task's own Thread, Open Task buttons still render normally
      const outsideHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={selfCards[1]!}
          workItemsById={workItemsById}
          callbacks={noopCardCallbacks}
        />,
      );
      expect(outsideHtml).toContain(`>${strings.cards.inspectTask}<`);
    },
  );
});

describe("keep-up-with-the-person 2.5: steady scroll on width/bar resize and steady view switch", () => {
  it("stays stuck to the bottom when width narrows (panel opened/widened) or bar height grows, without moving when scrolled up", () => {
    // At the end of the conversation
    let state = recordProgrammaticScrollToBottom({
      scrollTop: 1200,
      scrollHeight: 1800,
      clientHeight: 600,
    });

    // Task panel widens: transcript narrows (1000px -> 540px), text wraps (+420px scrollHeight),
    // and bottom bar wraps taller (-36px clientHeight). Even if browser nudges scrollTop during reflow,
    // reduceTranscriptResize keeps stickToBottom true so the newest message stays fully in view.
    state = reduceTranscriptResize(
      state,
      { clientWidth: 1000, clientHeight: 600, scrollHeight: 1800 },
      { clientWidth: 540, clientHeight: 564, scrollTop: 1280, scrollHeight: 2220 },
    );
    expect(state.stickToBottom).toBe(true);

    // Bottom bar grows at the same width (e.g. live bar or Ready tray appears): stays stuck.
    state = reduceTranscriptResize(
      state,
      { clientWidth: 540, clientHeight: 564, scrollHeight: 2220 },
      { clientWidth: 540, clientHeight: 480, scrollTop: 1656, scrollHeight: 2220 },
    );
    expect(state.stickToBottom).toBe(true);

    // When the person scrolled up to read earlier messages, width/height changes NEVER steal their place.
    const scrolledUp = reduceTranscriptScroll(
      recordProgrammaticScrollToBottom({ scrollTop: 1656, scrollHeight: 2220, clientHeight: 564 }),
      { scrollTop: 900, scrollHeight: 2220, clientHeight: 564 },
    );
    expect(scrolledUp.stickToBottom).toBe(false);

    const afterWidenWhileReadingUp = reduceTranscriptResize(
      scrolledUp,
      { clientWidth: 1000, clientHeight: 564, scrollHeight: 2220 },
      { clientWidth: 540, clientHeight: 520, scrollTop: 900, scrollHeight: 2600 },
    );
    expect(afterWidenWhileReadingUp.stickToBottom).toBe(false);

    // Steady viewport dimensions with a focus scroll still unsticks normally.
    const afterFocusScroll = reduceTranscriptResize(
      createConversationScrollState(),
      { clientWidth: 1000, clientHeight: 600, scrollHeight: 2220 },
      { clientWidth: 1000, clientHeight: 600, scrollTop: 180, scrollHeight: 2220 },
    );
    expect(afterFocusScroll.stickToBottom).toBe(false);

    // Transcript disables CSS scroll anchoring so browser reflow never fights bottom follow.
    expect(shellCss).toMatch(/\.m8-transcript\s*\{[^}]*overflow-anchor:\s*none;/su);
  });

  it.each(["en", "zh"] as UiLocale[])(
    "anchors the Conversation/Board switch at the rightmost header slot across view and panel toggles (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const project = {
        id: "records",
        name: "records",
        path: "/tmp/records",
        addedAt: "2026-12-03T09:00:00.000Z",
      };

      const renderHeader = (opts: {
        mode: "chat" | "board";
        rightPanelOpen: boolean;
        hasUnreadReplies?: boolean;
      }) =>
        renderToStaticMarkup(
          <MiddleHeader
            project={project}
            coordinator={null}
            mode={opts.mode}
            hasUnreadReplies={opts.hasUnreadReplies}
            onChangeMode={() => {}}
            onOpenCoordinatorSettings={() => {}}
            isDemoMode={true}
            rightPanelOpen={opts.rightPanelOpen}
            onToggleRightPanel={() => {}}
            canToggleRightPanel={true}
          />,
        );

      const chatClosed = renderHeader({ mode: "chat", rightPanelOpen: false });
      const chatOpen = renderHeader({ mode: "chat", rightPanelOpen: true });
      const boardClosed = renderHeader({ mode: "board", rightPanelOpen: false });
      const boardUnread = renderHeader({ mode: "board", rightPanelOpen: true, hasUnreadReplies: true });

      // In Conversation view, panel toggle sits BEFORE the right-anchored mode switch so toggling
      // between "Open Task" / "Close panel" or hiding it on Board never shifts the switch.
      expect(chatClosed.indexOf(strings.shell.openTaskPanel)).toBeLessThan(
        chatClosed.indexOf("m8-mode-switch"),
      );
      expect(chatOpen.indexOf(strings.shell.closeRightPanel)).toBeLessThan(
        chatOpen.indexOf("m8-mode-switch"),
      );
      expect(boardClosed).not.toContain("m8-panel-toggle-btn");
      expect(boardClosed).toContain("m8-mode-switch");
      expect(boardUnread).toContain('data-unread-replies="true"');

      // Right-aligned header cluster and non-widening absolute unread dot in CSS.
      expect(shellCss).toMatch(/\.m8-middle-header-right\s*\{[^}]*margin-left:\s*auto;/su);
      expect(shellCss).toMatch(/\.m8-mode-switch\s+\.m8-unread-dot\s*\{[^}]*position:\s*absolute;/su);
    },
  );
});
