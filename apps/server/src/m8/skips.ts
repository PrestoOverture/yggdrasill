import { randomUUID } from "node:crypto";
import {
  MAX_SKIPPED_TESTS, type CheckSkips, type Project, type SkipComparisonProblem, type SkippedTest, type WorkItemCheck,
} from "@ygg/protocol";
import { skipReason, type JUnitCase } from "../board/junit.js";
import { testIdentityKey } from "../board/test-identity.js";
import { createIntegrationWorktree } from "../orchestration/worktrees.js";
import type { CommitTests, openM8Store } from "../store/m8.js";
import { finishedWithReport } from "./falsification.js";
import { boardCheck, checkConfinedCommit, removeIntegration } from "./integration.js";

const MAX_NAME_LENGTH = 300;

/** How the cases of one test ended. */
export type TestTally = { file?: string; suite?: string; name: string; passed: number; failed: number; skipped: number };
type ReportCase = Pick<JUnitCase, "file" | "name" | "status" | "message"> & { suite?: string };
type Check = NonNullable<ReturnType<typeof boardCheck>>;
type PartialCheck = Extract<WorkItemCheck, { outcome: "partial" }>;

export function tallyTests(cases: readonly ReportCase[]) {
  const tests = new Map<string, TestTally>();
  let unnamedSkips = 0;
  for (const result of cases) {
    const { file, suite, name, status } = result;
    if (!name) {
      if (status === "skipped") unnamedSkips++;
      continue;
    }
    const key = testIdentityKey(result);
    let tally = tests.get(key);
    if (!tally) tests.set(key, tally = { ...(file && { file }), ...(suite && { suite }), name, passed: 0, failed: 0, skipped: 0 });
    tally[status]++;
  }
  return { tests: [...tests.values()], unnamedSkips };
}

const listed = ({ file, suite, name }: TestTally, count: number, change?: SkippedTest["change"]): SkippedTest =>
  ({ ...(file && { file }), ...(suite && { suite }), name, count, ...(change && { change }) });
const skippedTests = (tests: readonly TestTally[]) => tests.filter(test => test.skipped).map(test => listed(test, test.skipped));
const casesOf = (tests: readonly SkippedTest[]) => tests.reduce((sum, test) => sum + test.count, 0);

/**
 * What a check skips that its target doesn't: cases the target ran that are skipped now, tests the target doesn't have,
 * and, only while the number of skips rose, cases the target ran that are gone. New skips come first.
 */
export function compareSkips(candidate: readonly TestTally[], target: readonly TestTally[]) {
  const before = new Map(target.map(test => [testIdentityKey(test), test]));
  const after = new Map(candidate.map(test => [testIdentityKey(test), test]));
  const added: SkippedTest[] = [];
  const known: SkippedTest[] = [];
  for (const [key, test] of after) {
    if (!test.skipped) continue;
    const old = before.get(key);
    const same = Math.min(test.skipped, old?.skipped ?? 0);
    const silenced = Math.min(test.skipped - same, old ? old.passed + old.failed : 0);
    if (silenced) added.push(listed(test, silenced, "newly_skipped"));
    if (test.skipped > same + silenced) added.push(listed(test, test.skipped - same - silenced, "added"));
    if (same) known.push(listed(test, same));
  }
  const skips = (tests: readonly TestTally[]) => tests.reduce((sum, test) => sum + test.skipped, 0);
  if (skips(candidate) > skips(target)) {
    for (const [key, old] of before) {
      const now = after.get(key);
      const gone = Math.min(old.passed + old.failed,
        old.passed + old.failed + old.skipped - (now ? now.passed + now.failed + now.skipped : 0));
      if (gone > 0) added.push(listed(old, gone, "missing"));
    }
  }
  return { tests: [...added, ...known], known: casesOf(known), new: casesOf(added) };
}

/** Why the report says each skipped test is skipped, by identity. Not part of a tally, which is stored for a target. */
function skipReasons(cases: readonly ReportCase[]) {
  const reasons = new Map<string, string>();
  for (const result of cases) {
    if (result.status !== "skipped" || !result.message) continue;
    const key = testIdentityKey(result);
    if (!reasons.has(key)) reasons.set(key, result.message);
  }
  return reasons;
}

/** The stored details: a bounded list of names and reasons, and how many cases it leaves out. */
function evidence(tests: readonly SkippedTest[], skipped: number, comparison: CheckSkips["comparison"],
  redact: (text: string) => string, reasons: ReadonlyMap<string, string>): CheckSkips {
  const shown = tests.slice(0, MAX_SKIPPED_TESTS).map(test => {
    const said = test.change === "missing" ? undefined : reasons.get(testIdentityKey(test));
    const message = said === undefined ? undefined : skipReason(redact(said));
    return {
      ...test,
      ...(test.file && { file: redact(test.file) }),
      ...(test.suite && { suite: redact(test.suite).slice(0, MAX_NAME_LENGTH) }),
      name: redact(test.name).slice(0, MAX_NAME_LENGTH),
      ...(message && { message }),
    };
  });
  // The report can count skipped cases that it doesn't name, and missing tests come on top of the skipped ones.
  const unnamed = Math.max(0, skipped - casesOf(tests.filter(test => test.change !== "missing")));
  return { tests: shown, omitted: casesOf(tests.slice(MAX_SKIPPED_TESTS)) + unnamed, comparison };
}

