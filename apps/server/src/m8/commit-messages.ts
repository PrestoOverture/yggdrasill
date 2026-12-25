import type { WorkItem } from "@ygg/protocol";

type Named = Pick<WorkItem, "id" | "number" | "title">;

const titleLine = ({ title }: Named) => title.replace(/\s+/g, " ").trim();

export const workerSubject = (item: Named) => `${titleLine(item)} (Task #${item.number})`;
export const mergeSubject = (item: Named) => `Merge Task #${item.number}: ${titleLine(item)}`;

/** Internal identifiers belong here, in the last paragraph. The attempt also keeps the commits of two rebuilds apart. */
export const mergeTrailers = (item: Named, attempt: string, ...more: string[]) =>
  [`Ygg-Task: ${item.id}`, `Ygg-Integration: ${attempt}`, ...more].join("\n");
