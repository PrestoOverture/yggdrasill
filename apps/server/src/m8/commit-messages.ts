import { workItemCommitMessageSchema, type WorkItem, type WorkItemCommitMessage } from "@ygg/protocol";

type Named = Pick<WorkItem, "id" | "number" | "title">;

const titleLine = ({ title }: Named) => title.replace(/\s+/g, " ").trim();

export const workerSubject = (item: Named) => `${titleLine(item)} (Task #${item.number})`;

export const commitGuidance = "At the end of every turn, call set_commit_message with a short subject and optional body explaining the whole change so far, including later instructions. Follow the repository's contribution guide, then the language and style of recent non-merge subjects on the target branch (git log --no-merges). Otherwise use imperative English. Describe only the change itself: no merges of the target branch, no Task numbers or internal identifiers.";

export function commitText({ subject, body }: WorkItemCommitMessage) {
  return body ? `${subject}\n\n${body}` : subject;
}

export function pathSubject(paths: string[], redact: (text: string) => string) {
  if (!paths.length) return "Update project";
  const first = redact(paths[0]).replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").trim().slice(0, 72);
  const rest = paths.length - 1;
  const subject = `Update ${first}${rest ? ` and ${rest} other file${rest === 1 ? "" : "s"}` : ""}`;
  return first && workItemCommitMessageSchema.safeParse({ subject }).success
    ? subject : `Update ${paths.length} file${rest ? "s" : ""}`;
}
