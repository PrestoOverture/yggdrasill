import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { COORDINATOR_CONFIGURATION_CHANGED } from "@ygg/protocol";
import type {
  ConversationCard, ConversationCardEntry, ConversationEntry, ConversationMessage, ConversationMessageEntry,
  M8ServerUpdate, ProjectConversation, ProjectCoordinator, WorkItemMessage,
} from "@ygg/protocol";
import { configurationChanges } from "../agents/provider-environment.js";
import type { ProviderConfiguration } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import type { ProjectState, TaskRecord } from "../store/m8.js";
import { syncHandled } from "./coordinator-handles.js";
import { syncLineOffers } from "./line-offers.js";

export const restartDetail = "The coordinator is not running. Your next message starts a new session.";
const notRunning = new Set<ProjectCoordinator["status"]>(["error", "closed", "interrupted"]);

export function createProjectState(store: Store, publish: (frame: M8ServerUpdate) => void, now: () => number,
  providerConfiguration: (profileId: string) => ProviderConfiguration) {
  const db = store.m8;
  const date = (ms = now()) => new Date(ms).toISOString();

  /**
   * Whether the conversation has to say that the configuration changed: the next message would start the coordinator, or a
   * message or an earlier start already waits for it. An error with nothing waiting keeps its own reason.
   */
  function awaitsStart({ conversation: { coordinator } }: ProjectState, waitingMessageIds: string[]) {
    return Boolean(coordinator && notRunning.has(coordinator.status) &&
      (coordinator.status !== "error" || coordinator.errorCode || waitingMessageIds.length));
  }

  const isChanged = ({ provider }: ProjectState, current: ProviderConfiguration) => current.fingerprint !== provider;

  /** What a refusal or the conversation lists. Undefined when the project was confirmed without the parts. */
  function changesFrom({ providerParts }: ProjectState, { agentId, parts }: ProviderConfiguration) {
    const changes = providerParts && configurationChanges(agentId, providerParts, parts);
    return changes?.length ? changes : undefined;
  }

  function confirm(project: ProjectState, { fingerprint, parts }: ProviderConfiguration) {
    project.provider = fingerprint;
    project.providerParts = parts;
  }

  /**
   * The conversation as clients see it. A changed configuration is worked out here from the confirmed and the
   * current one, so it shows without a refused start and goes when the edit is undone.
   */
  function conversationView(project: ProjectState): ProjectConversation {
    const { conversation, settings } = project;
    const waitingMessageIds = db.waitingMessageIds(settings.projectId);
    const view = { ...conversation, waitingMessageIds };
    if (!conversation.coordinator || !settings.coordinatorProfileId || !awaitsStart(project, waitingMessageIds)) return view;
    let current: ProviderConfiguration;
    try {
      current = providerConfiguration(settings.coordinatorProfileId);
    } catch {
      return view; // Such as a deleted profile. A start reports what is wrong with it.
    }
    const { errorCode, ...coordinator } = conversation.coordinator;
    // An error of its own keeps its reason next to the code. A stored code has no other reason, so it goes with the change.
    if (isChanged(project, current)) {
      const changes = changesFrom(project, current);
      view.coordinator = { ...coordinator, errorCode: COORDINATOR_CONFIGURATION_CHANGED, ...(changes && { configurationChanges: changes }) };
    }
    else if (errorCode) view.coordinator = { ...coordinator, status: "closed", detail: restartDetail };
    return view;
  }

  function stage<T>(projectId: string, operation: (tx: ProjectStateWrite) => T) {
    const project = db.project(projectId);
    const frames: M8ServerUpdate[] = [];
    const revision = ++project.revision;
    // Tasks whose `stall` must match their uncleared watchdog cards when this write ends.
    const stallChecks = new Set<string>();
    const reviewTurn = project.turn?.review && project.turn;
    let coordinatorApprovalChanged = false;
    const waitingBefore = db.waitingMessageIds(projectId);
    let conversationChanged = false;

    function entry<T extends ConversationEntry>(value: T): T {
      db.entries.set(projectId, value.id, value);
      if (value.kind === "card" && value.card.kind === "task_stalled") stallChecks.add(value.card.workItemId);
      if (value.kind === "card" && value.card.kind === "approval" && !value.card.workItemId) {
        coordinatorApprovalChanged = true;
      }
      frames.push({ type: "m8_conversation_entry", revision, entry: value });
      return value;
    }

    function newEntry() {
      return { id: randomUUID(), projectId, seq: ++project.seq, createdAt: date() };
    }

    const result = operation({
      project,
      entry,
      message: (message): ConversationMessageEntry => entry({ ...newEntry(), kind: "message", message }),
      card: (card): ConversationCardEntry => entry({ ...newEntry(), kind: "card", card }),
      task(saved) {
        // The item tells clients since when a Ready Task waits. The record keeps the time while a Merge is tried.
        const item = { ...saved.item };
        if (item.state === "ready" && saved.readyAt) item.readyAt = saved.readyAt;
        else delete item.readyAt;
        if (item.state !== "interrupted" && item.state !== "failed") delete item.coordinatorHandles;
        const record = { ...saved, item };
        if (record.item.stall) stallChecks.add(record.item.id);
        db.tasks.set(projectId, record.item.id, record);
        frames.push({ type: "m8_work_item", revision, workItem: record.item });
        return record.item;
      },
      delivery(message) {
        db.messages.set(projectId, message.id, message);
        const record = db.tasks.get(projectId, message.workItemId);
        if (record) frames.push({ type: "m8_work_item", revision, workItem: record.item });
        for (const route of db.entries.byField(projectId, "$.card.workItemMessageId", message.id)) {
          if (route.kind === "card" && route.card.kind === "task_routed" && route.card.delivery !== message.delivery) {
            entry({ ...route, card: { ...route.card, delivery: message.delivery } });
          }
        }
        return message;
      },
      settings() {
        frames.push({ type: "m8_project_settings", revision, settings: db.effectiveSettings(project.settings) });
      },
      conversation() { conversationChanged = true; },
    });
    // Any write can queue, deliver, stop or restore a person's turn, so the waiting messages are compared here.
    if (conversationChanged || !isDeepStrictEqual(waitingBefore, db.waitingMessageIds(projectId))) {
      frames.push({ type: "m8_conversation", revision, conversation: conversationView(project) });
    }
    for (const workItemId of stallChecks) syncStall(projectId, workItemId, revision, frames);
    // A queued review can share the coordinator session. Only the active review owns the wait.
    if (reviewTurn?.review && (coordinatorApprovalChanged || project.turn?.id !== reviewTurn.id)) {
      const record = db.tasks.get(projectId, reviewTurn.review.workItemId);
      if (record?.item.state === "reviewing" && record.review?.turnId === reviewTurn.id) {
        const sessionId = project.conversation.coordinator?.sessionId;
        const card = project.turn?.id === reviewTurn.id && sessionId === record.review.sessionId
          ? db.pendingDecisionCards(projectId).find(({ card }) =>
            card.kind === "approval" && !card.workItemId && card.sessionId === sessionId)
          : undefined;
        if (record.item.blockedBy?.cardId !== card?.id) {
          const item = { ...record.item };
          if (card) item.blockedBy = { kind: "coordinator_approval", cardId: card.id };
          else delete item.blockedBy;
          db.tasks.set(projectId, item.id, { ...record, item });
          frames.push({ type: "m8_work_item", revision, workItem: item });
        }
      }
    }
    syncLineOffers(db, project, revision, frames);
    syncHandled(db, project, revision, frames);
    db.saveProject(project);
    return { result, publish: () => frames.forEach(publish) };
  }

  /** `WorkItem.stall` mirrors the open watchdog card, whichever order a write cleared or raised it in. */
  function syncStall(projectId: string, workItemId: string, revision: number, frames: M8ServerUpdate[]) {
    const record = db.tasks.get(projectId, workItemId);
    if (!record) return;
    const open = cards(projectId, workItemId).flatMap(({ card }) =>
      card.kind === "task_stalled" && !card.clearedAt ? [card] : []);
    const card = open.find(({ reason }) => reason === record.item.stall?.reason) ?? open.at(-1);
    const stall = card && { reason: card.reason, since: card.since };
    if (isDeepStrictEqual(record.item.stall, stall)) return;
    const item = { ...record.item };
    if (stall) item.stall = stall;
    else delete item.stall;
    db.tasks.set(projectId, workItemId, { ...record, item });
    frames.push({ type: "m8_work_item", revision, workItem: item });
  }

  function cards(projectId: string, workItemId?: string): ConversationCardEntry[] {
    const entries = workItemId === undefined
      ? db.entries.list(projectId) : db.entries.byField(projectId, "$.card.workItemId", workItemId);
    return entries.filter((entry): entry is ConversationCardEntry => entry.kind === "card");
  }

  function write<T>(projectId: string, operation: (tx: ProjectStateWrite) => T): T {
    const transaction = store.transaction(() => stage(projectId, operation));
    transaction.publish();
    return transaction.result;
  }

  return {
    db, date, now, stage, write, cards, conversationView, providerConfiguration, isChanged, changesFrom, confirm,
    /** Tells open pages when a saved or deleted profile may have changed what a coordinator's next start needs. */
    profileChanged(profileId: string) {
      for (const id of db.projectIds()) {
        const project = db.project(id);
        if (project.settings.coordinatorProfileId === profileId && awaitsStart(project, db.waitingMessageIds(id))) {
          write(id, tx => tx.conversation());
        }
      }
    },
  };
}

type ProjectStateWrite = {
  project: ReturnType<Store["m8"]["project"]>;
  entry<T extends ConversationEntry>(value: T): T;
  message(message: ConversationMessage): ConversationMessageEntry;
  card(card: ConversationCard): ConversationCardEntry;
  task(record: TaskRecord): TaskRecord["item"];
  delivery(message: WorkItemMessage): WorkItemMessage;
  settings(): void;
  conversation(): void;
};

export type ProjectStateManager = ReturnType<typeof createProjectState>;
export type { ProjectStateWrite };
