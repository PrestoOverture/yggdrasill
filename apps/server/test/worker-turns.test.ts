import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gitLine } from "../src/board/git.js";
import { checkoutPath, isolateServerTemp } from "./fixtures/temp-root.js";
import { exists, mergeTest, put, readText, until, type MergeHarness, type MergeServer } from "./fixtures/merge-harness.js";

isolateServerTemp();

const conflictFiles = { "gone.txt": "original\n", "unwanted.txt": "original\n", "steady.txt": "original\n", "logo.bin": "\0original" };
const unmark = `sed -i '' -e '/^<<<<<<< /d' -e '/^=======$/d' -e '/^>>>>>>> /d' readme.md`;

/** The worker and main both add a line at the same place, and disagree about two files. */
async function conflict(h: MergeHarness, repair: string, start: (h: MergeHarness) => Promise<MergeServer> = h => h.start()) {
  await h.worker(`case "$PROMPT" in
    "Task #1"*) echo ready; await main-moved; echo "Task line" >> readme.md; echo mine > gone.txt; rm unwanted.txt; echo new > task.txt ;;
    *) ${repair} ;;
  esac`);
  const id = randomUUID();
  h.queued("Describe the task", "Add a line", { id });
  const server = await start(h);
  await until("the worker to start", async () => (await server.output(1).catch(() => "")).includes("ready") || undefined);
  const target = await h.commit({
    "readme.md": "Intro\nMain line\n", "gone.txt": null, "unwanted.txt": "changed on main\n", "steady.txt": "changed on main\n",
    "added.txt": "added on main\n", ".yggdrasill/board.json": h.board(2),
  });
  await h.signal("main-moved");
  return { server, id, target, path: h.worktree(id) };
}

const settle = `${unmark}; rm gone.txt`;

/** Both sides' work is in the candidate, and nobody had to step in. */
async function repaired(h: MergeHarness, server: MergeServer, target: string) {
  const ready = await server.state(1, "ready");
  const show = (file: string, ref = ready.candidateSha!) => h.git("show", `${ref}:${file}`);
  expect(await show("readme.md")).toBe("Intro\nTask line\nMain line");
  expect(await show("steady.txt")).toBe("changed on main");
  expect(await show("added.txt")).toBe("added on main");
  expect(await show("task.txt")).toBe("new");
  expect(await show("unwanted.txt")).toBe("changed on main");
  expect(await h.git("ls-tree", "--name-only", ready.candidateSha!, "gone.txt")).toBe("");
  expect(await show(".yggdrasill/board.json")).toBe(h.board(2));
  // The branch records the commit it was repaired against, and the Task's own diff no longer includes main's changes.
  expect(ready).toMatchObject({ targetSha: target, baseSha: target });
  expect(await h.git("merge-base", target, ready.tipSha!)).toBe(target);
  expect(await h.git("diff", "--name-only", target, ready.tipSha!)).toBe("readme.md\ntask.txt");
  return ready;
}

mergeTest("a conflict is settled by the worker's edit, with the target's other changes in place", async h => {
  const { server, target, path } = await conflict(h, `
    echo "== readme"; cat readme.md; echo "== clean $(cat steady.txt added.txt | tr '\\n' ' ')"
    echo "== gone $(cat gone.txt) == unwanted $(cat unwanted.txt)"; ${settle}`);
  const ready = await repaired(h, server, target);
  const output = await server.output(1);
  expect(output).toContain(`== readme\nIntro\n<<<<<<< HEAD\nTask line\n=======\nMain line\n>>>>>>> ${target}\n`);
  expect(output).toContain("== clean changed on main added on main");
  expect(output).toContain("== gone mine == unwanted changed on main");

  const [, repair, ...more] = await server.prompts(1);
  expect(more).toEqual([]);
  expect(repair).toStartWith(`Merge conflicts with "main" at ${target}.`);
  expect(repair).toContain('remove every marker line:\n"readme.md"\n');
  expect(repair).toContain('"gone.txt" was deleted on the target.');
  expect(repair).toContain('"unwanted.txt" was deleted by you and changed on the target.');
  expect(repair).toContain("Do not use git add, commit, merge, rebase or checkout");
  expect(repair).not.toContain("steady.txt");
  // Only the dispatch base and the two commits of the worker, both named after the Task.
  expect(await h.log(ready.tipSha)).toEqual(["Describe the task (Task #1)", "Describe the task (Task #1)", "Initial project"]);
  expect(await gitLine(path, "status", "--porcelain")).toBe("");
}, conflictFiles);

