import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { checkSkipsSchema, type CheckSkips, type WorkItem } from "@ygg/protocol";
import { gitLine, openRepository } from "../src/board/git.js";
import { boardStatePath, readBoardState } from "../src/board/state.js";
import { compareSkips, createSkipComparison, tallyTests } from "../src/m8/skips.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";
import { mergeTest, readText, until, type MergeHarness, type MergeServer } from "./fixtures/merge-harness.js";

isolateServerTemp();

type Status = "passed" | "failed" | "skipped";
const cases = (...list: [string, Status, string?][]) =>
  tallyTests(list.map(([name, status, suite]) => ({ file: "test_a.py", name, status, ...(suite && { suite }) }))).tests;
const compare = (target: ReturnType<typeof cases>, candidate: ReturnType<typeof cases>) => {
  const { tests, known, new: added } = compareSkips(candidate, target);
  return { known, new: added, changed: tests.filter(test => test.change).map(test => [test.name, test.change, test.count]) };
};

test("skips are compared by file, name and number", () => {
  const target = cases(["a", "passed"], ["b", "skipped"], ["c", "failed"], ["p", "skipped"], ["p", "passed"]);
  expect(compare(target, target)).toEqual({ known: 2, new: 0, changed: [] });
  // Passed or failed on the target and now skipped, a second skip of one name, and a new skipped test.
  expect(compare(target, cases(["a", "skipped"], ["b", "skipped"], ["c", "skipped"], ["p", "skipped"], ["p", "skipped"],
    ["d", "skipped"]))).toEqual({
    known: 2, new: 4, changed: [["a", "newly_skipped", 1], ["c", "newly_skipped", 1], ["p", "newly_skipped", 1], ["d", "added", 1]],
  });
  // One skip fixed and one new: the same number, and still seen.
  expect(compare(target, cases(["a", "skipped"], ["b", "passed"], ["c", "passed"], ["p", "skipped"], ["p", "passed"])))
    .toEqual({ known: 1, new: 1, changed: [["a", "newly_skipped", 1]] });
});

test("tests that are gone count only while the number of skips rose", () => {
  const target = cases(["a", "passed"], ["b", "passed"], ["c", "skipped"]);
  expect(compare(target, cases(["a", "passed"], ["c", "skipped"]))).toEqual({ known: 1, new: 0, changed: [] });
  // A module-level skip folds a file into one entry.
  expect(compare(target, cases(["test_a", "skipped"], ["c", "skipped"]))).toEqual({
    known: 1, new: 3, changed: [["test_a", "added", 1], ["a", "missing", 1], ["b", "missing", 1]],
  });
  // pytest leaves the class out of the name, which the suite keeps apart.
  expect(compare(cases(["x", "passed", "TestA"], ["x", "skipped", "TestB"]),
    cases(["x", "skipped", "TestA"], ["x", "passed", "TestB"])))
    .toEqual({ known: 0, new: 1, changed: [["x", "newly_skipped", 1]] });
});

test("a skipped test in the list says why, redacted and cut, and a target's stored result says nothing", async () => {
  const saved: unknown[] = [];
  const db = { commitTests: {
    get: () => ({ state: "ready", tests: tallyTests([{ name: "gone", status: "passed" }, { name: "old", status: "skipped" }]).tests }),
    save: (...args: unknown[]) => saved.push(args),
  } } as unknown as Parameters<typeof createSkipComparison>[0];
  const skips = createSkipComparison(db, "/unused", () => "2027-01-02T00:00:00.000Z");
  const cases = [
    { name: "works", status: "passed" as const },
    { name: "old", status: "skipped" as const, message: "needs token hunter2\nTraceback" },
    { name: "new", status: "skipped" as const, message: `${"x".repeat(195)}hunter2` },
    { name: "silent", status: "skipped" as const },
  ];
  const checks = { outcome: "partial" as const, counts: { passed: 1, failed: 0, skipped: 3 } } as Parameters<typeof skips.compare>[2];
  const check = { command: "test", cwd: ".", timeoutSec: 1 } as Parameters<typeof skips.compare>[1]["check"];
  const result = await skips.compare({} as Parameters<typeof skips.compare>[0], { targetSha: "a".repeat(40), check }, checks, cases, {
    signal: new AbortController().signal, redact: text => text.replaceAll("hunter2", "••••"), onRun: () => {},
  });
  expect(checkSkipsSchema.parse(result)).toEqual(result);
  expect(result.tests).toEqual([
    { name: "new", count: 1, change: "added", message: `${"x".repeat(195)}••••` },
    { name: "silent", count: 1, change: "added" },
    { name: "gone", count: 1, change: "missing" },
    { name: "old", count: 1, message: "needs token ••••" },
  ]);
  skips.remember("project", "b".repeat(40), check, checks as Parameters<typeof skips.remember>[3], cases);
  expect(saved).toHaveLength(1);
  expect(JSON.stringify(saved)).not.toContain("hunter2");
});

