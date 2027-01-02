import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BoardM8Decision,
  BoardM8Working,
  ConversationCardEntry,
  PendingDecisionEntry,
  Project,
} from "@ygg/protocol";
import {
  buildDemoSecondQuestion,
  buildDemoShortAnswerQuestion,
  createM8StubRuntime,
  DEMO_SECOND_QUESTION_ID,
  DEMO_SHORT_ANSWER_QUESTION_ID,
  parseDemoConfig,
} from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildL1RailViewModel,
  formatLocalizedBranchStatusLine,
} from "./board.js";
import {
  deriveBoardFeatureWorkStatus,
  doesFeatureMatchBoardFilter,
  isWorkingRefRunning,
} from "./board-filters.js";
import { buildL0WorkingTasks } from "./board-m8.js";
import { getInitialLandConfirmation } from "./m8-checks.js";
import { buildDecisionsTrayViewModel } from "./m8-legibility.js";
import {
  canUseQuestionShortAnswer,
  executeQuestionShortAnswer,
  normalizeQuestionShortAnswer,
  questionShortAnswersByCardId,
} from "./task-confirmation.js";
import {
  BoardM8DecisionCard,
  BoardM8ReadyCard,
  QuestionShortAnswersContext,
} from "../views/BoardM8Cards.js";
import { ConversationCardView } from "../views/ConversationCardView.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";

const noop = () => {};
const noopAsync = async () => {};

const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += needle.length;
  }
  return count;
}

const LOCALES: readonly UiLocale[] = ["en", "zh"];

afterEach(() => {
  setUiLocale("en");
});

