import type { BoardM8Snapshot, BoardM8TaskContext, M8ServerUpdate } from "@ygg/protocol";
import type { Store } from "../store/index.js";
import type { TaskRecord } from "../store/m8.js";

/**
 * Board mode (M12): the M8 records the Board scene compiles from. Synchronous, so every record shares one revision.
 * Pending cards come from SQLite, never a conversation page. Coordinator permission (shell) approvals carry no
 * Task and stay in the conversation.
 */
export function readBoardM8Snapshot(
  store: Store, projectId: string, boardContext: (record: TaskRecord) => BoardM8TaskContext,
): BoardM8Snapshot {
  const { revision } = store.m8.project(projectId);
  const records = store.m8.tasks.list(projectId);
  const cards = store.m8.pendingDecisionCards(projectId).filter(({ card }) =>
    card.kind === "question" || (card.kind === "approval" && Boolean(card.workItemId)));
  const tasks = new Map(records.filter(({ item }) => item.state === "ready")
    .map(record => [record.item.id, boardContext(record)] as const));
  return { revision, workItems: records.map(({ item }) => item), cards, tasks };
}

const decisionCards = new Set(["approval", "question", "task_stalled"]);

/**
 * Coalesces M8 changes that the Board's M8 section shows into one `board_m8` frame per project.
 * Activity-only Task updates (`lastActivityAt`) are not signalled.
 */
export function createBoardM8Signals(store: Store, publish: (projectId: string, revision: number) => void, delayMs = 100) {
  const pending = new Map<string, number>();
  const signatures = new Map<string, string>();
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
    frame(frame: M8ServerUpdate) {
      if (frame.type === "m8_work_item") {
        const { updatedAt: _updated, lastActivityAt: _activity, ...item } = frame.workItem;
        // A queued follow-up blocks Merge without changing the Task itself.
        const queued = store.m8.messages.byField(item.projectId, "$.workItemId", item.id)
          .filter(message => message.delivery === "queued").length;
        const key = `${item.projectId}\0${item.id}`;
        const signature = JSON.stringify([item, queued]);
        if (signatures.get(key) === signature) return;
        signatures.set(key, signature);
        schedule(item.projectId, frame.revision);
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
