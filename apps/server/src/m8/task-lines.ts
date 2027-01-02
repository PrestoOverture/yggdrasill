import {
  isCleanCheck, MAX_UNMERGED_LINE, type DependencyWait, type MergeLine, type TaskCandidateRef, type WorkItem, type WorkItemWaitBlocker,
} from "@ygg/protocol";
import { acceptanceFailed } from "../acceptance/task-evidence.js";
import type { TaskRecord } from "../store/m8.js";

const maxBuildingOnUnmerged = 6;

type Dependency = { workItemId: string; taskNumber: number };
type Hold = { dependency: DependencyWait; detail: string; blocker?: WorkItemWaitBlocker };
export type DependencyPlan = { wait?: Hold; buildsOn?: TaskCandidateRef };

const ref = ({ id, number }: WorkItem): Dependency => ({ workItemId: id, taskNumber: number });

function hold(task: Dependency, code: DependencyWait["code"], detail: string): DependencyPlan {
  return { wait: { dependency: { ...task, code }, detail } };
}

export function passedCandidate(record: TaskRecord) {
  const { item, acceptanceResult: result } = record;
  return item.state === "ready" && isCleanCheck(item.checks) &&
    item.checks.candidateSha === item.candidateSha && item.reviewVerdict?.outcome === "approved" &&
    (!record.acceptance || (!acceptanceFailed(record) && result?.candidateSha === item.candidateSha &&
      result.targetSha === item.targetSha && result.integrationId === record.integrationId));
}

/** A Task that ended, or gave up on its checks, can't be built on. A later message can revive only the latter. */
export function stoppedState({ item, integrationBlocked }: TaskRecord) {
  const state = item.state === "interrupted" && integrationBlocked ? "failed" : item.state;
  if (state === "failed" || state === "cancelled" || state === "discarded") return state;
}

/** The nearest unmerged Task below that stopped, if any. */
export function stoppedBelow(item: WorkItem, get: (id: string) => TaskRecord | undefined) {
  let current = item;
  while (current.buildsOn) {
    const lower = get(current.buildsOn.workItemId);
    if (!lower || lower.item.state === "landed") return;
    const state = stoppedState(lower);
    if (state) return { item: lower.item, state };
    current = lower.item;
  }
}

/** Follow only recorded, exact parents. A common ancestor does not put siblings on the same line. */
export function recordedLine(item: WorkItem, get: (id: string) => TaskRecord | undefined) {
  const below: TaskRecord[] = [];
  let current = item;
  while (current.buildsOn) {
    const pin = current.buildsOn;
    const lower = get(pin.workItemId);
    if (!lower || lower.item.number >= current.number || lower.item.targetBranch !== item.targetBranch ||
        lower.item.candidateSha !== pin.candidateSha || (lower.item.state !== "landed" && current.targetSha &&
          current.targetSha !== pin.candidateSha)) return { below, changed: pin };
    if (lower.item.state === "landed") break;
    below.push(lower);
    current = lower.item;
  }
  return { below };
}

type LineHoldCode = Extract<MergeLine, { enabled: false }>["code"];
export type LineHold = { code: LineHoldCode; reason: string };

/**
 * Why one Task of a line can't merge in the click that covers the line, from the Task and the one it builds on.
 * `busy` adds what other records and the running server know about it.
 */
export function lineHold(record: TaskRecord, lower: TaskRecord | undefined, busy: boolean): LineHold | undefined {
  const { item } = record;
  const held = (code: LineHoldCode, reason: string) => ({ code, reason: `Task #${item.number} ${reason}` });
  const pin = item.buildsOn;
  if (pin && (!lower || lower.item.candidateSha !== pin.candidateSha || lower.item.targetBranch !== item.targetBranch ||
      (lower.item.state !== "landed" && item.targetSha && item.targetSha !== pin.candidateSha))) {
    return held("base_changed", "needs a rebuild on the Task below");
  }
  if (item.state === "reviewing") return held("not_approved", "is still under review");
  if (item.state === "landing") return held("busy", "is being merged");
  if (item.state === "landed") return held("not_ready", "has already merged");
  if (item.state !== "ready") return held("not_ready", "is not Ready");
  if (busy || item.hostCheckRunning || record.pendingAcceptance || record.recoveryBlocked || record.mergeClick?.remembered) {
    return held("busy", "has a message, a decision or a check that is still open");
  }
  // A line's click carries no confirmation to any of its Tasks.
  if (acceptanceFailed(record) || (record.acceptanceRebuild && !record.acceptanceRebuild.decision)) {
    return held("confirmation_required", "has an acceptance result that needs your decision. Merge it by itself");
  }
  if (!isCleanCheck(item.checks)) {
    return held("confirmation_required", "does not have fully passed checks. Merge it by itself");
  }
  if (item.reviewVerdict?.outcome !== "approved") return held("not_approved", "has no approving review");
  if (!passedCandidate(record)) return held("not_ready", "has no passed acceptance for this candidate");
}

