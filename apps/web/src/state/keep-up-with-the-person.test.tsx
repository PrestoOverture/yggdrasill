import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  notReviewedCodeSchema,
  workItemSchema,
  type AttemptReason,
  type BoardM8Decision,
  type ConversationCardEntry,
  type NotReviewedCode,
  type PendingDecisionEntry,
  type WorkItem,
} from "@ygg/protocol";
import {
  buildDemoCjkEmphasisReply,
  buildDemoLongQuestionProposal,
  buildDemoStopPairTexts,
  createM8StubRuntime,
  DEMO_CJK_EMPHASIS_MSG_ID,
  DEMO_HELD_MSG_ID,
  DEMO_LONG_QUESTION_ID,
  DEMO_STOPPED_MSG_ID,
  parseDemoConfig,
} from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { resolveBoardComposerStatus } from "./board-reply.js";
import {
  countHeldUserMessages,
  createCoordinatorStartStore,
  formatStopNoticeWithHeld,
  queuedCoordinatorMessageIds,
} from "./coordinator-trouble.js";
import { createLiveClockStore } from "./live-clock.js";
import {
  captureTranscriptReadingAnchor,
  createConversationScrollState,
  hasTranscriptLayoutShift,
  recordProgrammaticScrollToBottom,
  reduceTranscriptFocusScroll,
  reduceTranscriptResize,
  reduceTranscriptScroll,
  resolveAnchoredScrollTop,
} from "./conversation-scroll.js";
import { deriveCardActions, isSelfTaskCard } from "./m8-cards.js";
import {
  buildReviewVerdictViewModel,
  formatNotReviewedReason,
  getInitialLandConfirmation,
  isReadyUnreviewed,
  isReviewStopped,
  resolveNotReviewedCode,
} from "./m8-checks.js";
import {
  BOARD_FOCUS_FALLBACKS,
  CONVERSATION_FOCUS_FALLBACKS,
  resolveRightPanelWideForModeSwitch,
  RIGHT_PANEL_ESCAPE_BLOCKING_SELECTOR,
  shouldCloseRightPanelOnEscape,
  updateTaskMessageDraft,
} from "./m8-layout.js";
import {
  buildConversationTimeline,
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
  deriveTaskRowViewModel,
  formatAttemptLabel,
  formatSidebarRunningTaskMeta,
} from "./m8-legibility.js";
import {
  getWorkItemActions,
  getWorkItemStatusMeta,
  groupWorkItemsForSidebar,
} from "./m8-tasks.js";
import {
  findConflictingLandedTaskNumber,
  isConflictFallbackResolved,
  resolveConflictRepair,
  resolveMergeFallbackNotice,
} from "./pending-merge.js";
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
import { ReviewVerdictLine } from "../views/CheckEvidence.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationView } from "../views/ConversationView.js";
import { CoordinatorNotice } from "../views/CoordinatorNotice.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { ConversationLiveBar, PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { LiveClockContext } from "../views/WaitingTime.js";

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

