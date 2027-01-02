import { randomUUID } from "node:crypto";
import {
  isCleanCheck, landRefusalDetailsSchema, MAX_CHANGED_TEST_FILES, workItemCandidateSchema, workItemCommitMessageSchema,
} from "@ygg/protocol";
import type {
  AgentEvent, BoardM8TaskContext, BoardRun, CheckSkips, CreateWorkItemRequest, LandLineRequest, LandRefusalDetails, LandWorkItemRequest, MergeFallback, MergeLineResult, NotReviewedCode, Project, SessionMode, TaskFailure, TaskOutcomeCaughtBy,
  ReassignWorkItemResponse, TaskCandidateRef, UpdateWorkItemCommitMessageRequest, WorkItemCommitMessage, WorkItem, WorkItemCandidate, WorkItemCheck, WorkItemMessage, WorkItemReviewVerdict, WorkItemWait,
} from "@ygg/protocol";
import { changedBindingRev, makeAcceptanceLand } from "../acceptance/board-evidence.js";
import { exposesPackage, type createAcceptancePackages, type PackageVersion } from "../acceptance/packages.js";
import { acceptanceFailed, acceptanceFailingCount, acceptanceSummary } from "../acceptance/task-evidence.js";
import { BoardError, gitLine, openRepository } from "../board/git.js";
import { committedBoard, within } from "../board/files.js";
import { currentBoardRef } from "../board/ref.js";
import { recordedResults, type JUnitCase } from "../board/junit.js";
import { appendBoardRun, boardStatePath } from "../board/state.js";
import { boardUpkeep, type BoardUpkeep } from "../board/upkeep.js";
import { makeBoardVerification } from "../board/verification.js";
import { ApiError } from "../http/errors.js";
import { discardSnapshotWorktree, discardWorktree, mutateWorktrees, removeLandedWorktree, WorktreeError } from "../orchestration/worktrees.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import type { LineMerge, TaskRecord } from "../store/m8.js";
import { commitGuidance, commitText } from "./commit-messages.js";
import { verifiedCandidate } from "./candidate-record.js";
import { unfinishedDiff } from "./checkout-changes.js";
import { isTestPath } from "./diff-flags.js";
import {
  buildCandidate, changedPaths, checkCandidate, checkHostCandidate, IntegrationConflict, IntegrationConflictMarkers,
  removeHostCheck, removeIntegration, targetTip,
} from "./integration.js";
import { falsifyCandidate, summarizeFalsification } from "./falsification.js";
import { settleCheckoutUpdate } from "./checkout-recovery.js";
import { advanceCandidate, candidateLanded, LandRefusal, type CheckoutUpdate } from "./land.js";
import type { ProjectStateManager, ProjectStateWrite } from "./project-state.js";
import { createSkipComparison } from "./skips.js";
import { noteTaskNews } from "./task-news.js";
import { sweepWorkerTemp } from "./worker-temp.js";
import {
  boardOverlap, candidatePatch, ensureTaskWorktree, finishTaskWorktree, legacyHistory, openTaskWorktree,
  targetBranch, taskDiff, taskDiffLimit, taskRef, validateFeatureIds, verifyTaskBase,
} from "./task-git.js";
import { abandonWorkerMerge, moveWorker, openWorkerMerge, WorkerCheckoutError, type WorkerMove } from "./worker-merge.js";
import { builtAbove, lineHold, passedCandidate, recordedLine, stoppedBelow, taskLines, type DependencyPlan } from "./task-lines.js";

export type TaskSignal = (tx: ProjectStateWrite, record: TaskRecord, detail: string, report?: string, readyCandidateSha?: string) => void;
export const readyToLandDetail = "Worker finished. Integration is ready to merge";
const notReviewedSummaries: Record<NotReviewedCode, string> = {
  no_coordinator: "no coordinator",
  coordinator_unavailable: "the coordinator session is unavailable",
  coordinator_interrupted: "the coordinator was interrupted",
  coordinator_failed: "the coordinator errored or could not start a turn",
  review_interrupted: "the coordinator review turn was interrupted",
  no_activity: "the coordinator stopped reporting activity",
  no_verdict: "the coordinator gave no verdict after a reminder",
};

const closedStates = new Set(["cancelled", "discarded", "landed", "failed", "landing"]);
const terminalStates = new Set(["cancelled", "discarded", "landed", "failed"]);
/** Nothing brings these back, so the work above can be moved off them. */
const goneStates = new Set(["cancelled", "discarded", "failed"]);
const cancellable = new Set(["queued", "working", "waiting", "interrupted", "reviewing"]);
const discardable = new Set(["queued", "ready", "failed", "interrupted", "cancelled"]);
const clearCandidate = {
  commit: undefined,
  boardRefSha: undefined, boardRev: undefined, frozenBindingRev: undefined,
  candidateSha: undefined, targetSha: undefined, checks: undefined, hostCheck: undefined,
  baseBehindBy: undefined, diffStat: undefined, diffFlags: undefined, changedTestFiles: undefined,
  falsification: undefined, reviewVerdict: undefined, personInstructionCount: undefined,
};
type Landable = Extract<WorkItem, { state: "ready" | "landing" }>;
type LineEntry = LineMerge["entries"][number];
type LineStop = NonNullable<MergeLineResult["stopped"]>;

const refOf = ({ workItemId, taskNumber, candidateSha }: LineEntry): TaskCandidateRef => ({ workItemId, taskNumber, candidateSha });
const stopAt = (entry: LineEntry, code: LineStop["code"], reason: string): LineStop => ({ ...refOf(entry), code, reason });
const interrupted = (entry: LineEntry) => stopAt(entry, "interrupted",
  `The server stopped while merging the line. Task #${entry.taskNumber} was not merged`);

export function isTurnActivity(event: AgentEvent) {
  return event.kind === "agent_message" || event.kind === "agent_thought" || event.kind === "tool_call" ||
    event.kind === "plan" || event.kind === "subagent";
}

export function checkSummary(check: WorkItemCheck | undefined, candidateSha: string) {
  if (check?.candidateSha !== candidateSha) return null;
  if (check.outcome === "unavailable" && !check.reportProblem) return { outcome: check.outcome };
  return {
    outcome: check.outcome, reportProblem: check.reportProblem, counts: check.counts, finishedAt: check.finishedAt,
    failureKind: "failureKind" in check ? check.failureKind : undefined,
    setupOutcome: check.setup?.outcome,
    skips: check.outcome === "partial" ? check.skips : undefined,
  };
}

/** Why a partial check needs the person. */
function uncleanReason({ counts: { passed, skipped }, skips }: Extract<WorkItemCheck, { outcome: "partial" }>) {
  const cases = (count: number) => `${count} test ${count === 1 ? "case" : "cases"}`;
  if (skips?.comparison.state === "compared") return `The new checks newly skipped or lost ${cases(skips.comparison.new)}.`;
  if (!passed) return "No test passed in the new checks.";
  return `The new checks skipped ${cases(skipped)}.${skips ? " They couldn't be compared with the target." : ""}`;
}

class MergeFirstError extends ApiError {
  constructor(readonly buildsOn: TaskCandidateRef) {
    super(409, `Merge #${buildsOn.taskNumber} first`, undefined, "merge_first");
  }

  override toResponse() {
    return Response.json({ error: this.message, code: this.code, buildsOn: this.buildsOn }, { status: this.status });
  }
}

class CandidateActionError extends ApiError {
  constructor(message: string,
    readonly code: "candidate_changed" | "checks_unavailable_confirmation_required" | "partial_checks_confirmation_required" |
      "unreviewed_confirmation_required" | "acceptance_failed_confirmation_required",
    readonly candidateSha: string | null, readonly skippedCount?: number, readonly skips?: CheckSkips) {
    super(409, message);
  }

  override toResponse() {
    return Response.json({
      error: this.message, code: this.code, candidateSha: this.candidateSha, skippedCount: this.skippedCount,
      skips: this.skips,
    }, { status: this.status });
  }
}

