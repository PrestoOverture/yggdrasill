import {
  isCleanCheck,
  type AgentEvent,
  type ConversationCard,
  type ConversationCardEntry,
  type ConversationEntry,
  type LandRefusalDetails,
  type PendingDecisionEntry,
  type WorkItem,
  type WorkItemMessage,
  type WorkItemWaitBlocker,
} from "@ygg/protocol";
import { getStrings, STRINGS, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import { formatShortSha } from "./board.js";
import { localizeServerMessage } from "./server-messages.js";
import { formatSendError, type ConnectionStatus } from "./reconnect.js";
import { classifyEffectiveModeId, type TimelineItem } from "./viewModels.js";
import {
  canRunHostCheckForWorkItem,
  getMatchingHostCheck,
  hasPassedHostCheck,
  isReadyUnreviewed,
  isReviewStopped,
} from "./m8-checks.js";
import { resolveConflictRepair } from "./pending-merge.js";
import { formatDependencyWait } from "./merge-line.js";
import { questionCardText } from "./task-confirmation.js";

export type TaskSidebarGroupKey = "needs_you" | "working" | "up_next" | "ready" | "done" | "closed";

export type TaskSidebarGroups = {
  needsYou: readonly WorkItem[];
  /** Pending coordinator requests (questions/approvals) not already represented by a Needs-you Task. */
  needsYouDecisions: readonly PendingDecisionEntry[];
  working: readonly WorkItem[];
  upNext: readonly WorkItem[];
  ready: readonly WorkItem[];
  done: readonly WorkItem[];
  closed: readonly WorkItem[];
  attentionCount: number;
  activeCount: number;
  upNextCount: number;
  readyCount: number;
};

/**
 * True when an interrupted or failed Task is currently being handled by the coordinator,
 * so it does not need the person and offers no Continue.
 */
export function isCoordinatorHandledWorkItem(item: WorkItem | null | undefined): boolean {
  return Boolean(
    item && (item.state === "interrupted" || item.state === "failed") && item.coordinatorHandles,
  );
}

export type WorkItemStatusTone =
  | "warning"
  | "danger"
  | "active"
  | "positive"
  | "neutral"
  | "muted";

export type WorkItemStatusMeta = {
  label: string;
  tone: WorkItemStatusTone;
  sublabel?: string;
};

export type ActiveMergeRefusal = {
  candidateSha: string;
  reason: string;
  refusal?: Partial<LandRefusalDetails>;
  cardEntryId?: string;
};

export const MAX_VISIBLE_REFUSAL_PATHS = 5;

function extractLandRefusalDetails(
  record: Partial<LandRefusalDetails> | null | undefined,
): Partial<LandRefusalDetails> | undefined {
  if (!record?.kind) return undefined;
  const details: Partial<LandRefusalDetails> = { kind: record.kind };
  if (record.paths !== undefined) details.paths = record.paths;
  if (record.more !== undefined) details.more = record.more;
  if (record.hasTracked !== undefined) details.hasTracked = record.hasTracked;
  if (record.currentBranch !== undefined) details.currentBranch = record.currentBranch;
  if (record.expectedBranch !== undefined) details.expectedBranch = record.expectedBranch;
  return details;
}

/**
 * Formats up to 5 refusal paths (quoting paths containing spaces or control chars)
 * followed by a localized remaining count when more paths were omitted.
 */
export function formatMergeRefusalPaths(
  paths: readonly string[] | undefined,
  more: number | undefined,
  localeOrStrings?: UiLocale | StringsCatalog,
): string | null {
  if (!paths || paths.length === 0) return null;
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  const shown = paths
    .slice(0, MAX_VISIBLE_REFUSAL_PATHS)
    .map(path => (/[\s,"\\\p{Cc}]/u.test(path) ? JSON.stringify(path) : path));
  const remaining = Math.max(0, paths.length - shown.length) + Math.max(0, more ?? 0);
  const joined = shown.join(strings.cards.landRefusal.pathSeparator);
  return remaining > 0 ? strings.cards.landRefusal.pathsWithMore(joined, remaining) : joined;
}

/**
 * Formats a structured Merge refusal into a localized EN or ZH sentence,
 * keeping file and branch names verbatim and falling back to the server `reason`
 * when `kind` is missing or `"other"`.
 */
export function formatMergeRefusalReason(
  input: {
    refusal?: Partial<LandRefusalDetails> | null;
    reason: string;
  },
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  const fallback = input.reason.trim();
  const details = input.refusal;
  if (!details?.kind || details.kind === "other") {
    return fallback;
  }

  const copy = strings.cards.landRefusal;
  const pathsText = formatMergeRefusalPaths(details.paths, details.more, strings);

  switch (details.kind) {
    case "local_changes":
      if (details.hasTracked) {
        return pathsText ? copy.localChangesTracked(pathsText) : copy.localChangesTrackedNoPaths;
      }
      return pathsText ? copy.localChangesUntracked(pathsText) : copy.localChangesUntrackedNoPaths;
    case "ignored_overlap":
      return pathsText ? copy.ignoredOverlap(pathsText) : copy.ignoredOverlapNoPaths;
    case "wrong_branch":
      if (details.expectedBranch) {
        return details.currentBranch
          ? copy.wrongBranch(details.currentBranch, details.expectedBranch)
          : copy.wrongBranchDetached(details.expectedBranch);
      }
      return fallback || copy.wrongBranchUnknown;
    case "git_operation":
      return copy.gitOperation;
    case "hidden_index":
      return pathsText ? copy.hiddenIndex(pathsText) : copy.hiddenIndexNoPaths;
    case "conflicts":
      return pathsText ? copy.conflicts(pathsText) : copy.conflictsNoPaths;
    case "recovery_needed":
      return pathsText ? copy.recoveryNeeded(pathsText) : copy.recoveryNeededNoPaths;
    case "candidate_changed":
      return copy.candidateChanged;
  }
}

export type ActiveMergeRebuild = {
  targetBranch: string;
  refusedCandidateSha?: string;
  newTargetSha?: string;
  detail: string;
  cardEntryId?: string;
  /** The card says that the click was remembered, so no new one is needed. */
  remembered?: true;
};

const REBUILDING_DETAIL_PATTERN =
  /\b(?:target branch moved|rebuilding and (?:retesting|checking))\b/i;

/**
 * Person-facing text for a `task_rebuilding` card. The server's detail for a moved target
 * branch is a fixed English sentence, so it is replaced with the localized one; any other
 * (unknown) detail is shown as the server wrote it.
 */
export function formatTaskRebuildingDetail(
  detail: string,
  strings: { cards: { rebuildingEvent: string } } = STRINGS,
): string {
  const trimmed = detail.trim();
  if (trimmed.length === 0 || REBUILDING_DETAIL_PATTERN.test(trimmed)) {
    return strings.cards.rebuildingEvent;
  }
  return trimmed;
}

export type MergeRefusalSource =
  | readonly ConversationEntry[]
  | readonly ConversationCard[];


function isConversationEntryItem(
  item: ConversationEntry | ConversationCard,
): item is ConversationEntry {
  return "kind" in item && (item.kind === "card" || item.kind === "message");
}

/**
 * Finds the latest `land_refused` card per `workItemId` from conversation entries.
 * Preserves the card's `candidateSha` so callers can match it against the live Task candidate.
 */
export function getLatestLandRefusedByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, ActiveMergeRefusal> {
  const latest = new Map<string, { seq: number; refusal: ActiveMergeRefusal }>();
  for (const entry of entries) {
    if (entry.kind !== "card") continue;
    const { card } = entry;
    if (card.kind !== "task_failed" || card.failure?.kind !== "land_refused") continue;
    const reason = card.detail.trim();
    if (!reason) continue;
    const prev = latest.get(card.workItemId);
    if (!prev || entry.seq >= prev.seq) {
      const refusal = extractLandRefusalDetails(card.failure.refusal);
      latest.set(card.workItemId, {
        seq: entry.seq,
        refusal: {
          candidateSha: card.failure.candidateSha,
          reason,
          ...(refusal ? { refusal } : {}),
          cardEntryId: entry.id,
        },
      });
    }
  }
  return new Map([...latest.entries()].map(([workItemId, info]) => [workItemId, info.refusal]));
}

/**
 * Resolves the latest active Merge refusal for a Task's current candidate.
 * Active only while the Task is still `ready` or `reviewing` with the same `candidateSha`
 * and no new Merge click is in flight. Clears automatically when the candidate changes,
 * the Task merges (`landed`), enters `landing`, or leaves ready/reviewing.
 */
export function getActiveMergeRefusal(
  workItem: WorkItem | null | undefined,
  source?: MergeRefusalSource,
  options?: {
    candidateSha?: string;
    inFlight?: boolean;
    latestLandRefusedByWorkItem?: ReadonlyMap<string, ActiveMergeRefusal>;
  },
): ActiveMergeRefusal | null {
  if (!workItem || (workItem.state !== "ready" && workItem.state !== "reviewing")) {
    return null;
  }
  if (options?.inFlight) {
    return null;
  }
  const currentCandidateSha = workItem.candidateSha;
  if (options?.candidateSha && options.candidateSha !== currentCandidateSha) {
    return null;
  }

  // Prefer the Task's own landRefusal record (added in 32.4) when present, comparing its
  // candidateSha with the Task's current candidate so stale/candidate_changed refusals stay hidden.
  if (workItem.landRefusal) {
    const reason = workItem.landRefusal.reason.trim();
    const refusal = extractLandRefusalDetails(workItem.landRefusal);
    if (
      workItem.landRefusal.candidateSha === currentCandidateSha &&
      (reason.length > 0 || refusal !== undefined)
    ) {
      return {
        candidateSha: workItem.landRefusal.candidateSha,
        reason,
        ...(refusal ? { refusal } : {}),
      };
    }
    return null;
  }

  let latestMatching: { seq: number; refusal: ActiveMergeRefusal } | null = null;

  if (source && source.length > 0) {
    for (let index = 0; index < source.length; index += 1) {
      const raw = source[index]!;
      let card: ConversationCard;
      let seq = index;
      let cardEntryId: string | undefined;

      if (isConversationEntryItem(raw)) {
        if (raw.kind !== "card") continue;
        card = raw.card;
        seq = raw.seq;
        cardEntryId = raw.id;
      } else {
        card = raw;
      }

      if (
        card.kind !== "task_failed" ||
        card.workItemId !== workItem.id ||
        card.failure?.kind !== "land_refused"
      ) {
        continue;
      }
      const reason = card.detail.trim();
      const refusalDetails = extractLandRefusalDetails(card.failure.refusal);
      if (!reason && !refusalDetails) continue;
      const refusal: ActiveMergeRefusal = {
        candidateSha: card.failure.candidateSha,
        reason,
        ...(refusalDetails ? { refusal: refusalDetails } : {}),
        ...(cardEntryId ? { cardEntryId } : {}),
      };
      if (card.failure.candidateSha === currentCandidateSha) {
        if (!latestMatching || seq >= latestMatching.seq) {
          latestMatching = { seq, refusal };
        }
      }
    }
  } else if (options?.latestLandRefusedByWorkItem) {
    const mapped = options.latestLandRefusedByWorkItem.get(workItem.id);
    if (mapped) {
      if (mapped.candidateSha === currentCandidateSha) {
        latestMatching = { seq: 0, refusal: mapped };
      }
    }
  }

  // Only a land_refused card for the current candidate counts. Task.detail
  // carries other notices too (restart recovery, host checks), so it is never
  // read as a refusal on its own.
  return latestMatching?.refusal ?? null;
}

/**
 * Finds the latest active `task_rebuilding` card per `workItemId` from conversation entries.
 * Clears whenever a newer `task_ready`, `task_landed`, or non-`land_refused` `task_failed` card
 * appears for that Task.
 */
export function getLatestTaskRebuildingByWorkItem(
  entries: readonly ConversationEntry[],
): ReadonlyMap<string, ActiveMergeRebuild> {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  const latest = new Map<string, ActiveMergeRebuild | null>();
  for (const entry of sorted) {
    if (entry.kind !== "card") continue;
    const { card } = entry;
    if (card.kind === "task_rebuilding") {
      latest.set(card.workItemId, {
        ...(card.mergeRemembered && { remembered: true as const }),
        targetBranch: "main",
        refusedCandidateSha: card.refusedCandidateSha,
        newTargetSha: card.newTargetSha,
        detail: card.detail.trim(),
        cardEntryId: entry.id,
      });
    } else if (
      card.kind === "task_ready" ||
      card.kind === "task_landed" ||
      (card.kind === "task_failed" && card.failure?.kind !== "land_refused")
    ) {
      latest.set(card.workItemId, null);
    }
  }
  const result = new Map<string, ActiveMergeRebuild>();
  for (const [workItemId, rebuild] of latest.entries()) {
    if (rebuild) result.set(workItemId, rebuild);
  }
  return result;
}

/**
 * Resolves an active Merge-triggered rebuild notice for a Task whose target branch moved
 * when Merge was clicked. Active while the Task is rebuilding (`working`, `queued`, or
 * `reviewing` before a new `task_ready` card arrives) and its latest outcome/lifecycle card
 * is `task_rebuilding` (or its live `detail` carries the server rebuild notice when cards
 * are absent). Clears once a new `task_ready`, `task_landed`, or non-`land_refused` failure
 * supersedes it or when the Task reaches Ready/terminal state.
 */
export function getActiveMergeRebuild(
  workItem: WorkItem | null | undefined,
  source?: MergeRefusalSource,
  options?: {
    candidateSha?: string;
    isLatestReadyCard?: boolean;
    latestTaskRebuildingByWorkItem?: ReadonlyMap<string, ActiveMergeRebuild>;
  },
): ActiveMergeRebuild | null {
  // A remembered click says its own line, and a fallback says why: neither asks for a click again.
  if (
    !workItem ||
    workItem.pendingMerge ||
    workItem.mergeFallback ||
    (workItem.state !== "working" &&
      workItem.state !== "queued" &&
      workItem.state !== "reviewing")
  ) {
    return null;
  }

  const targetBranch = workItem.targetBranch || "main";
  let resolved: ActiveMergeRebuild | null = null;
  let sawSupersedingCard = false;

  if (source && source.length > 0) {
    let latestSeq = -1;
    for (let index = 0; index < source.length; index += 1) {
      const raw = source[index]!;
      let card: ConversationCard;
      let seq = index;
      let cardEntryId: string | undefined;

      if (isConversationEntryItem(raw)) {
        if (raw.kind !== "card") continue;
        card = raw.card;
        seq = raw.seq;
        cardEntryId = raw.id;
      } else {
        card = raw;
      }

      if (!("workItemId" in card) || card.workItemId !== workItem.id) continue;

      if (card.kind === "task_rebuilding") {
        if (seq >= latestSeq) {
          latestSeq = seq;
          sawSupersedingCard = false;
          resolved = {
            ...(card.mergeRemembered && { remembered: true as const }),
            targetBranch,
            refusedCandidateSha: card.refusedCandidateSha,
            newTargetSha: card.newTargetSha,
            detail: card.detail.trim(),
            ...(cardEntryId ? { cardEntryId } : {}),
          };
        }
      } else if (
        card.kind === "task_ready" ||
        card.kind === "task_landed" ||
        (card.kind === "task_failed" && card.failure?.kind !== "land_refused")
      ) {
        if (seq >= latestSeq) {
          latestSeq = seq;
          sawSupersedingCard = true;
          resolved = null;
        }
      }
    }
  } else if (options?.latestTaskRebuildingByWorkItem) {
    const mapped = options.latestTaskRebuildingByWorkItem.get(workItem.id);
    if (mapped) {
      resolved = { ...mapped, targetBranch };
    }
  }

  if (
    !resolved &&
    !sawSupersedingCard &&
    workItem.state === "working" &&
    workItem.detail &&
    REBUILDING_DETAIL_PATTERN.test(workItem.detail)
  ) {
    resolved = {
      targetBranch,
      detail: workItem.detail.trim(),
    };
  }

  if (!resolved) return null;
  // A remembered click asks for no other one; the work item carries it, or why it ended.
  if (resolved.remembered) return null;

  if (options?.candidateSha) {
    if (resolved.refusedCandidateSha) {
      if (resolved.refusedCandidateSha !== options.candidateSha) return null;
    } else if (options.isLatestReadyCard === false) {
      return null;
    }
  }

  return resolved;
}

export type WorkItemActionState = {
  canContinue: boolean;
  canMessage: boolean;
  clearsCandidateOnMessage: boolean;
  canCancel: boolean;
  canDiscard: boolean;
  canLand: boolean;
  mergeFirst: number | null;
  landCandidateSha: string | null;
  needsUnreviewedConfirm: boolean;
  needsChecksUnavailableConfirm: boolean;
  needsPartialChecksConfirm: boolean;
  partialSkippedCount: number | null;
  canRebaseRetest: boolean;
  rebaseCandidateSha: string | null;
  hostCheckRunning: boolean;
  canRunHostCheck: boolean;
  hostCheckCandidateSha: string | null;
  hostCheckPassedForCandidate: boolean;
};

export type WorkItemEffectiveModeMeta = {
  id: string;
  label: string;
  rawLabel: string;
  autonomy?: "ask" | "autonomous";
};

export type WorkItemHeaderBase = {
  kind: "candidate" | "dispatch";
  sha: string;
  shortSha: string;
  label: string;
};

export type PendingDiscardConfirmation = {
  workItemId: string;
  taskNumber: number;
  taskTitle: string;
  /** Numbers of live Tasks that build on this Task (directly or further up), sorted ascending. */
  dependentTaskNumbers: readonly number[];
};

const DISCARD_DEPENDENT_TERMINAL_STATES = new Set<WorkItem["state"]>([
  "landed",
  "cancelled",
  "discarded",
]);

/**
 * Finds all live Tasks (not landed, cancelled, or discarded) that build on `targetWorkItemId`
 * directly or transitively further up via `buildsOn`, `dependsOn`, or `wait.dependency`.
 * Returns their unique Task numbers in ascending order.
 */
export function findDependentTasksBuildingOn(
  targetWorkItemId: string,
  workItems: readonly WorkItem[] = [],
): readonly number[] {
  if (!targetWorkItemId || workItems.length === 0) return [];
  const live = workItems.filter(
    item => item.id !== targetWorkItemId && !DISCARD_DEPENDENT_TERMINAL_STATES.has(item.state),
  );
  if (live.length === 0) return [];

  const affectedIds = new Set<string>([targetWorkItemId]);
  const dependentNumbers: number[] = [];
  const seenNumbers = new Set<number>();

  let grew = true;
  while (grew) {
    grew = false;
    for (const item of live) {
      if (affectedIds.has(item.id)) continue;
      const buildsDirectlyOn =
        (item.buildsOn !== undefined && affectedIds.has(item.buildsOn.workItemId)) ||
        (item.state === "waiting" &&
          item.wait.reason === "dependency" &&
          item.wait.dependency !== undefined &&
          affectedIds.has(item.wait.dependency.workItemId)) ||
        item.dependsOn.some(depId => affectedIds.has(depId));
      if (!buildsDirectlyOn) continue;
      affectedIds.add(item.id);
      if (!seenNumbers.has(item.number)) {
        seenNumbers.add(item.number);
        dependentNumbers.push(item.number);
      }
      grew = true;
    }
  }

  dependentNumbers.sort((a, b) => a - b);
  return dependentNumbers;
}

/**
 * Builds a discard confirmation descriptor when the Task is currently discardable.
 */
export function createDiscardConfirmation(
  item: WorkItem,
  workItems: readonly WorkItem[] = [],
): PendingDiscardConfirmation | null {
  if (!getWorkItemActions(item).canDiscard) return null;
  return {
    workItemId: item.id,
    taskNumber: item.number,
    taskTitle: item.title,
    dependentTaskNumbers: findDependentTasksBuildingOn(item.id, workItems),
  };
}

/**
 * Keeps a pending discard confirmation visible only while it targets the current Task
 * and that Task can still be discarded, recomputing dependent live Tasks when `workItems` is supplied.
 */
export function resolveVisibleDiscardConfirmation(
  pending: PendingDiscardConfirmation | null,
  item: WorkItem | null | undefined,
  workItems?: readonly WorkItem[],
): PendingDiscardConfirmation | null {
  if (!pending || !item) return null;
  if (pending.workItemId !== item.id) return null;
  if (!getWorkItemActions(item).canDiscard) return null;
  if (!workItems) return pending;
  return {
    ...pending,
    dependentTaskNumbers: findDependentTasksBuildingOn(item.id, workItems),
  };
}

export function getTaskContinueMessage(locale?: UiLocale): string {
  return getStrings(locale).task.actions.continueMessage;
}

export type TaskContinueResult =
  | { ok: true }
  | { ok: false; skipped: true }
  | { ok: false; skipped: false; error: string };

/**
 * Sends the localized Continue message to resume an interrupted Task through the same route
 * as direct Task messaging, guarding synchronously against double clicks and offline clicks.
 */
export async function executeTaskContinue(params: {
  taskId: string;
  disconnected: boolean;
  inFlight: { current: boolean };
  onSendMessage: (taskId: string, text: string) => Promise<void>;
  connectionStatus?: ConnectionStatus;
  locale?: UiLocale;
}): Promise<TaskContinueResult> {
  if (params.disconnected || params.inFlight.current) {
    return { ok: false, skipped: true };
  }
  params.inFlight.current = true;
  try {
    await params.onSendMessage(params.taskId, getTaskContinueMessage(params.locale));
    return { ok: true };
  } catch (err) {
    const formatted = formatSendError(err, params.connectionStatus ?? "Connected");
    const localized = localizeServerMessage(formatted.message, params.locale);
    return { ok: false, skipped: false, error: localized || formatted.message };
  } finally {
    params.inFlight.current = false;
  }
}

/**
 * Executes a Task discard only when explicitly confirmed and the Task is still discardable.
 */
export async function executeConfirmedTaskDiscard(params: {
  confirmation: PendingDiscardConfirmation | null;
  workItem: WorkItem;
  confirmed: boolean;
  onDiscard: (taskId: string) => Promise<void>;
}): Promise<"discarded" | "cancelled" | "blocked"> {
  if (!params.confirmed) return "cancelled";
  const visible = resolveVisibleDiscardConfirmation(params.confirmation, params.workItem);
  if (!visible) return "blocked";
  await params.onDiscard(visible.workItemId);
  return "discarded";
}

/**
 * Resolves the worker's verified effective session mode label when recorded on the Task.
 * Maps Claude and Codex manual / autonomous mode IDs to the person-facing Settings names
 * (Ask / Autonomous in EN, 询问 / 自主 in ZH) while preserving the raw adapter mode name
 * for tooltips and falling back to the adapter label for other modes.
 */
export function getWorkItemEffectiveMode(item: WorkItem): WorkItemEffectiveModeMeta | null {
  if (!item.effectiveMode) return null;
  const id = item.effectiveMode.id;
  const rawLabel = item.effectiveMode.name.trim() || id;
  const autonomy =
    classifyEffectiveModeId(id) ??
    (rawLabel === "Autonomous (Antigravity)" ? "autonomous" : null);
  if (autonomy === "autonomous") {
    return {
      id,
      label: STRINGS.settings.workerAutonomyAutonomousLabel,
      rawLabel,
      autonomy: "autonomous",
    };
  }
  if (autonomy === "ask") {
    return {
      id,
      label: STRINGS.settings.workerAutonomyAskLabel,
      rawLabel,
      autonomy: "ask",
    };
  }
  return {
    id,
    label: rawLabel,
    rawLabel,
  };
}

/**
 * Formats the tooltip title for the Task panel effective mode badge, retaining the raw
 * adapter mode name and ID when mapped to a person-facing autonomy label.
 */
export function formatWorkItemEffectiveModeTitle(mode: WorkItemEffectiveModeMeta): string {
  // The id "default" says nothing next to "Ask".
  if (mode.autonomy === "ask" && mode.id === "default") {
    const adapterName = mode.rawLabel.toLowerCase() === "default" ? "" : ` — ${mode.rawLabel}`;
    return `${STRINGS.task.effectiveModeLabel}: ${mode.label}${adapterName}`;
  }
  if (mode.rawLabel && mode.rawLabel !== mode.label) {
    const adapterDetail = mode.rawLabel !== mode.id ? `${mode.rawLabel} (${mode.id})` : mode.id;
    return `${STRINGS.task.effectiveModeLabel}: ${mode.label} — ${adapterDetail}`;
  }
  if (mode.label !== mode.id) {
    return `${STRINGS.task.effectiveModeLabel}: ${mode.label} (${mode.id})`;
  }
  return `${STRINGS.task.effectiveModeLabel}: ${mode.id}`;
}

/**
 * Resolves the base commit SHA shown in the Task panel header:
 * the candidate's targetSha when a candidate exists, otherwise the dispatch baseSha.
 */
export function getWorkItemHeaderBase(item: WorkItem): WorkItemHeaderBase | null {
  if (item.candidateSha && item.targetSha) {
    return {
      kind: "candidate",
      sha: item.targetSha,
      shortSha: formatShortSha(item.targetSha),
      label: STRINGS.task.candidateBaseLabel,
    };
  }
  if (item.baseSha) {
    return {
      kind: "dispatch",
      sha: item.baseSha,
      shortSha: formatShortSha(item.baseSha),
      label: STRINGS.task.dispatchBaseLabel,
    };
  }
  return null;
}

/**
 * Returns the terminal prerequisite blocker when a Task is waiting on a failed, cancelled,
 * or discarded dependency, or null otherwise.
 */
export function getWorkItemDependencyBlocker(item: WorkItem): WorkItemWaitBlocker | null {
  if (item.state !== "waiting" || item.wait.reason !== "dependency" || !item.wait.blocker) {
    return null;
  }
  return item.wait.blocker;
}

export function formatBlockedDependencySublabel(blocker: WorkItemWaitBlocker): string {
  return STRINGS.task.blockedByPrerequisite(blocker.taskNumber, blocker.state);
}

export function formatBlockedDependencyDetail(blocker: WorkItemWaitBlocker): string {
  return STRINGS.task.blockedDetail(blocker.taskNumber, blocker.state);
}

/**
 * Classifies a WorkItem into one of the M8 sidebar groups.
 * Done holds merged Tasks only; cancelled and discarded Tasks go under Closed.
 * Interrupted or failed Tasks the coordinator handles stay under Working.
 */
export function classifyWorkItemGroup(item: WorkItem): TaskSidebarGroupKey {
  switch (item.state) {
    case "waiting":
      if (
        item.wait.reason === "approval" ||
        item.wait.reason === "input" ||
        item.wait.owner.kind === "user" ||
        item.wait.blocker !== undefined
      ) {
        return "needs_you";
      }
      return "up_next";
    case "failed":
    case "interrupted":
      return item.coordinatorHandles ? "working" : "needs_you";
    case "queued":
      return "up_next";
    case "working":
    case "landing":
      return "working";
    case "reviewing":
      if (getReviewApprovalBlockerCardId(item) !== null) return "needs_you";
      if (item.reviewStopped) return "up_next";
      return "working";
    case "ready":
      // A remembered click merges it by itself: it no longer waits for the person.
      return item.pendingMerge ? "working" : "ready";
    case "landed":
      return "done";
    case "cancelled":
    case "discarded":
      return "closed";
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

function needsYouPriority(item: WorkItem): number {
  if (item.state === "waiting") {
    if (item.wait.reason === "approval") return 0;
    if (item.wait.reason === "input") return 1;
    if (item.wait.blocker) return 3;
    return 5;
  }
  if (getReviewApprovalBlockerCardId(item) !== null) return 0;
  if (item.state === "failed") return 2;
  if (item.state === "interrupted") return 4;
  return 6;
}

function workingPriority(item: WorkItem): number {
  switch (item.state) {
    case "landing":
      return 0;
    case "reviewing":
      return 1;
    case "working":
      return 2;
    default:
      return 3;
  }
}

function upNextPriority(item: WorkItem): number {
  if (item.state === "reviewing" && item.reviewStopped) return 0;
  return item.state === "queued" ? 1 : 2;
}

export type NeedsYouSummary = {
  /** Tasks classified into "Needs you" (including reviews waiting for an approval), in priority order. */
  tasks: readonly WorkItem[];
  /** Needs-you Tasks without an open approval or question card in `pendingDecisions` (failed, interrupted, or blocked). */
  tasksWithoutCard: readonly WorkItem[];
  /** All open decision cards in ascending seq order. */
  decisions: readonly PendingDecisionEntry[];
  /** Pending decision cards not already represented by one of those Tasks (e.g. coordinator-only approvals/questions). */
  extraDecisions: readonly PendingDecisionEntry[];
  /** Authoritative "Needs you" count shared by tray, sidebar, bar, collapsed rail, and project list. */
  count: number;
};

/**
 * Single source of truth for what waits for the person across the tray, sidebar,
 * live bar, collapsed icon rail, and project list.
 * Guarantees `tasks.length + extraDecisions.length === decisions.length + tasksWithoutCard.length === count`.
 */
export function summarizeNeedsYou(
  workItems: readonly WorkItem[],
  pendingDecisions: readonly PendingDecisionEntry[] = [],
): NeedsYouSummary {
  const decisions = [...pendingDecisions].sort((a, b) => a.seq - b.seq);
  const tasks = workItems
    .filter(item => classifyWorkItemGroup(item) === "needs_you")
    .sort((a, b) => needsYouPriority(a) - needsYouPriority(b) || a.number - b.number);

  const matchedTaskIds = new Set<string>();
  const absorbedCardIds = new Set<string>();

  for (const item of tasks) {
    const reviewBlockerId = getReviewApprovalBlockerCardId(item);
    const matchedCard =
      (reviewBlockerId
        ? decisions.find(d => !absorbedCardIds.has(d.id) && d.id === reviewBlockerId)
        : undefined) ??
      decisions.find(d => !absorbedCardIds.has(d.id) && d.card.workItemId === item.id);
    if (matchedCard) {
      matchedTaskIds.add(item.id);
      absorbedCardIds.add(matchedCard.id);
    }
  }

  const tasksWithoutCard = tasks.filter(item => !matchedTaskIds.has(item.id));
  const extraDecisions = decisions.filter(decision => !absorbedCardIds.has(decision.id));

  return {
    tasks,
    tasksWithoutCard,
    decisions,
    extraDecisions,
    count: tasks.length + extraDecisions.length,
  };
}

/**
 * Formats the second-line summary for a coordinator decision entry under Sidebar -> Needs you:
 * "Needs approval" / "需要审批" for approvals, or the collapsed question text for questions.
 */
export function formatSidebarDecisionSummary(
  entry: PendingDecisionEntry,
  localeOrStrings?: UiLocale | StringsCatalog,
): string {
  const strings =
    typeof localeOrStrings === "string"
      ? getStrings(localeOrStrings)
      : (localeOrStrings ?? STRINGS);
  if (entry.card.kind === "approval") {
    return strings.legibility.states.needsApproval;
  }
  const text = questionCardText(entry.card, strings)
    .replace(/\*\*(.+?)\*\*/gu, "$1")
    .replace(/__(.+?)__/gu, "$1")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
  return text || strings.legibility.states.needsReply;
}

/**
 * Groups and orders WorkItems for the sidebar task list.
 */
export function groupWorkItemsForSidebar(
  items: readonly WorkItem[],
  pendingDecisions: readonly PendingDecisionEntry[] = [],
): TaskSidebarGroups {
  const needsYou: WorkItem[] = [];
  const working: WorkItem[] = [];
  const upNext: WorkItem[] = [];
  const ready: WorkItem[] = [];
  const done: WorkItem[] = [];
  const closed: WorkItem[] = [];

  for (const item of items) {
    switch (classifyWorkItemGroup(item)) {
      case "needs_you":
        needsYou.push(item);
        break;
      case "working":
        working.push(item);
        break;
      case "up_next":
        upNext.push(item);
        break;
      case "ready":
        ready.push(item);
        break;
      case "done":
        done.push(item);
        break;
      case "closed":
        closed.push(item);
        break;
    }
  }

  needsYou.sort((a, b) => needsYouPriority(a) - needsYouPriority(b) || a.number - b.number);
  working.sort((a, b) => workingPriority(a) - workingPriority(b) || a.number - b.number);
  upNext.sort((a, b) => upNextPriority(a) - upNextPriority(b) || a.number - b.number);
  ready.sort((a, b) => a.number - b.number);
  done.sort((a, b) => b.number - a.number);
  closed.sort((a, b) => b.number - a.number);

  const needsYouSummary = summarizeNeedsYou(items, pendingDecisions);

  return {
    needsYou,
    needsYouDecisions: needsYouSummary.extraDecisions,
    working,
    upNext,
    ready,
    done,
    closed,
    attentionCount: needsYouSummary.count,
    activeCount: working.length,
    upNextCount: upNext.length,
    readyCount: ready.length,
  };
}

/**
 * Card id of the coordinator approval that a Reviewing Task's review waits on (`blockedBy`), or null.
 */
export function getReviewApprovalBlockerCardId(item: WorkItem | undefined | null): string | null {
  if (item?.state !== "reviewing" || item.blockedBy?.kind !== "coordinator_approval") return null;
  return item.blockedBy.cardId || null;
}

/**
 * Derives human-readable status label, visual tone, and optional sublabel for a WorkItem.
 * When `options.disconnected` is true, in-flight live states are presented as disconnected
 * rather than falsely appearing live.
 */
export function getWorkItemStatusMeta(
  item: WorkItem,
  options?: {
    disconnected?: boolean;
    entries?: MergeRefusalSource;
    mergeRefusal?: ActiveMergeRefusal | null;
    mergeRebuild?: ActiveMergeRebuild | null;
    /** All project WorkItems, used to identify the conflicting landed Task during Merge conflict repair. */
    allWorkItems?: readonly WorkItem[];
    /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
    reviewLimit?: string | null;
  },
): WorkItemStatusMeta {
  const mergeRefusal =
    options?.mergeRefusal !== undefined
      ? options.mergeRefusal
      : getActiveMergeRefusal(item, options?.entries);
  const mergeRebuild =
    options?.mergeRebuild !== undefined
      ? options.mergeRebuild
      : getActiveMergeRebuild(item, options?.entries);
  const live = getLiveWorkItemStatusMeta(
    item,
    mergeRefusal,
    mergeRebuild,
    options?.reviewLimit,
    options?.allWorkItems,
  );
  // What the Task waits on keeps its own label.
  const base = item.pendingMerge && item.state !== "waiting" &&
    !(item.state === "reviewing" && (item.blockedBy || item.reviewStopped || options?.reviewLimit))
    ? { label: STRINGS.mergeWait.status, tone: "active" as const }
    : live;
  if (!options?.disconnected) return base;

  const isInFlight =
    item.state === "working" ||
    (item.state === "reviewing" && !item.reviewStopped) ||
    item.state === "landing" ||
    item.state === "queued" ||
    item.state === "waiting" ||
    isCoordinatorHandledWorkItem(item) ||
    (item.state === "ready" && Boolean(item.hostCheckRunning));

  if (!isInFlight) return base;

  return {
    label: STRINGS.shell.disconnectedLabel,
    tone: "muted",
    sublabel: STRINGS.shell.disconnectedLastKnown(base.label),
  };
}

function getLiveWorkItemStatusMeta(
  item: WorkItem,
  mergeRefusal: ActiveMergeRefusal | null,
  mergeRebuild: ActiveMergeRebuild | null,
  reviewLimit?: string | null,
  allWorkItems?: readonly WorkItem[],
): WorkItemStatusMeta {
  const conflictRepair = resolveConflictRepair({ item, allWorkItems });
  switch (item.state) {
    case "queued":
      if (conflictRepair) {
        return { label: conflictRepair.label, tone: "neutral" };
      }
      return { label: STRINGS.task.status.queued, tone: "neutral" };
    case "working":
      if (conflictRepair) {
        return { label: conflictRepair.label, tone: "active" };
      }
      if (mergeRebuild) {
        return { label: STRINGS.task.status.rebuilding, tone: "active" };
      }
      return { label: STRINGS.task.status.working, tone: "active" };
    case "reviewing":
      if (mergeRefusal) {
        return { label: STRINGS.task.status.reviewingMergeRefused, tone: "danger" };
      }
      if (item.blockedBy?.kind === "coordinator_approval") {
        return { label: STRINGS.approvalContext.reviewWaitingForApproval, tone: "warning" };
      }
      if (isReviewStopped(item)) {
        return { label: STRINGS.task.reviewStoppedBrief, tone: "neutral" };
      }
      if (reviewLimit) return { label: reviewLimit, tone: "neutral" };
      if (conflictRepair) {
        return { label: `${conflictRepair.label} · ${STRINGS.task.status.reviewing}`, tone: "active" };
      }
      return { label: STRINGS.task.status.reviewing, tone: "active" };
    case "waiting": {
      if (item.wait.blocker) {
        return {
          label: STRINGS.task.blockedStatusLabel,
          tone: "warning",
          sublabel: formatBlockedDependencySublabel(item.wait.blocker),
        };
      }
      const reasonLabel =
        item.wait.reason === "approval"
          ? STRINGS.task.status.needsApproval
          : item.wait.reason === "input"
            ? STRINGS.task.status.needsInput
            : STRINGS.task.status.waitingOnTask;
      const sublabel =
        item.wait.reason === "dependency" && item.wait.dependency
          ? formatDependencyWait(item.wait.dependency)
          : item.wait.detail.trim() || undefined;
      return {
        label: reasonLabel,
        tone: item.wait.reason === "dependency" && item.wait.owner.kind !== "user" ? "neutral" : "warning",
        sublabel,
      };
    }
    case "ready": {
      if (item.hostCheckRunning) {
        return {
          label: STRINGS.task.status.ready,
          tone: "active",
          sublabel: STRINGS.checks.hostCheckRunningLabel,
        };
      }
      if (mergeRefusal) {
        return {
          label: STRINGS.task.status.readyMergeRefused,
          tone: "danger",
        };
      }
      const behind = item.baseBehindBy ?? 0;
      const unreviewed = isReadyUnreviewed(item);
      const readyLabel = unreviewed
        ? STRINGS.task.status.readyUnreviewed
        : STRINGS.task.status.ready;
      const hostPassed = hasPassedHostCheck(item.hostCheck, item.candidateSha);
      if (hostPassed) {
        return {
          label: readyLabel,
          tone: unreviewed ? "warning" : "positive",
          sublabel:
            behind > 0
              ? STRINGS.task.status.baseBehind(behind)
              : item.mergeFirst !== undefined
                ? STRINGS.chain.onTopOf(item.mergeFirst)
                : unreviewed
                  ? undefined
                  : STRINGS.checks.hostPassedSublabel,
        };
      }
      const matchingHost = getMatchingHostCheck(item.hostCheck, item.candidateSha);
      const hostFailed = Boolean(
        matchingHost &&
          (matchingHost.outcome === "failed" ||
            matchingHost.outcome === "timed_out" ||
            matchingHost.outcome === "error"),
      );
      const needsPartial = item.checks.outcome === "partial" && !isCleanCheck(item.checks);
      const sublabel =
        behind > 0
          ? STRINGS.task.status.baseBehind(behind)
          : item.checks.outcome === "unavailable"
            ? STRINGS.cards.checksUnavailable
            : needsPartial && item.checks.outcome === "partial"
              ? hostFailed
                ? STRINGS.checks.hostFailedSublabel
                : STRINGS.checks.partialSublabel(item.checks.counts.skipped)
              : item.mergeFirst !== undefined
                ? STRINGS.chain.onTopOf(item.mergeFirst)
                : undefined;
      return {
        label: readyLabel,
        tone: needsPartial || unreviewed ? "warning" : "positive",
        ...(sublabel !== undefined ? { sublabel } : {}),
      };
    }
    case "landing":
      return { label: STRINGS.task.status.landing, tone: "active" };
    case "landed":
      return { label: STRINGS.task.status.landed, tone: "positive" };
    case "failed":
      if (item.coordinatorHandles) {
        return { label: STRINGS.task.status.coordinatorHandling, tone: "active" };
      }
      return { label: STRINGS.task.status.failed, tone: "danger" };
    case "interrupted":
      if (item.coordinatorHandles) {
        return { label: STRINGS.task.status.coordinatorHandling, tone: "active" };
      }
      return { label: STRINGS.task.status.interrupted, tone: "warning" };
    case "cancelled":
      return { label: STRINGS.task.status.cancelled, tone: "muted" };
    case "discarded":
      return { label: STRINGS.task.status.discarded, tone: "muted" };
  }
}

/**
 * Computes available actions for a WorkItem based strictly on its current state and evidence.
 */
export function getWorkItemActions(item: WorkItem): WorkItemActionState {
  const isReady = item.state === "ready";
  const isReviewing = item.state === "reviewing";
  // A remembered click already merges it: nothing here merges, rebuilds or checks it again.
  const waitingMerge = Boolean(item.pendingMerge);
  const isLandable = (isReady || isReviewing) && !waitingMerge;
  const hostCheckRunning = Boolean(item.hostCheckRunning);
  const behind = isReady && !waitingMerge ? (item.baseBehindBy ?? 0) : 0;
  const hostCheckPassedForCandidate =
    isLandable && hasPassedHostCheck(item.hostCheck, item.candidateSha);
  const needsPartialChecksConfirm =
    isLandable &&
    !hostCheckRunning &&
    item.checks.outcome === "partial" &&
    !isCleanCheck(item.checks) &&
    !hostCheckPassedForCandidate;
  const canRunHostCheck = canRunHostCheckForWorkItem(item);

  return {
    canContinue: !hostCheckRunning && item.state === "interrupted" && !item.coordinatorHandles,
    canMessage:
      !hostCheckRunning &&
      (item.state === "queued" ||
        item.state === "working" ||
        item.state === "waiting" ||
        item.state === "reviewing" ||
        item.state === "ready" ||
        item.state === "interrupted"),
    clearsCandidateOnMessage: isReady || isReviewing,
    canCancel:
      item.state === "queued" ||
      item.state === "working" ||
      item.state === "waiting" ||
      item.state === "reviewing" ||
      item.state === "interrupted",
    canDiscard:
      !hostCheckRunning &&
      (item.state === "queued" ||
        item.state === "ready" ||
        item.state === "failed" ||
        item.state === "interrupted" ||
        item.state === "cancelled"),
    canLand: isLandable && !hostCheckRunning,
    mergeFirst: item.mergeFirst ?? null,
    landCandidateSha: isLandable && !hostCheckRunning ? item.candidateSha : null,
    needsUnreviewedConfirm: isReviewing && !hostCheckRunning,
    needsChecksUnavailableConfirm:
      isLandable && !hostCheckRunning && item.checks.outcome === "unavailable",
    needsPartialChecksConfirm,
    partialSkippedCount:
      needsPartialChecksConfirm && item.checks.outcome === "partial"
        ? item.checks.counts.skipped
        : null,
    canRebaseRetest: isReady && !hostCheckRunning && behind > 0 && item.mergeFirst === undefined,
    rebaseCandidateSha:
      isReady && !hostCheckRunning && behind > 0 && item.mergeFirst === undefined
        ? item.candidateSha
        : null,
    hostCheckRunning,
    canRunHostCheck,
    hostCheckCandidateSha: canRunHostCheck && isReady ? item.candidateSha : null,
    hostCheckPassedForCandidate,
  };
}

/**
 * Filters raw worker session events (and their aligned envelope timestamps) for Task Thread rendering:
 * omits duplicate `user_message` events (already shown via durable WorkItemMessages)
 * and omits `approval_request` / `approval_resolved` events whose `requestId` already
 * appears as a unified M8 approval card on the Task.
 */
export function filterWorkerSessionEventsWithTimestamps(
  events: readonly AgentEvent[],
  timestamps: readonly (string | undefined)[] | undefined,
  taskCards: readonly ConversationCardEntry[],
): { events: readonly AgentEvent[]; timestamps: readonly (string | undefined)[] } {
  const cardRequestIds = new Set<string>();
  for (const entry of taskCards) {
    if (entry.card.kind === "approval") {
      cardRequestIds.add(entry.card.requestId);
    }
  }

  const keptEvents: AgentEvent[] = [];
  const keptTimestamps: (string | undefined)[] = [];
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]!;
    if (event.kind === "user_message") continue;
    if (
      (event.kind === "approval_request" || event.kind === "approval_resolved") &&
      cardRequestIds.has(event.requestId)
    ) {
      continue;
    }
    keptEvents.push(event);
    keptTimestamps.push(timestamps?.[i]);
  }
  return { events: keptEvents, timestamps: keptTimestamps };
}

export function filterWorkerSessionEventsForTaskThread(
  events: readonly AgentEvent[],
  taskCards: readonly ConversationCardEntry[],
): readonly AgentEvent[] {
  return filterWorkerSessionEventsWithTimestamps(events, undefined, taskCards).events;
}

export type TaskThreadEntry =
  | { kind: "message"; key: string; message: WorkItemMessage }
  | { kind: "card"; key: string; entry: ConversationCardEntry }
  | { kind: "worker"; key: string; item: TimelineItem };

function parseTimeOrNull(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Merges durable Task messages, Task cards, and worker timeline items in chronological order.
 * Messages still waiting for delivery (`delivery === "queued"`) always stand last so a message
 * sent to a running or Ready Task is immediately visible at the bottom with its queued badge.
 */
export function mergeTaskThreadEntries(params: {
  messages: readonly WorkItemMessage[];
  cards: readonly ConversationCardEntry[];
  workerItems: readonly TimelineItem[];
  fallbackWorkerStartIso?: string;
}): readonly TaskThreadEntry[] {
  const { messages, cards, workerItems, fallbackWorkerStartIso } = params;

  type TimedCandidate = {
    entry: TaskThreadEntry;
    timeMs: number;
    priority: number; // 0 = message, 1 = card, 2 = worker (so a message at T precedes worker steps at T)
    order: number;
  };

  const timed: TimedCandidate[] = [];
  const queuedMessages: Array<{ message: WorkItemMessage; timeMs: number; order: number }> = [];

  messages.forEach((message, index) => {
    const timeMs = parseTimeOrNull(message.createdAt) ?? Number.MAX_SAFE_INTEGER;
    if (message.delivery === "queued") {
      queuedMessages.push({ message, timeMs, order: index });
    } else {
      timed.push({
        entry: { kind: "message", key: `msg-${message.id}`, message },
        timeMs,
        priority: 0,
        order: index,
      });
    }
  });

  cards.forEach((cardEntry, index) => {
    const timeMs = parseTimeOrNull(cardEntry.createdAt) ?? 0;
    timed.push({
      entry: { kind: "card", key: `card-${cardEntry.id}`, entry: cardEntry },
      timeMs,
      priority: 1,
      order: index,
    });
  });

  let lastWorkerTimeMs = parseTimeOrNull(fallbackWorkerStartIso) ?? 0;
  workerItems.forEach((item, index) => {
    const parsed = parseTimeOrNull(item.ts);
    const timeMs = parsed ?? lastWorkerTimeMs;
    if (parsed !== null) {
      lastWorkerTimeMs = parsed;
    }
    timed.push({
      entry: { kind: "worker", key: `worker-${item.key}`, item },
      timeMs,
      priority: 2,
      order: index,
    });
  });

  timed.sort(
    (a, b) => a.timeMs - b.timeMs || a.priority - b.priority || a.order - b.order,
  );
  queuedMessages.sort((a, b) => a.timeMs - b.timeMs || a.order - b.order);

  return [
    ...timed.map(candidate => candidate.entry),
    ...queuedMessages.map(
      ({ message }): TaskThreadEntry => ({
        kind: "message",
        key: `msg-${message.id}`,
        message,
      }),
    ),
  ];
}

/**
 * Returns true once the worker for a Task has started (i.e. it is no longer waiting
 * in the queue or waiting on an upstream Task dependency before running).
 */
export function isTaskWorkerStarted(
  item: Pick<WorkItem, "state"> & { wait?: { reason: string } },
  hasTimelineActivity = false,
): boolean {
  if (hasTimelineActivity) return true;
  if (item.state === "queued") return false;
  if (item.state === "waiting" && item.wait?.reason === "dependency") return false;
  return true;
}

const BRIEF_FOLD_CHAR_THRESHOLD = 160;
const BRIEF_FOLD_LINE_THRESHOLD = 3;

/**
 * Returns true when the Task panel's brief should start folded to a few lines so
 * the newest worker steps are immediately visible on opening the Thread tab.
 */
export function shouldFoldTaskBrief(
  item: Pick<WorkItem, "state" | "brief"> & { wait?: { reason: string } },
  hasTimelineActivity = false,
): boolean {
  if (!isTaskWorkerStarted(item, hasTimelineActivity)) return false;
  const trimmed = item.brief.trim();
  if (!trimmed) return false;
  if (trimmed.length > BRIEF_FOLD_CHAR_THRESHOLD) return true;
  return trimmed.split(/\r?\n/).length > BRIEF_FOLD_LINE_THRESHOLD;
}