describe("keep-up-with-the-person 2.2: stopped review, missing review reasons, unreviewed Ready", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "shows stopped review without animation across row, sidebar, live bar, and panel, and keeps unreviewed Merge confirmation (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const runtime = createM8StubRuntime({ tasks: "stopped-review" });
      const { workItems } = await runtime.m8.listWorkItems("records");
      const task = workItems.find(item => item.id === "task-24")!;
      expect(task.state).toBe("reviewing");
      expect(isReviewStopped(task)).toBe(true);

      // Row: stopped review wording, not animated, not shown as running.
      const row = deriveTaskRowViewModel({
        workItemId: task.id,
        taskNumber: task.number,
        item: task,
        allWorkItems: workItems,
        lifecycleCards: [],
        strings,
      });
      expect(row.reviewStopped).toBe(true);
      expect(row.animated).toBe(false);
      expect(row.tone).toBe("stopped");
      expect(row.statusLabel).toBe(strings.task.reviewStoppedBrief);

      // Even if a Merge click was remembered earlier, stopped review keeps its own status.
      const rowWithPending = deriveTaskRowViewModel({
        workItemId: task.id,
        taskNumber: task.number,
        item: { ...task, pendingMerge: { clickedAt: task.updatedAt } } as WorkItem,
        allWorkItems: workItems,
        lifecycleCards: [],
        strings,
      });
      expect(rowWithPending.statusLabel).toBe(strings.task.reviewStoppedBrief);
      expect(rowWithPending.animated).toBe(false);

      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={task}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-review-stopped="true"');
      expect(rowHtml).toContain('data-task-animated="false"');
      expect(rowHtml).toContain(strings.task.reviewStoppedBrief);

      // Sidebar: grouped under Up next (NOT Working), static neutral tone, stopped review wording.
      const groups = groupWorkItemsForSidebar(workItems);
      expect(groups.working.map(item => item.id)).not.toContain(task.id);
      expect(groups.upNext.map(item => item.id)).toContain(task.id);
      expect(groups.activeCount).toBe(0);
      expect(formatSidebarRunningTaskMeta({ item: task, strings })).toBeNull();
      expect(getWorkItemStatusMeta(task)).toEqual({
        label: strings.task.reviewStoppedBrief,
        tone: "neutral",
      });

      const sidebarHtml = renderToStaticMarkup(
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
          isDemoMode={true}
        />,
      );
      expect(sidebarHtml).toContain('data-review-stopped="true"');
      expect(sidebarHtml).toContain(strings.task.reviewStoppedBrief);

      // Live bar: visible, NOT animated, NOT counted as working, shows stopped review chip.
      const liveBar = buildLiveBarViewModel({
        coordinator: { profileId: "default:claude", sessionId: null, status: "idle" },
        workItems,
        pendingDecisions: [],
        strings,
      });
      expect(liveBar.visible).toBe(true);
      expect(liveBar.workingCount).toBe(0);
      expect(liveBar.runningTasks).toHaveLength(0);
      expect(liveBar.stoppedReviews).toHaveLength(1);
      expect(liveBar.stoppedReviews[0]).toMatchObject({
        workItemId: task.id,
        taskNumber: task.number,
        label: strings.task.reviewStoppedBrief,
      });

      const liveBarHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={liveBar} />).replace(/&#x27;/g, "'");
      expect(liveBarHtml).toContain('data-animated="false"');
      expect(liveBarHtml).toContain(`data-live-bar-stopped-review="${task.id}"`);
      expect(liveBarHtml).toContain(strings.task.reviewStoppedBrief);
      expect(liveBarHtml).not.toContain("is-animated");

      // Task panel: status pill + Merge tab note + usual unreviewed Merge confirmation.
      const detail = await runtime.m8.getWorkItemDetail("records", task.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).toContain('data-review-stopped="true"');
      expect(panelHtml).toContain(strings.task.reviewStoppedBrief);
      expect(panelHtml).toContain(strings.task.landReviewStoppedNote);

      const actions = getWorkItemActions(task);
      expect(actions.canLand).toBe(true);
      expect(actions.needsUnreviewedConfirm).toBe(true);
      if (task.state !== "reviewing") throw new Error("Expected reviewing task");
      const confirm = getInitialLandConfirmation(
        task.checks,
        task.candidateSha,
        task.diffFlags,
        task.hostCheck,
        task.state,
        task.acceptance,
      );
      expect(confirm).toMatchObject({ kind: "unreviewed", candidateSha: task.candidateSha });
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "localizes all coded and legacy not_reviewed reasons and preserves unknown legacy summaries (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const legacyByCode: Record<NotReviewedCode, string> = {
        no_coordinator: "no coordinator",
        coordinator_unavailable: "the coordinator session is unavailable",
        coordinator_interrupted: "the coordinator was interrupted",
        coordinator_failed: "the coordinator errored or could not start a turn",
        review_interrupted: "the coordinator review turn was interrupted",
        no_activity: "the coordinator stopped reporting activity",
        no_verdict: "the coordinator gave no verdict after a reminder",
      };

      for (const code of notReviewedCodeSchema.options) {
        // Coded verdict uses localized text regardless of raw English summary.
        const coded = buildReviewVerdictViewModel(
          { outcome: "not_reviewed", code, summary: "raw server text" },
          strings,
        );
        expect(coded?.summary).toBe(strings.checks.review.notReviewedReasons[code]);
        expect(coded?.notReviewedCode).toBe(code);

        // Older stored verdict without `code` maps known English summary to the same localized text.
        const legacySummary = legacyByCode[code];
        expect(resolveNotReviewedCode({ outcome: "not_reviewed", summary: legacySummary })).toBe(code);
        expect(formatNotReviewedReason({ outcome: "not_reviewed", summary: legacySummary }, strings)).toBe(
          strings.checks.review.notReviewedReasons[code],
        );

        const rendered = renderToStaticMarkup(
          <ReviewVerdictLine verdict={{ outcome: "not_reviewed", code, summary: legacySummary }} />,
        ).replace(/&#x27;/g, "'");
        expect(rendered).toContain(strings.checks.review.notReviewedReasons[code]);
      }

      // Unknown summary without code is shown as it is.
      const unknown = "Coordinator session ended before returning a verdict.";
      expect(resolveNotReviewedCode({ outcome: "not_reviewed", summary: unknown })).toBeNull();
      expect(buildReviewVerdictViewModel({ outcome: "not_reviewed", summary: unknown }, strings)?.summary).toBe(
        unknown,
      );
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "distinguishes unreviewed Ready from reviewed Ready in row, sidebar, Ready bar, and panel without adding a dialog (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const runtime = createM8StubRuntime({ tasks: "unreviewed-ready" });
      const { workItems } = await runtime.m8.listWorkItems("records");
      const reviewed = workItems.find(item => item.id === "task-25")!;
      const unreviewedCoded = workItems.find(item => item.id === "task-27")!;
      const unreviewedLegacy = workItems.find(item => item.id === "task-26")!;

      expect(isReadyUnreviewed(reviewed)).toBe(false);
      expect(isReadyUnreviewed(unreviewedCoded)).toBe(true);
      expect(isReadyUnreviewed(unreviewedLegacy)).toBe(true);

      // 1. Row: unreviewed Ready has warning mark, non-green unreviewed marker, and localized reason.
      const reviewedRow = deriveTaskRowViewModel({
        workItemId: reviewed.id,
        taskNumber: reviewed.number,
        item: reviewed,
        lifecycleCards: [],
        strings,
      });
      const unreviewedRow = deriveTaskRowViewModel({
        workItemId: unreviewedCoded.id,
        taskNumber: unreviewedCoded.number,
        item: unreviewedCoded,
        lifecycleCards: [],
        strings,
      });
      expect(reviewedRow.unreviewedReady).toBe(false);
      expect(reviewedRow.hasWarningMark).toBe(false);
      expect(reviewedRow.statusLabel).toBe(strings.legibility.states.ready);
      expect(unreviewedRow.unreviewedReady).toBe(true);
      expect(unreviewedRow.hasWarningMark).toBe(true);
      expect(unreviewedRow.statusLabel).toBe(strings.legibility.states.readyUnreviewed);
      expect(unreviewedRow.notReviewedReason).toBe(strings.checks.review.notReviewedReasons.no_coordinator);

      const unreviewedRowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={unreviewedRow}
          workItem={unreviewedCoded}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(unreviewedRowHtml).toContain('data-ready-unreviewed="true"');
      expect(unreviewedRowHtml).toContain(strings.legibility.states.readyUnreviewed);
      expect(unreviewedRowHtml).toContain(strings.checks.review.notReviewedReasons.no_coordinator);

      // 2. Sidebar: reviewed is positive (green); unreviewed is warning (amber) with Not reviewed label.
      expect(getWorkItemStatusMeta(reviewed).tone).toBe("positive");
      expect(getWorkItemStatusMeta(unreviewedCoded)).toEqual({
        label: strings.task.status.readyUnreviewed,
        tone: "warning",
      });

      const sidebarHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[]}
          selectedProjectId="records"
          taskGroups={groupWorkItemsForSidebar(workItems)}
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
      expect(sidebarHtml).toContain('data-ready-unreviewed="true"');
      expect(sidebarHtml).toContain(strings.task.status.readyUnreviewed);

      // 3. Ready bar: reviewed item has no unreviewed marker; unreviewed items have warning badge + marker.
      const readyBarHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[reviewed, unreviewedCoded, unreviewedLegacy]}
          entries={[]}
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
      const reviewedLi = readyBarHtml.slice(readyBarHtml.indexOf('data-tray-ready="task-25"')).split("</li>")[0]!;
      const unreviewedLi = readyBarHtml.slice(readyBarHtml.indexOf('data-tray-ready="task-27"')).split("</li>")[0]!;
      expect(reviewedLi).not.toContain('data-ready-unreviewed="true"');
      expect(unreviewedLi).toContain('data-ready-unreviewed="true"');
      expect(unreviewedLi).toContain(strings.checks.review.outcomes.not_reviewed);

      // 4. Panel: warning status pill, localized missing-review reason, NO new confirmation dialog.
      const detail = await runtime.m8.getWorkItemDetail("records", unreviewedCoded.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={unreviewedCoded}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).toContain('data-tone="warning"');
      expect(panelHtml).toContain('data-ready-unreviewed="true"');
      expect(panelHtml).toContain(strings.checks.review.notReviewedReasons.no_coordinator);
      if (unreviewedCoded.state !== "ready") throw new Error("Expected ready task");
      expect(
        getInitialLandConfirmation(
          unreviewedCoded.checks,
          unreviewedCoded.candidateSha,
          unreviewedCoded.diffFlags,
          unreviewedCoded.hostCheck,
          unreviewedCoded.state,
          unreviewedCoded.acceptance,
        ),
      ).toBeNull();

      // CSS styles unreviewed Ready with warning color rather than plain green.
      expect(shellCss).toContain('.m8-live-task-status[data-tone="ready"][data-ready-unreviewed="true"]');
      expect(shellCss).toContain('.m8-status-pill[data-ready-unreviewed="true"]');
      expect(shellCss).toContain('.m8-tray-ready[data-ready-unreviewed="true"]');
    },
  );
});

