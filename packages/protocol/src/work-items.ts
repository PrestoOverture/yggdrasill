import { z } from "zod";
import { acceptanceSummarySchema } from "./acceptance.js";
import { agentChoiceSchema } from "./agent-settings.js";
import { reportProblemSchema, falsificationSummarySchema, testTimeoutSecSchema } from "./board.js";

export const gitShaSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);

export const MAX_CHANGED_TEST_FILES = 100;

export const workItemStateSchema = z.enum([
  "queued", "working", "waiting", "reviewing", "ready", "landing", "landed",
  "failed", "interrupted", "cancelled", "discarded",
]);

export const workItemPhaseSchema = z.enum(["worker", "integrating", "checking", "acceptance", "repairing"]);

export const workItemStallSchema = z.strictObject({
  reason: z.enum(["no_activity", "waiting_overdue", "ready_overdue"]),
  since: z.iso.datetime(),
});

export const workItemWaitReasonSchema = z.enum(["approval", "input", "dependency"]);

export const workItemWaitOwnerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["user", "coordinator", "server"]) }),
  z.object({ kind: z.literal("work_item"), workItemId: z.string().min(1) }),
]);

export const workItemWaitBlockerSchema = z.object({
  workItemId: z.string().min(1),
  taskNumber: z.int().positive(),
  state: workItemStateSchema.extract(["failed", "cancelled", "discarded"]),
});

/** Machine-readable dependency wait. The terminal state, if any, is in wait.blocker. */
export const dependencyWaitSchema = z.object({
  code: z.enum(["ready", "merge", "changed", "line_full", "project_full", "blocked"]),
  workItemId: z.string().min(1),
  taskNumber: z.int().positive(),
});
export type DependencyWait = z.infer<typeof dependencyWaitSchema>;

export const workItemWaitSchema = z.object({
  reason: workItemWaitReasonSchema,
  dependency: dependencyWaitSchema.optional(),
  detail: z.string().min(1),
  owner: workItemWaitOwnerSchema,
  since: z.iso.datetime(),
  nextCheckAt: z.iso.datetime(),
  blocker: workItemWaitBlockerSchema.optional(),
}).refine(wait => wait.blocker === undefined || wait.reason === "dependency", {
  path: ["blocker"],
  message: "Only dependency waits can include a terminal blocker",
});

export const workItemCheckCountsSchema = z.object({
  passed: z.int().nonnegative(),
  failed: z.int().nonnegative(),
  skipped: z.int().nonnegative(),
});

export const workItemCheckFailureKindSchema = z.enum(["setup", "runner", "tests"]);

/** The most skipped and missing tests that a check names. */
export const MAX_SKIPPED_TESTS = 100;

/** The most characters of why a test was skipped. Only the first line of the report's reason is kept. */
export const MAX_SKIP_MESSAGE = 200;

export const skippedTestSchema = z.object({
  file: z.string().optional(),
  /** The class of a Python test, which its name leaves out. */
  suite: z.string().optional(),
  name: z.string(),
  /** Reported cases with this identity. */
  count: z.int().positive(),
  /**
   * Only on a new skip: the target runs it and this check skips it; the target runs it and it is gone while the number
   * of skips rose; or the target doesn't have it. Absent when the target skips it too, or nothing was compared.
   */
  change: z.enum(["newly_skipped", "missing", "added"]).optional(),
  /** Why the candidate's report says it is skipped. Missing if it gives no reason, and for a test that is gone. */
  message: z.string().max(MAX_SKIP_MESSAGE).optional(),
});
export type SkippedTest = z.infer<typeof skippedTestSchema>;

export const skipComparisonProblemSchema = z.enum([
  /** No test passed, so the check needs the person whatever the target does. */
  "nothing_passed",
  /** The report doesn't name every skipped test. */
  "unnamed",
  /** The run of the target did not get to the end of the tests. */
  "target_failed",
  "target_timed_out",
  /** The target's report is missing, incomplete or doesn't name every skipped test. */
  "target_unnamed",
]);
export type SkipComparisonProblem = z.infer<typeof skipComparisonProblemSchema>;

