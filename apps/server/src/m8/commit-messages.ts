import type { WorkItem } from "@ygg/protocol";

type Named = Pick<WorkItem, "id" | "number" | "title">;

const titleLine = ({ title }: Named) => title.replace(/\s+/g, " ").trim();

export const workerSubject = (item: Named) => `${titleLine(item)} (Task #${item.number})`;

export function pathSubject(paths: string[]) {
  if (!paths.length) return "Update project";
  const first = paths[0].replace(/\p{Cc}/gu, " ").trim().slice(0, 72);
  const rest = paths.length - 1;
  return `Update ${first}${rest ? ` and ${rest} other file${rest === 1 ? "" : "s"}` : ""}`;
}
