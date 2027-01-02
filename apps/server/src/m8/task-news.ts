import { randomUUID } from "node:crypto";
import type { Board } from "@ygg/protocol";
import { loadBoard } from "../board/files.js";
import type { Store } from "../store/index.js";
import type { ProjectState, TaskNews } from "../store/m8.js";

const said: Record<TaskNews["action"], string> = {
  cancelled: "cancelled", discarded: "discarded", continued: "told to continue after it had stopped",
};

/** Keeps what the person did to a Task until a coordinator turn has said it. Only their latest step counts. */
export function noteTaskNews(project: ProjectState, workItemId: string, action: TaskNews["action"]) {
  project.taskNews = [...(project.taskNews ?? []).filter(news => news.workItemId !== workItemId),
    { id: randomUUID(), workItemId, action }].slice(-12);
}

/**
 * What the coordinator's next turn says about those steps, with the ids to drop once it has. Agreed behaviours that a
 * dropped Task leaves on the Board without a test are for the coordinator to settle. Only that waits for the Board: a
 * turn is otherwise still delivered at once.
 */
export function taskNews(db: Store["m8"], projectId: string, projectPath: string) {
  const news = db.project(projectId).taskNews;
  if (!news?.length) return;
  const told = news.flatMap(({ workItemId, action }) => {
    const item = db.tasks.get(projectId, workItemId)?.item;
    return item ? [{ action, item }] : [];
  });
  const dropped = new Set(told.flatMap(({ action, item }) => action === "continued" ? [] : item.featureIds));
  const compose = (board?: Board) => {
    const untested = board?.features.flatMap(feature => {
      const ids = dropped.has(feature.id)
        ? feature.samples.filter(({ layer, test, covers }) => layer === "intent" && !test && !covers).map(({ id }) => id) : [];
      return ids.length ? [`${feature.id} (${ids.slice(0, 20).join(", ")})`] : [];
    }) ?? [];
    const text = [
      "Since you last heard, the person did this to Tasks themselves. Go by it from now on.",
      ...told.map(({ action, item }) => `- #${item.number} ${JSON.stringify(item.title.slice(0, 150))}: ${said[action]}. Its state is ${item.state}.`),
      ...(untested.length ? [`The Board still has agreed behaviours without a test on features of those cancelled or discarded Tasks: ${
        untested.slice(0, 12).join(", ")}. Remove them (remove_item), or keep them as planned (upsert_feature scope {state: "planned"}), in line with what the person wants.`] : []),
    ].join("\n");
    return { text, ids: new Set(news.map(({ id }) => id)) };
  };
  return dropped.size ? loadBoard(projectPath).then(compose, () => compose()) : compose();
}
