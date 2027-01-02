import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskActivitySignalSchema, workItemDetailResponseSchema, type TaskActivitySignal } from "@ygg/protocol";
import { git, gitFields, gitLine, openRepository } from "../src/board/git.js";
import { runBoardTests } from "../src/board/run.js";
import { runnerRecipes } from "../src/board/upkeep.js";
import { createCoordinatorSteps, tellsMore } from "../src/m8/coordinator-steps.js";
import { openTaskWorktree } from "../src/m8/task-git.js";
import { failTurns, harness, sandboxTest, until, type Harness } from "./fixtures/coordinator-harness.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

/** A Task whose worker does only what the test writes. */
async function watchedTask(h: Harness) {
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify([{ name: "create_task",
    args: { title: "Task to watch", brief: "activity steps", profileId: "default:codex" } }])}`);
  const item = await until("the worker", () => {
    const task = h.store.m8.tasks.list(h.project.id)[0]?.item;
    return task?.worktreeId && task.sessionId ? task : undefined;
  });
  const checkout = (await openTaskWorktree(h.project, item)).path;
  let steps = 0;
  return {
    item, checkout,
    async step(next: object | "end") {
      const file = `${h.project.path}.step-${++steps}`;
      await writeFile(`${file}.part`, JSON.stringify(next));
      await rename(`${file}.part`, file);
    },
    detail: async () => workItemDetailResponseSchema.parse(await h.api("GET", `/projects/${h.project.id}/tasks/${item.id}`, 200)),
  };
}

const signals = (h: Harness) => h.received.flatMap(text => {
  const parsed = taskActivitySignalSchema.safeParse(JSON.parse(text));
  return parsed.success ? [JSON.parse(text) as TaskActivitySignal] : [];
});

sandboxTest("a silent worker's Task says what it finished last and how many files changed, and shows them", async () => {
  const h = await harness();
  try {
    await h.listen();
    const { step, checkout, detail, item } = await watchedTask(h);
    await step({ sessionUpdate: "tool_call", toolCallId: "write", kind: "edit", status: "in_progress", title: "SECRET" });
    await writeFile(join(checkout, "tracked.txt"), "edited\n");
    await writeFile(join(checkout, "one.txt"), "one\n");
    await writeFile(join(checkout, "two words.txt"), "two\n");
    await writeFile(join(checkout, "three.txt"), "three\n");
    await step({ sessionUpdate: "tool_call_update", toolCallId: "write", status: "completed" });
    const silent = await until("the count", () => signals(h).reverse().find(signal => signal.changedFiles === 4));
    expect(silent).toMatchObject({ activity: "thinking", lastStep: { kind: "edit" } });
    expect(Date.parse(silent.lastStep!.at)).toBeGreaterThan(Date.now() - 60_000);
    expect(gitFields(await git(checkout, "status", "--porcelain=v1", "-z", "--untracked-files=all"))).toHaveLength(4);
    expect(JSON.stringify(signals(h))).not.toContain("SECRET");

    await rm(join(checkout, "three.txt"));
    const index = await gitLine(checkout, "rev-parse", "--path-format=absolute", "--git-path", "index");
    const before = [await readFile(index), (await stat(index)).mtimeMs];
    const running = await detail();
    expect(running.unfinished).toBeTrue();
    for (const file of ["tracked.txt", "one.txt", "two words.txt"]) expect(running.diff).toContain(`b/${file}`);
    expect(running.diff).toContain("+edited");
    expect(running.diff).not.toContain("three.txt");
    await rm(join(checkout, "tracked.txt"));
    expect((await detail()).diff).toContain("deleted file mode");
    expect([await readFile(index), (await stat(index)).mtimeMs]).toEqual(before);
    await writeFile(join(checkout, "tracked.txt"), "edited\n");

    await step("end");
    await until("the candidate", () => h.store.m8.tasks.get(h.project.id, item.id)!.item.candidateSha);
    const finished = await detail();
    expect(finished).not.toHaveProperty("unfinished");
    expect(finished.diff).toContain("b/one.txt");
  } finally { await h.close(); }
});

test("the coordinator's last step comes from the server's tools, or from a look with the agent's own", () => {
  let time = 0;
  const steps = createCoordinatorSteps(() => new Date(++time * 1000).toISOString());
  steps.start("s");
  expect(steps.activity("s")).toEqual({ kind: "thinking", turnStartedAt: new Date(1000).toISOString() });
  const call = (toolCallId: string, toolKind: string, status: "in_progress" | "completed", title = "secret") =>
    steps.toolCall("s", { kind: "tool_call", toolCallId, toolKind, status, title });
  call("1", "read", "in_progress");
  expect(steps.activity("s")).toMatchObject({ kind: "tool", toolKind: "read" });
  call("1", "read", "completed");
  expect(steps.activity("s")).toMatchObject({ kind: "thinking", lastStep: { kind: "looked" } });
  // A server tool that an agent reports as a command stays what the server says it was.
  call("2", "execute", "in_progress");
  expect(steps.served("s", "upsert_feature")).toBeTrue();
  call("2", "execute", "completed");
  expect(steps.activity("s")).toMatchObject({ kind: "thinking", lastStep: { kind: "board" } });
  call("3", "execute", "completed", "mcp__yggdrasill_ab__create_task");
  expect(steps.activity("s")).toMatchObject({ lastStep: { kind: "board" } });
  expect(steps.served("s", "set_commit_message")).toBeFalse();
  expect(JSON.stringify(steps.activity("s"))).not.toContain("secret");
  steps.start("s");
  expect(steps.activity("s")).not.toHaveProperty("lastStep");
});

test("a newer sign alone tells the clients only five seconds after the one they have", () => {
  let now = Date.parse("2027-01-02T10:00:00.000Z");
  const steps = createCoordinatorSteps(() => new Date(now).toISOString());
  steps.start("s");
  let sent = steps.activity("s");
  const after = (ms: number) => {
    now += ms;
    steps.sign("s");
    const next = steps.activity("s");
    const told = tellsMore(sent, next);
    if (told) sent = next;
    return told;
  };
  // The first sign of a turn goes out at once.
  expect(sent).not.toHaveProperty("lastSignAt");
  expect([after(100), after(1000), after(3900), after(100), after(4999), after(1)]).toEqual([true, false, false, true, false, true]);
  // What changes goes out at once, also right after a sign.
  steps.toolCall("s", { kind: "tool_call", toolCallId: "1", toolKind: "read", status: "in_progress", title: "secret" });
  expect(tellsMore(sent, steps.activity("s"))).toBeTrue();
});

sandboxTest("the coordinator's thoughts and text move the time of its last sign, without their content", async () => {
  const h = await harness();
  try {
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.listen();
    const marker = join(h.dataDir, "think");
    let steps = 0;
    const step = async (next: object | "end") => {
      const file = `${marker}.${++steps}`;
      await writeFile(`${file}.part`, JSON.stringify(next));
      await rename(`${file}.part`, file);
    };
    const chunk = (sessionUpdate: string) => ({ sessionUpdate, content: { type: "text", text: "SECRET-THOUGHT" } });
    await h.send(`think until ${marker}`);
    const running = await h.status("running");
    expect(running.coordinator!.activity).not.toHaveProperty("lastSignAt");
    const signs = () => h.conversations().flatMap(({ coordinator }) => coordinator?.activity?.lastSignAt ?? []);
    const newSign = (count: number) => until("a new sign", () => signs().length > count || undefined);

    await step(chunk("agent_thought_chunk"));
    await newSign(0);
    const first = signs().at(-1)!;
    // Further thoughts within five seconds are not sent on their own.
    const events = () => h.store.listSessions(h.project.id).filter(session => session.role === "coordinator")
      .flatMap(session => h.store.replayEvents(0, session.id)).filter(({ event }) => event.kind === "agent_thought").length;
    await step(chunk("agent_thought_chunk"));
    await until("the second thought", () => events() === 2 || undefined);
    expect(new Set(signs())).toEqual(new Set([first]));
    h.advance(6000);
    let count = signs().length;
    await step(chunk("agent_thought_chunk"));
    await newSign(count);
    expect(Date.parse(signs().at(-1)!) - Date.parse(first)).toBeGreaterThanOrEqual(6000);

    // Text counts the same way.
    h.advance(6000);
    const before = signs().at(-1)!;
    await step(chunk("agent_message_chunk"));
    await until("the text's sign", () => signs().at(-1)! > before || undefined);
    expect(JSON.stringify(h.conversations().map(({ coordinator }) => coordinator?.activity))).not.toContain("SECRET");
    await step("end");
    await h.status("idle");
    expect((await h.conversation()).coordinator).not.toHaveProperty("activity");
  } finally { await h.close(); }
});

const suite = (file: string, ...names: string[]) =>
  `<testsuites><testsuite name="${file}" file="${file}">${names.map(name => `<testcase name="${name}"/>`).join("")}</testsuite></testsuites>`;

test("reports of two packages count together, each bound to its own file, and a missing one keeps the others", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-reports-")));
  try {
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
    for (const name of ["backend", "frontend"]) {
      await mkdir(join(root, name, "test"), { recursive: true });
      await writeFile(join(root, name, "test", "a.test.ts"), "");
      await writeFile(join(root, `${name}.xml`), suite("test/a.test.ts", `${name} works`));
    }
    await writeFile(join(root, ".gitignore"), "*.xml\n");
    await gitLine(root, "add", "-A");
    await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "commit", "--quiet", "--no-gpg-sign", "-m", "Two packages");
    const write = (name: string) => `mkdir -p "$YGG_JUNIT_DIR/${name}" && cp ${name}.xml "$YGG_JUNIT_DIR/${name}/report.xml"`;
    const run = async (testCommand: string) => runBoardTests(await openRepository(root), {
      version: 1, rev: 1, branches: [], features: [], relations: [], testCommand,
    });
    const both = await run(`${write("backend")} && ${write("frontend")}`);
    expect(both).toMatchObject({ exitCode: 0 });
    expect(both.results.map(({ file, name, status }) => [file, name, status])).toEqual([
      ["backend/test/a.test.ts", "backend works", "passed"],
      ["frontend/test/a.test.ts", "frontend works", "passed"],
    ]);
    const one = await run(`status=0; (exit 3) || status=$?; ${write("frontend")} || status=$?; exit $status`);
    expect(one).toMatchObject({ exitCode: 3 });
    expect(one.results.map(({ file }) => file)).toEqual(["frontend/test/a.test.ts"]);
    // One report in the usual place still works, and a link in the folder isn't followed.
    const single = await run(`cp backend.xml "$YGG_JUNIT_PATH"; ln -s "$PWD/frontend.xml" "$YGG_JUNIT_DIR/linked.xml"`);
    expect(single.results.map(({ name }) => name)).toEqual(["backend works"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

for (const [label, xml] of [
  ["deleted test", suite("a.test.ts", "works")],
  ["deleted package", suite("a.test.ts", "works")],
  ["Node file result", '<testsuites><testcase classname="test" name="../frontend/a.test.ts"/></testsuites>'],
] as const) test(`a backend report cannot credit a ${label} to the frontend`, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-reports-")));
  try {
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
    if (label !== "deleted package") await mkdir(join(root, "backend"));
    await mkdir(join(root, "frontend"));
    await writeFile(join(root, "frontend/a.test.ts"), "");
    await gitLine(root, "add", "-A");
    await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "commit", "--quiet", "--no-gpg-sign", "-m", "Only the frontend has this test");
    const run = await runBoardTests(await openRepository(root), {
      version: 1, rev: 1, features: [{ id: "f", title: "Feature", paths: [], behaviours: [], samples: [
        { id: "s", text: "works", layer: "intent", test: { file: "frontend/a.test.ts", name: "works" } },
      ] }],
      testCommand: `mkdir "$YGG_JUNIT_DIR/backend"; echo '${xml}' > "$YGG_JUNIT_DIR/backend/a.xml"`,
    });
    expect(run.results).toEqual([]);
    expect(run.unlocatedResults).toMatchObject([{ name: label === "Node file result" ? "../frontend/a.test.ts" : "works", status: "passed" }]);
    expect(run.reportProblem?.kind).toBe("unmatched");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("recipes for several packages name no folder of the repository", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-recipes-")));
  try {
    for (const name of ["secret-back", "secret-front"]) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, "package.json"), JSON.stringify({ devDependencies: { vitest: "1" } }));
    }
    const recipes = await runnerRecipes(root);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toContain('--outputFile="$YGG_JUNIT_DIR/PACKAGE/report.xml"');
    expect(recipes[0]).not.toContain("secret");
  } finally { await rm(root, { recursive: true, force: true }); }
});

/** A Task whose checks fail for a reason its worker can't repair, with the update about it not yet delivered. */
async function failingChecks(h: Harness) {
  await mkdir(join(h.project.path, ".yggdrasill"));
  await writeFile(join(h.project.path, ".yggdrasill", "board.json"),
    JSON.stringify({ version: 1, rev: 1, branches: [], features: [], relations: [], testCommand: "exit 1" }));
  await gitLine(h.project.path, "add", "-A");
  await gitLine(h.project.path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Board");
  await h.select("small");
  await h.send("Hello");
  await h.status("idle");
  await h.send(`M8 ${JSON.stringify([{ name: "create_task",
    args: { title: "Task that can't be checked", brief: "add cart tests", profileId: "default:codex" } }])}`);
  await h.status("idle");
  return until("the interrupted Task", () => {
    const item = h.store.m8.tasks.list(h.project.id)[0]?.item;
    return item?.state === "interrupted" ? item : undefined;
  });
}
const handled = (h: Harness) => Boolean(h.store.m8.tasks.list(h.project.id)[0].item.coordinatorHandles);

sandboxTest("an interrupted Task is the coordinator's while its update waits or is worked on, then the person's", async () => {
  const h = await harness();
  try {
    await h.listen();
    const item = await failingChecks(h);
    expect(item.coordinatorHandles).toBeTrue();
    // No client saw the Task as the person's first.
    const sent = h.received.flatMap(text => {
      const frame = JSON.parse(text);
      return frame.type === "m8_work_item" && frame.workItem.state === "interrupted" ? [frame.workItem.coordinatorHandles] : [];
    });
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every(Boolean)).toBeTrue();
    await h.restart();
    expect(handled(h)).toBeTrue();
    // The coordinator takes the update and ends its turn without acting.
    h.advance(60_000);
    await until("the person's turn to act", () => !handled(h) || undefined);
    expect(h.prompts().some(({ text }) => text.startsWith("Server Task update."))).toBeTrue();
  } finally { await h.close(); }
});

sandboxTest("a coordinator that can't take the update leaves the Task to the person", async () => {
  const h = await harness();
  try {
    await failingChecks(h);
    expect(handled(h)).toBeTrue();
    await failTurns(h);
    h.advance(60_000);
    await h.status("error");
    await until("the person's turn to act", () => !handled(h) || undefined);
  } finally { await h.close(); }
});

sandboxTest("a message that adds work can give its Task a new title", async () => {
  const h = await harness();
  try {
    const { item } = await watchedTask(h);
    await h.send(`M8 ${JSON.stringify([{ name: "message_task",
      args: { workItemId: item.id, text: "Also favourites", title: "Comments and favourites" } }])}`);
    await until("the new title", () => h.store.m8.tasks.get(h.project.id, item.id)!.item.title === "Comments and favourites" || undefined);
  } finally { await h.close(); }
});

sandboxTest("a candidate's confined check counts the reports of both packages", async () => {
  const h = await harness();
  try {
    const report = (name: string) =>
      `mkdir -p "$YGG_JUNIT_DIR/${name}" && printf '%s' '${suite("a.test.ts", `${name} works`)}' > "$YGG_JUNIT_DIR/${name}/report.xml"`;
    await mkdir(join(h.project.path, ".yggdrasill"));
    await writeFile(join(h.project.path, ".yggdrasill", "board.json"), JSON.stringify({ version: 1, rev: 1, branches: [], features: [],
      relations: [], testCommand: `${report("backend")} && ${report("frontend")}` }));
    await gitLine(h.project.path, "add", "-A");
    await gitLine(h.project.path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "commit", "--quiet", "--no-gpg-sign", "-m", "Board");
    await h.select("small");
    await h.send("Hello");
    await h.status("idle");
    await h.send(`M8 ${JSON.stringify([{ name: "create_task",
      args: { title: "Two packages", brief: "add cart tests", profileId: "default:codex" } }])}`);
    const checks = await until("the check", () => h.store.m8.tasks.list(h.project.id)[0]?.item.checks);
    expect(checks).toMatchObject({ outcome: "passed", counts: { passed: 2, failed: 0, skipped: 0 } });
  } finally { await h.close(); }
});
