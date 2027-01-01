import { expect } from "bun:test";
import { boardRef, boardSync } from "../src/board/ref.js";
import { updateBoard } from "../src/board/write.js";
import { candidateRecordRef, commitIdentity, reserveCandidate } from "../src/m8/candidate-record.js";
import { exists, mergeTest, until } from "./fixtures/merge-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

mergeTest("two worker turns land only the checked commit and retain both turns in private history", async h => {
  await h.git("config", "user.name", "Repository Person");
  await h.git("config", "user.email", "local@example.test");
  await h.worker("if test -f one.txt; then echo two > two.txt; else echo one > one.txt; fi");
  const id = h.queued("添加两个文件", "Add one");
  const server = await h.start();
  const first = await server.state(1, "ready");
  await server.message(1, "Add two as well");
  const ready = await server.when(1, "ready again", item => item.state === "ready" && item.candidateSha !== first.candidateSha);
  const { candidateSha, targetSha, tipSha, boardRefSha, checks } = ready;
  expect(checks).toMatchObject({ candidateSha, outcome: "passed" });
  expect(await h.git("rev-parse", `${tipSha}^`)).toBe(first.tipSha!);
  const proof = candidateRecordRef(candidateSha!);
  expect(await h.git("show", "-s", "--format=%P", proof)).toBe(`${candidateSha} ${tipSha}`);
  expect(JSON.parse(await h.git("show", "-s", "--format=%B", proof))).toEqual({
    task: id, attempt: h.record(1).integrationId, targetSha, tipSha, boardRefSha,
    tree: await h.git("rev-parse", `${candidateSha}^{tree}`),
  });
  await server.click(1);
  await server.state(1, "landed");
  expect(await h.git("rev-parse", "main")).toBe(candidateSha!);
  expect(await h.git("rev-list", "--parents", `${targetSha}..main`)).toBe(`${candidateSha} ${targetSha}`);
  expect(await h.git("show", "-s", "--format=%an <%ae>%n%cn <%ce>", "main"))
    .toBe("Repository Person <local@example.test>\nRepository Person <local@example.test>");
  expect(await h.git("show", "-s", "--format=%B", "main")).not.toContain("Ygg-");
  expect(await h.git("diff", "--name-only", targetSha!, "main")).toBe("one.txt\ntwo.txt");
  await until("cleanup", async () => await h.git("branch", "--list", ready.branch) === "" || undefined);
  expect(await exists(h.worktree(id))).toBeFalse();
  expect(await h.git("rev-parse", `refs/yggdrasill/tasks/${id}`)).toBe(tipSha!);
  expect(await h.git("rev-parse", `${proof}^2^`)).toBe(first.tipSha!);
});

mergeTest("identical builds within one second reserve distinct commits across Tasks", async h => {
  await h.finished("A change", { "one.txt": "one" });
  const { id: task, baseSha: targetSha, tipSha } = h.record(1).item;
  const tree = await h.git("rev-parse", `${tipSha}^{tree}`);
  const identity = await commitIdentity(h.root);
  const build = (attempt: string, id = task) => reserveCandidate(h.root, {
    task: id, attempt, tree, targetSha: targetSha!, tipSha: tipSha!, boardRefSha: targetSha!,
  }, "Update one.txt", identity, 1800000000);
  const builds = await Promise.all([build("first"), build("second"), build("third", "another-task")]);
  expect(new Set(builds.map(build => build.candidateSha)).size).toBe(3);
  for (const { candidateSha, recordSha } of builds) {
    expect(await h.git("rev-parse", candidateRecordRef(candidateSha))).toBe(recordSha);
  }
});

for (const problem of ["missing", "replaced"] as const) {
  mergeTest(`a ${problem} candidate record keeps the worker checkout and branch until proof is restored`, async h => {
    const path = await h.finished("Add one", { "one.txt": "one" });
    const server = await h.start();
    const ready = await server.state(1, "ready");
    const ref = candidateRecordRef(ready.candidateSha!);
    const proof = await h.git("rev-parse", ref);
    if (problem === "missing") await h.git("update-ref", "-d", ref);
    else await h.git("update-ref", ref, ready.tipSha!);
    await server.click(1);
    await server.state(1, "landed");
    // The integration checkout is discarded only after the worker cleanup attempt.
    const integration = h.worktree(`integration-${h.record(1).integrationId}`);
    await until("integration cleanup", async () => !await exists(integration) || undefined);
    await server.kill();
    expect(await exists(path)).toBeTrue();
    expect(await h.git("rev-parse", ready.branch)).toBe(ready.tipSha!);
    await h.git("update-ref", ref, proof);
    const restarted = await h.start();
    await until("retry cleanup", async () => await h.git("branch", "--list", ready.branch) === "" || undefined);
    expect(await exists(path)).toBeFalse();
    expect(await restarted.cards("task_landed")).toHaveLength(1);
  });
}