export const checkSkipsSchema = z.object({
  /** New skips come first. */
  tests: z.array(skippedTestSchema).max(MAX_SKIPPED_TESTS),
  /** Skipped and missing cases that the list leaves out. */
  omitted: z.int().nonnegative(),
  comparison: z.discriminatedUnion("state", [
    z.object({
      state: z.literal("compared"),
      targetSha: gitShaSchema,
      /** Skipped cases that the target skips too. */
      known: z.int().nonnegative(),
      /** Newly skipped, missing and added cases, also those the list leaves out. */
      new: z.int().nonnegative(),
    }),
    z.object({ state: z.literal("not_compared"), reason: skipComparisonProblemSchema }),
  ]),
});
export type CheckSkips = z.infer<typeof checkSkipsSchema>;

export const workItemCheckSetupSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("skipped") }),
  z.object({
    outcome: z.enum(["passed", "failed", "timed_out", "error"]),
    command: z.string().min(1),
    durationMs: z.int().nonnegative(),
    exitCode: z.int().nullable(),
    cache: z.object({
      mode: z.enum(["cold", "warm", "fallback"]),
      reason: z.string().min(1),
    }).optional(),
  }),
]);

const commandCheckSchema = z.object({
  reportProblem: reportProblemSchema.optional(),
  candidateSha: gitShaSchema,
  command: z.string().min(1),
  cwd: z.string().min(1),
  timeoutSec: testTimeoutSecSchema,
  exitCode: z.int().nullable(),
  finishedAt: z.iso.datetime(),
  detail: z.string().optional(),
  counts: workItemCheckCountsSchema.optional(),
  setup: workItemCheckSetupSchema.optional(),
});

const passedCheckSchema = commandCheckSchema.extend({
  outcome: z.literal("passed"),
  exitCode: z.literal(0),
  counts: workItemCheckCountsSchema.extend({ skipped: workItemCheckCountsSchema.shape.skipped.max(0) }).optional(),
});

const partialCheckSchema = commandCheckSchema.extend({
  outcome: z.literal("partial"),
  exitCode: z.literal(0),
  counts: workItemCheckCountsSchema.extend({ skipped: z.int().positive() }),
  /** The skipped tests against the target. Absent on records from before they were compared. */
  skips: checkSkipsSchema.optional(),
});

// No command has just a SHA. A command whose reports were incomplete also retains its evidence.
const unavailableCheckSchema = commandCheckSchema.partial().extend({
  outcome: z.literal("unavailable"),
  candidateSha: gitShaSchema,
});

const readyCheckSchemas = [passedCheckSchema, partialCheckSchema, unavailableCheckSchema] as const;

export const workItemCheckSchema = z.discriminatedUnion("outcome", [
  ...readyCheckSchemas,
  commandCheckSchema.extend({
    outcome: z.enum(["failed", "timed_out", "error"]),
    failureKind: workItemCheckFailureKindSchema.optional(),
  }),
]);

export const workItemHostCheckSchema = workItemCheckSchema.and(z.object({
  boundary: z.literal("host"), detail: z.string().optional(),
}));

/**
 * The one rule for a check that asks nothing of the person: it passed fully, or it is partial, at least one test passed
 * and every skip is known from the target. A partial check without a comparison isn't clean.
 */
export function isCleanCheck(check: {
  outcome: "passed" | "partial" | "unavailable" | "failed" | "timed_out" | "error";
  counts?: { passed: number };
  skips?: CheckSkips;
} | undefined): boolean {
  if (check?.outcome !== "partial") return check?.outcome === "passed";
  return !!check.counts?.passed && check.skips?.comparison.state === "compared" && check.skips.comparison.new === 0;
}

export const MAX_COMMIT_SUBJECT_LENGTH = 120;
export const MAX_COMMIT_BODY_LENGTH = 4000;

const safeCommitText = (value: string) => !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value);
const publicCommitText = (value: string) => !/\bYgg-(?:Task|Integration|Board-Snapshot)\b|\bTask #\d+\b/i.test(value);