describe("keep-up-with-the-person 2.3b: reason of a later attempt", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "names the reason beside Attempt N in Task row and Task panel, and keeps older Tasks plain (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const reasons: AttemptReason[] = ["message", "review", "checks", "base"];

      expect(formatAttemptLabel(1, undefined, strings)).toBeNull();
      expect(formatAttemptLabel(2, undefined, strings)).toBe(strings.legibility.attempt(2));
      for (const reason of reasons) {
        expect(formatAttemptLabel(2, reason, strings)).toBe(
          strings.legibility.attemptWithReason(2, strings.legibility.attemptReasons[reason]),
        );
      }

      const runtime = createM8StubRuntime({ tasks: "attempt-reason" });
      const { workItems } = await runtime.m8.listWorkItems("records");
      const newWishTask = workItems.find(item => item.id === "task-2")!;
      const legacyTask = workItems.find(item => item.id === "task-26")!;

      const rowWithReason = deriveTaskRowViewModel({
        workItemId: newWishTask.id,
        taskNumber: newWishTask.number,
        item: newWishTask,
        lifecycleCards: [],
        strings,
      });
      expect(rowWithReason.attemptLabel).toBe(
        strings.legibility.attemptWithReason(2, strings.legibility.attemptReasons.message),
      );

      const legacyRow = deriveTaskRowViewModel({
        workItemId: legacyTask.id,
        taskNumber: legacyTask.number,
        item: legacyTask,
        lifecycleCards: [],
        strings,
      });
      expect(legacyRow.attemptLabel).toBe(strings.legibility.attempt(2));
      expect(legacyRow.attemptReason).toBeNull();

      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={rowWithReason}
          workItem={newWishTask}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-attempt-reason="message"');
      expect(rowHtml).toContain(strings.legibility.attemptReasons.message);

      // Panel shows the reason too (spec scenario: "New wish").
      const detail = await runtime.m8.getWorkItemDetail("records", newWishTask.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={newWishTask}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).toContain('data-attempt-reason="message"');
      expect(panelHtml).toContain(
        strings.legibility.attemptWithReason(2, strings.legibility.attemptReasons.message),
      );
    },
  );
});

describe("keep-up-with-the-person 2.7: Merge conflict repair with live activity and resolved Ready note", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "names conflict repair with #4 beside live activity across row, sidebar, and live bar without duplicate conflict text (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const runtime = createM8StubRuntime({ merge: "conflict-repair" });
      const nowMs = runtime.now();
      const { workItems } = await runtime.m8.listWorkItems("records");
      const task5 = workItems.find(item => item.id === "task-5")!;
      expect(task5.state).toBe("working");
      expect(task5.phase).toBe("repairing");
      expect(task5.mergeFallback?.code).toBe("conflict");

      const expectedRepair = strings.mergeWait.fittingToTask(4);
      expect(findConflictingLandedTaskNumber({ item: task5, allWorkItems: workItems })).toBe(4);
      expect(resolveConflictRepair({ item: task5, allWorkItems: workItems, strings })).toMatchObject({
        otherTaskNumber: 4,
        label: expectedRepair,
      });

      const liveActivity: TaskActivitySnapshot = {
        activity: "thinking",
        changedFiles: 2,
        lastStep: { kind: "edit", at: new Date(nowMs - 8_000).toISOString() },
      };

      // 1. Task row: conflict repair stays visible beside live activity ("Thinking" / "思考中"),
      //    and the line below says to click Merge again without repeating "conflict".
      const row = deriveTaskRowViewModel({
        workItemId: task5.id,
        taskNumber: task5.number,
        item: task5,
        allWorkItems: workItems,
        lifecycleCards: [],
        taskActivity: liveActivity,
        nowMs,
        strings,
      });
      expect(row.statusLabel).toBe(expectedRepair);
      expect(row.activityLabel).toBe(strings.taskActivity.thinking);
      expect(row.conflictRepair?.otherTaskNumber).toBe(4);

      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={task5}
          allWorkItems={workItems}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      ).replace(/&#x27;/g, "'");
      expect(rowHtml).toContain('data-conflict-repair="true"');
      expect(rowHtml).toContain('data-has-activity="true"');
      expect(rowHtml).toContain(expectedRepair);
      expect(rowHtml).toContain(strings.taskActivity.thinking);
      expect(rowHtml).toContain('data-merge-fallback-kind="repair_click_again"');
      expect(rowHtml).toContain(strings.mergeWait.clickAgainAfterRepair);
      expect(rowHtml).not.toContain(strings.mergeWait.reasons.conflict);

      // CSS keeps `.m8-live-task-status` visible when `data-conflict-repair="true"` even with live activity.
      expect(shellCss).toContain(
        '.m8-live-task-row-wrap[data-has-activity="true"]:not([data-conflict-repair="true"]) .m8-live-task-status',
      );

      // 2. Sidebar: names the conflict repair beside live activity.
      const sidebarMeta = formatSidebarRunningTaskMeta({
        item: task5,
        allWorkItems: workItems,
        taskActivity: liveActivity,
        nowMs,
        strings,
      });
      expect(sidebarMeta?.primaryText).toContain(expectedRepair);
      expect(sidebarMeta?.primaryText).toContain(strings.taskActivity.thinking);

      const sidebarHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[]}
          selectedProjectId="records"
          taskGroups={groupWorkItemsForSidebar(workItems)}
          taskActivities={new Map([[task5.id, liveActivity]])}
          nowMs={nowMs}
          selectedTaskId={null}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onOpenSettings={() => {}}
          onCollapse={() => {}}
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      ).replace(/&#x27;/g, "'");
      expect(sidebarHtml).toContain(expectedRepair);
      expect(sidebarHtml).toContain(strings.taskActivity.thinking);

      // 3. Live bar: names the conflict repair beside live activity.
      const liveBar = buildLiveBarViewModel({
        coordinator: { profileId: "default:claude", sessionId: null, status: "idle" },
        workItems,
        pendingDecisions: [],
        taskActivities: new Map([[task5.id, liveActivity]]),
        nowMs,
        strings,
      });
      expect(liveBar.runningTasks[0]?.conflictRepairLabel).toBe(expectedRepair);
      expect(liveBar.runningTasks[0]?.activityLabel).toBe(strings.taskActivity.thinking);
      const liveBarHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={liveBar} />).replace(/&#x27;/g, "'");
      expect(liveBarHtml).toContain('data-conflict-repair="true"');
      expect(liveBarHtml).toContain(expectedRepair);
      expect(liveBarHtml).toContain(strings.taskActivity.thinking);

      // 4. Keeps naming conflict repair during later checking/reviewing phases until Ready.
      const checkingTask = { ...task5, phase: "checking" as const };
      const checkingRow = deriveTaskRowViewModel({
        workItemId: task5.id,
        taskNumber: task5.number,
        item: checkingTask,
        allWorkItems: workItems,
        lifecycleCards: [],
        nowMs,
        strings,
      });
      expect(checkingRow.statusLabel).toContain(expectedRepair);
      expect(checkingRow.statusLabel).toContain(strings.legibility.phases.checking);

      // 5. Without an unambiguous other Task, falls back to generic conflict repair wording.
      const genericRepair = resolveConflictRepair({
        item: { ...task5, overlappingWorkItemIds: [] },
        allWorkItems: [task5],
        strings,
      });
      expect(genericRepair).toMatchObject({
        otherTaskNumber: null,
        label: strings.mergeWait.resolvingConflict,
      });
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "shows a calm resolved note (never 'conflicts with target branch') once the repaired candidate is Ready again (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const runtime = createM8StubRuntime({ merge: "conflict-resolved" });
      const { workItems } = await runtime.m8.listWorkItems("records");
      const task5 = workItems.find(item => item.id === "task-5")!;

      expect(task5.state).toBe("ready");
      expect(task5.mergeFallback?.code).toBe("conflict");
      expect(isConflictFallbackResolved(task5)).toBe(true);
      expect(resolveMergeFallbackNotice(task5.mergeFallback, { item: task5, strings })).toEqual({
        kind: "conflict_resolved",
        code: "conflict",
        text: strings.mergeWait.conflictResolved,
      });

      // Older candidate whose readyAt precedes mergeFallback.at is NOT treated as resolved.
      const olderCandidate = {
        ...task5,
        readyAt: new Date(Date.parse(task5.mergeFallback!.at) - 10_000).toISOString(),
      };
      expect(isConflictFallbackResolved(olderCandidate)).toBe(false);

      // Ready bar (Merge bar): shows calm resolved line beside enabled Merge button.
      const readyBarHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[task5]}
          entries={[]}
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
      expect(readyBarHtml).toContain('data-merge-fallback-kind="conflict_resolved"');
      expect(readyBarHtml).toContain(strings.mergeWait.conflictResolved);
      expect(readyBarHtml).not.toContain(strings.mergeWait.reasons.conflict);

      // Task row and Task panel Merge tab show the same calm resolved line.
      const row = deriveTaskRowViewModel({
        workItemId: task5.id,
        taskNumber: task5.number,
        item: task5,
        allWorkItems: workItems,
        lifecycleCards: [],
        strings,
      });
      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={task5}
          allWorkItems={workItems}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      ).replace(/&#x27;/g, "'");
      expect(rowHtml).toContain(strings.mergeWait.conflictResolved);
      expect(rowHtml).not.toContain(strings.mergeWait.reasons.conflict);

      const detail = await runtime.m8.getWorkItemDetail("records", task5.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task5}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).toContain(strings.mergeWait.conflictResolved);
      expect(panelHtml).not.toContain(strings.mergeWait.reasons.conflict);
    },
  );
});

