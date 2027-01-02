import { expect, test } from "bun:test";
import { checkSkipsSchema, isCleanCheck, workItemCheckSchema, type CheckSkips } from "../src/index.js";

const targetSha = "b".repeat(40);
const record = {
  outcome: "partial" as const, candidateSha: "a".repeat(40), command: "pytest", cwd: ".", timeoutSec: 900,
  exitCode: 0 as const, finishedAt: "2027-01-02T00:00:00.000Z", counts: { passed: 3, failed: 0, skipped: 1 },
};
const compared = (added: number): CheckSkips => ({
  tests: [{ file: "test_a.py", name: "pytest > test_x", count: 1 }], omitted: 0,
  comparison: { state: "compared", targetSha, known: 1, new: added },
});

test("only a full pass, or a pass whose skips are all the target's, is clean", () => {
  expect(isCleanCheck({ outcome: "passed" })).toBe(true);
  expect(isCleanCheck({ ...record, skips: compared(0) })).toBe(true);
  expect(isCleanCheck({ ...record, skips: compared(1) })).toBe(false);
  expect(isCleanCheck({ ...record, counts: { passed: 0, failed: 0, skipped: 1 }, skips: compared(0) })).toBe(false);
  expect(isCleanCheck({
    ...record, skips: { tests: [], omitted: 1, comparison: { state: "not_compared", reason: "target_failed" } },
  })).toBe(false);
  // A record from before the comparison asks as it did.
  expect(isCleanCheck(record)).toBe(false);
  for (const outcome of ["unavailable", "failed", "timed_out", "error"] as const) expect(isCleanCheck({ outcome })).toBe(false);
  expect(isCleanCheck(undefined)).toBe(false);
});

test("the skipped tests are an addition to the stored partial check", () => {
  const stored = { ...record, skips: compared(0) };
  expect(workItemCheckSchema.parse(stored)).toEqual(stored);
  expect(workItemCheckSchema.parse(record)).toEqual(record);
  const many = Array.from({ length: 101 }, (_, i) => ({ name: `test_${i}`, count: 1 }));
  expect(checkSkipsSchema.safeParse({ ...compared(0), tests: many }).success).toBe(false);
});