describe("said-in-order 2.1: one-click short answer button on question cards (EN + ZH)", () => {
  test("normalizes single-line short answers and guards draft precedence, disconnect, and double-clicks", async () => {
    expect(normalizeQuestionShortAnswer("  按推荐的做  ")).toBe("按推荐的做");
    expect(normalizeQuestionShortAnswer("   ")).toBeNull();
    expect(normalizeQuestionShortAnswer(undefined)).toBeNull();
    expect(normalizeQuestionShortAnswer("line1\nline2")).toBeNull();

    expect(
      canUseQuestionShortAnswer({
        shortAnswer: "按推荐的做",
        draftText: "",
        busy: false,
        confirming: false,
        canAnswer: true,
      }),
    ).toBe(true);
    // Any text in the field disables the short-answer button so typed text always wins.
    expect(
      canUseQuestionShortAnswer({
        shortAnswer: "按推荐的做",
        draftText: "改用方案 B",
        busy: false,
        confirming: false,
        canAnswer: true,
      }),
    ).toBe(false);
    // Disconnected, busy, or confirming guards disable it.
    expect(
      canUseQuestionShortAnswer({
        shortAnswer: "按推荐的做",
        draftText: "",
        busy: false,
        confirming: false,
        canAnswer: false,
      }),
    ).toBe(false);
    expect(
      canUseQuestionShortAnswer({
        shortAnswer: "按推荐的做",
        draftText: "",
        busy: true,
        confirming: false,
        canAnswer: true,
      }),
    ).toBe(false);
    expect(
      canUseQuestionShortAnswer({
        shortAnswer: "按推荐的做",
        draftText: "",
        busy: false,
        confirming: true,
        canAnswer: true,
      }),
    ).toBe(false);

    // Double clicks send exactly once through the shared answer path.
    const sent: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const inFlight = { current: false };
    const first = executeQuestionShortAnswer({
      shortAnswer: "Go with plan A",
      draftText: "",
      busy: false,
      confirming: false,
      canAnswer: true,
      inFlight,
      onSubmit: async text => {
        sent.push(text);
        await gate;
        return true;
      },
    });
    const second = executeQuestionShortAnswer({
      shortAnswer: "Go with plan A",
      draftText: "",
      busy: false,
      confirming: false,
      canAnswer: true,
      inFlight,
      onSubmit: async text => {
        sent.push(text);
        return true;
      },
    });
    expect(await second).toEqual({ sent: false });
    release();
    expect(await first).toEqual({ sent: true, text: "Go with plan A", outcome: true });
    expect(sent).toEqual(["Go with plan A"]);

    // Typed text prevents sending via the short-answer path.
    const blockedByDraft = await executeQuestionShortAnswer({
      shortAnswer: "Go with plan A",
      draftText: "Plan B instead",
      busy: false,
      confirming: false,
      canAnswer: true,
      inFlight,
      onSubmit: async text => {
        sent.push(text);
        return true;
      },
    });
    expect(blockedByDraft).toEqual({ sent: false });
    expect(sent).toEqual(["Go with plan A"]);
  });

  for (const locale of LOCALES) {
    test(`renders one short-answer button beside Reply in tray, card, and Board rail; omits when absent; guards disconnect & answered (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const demo = buildDemoShortAnswerQuestion(locale);
      expect(demo.text.split("\n")).toHaveLength(16);
      if (locale === "zh") {
        expect(demo.text).not.toContain("说");
        expect(demo.shortAnswer).not.toContain("说");
        expect(buildDemoSecondQuestion("zh")).not.toContain("说");
      }

      const withShort: PendingDecisionEntry = {
        id: DEMO_SHORT_ANSWER_QUESTION_ID,
        projectId: "records",
        seq: 10,
        createdAt: "2026-12-03T09:00:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: demo.text,
          shortAnswer: demo.shortAnswer,
          resolution: null,
        },
      };
      const withoutShort: PendingDecisionEntry = {
        id: DEMO_SECOND_QUESTION_ID,
        projectId: "records",
        seq: 11,
        createdAt: "2026-12-03T09:01:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: buildDemoSecondQuestion(locale),
          resolution: null,
        },
      };

      // Tray: shows exactly one short-answer button beside Reply when connected.
      const trayVm = buildDecisionsTrayViewModel({
        pendingDecisions: [withShort],
        workItems: [],
      });
      const trayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={trayVm}
          disconnected={false}
          onResolveApproval={noopAsync}
          onAnswerQuestion={noopAsync}
        />,
      );
      expect(countOccurrences(trayHtml, 'data-action="short-answer"')).toBe(1);
      expect(trayHtml).toContain(`data-short-answer="${demo.shortAnswer}"`);
      expect(trayHtml).toContain(`>${demo.shortAnswer}</button>`);
      expect(trayHtml).toContain(`>${strings.cards.questionSubmit}</button>`);
      expect(trayHtml).not.toMatch(/data-action="short-answer"[^>]*disabled/);

      // Disconnected: short-answer button is disabled along with Reply.
      const offlineHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={trayVm}
          disconnected={true}
          onResolveApproval={noopAsync}
          onAnswerQuestion={noopAsync}
        />,
      );
      expect(offlineHtml).toMatch(/data-action="short-answer"[^>]*disabled/);

      // Card without shortAnswer renders NO short-answer button.
      const noShortTrayHtml = renderToStaticMarkup(
        <PendingDecisionsTray
          tray={buildDecisionsTrayViewModel({ pendingDecisions: [withoutShort], workItems: [] })}
          disconnected={false}
          onResolveApproval={noopAsync}
          onAnswerQuestion={noopAsync}
        />,
      );
      expect(noShortTrayHtml).not.toContain('data-action="short-answer"');

      // Answered question card hides the form & button.
      expect(withShort.card.kind).toBe("question");
      if (withShort.card.kind !== "question") return;
      const answeredEntry: ConversationCardEntry = {
        ...withShort,
        card: {
          ...withShort.card,
          resolution: {
            status: "answered",
            messageId: "msg-ans-1",
            resolvedAt: "2026-12-03T09:02:00.000Z",
          },
        },
      };
      const answeredHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={answeredEntry}
          workItemsById={new Map()}
          callbacks={{
            onOpenTask: noop,
            onResolveApproval: noopAsync,
            onAnswerQuestion: noopAsync,
            onReassignRoute: noopAsync,
            onLandTask: async () => ({ status: "accepted" }),
            onRunHostCheckTask: noopAsync,
            onRebaseRetestTask: noopAsync,
            onCancelTask: noopAsync,
            onDiscardTask: noopAsync,
          }}
        />,
      );
      expect(answeredHtml).not.toContain('data-action="short-answer"');
      expect(answeredHtml).not.toContain("m8-question-form");

      // Board rail question card receives shortAnswer via QuestionShortAnswersContext.
      const shortMap = questionShortAnswersByCardId([], [withShort, withoutShort]);
      expect(shortMap.get(DEMO_SHORT_ANSWER_QUESTION_ID)).toBe(demo.shortAnswer);
      expect(shortMap.has(DEMO_SECOND_QUESTION_ID)).toBe(false);
      const boardDecision: BoardM8Decision = {
        cardId: DEMO_SHORT_ANSWER_QUESTION_ID,
        kind: "question",
        question: demo.text,
        text: demo.text,
        since: "2026-12-03T09:00:00.000Z",
        featureIds: [],
        intent: {
          code: "answer_question",
          params: { cardId: DEMO_SHORT_ANSWER_QUESTION_ID },
          enabled: true,
          disabledReason: null,
        },
      };
      const boardHtml = renderToStaticMarkup(
        <QuestionShortAnswersContext.Provider value={shortMap}>
          <BoardM8DecisionCard
            decision={boardDecision}
            features={[]}
            boardLocale={locale}
            mutationBusy={false}
            onDispatchIntent={noop}
            onDispatchM8={async () => ({ ok: true, kind: "answered" })}
          />
        </QuestionShortAnswersContext.Provider>,
      );
      expect(countOccurrences(boardHtml, 'data-action="short-answer"')).toBe(1);
      expect(boardHtml).toContain(`>${demo.shortAnswer}</button>`);

      // Demo stub end-to-end: sending shortAnswer answers and closes the card identically to typing.
      const stub = createM8StubRuntime({ decisions: "short-answer" });
      const before = await stub.m8.getConversation("records");
      const openQ = before.entries.find(
        (e): e is ConversationCardEntry =>
          e.kind === "card" && e.card.kind === "question" && e.id === DEMO_SHORT_ANSWER_QUESTION_ID,
      )!;
      expect(openQ.card.kind).toBe("question");
      if (openQ.card.kind === "question") {
        expect(openQ.card.shortAnswer).toBe(demo.shortAnswer);
        expect(openQ.card.resolution).toBeNull();
      }
      await stub.m8.answerQuestionCard("records", DEMO_SHORT_ANSWER_QUESTION_ID, {
        text: demo.shortAnswer,
      });
      const after = await stub.m8.getConversation("records");
      const closedQ = after.entries.find(
        (e): e is ConversationCardEntry =>
          e.kind === "card" && e.card.kind === "question" && e.id === DEMO_SHORT_ANSWER_QUESTION_ID,
      )!;
      if (closedQ.card.kind === "question") {
        expect(closedQ.card.resolution?.status).toBe("answered");
      }
      const answerMsg = after.entries.find(
        e => e.kind === "message" && e.message.role === "user" && e.message.questionCardId === DEMO_SHORT_ANSWER_QUESTION_ID,
      );
      expect(answerMsg?.kind === "message" && answerMsg.message.text).toBe(demo.shortAnswer);
    });
  }
});

describe("said-in-order 2.2: question card height uses available space (CSS & demo states)", () => {
  test("CSS leaves ~160px of transcript, lets single card grow unbounded inside tray, and prioritizes first card when 2+ are open", () => {
    expect(shellCss).toMatch(
      /\.m8-conversation\s*>\s*\.m8-composer-dock\s*\{[^}]*max-height:\s*calc\(100%\s*-\s*160px\);/su,
    );
    expect(shellCss).toMatch(
      /\.m8-decisions-tray\s*\{[^}]*flex:\s*0\s+1\s+auto;[^}]*min-height:\s*0;/su,
    );
    expect(shellCss).toMatch(
      /\.m8-tray-decision-card:only-child\s+\.m8-question-scroll-body\s*\{[^}]*max-height:\s*none;/su,
    );
    expect(shellCss).toMatch(
      /\.m8-tray-decision-card:first-child:not\(:only-child\)\s+\.m8-question-scroll-body\s*\{[^}]*max-height:/su,
    );
    expect(shellCss).toMatch(
      /\.m8-tray-decision-card:not\(:first-child\)\s+\.m8-question-scroll-body\s*\{[^}]*max-height:/su,
    );
    expect(shellCss).toMatch(/\.m8-live-bar-wrap\s*\{[^}]*flex-shrink:\s*0;/su);
  });

  test("parses and seeds decisions=short-answer and decisions=two-questions in EN and ZH", async () => {
    expect(parseDemoConfig("?demo=m8&decisions=short-answer")?.board?.decisions).toBe("short-answer");
    expect(parseDemoConfig("?demo=m8&decisions=two-questions")?.board?.decisions).toBe("two-questions");

    for (const locale of LOCALES) {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ decisions: "two-questions" });
      const conv = await stub.m8.getConversation("records");
      const openQuestions = conv.entries.filter(
        (e): e is ConversationCardEntry =>
          e.kind === "card" && e.card.kind === "question" && e.card.resolution === null,
      );
      expect(openQuestions).toHaveLength(2);
      if (openQuestions[0]!.card.kind === "question") {
        expect(openQuestions[0]!.card.shortAnswer).toBe(buildDemoShortAnswerQuestion(locale).shortAnswer);
      }
      if (openQuestions[1]!.card.kind === "question") {
        expect(openQuestions[1]!.card.shortAnswer).toBeUndefined();
      }
    }
  });
});

describe("said-in-order 2.3: header shows muted parent folder only when project names collide (EN + ZH)", () => {
  for (const locale of LOCALES) {
    test(`MiddleHeader displays muted parent beside colliding name and omits it for unique projects (${locale})`, () => {
      setUiLocale(locale);
      const projects: Project[] = [
        { id: "records", name: "records", path: "/workspace/records", addedAt: "2026-12-03T09:00:00.000Z" },
        { id: "ledger-m", name: "ledger", path: "/workspace/m/ledger", addedAt: "2026-12-03T09:01:00.000Z" },
        { id: "ledger-r", name: "ledger", path: "/workspace/r/ledger", addedAt: "2026-12-03T09:02:00.000Z" },
      ];

      const collidingHtml = renderToStaticMarkup(
        <MiddleHeader
          project={projects[2]!}
          projects={projects}
          coordinator={null}
          mode="chat"
          onChangeMode={noop}
          onOpenCoordinatorSettings={noop}
          isDemoMode={true}
          rightPanelOpen={false}
          onToggleRightPanel={noop}
          canToggleRightPanel={false}
        />,
      );
      expect(collidingHtml).toContain("ledger");
      expect(collidingHtml).toContain('class="m8-project-parent" data-project-parent="r/"');
      expect(collidingHtml).toContain('aria-label="r/ledger"');

      const uniqueHtml = renderToStaticMarkup(
        <MiddleHeader
          project={projects[0]!}
          projects={projects}
          coordinator={null}
          mode="chat"
          onChangeMode={noop}
          onOpenCoordinatorSettings={noop}
          isDemoMode={true}
          rightPanelOpen={false}
          onToggleRightPanel={noop}
          canToggleRightPanel={false}
        />,
      );
      expect(uniqueHtml).toContain("records");
      expect(uniqueHtml).not.toContain("data-project-parent");
      expect(uniqueHtml).not.toContain("m8-project-parent");
    });
  }
});

describe("said-in-order Ready Tasks in Working list: excluded from rail running work, shown by Working filter (EN + ZH)", () => {
  for (const locale of LOCALES) {
    test(`Ready Tasks marked ready: true stay out of L0/L1 running work lists while Working filter matches their features (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups", skips: "all" });
      const sceneRes = await stub.api.getBoardScene("records");
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") return;
      const scene = sceneRes.scene;

      // All 3 Ready Tasks are in scene.m8.working with ready: true and in scene.m8.ready.
      expect(scene.m8?.ready).toHaveLength(3);
      const readyWorking = scene.m8?.working?.filter(entry => entry.ready === true) ?? [];
      expect(readyWorking).toHaveLength(3);
      for (const entry of readyWorking) {
        expect(isWorkingRefRunning(entry)).toBe(false);
      }

      // L0 rail running-work list leaves Ready Tasks out even without workItemsById.
      expect(buildL0WorkingTasks(scene, locale)).toEqual([]);

      // L1 feature rail leaves Ready Tasks out of Working now (they belong in Waiting for you / Ready).
      for (const readyItem of scene.m8!.ready) {
        for (const featureId of readyItem.featureIds) {
          const l1 = buildL1RailViewModel(scene, featureId)!;
          expect(l1.workingTasks).toEqual([]);
          // Feature work status does not show active running/executing mark for a Ready-only Task.
          const ws = deriveBoardFeatureWorkStatus(scene, featureId, false);
          expect(ws.isWorking).toBe(false);
          expect(ws.isExecuting).toBe(false);
          // Working filter ("进行中" / "Working") DOES match their features.
          expect(doesFeatureMatchBoardFilter(scene, featureId, "working")).toBe(true);
        }
      }

      // Fallback when filterFeatureIds is absent still matches Ready entries in Working filter.
      const withoutFilterIds = structuredClone(scene);
      delete withoutFilterIds.m8!.filterFeatureIds;
      expect(doesFeatureMatchBoardFilter(withoutFilterIds, "wide-chars", "working")).toBe(true);

      // Genuine running entry without ready: true still counts as running.
      const liveEntry: BoardM8Working = {
        ...readyWorking[0]!,
        executing: true,
      };
      delete liveEntry.ready;
      expect(isWorkingRefRunning(liveEntry)).toBe(true);
    });
  }
});