describe("keep-up-with-the-person 2.6: demo URL options and Chinese wording discipline", () => {
  it("parses all new demo query options cleanly", () => {
    expect(parseDemoConfig("?demo=m8&tasks=stopped-review")?.board).toEqual({ tasks: "stopped-review" });
    expect(parseDemoConfig("?demo=m8&tasks=unreviewed-ready")?.board).toEqual({ tasks: "unreviewed-ready" });
    expect(parseDemoConfig("?demo=m8&tasks=attempt-reason")?.board).toEqual({ tasks: "attempt-reason" });
    expect(parseDemoConfig("?demo=m8&tasks=review-clock")?.board).toEqual({ tasks: "review-clock" });
    expect(parseDemoConfig("?demo=m8&merge=conflict-repair")?.board).toEqual({ merge: "conflict-repair" });
    expect(parseDemoConfig("?demo=m8&merge=conflict-resolved")?.board).toEqual({ merge: "conflict-resolved" });
  });

  it("keeps new Chinese strings short and free of forbidden wording", () => {
    const zhNewStrings = [
      STRINGS_ZH.task.reviewStoppedBrief,
      STRINGS_ZH.task.landReviewStoppedNote,
      STRINGS_ZH.task.status.readyUnreviewed,
      STRINGS_ZH.legibility.states.readyUnreviewed,
      STRINGS_ZH.legibility.attemptWithReason(2, STRINGS_ZH.legibility.attemptReasons.message),
      ...Object.values(STRINGS_ZH.legibility.attemptReasons),
      ...Object.values(STRINGS_ZH.checks.review.notReviewedReasons),
      STRINGS_ZH.mergeWait.fittingToTask(4),
      STRINGS_ZH.mergeWait.resolvingConflict,
      STRINGS_ZH.mergeWait.clickAgainAfterRepair,
      STRINGS_ZH.mergeWait.conflictResolved,
    ];
    for (const s of zhNewStrings) {
      expect(s.includes("说"), `ZH string contains 说: ${s}`).toBe(false);
      expect(s.includes("协调器"), `ZH string contains 协调器: ${s}`).toBe(false);
      expect(s.includes("落地"), `ZH string contains 落地: ${s}`).toBe(false);
    }
  });
});

