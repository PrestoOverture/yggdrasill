// A coordinator that isn't running, as the conversation, the header and the Board tell it.

import {
  COORDINATOR_CONFIGURATION_CHANGED,
  type ConversationEntry,
  type CoordinatorConfigurationChange,
  type ProjectConversation,
  type ProjectCoordinator,
  type StartCoordinatorRefused,
} from "@ygg/protocol";
import { getStrings, getUiLocale, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { localizeDraftServerMessage } from "./board-draft.js";

type Conversation = Pick<ProjectConversation, "coordinator" | "waitingMessageIds">;

const STOPPED = new Set(["error", "closed", "interrupted"]);
/** A start delivers nothing until it has finished. */
const HOLDING = new Set([...STOPPED, "starting"]);
const RUNNING_TURN = new Set(["running", "awaiting_approval"]);

/**
 * The person's messages a coordinator that isn't running, or is only starting, still owes an answer.
 * Messages also wait for a moment while it runs, so the status decides and not the count.
 */
export function heldMessageIds(conversation: Conversation | null | undefined): ReadonlySet<string> {
  const status = conversation?.coordinator?.status;
  return new Set(status && HOLDING.has(status) ? conversation?.waitingMessageIds : []);
}

/**
 * The person's messages that are reliably queued behind a running coordinator turn.
 * Only populated while the coordinator is actively running or awaiting approval.
 */
export function queuedCoordinatorMessageIds(
  conversation: Conversation | null | undefined,
): ReadonlySet<string> {
  const status = conversation?.coordinator?.status;
  return new Set(status && RUNNING_TURN.has(status) ? conversation?.waitingMessageIds : []);
}

/**
 * Counts the person's messages marked `held` after Stop (and not `stopped`).
 */
export function countHeldUserMessages(
  entries: readonly ConversationEntry[] | null | undefined,
): number {
  if (!entries?.length) return 0;
  let count = 0;
  for (const entry of entries) {
    if (
      entry.kind === "message" &&
      entry.message.role === "user" &&
      entry.message.held &&
      !entry.message.stopped
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * Appends the held-messages note to a post-Stop summary when waiting messages were held by Stop.
 * Leaves `alreadyStoppedNotice` and `null` unchanged.
 */
export function formatStopNoticeWithHeld(
  baseNotice: string | null,
  heldCount: number,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!baseNotice || heldCount <= 0) return baseNotice;
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? getStrings());
  if (baseNotice === strings.conversation.alreadyStoppedNotice) return baseNotice;
  const suffix = strings.conversation.stoppedHeldSuffix(heldCount);
  return baseNotice.endsWith("。") ? `${baseNotice}${suffix}` : `${baseNotice} ${suffix}`;
}

export type CoordinatorTrouble = {
  /** `waiting`: closed or interrupted with a message queued. The other two are errors. */
  kind: "error" | "quota" | "waiting";
  quota?: NonNullable<ProjectCoordinator["quotaError"]>;
  reason: string | null;
  waiting: number;
  /** An automatic start met the changed profile. */
  changed: boolean;
  /** What changed, if the server knows. */
  changes?: readonly CoordinatorConfigurationChange[];
  /** What a refused start is tied to: the refusal is dropped once any of this changes. */
  signature: string;
};

export function buildCoordinatorTrouble(
  conversation: Conversation | null | undefined,
): CoordinatorTrouble | null {
  const coordinator = conversation?.coordinator;
  if (!coordinator || !STOPPED.has(coordinator.status)) return null;
  const waiting = conversation.waitingMessageIds?.length ?? 0;
  const kind = coordinator.status !== "error" ? "waiting" : coordinator.quotaError ? "quota" : "error";
  if (kind === "waiting" && !waiting) return null;
  return {
    kind,
    ...(kind === "quota" && { quota: coordinator.quotaError }),
    reason: kind === "error" ? coordinator.detail ?? null : null,
    waiting,
    changed: coordinator.errorCode === COORDINATOR_CONFIGURATION_CHANGED,
    ...(coordinator.configurationChanges && { changes: coordinator.configurationChanges }),
    signature: JSON.stringify([
      coordinator.profileId, coordinator.model, coordinator.sessionId, coordinator.status, coordinator.detail,
      coordinator.errorCode,
    ]),
  };
}

/** The sentence for a changed profile, wherever it is told. */
export function changedProfileSentence(profileName: string | null | undefined, locale: UiLocale = getUiLocale()): string {
  const text = getStrings(locale).coordinatorTrouble;
  return profileName ? text.profileChanged(profileName) : text.configurationChanged;
}

/** Why the coordinator isn't running. A changed profile replaces the reason of an older error. */
export function coordinatorReason(
  trouble: Pick<CoordinatorTrouble, "changed" | "reason">,
  profileName: string | null | undefined,
  locale: UiLocale = getUiLocale(),
): string | null {
  return trouble.changed
    ? changedProfileSentence(profileName, locale)
    : trouble.reason
      ? localizeDraftServerMessage(trouble.reason, locale)
      : null;
}

export type CoordinatorStartState =
  | { status: "starting" }
  | { status: "refused"; message: string; code?: string; signature: string };

export type CoordinatorStartStore = ReturnType<typeof createCoordinatorStartStore>;

/** One start at a time per project, shared by the conversation and the Board. */
export function createCoordinatorStartStore(start: (projectId: string) => Promise<void>) {
  let entries: ReadonlyMap<string, CoordinatorStartState> = new Map();
  const listeners = new Set<() => void>();
  const set = (projectId: string, state: CoordinatorStartState | undefined) => {
    const next = new Map(entries);
    if (state) next.set(projectId, state);
    else next.delete(projectId);
    entries = next;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => entries,
    get: (projectId: string) => entries.get(projectId),
    /** A function as `signature` is read at the refusal, for a start whose conversation just changed. */
    async start(projectId: string, signature: string | (() => string)): Promise<void> {
      if (entries.get(projectId)?.status === "starting") return;
      set(projectId, { status: "starting" });
      try {
        await start(projectId);
        set(projectId, undefined);
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        // Someone else already started it, which is what was asked for.
        if (code === "coordinator_active") return set(projectId, undefined);
        set(projectId, {
          status: "refused",
          message: error instanceof Error ? error.message : String(error),
          ...(typeof code === "string" && { code }),
          signature: typeof signature === "function" ? signature() : signature,
        });
      }
    },
  };
}

/** Refusals the web app knows are said in the person's language; others stay as the server wrote them. */
export function formatStartRefusal(
  refusal: { message: string; code?: string },
  locale: UiLocale = getUiLocale(),
): string {
  const text = getStrings(locale).coordinatorTrouble;
  const known: Partial<Record<string, string>> = {
    coordinator_configuration_changed: text.configurationChanged,
    no_waiting_messages: text.nothingWaiting,
  } satisfies Partial<Record<StartCoordinatorRefused["code"], string>>;
  return text.notStarted(
    (refusal.code && known[refusal.code]) || localizeDraftServerMessage(refusal.message, locale),
  );
}
