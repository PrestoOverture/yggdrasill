import { isDeepStrictEqual } from "node:util";
import type { BoardM8Snapshot, BoardM8TaskContext, M8ServerUpdate, ProjectWaiting } from "@ygg/protocol";
import type { Store } from "../store/index.js";
import type { TaskRecord } from "../store/m8.js";

/**
 * Board mode (M12): the M8 records the Board scene compiles from. Synchronous, so every record shares one revision.
 * Pending worker and coordinator cards come from SQLite, independently of conversation pagination.
 */
export function readBoardM8Snapshot(
  store: Store, projectId: string, boardContext: (record: TaskRecord) => BoardM8TaskContext,
): BoardM8Snapshot {
  const { revision } = store.m8.project(projectId);
  const records = store.m8.tasks.list(projectId);
  const cards = store.m8.pendingDecisionCards(projectId);
  const tasks = new Map(records.filter(({ item }) => ["ready", "working", "reviewing", "landing"].includes(item.state))
    .map(record => [record.item.id, boardContext(record)] as const));
  const independentAcceptance = store.m8.acceptance.list(projectId).some(record => record.activeVersion && !record.retired) ||
    store.m8.verifications.listAll(projectId).some(record =>
      record.source === "acceptance" && record.kind === "land" && record.anchors.some(anchor => anchor.proof));
  return { revision, includeWorkStatus: true, independentAcceptance, workItems: records.map(({ item }) => item), cards, tasks };
}

const decisionCards = new Set(["approval", "question", "task_stalled"]);

/** Reports what waits for the person in a project when a write changed it. Frames arrive after their write committed. */
export function createWaitingSignals(read: (projectId: string) => ProjectWaiting,
  publish: (projectId: string, waiting: ProjectWaiting) => void) {
  const sent = new Map<string, ProjectWaiting>();
  return (frame: M8ServerUpdate) => {
    const projectId = frame.type === "m8_work_item" ? frame.workItem.projectId
      : frame.type === "m8_conversation_entry" && frame.entry.kind === "card" &&
        (frame.entry.card.kind === "approval" || frame.entry.card.kind === "question") ? frame.entry.projectId : undefined;
    if (!projectId) return;
    const waiting = read(projectId);
    if (isDeepStrictEqual(sent.get(projectId), waiting)) return;
    sent.set(projectId, waiting);
    publish(projectId, waiting);
  };
}

/** Coalesce activity, delivery and state changes without delaying a busy project's trailing update. */
export function createBoardM8Signals(publish: (projectId: string, revision: number) => void, delayMs = 350) {
  const pending = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule(projectId: string, revision: number) {
    pending.set(projectId, Math.max(pending.get(projectId) ?? 0, revision));
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      const signals = [...pending];
      pending.clear();
      for (const [projectId, revision] of signals) publish(projectId, revision);
    }, delayMs);
    timer.unref?.();
  }

  return {
    schedule,
    frame(frame: M8ServerUpdate) {
      if (frame.type === "m8_work_item") {
        schedule(frame.workItem.projectId, frame.revision);
      } else if (frame.type === "m8_conversation") {
        // A queued review can start or stop without a Task state change.
        schedule(frame.conversation.projectId, frame.revision);
      } else if (frame.type === "m8_conversation_entry" && frame.entry.kind === "card" &&
          decisionCards.has(frame.entry.card.kind)) {
        schedule(frame.entry.projectId, frame.revision);
      }
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
      pending.clear();
    },
  };
}