describe("keep-up-with-the-person 2.9: no jump after Merge, normal-width panel on Board, and one clock", () => {
  it("keeps the conversation pinned at the end when a Merge shrinks a row or bottom tray and clamps scrollTop", () => {
    const atBottom = recordProgrammaticScrollToBottom({
      scrollTop: 1186,
      scrollHeight: 1726,
      clientHeight: 540,
    });

    // Merge shrinks Task row (-62px) and Ready tray disappears (clientHeight +103px).
    // Browser clamps scrollTop from 1186 -> 1021; a follow-up coordinator bubble grows scrollHeight slightly.
    expect(
      hasTranscriptLayoutShift(
        { clientWidth: 1000, clientHeight: 540, scrollHeight: 1726 },
        { clientWidth: 1000, clientHeight: 643, scrollTop: 1021, scrollHeight: 1664 },
      ),
    ).toBe(true);

    // Content shrink alone (steady viewport height, e.g. scrollable Ready tray at max-height)
    // is also detected as a layout shift rather than a person scrolling up.
    expect(
      hasTranscriptLayoutShift(
        { clientWidth: 1000, clientHeight: 227, scrollHeight: 2585 },
        { clientWidth: 1000, clientHeight: 227, scrollTop: 2328, scrollHeight: 2555 },
      ),
    ).toBe(true);

    const afterMergeShrink = reduceTranscriptResize(
      atBottom,
      { clientWidth: 1000, clientHeight: 540, scrollHeight: 1726 },
      { clientWidth: 1000, clientHeight: 643, scrollTop: 1021, scrollHeight: 1700 },
    );
    expect(afterMergeShrink.stickToBottom).toBe(true);

    // Content-only shrink while stuck to bottom stays stuck even if scrollTop dropped below lastScrollTop.
    const afterRowOnlyShrink = reduceTranscriptResize(
      recordProgrammaticScrollToBottom({ scrollTop: 2358, scrollHeight: 2585, clientHeight: 227 }),
      { clientWidth: 1000, clientHeight: 227, scrollHeight: 2585 },
      { clientWidth: 1000, clientHeight: 227, scrollTop: 2296, scrollHeight: 2523 },
    );
    expect(afterRowOnlyShrink.stickToBottom).toBe(true);

    // Focus returning with preventScroll:true (scrollTop unchanged while content grew) never unsticks.
    const afterNoScrollFocus = reduceTranscriptFocusScroll(
      { stickToBottom: true, lastScrollTop: 1186 },
      { scrollTop: 1186, scrollHeight: 1900, clientHeight: 540 },
    );
    expect(afterNoScrollFocus.stickToBottom).toBe(true);

    // Genuine keyboard/focus scroll away from bottom still unsticks.
    const afterMovedFocus = reduceTranscriptFocusScroll(
      { stickToBottom: true, lastScrollTop: 1186 },
      { scrollTop: 240, scrollHeight: 1900, clientHeight: 540 },
    );
    expect(afterMovedFocus.stickToBottom).toBe(false);
  });

  it("keeps the reading anchor stationary when scrolled up and a merged Task row above shrinks", () => {
    // Person is scrolled up reading message-4 at 24px below viewport top while task-25 sits above it.
    const anchor = captureTranscriptReadingAnchor(
      [
        { id: "task-row:task-25", viewportTop: -240, viewportBottom: -141 },
        { id: "msg-3", viewportTop: -130, viewportBottom: -10 },
        { id: "msg-4", viewportTop: 24, viewportBottom: 140 },
        { id: "msg-5", viewportTop: 150, viewportBottom: 260 },
      ],
      820,
    );
    expect(anchor).toEqual({ itemId: "msg-4", viewportTop: 24, scrollTop: 820 });

    // Task #25 merges and shrinks by 62px above the viewport -> msg-4 moves up to viewportTop = -38.
    // Anchoring adjusts scrollTop by -62px (820 -> 758) so msg-4 stays at viewportTop = 24 (0px shift).
    const adjusted = resolveAnchoredScrollTop(anchor, -38, {
      scrollTop: 820,
      scrollHeight: 1664,
      clientHeight: 540,
    });
    expect(adjusted).toBe(758);

    // No adjustment needed when the anchor did not move or is absent.
    expect(
      resolveAnchoredScrollTop(anchor, 24.5, {
        scrollTop: 820,
        scrollHeight: 1664,
        clientHeight: 540,
      }),
    ).toBeNull();
    expect(
      resolveAnchoredScrollTop(anchor, null, {
        scrollTop: 820,
        scrollHeight: 1664,
        clientHeight: 540,
      }),
    ).toBeNull();
  });

  it("returns a widened Task panel to normal width when switching to the Board", () => {
    expect(resolveRightPanelWideForModeSwitch(true, "board")).toBe(false);
    expect(resolveRightPanelWideForModeSwitch(false, "board")).toBe(false);
    expect(resolveRightPanelWideForModeSwitch(false, "chat")).toBe(false);
    expect(resolveRightPanelWideForModeSwitch(true, "chat")).toBe(true);
  });

  it.each(["en", "zh"] as UiLocale[])(
    "shows one identical ticking clock across Sidebar, Task row, and Live bar for a Reviewing Task (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const runtime = createM8StubRuntime({ tasks: "review-clock" });
      const [{ conversation, entries }, { workItems }] = await Promise.all([
        runtime.m8.getConversation("records"),
        runtime.m8.listWorkItems("records"),
      ]);
      const reviewing = workItems.find(item => item.id === "task-24");
      expect(reviewing?.state).toBe("reviewing");
      expect(reviewing?.workStartedAt).toBeDefined();

      const startMs = Date.parse(reviewing!.workStartedAt!);
      for (const offsetSec of [161, 162, 175]) {
        const nowMs = startMs + offsetSec * 1_000;
        const expectedElapsed =
          locale === "zh"
            ? `${Math.floor(offsetSec / 60)} 分 ${offsetSec % 60} 秒`
            : `${Math.floor(offsetSec / 60)}m ${offsetSec % 60}s`;

        const sidebarMeta = formatSidebarRunningTaskMeta({
          item: reviewing!,
          allWorkItems: workItems,
          disconnected: false,
          nowMs,
          strings,
        });
        const rowVm = deriveTaskRowViewModel({
          workItemId: reviewing!.id,
          taskNumber: reviewing!.number,
          item: reviewing!,
          allWorkItems: workItems,
          lifecycleCards: [],
          nowMs,
          strings,
        });
        const liveBarVm = buildLiveBarViewModel({
          coordinator: conversation.coordinator,
          workItems,
          pendingDecisions: [],
          disconnected: false,
          nowMs,
          strings,
        });
        const barTask = liveBarVm.runningTasks.find(t => t.workItemId === reviewing!.id);

        expect(sidebarMeta?.elapsedLabel).toBe(expectedElapsed);
        expect(rowVm.elapsedLabel).toBe(expectedElapsed);
        expect(barTask?.elapsedLabel).toBe(expectedElapsed);

        // Render Sidebar and ConversationView with the same shared `nowMs` prop
        const sidebarHtml = renderToStaticMarkup(
          <SidebarContent
            projects={[{ id: "records", name: "records", path: "/tmp/records", addedAt: "2026-12-03T09:00:00.000Z" }]}
            selectedProjectId="records"
            taskGroups={groupWorkItemsForSidebar(workItems, [])}
            conversationEntries={entries}
            nowMs={nowMs}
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
        const convHtml = renderToStaticMarkup(
          <ConversationView
            conversation={conversation}
            entries={entries}
            nextBeforeSeq={null}
            loadingHistory={false}
            workItems={workItems}
            boardScene={null}
            composerAnchors={[]}
            onLoadEarlier={async () => {}}
            onSendMessage={async () => {}}
            onRemoveAnchor={() => {}}
            onOpenBoardAnchor={() => {}}
            cardCallbacks={noopCardCallbacks}
            isDemoMode={true}
            nowMs={nowMs}
          />,
        );
        expect(sidebarHtml).toContain(expectedElapsed);
        expect(convHtml).toContain(expectedElapsed);
      }

      // Demo state also carries the localized CJK-punctuation emphasis reply (2.10)
      const cjkEntry = entries.find(e => e.id === DEMO_CJK_EMPHASIS_MSG_ID);
      expect(cjkEntry?.kind).toBe("message");
      if (cjkEntry?.kind === "message") {
        expect(cjkEntry.message.text).toBe(buildDemoCjkEmphasisReply(locale));
      }
      const renderedConv = renderToStaticMarkup(
        <ConversationView
          conversation={conversation}
          entries={entries}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={workItems}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCardCallbacks}
          isDemoMode={true}
          nowMs={startMs + 161_000}
        />,
      );
      expect(renderedConv).toContain("<strong>「导出全部 CSV」</strong>按钮");
      expect(renderedConv).not.toContain(
        locale === "zh" ? "点击**「导出全部 CSV」**按钮" : "Click **「导出全部 CSV」**按钮",
      );
      expect(renderedConv).toContain('<code class="md-codespan">**「导出全部 CSV」**按钮</code>');
    },
  );
});