export function createTasks(store: Store, projectState: ProjectStateManager, sessions: SessionManager, coordinator: {
  wake: TaskSignal;
  upkeepWake: (record: TaskRecord, upkeep: BoardUpkeep) => void;
  reviewWake: (project: Project, record: TaskRecord, nudge: boolean) => string;
  reviewStartPending: (projectId: string) => boolean;
  quotaHolds: (projectId: string) => boolean;
  cancelStalledReview: (project: Project, turnId: string, sessionId: string) => void;
}, waitingMs: number,
  dataDir: string, publishBoard: (projectId: string, rev: number) => void,
  acceptance: ReturnType<typeof createAcceptancePackages>) {
  const { db, date, now } = projectState;
  const skips = createSkipComparison(db, dataDir, date);
  const { wake, reviewWake, cancelStalledReview, reviewStartPending, quotaHolds } = coordinator;
  const active = new Map<string, Promise<void>>();
  const integrations = new Map<string, { controller: AbortController; done: Promise<void> }>();
  const hostChecks = new Map<string, { controller: AbortController; done: Promise<void> }>();
  const landings = new Map<string, Promise<void>>();
  const landTurns = new Map<string, Promise<void>>();
  const lineRuns = new Set<Promise<unknown>>();
  const stopping = new Set<string>();
  const cleanups = new Set<Promise<void>>();
  const workerEventTails = new Map<string, { id: string; text: string }>();
  let stopped = false;
  const records = (id: string) => db.tasks.list(id);
  const cardFields = (item: WorkItem) => ({ workItemId: item.id, taskNumber: item.number });
  const check = (id: string, taskId: string, missingMessage = "Task not found") => {
    const task = db.tasks.get(id, taskId);
    if (!task) throw new ApiError(404, missingMessage);
    return task;
  };
  const messages = (id: string, taskId: string) => db.messages.byField(id, "$.workItemId", taskId);
  const queuedMessages = (id: string, taskId: string) => messages(id, taskId).filter(message => message.delivery === "queued");
  /** One turn takes all of them. Answers come first, and each group keeps its order. */
  const waitingMessages = (id: string, taskId: string) => {
    const queued = queuedMessages(id, taskId);
    return [...queued.filter(message => message.questionCardId), ...queued.filter(message => !message.questionCardId)];
  };
  const canDispatchFollowUp = ({ item, workerFinished, recoveryBlocked }: TaskRecord) => !recoveryBlocked &&
    (item.state === "ready" || item.state === "reviewing" || item.state === "interrupted" ||
      (item.state === "working" && workerFinished === true));
  // A parked integration diagnostic alone does not resume an interrupted worker.
  const hasFollowUp = ({ item, integrationRepairMessageId, loadInterrupted, replaying }: TaskRecord) => !loadInterrupted &&
    // A message waits until the checkout has moved, so the worker reads the work as it is now.
    !(replaying && item.state === "working") &&
    queuedMessages(item.projectId, item.id).some(message => item.state !== "interrupted" || message.id !== integrationRepairMessageId);

  function waiting(reason: WorkItemWait["reason"], detail: string, owner: WorkItemWait["owner"]): WorkItemWait {
    return { reason, detail, owner, since: date(), nextCheckAt: date(now() + waitingMs) };
  }

  function update(record: TaskRecord, patch: Partial<WorkItem>): TaskRecord {
    const item = { ...record.item, ...patch, updatedAt: date() } as WorkItem;
    if (item.candidateSha !== record.item.candidateSha || patch.state === "landing" || patch.state === "landed") {
      delete item.landRefusal;
    }
    // The result of a line's Merge stays until somebody clicks Merge again or the Task ends.
    if (patch.state && closedStates.has(patch.state)) delete item.mergeLineResult;
    // Every write recomputes the offer of a Ready Task. No other state has one.
    if (item.state !== "ready") delete item.mergeLine;
    if (item.state !== "reviewing" && "blockedBy" in item) delete item.blockedBy;
    // A Merge that is tried and refused brings a stopped review back.
    if (item.state === "reviewing" && record.review?.stopped) item.reviewStopped = true;
    else if ("reviewStopped" in item) delete item.reviewStopped;
    if (item.state !== "waiting" && "wait" in item) delete (item as Partial<typeof item>).wait;
    if (patch.lastActivityAt || record.item.state !== item.state || record.workerFinished && item.state === "working") {
      delete item.stall;
    }
    const pending = record.pendingAcceptance;
    // A click waits only while nobody has to change anything. The repair, rework and message paths name their own reason.
    let { mergeClick } = record;
    const workDone = ["landing", "reviewing", "ready"].includes(item.state) || (item.state === "working" && record.workerFinished);
    if (mergeClick && !workDone) {
      if (mergeClick.remembered) {
        item.mergeFallback ??= { code: "interrupted", reason: "The Task stopped before it could merge.", at: date() };
      }
      mergeClick = undefined;
    }
    // Clients read a click taken back as "only the checks run again", which ends when somebody has to change something.
    if (closedStates.has(item.state) || (!workDone && item.mergeFallback?.code === "taken_back")) delete item.mergeFallback;
    if (mergeClick?.remembered && item.state !== "landing") {
      item.pendingMerge = { clickedAt: mergeClick.at, afterTaskNumber: mergeClick.afterTaskNumber };
    } else {
      delete item.pendingMerge;
    }
    if (item.state !== "working") delete item.phase;
    else if (pending) item.phase = "acceptance";
    else if (record.workerFinished) item.phase = item.candidateSha ? "checking" : "integrating";
    else if (record.integrationRepairSent || record.reworkFrom) item.phase = "repairing";
    else item.phase = "worker";
    if (item.state === "working" && pending) {
      item.acceptanceActivity = pending.revision === undefined ? "candidate" : "base_revision";
    } else {
      delete item.acceptanceActivity;
    }
    // Attached packages stay private until the candidate pipeline publishes its first summary.
    if (record.acceptance && (item.acceptance || record.integrationAttempt)) {
      item.acceptance = acceptanceSummary({ ...record, item }, acceptance.version(item.projectId, {
        ...record.acceptance, version: record.pendingAcceptance?.revision ?? record.acceptance.version,
      }));
    }
    return { ...record, mergeClick, item };
  }

  /** Ends a remembered Merge click. The Task then needs a new one, and shows why. */
  function endClick(record: TaskRecord, code: MergeFallback["code"], reason: string): TaskRecord {
    if (!record.mergeClick?.remembered) return record;
    return update({ ...record, mergeClick: undefined }, { mergeFallback: { code, reason, at: date() } });
  }

  /** Why the person has to look at a Ready candidate themselves before it merges, although they clicked on an earlier one. */
  function clickBlocker(record: TaskRecord): Pick<MergeFallback, "code" | "reason"> | undefined {
    const { item, mergeClick } = record;
    const { checks, reviewVerdict } = item;
    if (item.tipSha !== mergeClick?.tipSha) {
      return { code: "worker_changed", reason: "The worker's commit is no longer the one you clicked on." };
    }
    if (acceptanceFailed(record)) return { code: "acceptance_failed", reason: "The new candidate did not pass acceptance." };
    if (!isCleanCheck(checks)) {
      return { code: "checks_incomplete", reason: checks?.outcome === "partial" ? uncleanReason(checks)
        : "There are no check results for the new candidate." };
    }
    if (reviewVerdict?.outcome !== "approved") {
      return { code: "not_approved", reason: reviewVerdict?.outcome === "concern"
        ? "The review of the new candidate raised a concern." : "Nobody reviewed the new candidate." };
    }
  }

  function settleClick(record: TaskRecord) {
    const blocker = record.mergeClick?.remembered && clickBlocker(record);
    return blocker ? endClick(record, blocker.code, blocker.reason) : record;
  }

  /** The click that merges before this one on the same branch, if any. */
  function clickAhead({ item, mergeClick }: TaskRecord) {
    if (!mergeClick) return;
    return records(item.projectId).filter(other => other.item.targetBranch === item.targetBranch &&
      other.mergeClick && other.mergeClick.order < mergeClick.order)
      .sort((a, b) => a.mergeClick!.order - b.mergeClick!.order)[0]?.item;
  }

  function lines(projectId: string, tasks = records(projectId)) {
    const decisions = new Set(db.pendingDecisionCards(projectId).map(({ card }) => card.workItemId));
    return taskLines(tasks, record => {
      const id = record.item.id;
      return decisions.has(id) || stopping.has(id) || hostChecks.has(id) || !!queuedMessages(projectId, id).length;
    });
  }

  function dependencyWait(plan: DependencyPlan): WorkItemWait | undefined {
    const hold = plan.wait;
    if (!hold) return;
    const owner = hold.blocker ? { kind: "coordinator" as const } :
      hold.dependency.code === "project_full" ? { kind: "server" as const } :
      { kind: "work_item" as const, workItemId: hold.dependency.workItemId };
    return { ...waiting("dependency", hold.detail, owner), ...hold };
  }

  function refreshDependency(tx: ProjectStateWrite, record: TaskRecord, wait: WorkItemWait) {
    const { item } = record;
    if (item.state !== "waiting" || item.wait.reason !== "dependency" ||
        (item.wait.detail === wait.detail && item.wait.dependency?.code === wait.dependency?.code &&
          item.wait.dependency?.workItemId === wait.dependency?.workItemId)) return;
    clearStalls(tx, item);
    tx.task(update(record, { wait }));
    if (wait.blocker) wake(tx, record, wait.detail);
  }

  function refreshDependents(tx: ProjectStateWrite, prerequisite: WorkItem) {
    for (const record of records(prerequisite.projectId)) {
      const { item } = record;
      if (item.buildsOn || item.state !== "waiting" || item.wait.reason !== "dependency" || !item.dependsOn.includes(prerequisite.id)) continue;
      const wait = dependencyWait(lines(item.projectId).plan(item.targetBranch, item.dependsOn));
      if (wait) refreshDependency(tx, record, wait);
    }
  }

  function changedBelow(item: WorkItem) {
    const { below, changed } = recordedLine(item, id => db.tasks.get(item.projectId, id));
    if (changed) return changed;
    // An in-flight Merge of the exact commit can finish or be refused without changing any proof.
    const dirty = below.reverse().find(lower => lower.item.state !== "landing" &&
      (!passedCandidate(lower) || queuedMessages(item.projectId, lower.item.id).length));
    return dirty && cardFields(dirty.item);
  }

  function pauseOnBase(tx: ProjectStateWrite, record: TaskRecord, wait: WorkItemWait) {
    const { item, review } = record;
    // A turn that has already taken its messages finishes and commits privately, including after a restart.
    if (record.activeDelivery || record.pendingFinish || record.unfinished || item.state === "interrupted" ||
        (item.state === "waiting" && item.wait.reason !== "dependency")) return record;
    if (item.state === "waiting" && item.wait.detail === wait.detail) return record;
    clearStalls(tx, item);
    // Preserve only completed Ready evidence for a possible withdrawal. No running gate or
    // review can resume with the old attempt, even if the message goes away before it finishes.
    const keep = record.readyAt && item.reviewVerdict;
    const paused = update({
      ...record, review: undefined, pendingReady: undefined, pendingAcceptance: undefined,
      ...(!keep && { acceptanceResult: undefined, acceptanceRebuild: undefined, readyAt: undefined }),
    }, {
      ...(!keep && clearCandidate), state: "waiting", wait, detail: wait.detail, hostCheckRunning: undefined,
    });
    tx.task(paused);
    integrations.get(item.id)?.controller.abort();
    hostChecks.get(item.id)?.controller.abort();
    if (review?.sessionId && tx.project.turn?.id === review.turnId) {
      const project = store.getProject(item.projectId);
      if (project) cancelStalledReview(project, review.turnId, review.sessionId);
    }
    return paused;
  }

  function changedWait(changed: ReturnType<typeof cardFields>): WorkItemWait {
    const detail = `Task #${changed.taskNumber} changed. Waiting for a rebuild on the updated work.`;
    return { ...waiting("dependency", detail, { kind: "work_item", workItemId: changed.workItemId }),
      dependency: { code: "changed", ...changed } };
  }

  const ended = (state: string) => state === "failed" ? "failed" : `was ${state}`;

  /** Why a Task above a changed one waits: for the rebuild, or for the coordinator if nothing will rebuild below. */
  function baseWait(item: WorkItem, changed: ReturnType<typeof cardFields>): WorkItemWait {
    const below = stoppedBelow(item, id => db.tasks.get(item.projectId, id));
    if (!below) return changedWait(changed);
    const detail = `Task #${below.item.number} below ${ended(below.state)}. This Task keeps its work`;
    return { ...waiting("dependency", detail, { kind: "coordinator" }),
      dependency: { code: "blocked", ...cardFields(below.item) },
      blocker: { ...cardFields(below.item), state: below.state } };
  }

  /** Tasks that have not started and wait for one of these, directly or through another such Task. */
  function waitingOn(projectId: string, below: TaskRecord[]) {
    const ids = new Set(below.map(record => record.item.id));
    // Dependencies always point to earlier Tasks.
    return records(projectId).filter(({ item }) => {
      if (item.baseSha || terminalStates.has(item.state) || !item.dependsOn.some(id => ids.has(id))) return false;
      ids.add(item.id);
      return true;
    });
  }

  /** Those above an ended Task keep their work. One update covers the whole line. A turn that runs there finishes first. */
  function strandAbove(tx: ProjectStateWrite, item: WorkItem) {
    const above = builtAbove(records(item.projectId), item);
    // A paused repair can already have blocked the whole line. Ending it now makes a move possible.
    if (!above.length) return;
    for (const record of above) pauseOnBase(tx, record, baseWait(record.item, cardFields(item)));
    const numbers = (list: TaskRecord[]) => list.map(record => `#${record.item.number}`).join(", ");
    const direct = above.filter(record => record.item.buildsOn?.workItemId === item.id);
    const running = above.filter(record => record.activeDelivery);
    const unstarted = waitingOn(item.projectId, above);
    const waits = [...above.filter(record => !record.activeDelivery), ...unstarted];
    const state = !running.length ? `Tasks built on it (${numbers(above)}) keep their work and wait. ` +
      (unstarted.length ? `Not started, and waiting for them: ${numbers(unstarted)}. ` : "") :
      `Tasks built on it keep their work. Still running to the end of its turn: ${numbers(running)}. ` +
      (waits.length ? `Waiting: ${numbers(waits)}. ` : "");
    wake(tx, direct[0], `Task #${item.number} below ${ended(item.state)}. ${state}` +
      `For ${numbers(direct)}, either move its own work to the branch with move_task_to_branch, or give it up with cancel_task. ` +
      "Tasks further up follow the ones below them.");
  }

  function pauseAbove(tx: ProjectStateWrite, item: WorkItem) {
    const wait = changedWait(cardFields(item));
    for (const record of builtAbove(records(item.projectId), item)) pauseOnBase(tx, record, wait);
  }

  /** Reserve a replacement pin, but keep baseSha and tipSha together until Git has moved the checkout. */
  function replay(tx: ProjectStateWrite, record: TaskRecord, buildsOn?: TaskCandidateRef) {
    const { item, approval, integrationRepairMessageId } = record;
    // A queued diagnostic for the old candidate cannot be applied to the new one. An undelivered
    // conflict merge stays recorded until the integration has taken it out of the checkout.
    const diagnostic = integrationRepairMessageId && db.messages.get(item.projectId, integrationRepairMessageId);
    if (diagnostic && diagnostic.delivery === "queued") tx.delivery({ ...diagnostic, delivery: "cancelled" });
    const next = update({
      ...record, replaying: true, workerFinished: true, readyAt: undefined, review: undefined, pendingReady: undefined,
      approval: buildsOn ? approval : undefined, reworkFrom: undefined, reworkAcceptance: undefined,
      acceptanceResult: undefined, pendingAcceptance: undefined, acceptanceRebuild: undefined,
      integrationRepairMessageId: undefined, integrationRepairSent: undefined, integrationBlocked: undefined,
    }, {
      ...clearCandidate, state: "working", buildsOn, tipSha: item.tipSha ?? item.baseSha,
      mergeFirst: buildsOn && check(item.projectId, buildsOn.workItemId).item.state !== "landed" ? buildsOn.taskNumber : undefined,
      detail: buildsOn ? `Rebuilding on the updated Task #${buildsOn.taskNumber}` : "Rebuilding on the target branch",
      attemptReason: "base",
    });
    tx.task(next);
    return next;
  }

  function replacementBase(item: WorkItem) {
    const pin = item.buildsOn!;
    const lower = db.tasks.get(item.projectId, pin.workItemId)?.item;
    if (!lower?.candidateSha || lower.candidateSha === pin.candidateSha || lower.targetBranch !== item.targetBranch) return;
    if (lower.state === "landed") return { ...cardFields(lower), candidateSha: lower.candidateSha };
    const plan = lines(item.projectId).plan(item.targetBranch, [lower.id], item.id);
    if (!plan.wait) return plan.buildsOn;
  }

  /** Always complete an already journalled checkout update, even if another change arrived while Git ran. */
  function movedWorker(record: TaskRecord, { baseSha, tipSha, unchanged }: WorkerMove) {
    const { item, approval, commitMessageEdit } = record;
    const queued = !record.started || queuedMessages(item.projectId, item.id).length > 0;
    const moved = update({
      ...record, workerMove: undefined, replaying: undefined, workerFinished: !queued,
      approval: unchanged && approval && approval.tipSha === item.tipSha ? { ...approval, tipSha } : undefined,
      commitMessageEdit: commitMessageEdit?.tipSha === item.tipSha && commitMessageEdit ? { ...commitMessageEdit, tipSha } : undefined,
    }, {
      baseSha, tipSha, ...(queued && item.state === "working" && { state: "queued", detail: undefined }),
    });
    projectState.write(item.projectId, tx => tx.task(moved));
    return moved;
  }

  /** An interrupted turn is finished on the checkout it started on. The result moves afterwards. */
  const keepsItsBase = ({ item, unfinished }: TaskRecord) => unfinished || item.state === "interrupted";

  /** Whether a worker turn has to wait until the Task has moved. */
  const heldByBase = (record: TaskRecord) => !keepsItsBase(record) && !!changedBelow(record.item);

  /** Keep the checkout and the pin. Never turn a previously dispatched Task back into a new dependency selection. */
  function checkBase(stale: TaskRecord) {
    let record = check(stale.item.projectId, stale.item.id);
    const { item } = record;
    if (!item.buildsOn || closedStates.has(item.state) || keepsItsBase(record) || record.pendingFinish ||
        (item.state === "waiting" && item.wait.reason !== "dependency")) return record;
    const changed = changedBelow(item);
    if (changed) {
      const wait = baseWait(item, changed);
      // Every write counts as a new revision, so write only what changes.
      if (!record.activeDelivery && !(item.state === "waiting" && item.wait.detail === wait.detail)) {
        record = projectState.write(item.projectId, tx => pauseOnBase(tx, record, wait));
      }
      if (integrations.has(item.id) || active.has(item.id) || record.workerMove || record.recoveryBlocked) return record;
      const replacement = replacementBase(item);
      if (replacement) return projectState.write(item.projectId, tx => replay(tx, record, replacement));
      return record;
    }
    if (item.state === "waiting") {
      // A queued message can be withdrawn. Only the identical underlying commits reach this path.
      const state = record.readyAt && item.reviewVerdict ? "ready" : record.workerFinished ? "working" : "queued";
      record = update(record, { state, detail: undefined });
      projectState.write(item.projectId, tx => tx.task(record));
    }
    return record;
  }

  async function prepare(project: Project, request: CreateWorkItemRequest, original = request) {
    sessions.agents.worker(db.project(project.id).settings, request, true);
    sessions.providerFingerprint(request.profileId, db.providerKey);
    const [branch, { overlaps, featureIds: boardFeatureIds }] = await Promise.all([targetBranch(project), boardOverlap(project)]);
    const featureIds = validateFeatureIds(request.featureIds, boardFeatureIds);
    const id = project.id;
    const dependsOn = [...new Set(request.dependsOn)];
    for (const dependency of dependsOn) check(id, dependency);
    const branchTip = request.acceptancePackageId && await dispatchBase(project, branch);
    const attachment = (plan: DependencyPlan) => {
      const baseSha = plan.buildsOn?.candidateSha ?? branchTip;
      const attached = request.acceptancePackageId && baseSha ? acceptance.attach(id, request.acceptancePackageId, baseSha) : undefined;
      acceptance.guard(id, attached, [original.title, original.brief, request.title, request.brief,
        request.profileId, ...(request.model ? [request.model] : []), ...(request.featureIds ?? []), ...(request.dependsOn ?? [])]);
      return attached;
    };
    attachment(lines(id).plan(branch, dependsOn));
    return (tx: ProjectStateWrite, chainId: string, relatedChainIds?: string[], confirmationId?: string): WorkItem => {
      sessions.agents.worker(tx.project.settings, request, true);
      const others = records(id);
      const overlapping = others.filter(({ item }) =>
        !closedStates.has(item.state) && overlaps(featureIds, item.featureIds));
      const taskId = randomUUID();
      const plan = lines(id, others).plan(branch, dependsOn);
      const wait = dependencyWait(plan);
      const base = {
        id: taskId, projectId: id, number: (others.at(-1)?.item.number ?? 0) + 1,
        title: request.title, brief: request.brief, profileId: request.profileId, model: request.model, branch: `ygg/${taskId}`,
        targetBranch: branch, featureIds, dependsOn, overlappingWorkItemIds: overlapping.map(({ item }) => item.id),
        createdAt: date(), updatedAt: date(),
      };
      const item: WorkItem = wait ? { ...base, state: "waiting", wait } : { ...base, state: "queued" };
      const turn = confirmationId ? undefined : tx.project.turn;
      const record = update({ item, chainId, relatedChainIds, acceptance: attachment(plan),
        createdByTurnId: turn?.id,
        creationMessageId: confirmationId ?? turn?.conversationMessageId ?? turn?.carried?.messageIds[0],
      }, {});
      tx.task(record);
      // A Task can attach the previous frozen version while its revision is checking.
      if (record.acceptance) clearProjectCheck(tx, record.acceptance.packageId);
      if (wait?.blocker) wake(tx, record, wait.detail);
      for (const other of overlapping) {
        tx.task(update(other, { overlappingWorkItemIds: [...other.item.overlappingWorkItemIds, taskId] }));
      }
      tx.card({ kind: "task_created", ...cardFields(item), title: item.title, overlappingWorkItemIds: item.overlappingWorkItemIds });
      return record.item;
    };
  }

  function acceptsMessages(record: TaskRecord, source?: WorkItemMessage["source"], routed = false) {
    const code = routed && source === "user" ? "task_unavailable" : undefined;
    requireNoHostCheck(record.item.id, code);
    if (record.recoveryBlocked) throw new ApiError(409, "Repair the Task worktree and restart the server before continuing", undefined, code);
    if (closedStates.has(record.item.state) || stopping.has(record.item.id)) {
      if (source === "coordinator") {
        const state = stopping.has(record.item.id) ? "stopping" : record.item.state;
        throw new ApiError(409, `Task #${record.item.number} is ${state} and cannot accept messages`);
      }
      throw new ApiError(409, "Task cannot accept messages in its current state", undefined, code);
    }
  }

  function queue(tx: ProjectStateWrite, record: TaskRecord, text: string, source: WorkItemMessage["source"], opts: {
    conversationMessageId?: string; questionCardId?: string; route?: boolean;
  } = {}) {
    const { item } = record;
    acceptsMessages(record, source, opts.route);
    guardWorkerText(record, text);
    const target = beforeMessage(record);
    if (target !== record) tx.task(target);
    const message: WorkItemMessage = {
      id: randomUUID(), workItemId: item.id, text, source, delivery: "queued", createdAt: date(),
      conversationMessageId: opts.conversationMessageId, questionCardId: opts.questionCardId,
    };
    tx.delivery(message);
    // Nobody else starts a stopped Task again, so the coordinator has to hear of it.
    if (source === "user" && item.state === "interrupted") noteTaskNews(tx.project, item.id, "continued");
    pauseAbove(tx, item);
    if (opts.route && opts.conversationMessageId) {
      tx.card({
        kind: "task_routed", ...cardFields(item), messageId: opts.conversationMessageId,
        workItemMessageId: message.id, delivery: "queued", source,
      });
    }
    return message;
  }

  /** A message changes what the person agreed to merge, and outdates the reason an earlier click ended. */
  function beforeMessage(record: TaskRecord) {
    if (record.loadInterrupted) record = { ...record, loadInterrupted: undefined };
    const target = endClick(supersedeReview(record), "new_message", "The Task got a new message after you clicked Merge.");
    const { state, mergeFallback } = record.item;
    return mergeFallback && (state === "ready" || mergeFallback.code === "taken_back") ? update(target, { mergeFallback: undefined }) : target;
  }

  function guardWorkerText(record: TaskRecord, text: string) {
    acceptance.guard(record.item.projectId, record.acceptance, [text],
      record.acceptanceResult?.report.tests.map(({ test }) => test));
  }

  function supersedeReview(record: TaskRecord) {
    if (record.item.state !== "reviewing") return record;
    // Void the exact candidate in the same transaction as the incoming message,
    // even when the worker has to wait for an available slot.
    return update({ ...record, review: undefined, workerFinished: true, integrationReport: undefined,
      acceptanceResult: undefined, acceptanceRebuild: undefined }, {
      ...clearCandidate, state: "working", detail: "A follow-up superseded candidate review",
    });
  }

  function queuedRoute(id: string, taskId: string, routeId: string) {
    const route = db.entries.get(id, routeId);
    if (route?.kind !== "card" || route.card.kind !== "task_routed" || route.card.workItemId !== taskId) {
      throw new ApiError(404, "Route not found on this Task");
    }
    const message = db.messages.get(id, route.card.workItemMessageId);
    if (!message || message.workItemId !== taskId || message.delivery !== "queued") {
      throw new ApiError(409, "Only queued routes can be reassigned");
    }
    return { route: { ...route, card: route.card }, message };
  }

  function reassign(project: Project, route: ReassignWorkItemResponse, message: WorkItemMessage, targetId: string) {
    const { id } = project;
    const { card } = route;
    const taskId = card.workItemId;
    const target = check(id, targetId);
    acceptsMessages(target);
    guardWorkerText(target, message.text);
    if (taskId === targetId) return { ...route, card };
    const updated = projectState.write(id, tx => {
      tx.task(check(id, taskId));
      const revised = beforeMessage(target);
      if (revised !== target) tx.task(revised);
      tx.delivery({ ...message, workItemId: targetId });
      if (message.source === "user" && target.item.state === "interrupted") noteTaskNews(tx.project, targetId, "continued");
      pauseAbove(tx, target.item);
      return tx.entry({ ...route, card: { ...card, ...cardFields(target.item), previousWorkItemId: taskId } });
    });
    pump(project);
    return updated;
  }

  function settleQuestions(tx: ProjectStateWrite, item: WorkItem) {
    for (const entry of projectState.cards(item.projectId, item.id)) {
      if (entry.card.kind === "question" && !entry.card.resolution) {
        tx.entry({ ...entry, card: { ...entry.card, resolution: { status: "cancelled", resolvedAt: date() } } });
      }
    }
  }

  /** Maps temp-dir owner ids (worker session or integration attempt) to the Task records they belong to. */
  function tempOwners() {
    const byOwner = new Map<string, TaskRecord[]>();
    const byWorktree = new Map<string, TaskRecord[]>();
    const add = (map: Map<string, TaskRecord[]>, key: string | undefined, record: TaskRecord) => {
      if (key) map.set(key, [...map.get(key) ?? [], record]);
    };
    for (const { id } of store.listProjects()) {
      for (const record of records(id)) {
        add(byOwner, record.item.sessionId, record);
        add(byOwner, record.integrationId, record);
        if (record.item.worktreeId) add(byWorktree, `${id}\0${record.item.worktreeId}`, record);
      }
    }
    return (owner: string) => {
      const session = store.getSession(owner);
      const projectId = session && (store.getProject(session.projectId)?.id ?? session.projectId);
      const tasks = new Set([...byOwner.get(owner) ?? [],
        ...session?.worktreeId ? byWorktree.get(`${projectId}\0${session.worktreeId}`) ?? [] : []]);
      return { recorded: Boolean(session) || tasks.size > 0, tasks: [...tasks] };
    };
  }

  /**
   * Removes worker temp directories this server created that no live session uses and that map to no
   * non-terminal Task. A server-wide sweep also reclaims orphans from other data directories.
   * With a Task id, only that Task's directories are considered.
   */
  async function sweepTemp(taskId?: string) {
    const owners = tempOwners();
    return sweepWorkerTemp(dataDir, {
      reclaimOrphans: !taskId,
      recorded: owner => owners(owner).recorded,
      removable: owner => {
        const { tasks } = owners(owner);
        return (!taskId || tasks.some(({ item }) => item.id === taskId)) &&
          tasks.every(({ item }) => terminalStates.has(item.state));
      },
    }).catch(error => {
      console.error("Could not clean up worker temp directories", error);
      return [];
    });
  }

  async function closeWorker(item: WorkItem) {
    if (item.sessionId && store.getSession(item.sessionId)) {
      await sessions.close(item.sessionId).catch(() => console.error(`Could not close worker session for Task ${item.id}`));
    }
  }

  async function fail(record: TaskRecord, detail: string) {
    projectState.write(record.item.projectId, tx => {
      clearStalls(tx, record.item);
      const failed = update({ ...record, activeDelivery: undefined, pendingFinish: undefined }, { state: "failed", detail });
      tx.task(failed);
      db.outcomes.append(failed, date(), "failed", "worker_error");
      tx.card({ kind: "task_failed", ...cardFields(record.item), detail });
      for (const message of messages(record.item.projectId, record.item.id)) {
        if (message.delivery === "queued") tx.delivery({ ...message, delivery: "failed" });
      }
      settleQuestions(tx, record.item);
      wake(tx, record, "Worker failed. See the Task failure card for details", detail);
      refreshDependents(tx, failed.item);
      strandAbove(tx, failed.item);
    });
    await closeWorker(record.item);
    await sweepTemp(record.item.id);
  }

  function clearStalls(tx: ProjectStateWrite, item: WorkItem) {
    for (const entry of projectState.cards(item.projectId, item.id)) {
      if (entry.card.kind === "task_stalled" && !entry.card.clearedAt) {
        tx.entry({ ...entry, card: { ...entry.card, clearedAt: date() } });
      }
    }
  }

  function dispatchBase(project: Project, branch: string) {
    return gitLine(project.path, "rev-parse", "--verify", `refs/heads/${branch}^{commit}`)
      .catch(() => { throw new ApiError(409, "The target branch has no commit to dispatch from"); });
  }

  /** What the worker's next turn says, or undefined if nothing waits for it. */
  function turnText({ item, started, acceptance, integrationRepairMessageId }: TaskRecord, waiting: WorkItemMessage[]) {
    if (started && waiting.length < 2) return waiting[0]?.text;
    const list = waiting.map((message, index) => {
      // The worker's own words could name a hidden package, which must never fail the whole delivery.
      const question = !acceptance && message.questionCardId && db.entries.get(item.projectId, message.questionCardId);
      const asked = question && question.kind === "card" && question.card.kind === "question" ? question.card.text : undefined;
      const sender = message.id === integrationRepairMessageId ? "from the server" :
        message.source === "coordinator" ? "from the coordinator" :
        message.questionCardId ? `the person's answer to your question${asked ? ` ${JSON.stringify(asked)}` : ""}` : "from the person";
      return `Message ${index + 1}, ${sender}, sent ${message.createdAt}:\n${message.text}`;
    }).join("\n\n");
    if (started) {
      return `${waiting.length} messages are waiting for this Task. Act on all of them in this turn. ` +
        `Where two differ, follow the one sent later.\n\n${list}`;
    }
    const brief = `Task #${item.number}: ${item.title}\n\n${item.brief}\n\nWork only in the Task worktree. Use get_board to read the Board and ask_question for decisions from the person. Add nothing a person can click that leads nowhere: what the brief doesn't ask for is left out or says it isn't there yet. Leave your changes unstaged and do not run git add, commit, or push, even if repository instructions ask you to: Git metadata is read-only, and the server stages and commits your changes at turn end. ${commitGuidance}`;
    if (!list) return brief;
    return `${brief}\n\nThe Task got these messages after the brief above was written. They override the brief wherever they differ, ` +
      `and a later message overrides an earlier one. Build the changed version from the start.\n\n${list}`;
  }

  async function dispatch(project: Project, taskId: string) {
    const id = project.id;
    const current = () => check(id, taskId);
    let record = current();
    const allowed = () => !stopped && !stopping.has(taskId) && !closedStates.has(current().item.state);
    const followUp = canDispatchFollowUp(record);
    if (followUp && !hasFollowUp(record)) return;
    async function finish() {
      if (current().item.state === "waiting") return;

      const evidence = await finishTaskWorktree(project, current().item, current().conflictRepair);
      if (!allowed()) return;
      projectState.write(id, tx => {
        const latest = current();
        const hasQueued = queuedMessages(id, taskId).length > 0;
        const { reworkFrom } = latest;
        // A repair can finish a move to the pinned candidate. With no pin the destination is
        // the branch, even if the repair just committed a former prerequisite as the new base.
        const replaying = evidence.baseSha === latest.item.buildsOn?.candidateSha ? undefined : latest.replaying;
        if (!hasQueued && !replaying && reworkFrom?.tipSha === evidence.tipSha && !changedBelow(latest.item)) {
          scheduleReady(tx, update({
            ...latest, workerFinished: true, pendingFinish: undefined, conflictRepair: undefined,
            acceptanceResult: latest.reworkAcceptance?.result, acceptanceRebuild: latest.reworkAcceptance?.rebuild,
          }, {
            ...reworkFrom, reworkCount: latest.item.reworkCount,
          }),
            concern(latest), true);
          return;
        }
        const item = tx.task(update({
          ...latest, replaying, pendingFinish: undefined, conflictRepair: undefined, workerFinished: !hasQueued, integrationReport: latest.pendingFinish?.report,
          commitMessageEdit: latest.commitMessageEdit?.tipSha === evidence.tipSha ? latest.commitMessageEdit : undefined,
        }, {
          ...clearCandidate, ...evidence, state: hasQueued ? "queued" : "working",
          detail: hasQueued ? undefined : "Worker finished. Integration and checks are pending",
        }));
        clearStalls(tx, item);
        if (!hasQueued) {
          tx.card({ kind: "task_worker_finished", ...cardFields(item), ...evidence });
        }
      });
    }

    try {
      sessions.agents.worker(db.project(id).settings, record.item, true);
      if (!record.item.baseSha) {
        // Re-read after the queue selected this worker. Reserve the unmerged slot in the
        // same synchronous turn as the check, before checkout or another dispatch can run.
        const plan = lines(id).plan(record.item.targetBranch, record.item.dependsOn);
        const wait = dependencyWait(plan);
        if (wait) {
          projectState.write(id, tx => {
            tx.task(update(record, { state: "waiting", wait }));
            if (wait.blocker) wake(tx, record, wait.detail);
          });
          return;
        }
        const { buildsOn } = plan;
        const baseSha = buildsOn?.candidateSha ?? await dispatchBase(project, record.item.targetBranch);
        if (!allowed()) return;
        if (record.acceptance && record.acceptance.baseSha !== baseSha) {
          throw new ApiError(409, buildsOn ? "The prerequisite candidate changed before dispatch. Create a Task for the new base" :
            "The target branch moved before dispatch. Create a Task for the new base");
        }
        record = update(current(), { baseSha, buildsOn, mergeFirst: buildsOn?.taskNumber, ...(!followUp && { state: "working", lastActivityAt: date() }) });
        projectState.write(id, tx => tx.task(record));
      }
      const tree = await ensureTaskWorktree(project, record.item);
      await verifyTaskBase(project, current().item);
      if (!allowed()) return;
      record = current();
      if (heldByBase(record) && !record.pendingFinish) return;
      if (followUp && !hasFollowUp(record)) return;
      if (!followUp || record.item.worktreeId !== tree.id) {
        record = update(record, { worktreeId: tree.id, ...(!followUp && { state: "working", lastActivityAt: date(), detail: undefined }) });
        projectState.write(id, tx => tx.task(record));
      }
      if (record.pendingFinish) {
        await finish();
        return;
      }
      sessions.agents.worker(db.project(id).settings, record.item, true);
      let session = record.item.sessionId ? store.getSession(record.item.sessionId) : undefined;
      if (!session) {
        const title = `#${record.item.number} ${record.item.title}`;
        guardWorkerText(record, title);
        session = await sessions.createManaged({
          projectId: id, profileId: record.item.profileId, cwd: tree.path, title,
        }, {
          role: "task-worker", model: record.item.model, worktreeId: tree.id,
          onCreated(created) {
            if (!allowed()) throw new ApiError(409, "Task stopped before worker startup");
            projectState.write(id, tx => tx.task(update(current(), { sessionId: created.id })));
          },
        });
      } else if (!sessions.connected(session.id) || session.status === "error" || session.status === "idle") {
        session = await sessions.resume(session.id, tree.path);
      }
      if (!allowed()) return;
      const sessionId = session.id;
      record = current();
      if (followUp && !hasFollowUp(record)) return;
      if (session.status !== "idle") {
        if (!followUp && record.item.state !== "waiting") projectState.write(id, tx => tx.task(update(record, { state: "queued" })));
        return;
      }
      const waiting = waitingMessages(id, taskId);
      const prompt = turnText(record, waiting);
      if (!prompt) {
        projectState.write(id, tx => tx.task(update(current(), { state: "interrupted", detail: "Send a message to continue the interrupted worker turn" })));
        return;
      }
      if (record.conflictRepair) {
        await openWorkerMerge(project, record.item, record.conflictRepair, () => {
          if (!allowed()) throw new ApiError(409, "Task stopped before delivery");
          projectState.write(id, tx => tx.task({ ...current(), conflictRepair: { ...record.conflictRepair!, started: true } }));
        });
        if (!allowed()) return;
      }
      const result = await sessions.promptAndWait(sessionId, prompt, () => {
        if (!allowed()) throw new ApiError(409, "Task stopped before delivery");
        sessions.agents.worker(db.project(id).settings, current().item, true);
        // Reassignment or a new message can race startup. Change the candidate only after revalidating the delivery.
        const latest = current();
        const queued = waitingMessages(id, taskId);
        if (heldByBase(latest) || queued.length !== waiting.length || queued.some((message, index) => message.id !== waiting[index].id) ||
            (followUp && !hasFollowUp(latest))) {
          throw new ApiError(409, "Queued delivery changed");
        }
        guardWorkerText(latest, prompt);
        return projectState.stage(id, tx => {
          clearStalls(tx, latest.item);
          const integrationRepairSent = queued.some(message => message.id !== latest.integrationRepairMessageId)
            ? false : latest.integrationRepairSent;
          // The server's repair message keeps the reason its failure gave.
          const own = queued.filter(message => message.id !== latest.integrationRepairMessageId);
          // A message the coordinator passes on from the person names their message. Its review findings don't.
          const findings = latest.reworkFrom && own.every(message => message.source === "coordinator" && !message.conversationMessageId);
          tx.task(update({
            ...latest, workerFinished: false, readyAt: undefined, pendingReady: undefined,
            pendingAcceptance: undefined, acceptanceResult: undefined, acceptanceRebuild: undefined,
            integrationRepairSent, started: true, activeDelivery: queued[0]?.id ?? taskId, unfinished: undefined,
            integrationBlocked: undefined, approval: undefined, workerCommitMessage: undefined, wasReady: undefined,
          }, {
            ...clearCandidate, mergeLineResult: undefined, state: "working", lastActivityAt: date(), detail: undefined,
            // The first turn sets it, and the first one after Ready anew, so that waiting doesn't count as work.
            // A Task saved before this field existed has already started, and gets none until it was Ready.
            ...((!latest.started || latest.wasReady || latest.readyAt) && { workStartedAt: date() }),
            ...(latest.started && own.length && { attemptReason: findings ? "review" : "message" }),
          }));
          if (latest.integrationBlocked) refreshDependents(tx, latest.item);
          for (const message of queued) tx.delivery({ ...message, delivery: "delivered" });
        }).publish;
      });
      if (!allowed()) return;
      if (result.stopReason !== "end_turn") {
        await fail(current(), result.error ?? `Worker turn ended with ${result.stopReason}`);
        return;
      }
      record = { ...current(), activeDelivery: undefined, pendingFinish: { report: result.finalMessage.slice(0, 2000) } };
      projectState.write(id, tx => tx.task(record));
      await finish();
    } catch (error) {
      if (!allowed()) return;
      if (error instanceof ApiError && ["Queued delivery changed", "Session is not ready for a prompt"].includes(error.message)) {
        // A Task that was paused meanwhile keeps waiting.
        if (!followUp && current().item.state !== "waiting") projectState.write(id, tx => tx.task(update(current(), { state: "queued" })));
        return;
      }
      if (error instanceof ApiError && error.code === "conversation_load_failed") {
        // A terminal failure would close the session and discard the very state needed to retry.
        projectState.write(id, tx => tx.task(update({ ...current(), loadInterrupted: true }, {
          state: "interrupted", detail: `Could not load the worker conversation. ${error.message} Continue to retry.`,
        })));
        return;
      }
      if (error instanceof WorkerCheckoutError) {
        projectState.write(id, tx => {
          const parked = update({ ...current(), recoveryBlocked: true }, { state: "interrupted", detail: error.message });
          tx.task(parked);
          wake(tx, parked, "The Task worktree needs attention", error.message);
        });
        return;
      }
      if (followUp && canDispatchFollowUp(current()) && !hasFollowUp(current())) return;
      await fail(current(), error instanceof ApiError || error instanceof WorktreeError ? error.message : "Could not start or commit the worker worktree");
    }
  }

  async function cleanupIntegration(project: Project, attempt: string | undefined) {
    if (attempt) await removeIntegration(project, attempt);
  }

  async function behindBy(project: Project, targetSha: string, head: string) {
    if (targetSha !== head) {
      const count = Number(await gitLine(project.path, "rev-list", "--count", `${targetSha}..${head}`));
      if (count > 0) return count;
    }
  }

  function postBehind(tx: ProjectStateWrite, item: WorkItem, targetSha: string, commitsBehind: number) {
    tx.card({ kind: "task_base_behind", ...cardFields(item), targetBranch: item.targetBranch, targetSha, commitsBehind });
  }

  function startIntegration(project: Project, taskId: string) {
    const { id } = project;
    const controller = new AbortController();
    const { signal } = controller;
    const attempt = randomUUID();
    const current = () => check(id, taskId);
    const allowed = () => !stopped && !signal.aborted && current().workerFinished && current().item.state === "working" &&
      !changedBelow(current().item);

    function integrationFailed(caughtBy: TaskOutcomeCaughtBy, detail: string, evidence?: Partial<WorkItem>,
      canRepair = true, failure?: TaskFailure, conflict?: { targetSha: string; prompt: string }) {
      const { targetBranch } = current().item;
      const record = caughtBy === "merge_conflict" || caughtBy === "conflict_markers"
        ? endClick(current(), "conflict", `The Task conflicts with the newer ${targetBranch}.`)
        : endClick(current(), "checks_failed", `The Task did not pass its checks on the newer ${targetBranch}.`);
      const conflictPrompt = conflict?.prompt;
      const repairText = conflictPrompt ??
        `Integration of your committed work failed. Fix the issue in your worker worktree.\n\n${detail}`;
      if (canRepair) {
        try {
          guardWorkerText(record, repairText);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          canRepair = false;
        }
      }
      const messageId = canRepair ? randomUUID() : undefined;
      const paused = !canRepair || record.integrationRepairSent;
      if (failure?.kind === "merge_conflict" && paused) failure = { ...failure, repair: "paused" };
      const checks = evidence?.checks;
      projectState.write(id, tx => {
        tx.card({ kind: "task_failed", ...cardFields(record.item), detail, ...(failure && { failure }), ...(checks && { checks }) });
        if (messageId) tx.delivery({
          id: messageId, workItemId: taskId, source: "coordinator", delivery: "queued", createdAt: date(),
          text: repairText,
        });
        const rejected = update({
          ...record, workerFinished: false, integrationReport: undefined, integrationBlocked: paused || undefined,
          approval: undefined,
          conflictRepair: conflict && { targetSha: conflict.targetSha, mergeBase: record.replaying ? record.item.baseSha : undefined },
          ...(messageId && { integrationRepairSent: true, integrationRepairMessageId: messageId }),
        }, {
          ...evidence, state: paused ? "interrupted" : "queued",
          detail: !canRepair ? `Send a message to continue after addressing the check failure. ${detail}` :
            paused ? `Send a message to continue after the integration retry. ${detail}` : detail,
          attemptReason: caughtBy === "merge_conflict" ? "base" : "checks",
        });
        tx.task(rejected);
        db.outcomes.append(rejected, date(), "failed", caughtBy);
        if (paused) {
          const summary = canRepair ? "Integration still needs attention after a worker retry" :
            "The integration check needs attention before the Task can continue";
          if (conflictPrompt) wake(tx, record, `${summary}\n${conflictPrompt}`);
          else wake(tx, record, summary, detail);
          refreshDependents(tx, rejected.item);
        }
      });
    }

    const done = Promise.resolve().then(async () => {
      const previous = current();
      try {
        if (!allowed()) return;
        const integrationAttempt = (previous.integrationAttempt ?? (previous.integrationId ? 1 : 0)) + 1;
        projectState.write(id, tx => tx.task(update({ ...previous, integrationAttempt,
          mergeClick: previous.mergeClick && { ...previous.mergeClick, afterTaskNumber: undefined } }, {
          ...(previous.item.candidateSha && clearCandidate),
          detail: "Building the integration candidate",
        })));
        await cleanupIntegration(project, previous.integrationId);
        if (!allowed()) return;
        projectState.write(id, tx => tx.task({ ...current(), integrationId: attempt }));
        const { replaying, conflictRepair } = current();
        if (replaying && conflictRepair) {
          await abandonWorkerMerge(project, current().item, conflictRepair);
          if (!allowed()) return;
          projectState.write(id, tx => tx.task({ ...current(), conflictRepair: undefined }));
        }
        const building = current();
        const edit = building.commitMessageEdit;
        const message = edit && edit.tipSha === building.item.tipSha ? edit.message : building.workerCommitMessage;
        const candidate = await buildCandidate(project, building.item, attempt, dataDir, signal, message,
          text => sessions.redactTaskPatch(text, false), building.replaying ? async (baseSha, tree, unchanged) => {
            // A lower change can even race the very first worker checkout.
            if (!building.item.worktreeId) {
              const worktree = await ensureTaskWorktree(project, building.item);
              if (!allowed()) throw new Error("Move superseded");
              projectState.write(id, tx => tx.task(update(current(), { worktreeId: worktree.id })));
            }
            const move = await moveWorker(project, building.item, { baseSha, tree, unchanged, save(workerMove) {
              if (!allowed()) throw new Error("Move superseded");
              projectState.write(id, tx => tx.task({ ...current(), workerMove }));
            } });
            movedWorker(current(), move);
            return move.tipSha;
          } : undefined);
        if (!allowed()) return;
        projectState.write(id, tx => tx.task(update({ ...current(), candidateRecordSha: candidate.recordSha }, {
          ...candidate.evidence, detail: "Checking the integration candidate",
        })));
        const checking = current();
        const sessionId = checking.item.sessionId;
        let results: JUnitCase[] | undefined;
        const redact = (text: string) => sessionId ? sessions.redact(sessionId, text) : text;
        let checks = await checkCandidate(project, candidate, dataDir, attempt, signal, date, redact,
          cases => { results = cases; });
        if (!allowed()) return;
        if (results) db.checkResults.save(checking, candidate.evidence.candidateSha, attempt, "confined", results,
          text => sessions.redactTaskPatch(text, false));
        if (checks.outcome !== "passed" && checks.outcome !== "partial" && checks.outcome !== "unavailable") {
          const canRepair = checks.failureKind === "tests" ||
            (checks.failureKind === "setup" && candidate.evidence.diffFlags.dependencyFilesChanged);
          integrationFailed(checks.failureKind ?? "runner", checks.detail ?? "Integration checks failed", { checks }, canRepair);
          return;
        }
        const { candidateSha, targetSha } = candidate.evidence;
        skips.remember(id, candidateSha, candidate.check, checks, results);
        if (checks.outcome === "partial") {
          checks = { ...checks, skips: await skips.compare(project, { targetSha, check: candidate.check! }, checks, results, {
            // Every known secret, also once the worker's session is gone: skip reasons are the report's own words.
            signal, redact: text => sessions.redactTaskPatch(redact(text), false),
            onRun: () => projectState.write(id, tx => tx.task(update(current(), {
              detail: "Checking which tests the target skips",
            }))),
          }) };
          if (!allowed()) return;
        }
        const checked = update(current(), { checks, reworkCount: checking.item.reworkCount ?? 0 });
        if (checked.acceptance && (!checked.acceptanceRebuild || checked.acceptanceRebuild.targetSha === checked.item.targetSha)) {
          projectState.write(id, tx => tx.task(queueAcceptance({
            ...checked, acceptanceRebuild: undefined, acceptanceResult: undefined,
          }, candidate.tree)));
        } else {
          enterReview(project, checked, candidate.tree, candidate.withoutConflict);
        }
      } catch (error) {
        // A checkout that is half moved or needs the person is reported even if the attempt is already obsolete.
        if (!stopped && !terminalStates.has(current().item.state) &&
            (error instanceof WorkerCheckoutError || current().workerMove)) {
          const detail = error instanceof WorkerCheckoutError ? error.message : "Could not finish moving the Task checkout. Check it and restart the server.";
          projectState.write(id, tx => {
            const parked = update({ ...current(), recoveryBlocked: true }, { state: "interrupted", detail });
            tx.task(parked);
            wake(tx, parked, detail);
          });
        } else if (!allowed()) {
          return;
        } else if (error instanceof IntegrationConflictMarkers) {
          const { tipSha, files } = error;
          integrationFailed("conflict_markers", `Unresolved conflict markers in:\n${files.join("\n")}`,
            undefined, true, { kind: "conflict_markers", tipSha, files });
        } else if (error instanceof IntegrationConflict) {
          const { targetSha, files, unmarked } = error;
          const { targetBranch, buildsOn } = current().item;
          const into = buildsOn?.candidateSha === targetSha ? `the work of Task #${buildsOn.taskNumber}` : JSON.stringify(targetBranch);
          const marked = files.filter(file => !unmarked.some(entry => entry.file === file));
          const prompt = [
            `Merge conflicts with ${into} at ${targetSha}.`,
            "The server merges that commit into your worktree before this turn. Files that merged cleanly are already in place and belong to the result, so don't undo them.",
            ...(marked.length ? [
              "Each of these files holds both versions between conflict markers, yours above ======= and the target's below it. Edit it to keep the intent of both sides, and remove every marker line:",
              ...marked.map(file => JSON.stringify(file)),
            ] : []),
            ...(unmarked.length ? ["These files have no markers and need a decision:",
              ...unmarked.map(({ file, note }) => `${JSON.stringify(file)} ${note}.`)] : []),
            "Only edit files. Do not use git add, commit, merge, rebase or checkout. Finish the turn as usual. The server commits the merge.",
          ].join("\n");
          integrationFailed("merge_conflict", "Merge conflict", undefined, true,
            { kind: "merge_conflict", files, targetBranch, repair: "retrying" }, { targetSha, prompt });
        } else {
          const detail = error instanceof BoardError || error instanceof WorktreeError ? error.message : "Could not build the integration candidate";
          integrationFailed("runner", detail);
        }
      }
    }).finally(() => {
      integrations.delete(taskId);
      pump(project);
    });
    integrations.set(taskId, { controller, done });
    void done.catch(error => console.error("Task integration failed", error));
  }

  function postLandRefusal(tx: ProjectStateWrite, record: TaskRecord, candidateSha: string, detail: string, refusal: LandRefusalDetails) {
    const card = tx.card({
      kind: "task_failed", ...cardFields(record.item), detail, failure: { kind: "land_refused", candidateSha, refusal },
    });
    tx.task(update(record, { landRefusal: { ...refusal, candidateSha, reason: detail, at: card.createdAt } }));
  }

  function refuseLanding(landing: TaskRecord & { item: Landable }, detail: string, refusal: LandRefusalDetails) {
    const refused = update({ ...landing, checkoutPrepared: undefined, mergeClick: undefined }, {
      state: landing.review ? "reviewing" : "ready", detail,
    });
    projectState.write(landing.item.projectId, tx => postLandRefusal(tx, refused, landing.item.candidateSha, detail, refusal));
  }

  const checkoutUpdate = ({ id, targetBranch, targetSha, candidateSha }: Landable): CheckoutUpdate =>
    ({ id, targetBranch, targetSha, candidateSha });

  /** Null means the person has to act first. The saved update stays, so the next Merge or start tries again. */
  async function recoverCheckout(landing: TaskRecord & { item: Landable }, settle: () => ReturnType<typeof settleCheckoutUpdate>) {
    try {
      return await settle();
    } catch (error) {
      if (error instanceof LandRefusal) refuseLanding(landing, error.message, error.details);
      else refuseLanding(landing, "Merge was interrupted. The checkout needs inspection. Check the branch, index and files, then click Merge again.",
        { kind: "recovery_needed" });
      return null;
    }
  }

  async function settleSaved(project: Project, { checkoutUpdate }: TaskRecord) {
    return checkoutUpdate ? mutateWorktrees(project.path, ({ root }) => settleCheckoutUpdate(root, checkoutUpdate), true) : "reversed";
  }

  async function landedTip(project: Project, item: CheckoutUpdate) {
    const head = await targetTip(project, item).catch(() => undefined);
    return head && await candidateLanded(project, item, head) ? head : undefined;
  }

  const notReviewed = (code: NotReviewedCode): WorkItemReviewVerdict =>
    ({ outcome: "not_reviewed", code, summary: notReviewedSummaries[code] });
  const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
  const concern = (record: TaskRecord): WorkItemReviewVerdict => ({
    outcome: "concern", summary: oneLine(record.reworkFindings!.at(-1)!),
  });

  function scheduleReady(tx: ProjectStateWrite, record: TaskRecord, verdict: WorkItemReviewVerdict, falsify: boolean) {
    if (acceptanceFailed(record)) verdict = { outcome: "concern", summary: `acceptance failing: ${acceptanceFailingCount(record)}` };
    return tx.task(update({
      ...record, review: undefined, reworkFrom: undefined, reworkAcceptance: undefined,
      acceptanceRebuild: record.acceptanceRebuild && { ...record.acceptanceRebuild, decision: record.acceptanceRebuild.decision ?? "keep" },
      pendingReady: { verdict, falsify: record.acceptance ? true : falsify },
    }, { state: "working", detail: "Preparing the Ready card" }));
  }

  function enterReview(project: Project, record: TaskRecord, tree: string, withoutConflict = false) {
    projectState.write(project.id, tx => {
      const { item, reworkFrom, reworkTree } = record;
      const coordinator = tx.project.conversation.coordinator;
      // A review also waits, not bound to a session, for the known reset time of a usage limit.
      const starting = reviewStartPending(project.id) || quotaHolds(project.id);
      const replacement = record.acceptance && acceptance.replacement(project.id, record.acceptance);
      if (replacement) {
        queueRevision(tx, record, replacement.version, tree);
      } else if (reworkFrom && reworkTree === tree) {
        scheduleReady(tx, record, concern(record), true);
      } else if (record.approval && record.approval.tipSha === item.tipSha && withoutConflict &&
          !record.acceptance && isCleanCheck(item.checks)) {
        scheduleReady(tx, record, {
          outcome: "approved", mergeNote: record.approval.mergeNote,
          summary: `${record.approval.summary} (approval carried over: the Task's work is unchanged)`,
        }, true);
      } else if (!starting && !coordinator?.sessionId) {
        scheduleReady(tx, record, notReviewed("no_coordinator"), true);
      } else if (!starting && coordinator?.sessionId &&
          (!sessions.connected(coordinator.sessionId) || ["error", "interrupted", "closed"].includes(coordinator.status))) {
        scheduleReady(tx, record, notReviewed("coordinator_unavailable"), false);
      } else {
        const reviewing = update({ ...record, reworkFrom: undefined, reworkAcceptance: undefined, approval: undefined }, { state: "reviewing", detail: undefined });
        const turnId = reviewWake(project, reviewing, false);
        tx.task({ ...reviewing, review: { sessionId: starting ? undefined : coordinator?.sessionId ?? undefined, turnId, tree, nudged: false } });
      }
    });
  }

  function queueAcceptance(record: TaskRecord, tree: string | undefined, revision?: number) {
    return update({ ...record, review: undefined, pendingAcceptance: { tree, revision } }, {
      state: "working", detail: revision === undefined ? "Running acceptance on the candidate" : "Checking an acceptance revision on the base",
      ...(revision !== undefined && { reviewVerdict: undefined, attemptReason: undefined }),
      acceptance: record.item.acceptance && { ...record.item.acceptance, stalled: undefined },
    });
  }

  const canStageRevision = (record: TaskRecord) => !record.recoveryBlocked &&
    record.item.candidateSha !== undefined && record.integrationId !== undefined &&
    (record.item.state === "reviewing" || record.item.state === "ready" ||
      (record.item.state === "working" && record.pendingReady !== undefined));

  function queueRevision(tx: ProjectStateWrite, record: TaskRecord, revision: number, tree = record.review?.tree) {
    clearStalls(tx, record.item);
    const pending = queueAcceptance({
      ...record, workerFinished: true, readyAt: undefined, pendingReady: undefined, reworkFrom: undefined, reworkAcceptance: undefined,
      integrationAttempt: (record.integrationAttempt ?? 1) + 1,
    }, tree, revision);
    tx.task(pending);
    pauseAbove(tx, record.item);
    return pending;
  }

  function clearProjectCheck(tx: ProjectStateWrite, packageId: string) {
    const { conversation } = tx.project;
    if (!conversation.acceptanceChecks?.some(check => check.packageId === packageId)) return;
    conversation.acceptanceChecks = conversation.acceptanceChecks.filter(check => check.packageId !== packageId);
    tx.conversation();
  }

  // Stage public changes in the package transaction and publish only after it commits.
  function stageAcceptanceCheck(project: Project, check: Pick<PackageVersion, "packageId" | "version" | "state" | "infraError">) {
    const { packageId, state, version, infraError } = check;
    if (state !== "checking") {
      if (state === "frozen" && !db.project(project.id).conversation.acceptanceChecks?.some(check => check.packageId === packageId)) return;
      return projectState.stage(project.id, tx => {
        clearProjectCheck(tx, packageId);
        if (state === "frozen") return;
        // Only server-authored reasons belong on a public card. Keep test data private.
        const detail = state === "rejected" ? "Hidden acceptance tests did not meet the baseline requirements."
          : infraError === "cancelled" ? "The hidden acceptance check was cancelled."
          : infraError === "interrupted" ? "The hidden acceptance check was interrupted."
          : `Hidden acceptance tests could not run: ${infraError ?? "The runner failed."}`;
        tx.card({ kind: "acceptance_blocked", packageId, version, state, detail });
      }).publish;
    }
    const attached = version === 1 ? [] : records(project.id).filter(record => record.acceptance?.packageId === packageId);
    if (!attached.length) {
      return projectState.stage(project.id, tx => {
        const checks = tx.project.conversation.acceptanceChecks ??= [];
        checks.push({ packageId, phase: version === 1 ? "baseline" : "revision", since: date() });
        tx.conversation();
      }).publish;
    }
    const candidates = attached.filter(record =>
      !active.has(record.item.id) && !stopping.has(record.item.id) && canStageRevision(record));
    if (!candidates.length) return;
    const staged = projectState.stage(project.id, tx => {
      for (const record of candidates) queueRevision(tx, record, version);
    });
    return () => {
      staged.publish();
      pump(project);
    };
  }

  function decideAcceptance(project: Project, taskId: string, sha: string, attempt: number, decision: "rerun" | "keep") {
    const record = reviewCandidate(project, taskId, sha, attempt);
    if (!record.acceptanceRebuild || record.acceptanceRebuild.decision) {
      throw new ApiError(409, "This candidate has no pending acceptance rebuild decision");
    }
    const decided = { ...record, acceptanceRebuild: { ...record.acceptanceRebuild, decision } };
    const item = projectState.write(project.id, tx => tx.task(decision === "rerun"
      ? queueAcceptance({ ...decided, integrationAttempt: record.integrationAttempt! + 1 }, record.review.tree)
      : update(decided, {})));
    pump(project);
    return item;
  }

  function retryAcceptance(project: Project, taskId: string, candidateSha: string, attempt: number) {
    const record = check(project.id, taskId);
    const { item, acceptance: attachment, acceptanceResult: result } = record;
    if (item.candidateSha !== candidateSha || record.integrationAttempt !== attempt) {
      throw new ApiError(409, "The candidate SHA or attempt changed");
    }
    if ((item.state !== "reviewing" && item.state !== "ready") || record.recoveryBlocked ||
        active.has(taskId) || stopping.has(taskId) || hasFollowUp(record)) {
      throw new ApiError(409, "The Task is no longer reviewing or ready for this candidate");
    }
    if (!attachment || !result || result.version !== attachment.version ||
        result.candidateSha !== candidateSha || result.targetSha !== item.targetSha || result.integrationId !== record.integrationId ||
        (result.report.outcome !== "infra_error" && result.movedBase?.outcome !== "infra_error")) {
      throw new ApiError(409, "This candidate has no acceptance infrastructure error to retry");
    }
    if (acceptance.replacement(project.id, attachment)) throw new ApiError(409, "An acceptance revision is pending");
    const pending = queueAcceptance({
      ...record, readyAt: undefined, acceptanceResult: undefined, integrationAttempt: attempt + 1,
    }, record.review?.tree);
    const queued = projectState.write(project.id, tx => {
      clearStalls(tx, item);
      return tx.task(update(pending, { reviewVerdict: undefined, attemptReason: undefined }));
    });
    pump(project);
    return queued;
  }

  function startAcceptance(project: Project, record: TaskRecord) {
    const { id } = record.item;
    const { candidateSha, targetSha } = workItemCandidateSchema.parse(record.item);
    const { integrationId, pendingAcceptance } = record;
    if (!pendingAcceptance || !integrationId) throw new Error("Missing checked candidate evidence");
    const attachment = record.acceptance!;
    const tree = pendingAcceptance.tree;
    const revision = pendingAcceptance.revision === undefined ? undefined :
      acceptance.version(project.id, { ...attachment, version: pendingAcceptance.revision });
    if (revision?.state === "checking") {
      if (record.item.acceptance?.stalled !== (revision.stalled || undefined)) {
        projectState.write(project.id, tx => tx.task(update(record, {
          acceptance: { ...record.item.acceptance!, stalled: revision.stalled || undefined },
        })));
      }
      return;
    }
    const replacement = revision?.state === "frozen" ? revision : undefined;
    const version = replacement ?? acceptance.version(project.id, attachment);
    if (!version) throw new Error("Missing frozen package");
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => check(project.id, id);
    const allowed = () => !stopped && !signal.aborted && current().item.state === "working" &&
      current().integrationId === integrationId && current().pendingAcceptance !== undefined && !changedBelow(current().item);
    const restoreReview = pendingAcceptance.revision !== undefined && !replacement && record.acceptanceResult !== undefined;
    if (replacement || (pendingAcceptance.revision !== undefined && !restoreReview)) {
      record = { ...record, acceptance: { ...attachment, version: version.version }, acceptanceResult: undefined,
        acceptanceRebuild: record.acceptanceRebuild && { ...record.acceptanceRebuild, decision: "rerun" } };
      projectState.write(project.id, tx => tx.task(queueAcceptance(record, tree)));
    }
    const onStalled = (stalled: boolean) => {
      if (allowed()) projectState.write(project.id, tx => {
        const latest = current();
        tx.task(update(latest, { acceptance: { ...latest.item.acceptance!, stalled: stalled || undefined } }));
      });
    };
    const done = Promise.resolve().then(async () => {
      // Ready records no longer have the review tree. Recover it from the checked commit.
      const candidateTree = tree ?? await gitLine(project.path, "rev-parse", "--verify", `${candidateSha}^{tree}`).catch(() => undefined);
      if (!allowed()) return;
      if (!candidateTree) {
        projectState.write(project.id, tx => tx.task(update({ ...current(), pendingAcceptance: undefined }, {
          state: "interrupted", detail: "Could not verify the candidate tree for acceptance",
        })));
        return;
      }
      if (restoreReview) {
        const latest = current();
        enterReview(project, update({ ...latest, pendingAcceptance: undefined }, {
          acceptance: { ...latest.item.acceptance!, stalled: undefined },
        }), candidateTree);
        return;
      }
      const report = await acceptance.run(project, version, candidateSha, { signal, onStalled });
      if (!allowed()) return;
      const movedBase = targetSha !== version.baseSha
        ? await acceptance.run(project, version, targetSha, { signal, onStalled }) : undefined;
      if (!allowed()) return;
      const overlap = movedBase?.tests.filter(test => test.kind === "new" && test.outcome === "pass").map(test => test.test);
      const latest = current();
      enterReview(project, update({ ...latest, pendingAcceptance: undefined,
        acceptanceResult: { candidateSha, targetSha, integrationId, version: version.version, report, movedBase, overlap },
      }, { acceptance: { ...latest.item.acceptance!, stalled: undefined } }), candidateTree);
    }).finally(() => {
      integrations.delete(id);
      pump(project);
    });
    integrations.set(id, { controller, done });
    void done.catch(() => console.error("Could not complete candidate acceptance"));
  }

  function reviewCandidate(project: Project, taskId: string, candidateSha: string, attempt: number) {
    const record = check(project.id, taskId);
    if (record.item.state !== "reviewing" || !record.review || changedBelow(record.item) ||
        record.review.sessionId !== db.project(project.id).conversation.coordinator?.sessionId) {
      throw new ApiError(409, "The Task is no longer reviewing this candidate");
    }
    if (record.item.candidateSha !== candidateSha || record.integrationAttempt !== attempt) {
      throw new ApiError(409, "The candidate SHA or attempt changed");
    }
    return { ...record, review: record.review };
  }

  function approveCandidate(project: Project, taskId: string, sha: string, attempt: number, summary: string, mergeNote?: string) {
    const record = reviewCandidate(project, taskId, sha, attempt);
    if (record.acceptanceRebuild && !record.acceptanceRebuild.decision) {
      throw new ApiError(409, "Choose whether to re-run acceptance on the rebuilt candidate first");
    }
    if (acceptanceFailed(record)) throw new ApiError(409, "Acceptance failed. Request rework, revise the package, or retry an infrastructure error");
    if (record.acceptance) {
      guardWorkerText(record, summary);
      if (mergeNote) guardWorkerText(record, mergeNote);
    }
    // Redaction can expand short secrets. Never truncate a warning.
    if (mergeNote && mergeNote.length > 300) throw new ApiError(400, "Shorten the note before Merge");
    const approval = { tipSha: record.item.tipSha!, summary: oneLine(summary), mergeNote };
    const item = projectState.write(project.id, tx => scheduleReady(tx, { ...record, approval },
      { outcome: "approved", summary: approval.summary, mergeNote }, true));
    pump(project);
    return item;
  }

  function requestRework(project: Project, taskId: string, sha: string, attempt: number, findings: string) {
    const record = reviewCandidate(project, taskId, sha, attempt);
    guardWorkerText(record, findings);
    if (record.acceptance && record.reworkFindings?.some(previous => oneLine(previous) === oneLine(findings))) {
      const item = projectState.write(project.id, tx => scheduleReady(tx, record, { outcome: "concern", summary: oneLine(findings) }, true));
      pump(project);
      return item;
    }
    const candidate = workItemCandidateSchema.parse(record.item);
    const item = projectState.write(project.id, tx => {
      const reworkFindings = [...(record.reworkFindings ?? []), findings];
      const revised = update({
        ...endClick(supersedeReview(record), "worker_changed", "The coordinator sent the Task back to the worker."), reworkFindings, reworkTree: record.review.tree, reworkFrom: candidate,
        reworkAcceptance: record.acceptance && { result: record.acceptanceResult, rebuild: record.acceptanceRebuild },
      }, { reworkCount: reworkFindings.length, detail: "Coordinator requested rework", attemptReason: "review" });
      db.outcomes.append(record, date(), "failed", acceptanceFailed(record) ? "acceptance" : "review");
      const item = tx.task(revised);
      queue(tx, revised, `Coordinator review of candidate ${sha} (attempt ${attempt}) requested rework. Address these findings against the Task brief:\n\n${findings}`, "coordinator");
      return item;
    });
    pump(project);
    return item;
  }

  function startReady(project: Project, record: TaskRecord) {
    const { id, projectId } = record.item;
    const { integrationId, pendingReady } = record;
    if (!integrationId || !pendingReady) throw new Error("Missing checked candidate evidence");
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => check(projectId, id);
    const allowed = () => !stopped && !signal.aborted && current().item.state === "working" &&
      current().integrationId === integrationId && current().pendingReady !== undefined && !changedBelow(current().item);
    const done = Promise.resolve().then(async () => {
      if (!allowed()) return;
      const candidate = workItemCandidateSchema.parse(record.item);
      const { candidateSha, targetSha } = candidate;
      const falsification = pendingReady.falsify && await falsifyCandidate(project, candidate,
        db.project(projectId).settings.autoFalsify === true, integrationId,
        db.checkResults.get(id, candidateSha, integrationId), dataDir, signal, date, () => {
          if (allowed()) projectState.write(projectId, tx => tx.task(update(current(), { detail: "Checking falsification" })));
        });
      if (pendingReady.falsify) {
        await discardSnapshotWorktree(project.path, `integration-${integrationId}-control`)
          .catch(() => console.error("Could not remove the falsification checkout"));
      }
      if (!allowed()) return;
      const { changedTestFiles } = candidate;
      // Older candidates can omit the list, and a list at the cap may omit changed files.
      const taskTestFiles = falsification && falsification.cases.length > 0 &&
        (!changedTestFiles || changedTestFiles.length === MAX_CHANGED_TEST_FILES)
        ? (await changedPaths(project.path, targetSha, candidateSha)).filter(isTestPath)
        : changedTestFiles;
      const frozen = record.acceptance && acceptance.version(projectId, record.acceptance)?.privateReport.frozen;
      const frozenBindingRev = frozen && changedBindingRev(frozen, (await committedBoard(project.path, candidate.boardRefSha ?? candidateSha))?.features ?? []);
      const evidence: WorkItemCandidate = {
        ...candidate, frozenBindingRev, reviewVerdict: pendingReady.verdict,
        personInstructionCount: db.personInstructionCount(projectId, [id]),
        ...(falsification && { falsification: summarizeFalsification(falsification, taskTestFiles) }),
      };
      await mutateWorktrees(project.path, async () => {
        if (!allowed()) return;
        const head = await targetTip(project, current().item).catch(() => undefined);
        const baseBehindBy = head ? await behindBy(project, targetSha, head).catch(() => undefined) : undefined;
        if (!allowed()) return;
        const latest = current();
        projectState.write(projectId, tx => {
          const ready = settleClick(update({ ...latest, readyAt: date(), wasReady: true, integrationReport: undefined, pendingReady: undefined }, {
            ...evidence, state: "ready", baseBehindBy: baseBehindBy || undefined, detail: undefined,
          }));
          if (falsification) db.falsifications.save(id, candidateSha, targetSha, integrationId, falsification);
          const item = tx.task(ready);
          db.outcomes.append(ready, date(), "ready");
          tx.card({ kind: "task_ready", ...cardFields(item), candidate: { ...evidence, acceptance: item.acceptance } });
          if (head && baseBehindBy) postBehind(tx, item, head, baseBehindBy);
          if (!isCleanCheck(candidate.checks)) {
            wake(tx, ready, readyToLandDetail, latest.integrationReport, candidateSha);
          }
        });
      }, true);
    }).catch(error => {
      if (allowed()) {
        console.error("Task Ready preparation failed", error);
        projectState.write(projectId, tx => tx.task(update({ ...current(), pendingReady: undefined }, {
          state: "interrupted", detail: "Could not verify the checked candidate for Ready. Repair the checkout before continuing",
        })));
      }
    }).finally(() => {
      integrations.delete(id);
      pump(project);
    });
    integrations.set(id, { controller, done });
    void done.catch(error => console.error("Task Ready preparation failed", error));
  }

  function rebuild(project: Project, record: TaskRecord, newTargetSha?: string, keepClick = false) {
    return projectState.write(project.id, tx => {
      const { item, mergeClick } = record;
      const remembered = keepClick && mergeClick ? { ...mergeClick, remembered: true as const } : undefined;
      const { reviewVerdict, tipSha } = item;
      if (newTargetSha !== undefined && item.state === "landing") {
        tx.card({
          kind: "task_rebuilding", ...cardFields(item), refusedCandidateSha: item.candidateSha, newTargetSha,
          detail: "The target branch moved. Rebuilding and retesting on the new target.",
          ...(remembered && { mergeRemembered: true as const }),
        });
      }
      clearStalls(tx, item);
      pauseAbove(tx, item);
      const acceptanceRebuild = record.acceptance && item.candidateSha && item.targetSha && record.acceptanceResult
        ? { candidateSha: item.candidateSha, targetSha: item.targetSha, previous: record.acceptanceResult }
        : undefined;
      return tx.task(update({
        ...record, workerFinished: true, readyAt: undefined, checkoutPrepared: undefined, review: undefined, pendingReady: undefined,
        pendingAcceptance: undefined, acceptanceRebuild, landOverride: undefined, suppressAcceptanceProof: undefined,
        mergeClick: remembered,
        approval: reviewVerdict?.outcome === "approved" && tipSha
          ? { tipSha, summary: record.approval?.summary ?? reviewVerdict.summary, mergeNote: reviewVerdict.mergeNote } : undefined,
      }, {
        ...clearCandidate, mergeFallback: undefined, state: "working", detail: "Rebuilding and checking on the current target",
        // Also an edited commit message rebuilds. Only a moved target is a reason worth telling.
        attemptReason: newTargetSha !== undefined || item.baseBehindBy ? "base" : undefined,
      }));
    });
  }

  function selectedCandidate(project: Project, taskId: string, sha: string, action: "host-check" | "rebase" | "land" | "commit-message") {
    const host = action === "host-check";
    const record = check(project.id, taskId, host
      ? "The host check did not start because this Task could not be found. Open a Task from the project and try again."
      : undefined);
    // Check the durable pin before any confirmation, refusal card, remembered click or moved-target rebuild.
    const { buildsOn, targetBranch } = record.item;
    if (buildsOn && (action === "land" || action === "rebase")) {
      const lower = db.tasks.get(project.id, buildsOn.workItemId)?.item;
      if (lower?.state !== "landed") throw new MergeFirstError(buildsOn);
      if (lower.candidateSha !== buildsOn.candidateSha || lower.targetBranch !== targetBranch) {
        throw new ApiError(409, `Task #${buildsOn.taskNumber} merged a different candidate. This Task needs a rebuild.`);
      }
    }
    if (action === "land" && inLine(project.id, taskId)) throw new ApiError(409, "The Task is being merged with its line");
    if (record.item.candidateSha !== sha) {
      throw new CandidateActionError(host
        ? "The candidate changed before the host check could start. Open the Task, review the current candidate, and try again."
        : "The Task candidate changed", "candidate_changed", record.item.candidateSha ?? null);
    }
    if ((record.item.state !== "ready" && !(action === "land" && record.item.state === "reviewing")) ||
        stopping.has(taskId) || landings.has(taskId)) {
      throw new ApiError(409, host
        ? "The host check did not start because the Task is not ready. Open the Task to see its current state and try again once it is ready."
        : "The Task is not ready", undefined, action === "commit-message" ? "task_not_ready" : undefined);
    }
    if (hasFollowUp(record)) {
      throw new ApiError(409, host
        ? "The host check did not start because a follow-up is queued. Let the follow-up finish, then review the next ready candidate and try again."
        : "The Task has a queued follow-up", undefined, action === "commit-message" ? "queued_follow_up" : undefined);
    }
    return { ...record, item: record.item };
  }

  function requireNoHostCheck(taskId: string, code?: string) {
    if (hostChecks.has(taskId)) {
      throw new ApiError(409, "A host check is already running for this Task. This request left it running. Wait for the result, then try again.", undefined, code);
    }
  }

  function runHostCheck(project: Project, taskId: string, sha: string) {
    const record = selectedCandidate(project, taskId, sha, "host-check");
    requireNoHostCheck(taskId);
    const candidate = workItemCandidateSchema.parse(record.item);
    const attempt = randomUUID();
    const controller = new AbortController();
    const item = projectState.write(project.id, tx =>
      tx.task(update({ ...record, hostCheckId: attempt }, { hostCheckRunning: true, detail: undefined })));
    const done = Promise.resolve().then(async () => {
      let results: JUnitCase[] | undefined;
      const hostCheck = await checkHostCandidate(project, candidate, attempt, controller.signal, date, cases => { results = cases; });
      await removeHostCheck(attempt).catch(() => console.error("Could not remove the host check checkout"));
      if (stopped) return;
      const latest = check(project.id, taskId);
      if (latest.hostCheckId !== attempt) return;
      if (controller.signal.aborted || latest.item.state !== "ready" || latest.item.candidateSha !== sha || changedBelow(latest.item)) {
        projectState.write(project.id, tx => tx.task(update({ ...latest, hostCheckId: undefined }, { hostCheckRunning: undefined })));
        return;
      }
      if (results) db.checkResults.save(record, sha, attempt, "host", results, text => sessions.redactTaskPatch(text, false));
      projectState.write(project.id, tx => {
        tx.task(update({ ...latest, hostCheckId: undefined }, {
          hostCheckRunning: undefined, hostCheck,
        }));
        tx.card({ kind: "task_ready", ...cardFields(latest.item),
          candidate: { ...workItemCandidateSchema.parse(latest.item), hostCheck } });
      });
    }).finally(() => {
      hostChecks.delete(taskId);
      pump(project);
    });
    hostChecks.set(taskId, { controller, done });
    void done.catch(error => console.error("Host check failed", error));
    return item;
  }

  function publicMessage(record: TaskRecord, { subject, body }: WorkItemCommitMessage) {
    const redact = (text: string) => sessions.redactTaskPatch(text, false);
    const safe = workItemCommitMessageSchema.safeParse({ subject: redact(subject), ...(body && { body: redact(body) }) });
    const refusal = () => new ApiError(409, "Remove private data and internal identifiers from the message", undefined, "private_commit_message");
    if (!safe.success) throw refusal();
    const text = commitText(safe.data);
    const internal = [record.item.id, record.item.projectId, record.item.sessionId, record.integrationId];
    if (internal.some(id => id && text.includes(id))) throw refusal();
    try {
      guardWorkerText(record, text);
    } catch (error) {
      if (error instanceof ApiError) throw refusal();
      throw error;
    }
    return safe.data;
  }

  function setWorkerCommitMessage(projectId: string, sessionId: string, message: WorkItemCommitMessage) {
    const record = db.tasks.byField(projectId, "$.item.sessionId", sessionId)[0];
    if (!record?.activeDelivery || stopping.has(record.item.id)) {
      throw new ApiError(409, "A commit message requires an active Task turn");
    }
    db.tasks.set(projectId, record.item.id, { ...record, workerCommitMessage: publicMessage(record, message) });
    return { saved: true };
  }

  function updateCommitMessage(project: Project, taskId: string, request: UpdateWorkItemCommitMessageRequest) {
    const record = selectedCandidate(project, taskId, request.candidateSha, "commit-message");
    requireNoHostCheck(taskId, "host_check_running");
    const commitMessageEdit = { tipSha: record.item.tipSha, message: publicMessage(record, request) };
    const item = rebuild(project, { ...record, commitMessageEdit });
    pump(project);
    return item;
  }

  function rebaseRetest(project: Project, taskId: string, sha: string) {
    const record = selectedCandidate(project, taskId, sha, "rebase");
    requireNoHostCheck(taskId);
    db.commitTests.forgetFailed(project.id, record.item.targetSha);
    const item = rebuild(project, record);
    pump(project);
    return item;
  }

  async function finishLanding(project: Project, record: TaskRecord & { item: Landable }, head: string) {
    const { item } = record;
    const others = records(project.id).filter(({ item: other }) =>
      other.state === "ready" && other.id !== item.id && other.targetBranch === item.targetBranch);
    // The branch has advanced. A missing distance for another Task cannot undo this landing.
    const behind = await Promise.allSettled(others.map(({ item: other }) => behindBy(project, other.targetSha!, head)));
    if (stopped) return;
    if (record.acceptance) await closeWorker(item);
    if (stopped) return;
    record = { ...record, packageExposed: check(project.id, item.id).packageExposed };
    const board = await prepareBoardEvidence(project, record).catch(() => {
      console.warn(`Could not promote Board evidence for Task ${item.id}`);
    });
    const upkeep = await boardUpkeep(project.path, item.number, item.targetSha, item.candidateSha,
      board?.publicTests ?? [], text => sessions.redactTaskPatch(text, false), item.featureIds).catch(() => {
        console.warn(`Could not prepare Board upkeep for Task ${item.id}`);
      });
    if (stopped) return;
    projectState.write(project.id, tx => {
      for (const evidence of board?.evidence ?? []) db.verifications.set(project.id, evidence.id, evidence);
      clearStalls(tx, item);
      const landed = update({ ...record, checkoutUpdate: undefined, checkoutPrepared: undefined, review: undefined }, {
        state: "landed", landedAt: date(), detail: record.packageExposed ? "Acceptance package exposed" : undefined,
        baseBehindBy: undefined,
      });
      tx.task(landed);
      // Unlock direct children in the same transaction as the landing, even during worker turns or review.
      // Keep buildsOn for the checked attempt. A replacement commit cannot unlock children of the old one.
      for (const child of db.tasks.byField(project.id, "$.item.buildsOn.workItemId", item.id)) {
        if (child.item.buildsOn?.candidateSha === item.candidateSha && child.item.targetBranch === item.targetBranch &&
            child.item.mergeFirst && !terminalStates.has(child.item.state)) {
          tx.task(update(child, { mergeFirst: undefined }));
        }
      }
      // A line's Merge reports once, after its last Task. Until then its entry keeps the update.
      const held = upkeep && tx.project.lineMerges?.flatMap(line => line.entries).find(entry => entry.workItemId === item.id);
      if (held) held.upkeep = upkeep;
      else if (upkeep) coordinator.upkeepWake(landed, upkeep);
      const override = record.landOverride ?? (record.review ? "unreviewed" : undefined);
      db.outcomes.append(landed, date(), "landed", override === "acceptance_failed" ? "acceptance" : undefined, override);
      // A notice that a line stopped at this Task is out of date.
      for (const other of records(project.id)) {
        if (other.item.mergeLineResult?.stopped?.workItemId === item.id) {
          tx.task(update(other, { mergeLineResult: undefined }));
        }
      }
      tx.card({ kind: "task_landed", ...cardFields(item), candidateSha: item.candidateSha, targetBranch: item.targetBranch });
      for (const [index, { item: other }] of others.entries()) {
        const latest = check(project.id, other.id);
        if (latest.item.state !== "ready" || latest.item.candidateSha !== other.candidateSha) continue;
        const distance = behind[index];
        if (distance.status === "rejected") {
          console.warn(`Could not count commits behind for Task ${other.id}`);
          continue;
        }
        const commitsBehind = distance.value;
        tx.task(update(latest, { baseBehindBy: commitsBehind }));
        if (commitsBehind) postBehind(tx, latest.item, head, commitsBehind);
      }
    });
    // A rebuild on the old target can no longer merge. Start it again now instead of after its checks.
    for (const { item: other, mergeClick, pendingReady, pendingAcceptance } of records(project.id)) {
      if (mergeClick?.remembered && other.state === "working" && !pendingReady && !pendingAcceptance &&
          other.targetBranch === item.targetBranch && other.targetSha && other.targetSha !== head) {
        integrations.get(other.id)?.controller.abort();
      }
    }
    if (board?.rev !== undefined) publishBoard(project.id, board.rev);
    if (!record.acceptance) await closeWorker(item);
    await sweepTemp(item.id);
  }

  async function cleanupLandedCheckouts(project: Project, { item, integrationId }: TaskRecord) {
    if (item.state !== "landed") return;
    await cleanupLandedWorker(project, item);
    if (!integrationId) return;
    // Keep the attempt ID for reports and retries. Git refs retain both commits.
    try {
      await removeIntegration(project, integrationId, path => {
        const owners = db.tasks.byField(project.id, "$.integrationId", integrationId);
        if (owners.length !== 1 || owners[0].item.id !== item.id || owners[0].item.state !== "landed" ||
            integrations.has(item.id) || store.listSessions().some(session =>
              (session.status === "starting" || sessions.connected(session.id)) && within(path, session.cwd))) {
          throw new WorktreeError(409, "The integration checkout may still be in use");
        }
      });
    } catch (error) {
      const reason = error instanceof WorktreeError ? error.message : "Git could not verify or remove it";
      console.warn(`Kept merged Task ${item.id} integration checkout: ${reason}. Will retry at startup.`);
    }
  }

  async function cleanupLandedWorker(project: Project, item: WorkItem) {
    if (!item.tipSha || !item.candidateSha) return;
    try {
      if (item.sessionId && sessions.connected(item.sessionId)) throw new WorktreeError(409, "The worker session is still open");
      await removeLandedWorktree(project.path, item.id, item.tipSha, async () => {
        const landed = check(project.id, item.id);
        if (landed.item.state !== "landed" || landed.item.candidateSha !== item.candidateSha ||
            landed.item.tipSha !== item.tipSha || !await landedTip(project, landed.item)) {
          throw new WorktreeError(409, "The landing could not be verified");
        }
        if (!await verifiedCandidate(project.path, landed.item, landed.integrationId, landed.candidateRecordSha)) {
          throw new WorktreeError(409, "The candidate record is missing or does not match the worker and landing");
        }
      });
    } catch (error) {
      const reason = error instanceof WorktreeError ? error.message : "Git could not verify or remove it";
      console.warn(`Kept merged Task ${item.id} worker checkout or branch: ${reason}`);
    }
  }

  async function prepareBoardEvidence(project: Project, record: TaskRecord & { item: Landable }) {
    const { item, integrationId } = record;
    const { id, candidateSha, targetSha, checks } = item;
    const repo = await openRepository(project.path);
    const version = record.acceptance && acceptance.version(project.id, record.acceptance);
    const board = await committedBoard(repo.root, item.boardRefSha ?? candidateSha).catch(error => {
      if (version && error instanceof BoardError) return null;
      throw error;
    });
    if (!board && !version) return;
    const cases = integrationId && db.checkResults.get(id, candidateSha, integrationId);
    const run: BoardRun | undefined = integrationId && checks.exitCode !== undefined && (cases || checks.reportProblem) ? {
      id: `land-${integrationId}`, commit: candidateSha, source: "land", dirty: false,
      startedAt: record.acceptance ? item.updatedAt : new Date().toISOString(),
      exitCode: checks.exitCode, reportProblem: checks.reportProblem, ...recordedResults(cases || []),
    } : undefined;
    const falsification = run && integrationId && !record.packageExposed && !record.suppressAcceptanceProof
      ? db.falsifications.get(id, candidateSha, targetSha, integrationId) : undefined;
    const evidence = [];
    const paths = version || falsification ? await changedPaths(repo.root, targetSha, candidateSha) : [];
    if (version) evidence.push(await makeAcceptanceLand(repo.root, board, record, version, paths, run));
    if (board && run && falsification) {
      const base = item.boardRefSha ? board : await committedBoard(repo.root, targetSha);
      const comparison = await makeBoardVerification(repo.root, board, base, paths, run, falsification, id);
      evidence.push({ ...comparison, boardRefSha: item.boardRefSha });
    }
    if (board && run) appendBoardRun(await boardStatePath(repo), run);
    // Evidence belongs to the candidate. A refresh advertises the live revision,
    // which may already include later edits.
    const live = await currentBoardRef(repo.root).catch(() => undefined);
    const latest = live?.sha && live.sha !== item.boardRefSha
      ? await committedBoard(repo.root, live.sha).catch(() => undefined) : undefined;
    return { rev: latest?.rev ?? board?.rev, evidence, publicTests: run?.results };
  }

  /** Merges a rebuilt candidate for the click the person made earlier. */
  function landRemembered(project: Project, record: TaskRecord) {
    const { id, candidateSha } = record.item;
    const settled = settleClick(record);
    try {
      if (settled === record) {
        land(project, id, { candidateSha: candidateSha! }, true);
        return;
      }
      projectState.write(project.id, tx => tx.task(settled));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      projectState.write(project.id, tx => tx.task(endClick(check(project.id, id), "interrupted", `${error.message}.`)));
    }
    // The next click on this branch no longer waits for this one.
    queueMicrotask(() => pump(project));
  }

  function takeBackMerge(project: Project, taskId: string) {
    const record = check(project.id, taskId);
    if (record.item.state === "landing" || record.item.state === "landed") {
      throw new ApiError(409, "The merge has already started", undefined, "merge_started");
    }
    if (!record.mergeClick?.remembered) throw new ApiError(409, "No merge is waiting for this Task", undefined, "no_pending_merge");
    const item = projectState.write(project.id, tx => tx.task(endClick(record, "taken_back", "You took the merge back.")));
    pump(project);
    return item;
  }

  function land(project: Project, taskId: string, request: LandWorkItemRequest, remembered = false) {
    let record;
    try {
      record = selectedCandidate(project, taskId, request.candidateSha, "land");
    } catch (error) {
      if (error instanceof CandidateActionError && error.code === "candidate_changed") {
        const current = check(project.id, taskId);
        projectState.write(project.id, tx => postLandRefusal(tx, current, request.candidateSha, error.message, { kind: "candidate_changed" }));
      }
      throw error;
    }
    requireNoHostCheck(taskId);
    if (record.acceptanceRebuild && !record.acceptanceRebuild.decision) {
      throw new ApiError(409, "Acceptance decision is pending for the rebuilt candidate");
    }
    const failed = acceptanceFailed(record);
    if (failed && !request.confirmAcceptanceFailed) {
      throw new CandidateActionError("Confirm merge with failed acceptance", "acceptance_failed_confirmation_required", request.candidateSha);
    }
    if (record.item.checks.outcome === "unavailable" && !request.confirmChecksUnavailable) {
      throw new CandidateActionError("Confirm merge with checks unavailable", "checks_unavailable_confirmation_required", request.candidateSha);
    }
    const { hostCheck } = record.item;
    const hostPassed = hostCheck?.boundary === "host" &&
      hostCheck.candidateSha === request.candidateSha && hostCheck.outcome === "passed";
    const { checks } = record.item;
    const partial = checks.outcome === "partial" && !isCleanCheck(checks) && !hostPassed ? checks : undefined;
    if (partial && !request.confirmPartialChecks) {
      throw new CandidateActionError("Confirm merge with skipped checks", "partial_checks_confirmation_required", request.candidateSha,
        partial.counts.skipped, partial.skips);
    }
    const reviewing = record.item.state === "reviewing";
    if (reviewing && !request.confirmUnreviewed) {
      throw new CandidateActionError("Confirm merge before coordinator review", "unreviewed_confirmation_required", request.candidateSha);
    }
    // A confirmation covers only the candidate it was given for, so such a click is never remembered.
    const confirmed = failed || partial !== undefined || reviewing || record.item.checks.outcome === "unavailable";
    const mergeClick = remembered ? record.mergeClick : confirmed ? undefined : {
      order: 1 + Math.max(0, ...records(project.id).map(other => other.mergeClick?.order ?? 0)), at: date(), tipSha: record.item.tipSha,
    };
    // Merges take the repository in click order. The lock alone would let a later click overtake an earlier one.
    const turn = Promise.withResolvers<void>();
    const { item } = startLanding(project, record, { mergeClick, failed, reviewing }, landTurns.get(project.id), turn.resolve);
    landTurns.set(project.id, turn.promise);
    return item;
  }

  /**
   * Sets the Task to landing and merges it once `after` has ended. `merged` settles when the branch and the Task
   * say what became of it, before checkouts are cleaned up.
   */
  function startLanding(project: Project, record: TaskRecord, click: {
    mergeClick?: TaskRecord["mergeClick"]; failed?: boolean; reviewing?: boolean;
  }, after?: Promise<void>, release?: () => void) {
    const taskId = record.item.id;
    const { mergeClick, failed = false, reviewing = false } = click;
    const prepared = update({
      ...record, mergeClick, checkoutPrepared: false, landOverride: failed ? "acceptance_failed" : reviewing ? "unreviewed" : undefined,
      suppressAcceptanceProof: record.acceptance ? failed || reviewing : undefined,
    }, { state: "landing", detail: undefined });
    const item = projectState.write(project.id, tx => {
      clearStalls(tx, record.item);
      return tx.task(prepared);
    });
    let landing: TaskRecord & { item: Landable } = { ...prepared, item: item as Landable };
    function saveUpdate(checkoutUpdate?: CheckoutUpdate) {
      landing = { ...landing, checkoutUpdate };
      db.tasks.set(project.id, taskId, landing);
    }
    const merged = Promise.resolve(after).then(async () => {
      await mutateWorktrees(project.path, async () => {
        if (stopped) return;
        // True when this Merge has nothing in the checkout and has not landed.
        async function settled(retrying: boolean) {
          const saved = landing.checkoutUpdate;
          if (saved) {
            const outcome = await recoverCheckout(landing, () => settleCheckoutUpdate(project.path, saved, retrying));
            if (!outcome || stopped) return false;
            saveUpdate();
          }
          const head = await landedTip(project, landing.item);
          if (head) await finishLanding(project, landing, head);
          return !head;
        }
        // An earlier attempt may have left its changes in the checkout.
        if (landing.checkoutUpdate && !await settled(true)) return;
        let result;
        try {
          result = await advanceCandidate(project, landing.item, () => saveUpdate(checkoutUpdate(landing.item)));
        } catch (error) {
          if (stopped || !await settled(false)) return;
          const head = await targetTip(project, landing.item).catch(() => undefined);
          if (head && head !== landing.item.targetSha) {
            rebuild(project, landing, head, true);
          } else {
            refuseLanding(landing, error instanceof ApiError ? error.message : "Could not merge the candidate. Check the registered checkout and target branch",
              error instanceof LandRefusal ? error.details : { kind: "other" });
          }
          return;
        }
        if (stopped) return;
        if (result.kind === "moved") rebuild(project, landing, result.targetSha, true);
        else await finishLanding(project, landing, landing.item.candidateSha);
      }, true).finally(release);
    });
    const done = merged.then(() => cleanupLandedCheckouts(project, check(project.id, taskId))).finally(() => {
      landings.delete(taskId);
      pump(project);
    });
    landings.set(taskId, done);
    void done.catch(error => console.error("Task merge failed", error));
    return { item, merged };
  }

  const inLine = (id: string, taskId: string) =>
    !!db.project(id).lineMerges?.some(line => line.entries.some(entry => entry.workItemId === taskId));

  /** Why the clicked line can't go on at this Task, as things are now. `below` is the entry before it in the list. */
  function lineStop(id: string, entry: LineEntry, below?: LineEntry): LineStop | undefined {
    const record = check(id, entry.workItemId);
    const { item, integrationId } = record;
    // A rebuild can repeat the commit. The attempt tells the two apart.
    if (item.candidateSha !== entry.candidateSha || integrationId !== entry.integrationId) {
      return stopAt(entry, "candidate_changed", `Task #${item.number} no longer has the candidate you clicked on`);
    }
    const lower = item.buildsOn && db.tasks.get(id, item.buildsOn.workItemId);
    // The list is the whole unmerged line: nothing below a Task may be left out.
    const listed = below ? item.buildsOn?.workItemId === below.workItemId && item.buildsOn.candidateSha === below.candidateSha :
      !item.buildsOn || lower?.item.state === "landed";
    if (!listed) return stopAt(entry, "candidate_changed", `The Tasks below #${item.number} are not the ones you clicked on`);
    const hold = lineHold(record, lower, stopping.has(item.id) || landings.has(item.id) || hostChecks.has(item.id) ||
      !!queuedMessages(id, item.id).length || db.pendingDecisionCards(id).some(({ card }) => card.workItemId === item.id));
    if (!hold) return;
    const code = hold.code === "confirmation_required" ? hold.code : hold.code === "base_changed" ? "candidate_changed" : "not_ready";
    return stopAt(entry, code, hold.reason);
  }

  /** What became of a Task whose merge has ended, unless it merged. */
  function landingStop(id: string, entry: LineEntry): LineStop | undefined {
    const { item } = check(id, entry.workItemId);
    if (item.state === "landed" && item.candidateSha === entry.candidateSha) return;
    const refusal = item.landRefusal;
    if (refusal?.candidateSha === entry.candidateSha) {
      return { ...stopAt(entry, "land_refused", refusal.reason), refusal: landRefusalDetailsSchema.safeParse(refusal).data };
    }
    if (stopped || item.state === "landing") return interrupted(entry);
    return stopAt(entry, "target_moved", `The target branch moved. Task #${entry.taskNumber} is being checked again`);
  }

  function finishLine(project: Project, { entries }: LineMerge, result: MergeLineResult) {
    // A stopping server leaves the line on record. The next start reports it.
    if (stopped) return result;
    const topId = entries.at(-1)!.workItemId;
    projectState.write(project.id, tx => {
      const saved = tx.project.lineMerges?.find(line => line.entries.at(-1)!.workItemId === topId);
      // The landing is the fact. Empty commits and failures preparing optional Board data
      // still belong to this update, including when a restart completes an older line.
      for (const { workItemId, taskNumber, candidateSha } of result.merged) {
        const upkeep = saved?.entries.find(entry => entry.workItemId === workItemId)?.upkeep;
        coordinator.upkeepWake(check(project.id, workItemId), upkeep ?? {
          merges: [{ taskNumber, candidateSha }], changedPaths: [], publicTests: [], recipes: [],
        });
      }
      tx.project.lineMerges = tx.project.lineMerges?.filter(line => line !== saved);
      tx.task(update(check(project.id, topId), { mergeLineResult: result }));
    });
    return result;
  }

  /** One Task after the other, each the way a single Merge lands it, without remembering or confirming anything. */
  async function mergeEntries(project: Project, line: LineMerge, after?: Promise<void>) {
    const merged: TaskCandidateRef[] = [];
    let stop: LineStop | undefined;
    for (const [index, entry] of line.entries.entries()) {
      try {
        // Nothing runs between the click and the first Task, so it starts in the click's own turn.
        stop = stopped ? interrupted(entry) : lineStop(project.id, entry, line.entries[index - 1]);
        if (!stop) {
          await startLanding(project, check(project.id, entry.workItemId), {}, index ? undefined : after).merged;
          stop = landingStop(project.id, entry);
        }
      } catch (error) {
        console.error("Merging a line failed", error);
        stop = stopAt(entry, "interrupted", `Merging Task #${entry.taskNumber} failed. Open the Task to see its state`);
      }
      if (stop) break;
      merged.push(refOf(entry));
    }
    return finishLine(project, line, { merged, ...(stop && { stopped: stop }), at: date() });
  }

  async function landLine(project: Project, taskId: string, { candidates }: LandLineRequest): Promise<MergeLineResult> {
    const { id } = project;
    const top = check(id, taskId).item;
    if (candidates.at(-1)!.workItemId !== taskId) throw new ApiError(400, "The list has to end with this Task");
    const line: LineMerge = { entries: candidates.map(({ workItemId, candidateSha }) => {
      const { item, integrationId } = check(id, workItemId);
      return { workItemId, taskNumber: item.number, candidateSha, integrationId };
    }) };
    if (line.entries.some(entry => inLine(id, entry.workItemId))) throw new ApiError(409, "This line is already being merged");
    const running = line.entries.find(entry => check(id, entry.workItemId).item.state === "landing");
    if (running) throw new ApiError(409, `Task #${running.taskNumber} is already being merged`);
    if (terminalStates.has(top.state)) {
      throw new ApiError(409, `Task #${top.number} ${top.state === "landed" ? "has already merged" : ended(top.state)}`);
    }
    // The click merges nothing unless every Task in it can merge now.
    const refused = line.entries.map((entry, index) => lineStop(id, entry, line.entries[index - 1])).find(Boolean);
    if (refused) return finishLine(project, line, { merged: [], stopped: refused, at: date() });

    projectState.write(id, tx => {
      tx.project.lineMerges = [...tx.project.lineMerges ?? [], line];
      for (const { workItemId } of line.entries) {
        // What an earlier click was told is out of date. A start must not take it for the outcome of this one.
        const record = check(id, workItemId);
        if (record.item.mergeLineResult || record.item.landRefusal) {
          tx.task(update(record, { mergeLineResult: undefined, landRefusal: undefined }));
        }
      }
    });
    // The line keeps one place among the project's Merges, so that no later click gets between its Tasks.
    const turn = Promise.withResolvers<void>();
    const previousTurn = landTurns.get(id);
    landTurns.set(id, turn.promise);
    const run = mergeEntries(project, line, previousTurn).finally(() => {
      turn.resolve();
      lineRuns.delete(run);
      pump(project);
    });
    lineRuns.add(run);
    return run;
  }

  /** A line that a stopped server was merging stays where it got to. The person is told and clicks again. */
  function reportLines(project: Project) {
    for (const line of db.project(project.id).lineMerges ?? []) {
      const merged: TaskCandidateRef[] = [];
      let stop: LineStop | undefined;
      for (const entry of line.entries) {
        const { item } = check(project.id, entry.workItemId);
        if (item.state === "landed" && item.candidateSha === entry.candidateSha) merged.push(refOf(entry));
        else {
          const refused = landingStop(project.id, entry);
          stop = refused?.code === "land_refused" ? refused : interrupted(entry);
          break;
        }
      }
      finishLine(project, line, { merged, ...(stop && { stopped: stop }), at: date() });
    }
  }

  function occupied(projectId: string) {
    return records(projectId).filter(({ item }) => active.has(item.id) ||
      (item.state === "waiting" && item.wait.reason === "approval")).length;
  }

  /** Told to the coordinator about a Task it created or changed, so that it doesn't call a queued one running. */
  function schedule(projectId: string, taskId: string) {
    const record = check(projectId, taskId);
    const { item } = record;
    if (item.state === "waiting") return `Not running, waiting: ${item.wait.detail}`;
    if (active.has(taskId)) {
      return queuedMessages(projectId, taskId).length ? "Running. It gets the message when its current turn ends." : "Running.";
    }
    if (item.state === "queued" || (canDispatchFollowUp(record) && hasFollowUp(record))) {
      const max = db.project(projectId).settings.maxConcurrentTasks;
      return occupied(projectId) < max ? "Not running yet. It starts by itself in a moment." :
        `Queued, not running: all ${max} places for running Tasks are taken. It starts by itself when one is free.`;
    }
    if (item.state !== "working") return `Not running: the Task is ${item.state}.`;
    return record.pendingReady ? "No further worker turn: it goes to Ready with your findings." :
      "No worker turn runs: the server is building and checking it.";
  }

  function pump(project: Project) {
    if (stopped) return;
    const id = project.id;
    const tasks = records(id);
    const max = db.project(id).settings.maxConcurrentTasks;
    let slots = max - occupied(id);
    const schedule = lines(id, tasks);
    let buildingOnUnmerged = tasks.some(record => schedule.stacked(record) && integrations.has(record.item.id));
    for (let record of schedule.queue()) {
      const taskId = record.item.id;
      if (stopping.has(taskId) || landings.has(taskId)) continue;
      if (active.has(taskId)) {
        if (record.item.state === "ready") checkBase(record);
        continue;
      }
      record = checkBase(record);
      const gating = record.item.state === "working" && !record.recoveryBlocked && record.pendingAcceptance?.revision === undefined
        ? record.pendingAcceptance : undefined;
      const replacement = record.acceptance && (gating || canStageRevision(record))
        ? acceptance.replacement(id, record.acceptance) : undefined;
      const integration = integrations.get(taskId);
      if (replacement && (!gating || replacement.state === "frozen")) {
        // Persist the replacement before stopping the older run so restart can resume it.
        record = projectState.write(id, tx => queueRevision(tx, record, replacement.version, gating?.tree));
        if (gating) integration?.controller.abort();
      }
      const { item } = record;
      const followUp = slots > 0 && canDispatchFollowUp(record) && hasFollowUp(record);
      if (integration) {
        if (followUp || item.state === "queued" || item.state === "cancelled") integration.controller.abort();
        continue;
      }
      if (item.state === "ready" && record.mergeClick?.remembered && !record.recoveryBlocked && !hostChecks.has(taskId)) {
        landRemembered(project, record);
        continue;
      }
      if (item.state === "working" && record.workerFinished && !record.recoveryBlocked && !hasFollowUp(record)) {
        // Confined checks, acceptance and revert controls all share the project's one build slot for a line.
        const stacked = schedule.stacked(record);
        if (stacked && buildingOnUnmerged) continue;
        if (record.pendingAcceptance) startAcceptance(project, record);
        else if (record.pendingReady) startReady(project, record);
        else {
          // Rebuild only once the clicks before this one are settled, so that each merge costs the others one rebuild.
          const ahead = record.mergeClick?.remembered && clickAhead(record);
          if (!ahead) startIntegration(project, item.id);
          else if (record.mergeClick!.afterTaskNumber !== ahead.number) {
            projectState.write(id, tx => tx.task(update({
              ...record, mergeClick: { ...record.mergeClick!, afterTaskNumber: ahead.number },
            }, { detail: `Waiting for #${ahead.number} to merge first` })));
          }
        }
        if (stacked && integrations.has(taskId)) buildingOnUnmerged = true;
        continue;
      }
      if (!item.baseSha && (item.state === "queued" || (item.state === "waiting" && item.wait.reason === "dependency"))) {
        const wait = dependencyWait(schedule.plan(item.targetBranch, item.dependsOn));
        if (wait) {
          if (item.state === "queued") {
            projectState.write(id, tx => {
              tx.task(update(record, { state: "waiting", wait }));
              if (wait.blocker) wake(tx, record, wait.detail);
            });
          } else if (item.state === "waiting" && (item.wait.detail !== wait.detail || item.wait.dependency?.code !== wait.dependency?.code)) {
            projectState.write(id, tx => refreshDependency(tx, record, wait));
          }
          continue;
        }
        if (item.state === "waiting") {
          record = update(record, { state: "queued" });
          projectState.write(id, tx => { clearStalls(tx, item); tx.task(record); });
        }
      }
      if (slots <= 0 || (!followUp && record.item.state !== "queued" && !(record.item.state === "working" && record.pendingFinish))) continue;
      const session = item.sessionId && store.getSession(item.sessionId);
      if (session && sessions.connected(session.id) && !["idle", "error"].includes(session.status)) continue;
      const runtime = Promise.resolve().then(() => dispatch(project, item.id)).finally(() => {
        active.delete(item.id);
        pump(project);
      });
      active.set(item.id, runtime);
      void runtime.catch(error => console.error("Task scheduler failed", error));
      slots--;
    }
  }

  async function cancel(project: Project, taskId: string, by: "person" | "coordinator" = "person") {
    const { id } = project;
    const record = check(id, taskId);
    if (record.item.state === "cancelled") return record.item;
    if (!cancellable.has(record.item.state) || stopping.has(taskId)) throw new ApiError(409, "Task cannot be cancelled");
    stopping.add(taskId);
    try {
      const item = projectState.write(id, tx => {
        for (const message of messages(id, taskId)) {
          if (message.delivery === "queued") tx.delivery({ ...message, delivery: "cancelled" });
        }
        settleQuestions(tx, record.item);
        clearStalls(tx, record.item);
        const cancelled = update({
          ...record, activeDelivery: undefined, pendingFinish: undefined, review: undefined, pendingReady: undefined,
        }, { state: "cancelled", detail: undefined });
        const item = tx.task(cancelled);
        db.outcomes.append(cancelled, date(), "cancelled");
        if (by === "person") noteTaskNews(tx.project, taskId, "cancelled");
        refreshDependents(tx, item);
        strandAbove(tx, item);
        return item;
      });
      const integration = integrations.get(taskId);
      integration?.controller.abort();
      if (item.sessionId) await sessions.close(item.sessionId);
      await Promise.all([active.get(taskId), integration?.done]);
      await sweepTemp(taskId);
      return check(id, taskId).item;
    } finally {
      stopping.delete(taskId);
      pump(project);
    }
  }

  async function discard(project: Project, taskId: string) {
    const { id } = project;
    const record = check(id, taskId);
    if (record.item.state === "discarded") return record.item;
    requireNoHostCheck(taskId);
    if (!discardable.has(record.item.state) || active.has(taskId) || landings.has(taskId) || stopping.has(taskId)) {
      throw new ApiError(409, "Task cannot be discarded");
    }
    stopping.add(taskId);
    try {
      await integrations.get(taskId)?.done;
      await cleanupIntegration(project, record.integrationId);
      if (record.item.sessionId) await sessions.close(record.item.sessionId);
      if (record.item.baseSha) {
        try {
          await openTaskWorktree(project, record.item);
          await discardWorktree(project.path, taskId, true);
        } catch (error) {
          if (!(error instanceof WorktreeError) || error.status !== 404) throw error;
          const ref = taskRef(record.item);
          if (await gitLine(project.path, "rev-parse", "--verify", ref).catch(() => undefined)) {
            await gitLine(project.path, "branch", "-D", "--", record.item.branch);
          }
        }
      }
      const discarded = projectState.write(id, tx => {
        for (const message of messages(id, taskId)) if (message.delivery === "queued") tx.delivery({ ...message, delivery: "cancelled" });
        settleQuestions(tx, record.item);
        clearStalls(tx, record.item);
        const discarded = update({ ...record, activeDelivery: undefined, pendingFinish: undefined, integrationId: undefined }, {
          state: "discarded", detail: undefined,
        });
        const item = tx.task(discarded);
        db.outcomes.append(discarded, date(), "discarded");
        // Only the person can discard.
        noteTaskNews(tx.project, taskId, "discarded");
        refreshDependents(tx, item);
        if (!goneStates.has(record.item.state)) strandAbove(tx, item);
        return item;
      });
      await sweepTemp(taskId);
      return discarded;
    } finally {
      stopping.delete(taskId);
      pump(project);
    }
  }

  /** The coordinator's choice after the Task below ended. Only this Task's own changes go to the branch. */
  async function moveToBranch(project: Project, taskId: string) {
    const { id } = project;
    const stranded = () => {
      const record = check(id, taskId);
      const { item } = record;
      if (closedStates.has(item.state) || stopping.has(taskId)) {
        throw new ApiError(409, `Task #${item.number} is ${item.state} and cannot move`);
      }
      if (!item.buildsOn) throw new ApiError(409, `Task #${item.number} does not build on another Task`);
      const lower = check(id, item.buildsOn.workItemId).item;
      if (!goneStates.has(lower.state)) {
        throw new ApiError(409, `Task #${lower.number} below is still alive. Task #${item.number} follows it. ` +
          "Only a discarded, cancelled or failed Task can be left behind");
      }
      if (record.recoveryBlocked || record.workerMove) throw new ApiError(409, "Repair the Task worktree and restart the server first");
      if (active.has(taskId) && item.state === "waiting") throw new ApiError(409, "The Task is starting. Try again in a moment");
      return record;
    };
    stranded();
    // An obsolete build may still be moving the checkout. Let it finish before choosing what to move.
    const integration = integrations.get(taskId);
    integration?.controller.abort();
    await integration?.done;
    const found = stranded();
    const moved = projectState.write(id, tx => {
      clearStalls(tx, found.item);
      const record = update({ ...found, replaying: true, approval: undefined }, { buildsOn: undefined, mergeFirst: undefined });
      // A turn that runs, or was cut short, is finished first. Its integration then moves the result.
      const held = record.activeDelivery || record.pendingFinish || active.has(taskId) || record.unfinished || record.loadInterrupted ||
        (record.item.state === "waiting" && record.item.wait.reason !== "dependency");
      return held ? tx.task(record) : replay(tx, record).item;
    });
    pump(project);
    return moved;
  }

  function activity(project: Project, record: TaskRecord, event: AgentEvent, mode: SessionMode | undefined) {
    const { item } = record;
    if (closedStates.has(item.state)) return;
    if (event.kind === "status" && ["idle", "running", "awaiting_approval"].includes(event.status)) {
      // Startup, resume and live permission changes publish the verified adapter mode.
      const effectiveMode = mode?.available.find(option => option.id === mode.currentId);
      if (effectiveMode && (effectiveMode.id !== item.effectiveMode?.id || effectiveMode.name !== item.effectiveMode.name)) {
        const { id, name } = effectiveMode;
        projectState.write(project.id, tx => tx.task(update(record, { effectiveMode: { id, name } })));
      }
      if (event.status === "idle") queueMicrotask(() => pump(project));
      return;
    }
    if (!isTurnActivity(event)) return;
    if (item.state !== "working" || record.workerFinished) return;
    const last = item.lastActivityAt ? Date.parse(item.lastActivityAt) : 0;
    if (!item.stall && now() - last < 1000) return;
    projectState.write(project.id, tx => { clearStalls(tx, item); tx.task(update(record, { lastActivityAt: date() })); });
  }

  function scanWorkerEvent(record: TaskRecord, event: AgentEvent) {
    const { id, projectId } = record.item;
    if (record.packageExposed || event.kind === "turn_end" || event.kind === "user_message" || event.kind === "status") {
      workerEventTails.delete(id);
    }
    if (record.packageExposed || event.kind === "user_message") return record;
    let exposed = Object.values(event).some(value => exposesPackage(typeof value === "string" ? value : JSON.stringify(value) ?? ""));
    if (!exposed && (event.kind === "agent_message" || event.kind === "agent_thought")) {
      const prior = workerEventTails.get(id);
      const text = (prior?.id === event.messageId ? prior.text : "") + event.text;
      exposed = exposesPackage(text);
      if (event.kind === "agent_message" && event.final) workerEventTails.delete(id);
      else workerEventTails.set(id, { id: event.messageId, text: text.slice(-4096) });
    }
    if (!exposed || !record.acceptance) return record;
    workerEventTails.delete(id);
    const updated = update({ ...check(projectId, id), packageExposed: true }, {});
    projectState.write(projectId, tx => tx.task(updated));
    return updated;
  }

  function refreshWait(tx: ProjectStateWrite, record: TaskRecord) {
    const { item } = record;
    if (closedStates.has(item.state) || item.state === "reviewing" || record.pendingReady || record.pendingAcceptance) return;
    const open = projectState.cards(item.projectId, item.id).filter(entry =>
      (entry.card.kind === "approval" || entry.card.kind === "question") && !entry.card.resolution);
    const pending = open.find(entry => entry.card.kind === "approval") ?? open[0];
    if (pending) {
      const reason = pending.card.kind === "approval" ? "approval" : "input";
      if (item.state === "waiting" && item.wait.reason === reason) return;
      clearStalls(tx, item);
      tx.task(update(record, { state: "waiting", wait: waiting(reason,
        reason === "approval" ? "Waiting for an approval option" : "Waiting for the person's answer", { kind: "user" }) }));
    } else if (item.state === "waiting" && item.wait.reason !== "dependency") {
      clearStalls(tx, item);
      tx.task(update(record, { state: active.has(item.id) || record.pendingFinish || record.workerFinished ? "working" : "queued", lastActivityAt: date() }));
    }
  }

  async function reconcile(project: Project, activityMs: number) {
    await skips.sweep(project);
    const merged: TaskRecord[] = [];
    for (const saved of records(project.id)) {
      if (stopped) return;
      // Resolving an earlier landing may have changed the pins or paused this Task.
      let record = check(project.id, saved.item.id);
      // Older records carry the watchdog alert only in conversation history.
      if (["working", "waiting", "ready"].includes(record.item.state)) {
        const alert = projectState.cards(project.id, record.item.id).find(({ card }) =>
          card.kind === "task_stalled" && !card.clearedAt)?.card;
        if (alert?.kind === "task_stalled" && !record.item.stall) {
          record.item.stall = { reason: alert.reason, since: alert.since };
          projectState.write(project.id, tx => tx.task(record));
        }
      }
      if (record.hostCheckId) {
        await removeHostCheck(record.hostCheckId).catch(() => console.error("Could not remove the interrupted host check checkout"));
        record = update({ ...record, hostCheckId: undefined }, {
          hostCheckRunning: undefined,
          ...(record.item.state === "ready" && {
            detail: "The server restarted before saving a host check result. The Task is still ready. Review the candidate and run the host check again.",
          }),
        });
        projectState.write(project.id, tx => tx.task(record));
      }
      const interrupted = record.item.state === "landing";
      if (interrupted || record.checkoutUpdate) {
        const landing = { ...record, item: record.item as Landable };
        // An earlier version saved the update only after Git had made it, so a kill in between left no trace.
        // Without one the files may be the person's own. Put back an exact match and ask for nothing else.
        const unsure = interrupted && !record.checkoutUpdate && record.checkoutPrepared === undefined;
        if (unsure || record.checkoutPrepared) landing.checkoutUpdate ??= checkoutUpdate(landing.item);
        const settle = () => settleSaved(project, landing);
        // After an earlier refusal the person already knows what to do.
        const outcome = unsure || !interrupted ? await settle().catch(() => null) : await recoverCheckout(landing, settle);
        if (stopped) return;
        const current = interrupted || (["ready", "reviewing"].includes(record.item.state) &&
          record.checkoutUpdate?.candidateSha === record.item.candidateSha);
        if (current && (outcome || unsure)) {
          const head = await landedTip(project, landing.item);
          if (head) {
            await finishLanding(project, landing, head);
            if (stopped) return;
            merged.push(check(project.id, landing.item.id));
            continue;
          }
          // A click that already waited keeps waiting. So does one that a moved target would have sent back.
          const tip = await targetTip(project, landing.item).catch(() => undefined);
          rebuild(project, { ...landing, checkoutUpdate: undefined }, undefined,
            record.mergeClick?.remembered || (tip !== undefined && tip !== landing.item.targetSha));
          record = check(project.id, record.item.id);
        } else if (outcome) {
          record = { ...record, checkoutUpdate: undefined };
          db.tasks.set(project.id, record.item.id, record);
        } else if (interrupted) {
          continue;
        }
      }
      if (record.workerMove && !closedStates.has(record.item.state)) {
        try {
          const move = await moveWorker(project, record.item, record.workerMove);
          record = movedWorker(record.recoveryBlocked
            ? update({ ...record, recoveryBlocked: undefined }, { state: "working", detail: undefined }) : record, move);
        } catch {
          projectState.write(project.id, tx => tx.task(update({ ...record, recoveryBlocked: true }, {
            state: "interrupted", detail: "Could not recover the worker checkout move. Check the Task worktree and restart the server.",
          })));
          continue;
        }
      }
      const { item } = record;
      if (item.state === "landed" || item.state === "failed") await closeWorker(item);
      if (item.state === "landed") merged.push(record);
      if (closedStates.has(item.state)) continue;
      if (item.worktreeId) {
        try {
          await openTaskWorktree(project, item);
          await verifyTaskBase(project, item);
          if (record.workerFinished || item.state === "ready" || item.state === "reviewing") {
            const tip = await gitLine(project.path, "rev-parse", "--verify", taskRef(item));
            if (item.tipSha !== tip) throw new ApiError(409, "The worker branch moved while the server was stopped");
          }
        } catch {
          projectState.write(project.id, tx => tx.task(update({ ...record, recoveryBlocked: true }, {
            state: "interrupted", detail: "Task worktree or Git evidence could not be verified after restart",
          })));
          continue;
        }
      }
      if (record.recoveryBlocked) {
        // A move that stopped on the checkout is tried again. Nothing else starts without the person.
        record = update({ ...record, recoveryBlocked: undefined }, record.replaying && record.workerFinished
          ? { state: "working", detail: undefined }
          : { detail: "Task worktree verified. Resume or send a message to continue" });
        projectState.write(project.id, tx => tx.task(record));
      }
      if (item.state === "working" && (!item.phase || (record.pendingAcceptance && !item.acceptanceActivity))) {
        // Pending gates saved by earlier versions can resume with their activity exposed.
        record = update(record, {});
        projectState.write(project.id, tx => tx.task(record));
      }
      if (record.acceptance && !record.acceptanceResult && (item.state === "ready" || item.state === "reviewing")) {
        // Tasks already checked by 17.2 have no acceptance report yet.
        const tree = await gitLine(project.path, "rev-parse", "--verify", `${item.candidateSha}^{tree}`).catch(() => undefined);
        if (tree && record.integrationId) {
          const next = { ...record, workerFinished: true, integrationAttempt: (record.integrationAttempt ?? 1) + 1 };
          projectState.write(project.id, tx => tx.task(queueAcceptance(next, tree)));
        } else {
          rebuild(project, record, undefined, record.mergeClick?.remembered);
        }
        continue;
      }
      if (record.pendingReady?.falsify && record.integrationId) {
        await discardSnapshotWorktree(project.path, `integration-${record.integrationId}-control`)
          .catch(() => console.error("Could not remove the interrupted falsification checkout"));
      }
      if (record.activeDelivery || (item.state === "working" && !record.workerFinished && !record.pendingFinish)) {
        projectState.write(project.id, tx => {
          clearStalls(tx, item);
          // The worker never got this conflict repair, so its turn can still start by itself.
          const undelivered = record.conflictRepair && !record.activeDelivery;
          tx.task(update({ ...record, activeDelivery: undefined, unfinished: record.activeDelivery ? true : record.unfinished },
            undelivered ? { state: "queued" } : {
            state: "interrupted", detail: "Worker turn interrupted by a server restart",
          }));
        });
      }
    }
    // Deleting installed dependencies can take a while, and nobody has to wait for it.
    const cleanup = (async () => {
      for (const record of merged) if (!stopped) await cleanupLandedCheckouts(project, record);
    })().finally(() => cleanups.delete(cleanup));
    cleanups.add(cleanup);
    // Every Merge that was under way has been settled above.
    reportLines(project);
    // In particular, never release an obsolete review as "not reviewed" on restart.
    for (const record of records(project.id)) checkBase(record);
    watchReviews(project, activityMs);
  }

  function watchReviews(project: Project, activityMs: number) {
    if (stopped) return;
    const id = project.id;
    const { conversation, turn: activeTurn } = db.project(id);
    const selected = conversation.coordinator;
    const limited = quotaHolds(id);
    for (let record of records(id)) {
      if (record.item.state !== "reviewing" || limited || changedBelow(record.item)) continue;
      let { review } = record;
      if (review?.stopped) continue;
      const finish = (code: NotReviewedCode) => projectState.write(id, tx => scheduleReady(tx, record, notReviewed(code), false));
      if (review && !review.sessionId && coordinator.reviewStartPending(id)) continue;
      if (review && !review.sessionId && selected?.sessionId && sessions.connected(selected.sessionId) &&
          !["error", "interrupted", "closed"].includes(selected.status)) {
        review = { ...review, sessionId: selected.sessionId };
        record = { ...record, review };
        db.tasks.set(id, record.item.id, record);
      }
      if (selected?.status === "interrupted" && selected.sessionId === review?.sessionId) {
        finish("coordinator_interrupted");
        continue;
      }
      if (selected?.status === "error" && (!review?.sessionId || selected.sessionId === review.sessionId)) {
        finish("coordinator_failed");
        continue;
      }
      if (!review?.sessionId || selected?.sessionId !== review.sessionId || !sessions.connected(review.sessionId)) {
        finish("coordinator_unavailable");
        continue;
      }
      const turn = db.turns.get(id, review.turnId);
      if (turn?.state === "interrupted") {
        finish("review_interrupted");
        continue;
      }
      const running = turn?.state === "running" ? turn :
        turn?.state === "queued" && activeTurn ? db.turns.get(id, activeTurn.id) : undefined;
      const stalled = running?.state === "running" && now() - (running.stallCancelAt ?? running.lastActivityAt ?? now()) >= activityMs;
      if (turn && turn.state !== "complete" && !stalled) continue;
      if (review.nudged) {
        finish(stalled ? "no_activity" : "no_verdict");
      } else {
        projectState.write(id, tx => {
          const turnId = reviewWake(project, record, true);
          tx.task({ ...record, review: { ...review, turnId, nudged: true } });
        });
      }
      if (stalled && running.id === turn?.id) cancelStalledReview(project, running.id, review.sessionId);
    }
    pump(project);
  }

  function watchdog(project: Project, timings: { activityMs: number; waitingMs: number; readyMs: number }) {
    watchReviews(project, timings.activityMs);
    const id = project.id;
    for (const record of records(id)) {
      const { item } = record;
      const threshold =
        item.state === "working" && !record.workerFinished ? ["no_activity", item.lastActivityAt ?? item.updatedAt, timings.activityMs] as const :
        // A dependency wait is owed only by its prerequisite, which has its own signals; a blocked one wakes the coordinator.
        item.state === "waiting" && item.wait.reason !== "dependency" ? ["waiting_overdue", item.wait.since, timings.waitingMs] as const :
        item.state === "ready" ? ["ready_overdue", record.readyAt ?? item.updatedAt, timings.readyMs] as const : undefined;
      if (!threshold) continue;
      const [reason, since, limit] = threshold;
      if (now() - Date.parse(since) < limit || projectState.cards(id, item.id).some(({ card }) =>
        card.kind === "task_stalled" && card.reason === reason && !card.clearedAt)) continue;
      projectState.write(id, tx => {
        tx.card({ kind: "task_stalled", ...cardFields(item), reason, since });
        tx.task({ ...record, item: { ...item, stall: { reason, since } } });
        if (reason === "no_activity") wake(tx, record, "Worker has stopped reporting activity");
      });
    }
  }

  /** Only the exact running review turn counts. Other coordinator work leaves that Task static. */
  function boardContext(record: TaskRecord): BoardM8TaskContext {
    const { item, review } = record;
    const running = (id?: string) => !!id && sessions.connected(id) && store.getSession(id)?.status === "running";
    if (item.state !== "ready") {
      if (stopped || stopping.has(item.id) || item.stall || item.acceptance?.stalled) return { executing: false };
      if (item.state === "reviewing") {
        return { executing: !!review && running(review.sessionId) && db.project(item.projectId).turn?.id === review.turnId };
      }
      if (item.state === "landing") return { executing: landings.has(item.id) };
      return { executing: record.workerFinished ? integrations.has(item.id) :
        !!record.activeDelivery && running(item.sessionId) };
    }
    return {
      ...(item.stall?.reason === "ready_overdue" && { readyOverdueSince: item.stall.since }),
      ...(acceptanceFailed(record) && { acceptanceFailed: true }),
      ...((item.mergeFirst || hasFollowUp(record) || (record.acceptanceRebuild && !record.acceptanceRebuild.decision) ||
        stopping.has(item.id) || landings.has(item.id)) && { mergeBlocked: true }),
    };
  }

  return {
    check, records, occupied, schedule, prepare, boardContext, queue, queuedRoute, reassign, cancel, discard, moveToBranch, rebaseRetest, land, landLine, takeBackMerge, activity, refreshWait, reconcile, watchdog, pump,
    sweepTemp,
    setWorkerCommitMessage, updateCommitMessage, runHostCheck, approveCandidate, requestRework, decideAcceptance, retryAcceptance, stageAcceptanceCheck, watchReviews, guardWorkerText, scanWorkerEvent,
    stop() {
      stopped = true;
      const checks = [...integrations.values(), ...hostChecks.values()];
      for (const { controller } of checks) controller.abort();
      return Promise.allSettled([...active.values(), ...landings.values(), ...lineRuns, ...cleanups, ...checks.map(run => run.done)]);
    },
    fromSession: (id: string, sessionId: string) => db.tasks.byField(id, "$.item.sessionId", sessionId)[0],
    async candidateDiff(project: Project, taskId: string) {
      const { item, integrationAttempt, integrationId } = check(project.id, taskId);
      const { candidateSha, targetSha, diffFlags, checks, hostCheck, falsification } = item;
      if (!candidateSha || !targetSha) throw new ApiError(409, "Task has no integration candidate");
      const cases = integrationId && db.checkResults.get(taskId, candidateSha, integrationId);
      const caseFailureKinds = cases ? { assertion: 0, error: 0, unknown: 0 } : undefined;
      if (cases && caseFailureKinds) {
        for (const result of cases) {
          if (result.status === "failed") caseFailureKinds[result.failureKind ?? "unknown"]++;
        }
      }
      return {
        workItemId: taskId, candidateSha, targetSha, buildsOn: item.buildsOn, attempt: integrationAttempt ?? 1, attemptId: integrationId ?? null,
        ...taskDiffLimit, ...await candidatePatch(project, targetSha, candidateSha, sessions.redactTaskPatch),
        diffFlags: diffFlags ?? null,
        checks: checkSummary(checks, candidateSha), caseFailureKinds,
        hostCheck: checkSummary(hostCheck, candidateSha),
        falsification: falsification ? {
          outcome: falsification.outcome, counts: falsification.counts, finishedAt: falsification.finishedAt,
        } : null,
      };
    },
    async detail(project: Project, taskId: string) {
      const { id } = project;
      const { revision } = db.project(id);
      const { item: workItem } = check(id, taskId);
      const cards = projectState.cards(id, taskId);
      const thread = messages(id, taskId);
      const { below, changed } = recordedLine(workItem, taskId => db.tasks.get(id, taskId));
      const baseSha = !changed && below.at(-1)?.item.targetSha;
      const unfinished = await unfinishedDiff(project, check(id, taskId), sessions.redactTaskPatch);
      const diff = unfinished?.patch ?? await taskDiff(project, workItem, sessions.redactTaskPatch);
      const candidateSha = workItem.candidateSha;
      const cumulative = baseSha && candidateSha ? await taskDiff(project, { ...workItem, targetSha: baseSha }, sessions.redactTaskPatch) : null;
      const legacy = await legacyHistory(project, workItem, sessions.redactTaskPatch).catch(() => undefined);
      return { revision, workItem, cards, messages: thread, diff, ...legacy,
        ...(unfinished && { unfinished: true as const, ...(unfinished.truncated && { diffTruncated: true as const }) }),
        ...(baseSha && candidateSha && cumulative !== null && { lineDiff: { baseSha, candidateSha, diff: cumulative } }) };
    },
    resume(project: Project, record: TaskRecord) {
      if (record.item.state !== "interrupted") throw new ApiError(409, "Task is not interrupted");
      acceptsMessages(record);
      if (record.integrationBlocked) throw new ApiError(409, "Send a message to continue after the integration failure");
      projectState.write(project.id, tx => tx.task(update({ ...record, workerFinished: false, loadInterrupted: undefined },
        { state: "queued", detail: undefined })));
      pump(project);
    },
  };
}