mergeTest("the preview uses changed paths and flags missing Git identity and unsigned commits", async h => {
  await h.git("config", "commit.gpgsign", "true");
  await h.finished("添加参数", { "option.ts": "option" });
  const server = await h.start();
  const ready = await server.state(1, "ready");
  const fallback = { name: "Yggdrasill", email: "ygg@localhost" };
  expect(ready.commit).toEqual({ author: fallback, committer: fallback, subject: "Update option.ts",
    identityFallback: true, signingRequested: true });
  expect((await server.cards("task_ready"))[0].candidate.commit).toEqual(ready.commit!);
  expect(await h.git("show", "-s", "--format=%an <%ae>%n%cn <%ce>%n%s%n%G?", ready.candidateSha!))
    .toBe("Yggdrasill <ygg@localhost>\nYggdrasill <ygg@localhost>\nUpdate option.ts\nN");
});

mergeTest("message edits refuse unsafe input, stale candidates and concurrent host checks", async h => {
  await h.skipCases(1);
  await h.finished("Add one", { "one.txt": "one" });
  const server = await h.start();
  const { candidateSha, targetSha, id } = await server.state(1, "ready");
  const edit = (subject: string, body?: string) => server.editMessage(1, { candidateSha, subject, body });
  for (const invalid of ["", " ", "bad\nsubject", "tabs\t", "trailing\r", "a".repeat(121), "Task #7", "\u202eabc"]) {
    expect(await edit(invalid)).toMatchObject({ status: 400, body: { issues: [{ path: "subject" }] } });
  }
  for (const invalid of ["nul\0", "\x1b[31mred", "\nYgg-Integration: abc", "a".repeat(4001)]) {
    expect(await edit("Subject", invalid)).toMatchObject({ status: 400, body: { issues: [{ path: "body" }] } });
  }
  expect(await edit("Subject", id)).toMatchObject({ status: 409, body: { code: "private_commit_message" } });
  expect(await server.editMessage(1, { candidateSha: targetSha, subject: "Old" }))
    .toMatchObject({ status: 409, body: { code: "candidate_changed", candidateSha } });
  expect((await server.task(1)).candidateSha).toBe(candidateSha!);
  await h.holdChecks();
  expect((await server.host(1)).status).toBe(202);
  expect(await edit("Subject")).toMatchObject({ status: 409, body: { code: "host_check_running" } });
  await h.releaseChecks();
  await server.when(1, "host check ends", item => !!item.hostCheck);
  expect(await edit("Subject")).toMatchObject({ status: 202 });
  const rebuilt = await server.state(1, "ready");
  expect(rebuilt.hostCheck).toBeUndefined();
  expect(rebuilt.candidateSha).not.toBe(candidateSha);
  expect(await edit("Old")).toMatchObject({ status: 409, body: { code: "candidate_changed", candidateSha: rebuilt.candidateSha } });
});