describe("keep-up-with-the-person 2.9 clock rework: shared store keeps App and BoardView off ticks", () => {
  it("ticks one shared snapshot across subscribers, pauses with zero subscribers, and resets on scope change", () => {
    let fakeNow = Date.parse("2026-12-03T09:05:00.000Z");
    let nextTimerId = 1;
    const intervals = new Map<number, { ms: number; fn: () => void }>();
    const visibility: { fn: (() => void) | null } = { fn: null };

    const store = createLiveClockStore({
      now: () => fakeNow,
      setInterval: (fn, ms) => {
        const id = nextTimerId++;
        intervals.set(id, { ms, fn });
        return id as unknown as ReturnType<typeof setInterval>;
      },
      clearInterval: id => {
        intervals.delete(id as unknown as number);
      },
      onVisibilityVisible: fn => {
        visibility.fn = fn;
        return () => {
          visibility.fn = null;
        };
      },
    });

    const stableDemoMs = Date.parse("2026-12-03T09:02:41.000Z");
    store.configure({
      enabled: true,
      demoEnabled: true,
      scopeKey: "records",
      stableDemoMs,
      resolveIntervalMs: () => 1_000,
    });

    // No subscribers (e.g. Board view with collapsed rail) -> zero timers scheduled
    expect(store.subscriberCount()).toBe(0);
    expect(intervals.size).toBe(0);

    const sidebarTicks: number[] = [];
    const rowTicks: number[] = [];
    const barTicks: number[] = [];
    const unsubSidebar = store.subscribe(() => sidebarTicks.push(store.getSnapshot()));
    const unsubRow = store.subscribe(() => rowTicks.push(store.getSnapshot()));
    const unsubBar = store.subscribe(() => barTicks.push(store.getSnapshot()));

    expect(store.subscriberCount()).toBe(3);
    expect(intervals.size).toBe(1);
    expect(store.getSnapshot()).toBe(stableDemoMs);

    // Three 1s ticks advance all three subscribers with the exact same timestamp.
    for (let s = 1; s <= 3; s += 1) {
      fakeNow += 1_000;
      for (const entry of [...intervals.values()]) entry.fn();
      expect(store.getSnapshot()).toBe(stableDemoMs + s * 1_000);
    }
    expect(sidebarTicks).toEqual([
      stableDemoMs + 1_000,
      stableDemoMs + 2_000,
      stableDemoMs + 3_000,
    ]);
    expect(rowTicks).toEqual(sidebarTicks);
    expect(barTicks).toEqual(sidebarTicks);

    // Visibility wakeup catches up immediately after background sleep.
    fakeNow += 5_000;
    visibility.fn?.();
    expect(store.getSnapshot()).toBe(stableDemoMs + 8_000);

    // Switching projects resets the demo anchor cleanly.
    const otherProjectDemoMs = Date.parse("2026-12-04T12:00:00.000Z");
    store.configure({
      enabled: true,
      demoEnabled: true,
      scopeKey: "other-project",
      stableDemoMs: otherProjectDemoMs,
      resolveIntervalMs: () => 1_000,
    });
    expect(store.getSnapshot()).toBe(otherProjectDemoMs);

    // Disabling (disconnected) stops the interval.
    store.configure({
      enabled: false,
      demoEnabled: false,
      scopeKey: "other-project",
      stableDemoMs: null,
      resolveIntervalMs: () => 1_000,
    });
    expect(intervals.size).toBe(0);

    // Re-enabling in live mode respects dynamic interval transitions (1s -> 15s -> null).
    let dynamicInterval: number | null = 1_000;
    store.configure({
      enabled: true,
      demoEnabled: false,
      scopeKey: "other-project",
      stableDemoMs: null,
      resolveIntervalMs: () => dynamicInterval,
    });
    expect([...intervals.values()][0]?.ms).toBe(1_000);
    dynamicInterval = 15_000;
    fakeNow += 1_000;
    for (const entry of [...intervals.values()]) entry.fn();
    expect([...intervals.values()][0]?.ms).toBe(15_000);
    dynamicInterval = null;
    fakeNow += 15_000;
    for (const entry of [...intervals.values()]) entry.fn();
    expect(intervals.size).toBe(0);

    // Unsubscribing cleans up listeners and visibility handler.
    unsubSidebar();
    unsubRow();
    unsubBar();
    expect(store.subscriberCount()).toBe(0);
    expect(visibility.fn).toBeNull();
    store.dispose();
  });

  it.each(["en", "zh"] as UiLocale[])(
    "drives Sidebar, Task row, and Live bar from one LiveClockContext store without nowMs props (%s)",
    async locale => {
      setUiLocale(locale);
      const runtime = createM8StubRuntime({ tasks: "review-clock" });
      const [{ conversation, entries }, { workItems }] = await Promise.all([
        runtime.m8.getConversation("records"),
        runtime.m8.listWorkItems("records"),
      ]);
      const reviewing = workItems.find(item => item.id === "task-24")!;
      const startMs = Date.parse(reviewing.workStartedAt!);
      let fakeNow = startMs + 161_000;

      const store = createLiveClockStore({
        now: () => fakeNow,
        setInterval: () => 0 as unknown as ReturnType<typeof setInterval>,
        clearInterval: () => {},
        onVisibilityVisible: () => () => {},
      });
      store.configure({
        enabled: true,
        demoEnabled: true,
        scopeKey: "records",
        stableDemoMs: startMs + 161_000,
        resolveIntervalMs: () => 1_000,
      });

      const renderBoth = () => ({
        sidebarHtml: renderToStaticMarkup(
          <LiveClockContext.Provider value={store}>
            <SidebarContent
              projects={[{ id: "records", name: "records", path: "/tmp/records", addedAt: "2026-12-03T09:00:00.000Z" }]}
              selectedProjectId="records"
              taskGroups={groupWorkItemsForSidebar(workItems, [])}
              conversationEntries={entries}
              selectedTaskId={null}
              onSelectProject={() => {}}
              onOpenAddProject={() => {}}
              onSelectTask={() => {}}
              onOpenSettings={() => {}}
              onCollapse={() => {}}
              connectionStatus="Connected"
              isDemoMode={true}
            />
          </LiveClockContext.Provider>,
        ),
        convHtml: renderToStaticMarkup(
          <LiveClockContext.Provider value={store}>
            <ConversationView
              conversation={conversation}
              entries={entries}
              nextBeforeSeq={null}
              loadingHistory={false}
              workItems={workItems}
              boardScene={null}
              composerAnchors={[]}
              onLoadEarlier={async () => {}}
              onSendMessage={async () => {}}
              onRemoveAnchor={() => {}}
              onOpenBoardAnchor={() => {}}
              cardCallbacks={noopCardCallbacks}
              isDemoMode={true}
            />
          </LiveClockContext.Provider>,
        ),
      });

      const initialExpected = locale === "zh" ? "2 分 41 秒" : "2m 41s";
      const first = renderBoth();
      expect(first.sidebarHtml).toContain(initialExpected);
      expect(first.convHtml).toContain(initialExpected);

      // Advance the store by 2 seconds: every surface advances identically.
      fakeNow += 2_000;
      store.tick();
      const nextExpected = locale === "zh" ? "2 分 43 秒" : "2m 43s";
      const second = renderBoth();
      expect(second.sidebarHtml).toContain(nextExpected);
      expect(second.convHtml).toContain(nextExpected);
      store.dispose();
    },
  );

  it("keeps clock ticking state out of App.tsx so App and BoardView never render on a tick", () => {
    const appSource = readFileSync(resolve(import.meta.dir, "../App.tsx"), "utf8");
    expect(appSource).toContain("createLiveClockStore");
    expect(appSource).toContain("<LiveClockContext.Provider value={liveClock}>");
    expect(appSource).not.toContain("sharedRealClockMs");
    expect(appSource).not.toContain("setSharedRealClockMs");
    expect(appSource).not.toContain("nowMs={sharedNowMs}");
  });
});

