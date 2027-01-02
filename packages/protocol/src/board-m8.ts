import { z } from "zod";
import { acceptanceRunSummarySchema } from "./acceptance.js";
import { checkHealthSchema, reportProblemSchema, type CheckHealth } from "./board.js";
import type { BoardScene } from "./board-scene.js";
import { approvalContext, approvalOptionSchema, toolKindSchema } from "./events.js";
import { landWorkItemRequestSchema } from "./m8-api.js";
import type { ConversationCardEntry } from "./project-conversation.js";
import {
  checkSkipsSchema, dependencyWaitSchema, isCleanCheck, mergeLineResultSchema, mergeLineSchema, taskCandidateRefSchema,
  gitShaSchema, mergeFallbackSchema, pendingMergeSchema, reviewBlockerSchema, workItemCandidateDiffFlagsSchema, workItemCheckCountsSchema, workItemReviewVerdictSchema,
  workItemWaitBlockerSchema, type WorkItem,
} from "./work-items.js";

// Board mode (M12): the M8 section of a BoardScene. See board-format §4.7.

const id = z.string().min(1);
const availabilitySchema = z.union([
  z.object({ enabled: z.literal(true), disabledReason: z.null() }),
  z.object({ enabled: z.literal(false), disabledReason: z.string() }),
]);
const available = { enabled: true, disabledReason: null } as const;

/** Merge confirmations a Ready Task can require on the Board. `confirmUnreviewed` stays in the Task panel. */
export const boardMergeConfirmationSchema = z.enum([
  "confirmAcceptanceFailed", "confirmChecksUnavailable", "confirmPartialChecks",
]);
const mergeParamsSchema = z.strictObject({
  ...landWorkItemRequestSchema.omit({ confirmUnreviewed: true }).shape, workItemId: id,
});
// POST /conversation/cards/:cardId/approval {optionId}
const approvalCode = z.object({ code: z.literal("resolve_approval"), params: z.strictObject({ cardId: id, optionId: id }) });
// POST /conversation/cards/:cardId/answer {text}; the person supplies the text.
const questionCode = z.object({ code: z.literal("answer_question"), params: z.strictObject({ cardId: id }) });
// POST /tasks/:workItemId/land {candidateSha, confirm…}
const mergeCode = z.object({ code: z.literal("merge_task"), params: mergeParamsSchema });
// Renderer state: open the Task panel, optionally on its Diff tab.
const openTaskCode = z.object({
  code: z.literal("open_task"), params: z.strictObject({ workItemId: id, tab: z.literal("diff").optional() }),
});

/** Intent codes for the existing M8 write routes. None is keyed by a feature. */
export const boardM8IntentCodeSchema = z.discriminatedUnion("code", [approvalCode, questionCode, mergeCode, openTaskCode]);
export const boardM8IntentSchema = boardM8IntentCodeSchema.and(availabilitySchema);
const openTaskIntentSchema = openTaskCode.and(availabilitySchema);

const taskRefSchema = z.object({
  workItemId: id, number: z.int().positive(), label: z.string(), title: z.string(), openIntent: openTaskIntentSchema,
});
const decisionFields = z.object({
  cardId: id,
  /** Board features this decision is linked to: the Task's declared featureIds, then observed ones. Empty when unscoped. */
  featureIds: z.array(id),
  /** One line for L0: "Task #3 · …" or "Coordinator · …". */
  text: z.string(),
  /** When the card came in. */
  since: z.iso.datetime().optional(),
  task: taskRefSchema.optional(),
});
export const boardM8DecisionSchema = z.discriminatedUnion("kind", [
  decisionFields.extend({
    kind: z.literal("approval"),
    ...approvalContext,
    reviewTask: taskRefSchema.optional(),
    title: z.string(),
    toolKind: toolKindSchema.optional(),
    options: z.array(approvalOptionSchema.extend({
      intent: approvalCode.and(availabilitySchema),
    })),
  }),
  decisionFields.extend({
    kind: z.literal("question"),
    question: z.string(),
    intent: questionCode.and(availabilitySchema),
  }),
]);

