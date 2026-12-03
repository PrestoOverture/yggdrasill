import { expect, test } from "bun:test";
import {
  conversationCardSchema, taskOutcomeSchema, taskOutcomesResponseSchema, testResultSchema,
  workItemCandidateDiffFlagsSchema, workItemWaitSchema, type TaskOutcome, type TaskOutcomesResponse,
} from "../src/index.js";

const at = "2026-12-03T09:05:00.000Z";
const sha = "a".repeat(40);
const task = { workItemId: "task-1", taskNumber: 1 };
const testResult = { file: "test/records.test.ts", name: "rejects an invalid record", status: "failed" };
const diffFlags = { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false };
const failedCard = { ...task, kind: "task_failed", detail: "Integration failed" };
const wait = {
  reason: "dependency",
  detail: "Wait for Task #1 to land",
  owner: { kind: "work_item", workItemId: task.workItemId },
  since: at,
  nextCheckAt: at,
};

test("JUnit test results keep assertion and error classifications on failed cases", () => {
  for (const failureKind of ["assertion", "error"]) {
    const result = { ...testResult, failureKind };
    expect(testResultSchema.parse(result)).toEqual(result);
    for (const status of ["passed", "skipped"]) {
      expect(testResultSchema.safeParse({ ...result, status }).success).toBe(false);
    }
  }
});

test("candidate diff flags say whether existing tests were modified", () => {
  for (const existingTestsModified of [true, false]) {
    const flags = { ...diffFlags, existingTestsModified };
    expect(workItemCandidateDiffFlagsSchema.parse(flags)).toEqual(flags);
  }
  expect(workItemCandidateDiffFlagsSchema.safeParse({ ...diffFlags, existingTestsModified: "true" }).success).toBe(false);
});

test("a conflict markers card identifies the worker tip and 1 to 50 repository-relative files", () => {
  const file = "src/data files/records.ts";
  const failure = { kind: "conflict_markers", tipSha: sha, files: [file] };
  const card = { ...failedCard, failure };
  expect(conversationCardSchema.parse(card)).toEqual(card);
  const maxFiles = Array.from({ length: 50 }, (_, i) => `src/file-${i}.ts`);
  const maxCard = { ...card, failure: { ...failure, files: maxFiles } };
  expect(conversationCardSchema.parse(maxCard)).toEqual(maxCard);
  for (const files of [[], [...maxFiles, file], [""], ["/tmp/file.ts"], ["C:\\tmp\\file.ts"], ["src/../file.ts"]]) {
    expect(conversationCardSchema.safeParse({ ...card, failure: { ...failure, files } }).success).toBe(false);
  }
  expect(conversationCardSchema.safeParse({ ...card, failure: { ...failure, tipSha: "123" } }).success).toBe(false);
  expect(conversationCardSchema.safeParse({ ...card, failure: { ...failure, candidateSha: sha } }).success).toBe(false);
});

test("only dependency waits can name a terminal prerequisite", () => {
  for (const state of ["failed", "cancelled", "discarded"]) {
    const blocked = { ...wait, blocker: { ...task, state } };
    expect(workItemWaitSchema.parse(blocked)).toEqual(blocked);
    for (const reason of ["approval", "input"]) {
      expect(workItemWaitSchema.safeParse({ ...blocked, reason }).success).toBe(false);
    }
  }
  expect(workItemWaitSchema.safeParse({ ...wait, blocker: { ...task, state: "ready" } }).success).toBe(false);
});

test("the Task outcome response keeps events and gate evidence for each attempt", () => {
  const base = { ...task, id: "outcome-1", projectId: "records", attempt: 1, at };
  const failed: TaskOutcome = {
    ...base,
    event: "failed",
    caughtBy: "tests",
    candidateSha: sha,
    check: { outcome: "failed", failureKind: "tests", counts: { passed: 3, failed: 1, skipped: 0 } },
    diffFlags: { ...diffFlags, existingTestsModified: true },
  };
  const ready: TaskOutcome = { ...base, id: "outcome-2", attempt: 2, event: "ready" };
  const response: TaskOutcomesResponse = { outcomes: [failed, ready] };
  expect(taskOutcomeSchema.parse(failed)).toEqual(failed);
  expect(taskOutcomesResponseSchema.parse(response)).toEqual(response);
  expect(taskOutcomesResponseSchema.parse({ outcomes: [] })).toEqual({ outcomes: [] });
  for (const event of ["ready", "landed", "cancelled", "discarded"]) {
    expect(taskOutcomeSchema.safeParse({ ...failed, event }).success).toBe(false);
  }
  for (const attempt of [0, 1.5]) {
    expect(taskOutcomeSchema.safeParse({ ...ready, attempt }).success).toBe(false);
  }
  expect(taskOutcomeSchema.safeParse({ ...ready, at: "2026-12-03" }).success).toBe(false);
  expect(taskOutcomeSchema.safeParse({ ...failed, check: { outcome: "skipped" } }).success).toBe(false);
  expect(taskOutcomeSchema.safeParse({ ...failed, check: { ...failed.check, failureKind: "assertion" } }).success).toBe(false);
  expect(taskOutcomeSchema.safeParse({ ...failed, check: { ...failed.check, counts: { passed: -1, failed: 1, skipped: 0 } } }).success).toBe(false);
});

test("legacy results, diff flags, failure cards and waits round-trip unchanged", () => {
  expect(testResultSchema.parse(testResult)).toEqual(testResult);
  expect(workItemCandidateDiffFlagsSchema.parse(diffFlags)).toEqual(diffFlags);
  expect(conversationCardSchema.parse(failedCard)).toEqual(failedCard);
  const refusal = { ...failedCard, failure: { kind: "land_refused", candidateSha: sha } };
  expect(conversationCardSchema.parse(refusal)).toEqual(refusal);
  expect(workItemWaitSchema.parse(wait)).toEqual(wait);
});
