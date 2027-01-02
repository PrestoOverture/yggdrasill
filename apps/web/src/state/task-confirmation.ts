// A question card that asks whether to create another Task: answered with a button, worded in the person's language.

import type { ConversationCard, ConversationEntry, PendingDecisionEntry } from "@ygg/protocol";
import { getStrings } from "../i18n/strings.js";

/** What the server accepts as an answer, whatever the UI language. */
export type TaskAnswer = "confirm" | "decline";

type Strings = ReturnType<typeof getStrings>;
type QuestionCard = Extract<ConversationCard, { kind: "question" }>;

export function questionCardText(
  card: Pick<QuestionCard, "text" | "taskConfirmation">,
  strings: Strings = getStrings(),
): string {
  return card.taskConfirmation
    ? strings.cards.taskConfirmationQuestion(card.taskConfirmation.title)
    : card.text;
}

/** How a settled confirmation's answer reads. An answer typed in words stays as typed. */
export function questionAnswerText(
  card: Pick<QuestionCard, "taskConfirmation">,
  answer: string,
  strings: Strings = getStrings(),
): string {
  if (!card.taskConfirmation) return answer;
  if (answer === "confirm") return strings.cards.taskConfirmed;
  if (answer === "decline") return strings.cards.taskDeclined;
  return answer;
}

/**
 * Task titles of the open confirmations by card ID. A Board decision doesn't say what kind of question
 * it is, so the Board looks it up among the conversation's cards, including those older than the loaded page.
 */
export function taskConfirmationsByCardId(
  entries: readonly ConversationEntry[],
  pending: readonly PendingDecisionEntry[] = [],
): ReadonlyMap<string, string> {
  const titles = new Map<string, string>();
  for (const entry of [...entries, ...pending]) {
    if (entry.kind === "card" && entry.card.kind === "question" && entry.card.taskConfirmation) {
      titles.set(entry.id, entry.card.taskConfirmation.title);
    }
  }
  return titles;
}

/** Normalizes a question card's optional one-line short answer, or returns null when absent/invalid. */
export function normalizeQuestionShortAnswer(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /[\r\n\u2028\u2029]/.test(trimmed)) return null;
  return trimmed;
}

/** Whether the one-click short-answer button may send right now. Typing in the field always takes precedence. */
export function canUseQuestionShortAnswer(params: {
  shortAnswer: string | null;
  draftText: string;
  busy: boolean;
  confirming: boolean;
  canAnswer: boolean;
}): boolean {
  return (
    Boolean(params.shortAnswer) &&
    params.draftText.length === 0 &&
    !params.busy &&
    !params.confirming &&
    params.canAnswer
  );
}

/**
 * Guards a one-click short-answer activation against double-clicks, non-empty typed drafts,
 * disconnected/confirming state, and already-in-flight submissions.
 */
export async function executeQuestionShortAnswer<T>(params: {
  shortAnswer: string | null;
  draftText: string;
  busy: boolean;
  confirming: boolean;
  canAnswer: boolean;
  inFlight: { current: boolean };
  onSubmit: (text: string) => T | Promise<T>;
}): Promise<{ sent: false } | { sent: true; text: string; outcome: T }> {
  if (params.inFlight.current || !canUseQuestionShortAnswer(params) || !params.shortAnswer) {
    return { sent: false };
  }
  const text = params.shortAnswer;
  params.inFlight.current = true;
  try {
    const outcome = await params.onSubmit(text);
    return { sent: true, text, outcome };
  } finally {
    params.inFlight.current = false;
  }
}

/** Short answers of open question cards by card ID, for Board decision cards. */
export function questionShortAnswersByCardId(
  entries: readonly ConversationEntry[],
  pending: readonly PendingDecisionEntry[] = [],
): ReadonlyMap<string, string> {
  const answers = new Map<string, string>();
  for (const entry of [...entries, ...pending]) {
    if (
      entry.kind === "card" &&
      entry.card.kind === "question" &&
      !entry.card.taskConfirmation
    ) {
      const clean = normalizeQuestionShortAnswer(entry.card.shortAnswer);
      if (clean) answers.set(entry.id, clean);
    }
  }
  return answers;
}