const tokenSchema = <T extends z.ZodType>(code: T) => z.object({ code, text: z.string() });
export const boardM8ReadySchema = taskRefSchema.extend({
  buildsOn: taskCandidateRefSchema.optional(),
  mergeFirst: z.int().positive().optional(),
  mergeLine: mergeLineSchema.optional(),
  mergeLineResult: mergeLineResultSchema.optional(),
  boardRefSha: gitShaSchema.optional(),
  boardRev: z.int().nonnegative().optional(),
  frozenBindingRev: z.int().nonnegative().optional(),
  personInstructionCount: z.int().nonnegative().optional(),
  featureIds: z.array(id),
  /** When the Task became Ready. */
  since: z.iso.datetime().optional(),
  candidateSha: gitShaSchema,
  diffStat: z.string(),
  diffFlags: workItemCandidateDiffFlagsSchema.optional(),
  reviewVerdict: tokenSchema(workItemReviewVerdictSchema.shape.outcome).extend({
    summary: z.string(), mergeNote: workItemReviewVerdictSchema.shape.mergeNote,
  }).optional(),
  checks: tokenSchema(z.enum(["passed", "partial", "unavailable"])).extend({
    reportProblem: reportProblemSchema.optional(),
    counts: workItemCheckCountsSchema.optional(),
    hostCheckPassed: z.literal(true).optional(),
    /** A check that asks nothing of the person, see `isCleanCheck`. */
    clean: z.literal(true).optional(),
    skips: checkSkipsSchema.optional(),
  }),
  /** The candidate's acceptance run: outcome and counts only. */
  acceptance: acceptanceRunSummarySchema.extend({ text: z.string() }).optional(),
  baseBehind: z.object({ commits: z.int().positive(), text: z.string() }).optional(),
  overdue: z.object({ since: z.iso.datetime(), text: z.string() }).optional(),
  /** Why the person's earlier Merge click did not merge this Task by itself. */
  mergeFallback: mergeFallbackSchema.optional(),
  /** Shown inline before Merge; mergeIntent already carries each flag. */
  requiredConfirmations: z.array(z.object({ flag: boardMergeConfirmationSchema, text: z.string() })),
  mergeIntent: mergeCode.and(availabilitySchema),
  diffIntent: openTaskIntentSchema,
});
const prerequisites = {
  dependency: dependencyWaitSchema.optional(),
  blocker: workItemWaitBlockerSchema.extend({ text: z.string() }).optional(),
  dependsOnNumbers: z.array(z.int().positive()),
};
export const boardM8UpcomingSchema = taskRefSchema.extend({
  /** Declared featureIds only (never observed), so the scope is planned. */
  featureIds: z.array(id).min(1),
  scope: tokenSchema(z.literal("planned")),
  state: tokenSchema(z.enum(["queued", "waiting"])),
  ...prerequisites,
});
/** A running or waiting Task that names no Board feature and touches none. */
export const boardM8WithoutFeatureSchema = taskRefSchema.extend({
  state: tokenSchema(z.enum(["working", "reviewing", "landing", "queued", "waiting"])),
  /** As in `working`: false for a queued, stalled or approval-blocked Task. */
  executing: z.boolean(),
  blockedBy: reviewBlockerSchema.optional(),
  pendingMerge: pendingMergeSchema.optional(),
  ...prerequisites,
});

/** A landed Task, with the time of its Merge if known. */
const mergedTaskRefSchema = taskRefSchema.extend({ mergedAt: z.iso.datetime().optional() });
export const boardM8WorkingSchema = z.strictObject({
  featureId: id,
  task: taskRefSchema,
  declared: z.boolean(),
  observed: z.boolean(),
  executing: z.boolean(),
  blockedBy: reviewBlockerSchema.optional(),
  /** The person clicked Merge. The Task merges by itself once its rebuild passes. */
  pendingMerge: pendingMergeSchema.optional(),
  /** No longer set: a Ready Task is only in `ready`. */
  ready: z.literal(true).optional(),
}).refine(ref => ref.declared || ref.observed, "Working scope must be declared or observed");
export const boardM8MergedSchema = z.strictObject({ featureId: id, task: mergedTaskRefSchema });
/** Features a Task touches besides the ones it names. They count in no filter because of it. */
export const boardM8AlsoTouchedSchema = z.strictObject({ workItemId: id, featureIds: z.array(id).min(1) });

const featureCount = z.int().nonnegative();
export const boardM8FilterCountsSchema = z.strictObject({
  working: featureCount, planned: featureCount, merged: featureCount, problems: featureCount, verified: featureCount,
});