export const workItemCommitMessageSchema = z.strictObject({
  subject: z.string().max(MAX_COMMIT_SUBJECT_LENGTH).refine(safeCommitText, "Use one line without control characters")
    .refine(publicCommitText, "Remove internal Task identifiers").trim().min(1, "Enter a subject"),
  body: z.string().max(MAX_COMMIT_BODY_LENGTH)
    .refine(value => safeCommitText(value.replaceAll("\n", "")), "Remove control characters")
    .refine(publicCommitText, "Remove internal Task identifiers").trim().optional(),
});
export type WorkItemCommitMessage = z.infer<typeof workItemCommitMessageSchema>;

export const commitIdentitySchema = z.object({ name: z.string(), email: z.string() });
export const workItemCommitSchema = workItemCommitMessageSchema.extend({
  author: commitIdentitySchema,
  committer: commitIdentitySchema,
  identityFallback: z.boolean(),
  signingRequested: z.boolean(),
});
export type WorkItemCommit = z.infer<typeof workItemCommitSchema>;

export const MAX_UNMERGED_LINE = 5;
/** The exact prerequisite used for this attempt. Kept for history even after it lands. */
export const taskCandidateRefSchema = z.object({
  workItemId: z.string().min(1),
  taskNumber: z.int().positive(),
  candidateSha: gitShaSchema,
});
export type TaskCandidateRef = z.infer<typeof taskCandidateRefSchema>;

const candidateFields = {
  buildsOn: taskCandidateRefSchema.optional(),
  /** One commit on the tested target. Absent for candidates checked before single-parent integration. */
  commit: workItemCommitSchema.optional(),
  baseSha: gitShaSchema,
  tipSha: gitShaSchema,
  targetSha: gitShaSchema,
  boardRefSha: gitShaSchema.optional(),
  boardRev: z.int().nonnegative().optional(),
  frozenBindingRev: z.int().nonnegative().optional(),
  candidateSha: gitShaSchema,
  diffStat: z.string(),
};

export const workItemCandidateDiffFlagsSchema = z.object({
  testsChanged: z.boolean(),
  testEntryPointsChanged: z.boolean(),
  dependencyFilesChanged: z.boolean(),
  existingTestsModified: z.boolean().optional(),
});

/** Why nobody reviewed a candidate. The summary stays the server's English text, for verdicts stored without a code. */
export const notReviewedCodeSchema = z.enum([
  "no_coordinator", "coordinator_unavailable", "coordinator_interrupted", "coordinator_failed",
  "review_interrupted", "no_activity", "no_verdict",
]);

export const workItemReviewVerdictSchema = z.object({
  outcome: z.enum(["approved", "concern", "not_reviewed"]),
  /** Only on "not_reviewed". */
  code: notReviewedCodeSchema.optional(),
  mergeNote: z.string().trim().min(1).max(300).optional(),
  summary: z.string().min(1),
});

export const workItemCandidateSchema = z.object({
  ...candidateFields,
  checks: z.discriminatedUnion("outcome", readyCheckSchemas),
  diffFlags: workItemCandidateDiffFlagsSchema.optional(),
  changedTestFiles: z.array(z.string().min(1)).max(MAX_CHANGED_TEST_FILES).optional(),
  hostCheck: workItemHostCheckSchema.optional(),
  falsification: falsificationSummarySchema.optional(),
  reviewVerdict: workItemReviewVerdictSchema.optional(),
  personInstructionCount: z.int().nonnegative().optional(),
  reworkCount: z.int().nonnegative().optional(),
  acceptance: acceptanceSummarySchema.optional(),
}).refine(candidate => candidate.checks.candidateSha === candidate.candidateSha, {
  path: ["checks", "candidateSha"],
  message: "Checks must refer to this candidate",
}).refine(candidate => !candidate.hostCheck || candidate.hostCheck.candidateSha === candidate.candidateSha, {
  path: ["hostCheck", "candidateSha"],
  message: "Host checks must refer to this candidate",
});

