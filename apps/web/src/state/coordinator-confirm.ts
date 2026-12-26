// The coordinator's profile changed since this project last used it: confirm the same coordinator,
// then repeat the refused request once.

import {
  COORDINATOR_CONFIGURATION_CHANGED,
  type CoordinatorConfigurationChange,
  type ProjectSettings,
  type SelectCoordinatorResponse,
} from "@ygg/protocol";
import type { M8Client } from "../api/m8-client.js";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";

export function isCoordinatorChanged(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === COORDINATOR_CONFIGURATION_CHANGED;
}

type Changes = readonly CoordinatorConfigurationChange[];

const SHOWN_CHANGES = 3;

/** What changed in plain words, with the names of variables. Null when the server has no list. */
export function formatConfigurationChanges(
  changes: Changes | undefined,
  locale: UiLocale = getUiLocale(),
): string | null {
  if (!changes?.length) return null;
  const text = getStrings(locale).coordinatorTrouble;
  const items = changes.slice(0, SHOWN_CHANGES).map(change => "name" in change
    ? text.changedVariable(text.changeKinds[change.kind], change.name, change.change)
    : text.changeKinds[change.kind]);
  return text.whatChanged(items, changes.length - items.length);
}

type RefusingClient = Pick<
  M8Client, "sendConversationMessage" | "answerQuestionCard" | "reassignWorkItem" | "startCoordinator"
>;

/** The same client. Every refusal because of a changed coordinator is also told to `refused`, with what changed. */
export function watchChangedCoordinator<T extends RefusingClient>(
  client: T,
  refused: (projectId: string, changes: Changes | undefined) => void,
): T {
  const watch = <A extends unknown[], R>(call: (projectId: string, ...rest: A) => Promise<R>) =>
    async (projectId: string, ...rest: A): Promise<R> => {
      try {
        return await call(projectId, ...rest);
      } catch (error) {
        if (isCoordinatorChanged(error)) refused(projectId, (error as { changes?: Changes }).changes);
        throw error;
      }
    };
  return {
    ...client,
    sendConversationMessage: watch(client.sendConversationMessage),
    answerQuestionCard: watch(client.answerQuestionCard),
    reassignWorkItem: watch(client.reassignWorkItem),
    startCoordinator: watch(client.startCoordinator),
  };
}

/** Selects the coordinator the project already has, which is what confirms its changed profile. */
export async function confirmSameCoordinator(
  client: Pick<M8Client, "selectCoordinator">,
  settings: Pick<ProjectSettings, "projectId" | "agents" | "coordinatorProfileId">,
): Promise<SelectCoordinatorResponse> {
  const saved = settings.agents?.orchestration?.coordinator;
  const profileId = saved?.profileId ?? settings.coordinatorProfileId;
  if (!profileId) throw new Error(getStrings().agents.noCoordinatorSentence);
  // Only a saved model is sent: the conversation's model is the resolved one and would pin it.
  const result = await client.selectCoordinator(settings.projectId, {
    profileId,
    ...(saved?.model && { model: saved.model }),
  });
  if (result.status !== "ok") throw new Error(result.confirmation.error);
  return result.data;
}

export type CoordinatorConfirmState =
  | { status: "confirming" }
  | { status: "not_confirmed"; reason: string };

export type CoordinatorConfirmStore = ReturnType<typeof createCoordinatorConfirmStore>;

/**
 * `key` names the place that was refused. A second click there does nothing while the first one
 * runs, and places that confirm at the same time share one confirmation.
 */
export function createCoordinatorConfirmStore(confirm: (projectId: string) => Promise<void>) {
  let entries: ReadonlyMap<string, CoordinatorConfirmState> = new Map();
  const listeners = new Set<() => void>();
  const confirmations = new Map<string, Promise<void>>();
  const id = (projectId: string, key: string) => `${projectId}\n${key}`;
  const offers = new Map<string, number>();
  const refusals = new Map<string, Changes | undefined>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const set = (entry: string, state: CoordinatorConfirmState | undefined) => {
    const next = new Map(entries);
    if (state) next.set(entry, state);
    else next.delete(entry);
    entries = next;
    notify();
  };
  const confirmOnce = (projectId: string) => {
    let running = confirmations.get(projectId);
    if (!running) {
      running = confirm(projectId)
        .then(() => void refusals.delete(projectId))
        .finally(() => confirmations.delete(projectId));
      confirmations.set(projectId, running);
    }
    return running;
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => entries,
    /** What the project's latest refusal listed. */
    refused(projectId: string, changes: Changes | undefined) {
      refusals.set(projectId, changes);
      notify();
    },
    changes: (projectId: string) => refusals.get(projectId),
    /** A place that offers the confirmation counts itself while it is shown. Returns the release. */
    offer(projectId: string): () => void {
      const count = (change: number) => {
        offers.set(projectId, (offers.get(projectId) ?? 0) + change);
        notify();
      };
      count(1);
      return () => count(-1);
    },
    offered: (projectId: string) => (offers.get(projectId) ?? 0) > 0,
    get: (projectId: string, key: string) => entries.get(id(projectId, key)),
    /** Forgets why an earlier confirmation failed. */
    clear(projectId: string, key: string) {
      if (entries.get(id(projectId, key))?.status === "not_confirmed") set(id(projectId, key), undefined);
    },
    /** `repeat` runs only after a confirmation, and its failure is the caller's to show. */
    async run(projectId: string, key: string, repeat: () => unknown): Promise<"done" | "not_confirmed" | "busy"> {
      const entry = id(projectId, key);
      if (entries.get(entry)?.status === "confirming") return "busy";
      set(entry, { status: "confirming" });
      try {
        await confirmOnce(projectId);
      } catch (error) {
        set(entry, { status: "not_confirmed", reason: error instanceof Error ? error.message : String(error) });
        return "not_confirmed";
      }
      try {
        await repeat();
      } finally {
        set(entry, undefined);
      }
      return "done";
    },
  };
}

export function formatNotConfirmed(reason: string, locale: UiLocale = getUiLocale()): string {
  const text = getStrings(locale).coordinatorTrouble;
  // The server's refusal while the coordinator is working has no code of its own.
  return text.notConfirmed(reason === "Coordinator is busy" ? text.busy : reason);
}