export const boardSceneM8Schema = z.object({
  /** The M8 revision the section was built from. Clients drop sections older than the revision they hold. */
  revision: z.int().nonnegative(),
  titles: z.object({
    needsYou: z.string(), readyToMerge: z.string(), waitingForYou: z.string(), comingUp: z.string(),
    alsoAffects: z.string(), upcomingMarker: z.string(), projectWide: z.string().optional(),
    coordinator: z.string().optional(),
  }),
  /** Pending approval and question cards, one per card ID, in conversation order. */
  decisions: z.array(boardM8DecisionSchema),
  /** Ready Tasks, one per Task, by number. The calm L0 group, never attention items. */
  ready: z.array(boardM8ReadySchema),
  /** Queued and dependency-waiting Tasks with declared Board features, by number. */
  upcoming: z.array(boardM8UpcomingSchema),
  /** One reference per Task/feature pair. A feature can match multiple filters and Tasks. */
  working: z.array(boardM8WorkingSchema).optional(),
  /** Working, reviewing, merging, queued and dependency-waiting Tasks without a feature, by number. */
  withoutFeature: z.array(boardM8WithoutFeatureSchema).optional(),
  /**
   * Features a landed Task delivered. `filterFeatureIds.merged` also holds features whose agreed samples pass on
   * the current commit without such a Task, so it alone decides whether a feature is Merged.
   */
  merged: z.array(boardM8MergedSchema).optional(),
  filterCounts: boardM8FilterCountsSchema.optional(),
  filterFeatureIds: z.object({
    working: z.array(id), planned: z.array(id), merged: z.array(id), problems: z.array(id), verified: z.array(id),
  }).optional(),
  mergedTasks: z.array(mergedTaskRefSchema).optional(),
  touched: z.array(boardM8MergedSchema).optional(),
  /** For running, Ready, failed, interrupted and landed Tasks that name features, by number. */
  alsoTouched: z.array(boardM8AlsoTouchedSchema).optional(),
  problems: z.array(z.object({
    kind: z.enum(["failure", "acceptance", "failed_task", "parked_task", "runner_error", "report_problem"]),
    featureIds: z.array(id), task: taskRefSchema.optional(), text: z.string().optional(),
  })).optional(),
  verifiedReason: z.string().optional(),
  /** Whether to offer the Verified filter: the project has independent proof or a hidden acceptance package. */
  verifiedAvailable: z.boolean().optional(),
  checkHealth: checkHealthSchema.optional(),
  decisionSummary: z.object({
    text: z.string(), failedTasks: featureCount, planned: featureCount, untested: featureCount,
    untestedFeatureIds: z.array(id),
  }).optional(),
});

/** Map and Graph node markers. Present only with M8 input; rects never change. */
export const boardM8MarkersSchema = z.object({
  needsYou: z.object({ count: z.int().positive(), text: z.string() }).optional(),
  upcoming: z.object({ count: z.int().positive(), text: z.string() }).optional(),
});
const alsoAffectsSchema = z.array(id);
/** L1 "Waiting for you" and "Coming up", by reference into the M8 section. */
export const boardM8RailFeatureFieldsSchema = z.object({
  waitingForYou: z.object({
    title: z.string(),
    items: z.array(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("decision"), cardId: id, alsoAffects: alsoAffectsSchema }),
      z.object({ kind: z.literal("ready"), workItemId: id, alsoAffects: alsoAffectsSchema }),
    ])),
  }).optional(),
  comingUp: z.object({ title: z.string(), items: z.array(z.object({ workItemId: id })) }).optional(),
});

export type BoardM8Intent = z.infer<typeof boardM8IntentSchema>;
export type BoardM8Decision = z.infer<typeof boardM8DecisionSchema>;
export type BoardM8Ready = z.infer<typeof boardM8ReadySchema>;
export type BoardM8Upcoming = z.infer<typeof boardM8UpcomingSchema>;
export type BoardM8WithoutFeature = z.infer<typeof boardM8WithoutFeatureSchema>;
export type BoardM8Working = z.infer<typeof boardM8WorkingSchema>;
export type BoardM8Merged = z.infer<typeof boardM8MergedSchema>;
export type BoardM8AlsoTouched = z.infer<typeof boardM8AlsoTouchedSchema>;
export type BoardM8FilterCounts = z.infer<typeof boardM8FilterCountsSchema>;
export type BoardSceneM8 = z.infer<typeof boardSceneM8Schema>;
export type BoardM8Markers = z.infer<typeof boardM8MarkersSchema>;

/** Server-side facts the compiler cannot read from a WorkItem. */
export type BoardM8TaskContext = {
  /** Current binding comparison. Null clears an earlier warning if the binding matches again. */
  frozenBindingRev?: number | null;
  /** Board feature IDs the Task's live activity or candidate diff touches. Unknown IDs are ignored. */
  observedFeatureIds?: readonly string[];
  /** True during execution, including before the first edit. A queued review stays static. */
  executing?: boolean;
  /** All raw path matches, present only for landed candidates in HEAD history (including an empty diff). */
  touchedFeatureIds?: readonly string[];
  /** Qualified matches supplied by the server. Legacy snapshots carry only this list. */
  mergedFeatureIds?: readonly string[];
  /** Start of an uncleared `ready_overdue` stall. */
  readyOverdueSince?: string;
  /** The Merge decision for a candidate, or a landed override with no remaining feature anchor. */
  acceptanceFailed?: boolean;
  /** A server gate blocks Merge now, such as a queued follow-up or a pending acceptance rebuild decision. */
  mergeBlocked?: boolean;
};