export const MAX_LAND_REFUSAL_PATHS = 50;
export const landRefusalDetailsSchema = z.object({
  kind: z.enum(["local_changes", "ignored_overlap", "wrong_branch", "git_operation", "hidden_index",
    "conflicts", "recovery_needed", "candidate_changed", "other"]),
  paths: z.array(z.string().min(1)).max(MAX_LAND_REFUSAL_PATHS).optional(),
  more: z.int().nonnegative().optional(),
  hasTracked: z.boolean().optional(),
  currentBranch: z.string().min(1).optional(),
  expectedBranch: z.string().min(1).optional(),
});
export type LandRefusalDetails = z.infer<typeof landRefusalDetailsSchema>;

/** Only the enabled form represents an offer. The list includes the selected Task last, in landing order. */
export const mergeLineSchema = z.discriminatedUnion("enabled", [
  z.object({
    enabled: z.literal(true),
    candidates: z.array(taskCandidateRefSchema.extend({
      title: z.string().min(1),
      subject: z.string().min(1),
      mergeNote: workItemReviewVerdictSchema.shape.mergeNote,
    })).min(2).max(MAX_UNMERGED_LINE),
  }),
  z.object({
    enabled: z.literal(false),
    taskNumber: z.int().positive(),
    code: z.enum(["confirmation_required", "not_ready", "not_approved", "base_changed", "busy"]),
    reason: z.string().min(1),
  }),
]);
export type MergeLine = z.infer<typeof mergeLineSchema>;

/** The exact landed prefix. A stop requires another click, including after a restart. */
export const mergeLineResultSchema = z.object({
  merged: z.array(taskCandidateRefSchema).max(MAX_UNMERGED_LINE),
  stopped: taskCandidateRefSchema.extend({
    code: z.enum(["candidate_changed", "not_ready", "confirmation_required", "target_moved", "land_refused", "interrupted"]),
    reason: z.string().min(1),
    refusal: landRefusalDetailsSchema.optional(),
  }).optional(),
  at: z.iso.datetime(),
});
export type MergeLineResult = z.infer<typeof mergeLineResultSchema>;

/** A clicked Merge that waits for its rebuild. The server merges once the new candidate passes. The person can take it back. */
export const pendingMergeSchema = z.object({
  clickedAt: z.iso.datetime(),
  /** An earlier click on the same branch that is worked off first. */
  afterTaskNumber: z.int().positive().optional(),
});

/** Why a remembered Merge click ended without merging. The Task needs a new click once it is Ready. */
export const mergeFallbackSchema = z.object({
  code: z.enum([
    /** The rebuilt checks skipped cases or could not run. */
    "checks_incomplete",
    "checks_failed", "conflict", "not_approved", "acceptance_failed",
    /** The coordinator sent the Task back, or the worker's commit is no longer the one the person clicked on. */
    "worker_changed",
    "new_message",
    /** Gone as soon as the checks fail or the Task gets a message. Until it is Ready, only its checks run again. */
    "taken_back",
    /** The Task stopped before it could be Ready again, for example because its checkout could not be verified. */
    "interrupted",
  ]),
  reason: z.string().min(1),
  at: z.iso.datetime(),
});

/** What sent a Task back for its latest attempt: a new wish, review findings, failed checks or a changed base. */
export const attemptReasonSchema = z.enum(["message", "review", "checks", "base"]);

