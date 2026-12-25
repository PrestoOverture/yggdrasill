import type { ConversationEntry } from "@ygg/protocol";
import type { ComposerAnchorChip } from "./m8-anchors.js";

// The half-typed message of each project, kept in this browser until it is sent or cleared.

export type KeptDraft = {
  text: string;
  anchors: readonly ComposerAnchorChip[];
  routeOverride: "coordinator" | null;
  /**
   * A send whose answer this page has not seen. After a reload the conversation tells whether the
   * message arrived: then it must not come back as a draft.
   */
  sent: { text: string; anchors: readonly ComposerAnchorChip[]; afterSeq: number } | null;
};

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const EMPTY: KeptDraft = { text: "", anchors: [], routeOverride: null, sent: null };
const PREFIX = "yggdrasill.web.draft.v1.";

const anchorKey = (anchor: ComposerAnchorChip) => `${anchor.featureId}\n${anchor.sampleId ?? ""}`;

function parse(raw: string | null): KeptDraft {
  if (!raw) return EMPTY;
  const value = JSON.parse(raw) as Partial<KeptDraft>;
  const chips = (list: unknown) => Array.isArray(list)
    ? list.filter((chip): chip is ComposerAnchorChip =>
      typeof chip?.featureId === "string" && typeof chip.label === "string" && typeof chip.boardRev === "number")
    : [];
  const sent = value.sent && typeof value.sent.text === "string" && typeof value.sent.afterSeq === "number"
    ? { text: value.sent.text, afterSeq: value.sent.afterSeq, anchors: chips(value.sent.anchors) }
    : null;
  return {
    text: typeof value.text === "string" ? value.text : "",
    anchors: chips(value.anchors),
    routeOverride: value.routeOverride === "coordinator" ? "coordinator" : null,
    sent,
  };
}

/** What is left once `sent` has arrived: text and anchors added since stay. */
function without(draft: KeptDraft, sent: NonNullable<KeptDraft["sent"]>): KeptDraft {
  const gone = new Set(sent.anchors.map(anchorKey));
  const same = draft.text.trim() === sent.text;
  return {
    text: same ? "" : draft.text,
    routeOverride: same ? null : draft.routeOverride,
    anchors: draft.anchors.filter(anchor => !gone.has(anchorKey(anchor))),
    sent: null,
  };
}

export type DraftStore = ReturnType<typeof createDraftStore>;

export function createDraftStore(storage: DraftStorage | undefined, scope = "") {
  const cache = new Map<string, KeptDraft>();
  const sending = new Set<string>();
  const listeners = new Set<() => void>();
  const key = (projectId: string) => `${PREFIX}${scope}${projectId}`;

  function get(projectId: string): KeptDraft {
    let draft = cache.get(projectId);
    if (!draft) {
      try {
        draft = parse(storage?.getItem(key(projectId)) ?? null);
      } catch {
        draft = EMPTY;
      }
      cache.set(projectId, draft);
    }
    return draft;
  }

  function put(projectId: string, draft: KeptDraft) {
    cache.set(projectId, draft);
    try {
      if (draft.text || draft.anchors.length || draft.sent) storage?.setItem(key(projectId), JSON.stringify(draft));
      else storage?.removeItem(key(projectId));
    } catch {
      // Full or blocked storage: the draft then lasts as long as the page.
    }
    listeners.forEach(listener => listener());
  }

  return {
    get,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    isSending: (projectId: string) => sending.has(projectId),
    setText(projectId: string, text: string, routeOverride: "coordinator" | null = null) {
      put(projectId, { ...get(projectId), text, routeOverride });
    },
    setAnchors(projectId: string, anchors: readonly ComposerAnchorChip[]) {
      put(projectId, { ...get(projectId), anchors });
    },
    beginSend(projectId: string, text: string, anchors: readonly ComposerAnchorChip[], afterSeq: number) {
      sending.add(projectId);
      put(projectId, { ...get(projectId), sent: { text, anchors, afterSeq } });
    },
    endSend(projectId: string, arrived: boolean) {
      sending.delete(projectId);
      const draft = get(projectId);
      if (draft.sent) put(projectId, arrived ? without(draft, draft.sent) : { ...draft, sent: null });
    },
    /** Drops a draft whose message the conversation already holds. */
    reconcile(projectId: string, entries: readonly ConversationEntry[]) {
      const draft = get(projectId);
      const { sent } = draft;
      if (!sent || sending.has(projectId)) return;
      const arrived = entries.some(entry => entry.kind === "message" && entry.message.role === "user" &&
        entry.seq > sent.afterSeq && entry.message.text === sent.text);
      if (arrived) put(projectId, without(draft, sent));
    },
  };
}
