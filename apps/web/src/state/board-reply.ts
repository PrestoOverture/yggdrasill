import type { ConversationEntry } from "@ygg/protocol";

export const BOARD_REPLY_PREVIEW_MAX_CHARS = 220;

export type BoardCoordinatorReplyPreview = {
  entryId: string;
  seq: number;
  kind: "reply" | "question";
  preview: string;
  truncated: boolean;
  streaming: boolean;
};

/**
 * Returns the highest `seq` currently present in `entries`, or 0 when empty.
 */
export function maxConversationSeq(entries: readonly ConversationEntry[]): number {
  let maxSeq = 0;
  for (const entry of entries) {
    if (entry.seq > maxSeq) maxSeq = entry.seq;
  }
  return maxSeq;
}

/**
 * Flattens Markdown/multi-line text into a calm plain-text beginning suitable
 * for the Board composer strip.
 */
export function formatBoardReplyPreview(
  rawText: string,
  maxChars: number = BOARD_REPLY_PREVIEW_MAX_CHARS,
): { preview: string; truncated: boolean } {
  const cleaned = rawText
    .replace(/\r\n?/g, "\n")
    // Fenced code blocks: keep inner text on one line without backtick fences.
    .replace(/```[^\n]*\n?/g, " ")
    // Markdown links `[label](url)` -> `label`.
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Strip heading prefixes, blockquotes, and list bullets at line starts.
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]*|[-*+][ \t]+|\d+\.[ \t]+)/gm, "")
    // Strip emphasis and inline code delimiters.
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/g, "$1$2")
    .replace(/\s+/gu, " ")
    .trim();

  if (!cleaned) return { preview: "", truncated: false };

  const chars = Array.from(cleaned);
  if (chars.length <= maxChars) {
    return { preview: cleaned, truncated: false };
  }

  let cut = chars.slice(0, Math.max(1, maxChars - 1)).join("");
  // Avoid cutting mid-ASCII-word when a space sits nearby.
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace >= Math.floor(cut.length * 0.7)) {
    cut = cut.slice(0, lastSpace);
  }
  return { preview: `${cut.trimEnd()}…`, truncated: true };
}

/**
 * Selects the coordinator's latest reply or unanswered coordinator question
 * that arrived after `afterSeq` (the sequence baseline recorded when the person
 * sent a message from the Board).
 *
 * Failure lines and resolved/task-scoped questions are ignored.
 */
export function selectBoardCoordinatorReply(
  entries: readonly ConversationEntry[],
  afterSeq: number | null | undefined,
  maxChars: number = BOARD_REPLY_PREVIEW_MAX_CHARS,
): BoardCoordinatorReplyPreview | null {
  if (afterSeq === null || afterSeq === undefined) return null;

  let latest: BoardCoordinatorReplyPreview | null = null;
  for (const entry of entries) {
    if (entry.seq <= afterSeq) continue;

    if (
      entry.kind === "message" &&
      entry.message.role === "coordinator" &&
      !entry.message.failure
    ) {
      const formatted = formatBoardReplyPreview(entry.message.text, maxChars);
      if (!formatted.preview) continue;
      if (!latest || entry.seq >= latest.seq) {
        latest = {
          entryId: entry.id,
          seq: entry.seq,
          kind: "reply",
          preview: formatted.preview,
          truncated: formatted.truncated,
          streaming: entry.message.status === "streaming",
        };
      }
      continue;
    }

    if (
      entry.kind === "card" &&
      entry.card.kind === "question" &&
      !entry.card.workItemId &&
      entry.card.resolution === null
    ) {
      const formatted = formatBoardReplyPreview(entry.card.text, maxChars);
      if (!formatted.preview) continue;
      if (!latest || entry.seq >= latest.seq) {
        latest = {
          entryId: entry.id,
          seq: entry.seq,
          kind: "question",
          preview: formatted.preview,
          truncated: formatted.truncated,
          streaming: false,
        };
      }
    }
  }

  return latest;
}
