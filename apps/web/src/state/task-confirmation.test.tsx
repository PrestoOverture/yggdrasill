import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardM8Decision, ConversationEntry, PendingDecisionEntry } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { BoardM8DecisionCard, TaskConfirmationsContext } from "../views/BoardM8Cards.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { buildConversationTimeline, buildDecisionsTrayViewModel } from "./m8-legibility.js";
import { questionAnswerText, questionCardText, taskConfirmationsByCardId } from "./task-confirmation.js";

afterEach(() => setUiLocale("en"));

const TITLE = "Add CSV import";
const SERVER_TEXT = `Start another Task from this request, “${TITLE}”? Reply “confirm” or “decline”.`;
const entry = (confirmation: boolean): ConversationEntry => ({
  id: "q1",
  projectId: "records",
  seq: 1,
  createdAt: "2026-12-26T00:00:00.000Z",
  kind: "card",
  card: {
    kind: "question",
    sessionId: "coordinator-1",
    text: confirmation ? SERVER_TEXT : "Which port?",
    ...(confirmation && { taskConfirmation: { title: TITLE } }),
    resolution: null,
  },
});

function tray(confirmation: boolean): string {
  const viewModel = buildDecisionsTrayViewModel({
    pendingDecisions: [entry(confirmation) as PendingDecisionEntry],
    workItems: [],
    strings: getStrings(),
  });
  return renderToStaticMarkup(
    <PendingDecisionsTray
      tray={viewModel}
      disconnected={false}
      onResolveApproval={async () => {}}
      onAnswerQuestion={async () => {}}
    />,
  );
}

const DECISION: BoardM8Decision = {
  cardId: "q1",
  featureIds: [],
  text: `Coordinator · ${SERVER_TEXT}`,
  kind: "question",
  question: SERVER_TEXT,
  intent: { code: "answer_question", params: { cardId: "q1" }, enabled: true, disabledReason: null },
};

function board(confirmations: ReadonlyMap<string, string>, locale: UiLocale): string {
  return renderToStaticMarkup(
    <TaskConfirmationsContext.Provider value={confirmations}>
      <BoardM8DecisionCard
        decision={DECISION}
        features={[]}
        boardLocale={locale}
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onDispatchM8={async () => ({ ok: true, kind: "answered" })}
      />
    </TaskConfirmationsContext.Provider>,
  );
}

describe("Task confirmation card", () => {
  for (const locale of ["en", "zh"] as const) {
    const cards = () => getStrings(locale).cards;

    test(`two buttons take the place of the text field in the tray (${locale})`, () => {
      setUiLocale(locale);
      const html = tray(true);
      expect(html).not.toContain("<input");
      expect(html).toContain('data-task-answer="confirm"');
      expect(html).toContain('data-task-answer="decline"');
      expect(html).toContain(`>${cards().taskConfirm}</button>`);
      expect(html).toContain(`>${cards().taskDecline}</button>`);
      expect(html).toContain(cards().taskConfirmationQuestion(TITLE));
      expect(html).not.toContain("Reply “confirm”");
    });

    test(`and on the Board rail (${locale})`, () => {
      const html = board(new Map([["q1", TITLE]]), locale);
      expect(html).not.toContain("<input");
      expect(html).toContain('data-task-answer="confirm"');
      expect(html).toContain('data-task-answer="decline"');
      expect(html).toContain(cards().taskConfirmationQuestion(TITLE));
    });
  }

  test("another question keeps its text field, in the tray and on the Board", () => {
    for (const html of [tray(false), board(new Map(), "en")]) {
      expect(html).toContain("<input");
      expect(html).not.toContain("data-task-answer");
    }
  });

  test("the Board finds a confirmation among open cards older than the loaded conversation", () => {
    const pending = [entry(true) as PendingDecisionEntry];
    expect(taskConfirmationsByCardId([], pending).get("q1")).toBe(TITLE);
    expect(taskConfirmationsByCardId([entry(true)]).get("q1")).toBe(TITLE);
    expect(taskConfirmationsByCardId([entry(false)]).size).toBe(0);
  });

  test("a settled confirmation reads in the person's language", () => {
    setUiLocale("zh");
    const card = { text: SERVER_TEXT, taskConfirmation: { title: TITLE } };
    const answered: ConversationEntry[] = [
      { ...entry(true), card: { ...card, kind: "question", sessionId: "c",
        resolution: { status: "answered", messageId: "m1", resolvedAt: "2026-12-26T00:00:00.000Z" } } } as ConversationEntry,
      { id: "m1", projectId: "records", seq: 2, createdAt: "2026-12-26T00:00:00.000Z", kind: "message",
        message: { role: "user", text: "confirm", anchors: [], questionCardId: "q1" } },
    ];
    const line = buildConversationTimeline({ entries: answered, workItems: [], strings: getStrings() })
      .find(item => item.kind === "qa_line");
    expect(line).toMatchObject({ questionText: questionCardText(card), answerText: "已确认" });
    expect(questionAnswerText(card, "decline")).toBe("已拒绝");
    expect(questionAnswerText(card, "yes")).toBe("yes");
    expect(questionAnswerText({}, "confirm")).toBe("confirm");
  });

  test("the demo's state: two confirmations, settled by confirm or decline and nothing else", async () => {
    const runtime = createM8StubRuntime({ decisions: "confirm" });
    const open = async () => (await runtime.m8.getConversation("records")).entries.flatMap(item =>
      item.kind === "card" && (item.card.kind === "question" || item.card.kind === "approval") && !item.card.resolution
        ? [item] : []);
    const [first, second] = await open();
    expect((await open()).length).toBe(2);
    await expect(runtime.m8.answerQuestionCard("records", first!.id, { text: "sure" })).rejects.toThrow("confirm or decline");
    await runtime.m8.answerQuestionCard("records", first!.id, { text: "confirm" });
    await runtime.m8.answerQuestionCard("records", second!.id, { text: "decline" });
    expect(await open()).toEqual([]);
  });
});
