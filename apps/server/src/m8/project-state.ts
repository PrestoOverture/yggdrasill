import { randomUUID } from "node:crypto";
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

    function entry<T extends ConversationEntry>(value: T): T {
      db.entries.set(projectId, value.id, value);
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
      conversation() {
        frames.push({ type: "m8_conversation", revision, conversation: project.conversation });
      },
    });
    db.saveProject(project);
    return { result, publish: () => frames.forEach(publish) };
  }

  return {
    db, date, now, stage,
    write<T>(projectId: string, operation: (tx: ProjectStateWrite) => T): T {
      const transaction = store.transaction(() => stage(projectId, operation));
      transaction.publish();
      return transaction.result;
    },
    cards(projectId: string, workItemId?: string): ConversationCardEntry[] {
      const entries = workItemId === undefined
        ? db.entries.list(projectId) : db.entries.byField(projectId, "$.card.workItemId", workItemId);
      return entries.filter((entry): entry is ConversationCardEntry => entry.kind === "card");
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