describe("keep-up-with-the-person 2.8 & 2.11: held and queued messages after Stop", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "marks a held message beside a stopped one, clears the note once held is gone, and shows queued behind a running turn (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const { stoppedText, heldText } = buildDemoStopPairTexts(locale);
      const base = { projectId: "records", createdAt: "2026-12-03T09:00:00.000Z" };

      const stoppedEntry = conversationEntrySchema.parse({
        ...base,
        id: "m-stopped",
        seq: 1,
        kind: "message",
        message: { role: "user", text: stoppedText, anchors: [], stopped: true },
      });
      const heldEntry = conversationEntrySchema.parse({
        ...base,
        id: "m-held",
        seq: 2,
        kind: "message",
        message: { role: "user", text: heldText, anchors: [], held: true },
      });
      const closedWithHeldConv = {
        projectId: "records",
        waitingMessageIds: ["m-held"],
        coordinator: {
          profileId: "default:claude",
          sessionId: null,
          status: "closed" as const,
        },
      };

      expect(countHeldUserMessages([stoppedEntry, heldEntry])).toBe(1);
      expect(queuedCoordinatorMessageIds(closedWithHeldConv).size).toBe(0);

      // 1. After Stop: stopped note on first, held note on second, and post-Stop line above composer
      const afterStopHtml = renderToStaticMarkup(
        <ConversationView
          conversation={closedWithHeldConv}
          entries={[stoppedEntry, heldEntry]}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          coordinatorStarts={createCoordinatorStartStore(async () => {})}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      ).replaceAll("&#x27;", "'");

      expect(afterStopHtml).toContain('data-message-stopped="true"');
      expect(afterStopHtml).toContain(strings.conversation.stoppedMessage);
      expect(afterStopHtml).toContain('data-message-held="true"');
      expect(afterStopHtml).toContain(strings.conversation.heldMessage);
      expect(afterStopHtml).not.toContain('data-message-queued="true"');
      // Line above composer fits after Stop: nothing running, waiting message goes along with next
      expect(afterStopHtml).toContain('data-coordinator-held="true"');
      expect(afterStopHtml).toContain(strings.coordinatorTrouble.waitingHeld(1));
      expect(afterStopHtml).toContain(strings.coordinatorTrouble.startNow);

      // Also fits when waitingMessageIds is empty while held entries remain on a closed coordinator
      const withoutWaitingIdsHtml = renderToStaticMarkup(
        <CoordinatorNotice
          conversation={{ ...closedWithHeldConv, waitingMessageIds: [] }}
          entries={[stoppedEntry, heldEntry]}
          placement="note"
          store={createCoordinatorStartStore(async () => {})}
          onOpenAgentSettings={() => {}}
          focusTarget="textarea"
          locale={locale}
        />,
      ).replaceAll("&#x27;", "'");
      expect(withoutWaitingIdsHtml).toContain('data-coordinator-held="true"');
      expect(withoutWaitingIdsHtml).toContain(strings.coordinatorTrouble.waitingHeld(1));

      // Board rail and Board composer status also reflect held messages after Stop
      const railHtml = renderToStaticMarkup(
        <CoordinatorNotice
          conversation={closedWithHeldConv}
          entries={[stoppedEntry, heldEntry]}
          placement="rail"
          store={createCoordinatorStartStore(async () => {})}
          onOpenAgentSettings={() => {}}
          focusTarget=".board-rail-title"
          locale={locale}
        />,
      ).replaceAll("&#x27;", "'");
      expect(railHtml).toContain(strings.coordinatorTrouble.waitingHeld(1));
      expect(
        resolveBoardComposerStatus({
          conversation: closedWithHeldConv,
          sentTarget: null,
          coordinatorActivity: null,
          disconnected: false,
          heldCount: 1,
          locale,
        }),
      ).toMatchObject({
        kind: "waiting",
        tone: "warning",
        text: strings.coordinatorTrouble.waitingHeld(1),
      });

      // 2. Once `held` is gone (delivered), the held note and held composer line disappear
      const deliveredEntry = conversationEntrySchema.parse({
        ...base,
        id: "m-held",
        seq: 2,
        kind: "message",
        message: { role: "user", text: heldText, anchors: [] },
      });
      const deliveredHtml = renderToStaticMarkup(
        <ConversationView
          conversation={{
            projectId: "records",
            waitingMessageIds: [],
            coordinator: {
              profileId: "default:claude",
              sessionId: "coord-2",
              status: "idle",
            },
          }}
          entries={[stoppedEntry, deliveredEntry]}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      ).replaceAll("&#x27;", "'");

      expect(deliveredHtml).toContain(strings.conversation.stoppedMessage);
      expect(deliveredHtml).not.toContain('data-message-held="true"');
      expect(deliveredHtml).not.toContain(strings.conversation.heldMessage);
      expect(deliveredHtml).not.toContain('data-coordinator-held="true"');

      // 3. Post-Stop "Stopped." / "已停止。" notice appends held waiting info when heldCount > 0
      const baseStopped = strings.conversation.stoppedSummary([], 0);
      const stoppedWithHeld = formatStopNoticeWithHeld(baseStopped, 1, strings);
      expect(stoppedWithHeld).toContain(baseStopped);
      expect(stoppedWithHeld).toContain(strings.conversation.stoppedHeldSuffix(1));
      const stoppedTasksAndHeld = formatStopNoticeWithHeld(
        strings.conversation.stoppedSummary([2], 0),
        2,
        strings,
      );
      expect(stoppedTasksAndHeld).toContain("#2");
      expect(stoppedTasksAndHeld).toContain(strings.conversation.stoppedHeldSuffix(2));
      expect(
        formatStopNoticeWithHeld(strings.conversation.alreadyStoppedNotice, 1, strings),
      ).toBe(strings.conversation.alreadyStoppedNotice);

      const postStopBarHtml = renderToStaticMarkup(
        <ConversationLiveBar
          liveBar={buildLiveBarViewModel({
            coordinator: closedWithHeldConv.coordinator,
            workItems: [],
            pendingDecisions: [],
            strings,
          })}
          stopNotice={stoppedWithHeld}
        />,
      ).replaceAll("&#x27;", "'");
      expect(postStopBarHtml).toContain('data-stop-notice="true"');
      expect(postStopBarHtml).toContain(stoppedWithHeld!);

      // 4. Queued message behind a running turn shows the queued note only when reliably running
      const runningConv = {
        projectId: "records",
        waitingMessageIds: ["m-queued"],
        coordinator: {
          profileId: "default:claude",
          sessionId: "coord-1",
          status: "running" as const,
          activeTurnId: "turn-1",
        },
      };
      expect([...queuedCoordinatorMessageIds(runningConv)]).toEqual(["m-queued"]);
      expect(
        queuedCoordinatorMessageIds({
          ...runningConv,
          coordinator: { ...runningConv.coordinator, status: "starting" },
        }).size,
      ).toBe(0);

      const firstActive = conversationEntrySchema.parse({
        ...base,
        id: "m-active",
        seq: 1,
        kind: "message",
        message: { role: "user", text: stoppedText, anchors: [] },
      });
      const secondQueued = conversationEntrySchema.parse({
        ...base,
        id: "m-queued",
        seq: 2,
        kind: "message",
        message: { role: "user", text: heldText, anchors: [] },
      });
      const runningHtml = renderToStaticMarkup(
        <ConversationView
          conversation={runningConv}
          entries={[firstActive, secondQueued]}
          nextBeforeSeq={null}
          loadingHistory={false}
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      ).replaceAll("&#x27;", "'");
      expect(runningHtml.split('data-message-queued="true"')).toHaveLength(2);
      expect(runningHtml).toContain(strings.conversation.queuedMessage);
      expect(runningHtml).not.toContain('data-message-held="true"');
      expect(runningHtml).not.toContain('data-message-stopped="true"');

      // Disconnected hides the queued note so stale queue data isn't invented
      const disconnectedHtml = renderToStaticMarkup(
        <ConversationView
          conversation={runningConv}
          entries={[firstActive, secondQueued]}
          nextBeforeSeq={null}
          loadingHistory={false}
          connectionStatus="Reconnecting"
          workItems={[]}
          boardScene={null}
          composerAnchors={[]}
          onLoadEarlier={async () => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
          onOpenBoardAnchor={() => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(disconnectedHtml).not.toContain('data-message-queued="true"');

      // 5. Held answer on a collapsed qa_line propagates held cleanly
      const qaItems = buildConversationTimeline({
        workItems: [],
        entries: [
          conversationEntrySchema.parse({
            ...base,
            id: "q-1",
            seq: 1,
            kind: "card",
            card: {
              kind: "question",
              sessionId: "coord-1",
              text: "Which format?",
              resolution: { status: "answered", messageId: "a-1", resolvedAt: base.createdAt },
            },
          }),
          conversationEntrySchema.parse({
            ...base,
            id: "a-1",
            seq: 2,
            kind: "message",
            message: { role: "user", text: "CSV", anchors: [], questionCardId: "q-1", held: true },
          }),
        ],
      });
      expect(qaItems).toMatchObject([{ kind: "qa_line", answerText: "CSV", held: true }]);
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "supports coordinator=stopped-held and interactive coordinator=running-queued demo states (%s)",
    async locale => {
      setUiLocale(locale);
      expect(parseDemoConfig("?demo=m8&coordinator=stopped-held")?.board).toEqual({
        coordinator: "stopped-held",
      });
      expect(parseDemoConfig("?demo=m8&coordinator=running-queued")?.board).toEqual({
        coordinator: "running-queued",
      });

      // Pre-seeded stopped-held state
      const heldStub = createM8StubRuntime({ coordinator: "stopped-held" });
      const heldInit = await heldStub.m8.getConversation("records");
      expect(heldInit.conversation.coordinator?.status).toBe("closed");
      expect(heldInit.conversation.waitingMessageIds).toEqual([DEMO_HELD_MSG_ID]);
      const stoppedMsg = heldInit.entries.find(e => e.id === DEMO_STOPPED_MSG_ID);
      const heldMsg = heldInit.entries.find(e => e.id === DEMO_HELD_MSG_ID);
      expect(stoppedMsg).toMatchObject({ message: { role: "user", stopped: true } });
      expect(heldMsg).toMatchObject({ message: { role: "user", held: true } });

      // Interactive running-queued -> Stop -> send next message flow
      const stub = createM8StubRuntime({ coordinator: "running-queued" });
      const before = await stub.m8.getConversation("records");
      expect(before.conversation.coordinator?.status).toBe("running");
      expect(before.conversation.waitingMessageIds).toEqual([DEMO_HELD_MSG_ID]);
      const activeTurnId = before.conversation.coordinator!.activeTurnId!;

      await stub.m8.stopCoordinatorTurn("records", { turnId: activeTurnId });
      const afterStop = await stub.m8.getConversation("records");
      expect(afterStop.conversation.coordinator?.status).toBe("closed");
      expect(afterStop.conversation.waitingMessageIds).toEqual([DEMO_HELD_MSG_ID]);
      expect(afterStop.entries.find(e => e.id === DEMO_STOPPED_MSG_ID)).toMatchObject({
        message: { role: "user", stopped: true },
      });
      expect(afterStop.entries.find(e => e.id === DEMO_HELD_MSG_ID)).toMatchObject({
        message: { role: "user", held: true },
      });

      // Sending a new message clears `held` on the waiting message and delivers without answering the stopped one
      await stub.m8.sendConversationMessage("records", {
        text: locale === "zh" ? "顺便检查一下筛选按钮。" : "Also check the filter button.",
        anchors: [],
      });
      const afterNext = await stub.m8.getConversation("records");
      expect(afterNext.conversation.coordinator?.status).toBe("idle");
      expect(afterNext.conversation.waitingMessageIds ?? []).toEqual([]);
      const heldCleared = afterNext.entries.find(e => e.id === DEMO_HELD_MSG_ID);
      expect(heldCleared?.kind === "message" && heldCleared.message.role === "user" && heldCleared.message.held).toBeFalsy();
      const stoppedStill = afterNext.entries.find(e => e.id === DEMO_STOPPED_MSG_ID);
      expect(stoppedStill).toMatchObject({ message: { role: "user", stopped: true } });
    },
  );

  it("keeps new 2.8 Chinese strings concise and free of forbidden wording", () => {
    const zhNew = [
      STRINGS_ZH.conversation.heldMessage,
      STRINGS_ZH.conversation.queuedMessage,
      STRINGS_ZH.conversation.stoppedHeldSuffix(1),
      STRINGS_ZH.conversation.stoppedHeldSuffix(2),
      STRINGS_ZH.coordinatorTrouble.waitingHeld(1),
      STRINGS_ZH.coordinatorTrouble.waitingHeld(2),
      buildDemoStopPairTexts("zh").stoppedText,
      buildDemoStopPairTexts("zh").heldText,
    ];
    for (const s of zhNew) {
      expect(s.includes("说"), `ZH string contains 说: ${s}`).toBe(false);
      expect(s.includes("协调器"), `ZH string contains 协调器: ${s}`).toBe(false);
      expect(s.includes("落地"), `ZH string contains 落地: ${s}`).toBe(false);
    }
    expect(STRINGS_EN.conversation.heldMessage.length).toBeGreaterThan(0);
    expect(STRINGS_ZH.coordinatorTrouble.waitingHeld(1)).toContain("主 Agent");
  });
});