/** One case per file below tests/, skipped when the file says so. */
const project = {
  "report.sh": `printf '<testsuites><testsuite>'
for file in tests/*; do
  if grep -q skip "$file"; then printf '<testcase name="%s"><skipped/></testcase>' "$file"
  else printf '<testcase name="%s"/>' "$file"; fi
done
printf '</testsuite></testsuites>'
`,
  "tests/a": "ok\n",
  "tests/b": "skip\n",
};
const COMPARING = "Checking which tests the target skips";

/** The target has no tests/new-* file, so only its run waits while the hold file is there. */
async function useProjectTests(h: MergeHarness, testCommand = `while test -f '${join(h.dir, "hold-target")}' && ` +
  `! ls tests/new-* >/dev/null 2>&1; do sleep 0.03; done; sh report.sh > "$YGG_JUNIT_PATH"`) {
  return h.commit({ ".yggdrasill/board.json": JSON.stringify({ ...JSON.parse(h.board(2)), testCommand }) });
}

/** Logs every checkout the server makes: one to build each candidate, and one for each run of a target. */
const logCheckouts = `case "$*" in *"worktree add"*) echo "$*" >> "$fixture/checkouts.log" ;; esac`;
const checkoutsAt = async (h: MergeHarness, sha: string) =>
  (await readText(join(h.dir, "checkouts.log"))).split("\n").filter(line => line.includes(" --detach ") && line.endsWith(` ${sha}`)).length;

function skipsOf(item: WorkItem): CheckSkips {
  if (item.checks?.outcome !== "partial") throw new Error(`Expected a partial check: ${JSON.stringify(item.checks)}`);
  return checkSkipsSchema.parse(item.checks.skips);
}

const integrationCheckouts = async (h: MergeHarness) =>
  (await gitLine(h.root, "worktree", "list", "--porcelain")).split("\n")
    .flatMap(line => /^worktree .*\/integration-([^/]+)$/.exec(line)?.[1] ?? []).sort();
const candidateCheckouts = (h: MergeHarness, ...numbers: number[]) =>
  numbers.map(number => h.record(number).integrationId!).sort();
function storedRuns(h: MergeHarness, sha: string) {
  const database = new Database(join(h.dir, "data", "ygg.db"), { readonly: true });
  try {
    return database.query<{ body: string }, [string]>("SELECT body FROM m12_commit_tests WHERE sha = ?")
      .all(sha).map(row => JSON.parse(row.body).state);
  } finally { database.close(); }
}

const comparing = (server: MergeServer, number: number) =>
  server.when(number, "compares skips", item => item.detail === COMPARING);

mergeTest("skips the target has too are clean: dependents start, and one click each merges", async h => {
  const main = await useProjectTests(h);
  await h.finished("One", { "tests/new-1": "ok\n" });
  await h.finished("Two", { "tests/new-2": "ok\n" });
  h.queued("Three", "Add one more test", { dependsOn: [h.record(1).item.id] });
  await h.worker("echo ok > tests/new-3");
  const server = await h.start(logCheckouts);
  const first = await server.state(1, "ready");
  await server.state(2, "ready");
  expect(skipsOf(first)).toEqual({
    tests: [{ name: "tests/b", count: 1 }], omitted: 0,
    comparison: { state: "compared", targetSha: main, known: 1, new: 0 },
  });
  // Both needed the target, which ran once: two checkouts to build them and one for the run.
  expect(await checkoutsAt(h, main)).toBe(3);
  expect(await integrationCheckouts(h)).toEqual(candidateCheckouts(h, 1, 2));
  expect(first.reviewVerdict?.outcome).toBe("approved");
  const dependent = await server.when(3, "starts on #1", item => !!item.baseSha);
  expect(dependent.baseSha).toBe(first.candidateSha);
  const stacked = await server.when(3, "is checked", item => item.state === "ready" || item.state === "reviewing");
  expect(skipsOf(stacked).comparison).toEqual({ state: "compared", targetSha: first.candidateSha!, known: 1, new: 0 });

  await server.click(1);
  await server.click(2);
  await server.state(1, "landed");
  const second = await server.state(2, "landed");
  expect(second.reviewVerdict?.summary).toContain("approval carried over");
  expect(skipsOf(second).comparison).toMatchObject({ targetSha: first.candidateSha, known: 1, new: 0 });
  // The first candidate's own result is the stored one for its commit: #2 and #3 build on it, without a run.
  expect(await checkoutsAt(h, first.candidateSha!)).toBe(2);
}, project);

mergeTest("why a test is skipped reaches the Ready Task and, after Merge, the Board's run", async h => {
  await useProjectTests(h);
  await h.finished("Silence", { "tests/a": "skip\n" });
  const server = await h.start();
  const ready = await server.state(1, "ready");
  expect(skipsOf(ready).tests.map(({ name, message }) => [name, message]))
    .toEqual([["tests/a", "needs the network"], ["tests/b", "needs the network"]]);
  await server.click(1, { confirmPartialChecks: true });
  const landed = await server.state(1, "landed");
  const statePath = await boardStatePath(await openRepository(h.root));
  const run = await until("the recorded run", async () =>
    readBoardState(statePath).runs.find(run => run.commit === landed.candidateSha));
  // The script's report names no file, so its results are kept beside the located ones.
  expect(run.unlocatedResults!.map(({ name, message }) => [name, message]))
    .toEqual([["tests/a", "needs the network"], ["tests/b", "needs the network"]]);
}, { ...project, "report.sh": project["report.sh"].replace("<skipped/>", '<skipped message="needs the network"/>') });