export type BoardM8Snapshot = {
  /** Project-local M8 revision of the records below. */
  revision: number;
  workItems: readonly WorkItem[];
  /**
   * Pending approval and question card entries from SQLite, including cards older than the loaded conversation page.
   * Include both coordinator and worker decisions. Resolved cards and other card kinds are ignored.
   */
  cards: readonly ConversationCardEntry[];
  tasks?: ReadonlyMap<string, BoardM8TaskContext>;
  /** Opt in once the server supplies execution and merged-diff facts, even for an empty project. */
  includeWorkStatus?: boolean;
  acceptanceUnavailable?: string;
  /** The project holds independent proof, fresh or not, or a hidden acceptance package. */
  independentAcceptance?: boolean;
  /** Features whose every agreed sample passes in a clean, successful run on HEAD, with or without a Task. */
  finishedFeatureIds?: readonly string[];
};

const TEXT = {
  en: {
    titles: {
      needsYou: "Needs you", readyToMerge: "Ready to merge", waitingForYou: "Waiting for you", comingUp: "Coming up",
      alsoAffects: "Also affects", upcomingMarker: "Planned work coming up", projectWide: "Project-wide",
    },
    task: (number: number) => `Task #${number}`,
    coordinator: "Coordinator",
    planned: "Planned scope",
    state: {
      queued: "Queued", waiting: "Waiting for dependencies", working: "Working", reviewing: "Reviewing", landing: "Merging",
    },
    blocker: (number: number, state: "failed" | "cancelled" | "discarded") => `Task #${number} ${state}`,
    review: { approved: "Review approved", concern: "Review raised a concern", not_reviewed: "Not reviewed" },
    checks: {
      passed: "Checks passed", unavailable: "Checks unavailable",
      partial: (skipped: number) => `Checks passed · ${skipped} skipped`,
      hostPassed: "host check passed",
      newSkips: (count: number) => `${count} newly skipped or missing`,
      notCompared: "not compared with the target",
      nothingPassed: "no test passed",
    },
    acceptance: (outcome: "pass" | "fail" | "error" | "infra_error", counts: { pass: number; fail: number; error: number }) => {
      const total = counts.pass + counts.fail + counts.error;
      return outcome === "pass" ? `Acceptance passed · ${counts.pass}/${total}`
        : outcome === "fail" ? `Acceptance failed · ${counts.fail + counts.error} of ${total} not passing`
          : outcome === "error" ? "Acceptance errored" : "Acceptance could not run";
    },
    baseBehind: (count: number) => `Base is ${count} ${count === 1 ? "commit" : "commits"} behind`,
    overdue: "Waiting for Merge longer than expected",
    confirm: {
      confirmAcceptanceFailed: () => "Merge even though acceptance failed",
      confirmChecksUnavailable: () => "Merge without checks",
      confirmPartialChecks: (skipped: number, newSkips?: number) => newSkips
        ? `Merge with ${newSkips} ${newSkips === 1 ? "test" : "tests"} newly skipped or missing`
        : `Merge with ${skipped} skipped ${skipped === 1 ? "check" : "checks"}`,
    },
    hostCheckRunning: "A host check is running.",
    mergeBlocked: "Open the Task to see what blocks Merge.",
    mergeFirst: (number: number) => `Merge #${number} first`,
  },
  zh: {
    titles: {
      needsYou: "需要你处理", readyToMerge: "可合并", waitingForYou: "等你处理", comingUp: "即将开始",
      alsoAffects: "也影响", upcomingMarker: "计划中的工作即将开始", projectWide: "全项目",
    },
    task: (number: number) => `任务 #${number}`,
    coordinator: "协调者",
    planned: "计划范围",
    state: { queued: "排队中", waiting: "等待依赖任务", working: "进行中", reviewing: "审查中", landing: "正在合并" },
    blocker: (number: number, state: "failed" | "cancelled" | "discarded") =>
      `任务 #${number} ${({ failed: "已失败", cancelled: "已取消", discarded: "已丢弃" })[state]}`,
    review: { approved: "评审通过", concern: "评审提出疑虑", not_reviewed: "未评审" },
    checks: {
      passed: "检查通过", unavailable: "检查不可用",
      partial: (skipped: number) => `检查通过 · 跳过 ${skipped} 项`,
      hostPassed: "主机检查通过",
      newSkips: (count: number) => `新跳过或缺失 ${count} 项`,
      notCompared: "未能与目标分支对比",
      nothingPassed: "没有测试通过",
    },
    acceptance: (outcome: "pass" | "fail" | "error" | "infra_error", counts: { pass: number; fail: number; error: number }) => {
      const total = counts.pass + counts.fail + counts.error;
      return outcome === "pass" ? `验收通过 · ${counts.pass}/${total}`
        : outcome === "fail" ? `验收失败 · ${total} 项中 ${counts.fail + counts.error} 项未通过`
          : outcome === "error" ? "验收出错" : "验收无法运行";
    },
    baseBehind: (count: number) => `基准落后 ${count} 个提交`,
    overdue: "等待合并的时间超出预期",
    confirm: {
      confirmAcceptanceFailed: () => "验收失败，仍要合并",
      confirmChecksUnavailable: () => "没有检查结果，仍要合并",
      confirmPartialChecks: (skipped: number, newSkips?: number) => newSkips
        ? `新跳过或缺失了 ${newSkips} 项测试，仍要合并`
        : `跳过了 ${skipped} 项检查，仍要合并`,
    },
    hostCheckRunning: "主机检查正在运行。",
    mergeBlocked: "打开任务查看阻止合并的原因。",
    mergeFirst: (number: number) => `请先合并 #${number}`,
  },
};
type M8Text = typeof TEXT.en;

