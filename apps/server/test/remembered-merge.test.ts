import { expect } from "bun:test";
import { takeBackMergeRefusedSchema } from "@ygg/protocol";
import { isolateServerTemp } from "./fixtures/temp-root.js";
import { mergeTest, until, type MergeHarness, type MergeServer } from "./fixtures/merge-harness.js";

isolateServerTemp();

/** Two approved Tasks. The first has merged and the click on the second waits for its rebuild, whose checks are held. */
async function waiting(h: MergeHarness, { first = { "one.txt": "one\n" }, second = { "two.txt": "two\n" } }: Record<string, Record<string, string>> = {}) {
  await h.finished("Add one", first);
  await h.finished("Add two", second);
  const server = await h.start();
  await Promise.all([server.state(1, "ready"), server.state(2, "ready")]);
  const seen = await server.task(2);
  await server.click(1);
  await server.state(1, "landed");
  await h.holdChecks();
  await server.click(2);
  const pending = await server.when(2, "waits for its rebuild", item => item.pendingMerge !== undefined && item.phase === "checking");
  expect(pending).toMatchObject({ state: "working" });
  return { server, seen };
}

/** The click ended. The Task is Ready again, was not merged, and a new click works. */
async function fellBack(h: MergeHarness, server: MergeServer, code: string, confirm?: { confirmPartialChecks: true }) {
  const head = await h.git("rev-parse", "main");
  const ready = await server.state(2, "ready");
  expect(ready.mergeFallback?.code).toBe(code as "interrupted");
  expect(ready.mergeFallback?.reason).toEndWith(".");
  expect(ready.pendingMerge).toBeUndefined();
  await Bun.sleep(150);
  expect(await h.git("rev-parse", "main")).toBe(head);
  const landing = await server.click(2, confirm);
  expect(landing.mergeFallback).toBeUndefined();
  expect((await server.state(2, "landed")).mergeFallback).toBeUndefined();
  return ready;
}

mergeTest("one click on each of three Ready Tasks merges all three, also when the server is killed while the second rebuilds", async h => {
  for (const name of ["one", "two", "three"]) await h.finished(`Add ${name}`, { [`${name}.txt`]: `${name}\n` });
  let server = await h.start();
  await Promise.all([1, 2, 3].map(number => server.state(number, "ready")));
  await h.holdChecks();
  for (const number of [1, 2, 3]) await server.click(number);
  await server.state(1, "landed");
  await server.when(2, "is being checked", item => item.phase === "checking" && item.pendingMerge !== undefined);
  const third = await server.when(3, "waits its turn", item => item.pendingMerge?.afterTaskNumber === 2);
  expect(third).toMatchObject({ state: "working", detail: "Waiting for #2 to merge first" });
  const cards = await server.cards("task_rebuilding");
  expect(cards.map(card => [card.taskNumber, card.mergeRemembered])).toEqual([[2, true], [3, true]]);

  await server.kill();
  server = await h.start();
  expect((await server.task(2)).pendingMerge?.clickedAt).toBeDefined();
  expect((await server.task(3)).pendingMerge?.clickedAt).toBe(third.pendingMerge!.clickedAt);
  await h.releaseChecks();
  await Promise.all([2, 3].map(number => server.state(number, "landed")));
  expect(await h.log()).toEqual(["Merge Task #3: Add three", "Merge Task #2: Add two", "Merge Task #1: Add one", "Initial project"]);
  // One build before the clicks and one rebuild after them. The restart repeats only the one it interrupted.
  expect([1, 2, 3].map(number => h.record(number).integrationAttempt)).toEqual([1, 3, 2]);
  expect(await server.cards("task_landed")).toHaveLength(3);
  expect(await h.git("status", "--porcelain")).toBe("");
});

mergeTest("an approval is carried over when only main moved, and says so once", async h => {
  await h.finished("Add one", { "one.txt": "one\n" });
  const server = await h.start();
  await server.state(1, "ready");
  for (const change of ["a", "b"]) {
    const { candidateSha } = await server.task(1);
    await h.commit({ [`${change}.txt`]: change });
    await server.retest(1);
    const ready = await server.when(1, "is rebuilt", item => item.state === "ready" && item.candidateSha !== candidateSha);
    expect(ready.reviewVerdict).toEqual({ outcome: "approved",
      summary: "Does what the brief asks (approval carried over: the Task's work is unchanged)" });
    expect(ready.mergeFallback).toBeUndefined();
  }
});