mergeTest("a silenced test is named, and the person confirms it", async h => {
  const main = await useProjectTests(h);
  await h.finished("Silence", { "tests/a": "skip\n", "tests/new-1": "ok\n" });
  const server = await h.start();
  const ready = await server.state(1, "ready");
  expect(skipsOf(ready)).toEqual({
    tests: [{ name: "tests/a", count: 1, change: "newly_skipped" }, { name: "tests/b", count: 1 }], omitted: 0,
    comparison: { state: "compared", targetSha: main, known: 1, new: 1 },
  });
  // A new skip takes no approval along.
  expect(ready.reviewVerdict).toMatchObject({ outcome: "not_reviewed" });
  await expect(server.click(1)).rejects.toThrow(/partial_checks_confirmation_required.*newly_skipped/);
  await server.click(1, { confirmPartialChecks: true });
  await server.state(1, "landed");
}, project);

mergeTest("a record from before the comparison asks as it did", async h => {
  await useProjectTests(h);
  await h.finished("One", { "tests/new-1": "ok\n" });
  let server = await h.start();
  await server.state(1, "ready");
  await server.kill();
  h.edit(1, record => { if (record.item.checks?.outcome === "partial") delete record.item.checks.skips; });
  server = await h.start();
  await expect(server.click(1)).rejects.toThrow(/partial_checks_confirmation_required/);
}, project);

mergeTest("skips that couldn't be compared say why, and Rebase & retest tries the target again", async h => {
  const main = await useProjectTests(h, 'test -f tests/new-1 || exit 2; sh report.sh > "$YGG_JUNIT_PATH"');
  await h.finished("One", { "tests/new-1": "ok\n" });
  const server = await h.start(logCheckouts);
  const ready = await server.state(1, "ready");
  expect(skipsOf(ready)).toEqual({
    tests: [{ name: "tests/b", count: 1 }], omitted: 0, comparison: { state: "not_compared", reason: "target_failed" },
  });
  expect(await checkoutsAt(h, main)).toBe(2);
  await expect(server.click(1)).rejects.toThrow(/target_failed/);
  await server.retest(1);
  await until("#1 is rebuilt", async () => await checkoutsAt(h, main) === 4 ? true : undefined);
}, project);

mergeTest("candidates share a run of the target that goes on while one of them wants it", async h => {
  const main = await useProjectTests(h);
  await h.signal("hold-target");
  await h.finished("One", { "tests/new-1": "ok\n" });
  await h.finished("Two", { "tests/new-2": "ok\n" });
  const server = await h.start(logCheckouts);
  await comparing(server, 1);
  await comparing(server, 2);
  await until("the run of the target", async () => await checkoutsAt(h, main) === 3 ? true : undefined);
  await server.cancel(1);
  expect(storedRuns(h, main)).toEqual(["running"]);
  await rm(join(h.dir, "hold-target"));
  expect(skipsOf(await server.state(2, "ready")).comparison).toMatchObject({ state: "compared", known: 1, new: 0 });
  expect(await checkoutsAt(h, main)).toBe(3);
  expect(storedRuns(h, main)).toEqual(["ready"]);
}, project);

mergeTest("cancelling the only Task that waits ends the run of the target and removes its checkout", async h => {
  const main = await useProjectTests(h);
  await h.signal("hold-target");
  await h.finished("One", { "tests/new-1": "ok\n" });
  const server = await h.start();
  await comparing(server, 1);
  await until("the run of the target", async () => storedRuns(h, main).length ? true : undefined);
  await server.cancel(1);
  expect(storedRuns(h, main)).toEqual([]);
  expect(await integrationCheckouts(h)).toEqual(candidateCheckouts(h, 1));
}, project);

mergeTest("a server killed during the run of the target starts it again and leaves no checkout", async h => {
  const main = await useProjectTests(h);
  await h.signal("hold-target");
  await h.finished("One", { "tests/new-1": "ok\n" });
  let server = await h.start();
  await comparing(server, 1);
  await until("the run of the target", async () => (await integrationCheckouts(h)).length === 2 ? true : undefined);
  await server.kill();
  await rm(join(h.dir, "hold-target"));
  server = await h.start();
  expect(skipsOf(await server.state(1, "ready")).comparison).toMatchObject({ state: "compared", targetSha: main, known: 1 });
  expect(await integrationCheckouts(h)).toEqual(candidateCheckouts(h, 1));
  expect(storedRuns(h, main)).toEqual(["ready"]);
}, project);