mergeTest("a binary file changed on both sides is named, because it cannot show both versions", async h => {
  await h.worker(`case "$PROMPT" in
    "Task #1"*) echo ready; await main-moved; printf '\\0task' > logo.bin ;;
    *) git show "$(printf %s "$PROMPT" | sed -n 's/.*main" at \\([0-9a-f]*\\)\\..*/\\1/p'):logo.bin" > logo.bin ;;
  esac`);
  h.queued("Change the logo", "Change the logo");
  const server = await h.start();
  await until("the worker to start", async () => (await server.output(1).catch(() => "")).includes("ready") || undefined);
  const target = await h.commit({ "logo.bin": "\0main" });
  await h.signal("main-moved");
  const ready = await server.state(1, "ready");
  expect((await server.prompts(1))[1]).toContain(`"logo.bin" cannot show both versions. Yours is in place. Read the target's with: git show ${target}:<file>`);
  expect(await h.git("rev-parse", `${ready.candidateSha}:logo.bin`)).toBe(await h.git("rev-parse", `${target}:logo.bin`));
}, conflictFiles);

mergeTest("markers left in place stop the Task after its one automatic repair, and a message continues it", async h => {
  const { server, target } = await conflict(h, `case "$PROMPT" in *"Remove them"*) ${settle} ;; *) echo "forgot them" ;; esac`);
  const parked = await server.state(1, "interrupted");
  expect(parked.detail).toContain("readme.md");
  expect((await server.cards("task_failed")).map(card => card.failure?.kind)).toEqual(["merge_conflict", "conflict_markers"]);
  await server.message(1, "Remove them");
  await server.state(1, "ready");
  const [, , last, ...more] = await server.prompts(1);
  expect(more).toEqual([]);
  // The server's own diagnostic was still waiting, so both arrive in one turn.
  expect(last).toStartWith("2 messages are waiting for this Task.");
  expect(last).toMatch(/Message 1, from the server.*Unresolved conflict markers.*Message 2, from the person.*Remove them/s);
  await repaired(h, server, target);
}, conflictFiles);

mergeTest("a conflict during a rebuild ends a remembered click", async h => {
  await h.finished("Add one", { "readme.md": "Intro\nOne\n" });
  await h.finished("Add two", { "readme.md": "Intro\nTwo\n" });
  await h.worker(unmark);
  const server = await h.start();
  const [, first] = await Promise.all([server.state(1, "ready"), server.state(2, "ready")]);
  await server.click(1);
  await server.state(1, "landed");
  await server.click(2);
  const ready = await server.when(2, "is repaired", item => item.state === "ready" && item.mergeFallback !== undefined);
  expect(ready.mergeFallback).toMatchObject({ code: "conflict", reason: "The Task conflicts with the newer main." });
  // The repair starts the worker's clock anew: the wait for the person's Merge was no work.
  expect(Date.parse(ready.workStartedAt!)).toBeGreaterThanOrEqual(Date.parse(first.readyAt!));
  await Bun.sleep(150);
  expect((await server.task(2)).state).toBe("ready");
  expect(await h.git("show", `${ready.candidateSha}:readme.md`)).toBe("Intro\nTwo\nOne");
});

// $2 is the checkout of the command. Only the repair commits with a MERGE_HEAD, and only it merges outside an integration checkout.
const workerMerge = (then: string) => `case " $* " in *" merge --no-commit --no-ff --no-autostash "*)
  case "$2" in *integration-*) ;; *) dir=$("$git" -C "$2" rev-parse --absolute-git-dir); ${then} ;; esac ;; esac`;
const workerCommit = (then: string) => `case " $* " in *" commit --cleanup=whitespace "*)
  if test -f "$("$git" -C "$2" rev-parse --absolute-git-dir)/MERGE_HEAD"; then ${then}; fi ;; esac`;
