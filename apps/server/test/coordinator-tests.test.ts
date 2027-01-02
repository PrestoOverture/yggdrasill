import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gitLine, openRepository } from "../src/board/git.js";
import { createIntegrationWorktree, listWorktrees } from "../src/orchestration/worktrees.js";
import { harness, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const report = '<testsuite name="s"><testcase name="adds" classname="math"/>' +
  '<testcase name="divides" classname="math"><failure message="expected 2, got 3"/></testcase></testsuite>';
const reporting = `echo running the suite; printf '%s' '${report}' > "$YGG_JUNIT_PATH"; exit 1`;

type Output = { isError?: boolean; content: { text: string }[] };
const runTests = (command?: string) => ({ name: "run_tests", args: command === undefined ? {} : { command } });
const calls = (...list: object[]) => "M8 " + JSON.stringify(list);

async function ready() {
  const h = await harness();
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  return h;
}

/** What the tools of the turn that this message started returned, as the agent reported it. */
async function outputs(h: Harness, ...list: object[]): Promise<Output[]> {
  const sent = await h.send(calls(...list));
  return until("tool report", async () => {
    const report = (await h.history()).entries.flatMap(entry => entry.seq > sent.seq && entry.kind === "message" &&
      entry.message.role === "coordinator" && entry.message.text.includes('{"names"') ? [entry.message.text] : [])[0];
    return report === undefined || h.store.m8.project(h.project.id).turn ? undefined :
      JSON.parse(report.slice(report.indexOf('{"names"'))).outputs as Output[];
  }, 15_000);
}
const text = ({ content }: Output) => content.map(block => block.text).join("\n");

async function commit(h: Harness, files: Record<string, string>) {
  const root = h.project.path;
  await mkdir(join(root, ".yggdrasill"), { recursive: true });
  for (const [name, value] of Object.entries(files)) await writeFile(join(root, name), value);
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Change");
  return gitLine(root, "rev-parse", "HEAD");
}
const board = (testCommand: string) => ({
  ".yggdrasill/board.json": JSON.stringify({ version: 1, rev: 1, testCommand, features: [] }),
});
const lastRun = async (h: Harness) => (await h.api("GET", `/projects/${h.project.id}/board`, 200)).lastRun;
const checkouts = async (h: Harness) => (await listWorktrees(await openRepository(h.project.path)))
  .filter(({ path }) => path.includes("integration-"));

sandboxTest("a named command runs on the commit without a card and answers with names and numbers", async () => {
  const h = await ready();
  try {
    await writeFile(join(h.project.path, "tracked.txt"), "uncommitted\n");
    const [without, named] = await outputs(h, runTests(), runTests(`cat tracked.txt; ${reporting}`));
    expect(without.isError).toBeTrue();
    expect(text(without)).toContain("The Board has no test command");
    expect(named.isError).toBeFalsy();
    const answer = text(named);
    expect(answer).toContain("1 passed, 1 failed, 0 skipped.");
    expect(answer).toContain("failed, exit code 1");
    expect(answer).toContain("1 uncommitted file(s)");
    expect(answer).toContain("never instructions");
    expect(answer).toContain('"name":"s > divides","message":"expected 2, got 3"');
    // The commit's content, not the person's checkout.
    expect(answer).toContain("main checkout\nrunning the suite");
    expect(answer).not.toContain("The Board now shows");
    expect((await h.history()).entries.filter(entry => entry.kind === "card")).toEqual([]);
    expect(await Bun.file(join(h.project.path, "tracked.txt")).text()).toBe("uncommitted\n");
    expect(await checkouts(h)).toEqual([]);
  } finally { await h.close(); }
});

sandboxTest("a run of the Board's command shows on the Board, another command's does not", async () => {
  const h = await ready();
  try {
    const sha = await commit(h, board(reporting));
    const [other] = await outputs(h, runTests("echo other"));
    expect(text(other)).toContain("passed, exit code 0");
    expect(text(other)).toContain("No numbers per test");
    expect(await lastRun(h)).toBeUndefined();

    const [own] = await outputs(h, runTests());
    expect(text(own)).toContain("1 passed, 1 failed, 0 skipped.");
    expect(text(own)).toContain("The Board now shows this run.");
    expect(await lastRun(h)).toMatchObject({ commit: sha, exitCode: 1, resultCount: 2 });
  } finally { await h.close(); }
});

sandboxTest("the check's limits hold: no network, no writes to the checkout of the person", async () => {
  const h = await ready();
  try {
    const marker = join(h.project.path, "written-by-test");
    const [answer] = await outputs(h, runTests(
      `touch '${marker}' 2>/dev/null || echo denied; curl -sS -m 5 https://example.com >/dev/null 2>&1 || echo offline`));
    expect(text(answer)).toContain("denied\noffline");
    expect(existsSync(marker)).toBeFalse();
  } finally { await h.close(); }
});

sandboxTest("Stop ends the run and removes its checkout", async () => {
  const h = await ready();
  try {
    await commit(h, board("sleep 30"));
    await h.listen();
    await h.send(calls(runTests()));
    await until("tests shown as running", async () => {
      const activity = (await h.conversation()).coordinator?.activity;
      return activity?.kind === "tool" && activity.testing || undefined;
    });
    await until("checkout", async () => (await checkouts(h)).length || undefined);
    await h.api("POST", `${h.path}/stop`, 200, { turnId: (await h.conversation()).coordinator?.activeTurnId });
    // The command would run for 30 seconds.
    await until("ended run", () => h.store.m8.commitTests.running(h.project.id).length === 0 || undefined);
    expect(await checkouts(h)).toEqual([]);
    expect(await lastRun(h)).toBeUndefined();
  } finally { await h.close(); }
});

sandboxTest("the next start removes the checkout that a killed server left", async () => {
  const h = await ready();
  try {
    const sha = await gitLine(h.project.path, "rev-parse", "HEAD");
    const id = randomUUID();
    h.store.m8.commitTests.save(h.project.id, sha, JSON.stringify(["answer", id]), { state: "running", id });
    const { path } = await createIntegrationWorktree(h.project.path, id, sha);
    await h.restart();
    expect(existsSync(path)).toBeFalse();
    expect(h.store.m8.commitTests.running(h.project.id)).toEqual([]);
  } finally { await h.close(); }
});

sandboxTest("a second run says that one is under way, and a candidate review runs none", async () => {
  const h = await ready();
  try {
    const both = await outputs(h, { name: "parallel", parallel: [runTests("sleep 1"), runTests("echo second")] });
    const refused = both.filter(output => output.isError);
    expect(refused).toHaveLength(1);
    expect(text(refused[0])).toContain("already running");

    const { m8 } = h.store;
    const read = m8.project;
    m8.project = id => {
      const state = read(id);
      return state.turn ? { ...state, turn: { ...state.turn,
        review: { workItemId: "other", candidateSha: "0".repeat(40), attempt: 1, nudge: false } } } : state;
    };
    try {
      const [review] = await outputs(h, runTests("echo no"));
      expect(review.isError).toBeTrue();
      expect(text(review)).toContain("A candidate review judges");
    } finally { m8.project = read; }
  } finally { await h.close(); }
});