const workItemFields = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  number: z.int().positive(),
  title: z.string().min(1),
  brief: z.string().min(1),
  ...agentChoiceSchema.shape,
  sessionId: z.string().min(1).optional(),
  effectiveMode: z.object({ id: z.string().min(1), name: z.string() }).optional(),
  worktreeId: z.string().min(1).optional(),
  branch: z.string().min(1),
  targetBranch: z.string().min(1),
  featureIds: z.array(z.string().min(1)),
  dependsOn: z.array(z.string().min(1)),
  buildsOn: candidateFields.buildsOn,
  /** Present while the exact prerequisite still has to land. */
  mergeFirst: z.int().positive().optional(),
  mergeLine: mergeLineSchema.optional(),
  /** On the Task at the top of the clicked line. */
  mergeLineResult: mergeLineResultSchema.optional(),
  overlappingWorkItemIds: z.array(z.string().min(1)),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** When the Task became Ready. Present only while it waits at Ready. */
  readyAt: z.iso.datetime().optional(),
  /**
   * When the worker's clock started: its first turn, or the first turn after the Task was last Ready. Time spent
   * waiting for a slot, another Task or the person's Merge comes before it.
   */
  workStartedAt: z.iso.datetime().optional(),
  lastActivityAt: z.iso.datetime().optional(),
  phase: workItemPhaseSchema.optional(),
  stall: workItemStallSchema.optional(),
  baseBehindBy: z.int().positive().optional(),
  detail: z.string().optional(),
  landRefusal: landRefusalDetailsSchema.partial().extend({
    candidateSha: gitShaSchema, reason: z.string().min(1), at: z.iso.datetime(),
  }).optional(),
  pendingMerge: pendingMergeSchema.optional(),
  mergeFallback: mergeFallbackSchema.optional(),
  baseSha: gitShaSchema.optional(),
  tipSha: gitShaSchema.optional(),
  targetSha: gitShaSchema.optional(),
  commit: candidateFields.commit,
  boardRefSha: candidateFields.boardRefSha,
  boardRev: candidateFields.boardRev,
  frozenBindingRev: candidateFields.frozenBindingRev,
  candidateSha: gitShaSchema.optional(),
  diffStat: z.string().optional(),
  changedTestFiles: workItemCandidateSchema.shape.changedTestFiles,
  checks: workItemCheckSchema.optional(),
  hostCheck: workItemCandidateSchema.shape.hostCheck,
  falsification: workItemCandidateSchema.shape.falsification,
  reviewVerdict: workItemCandidateSchema.shape.reviewVerdict,
  personInstructionCount: workItemCandidateSchema.shape.personInstructionCount,
  reworkCount: workItemCandidateSchema.shape.reworkCount,
  /** Only where the server knows it. Absent on a first attempt. */
  attemptReason: attemptReasonSchema.optional(),
  acceptance: workItemCandidateSchema.shape.acceptance,
  acceptanceActivity: z.enum(["candidate", "base_revision"]).optional(),
  hostCheckRunning: z.literal(true).optional(),
  /**
   * Only on an interrupted or failed Task: the update about it waits for the coordinator, or the coordinator works on
   * it, so the Task doesn't need the person now.
   */
  coordinatorHandles: z.literal(true).optional(),
});

export const reviewBlockerSchema = z.object({
  kind: z.literal("coordinator_approval"), cardId: z.string().min(1),
});

export const workItemSchema = z.discriminatedUnion("state", [
  workItemFields.extend({ state: workItemStateSchema.extract([
    "queued", "working", "failed", "interrupted", "cancelled", "discarded",
  ]) }),
  workItemFields.extend({ state: z.literal("waiting"), wait: workItemWaitSchema }),
  workItemFields.extend({
    state: z.literal("reviewing"),
    blockedBy: reviewBlockerSchema.optional(),
    /** The person stopped the coordinator. The review waits for its next start, which the Stop doesn't cause. */
    reviewStopped: z.literal(true).optional(),
    ...workItemCandidateSchema.shape,
  }),
  workItemFields.extend({ state: z.enum(["ready", "landing"]), ...workItemCandidateSchema.shape }),
  workItemFields.extend({
    state: z.literal("landed"),
    ...workItemCandidateSchema.shape,
    landedAt: z.iso.datetime(),
  }),
]).refine(item => !item.checks || item.checks.candidateSha === item.candidateSha, {
  path: ["checks", "candidateSha"],
  message: "Checks must refer to this candidate",
}).refine(item => !item.hostCheck || item.hostCheck.candidateSha === item.candidateSha, {
  path: ["hostCheck", "candidateSha"],
  message: "Host checks must refer to this candidate",
});

