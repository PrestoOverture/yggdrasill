import type { BoardM8Ready, ConversationCard, WorkItem } from "@ygg/protocol";

type WorkItemMergeNoteSource = Pick<WorkItem, "candidateSha" | "reviewVerdict">;

/** Normalizes an optional coordinator note before Merge into plain text or null. */
export function normalizeMergeNote(note: string | null | undefined): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Resolves the coordinator's note before Merge on a WorkItem. */
export function resolveWorkItemMergeNote(
  workItem: Pick<WorkItem, "reviewVerdict"> | null | undefined,
): string | null {
  return normalizeMergeNote(workItem?.reviewVerdict?.mergeNote);
}

/**
 * Resolves the coordinator's note before Merge on a Board Ready entry, falling back
 * to the matching live WorkItem candidate only when the candidate SHA matches.
 */
export function resolveBoardReadyMergeNote(
  item: Pick<BoardM8Ready, "candidateSha" | "reviewVerdict">,
  liveWorkItem?: WorkItemMergeNoteSource | null,
): string | null {
  const fromBoard = normalizeMergeNote(item.reviewVerdict?.mergeNote);
  if (fromBoard) return fromBoard;
  if (liveWorkItem && liveWorkItem.candidateSha === item.candidateSha) {
    return normalizeMergeNote(liveWorkItem.reviewVerdict?.mergeNote);
  }
  return null;
}

/**
 * Resolves the coordinator's note before Merge on a `task_ready` card, falling back
 * to the matching live WorkItem candidate only when the candidate SHA matches.
 */
export function resolveReadyCardMergeNote(
  card: Extract<ConversationCard, { kind: "task_ready" }>,
  liveWorkItem?: WorkItemMergeNoteSource | null,
): string | null {
  const fromCard = normalizeMergeNote(card.candidate.reviewVerdict?.mergeNote);
  if (fromCard) return fromCard;
  if (liveWorkItem && liveWorkItem.candidateSha === card.candidate.candidateSha) {
    return normalizeMergeNote(liveWorkItem.reviewVerdict?.mergeNote);
  }
  return null;
}
