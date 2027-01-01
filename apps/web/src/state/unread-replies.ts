import type { ConversationEntry } from "@ygg/protocol";

// Tracks the newest coordinator reply this browser has shown in Conversation mode, per project.

export type UnreadRepliesStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "yggdrasill.web.conversation-seen.v1.";

/**
 * Returns the highest `seq` of a non-failure coordinator reply with text, or 0 when none exists.
 * Failure lines are muted errors rather than replies and do not mark Conversation as unread.
 */
export function latestCoordinatorReplySeq(entries: readonly ConversationEntry[]): number {
  let maxSeq = 0;
  for (const entry of entries) {
    if (
      entry.kind === "message" &&
      entry.message.role === "coordinator" &&
      !entry.message.failure &&
      entry.message.text.trim().length > 0 &&
      entry.seq > maxSeq
    ) {
      maxSeq = entry.seq;
    }
  }
  return maxSeq;
}

function parseSeenSeq(raw: string | null): number {
  if (!raw) return 0;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

export type UnreadRepliesStore = ReturnType<typeof createUnreadRepliesStore>;

export function createUnreadRepliesStore(
  storage: UnreadRepliesStorage | undefined,
  scope = "",
) {
  const cache = new Map<string, number>();
  const listeners = new Set<() => void>();
  const key = (projectId: string) => `${PREFIX}${scope}${projectId}`;

  function getSeenSeq(projectId: string): number {
    let seen = cache.get(projectId);
    if (seen === undefined) {
      try {
        seen = parseSeenSeq(storage?.getItem(key(projectId)) ?? null);
      } catch {
        seen = 0;
      }
      cache.set(projectId, seen);
    }
    return seen;
  }

  function markSeen(projectId: string, seq: number): void {
    if (!Number.isSafeInteger(seq) || seq < 0) return;
    const prev = getSeenSeq(projectId);
    if (seq <= prev) return;
    cache.set(projectId, seq);
    try {
      storage?.setItem(key(projectId), String(seq));
    } catch {
      // Blocked or full storage: keep in memory for this session.
    }
    listeners.forEach(listener => listener());
  }

  function hasUnread(projectId: string, entries: readonly ConversationEntry[]): boolean {
    const latest = latestCoordinatorReplySeq(entries);
    return latest > 0 && latest > getSeenSeq(projectId);
  }

  return {
    getSeenSeq,
    markSeen,
    hasUnread,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
