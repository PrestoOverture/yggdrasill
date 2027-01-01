import type { M8ServerUpdate } from "@ygg/protocol";
import type { Store } from "../store/index.js";
import type { ProjectState } from "../store/m8.js";

/**
 * Keeps `coordinatorHandles` of the interrupted and failed Tasks true to the updates that wait for the coordinator or
 * that it works on. Runs at the end of each project write and changes that write's frames, so that a client never sees
 * a Task as the person's for a moment.
 */
export function syncHandled(db: Store["m8"], project: ProjectState, revision: number, frames: M8ServerUpdate[]) {
  const { projectId } = project.settings;
  const stopped = ["interrupted", "failed"].flatMap(state => db.tasks.byField(projectId, "$.item.state", state));
  if (!stopped.length) return;
  const { coordinator } = project.conversation;
  // A failed update starts nothing by itself, and a coordinator in error waits for the person.
  const able = coordinator && !project.awaitingMessage && coordinator.status !== "error";
  const handled = new Set(able ? ["queued", "running"].flatMap(state => db.turns.byField(projectId, "$.state", state))
    .flatMap(turn => turn.failed ? [] : turn.signals?.map(signal => signal.taskNumber) ?? []) : []);
  for (const record of stopped) {
    const handles = handled.has(record.item.number);
    if (handles === Boolean(record.item.coordinatorHandles)) continue;
    const item = { ...record.item };
    if (handles) item.coordinatorHandles = true;
    else delete item.coordinatorHandles;
    db.tasks.set(projectId, item.id, { ...record, item });
    let sent = false;
    for (const frame of frames) {
      if (frame.type !== "m8_work_item" || frame.workItem.id !== item.id) continue;
      frame.workItem = item;
      sent = true;
    }
    if (!sent) frames.push({ type: "m8_work_item", revision, workItem: item });
  }
}
