import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  ConversationCard, ConversationCardEntry, ConversationEntry, ConversationMessage, ConversationMessageEntry,
  M8ServerUpdate, WorkItemMessage,
} from "@ygg/protocol";
import type { Store } from "../store/index.js";
import type { TaskRecord } from "../store/m8.js";

export function createProjectState(store: Store, publish: (frame: M8ServerUpdate) => void, now: () => number) {
  const db = store.m8;
  const date = (ms = now()) => new Date(ms).toISOString();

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
      task(record) {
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
    const conversation = { ...project.conversation, waitingMessageIds: db.waitingMessageIds(projectId) };
    if (conversationChanged || !isDeepStrictEqual(waitingBefore, conversation.waitingMessageIds)) {
      frames.push({ type: "m8_conversation", revision, conversation });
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

  return {
    db, date, now, stage,
    write<T>(projectId: string, operation: (tx: ProjectStateWrite) => T): T {
      const transaction = store.transaction(() => stage(projectId, operation));
      transaction.publish();
      return transaction.result;
    },
    cards,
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