/** What a Ready Task on unmerged work offers: merging it with all unmerged Tasks below it, or why not. */
export function lineOffer(record: TaskRecord, get: (id: string) => TaskRecord | undefined,
  busy: (record: TaskRecord) => boolean): MergeLine | undefined {
  if (record.item.state !== "ready" || !record.item.mergeFirst) return;
  const { below, changed } = recordedLine(record.item, get);
  if (changed) {
    return { enabled: false, taskNumber: changed.taskNumber, code: "base_changed",
      reason: `Task #${changed.taskNumber} changed. The Tasks above it need a rebuild` };
  }
  const line = [...below.reverse(), record];
  if (line.length < 2 || line.length > MAX_UNMERGED_LINE) return;
  for (const member of line) {
    const pin = member.item.buildsOn;
    const hold = lineHold(member, pin && get(pin.workItemId), busy(member));
    if (hold) return { enabled: false, taskNumber: member.item.number, ...hold };
  }
  return { enabled: true, candidates: line.map(({ item }) => {
    const mergeNote = item.reviewVerdict?.mergeNote;
    return {
      workItemId: item.id, taskNumber: item.number, candidateSha: item.candidateSha!, title: item.title,
      subject: item.commit?.subject ?? item.title, ...(mergeNote && { mergeNote }),
    };
  }) };
}

/** Follow Task identities even when a candidate has already been withdrawn or replaced. */
export function builtAbove(records: readonly TaskRecord[], root: WorkItem) {
  const affected = new Set([root.id]);
  // Dependencies always point to earlier Tasks. Landed work is independent of later changes.
  return records.filter(({ item }) => {
    if (!item.buildsOn || !affected.has(item.buildsOn.workItemId) ||
        ["cancelled", "discarded", "landed", "failed"].includes(item.state)) return false;
    affected.add(item.id);
    return true;
  });
}

export function taskLines(records: readonly TaskRecord[], busy: (record: TaskRecord) => boolean) {
  const byId = new Map(records.map(record => [record.item.id, record]));
  const get = (id: string) => byId.get(id);
  const unmerged = (id: string) => get(id)?.item.state !== "landed";
  const stacked = ({ item }: TaskRecord) => item.buildsOn ? unmerged(item.buildsOn.workItemId) :
    !item.baseSha && item.dependsOn.some(unmerged);

  function plan(branch: string, dependsOn: readonly string[], movingId?: string): DependencyPlan {
    const prerequisites = dependsOn.map(id => get(id)!);
    const pending = prerequisites.filter(({ item }) => item.state !== "landed");
    if (!pending.length) return {};
    for (const record of pending) {
      const { item } = record;
      const state = stoppedState(record);
      if (state) {
        return { wait: {
          dependency: { ...ref(item), code: "blocked" }, blocker: { ...ref(item), state },
          detail: `Waiting for #${item.number} to merge. Prerequisite #${item.number} ${state}`,
        } };
      }
    }
    // Dependencies can only name earlier Tasks, so only the newest could contain all the others.
    const top = pending.reduce((a, b) => a.item.number > b.item.number ? a : b);
    const { below, changed } = recordedLine(top.item, get);
    if (changed) return hold(changed, "changed", `Waiting for #${changed.taskNumber} to be checked again`);
    const line = [top, ...below];
    for (const record of new Set([...pending, ...below])) {
      const { item } = record;
      if (item.targetBranch !== branch || (item.state === "ready" && !passedCandidate(record))) {
        return hold(ref(item), "merge", `Waiting for #${item.number} to merge`);
      }
      if (item.state !== "ready" || item.hostCheckRunning || record.pendingAcceptance || record.recoveryBlocked ||
          record.mergeClick || (record.acceptanceRebuild && !record.acceptanceRebuild.decision) || busy(record)) {
        return hold(ref(item), "ready", `Waiting for #${item.number} to be ready`);
      }
    }
    const sibling = pending.find(record => !line.includes(record));
    if (sibling) return hold(ref(sibling.item), "merge", `Waiting for #${sibling.item.number} to merge into one line`);
    const root = line.at(-1)!.item;
    if (root.baseBehindBy && prerequisites.length !== pending.length) {
      return hold(ref(root), "changed", `Waiting for #${root.number} to be checked on the merged work`);
    }
    const buildsOn = { ...ref(top.item), candidateSha: top.item.candidateSha! };
    if (line.length >= MAX_UNMERGED_LINE) {
      return { buildsOn, ...hold(ref(root), "line_full", `The line is full. Waiting for #${root.number} to merge`) };
    }
    const count = records.filter(record => record.item.id !== movingId && record.item.buildsOn && stacked(record) &&
      !["failed", "cancelled", "discarded", "landed"].includes(record.item.state)).length;
    if (count >= maxBuildingOnUnmerged) {
      return { buildsOn, ...hold(ref(top.item), "project_full", "Six Tasks already build on unmerged work. Waiting for a project slot") };
    }
    return { buildsOn };
  }

  return {
    plan, stacked,
    // Stable within each group, including worker follow-ups.
    queue: () => [...records.filter(record => !stacked(record)), ...records.filter(stacked)],
  };
}
