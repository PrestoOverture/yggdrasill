import { isDeepStrictEqual } from "node:util";
import type { M8ServerUpdate } from "@ygg/protocol";
import type { Store } from "../store/index.js";
import type { ProjectState, TaskRecord } from "../store/m8.js";
import { lineOffer } from "./task-lines.js";

/**
 * Keeps `mergeLine` of the Ready Tasks on unmerged work true to every Task below them. Runs at the end of each project
 * write and changes that write's frames, so that a client never sees an offer that the same write took away.
 */
export function syncLineOffers(db: Store["m8"], project: ProjectState, revision: number, frames: M8ServerUpdate[]) {
  const { projectId } = project.settings;
  const stacked = db.lineTasks(projectId);
  if (!stacked.length) return;
  const get = (id: string) => db.tasks.get(projectId, id);
  const decisions = new Set(db.pendingDecisionCards(projectId).map(({ card }) => card.workItemId));
  const merging = new Set(project.lineMerges?.flatMap(line => line.entries.map(entry => entry.workItemId)));
  const busy = ({ item: { id } }: TaskRecord) => merging.has(id) || decisions.has(id) ||
    db.messages.byField(projectId, "$.workItemId", id).some(message => message.delivery === "queued");
  for (const record of stacked) {
    const offer = lineOffer(record, get, busy);
    if (isDeepStrictEqual(record.item.mergeLine, offer)) continue;
    const item = { ...record.item };
    if (offer) item.mergeLine = offer;
    else delete item.mergeLine;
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