/** Which test settings a stored result belongs to. The dependency setup follows from the commit and these. */
const settingsOf = ({ command, cwd, junitPath }: Check) => JSON.stringify([command, cwd, junitPath ?? null]);

type Known = Exclude<CommitTests, { state: "running" }>;

function abortable<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export function createSkipComparison(db: ReturnType<typeof openM8Store>, dataDir: string, date: () => string) {
  const jobs = new Map<string, { controller: AbortController; done: Promise<Known>; waiting: number }>();
  const live = new Set<string>();

  /** A complete confined run of a commit is a result that later candidates on it compare with. */
  function remember(projectId: string, sha: string, check: Check | undefined, checks: WorkItemCheck,
    cases: readonly ReportCase[] | undefined) {
    if (!check || !cases || (checks.outcome !== "passed" && checks.outcome !== "partial")) return;
    const { tests, unnamedSkips } = tallyTests(cases);
    if (!unnamedSkips) db.commitTests.save(projectId, sha, settingsOf(check), { state: "ready", tests });
  }

  async function run(project: Project, sha: string, check: Check, signal: AbortSignal): Promise<Known> {
    const id = randomUUID();
    const settings = settingsOf(check);
    const failed = (problem: SkipComparisonProblem): Known => ({ state: "failed", problem, timeoutSec: check.timeoutSec });
    // Saved first, so that a start after a killed server can remove the checkout.
    db.commitTests.save(project.id, sha, settings, { state: "running", id });
    live.add(id);
    let result = failed("target_failed");
    try {
      const { path } = await createIntegrationWorktree(project.path, id, sha);
      let cases: JUnitCase[] | undefined;
      const checks = await checkConfinedCommit(project, path, sha, check, dataDir, id, signal, date,
        found => { cases = found; });
      const { tests, unnamedSkips } = tallyTests(cases ?? []);
      if (checks.outcome === "timed_out") result = failed("target_timed_out");
      else if (checks.outcome === "unavailable") result = failed("target_unnamed");
      else if (finishedWithReport(checks) && !checks.reportProblem?.omissions) {
        result = cases && !unnamedSkips ? { state: "ready", tests } : failed("target_unnamed");
      }
    } catch {
      // The run failed, which is what the record says.
    } finally {
      await removeIntegration(project, id).catch(() => console.error(`Could not remove the target checkout ${id}`));
      live.delete(id);
    }
    if (signal.aborted) {
      db.commitTests.stopped(project.id, sha, settings, id);
      throw signal.reason;
    }
    db.commitTests.save(project.id, sha, settings, result);
    return result;
  }

  /** Candidates that need the same run share it. It ends early only when none of them wants it any more. */
  async function shared(project: Project, sha: string, check: Check, signal: AbortSignal) {
    signal.throwIfAborted();
    const key = JSON.stringify([project.id, sha, settingsOf(check), check.timeoutSec]);
    let job = jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      const created = job = { controller, done: run(project, sha, check, controller.signal), waiting: 0 };
      jobs.set(key, created);
      void created.done.finally(() => { if (jobs.get(key) === created) jobs.delete(key); }).catch(() => {});
    }
    job.waiting++;
    try {
      return await abortable(job.done, signal);
    } finally {
      if (!--job.waiting && signal.aborted) {
        if (jobs.get(key) === job) jobs.delete(key);
        job.controller.abort();
        // Whoever stops this candidate also waits for the run to be gone.
        await job.done.catch(() => {});
      }
    }
  }

  /**
   * The skipped tests of a candidate's check against its target. Runs the target, confined, only when no stored result
   * of that commit fits and the comparison can still decide something.
   */
  async function compare(project: Project, { targetSha, check }: { targetSha: string; check: Check }, checks: PartialCheck,
    cases: readonly ReportCase[] | undefined, { signal, redact, onRun }: {
      signal: AbortSignal; redact: (text: string) => string; onRun: () => void;
    }): Promise<CheckSkips> {
    const { tests, unnamedSkips } = tallyTests(cases ?? []);
    const { passed, skipped } = checks.counts;
    const reasons = skipReasons(cases ?? []);
    const without = (reason: SkipComparisonProblem) =>
      evidence(skippedTests(tests), skipped, { state: "not_compared", reason }, redact, reasons);
    if (!passed) return without("nothing_passed");
    if (unnamedSkips || casesOf(skippedTests(tests)) < skipped) return without("unnamed");
    let target = db.commitTests.get(project.id, targetSha, settingsOf(check));
    if (!target || target.state === "running" || (target.state === "failed" && target.timeoutSec !== check.timeoutSec)) {
      onRun();
      target = await shared(project, targetSha, check, signal);
    }
    if (target.state === "failed") return without(target.problem);
    const compared = compareSkips(tests, target.tests);
    return evidence(compared.tests, skipped,
      { state: "compared", targetSha, known: compared.known, new: compared.new }, redact, reasons);
  }

  /** Checkouts of target runs that a killed server left behind. */
  async function sweep(project: Project) {
    for (const { sha, settings, id } of db.commitTests.running(project.id)) {
      if (live.has(id)) continue;
      try {
        await removeIntegration(project, id);
        db.commitTests.stopped(project.id, sha, settings, id);
      } catch {
        console.error(`Could not remove the target checkout ${id}. Will retry at startup.`);
      }
    }
  }

  return { remember, compare, sweep };
}