export function boardM8Text(language?: string): M8Text {
  return /^zh(?:-|$)/i.test(language ?? "") ? TEXT.zh : TEXT.en;
}

function oneLine(text: string, limit = 80): string {
  const line = text.trim().replace(/\s+/gu, " ");
  const chars = Array.from(line);
  return chars.length <= limit ? line : chars.slice(0, limit - 1).join("").trimEnd() + "…";
}

function openTask(workItemId: string, tab?: "diff") {
  return { code: "open_task" as const, params: { workItemId, ...(tab && { tab }) }, ...available };
}

function taskRef(item: WorkItem, text: M8Text) {
  return {
    workItemId: item.id, number: item.number, label: text.task(item.number), title: item.title,
    openIntent: openTask(item.id),
  };
}

function isUpcoming(item: WorkItem): item is WorkItem & { state: "queued" | "waiting" } {
  return item.state === "queued" || (item.state === "waiting" && item.wait.reason === "dependency");
}

function isRunning(item: WorkItem): item is WorkItem & { state: "working" | "reviewing" | "landing" } {
  return item.state === "working" || item.state === "reviewing" || item.state === "landing";
}

type ReadyItem = Extract<WorkItem, { state: "ready" | "landing" }>;

function readyEntry(item: ReadyItem, featureIds: string[], context: BoardM8TaskContext | undefined, text: M8Text): BoardM8Ready {
  const { candidateSha, checks, hostCheck, reviewVerdict, baseBehindBy } = item;
  const frozenBindingRev = context?.frozenBindingRev === undefined ? item.frozenBindingRev : context.frozenBindingRev;
  const hostCheckPassed = hostCheck?.boundary === "host" && hostCheck.candidateSha === candidateSha &&
    hostCheck.outcome === "passed";
  // The same three checks, in the same order, as the Merge route.
  const skipped = checks.outcome === "partial" ? checks.counts.skipped : 0;
  const skips = checks.outcome === "partial" ? checks.skips : undefined;
  const newSkips = skips?.comparison.state === "compared" ? skips.comparison.new : 0;
  const clean = isCleanCheck(checks);
  const skipNote = !skips ? undefined : skips.comparison.state === "compared"
    ? newSkips ? text.checks.newSkips(newSkips) : undefined
    : skips.comparison.reason === "nothing_passed" ? text.checks.nothingPassed : text.checks.notCompared;
  const required = {
    confirmAcceptanceFailed: Boolean(context?.acceptanceFailed),
    confirmChecksUnavailable: checks.outcome === "unavailable",
    confirmPartialChecks: checks.outcome === "partial" && !clean && !hostCheckPassed,
  };
  const flags = boardMergeConfirmationSchema.options.filter(flag => required[flag]);
  const counts = checks.counts;
  const run = item.acceptance?.patch;
  const disabledReason = item.mergeFirst ? text.mergeFirst(item.mergeFirst) :
    item.hostCheckRunning ? text.hostCheckRunning : context?.mergeBlocked ? text.mergeBlocked : null;
  return {
    ...taskRef(item, text), featureIds, ...(item.readyAt && { since: item.readyAt }), candidateSha, diffStat: item.diffStat,
    ...(item.buildsOn && { buildsOn: item.buildsOn }),
    ...(item.mergeFirst && { mergeFirst: item.mergeFirst }),
    ...(item.mergeLine && { mergeLine: item.mergeLine }),
    ...(item.mergeLineResult && { mergeLineResult: item.mergeLineResult }),
    ...(item.boardRefSha && { boardRefSha: item.boardRefSha }),
    ...(item.boardRev !== undefined && { boardRev: item.boardRev }),
    ...(frozenBindingRev != null && { frozenBindingRev }),
    ...(item.diffFlags && { diffFlags: workItemCandidateDiffFlagsSchema.parse(item.diffFlags) }),
    ...(item.personInstructionCount !== undefined && { personInstructionCount: item.personInstructionCount }),
    ...(reviewVerdict && { reviewVerdict: {
      code: reviewVerdict.outcome, text: text.review[reviewVerdict.outcome], summary: reviewVerdict.summary,
      ...(reviewVerdict.mergeNote && { mergeNote: reviewVerdict.mergeNote }),
    } }),
    checks: {
      code: checks.outcome,
      ...(checks.reportProblem && { reportProblem: checks.reportProblem }),
      text: checks.outcome === "partial"
        ? [text.checks.partial(skipped), skipNote, hostCheckPassed && text.checks.hostPassed].filter(Boolean).join(" · ")
        : checks.outcome === "unavailable" && checks.reportProblem ? checks.reportProblem.text : text.checks[checks.outcome],
      ...(counts && { counts: workItemCheckCountsSchema.parse(counts) }),
      ...(hostCheckPassed && { hostCheckPassed: true as const }),
      ...(clean && { clean: true as const }),
      ...(skips && { skips }),
    },
    ...(run && { acceptance: {
      outcome: run.outcome, counts: { pass: run.counts.pass, fail: run.counts.fail, error: run.counts.error },
      text: text.acceptance(run.outcome, run.counts),
    } }),
    ...(baseBehindBy && { baseBehind: { commits: baseBehindBy, text: text.baseBehind(baseBehindBy) } }),
    ...(item.mergeFallback && { mergeFallback: item.mergeFallback }),
    ...(context?.readyOverdueSince && { overdue: { since: context.readyOverdueSince, text: text.overdue } }),
    requiredConfirmations: flags.map(flag => ({ flag, text: text.confirm[flag](skipped, newSkips) })),
    mergeIntent: {
      code: "merge_task",
      params: { workItemId: item.id, candidateSha, ...Object.fromEntries(flags.map(flag => [flag, true as const])) },
      ...(disabledReason ? { enabled: false, disabledReason } : available),
    },
    diffIntent: openTask(item.id, "diff"),
  };
}

