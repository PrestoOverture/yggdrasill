import {
  MAX_COMMIT_BODY_LENGTH,
  MAX_COMMIT_SUBJECT_LENGTH,
  type WorkItem,
  type WorkItemCommit,
  type WorkItemDetailResponse,
} from "@ygg/protocol";
import type { UpdateCommitMessageResult } from "../api/m8-client.js";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";

export type CommitIdentity = { name: string; email: string };

export type CommitMessageDraft = {
  editing: boolean;
  subject: string;
  body: string;
};

export type CommitPreviewSingle = {
  kind: "single";
  targetBranch: string;
  isLanded: boolean;
  countLabel: string;
  subject: string;
  body: string;
  authorText: string;
  committerText: string | null;
  identityFallback: boolean;
  signingRequested: boolean;
  canEdit: boolean;
};

export type CommitPreviewLegacyItem = {
  sha: string;
  shortSha: string;
  subject: string;
  authorText: string;
};

export type CommitPreviewLegacy = {
  kind: "legacy";
  targetBranch: string;
  isLanded: boolean;
  commits: readonly CommitPreviewLegacyItem[];
  boardChanged: boolean;
  loading: boolean;
};

export type CommitPreviewViewModel = CommitPreviewSingle | CommitPreviewLegacy;

export type FormattedCommitMessageError = {
  formError: string | null;
  subjectError: string | null;
  bodyError: string | null;
};

export function formatCommitIdentity(identity: CommitIdentity): string {
  const name = identity.name.trim();
  const email = identity.email.trim();
  if (name && email) return `${name} <${email}>`;
  return name || email || "—";
}

export function sameCommitIdentity(a: CommitIdentity, b: CommitIdentity): boolean {
  return a.name.trim() === b.name.trim() && a.email.trim() === b.email.trim();
}

export function normalizeCommitBody(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").trim();
}

export function canEditCommitMessage(workItem: WorkItem): boolean {
  return (
    workItem.state === "ready" &&
    !workItem.hostCheckRunning &&
    !workItem.pendingMerge &&
    Boolean(workItem.candidateSha) &&
    Boolean(workItem.commit)
  );
}

/**
 * Returns the single-commit subject for a Ready Task when present, or `null`
 * for legacy candidates without a commit message.
 */
export function resolveReadyCommitSubject(
  workItem: Pick<WorkItem, "commit"> | null | undefined,
): string | null {
  const subject = workItem?.commit?.subject?.trim();
  return subject ? subject : null;
}

export function createCommitMessageDraft(commit: WorkItemCommit): CommitMessageDraft {
  return {
    editing: true,
    subject: commit.subject,
    body: commit.body ?? "",
  };
}

export function isCommitMessageDirty(
  draft: CommitMessageDraft | null | undefined,
  commit: WorkItemCommit | null | undefined,
): boolean {
  if (!draft?.editing || !commit) return false;
  return (
    draft.subject.trim() !== commit.subject.trim() ||
    normalizeCommitBody(draft.body) !== normalizeCommitBody(commit.body ?? "")
  );
}

export function isCommitMessageMergeBlocked(
  workItem: WorkItem,
  draft: CommitMessageDraft | null | undefined,
): boolean {
  return canEditCommitMessage(workItem) && isCommitMessageDirty(draft, workItem.commit);
}

export function getUnsavedCommitMessageTaskIds(
  workItems: readonly WorkItem[],
  draftsById: Readonly<Record<string, CommitMessageDraft | null | undefined>>,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const item of workItems) {
    if (isCommitMessageMergeBlocked(item, draftsById[item.id])) {
      ids.add(item.id);
    }
  }
  return ids;
}

export function buildCommitMessagePayload(
  candidateSha: string,
  draft: CommitMessageDraft,
): { candidateSha: string; subject: string; body?: string } {
  const body = normalizeCommitBody(draft.body);
  return {
    candidateSha,
    subject: draft.subject,
    ...(body.length > 0 ? { body } : {}),
  };
}

export function buildCommitPreview(
  workItem: WorkItem,
  detail: WorkItemDetailResponse | null | undefined,
  options?: { detailLoading?: boolean; locale?: UiLocale },
): CommitPreviewViewModel | null {
  const locale = options?.locale ?? getUiLocale();
  const strings = getStrings(locale).task.commit;
  const targetBranch = workItem.targetBranch || "main";
  const isLanded = workItem.state === "landed";

  if (workItem.commit) {
    const authorText = formatCommitIdentity(workItem.commit.author);
    const committerText = sameCommitIdentity(workItem.commit.author, workItem.commit.committer)
      ? null
      : formatCommitIdentity(workItem.commit.committer);
    return {
      kind: "single",
      targetBranch,
      isLanded,
      countLabel: strings.oneCommit,
      subject: workItem.commit.subject,
      body: workItem.commit.body ?? "",
      authorText,
      committerText,
      identityFallback: workItem.commit.identityFallback,
      signingRequested: workItem.commit.signingRequested,
      canEdit: canEditCommitMessage(workItem),
    };
  }

  if (!workItem.candidateSha) return null;

  const matchingDetail =
    detail && detail.workItem.id === workItem.id && detail.workItem.candidateSha === workItem.candidateSha
      ? detail
      : null;

  const commits: CommitPreviewLegacyItem[] = (matchingDetail?.legacyCommits ?? []).map(entry => ({
    sha: entry.sha,
    shortSha: entry.sha.slice(0, 7),
    subject: entry.subject,
    authorText: formatCommitIdentity(entry.author),
  }));

  return {
    kind: "legacy",
    targetBranch,
    isLanded,
    commits,
    boardChanged: Boolean(matchingDetail?.legacyBoardChanged),
    loading: Boolean(options?.detailLoading && !matchingDetail),
  };
}