const die = "kill -9 $PPID; exit 1";
const killAt = {
  "before the merge starts": workerMerge(die),
  "while Git writes the merge": workerMerge(`cp "$dir/index" "$dir/index.old"; "$git" "$@" || true; mv "$dir/index.old" "$dir/index"
    rm -f "$dir/MERGE_HEAD" "$dir/MERGE_MSG" "$dir/MERGE_MODE"; printf half > "$2/added.txt"; ${die}`),
  "with the merge open, before the worker is told": workerMerge(`"$git" "$@" || true; ${die}`),
  "after the turn, before the merge is staged": `case " $* " in *" add --all "*)
    if test -f "$("$git" -C "$2" rev-parse --absolute-git-dir)/MERGE_HEAD"; then ${die}; fi ;; esac`,
  "after the merge is staged, before the commit": workerCommit(die),
  "after the commit": workerCommit(`"$git" "$@"; ${die}`),
  "after the commit is saved for History": `case " $* " in *" update-ref refs/yggdrasill/tasks/"*)
    if "$git" -C "$2" rev-parse --verify --quiet "$6^2" >/dev/null 2>&1 || "$git" -C "$2" rev-parse --verify --quiet "$5^2" >/dev/null 2>&1; then "$git" "$@"; ${die}; fi ;; esac`,
};
for (const [step, script] of Object.entries(killAt)) {
  mergeTest(`a repair killed ${step} continues by itself after the restart`, async h => {
    const { server: dying, target, id } = await conflict(h, settle, h => h.start(script));
    await dying.killed();
    const server = await h.start();
    await repaired(h, server, target);
    // The worker heard about the conflict exactly once.
    expect((await server.prompts(1)).filter(text => text.includes("Merge conflicts with"))).toHaveLength(1);
    expect((await server.detail(1)).messages.map(message => message.delivery)).toEqual(["delivered"]);
    const kept = await h.git("for-each-ref", "--format=%(refname)", `refs/yggdrasill/interrupted/${id}`);
    expect(kept === "").toBe(step !== "while Git writes the merge");
  }, conflictFiles);
}

mergeTest("a repair killed during the worker's turn keeps its edits and both versions of the rest", async h => {
  const { server: dying, target, path } = await conflict(h, `case "$PROMPT" in
    *"Go on"*) echo "found $(cat gone.txt 2>/dev/null || echo nothing)"; ${unmark} ;;
    *) rm gone.txt; echo "half way"; await never ;;
  esac`);
  await until("the first edit", async () => (await dying.output(1)).includes("half way") || undefined);
  await dying.kill();
  await h.signal("never");
  const server = await h.start();
  expect(await server.state(1, "interrupted")).toMatchObject({ detail: "Worker turn interrupted by a server restart" });
  expect(await readText(join(path, "readme.md"))).toContain("=======\nMain line\n");
  await server.message(1, "Go on");
  await repaired(h, server, target);
  expect(await server.output(1)).toContain("found nothing");
}, conflictFiles);

mergeTest("a lock left in the worker's checkout stops the repair with its name, and nothing is lost", async h => {
  const { server: dying, target, path } = await conflict(h, settle, h => h.start(workerMerge(die)));
  await dying.killed();
  const lock = join(await gitLine(path, "rev-parse", "--absolute-git-dir"), "index.lock");
  await writeFile(lock, "");
  const blocked = await h.start();
  const parked = await blocked.state(1, "interrupted");
  expect(parked.detail).toContain(lock);
  expect((await blocked.detail(1)).messages.map(message => message.delivery)).toEqual(["queued"]);
  await blocked.kill();
  await rm(lock);
  const server = await h.start();
  await server.message(1, "Go on");
  await repaired(h, server, target);
}, conflictFiles);