mergeTest("rebuilt checks that skip cases need a new click, with the usual confirmation", async h => {
  const { server } = await waiting(h);
  await h.skipCases(2);
  await h.releaseChecks();
  const ready = await fellBack(h, server, "checks_incomplete", { confirmPartialChecks: true });
  expect(ready.mergeFallback!.reason).toContain("2 test cases");
});

mergeTest("a click that needed a confirmation is not remembered", async h => {
  await h.skipCases(1);
  await h.finished("Add one", { "one.txt": "one\n" });
  const server = await h.start();
  const { candidateSha } = await server.state(1, "ready");
  await h.commit({ "main.txt": "moved\n" });
  await h.skipCases(0);
  await server.click(1, { confirmPartialChecks: true });
  const ready = await server.when(1, "is rebuilt", item => item.state === "ready" && item.candidateSha !== candidateSha);
  expect(ready).toMatchObject({ checks: { outcome: "passed" } });
  expect(ready.pendingMerge).toBeUndefined();
  expect((await server.cards("task_rebuilding"))[0].mergeRemembered).toBeUndefined();
  await Bun.sleep(150);
  expect((await server.task(1)).state).toBe("ready");
});

mergeTest("a rebuilt candidate that nobody approved needs a new click", async h => {
  const { server: first } = await waiting(h);
  await first.kill();
  h.edit(2, record => { delete record.approval; });
  const server = await h.start();
  await h.releaseChecks();
  await fellBack(h, server, "not_approved");
});

mergeTest("a rebuilt candidate that acceptance did not pass needs a new click", async h => {
  const { server: first } = await waiting(h);
  await h.releaseChecks();
  await first.kill();
  // The gate has run and the Ready card is all that is missing.
  const candidate = h.record(2).item;
  h.edit(2, record => {
    record.acceptance = { packageId: "package", version: 1, baseSha: candidate.baseSha! };
    record.pendingReady = { verdict: { outcome: "approved", summary: "Approved" }, falsify: false };
    record.item = { ...record.item, checks: { outcome: "passed", candidateSha: candidate.candidateSha!, command: "true", cwd: ".",
      timeoutSec: 10, exitCode: 0, finishedAt: new Date().toISOString() } } as typeof record.item;
  });
  const server = await h.start();
  const ready = await server.state(2, "ready");
  expect(ready.mergeFallback?.code).toBe("acceptance_failed");
  expect(ready.pendingMerge).toBeUndefined();
});

mergeTest("a click taken back during the rebuild ends there, and the rebuild still finishes", async h => {
  const { server, seen } = await waiting(h);
  const taken = await server.takeBack(2);
  expect(taken).toMatchObject({ status: 200, body: { state: "working", mergeFallback: { code: "taken_back" } } });
  const again = await server.takeBack(2);
  expect(again.status).toBe(409);
  expect(takeBackMergeRefusedSchema.parse(again.body).code).toBe("no_pending_merge");
  await h.releaseChecks();
  const ready = await fellBack(h, server, "taken_back");
  expect(ready.candidateSha).not.toBe(seen.candidateSha);
  const late = await server.takeBack(2);
  expect(late.status).toBe(409);
  expect(takeBackMergeRefusedSchema.parse(late.body).code).toBe("merge_started");
});