export const taskOutcomeCaughtBySchema = z.enum([
  "merge_conflict", "conflict_markers", "setup", "runner", "tests", "worker_error", "review", "acceptance",
]);

export const taskOutcomeSchema = z.object({
  id: workItemFields.shape.id,
  projectId: workItemFields.shape.projectId,
  workItemId: workItemFields.shape.id,
  taskNumber: workItemFields.shape.number,
  attempt: z.int().positive(),
  at: z.iso.datetime(),
  event: z.enum(["ready", "failed", "landed", "cancelled", "discarded"]),
  caughtBy: taskOutcomeCaughtBySchema.optional(),
  override: z.enum(["unreviewed", "acceptance_failed"]).optional(),
  candidateSha: gitShaSchema.optional(),
  check: z.object({
    outcome: z.union(workItemCheckSchema.options.map(check => check.shape.outcome)),
    failureKind: workItemCheckFailureKindSchema.optional(),
    counts: workItemCheckCountsSchema.optional(),
  }).optional(),
  diffFlags: workItemCandidateDiffFlagsSchema.optional(),
}).refine(outcome => outcome.caughtBy === undefined || outcome.event === "failed" ||
  (outcome.caughtBy === "acceptance" && outcome.event === "landed" && outcome.override === "acceptance_failed"), {
  path: ["caughtBy"],
  message: "A gate requires a failed Task outcome or an acceptance override at Land",
});

export const workItemMessageDeliverySchema = z.enum(["queued", "delivered", "cancelled", "failed"]);

export const workItemMessageSchema = z.object({
  id: z.string().min(1),
  workItemId: workItemFields.shape.id,
  source: z.enum(["user", "coordinator"]),
  text: z.string().min(1),
  createdAt: z.iso.datetime(),
  delivery: workItemMessageDeliverySchema,
  conversationMessageId: z.string().min(1).optional(),
  questionCardId: z.string().min(1).optional(),
});

export type WorkItemState = z.infer<typeof workItemStateSchema>;
export type WorkItemPhase = z.infer<typeof workItemPhaseSchema>;
export type WorkItemStall = z.infer<typeof workItemStallSchema>;
export type WorkItemWaitReason = z.infer<typeof workItemWaitReasonSchema>;
export type WorkItemWaitOwner = z.infer<typeof workItemWaitOwnerSchema>;
export type WorkItemWaitBlocker = z.infer<typeof workItemWaitBlockerSchema>;
export type WorkItemWait = z.infer<typeof workItemWaitSchema>;
export type WorkItemCheckCounts = z.infer<typeof workItemCheckCountsSchema>;
export type WorkItemCheckFailureKind = z.infer<typeof workItemCheckFailureKindSchema>;
export type WorkItemCheckSetup = z.infer<typeof workItemCheckSetupSchema>;
export type WorkItemCheck = z.infer<typeof workItemCheckSchema>;
export type WorkItemHostCheck = z.infer<typeof workItemHostCheckSchema>;
export type WorkItemCandidateDiffFlags = z.infer<typeof workItemCandidateDiffFlagsSchema>;
export type WorkItemCandidate = z.infer<typeof workItemCandidateSchema>;
export type WorkItemReviewVerdict = z.infer<typeof workItemReviewVerdictSchema>;
export type NotReviewedCode = z.infer<typeof notReviewedCodeSchema>;
export type AttemptReason = z.infer<typeof attemptReasonSchema>;
export type PendingMerge = z.infer<typeof pendingMergeSchema>;
export type MergeFallback = z.infer<typeof mergeFallbackSchema>;
export type WorkItem = z.infer<typeof workItemSchema>;
export type TaskOutcomeCaughtBy = z.infer<typeof taskOutcomeCaughtBySchema>;
export type TaskOutcome = z.infer<typeof taskOutcomeSchema>;
export type WorkItemMessageDelivery = z.infer<typeof workItemMessageDeliverySchema>;
export type WorkItemMessage = z.infer<typeof workItemMessageSchema>;