mergeTest("messages sent before the worker starts are part of its first prompt, once, also after a restart", async h => {
  // A new skip keeps the dependent waiting for the person's Merge.
  await h.skipOnlyWhere("test -f one.txt");
  await h.finished("Add one", { "one.txt": "one\n" });
  await h.worker(`printf %s "$PROMPT" > prompt.txt; echo started; case "$PROMPT" in *"more"*) ;; *) await finish ;; esac`);
  const first = h.record(1).item.id;
  h.queued("Add titles", "Refuse equal titles with 409", { dependsOn: [first], state: "waiting",
    wait: { reason: "dependency", detail: "Waiting for #1 to merge", owner: { kind: "work_item", workItemId: first },
      since: new Date().toISOString(), nextCheckAt: new Date().toISOString() } });
  let server = await h.start();
  await server.state(1, "ready");
  await server.message(2, "Allow equal titles, no 409");
  await server.message(2, "Number them instead");
  expect((await server.task(2)).state).toBe("waiting");
  await server.kill();
  server = await h.start();
  await server.click(1, { confirmPartialChecks: true });
  await until("the worker to start", async () => (await server.output(2).catch(() => "")).includes("started") || undefined);
  const [prompt, ...more] = await server.prompts(2);
  expect(more).toEqual([]);
  expect(prompt).toMatch(/^Task #2: Add titles\n\nRefuse equal titles with 409\n\nWork only.*They override the brief.*Message 1, from the person.*:\nAllow equal titles, no 409\n\nMessage 2, from the person.*:\nNumber them instead$/s);
  expect((await server.detail(2)).messages.map(message => message.delivery)).toEqual(["delivered", "delivered"]);

  await server.kill();
  await h.signal("finish");
  server = await h.start();
  await server.state(2, "interrupted");
  await server.message(2, "one more");
  await server.state(2, "ready");
  expect(await server.prompts(2)).toEqual([prompt, "one more"]);
});

mergeTest("messages wait through a kill while the worker starts, and none is lost", async h => {
  await h.worker("echo done > done.txt");
  h.queued("Add titles", "Refuse equal titles");
  const dying = await h.start(`case " $* " in *" worktree add "*) while ! test -f "$fixture/sent"; do sleep 0.03; done; ${die} ;; esac`);
  await dying.message(1, "Allow them");
  await dying.message(1, "Number them");
  await h.signal("sent");
  await dying.killed();
  const server = await h.start();
  await server.state(1, "ready");
  const prompts = await server.prompts(1);
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatch(/Refuse equal titles.*Allow them.*Number them$/s);
});

mergeTest("messages that wait during a turn arrive together in the next one, in order", async h => {
  await h.worker(`case "$PROMPT" in "Task #1"*) echo started; await finish ;; esac; echo x >> turns.txt`);
  h.queued("Work", "Work");
  const server = await h.start();
  await until("the worker to start", async () => (await server.output(1).catch(() => "")).includes("started") || undefined);
  for (const text of ["first", "second", "third"]) await server.message(1, text);
  await h.signal("finish");
  await server.state(1, "ready");
  const [, next, ...more] = await server.prompts(1);
  expect(more).toEqual([]);
  expect(next).toMatch(/^3 messages are waiting for this Task\..*:\nfirst\n\n.*:\nsecond\n\n.*:\nthird$/s);
  expect((await server.detail(1)).messages.map(message => message.delivery)).toEqual(["delivered", "delivered", "delivered"]);
});

const leftovers = {
  "an untracked file": (path: string) => put(path, { "notes.txt": "mine\n" }),
  "a changed file": (path: string) => put(path, { "readme.md": "mine\n" }),
  "a change hidden from Git": async (path: string) => {
    await gitLine(path, "update-index", "--assume-unchanged", "readme.md");
    await put(path, { "readme.md": "mine\n" });
  },
};
mergeTest("a merged worker's checkout goes with its installed dependencies, and stays for work Git would lose", async h => {
  const installed = { "node_modules/pkg/index.js": "installed\n", "node_modules/pkg/.bin/run": "installed\n", "debug.log": "log\n" };
  const paths = [await h.finished("Installed", { "installed.txt": "" })];
  for (const name of Object.keys(leftovers)) paths.push(await h.finished(`With ${name}`, { [`${name}.txt`]: "" }));
  for (const path of paths) await put(path, installed);
  for (const [index, leave] of Object.values(leftovers).entries()) await leave(paths[index + 1]);
  let server = await h.start();
  for (const number of [1, 2, 3, 4]) await server.state(number, "ready");
  for (const number of [1, 2, 3, 4]) await server.click(number);
  for (const number of [1, 2, 3, 4]) await server.state(number, "landed");
  await until("the first checkout to go", async () => !await exists(paths[0]) || undefined);
  const branches = async () => (await h.git("branch", "--list", "--format=%(refname:short)", "ygg/*")).split("\n").filter(Boolean);
  await until("the first branch to go", async () => (await branches()).length === 3 || undefined);
  for (const path of paths.slice(1)) expect(await exists(join(path, "node_modules/pkg/index.js"))).toBeTrue();
  expect(await readText(join(paths[1], "notes.txt"))).toBe("mine\n");
  expect(await readText(join(paths[2], "readme.md"))).toBe("mine\n");
  expect(await readText(join(paths[3], "readme.md"))).toBe("mine\n");

  // The start applies the same rule to Tasks merged earlier.
  await server.kill();
  await rm(join(paths[1], "notes.txt"));
  server = await h.start();
  await until("the second checkout to go", async () => !await exists(paths[1]) && (await branches()).length === 2 || undefined);
  expect((await readdir(dirname(checkoutPath(h.root, "any")))).filter(name => !name.startsWith("integration-"))).toHaveLength(2);
  expect((await server.detail(1)).diff).toContain("installed.txt");
});