mergeTest("a click taken back is forgotten once the checks fail or the Task gets a message, so only a mere recheck names it", async h => {
  await h.worker("test ! -f two.txt || mv two.txt renamed.txt");
  const { server } = await waiting(h, { first: { "breaks.txt": "" } });
  expect((await server.takeBack(2)).status).toBe(200);
  expect(await server.task(2)).toMatchObject({ state: "working", phase: "checking", mergeFallback: { code: "taken_back" } });
  await h.releaseChecks();
  expect((await server.state(2, "interrupted")).mergeFallback).toBeUndefined();
  await server.message(2, "Use another file name");
  expect((await server.state(2, "ready")).mergeFallback).toBeUndefined();

  await h.commit({ "three.txt": "three\n" });
  await h.holdChecks();
  await server.click(2);
  await server.when(2, "waits for its rebuild", item => item.pendingMerge !== undefined && item.phase === "checking");
  expect((await server.takeBack(2)).body).toMatchObject({ mergeFallback: { code: "taken_back" } });
  await server.message(2, "Does it also work offline?");
  expect((await server.task(2)).mergeFallback).toBeUndefined();
  await h.releaseChecks();
  expect((await server.state(2, "ready")).mergeFallback).toBeUndefined();
});

mergeTest("taking back the click that others wait for lets them go on", async h => {
  for (const name of ["one", "two", "three"]) await h.finished(`Add ${name}`, { [`${name}.txt`]: `${name}\n` });
  const server = await h.start();
  await Promise.all([1, 2, 3].map(number => server.state(number, "ready")));
  await h.holdChecks();
  for (const number of [1, 2, 3]) await server.click(number);
  await server.when(2, "is being checked", item => item.phase === "checking");
  await server.when(3, "waits its turn", item => item.pendingMerge?.afterTaskNumber === 2);
  expect((await server.takeBack(2)).status).toBe(200);
  const next = await server.when(3, "is being checked", item => item.phase === "checking");
  expect(next.pendingMerge?.afterTaskNumber).toBeUndefined();
  await h.releaseChecks();
  await server.state(3, "landed");
  expect((await server.state(2, "ready")).mergeFallback?.code).toBe("taken_back");
});

mergeTest("a new message ends the click, even if the worker then changes nothing", async h => {
  await h.worker(`echo "Yes, it does"`);
  const { server, seen } = await waiting(h);
  await server.message(2, "Does it also work offline?");
  expect((await server.task(2)).mergeFallback?.code).toBe("new_message");
  await h.releaseChecks();
  // The approval was given before the message, so it does not carry over either.
  const ready = await fellBack(h, server, "new_message");
  expect(ready).toMatchObject({ tipSha: seen.tipSha, reviewVerdict: { outcome: "not_reviewed" } });
});

mergeTest("checks that fail on the newer main end the click, and the worker's fix needs a new one", async h => {
  await h.worker("mv two.txt renamed.txt");
  const { server, seen } = await waiting(h, { first: { "breaks.txt": "" } });
  await h.releaseChecks();
  // The report names no failing case, so the worker waits for a message.
  const parked = await server.state(2, "interrupted");
  expect(parked.mergeFallback?.code).toBe("checks_failed");
  await server.message(2, "Use another file name");
  const ready = await fellBack(h, server, "checks_failed");
  expect(ready.tipSha).not.toBe(seen.tipSha);
});

mergeTest("a Task that is ready on the current main merges at once, and the one still rebuilding starts over", async h => {
  const { server } = await waiting(h);
  await server.kill();
  await h.holdChecks("two.txt");
  await h.finished("Add three", { "three.txt": "three\n" });
  const again = await h.start();
  const checking = await again.when(2, "is being checked", item => item.phase === "checking");
  await again.state(3, "ready");
  await again.click(3);
  const { candidateSha } = await again.state(3, "landed");
  // Its checks are still held, so only a new rebuild can have the new target.
  const restarted = await again.when(2, "is checked on the newest main", item => item.targetSha === candidateSha);
  expect(restarted.pendingMerge).toEqual(checking.pendingMerge!);
  await h.releaseChecks();
  await again.state(2, "landed");
  expect(await h.log()).toEqual(["Merge Task #2: Add two", "Merge Task #3: Add three", "Merge Task #1: Add one", "Initial project"]);
});