function localizeFieldIssue(
  field: "subject" | "body" | "form",
  rawMessage: string,
  locale: UiLocale,
): string {
  const copy = getStrings(locale).task.commit.errors;
  const lower = rawMessage.toLowerCase();

  if (field === "subject") {
    if (lower.includes("enter a subject") || lower.includes("too small") || lower.includes(">=1")) {
      return copy.subjectEmpty;
    }
    if (
      lower.includes(String(MAX_COMMIT_SUBJECT_LENGTH)) ||
      lower.includes("too big") ||
      lower.includes("at most")
    ) {
      return copy.subjectTooLong(MAX_COMMIT_SUBJECT_LENGTH);
    }
    if (lower.includes("control character") || lower.includes("one line")) {
      return copy.subjectControlChars;
    }
    if (lower.includes("internal") || lower.includes("identifier")) {
      return copy.internalIdentifiers;
    }
  }

  if (field === "body") {
    if (
      lower.includes(String(MAX_COMMIT_BODY_LENGTH)) ||
      lower.includes("too big") ||
      lower.includes("at most")
    ) {
      return copy.bodyTooLong(MAX_COMMIT_BODY_LENGTH);
    }
    if (lower.includes("control character")) {
      return copy.bodyControlChars;
    }
    if (lower.includes("internal") || lower.includes("identifier")) {
      return copy.internalIdentifiers;
    }
  }

  if (lower.includes("internal") || lower.includes("identifier")) {
    return copy.internalIdentifiers;
  }

  return rawMessage.trim() || copy.invalidGeneric;
}

export function formatCommitMessageRefusal(
  refusal: Extract<UpdateCommitMessageResult, { status: "refused" }>,
  locale: UiLocale = getUiLocale(),
): FormattedCommitMessageError {
  const copy = getStrings(locale).task.commit.errors;

  switch (refusal.code) {
    case "invalid_request": {
      const subjectMessages: string[] = [];
      const bodyMessages: string[] = [];
      const formMessages: string[] = [];

      for (const issue of refusal.issues ?? []) {
        const path = issue.path.trim();
        if (path === "subject" || path.startsWith("subject.")) {
          const msg = localizeFieldIssue("subject", issue.message, locale);
          if (!subjectMessages.includes(msg)) subjectMessages.push(msg);
        } else if (path === "body" || path.startsWith("body.")) {
          const msg = localizeFieldIssue("body", issue.message, locale);
          if (!bodyMessages.includes(msg)) bodyMessages.push(msg);
        } else {
          const msg = localizeFieldIssue("form", issue.message, locale);
          if (!formMessages.includes(msg)) formMessages.push(msg);
        }
      }

      if (subjectMessages.length === 0 && bodyMessages.length === 0 && formMessages.length === 0) {
        formMessages.push(copy.invalidGeneric);
      }

      return {
        subjectError: subjectMessages.length > 0 ? subjectMessages.join(" ") : null,
        bodyError: bodyMessages.length > 0 ? bodyMessages.join(" ") : null,
        formError: formMessages.length > 0 ? formMessages.join(" ") : null,
      };
    }

    case "candidate_changed":
      return {
        subjectError: null,
        bodyError: null,
        formError: refusal.candidateSha ? copy.candidateChangedNew : copy.candidateChangedNone,
      };

    case "task_not_ready":
      return { subjectError: null, bodyError: null, formError: copy.taskNotReady };

    case "queued_follow_up":
      return { subjectError: null, bodyError: null, formError: copy.queuedFollowUp };

    case "host_check_running":
      return { subjectError: null, bodyError: null, formError: copy.hostCheckRunning };

    case "private_commit_message":
      return { subjectError: null, bodyError: null, formError: copy.privateCommitMessage };

    case "not_found":
      return { subjectError: null, bodyError: null, formError: copy.notFound };

    case "other":
      return {
        subjectError: null,
        bodyError: null,
        formError: refusal.message.trim() || copy.saveFailed,
      };
  }
}

export function formatCommitMessageThrownError(
  error: unknown,
  locale: UiLocale = getUiLocale(),
): FormattedCommitMessageError {
  const copy = getStrings(locale).task.commit.errors;
  const detail = error instanceof Error ? error.message.trim() : "";
  return {
    subjectError: null,
    bodyError: null,
    formError: detail || copy.saveFailed,
  };
}