/**
 * Compile only the M8 section, from a base scene compiled without M8 input and an M8 snapshot.
 * `compileBoardScene(view, {m8})` uses this and then `applyBoardSceneM8`, so a Task-only refresh
 * through these two functions equals a full compile.
 */
export function compileBoardSceneM8(
  base: Pick<BoardScene, "map"> & Partial<Pick<BoardScene, "hud">>, snapshot: BoardM8Snapshot, language?: string,
): BoardSceneM8 {
  const text = boardM8Text(language);
  const boardOrder = new Map(base.map.features.map(({ featureId }, index) => [featureId, index]));
  const onBoard = (ids: readonly string[]) => [...new Set(ids)].filter(featureId => boardOrder.has(featureId))
    .sort((a, b) => boardOrder.get(a)! - boardOrder.get(b)!);
  const items = new Map(snapshot.workItems.map(item => [item.id, item]));
  const context = (workItemId: string) => snapshot.tasks?.get(workItemId);
  const linked = (item: WorkItem) => onBoard([...item.featureIds, ...context(item.id)?.observedFeatureIds ?? []]);
  /** What a Task names, or what it touches if it names nothing on the Board. */
  const own = (item: WorkItem) => {
    const named = onBoard(item.featureIds);
    return named.length ? named : linked(item);
  };
  const byNumber = [...items.values()].sort((a, b) => a.number - b.number);

  const blockedReviews = new Map(byNumber.flatMap(item =>
    item.state === "reviewing" && item.blockedBy ? [[item.blockedBy.cardId, item] as const] : []));
  const decisions: BoardM8Decision[] = [];
  const seen = new Set<string>();
  for (const { id: cardId, createdAt, card } of [...snapshot.cards].sort((a, b) => a.seq - b.seq)) {
    if ((card.kind !== "approval" && card.kind !== "question") || card.resolution !== null || seen.has(cardId)) continue;
    const review = card.kind === "approval" && !card.workItemId ? blockedReviews.get(cardId) : undefined;
    seen.add(cardId);
    const item = card.workItemId ? items.get(card.workItemId) : undefined;
    // A Task card whose Task is missing from the snapshot keeps its text without a misleading label.
    const label = item ? text.task(item.number) : card.workItemId ? null : text.coordinator;
    const line = oneLine(card.kind === "approval" ? card.title : card.text);
    const questionFeatures = card.kind === "question" && !card.workItemId ? card.featureIds ?? [] : [];
    const fields = {
      cardId, featureIds: review ? linked(review) : item ? linked(item) : onBoard(questionFeatures), text: label ? `${label} · ${line}` : line,
      since: createdAt,
      ...(item && { task: taskRef(item, text) }),
    };
    decisions.push(card.kind === "approval" ? {
      ...fields, kind: "approval", title: card.title,
      ...(card.toolKind && { toolKind: card.toolKind }),
      ...(card.purpose && { purpose: card.purpose }),
      ...(card.touchesCheckout && { touchesCheckout: true }),
      ...(review && { reviewTask: taskRef(review, text) }),
      options: card.options.map(({ optionId, name, kind }) => ({
        optionId, name, kind, intent: { code: "resolve_approval", params: { cardId, optionId }, ...available },
      })),
    } : {
      ...fields, kind: "question", question: card.text,
      intent: { code: "answer_question", params: { cardId }, ...available },
    });
  }

  const ready = byNumber.flatMap(item => item.state === "ready"
    ? [readyEntry(item, own(item), context(item.id), text)] : []);

  const prerequisitesOf = (item: WorkItem): Pick<BoardM8Upcoming, "blocker" | "dependency" | "dependsOnNumbers"> => {
    const blocker = item.state === "waiting" ? item.wait.blocker : undefined;
    return {
      ...(item.state === "waiting" && item.wait.dependency && { dependency: item.wait.dependency }),
      ...(blocker && { blocker: {
        workItemId: blocker.workItemId, taskNumber: blocker.taskNumber, state: blocker.state,
        text: text.blocker(blocker.taskNumber, blocker.state),
      } }),
      dependsOnNumbers: [...new Set(item.dependsOn.flatMap(dependency => {
        const number = items.get(dependency)?.number ?? (blocker?.workItemId === dependency ? blocker.taskNumber : undefined);
        return number === undefined ? [] : [number];
      }))].sort((a, b) => a - b),
    };
  };
  const upcoming = byNumber.flatMap((item): BoardM8Upcoming[] => {
    if (!isUpcoming(item)) return [];
    const featureIds = onBoard(item.featureIds);
    return featureIds.length ? [{
      ...taskRef(item, text), featureIds, scope: { code: "planned", text: text.planned },
      state: { code: item.state, text: text.state[item.state] }, ...prerequisitesOf(item),
    }] : [];
  });

  const section = { revision: snapshot.revision, titles: { ...text.titles, coordinator: text.coordinator }, decisions, ready, upcoming };
  if (!snapshot.includeWorkStatus) return section;

  const features = base.map.features.filter(feature => feature.scope?.state !== "deferred");
  const active = new Map(features.map(feature => [feature.featureId, feature]));
  const visible = (ids: readonly string[]) => onBoard(ids).filter(id => active.has(id));
  const working: BoardM8Working[] = [];
  const withoutFeature: BoardM8WithoutFeature[] = [];
  const mergedTasks = [], touched: BoardM8Merged[] = [];
  const alsoTouched: BoardM8AlsoTouched[] = [];
  const problems: NonNullable<BoardSceneM8["problems"]> = [];
  for (const feature of features) {
    const featureIds = [feature.featureId];
    if (feature.status.code === "failed") problems.push({ kind: "failure", featureIds });
    if (feature.concern) problems.push({ kind: "acceptance", featureIds });
  }
  if (base.hud?.unscopedFailures?.length) problems.push({ kind: "failure", featureIds: [] });
  const health = base.hud?.checkHealth;
  if (health && health.state !== "not_set_up") problems.push({ kind: health.state, featureIds: [], text: health.text });
  let failedTasks = 0;
  let candidateHealth: { finishedAt: string; health: CheckHealth } | undefined;
  const merged: BoardM8Merged[] = [];
  const awaitingMerge = new Set<string>();
  for (const item of byNumber) {
    const facts = context(item.id);
    const task = taskRef(item, text);
    // A Task that names features works on and builds only those. One that names none is linked by what it touches.
    const named = onBoard(item.featureIds);
    const counted = (ids: readonly string[]) => visible(ids).filter(id => !named.length || named.includes(id));
    const also = (ids: readonly string[]) => {
      const others = named.length ? visible(ids).filter(id => !named.includes(id)) : [];
      if (others.length) alsoTouched.push({ workItemId: item.id, featureIds: others });
    };
    const featureIds = counted(linked(item));
    const blockedBy = item.state === "reviewing" ? item.blockedBy : undefined;
    const executing = facts?.executing === true && !item.stall && !blockedBy;
    // A running Task that only names deferred features has no row among the features, so it is listed here too.
    const unlisted = isRunning(item) && !featureIds.length && visible(linked(item)).length > 0;
    if ((isRunning(item) || isUpcoming(item)) && (!linked(item).length || unlisted)) {
      withoutFeature.push({
        ...task, state: { code: item.state, text: text.state[item.state] }, executing: isRunning(item) && executing,
        ...(blockedBy && { blockedBy }), ...(item.pendingMerge && { pendingMerge: item.pendingMerge }), ...prerequisitesOf(item),
      });
    }
    if (isRunning(item) || item.state === "ready" || item.state === "failed" || item.state === "interrupted") also(linked(item));
    if (item.state === "failed" || item.state === "interrupted") {
      if (item.state === "failed") failedTasks++;
      problems.push({ kind: item.state === "failed" ? "failed_task" : "parked_task", featureIds, task });
    }
    if (!["landed", "discarded", "cancelled"].includes(item.state)) {
      if (facts?.acceptanceFailed || (item.acceptance?.patch && item.acceptance.patch.outcome !== "pass")) {
        problems.push({ kind: "acceptance", task, featureIds });
      }
      for (const check of [item.checks, item.hostCheck]) {
        if (!check?.finishedAt) continue;
        const broken = check.outcome === "timed_out" || check.outcome === "error" ||
          (check.outcome === "failed" && check.failureKind !== "tests");
        const issue: CheckHealth | undefined = broken ? {
          state: "runner_error", text: check.outcome === "timed_out" ? "The check timed out." : "The check runner failed.",
        } : check.reportProblem ? { state: "report_problem", ...check.reportProblem } : undefined;
        if (!issue) continue;
        problems.push({ kind: issue.state, task, featureIds, text: issue.text });
        if (!candidateHealth || check.finishedAt > candidateHealth.finishedAt) {
          candidateHealth = { finishedAt: check.finishedAt, health: issue };
        }
      }
    }
    if (item.state === "landed") {
      const touchedIds = facts?.touchedFeatureIds ?? facts?.mergedFeatureIds;
      const landed = { ...task, mergedAt: item.landedAt };
      // The coordinator marked the feature complete at exactly this candidate, also if the Task didn't name it.
      const completedBy = (featureId: string) => {
        const scope = active.get(featureId)?.scope;
        return scope?.state === "complete" && scope.candidateSha === item.candidateSha;
      };
      if (touchedIds) {
        mergedTasks.push(landed);
        also(touchedIds.filter(featureId => !completedBy(featureId)));
        if (facts?.acceptanceFailed) problems.push({ kind: "acceptance", task, featureIds: [] });
      }
      for (const featureId of visible(touchedIds ?? [])) {
        const { scope } = active.get(featureId)!;
        // A feature that a later Task completed again keeps the earlier Tasks that were made to build it.
        const complete = scope?.state === "complete" && item.featureIds.includes(featureId);
        const qualifies = completedBy(featureId) || (counted([featureId]).length > 0 && scope?.state !== "partial" &&
          (complete || facts?.mergedFeatureIds?.includes(featureId)));
        (qualifies ? merged : touched).push({ featureId, task: landed });
      }
    } else if (item.state === "ready") {
      // Work that waits for the Merge is done and in `ready`: it is neither being worked on nor only planned.
      for (const featureId of featureIds) awaitingMerge.add(featureId);
    } else if (isRunning(item)) {
      const declared = new Set(item.featureIds);
      const observed = new Set(facts?.observedFeatureIds);
      for (const featureId of featureIds) {
        working.push({
          featureId, task: taskRef(item, text), declared: declared.has(featureId), observed: observed.has(featureId),
          executing, ...(blockedBy && { blockedBy }), ...(item.pendingMerge && { pendingMerge: item.pendingMerge }),
        });
      }
    }
  }
  const mergedIds = visible([...merged.map(ref => ref.featureId),
    ...(snapshot.finishedFeatureIds ?? []).filter(id => active.get(id)?.scope?.state !== "partial")]);
  const workingIds = new Set(working.map(ref => ref.featureId));
  // Agreed scope that is being worked on is no longer only planned. Partial scope says that more is to come.
  const planned = visible([...upcoming.flatMap(item => item.featureIds),
    ...features.filter(({ featureId, scope }) => scope && !mergedIds.includes(featureId) &&
      (scope.state === "partial" || (!workingIds.has(featureId) && !awaitingMerge.has(featureId)))).map(f => f.featureId)]);
  const filterFeatureIds = {
    working: visible(working.map(ref => ref.featureId)), planned, merged: mergedIds,
    problems: visible(problems.flatMap(problem => problem.featureIds)),
    verified: features.filter(f => f.sampleCount > 0 && f.samples.every(s => s.planned || s.status.code === "passed_verified"))
      .map(f => f.featureId),
  };
  const filterCounts = {
    working: filterFeatureIds.working.length, planned: planned.length, merged: mergedIds.length,
    problems: filterFeatureIds.problems.length, verified: filterFeatureIds.verified.length,
  };
  const untestedFeatureIds = features.filter(f => f.status.code === "untested").map(f => f.featureId);
  const zh = text === TEXT.zh;
  return {
    ...section, working, withoutFeature, merged, mergedTasks, touched, alsoTouched, problems, filterFeatureIds, filterCounts,
    ...(!health && candidateHealth && { checkHealth: candidateHealth.health }),
    verifiedAvailable: Boolean(snapshot.independentAcceptance) ||
      base.map.features.some(feature => feature.samples.some(sample => sample.status.code === "passed_verified")),
    ...(!filterCounts.verified && { verifiedReason: snapshot.acceptanceUnavailable ??
      (zh ? "尚无功能的所有样例都有有效的独立验收证明。" : "No feature has fresh independent acceptance proof for every sample.") }),
    ...(!ready.length && !decisions.length && { decisionSummary: {
      text: zh ? "暂无待决定事项" : "No decisions pending", failedTasks, planned: planned.length,
      untested: untestedFeatureIds.length, untestedFeatureIds,
    } }),
  };
}