mergeTest("editing rechecks the commit, carries approval, waits for a click and survives a moved target", async h => {
  await h.finished("Add one", { "one.txt": "one" });
  const server = await h.start();
  const first = await server.state(1, "ready");
  const subject = "fix: handle `one` and $(exit 1)";
  const body = "Keep the previous default.\n\n-a '$var' \"quoted\"";
  await h.holdChecks();
  const edited = await server.editMessage(1, { candidateSha: first.candidateSha, subject, body });
  expect(edited).toMatchObject({ status: 202, body: { state: "working" } });
  const checking = await server.when(1, "checking the new message", item => item.phase === "checking");
  expect(checking.candidateSha).not.toBe(first.candidateSha);
  expect(checking.checks).toBeUndefined();
  expect(checking.pendingMerge).toBeUndefined();
  expect(await h.git("show", "-s", "--format=%B", checking.candidateSha!)).toBe(`${subject}\n\n${body}\n`);
  await h.releaseChecks();
  const ready = await server.state(1, "ready");
  expect(ready).toMatchObject({ candidateSha: checking.candidateSha, tipSha: first.tipSha, commit: { subject, body },
    checks: { outcome: "passed", candidateSha: checking.candidateSha }, reviewVerdict: { outcome: "approved" } });
  expect(ready.reviewVerdict!.summary).toContain("approval carried over");
  expect(await h.git("rev-parse", "main")).toBe(first.targetSha!);
  const moved = await h.commit({ "two.txt": "two" });
  await server.click(1);
  const landed = await server.state(1, "landed");
  expect(landed).toMatchObject({ targetSha: moved, commit: { subject, body }, checks: { outcome: "passed", candidateSha: landed.candidateSha } });
  expect(landed.candidateSha).not.toBe(ready.candidateSha);
  expect(await h.git("show", "-s", "--format=%B", "main")).toBe(`${subject}\n\n${body}\n`);
  expect(await h.git("show", "-s", "--format=%P", "main")).toBe(moved);
  expect((await server.cards("task_ready"))[0].candidate.commit).toEqual(first.commit!);
});

mergeTest("a message edit ends at the next changed worker tip", async h => {
  await h.worker("if test -f one.txt; then echo two > two.txt; else echo one > one.txt; fi");
  h.queued("Two files", "Add one");
  const server = await h.start();
  const first = await server.state(1, "ready");
  expect((await server.editMessage(1, { candidateSha: first.candidateSha, subject: "Just one" })).status).toBe(202);
  const edited = await server.state(1, "ready");
  expect(edited.commit?.subject).toBe("Just one");
  await server.message(1, "Add two");
  const next = await server.when(1, "next worker change", item => item.state === "ready" && item.tipSha !== first.tipSha);
  expect(next.commit?.subject).toBe("Update one.txt and 1 other file");
  expect(h.record(1).commitMessageEdit).toBeUndefined();
});

for (const rebuild of [false, true]) {
  mergeTest(`a Ready candidate from before the upgrade ${rebuild ? "adopts the new format on rebuild" : "lands as checked"}`, async h => {
    const worker = await h.finished("Add one", { "one.txt": "one" });
    await updateBoard(h.root, 1, board => { board.trunk = "Checked snapshot"; });
    const pin = await h.git("rev-parse", boardRef("main"));
    const before = await h.start();
    const { id, targetSha, tipSha } = await before.state(1, "ready");
    await before.kill();
    const tree = await h.git("merge-tree", "--write-tree", pin, tipSha!);
    const old = await h.git("-c", "user.name=Yggdrasill", "-c", "user.email=ygg@localhost",
      "commit-tree", tree, "-p", targetSha!, "-p", tipSha!, "-m", "Merge Task #1: Add one",
      "-m", `Ygg-Task: ${id}\nYgg-Board-Snapshot: ${pin}`);
    await updateBoard(h.root, 2, board => { board.trunk = "Later"; });
    h.edit(1, record => {
      delete record.item.commit;
      delete record.candidateRecordSha;
      record.item.candidateSha = old;
      record.item.checks!.candidateSha = old;
    });
    const server = await h.start();
    const detail = await server.detail(1);
    expect(detail.workItem.commit).toBeUndefined();
    expect(detail.legacyBoardChanged).toBeTrue();
    expect(detail.legacyCommits).toMatchObject([
      { sha: old, subject: "Merge Task #1: Add one", author: { name: "Yggdrasill", email: "ygg@localhost" } },
      { sha: tipSha, subject: "Add one" },
    ]);
    if (rebuild) {
      await server.retest(1);
      const ready = await server.state(1, "ready");
      expect(ready.commit?.subject).toBe("Update one.txt");
      expect(ready.candidateSha).not.toBe(old);
      expect((await server.detail(1)).legacyCommits).toBeUndefined();
    }
    await server.click(1);
    const landed = await server.state(1, "landed");
    expect(await h.git("rev-parse", "main")).toBe(rebuild ? landed.candidateSha! : old);
    expect(await h.git("show", "-s", "--format=%P", "main")).toBe(rebuild ? targetSha! : `${targetSha} ${tipSha}`);
    expect(await boardSync(h.root, landed.candidateSha!, 3)).toMatchObject({
      branchHasBoard: true, state: "pending", pendingRevs: rebuild ? 2 : 1,
    });
    await until("cleanup after upgrade", async () => !await exists(worker) || undefined);
  });
}