mergeTest("the person's uncommitted edit stops a remembered merge like a clicked one", async h => {
  const { server } = await waiting(h, { second: { "readme.md": "Intro\nTask\n" } });
  await h.put({ "readme.md": "Intro\nmine\n" });
  await h.releaseChecks();
  const refused = await server.when(2, "is refused", item => item.landRefusal !== undefined);
  expect(refused).toMatchObject({ state: "ready", landRefusal: { kind: "local_changes", paths: ["readme.md"] } });
  expect(refused.pendingMerge).toBeUndefined();
  expect(await Bun.file(`${h.root}/readme.md`).text()).toBe("Intro\nmine\n");
  await Bun.sleep(150);
  expect((await server.task(2)).state).toBe("ready");
  await h.git("restore", "readme.md");
  await server.click(2);
  await server.state(2, "landed");
});

// Each script runs in a `git` that the server finds first on its PATH. $PPID is the server.
const killAt = {
  "after the rebuild, before Git changed anything": `case " $* " in *" update-index -q --refresh "*) kill -9 $PPID; exit 1 ;; esac`,
  "after Git updated the files": `case " $* " in *" read-tree -m -u "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
  "after the branch moved": `case " $* " in *" update-ref --stdin -m ygg land: "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
};
for (const [step, script] of Object.entries(killAt)) {
  mergeTest(`a remembered merge killed ${step} finishes once after the restart, without a click`, async h => {
    const { server } = await waiting(h);
    await server.kill();
    await h.put({ "mine.txt": "my file\n" });
    const dying = await h.start(script);
    await h.releaseChecks();
    await dying.killed();
    const again = await h.start();
    const landed = await again.state(2, "landed");
    expect(await h.git("rev-parse", "main")).toBe(landed.candidateSha!);
    expect(await again.cards("task_landed")).toHaveLength(2);
    expect(await h.git("status", "--porcelain")).toBe("?? mine.txt");
  });
}

mergeTest("a click whose server is killed before it notices that main moved is still remembered", async h => {
  await h.finished("Add one", { "one.txt": "one\n" });
  const server = await h.start();
  await server.state(1, "ready");
  await server.kill();
  const moved = await h.commit({ "main.txt": "moved\n" });
  const dying = await h.start(`case " $* " in *" rev-parse --verify refs/heads/main^{commit} "*)
    if test -f "$fixture/clicked"; then kill -9 $PPID; exit 1; fi ;; esac`);
  await dying.state(1, "ready");
  await Bun.write(`${h.dir}/clicked`, "");
  await dying.click(1).catch(() => {});
  await dying.killed();
  const again = await h.start();
  const landed = await again.state(1, "landed");
  expect(landed.targetSha).toBe(moved);
});

mergeTest("a merge that an earlier version made is recognised after a kill", async h => {
  await h.finished("Add one", { "one.txt": "one\n" });
  const server = await h.start();
  const { id, candidateSha, targetSha, tipSha } = await server.state(1, "ready");
  await server.kill();
  const old = await h.git("-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost", "commit-tree", `${candidateSha}^{tree}`,
    "-p", targetSha!, "-p", tipSha!, "-m", `ygg integration: task #1 (${crypto.randomUUID()})`);
  h.edit(1, record => {
    record.item = { ...record.item, state: "landing", candidateSha: old, checks: { ...record.item.checks, candidateSha: old } } as typeof record.item;
  });
  await h.git("read-tree", "-m", "-u", targetSha!, old);
  await h.git("update-ref", "-m", `ygg land: ${id}`, "HEAD", old, targetSha!);
  const again = await h.start();
  expect(await again.task(1)).toMatchObject({ state: "landed", candidateSha: old });
  expect(await again.cards("task_landed")).toHaveLength(1);
});

mergeTest("commit subjects name the Task, and identifiers stay in the body", async h => {
  await h.finished("Add one", { "one.txt": "one\n" });
  const server = await h.start();
  const { id, candidateSha } = await server.state(1, "ready");
  await server.click(1);
  await server.state(1, "landed");
  expect(await h.log()).toEqual(["Merge Task #1: Add one", "Initial project"]);
  expect(await h.git("show", "-s", "--format=%(trailers:key=Ygg-Task,valueonly)", candidateSha!)).toContain(id);
  await until("the worker branch to go", async () => await h.git("branch", "--list", "ygg/*") === "" || undefined);
});
