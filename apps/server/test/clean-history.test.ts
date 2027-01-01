import { expect } from "bun:test";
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