describe("said-in-order 2.4: clean Ready line toggle, single skip list in Merge tab, and test-only branch line (EN + ZH)", () => {
  for (const locale of LOCALES) {
    test(`clean Ready entry makes the first line itself the disclosure toggle without repeating it (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups", skips: "all" });
      const list = await stub.m8.listWorkItems("records");
      const cleanTask = list.workItems.find(item => item.id === "task-31")!;
      const sceneRes = await stub.api.getBoardScene("records");
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") return;
      const readyClean = sceneRes.scene.m8!.ready.find(r => r.workItemId === "task-31")!;

      const html = renderToStaticMarkup(
        <BoardM8ReadyCard
          item={readyClean}
          liveWorkItem={cleanTask}
          features={[]}
          boardLocale={locale}
          mutationBusy={false}
          onDispatchIntent={noop}
          onDispatchM8={async () => ({ ok: true, kind: "merged" })}
        />,
      );
      const expectedLine =
        locale === "zh"
          ? "检查通过 · 531 通过 · 31 跳过（与 master 相同）"
          : "Checks passed · 531 passed · 31 skipped (same as master)";
      expect(html).toContain(`<summary>${expectedLine}</summary>`);
      expect(countOccurrences(html, expectedLine)).toBe(1);
      // No second line repeating "same as master" / "与 master 相同"
      expect(countOccurrences(html, locale === "zh" ? "与 master 相同" : "same as master")).toBe(1);
      expect(html).toContain("test_pandas_dataframe");
    });

    test(`Merge tab shows new skip names once: in the check box while closed, and only in the confirmation when open (${locale})`, async () => {
      setUiLocale(locale);
      const stub = createM8StubRuntime({ board: "groups", skips: "all" });
      const list = await stub.m8.listWorkItems("records");
      const newSkipTask = list.workItems.find(item => item.id === "task-32")!;
      expect(newSkipTask.state).toBe("ready");
      if (newSkipTask.state !== "ready") return;
      const commonProps = {
        workItem: newSkipTask,
        detail: null,
        detailLoading: false,
        detailError: null,
        workerEvents: [],
        workItems: list.workItems,
        activeTab: "land" as const,
        onChangeTab: noop,
        onBoardMode: false,
        onClose: noop,
        onSendMessage: noopAsync,
        onCancel: noopAsync,
        onDiscard: noopAsync,
        onRebaseRetest: noopAsync,
        onLand: async () => ({ status: "accepted" as const }),
        cardCallbacks: {
          onOpenTask: noop,
          onResolveApproval: noopAsync,
          onAnswerQuestion: noopAsync,
          onReassignRoute: noopAsync,
          onLandTask: async () => ({ status: "accepted" as const }),
          onRunHostCheckTask: noopAsync,
          onRebaseRetestTask: noopAsync,
          onCancelTask: noopAsync,
          onDiscardTask: noopAsync,
        },
      };

      // Before confirmation opens: skip names appear once, in the check box.
      const closedHtml = renderToStaticMarkup(<TaskPanel {...commonProps} />);
      expect(countOccurrences(closedHtml, "test_columns_with_spaces")).toBe(1);
      expect(countOccurrences(closedHtml, "TestWideChars :: test_cjk_wrap_column")).toBe(1);

      // With Merge confirmation open: skip names still appear ONCE, inside the confirmation.
      const confirm = getInitialLandConfirmation(
        newSkipTask.checks,
        newSkipTask.candidateSha,
        newSkipTask.diffFlags,
        newSkipTask.hostCheck,
        newSkipTask.state,
        newSkipTask.acceptance,
        newSkipTask.targetBranch,
      )!;
      const openHtml = renderToStaticMarkup(
        <TaskPanel {...commonProps} initialLandConfirm={confirm} />,
      );
      expect(openHtml).toContain('data-confirm-kind="partial"');
      expect(countOccurrences(openHtml, "test_columns_with_spaces")).toBe(1);
      expect(countOccurrences(openHtml, "TestWideChars :: test_cjk_wrap_column")).toBe(1);
      expect(openHtml.indexOf('data-confirm-kind="partial"')).toBeLessThan(
        openHtml.indexOf("test_columns_with_spaces"),
      );
    });

    test(`branch status line orders features, failed/stale/untested, then tests passed & skipped without mixing samples (${locale})`, async () => {
      setUiLocale(locale);
      const exactLine = formatLocalizedBranchStatusLine(
        2,
        { failed: 0, stale: 0, untested: 1, passed_verified: 0, passed_unfalsified: 1 },
        0,
        6,
        locale,
        { passed: 98, failed: 0, skipped: 3 },
      );
      expect(exactLine).toBe(
        locale === "zh"
          ? "2 个功能 · 1 个没测 · 98 项通过 · 3 项跳过"
          : "2 features · 1 untested · 98 passed · 3 skipped",
      );

      const allStatusesLine = formatLocalizedBranchStatusLine(
        4,
        { failed: 1, stale: 1, untested: 1, passed_verified: 0, passed_unfalsified: 1 },
        0,
        3,
        locale,
        { passed: 42, failed: 2, skipped: 5 },
      );
      expect(allStatusesLine).toBe(
        locale === "zh"
          ? "4 个功能 · 1 个失败 · 1 个已过期 · 1 个没测 · 42 项通过 · 5 项跳过"
          : "4 features · 1 failed · 1 stale · 1 untested · 42 passed · 5 skipped",
      );

      const stub = createM8StubRuntime({ board: "groups" });
      const res = await stub.api.getBoardScene("records");
      expect(res.status).toBe("ok");
      if (res.status !== "ok") return;
      const nodes = buildBranchNodeViewModels(res.scene, "all");
      for (const node of nodes) {
        const rail = buildBranchRailViewModel(res.scene, node.branchId)!;
        expect(node.statusLine).toBe(rail.statusLine);
        expect(node.statusLine).not.toContain(locale === "zh" ? "样例通过" : "samples passed");
        expect(node.statusLine).not.toContain(locale === "zh" ? "测试跳过" : "tests skipped");
      }
      expect(nodes.find(b => b.branchId === "wide")!.statusLine).toBe(
        locale === "zh"
          ? "2 个功能 · 1 个失败 · 122 项通过 · 5 项跳过"
          : "2 features · 1 failed · 122 passed · 5 skipped",
      );
      expect(nodes.find(b => b.branchId === "cli")!.statusLine).toBe(
        locale === "zh"
          ? "2 个功能 · 1 个没测 · 49 项通过 · 18 项跳过"
          : "2 features · 1 untested · 49 passed · 18 skipped",
      );
    });
  }
});
