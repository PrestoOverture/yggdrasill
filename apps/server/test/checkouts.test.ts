import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { within } from "../src/board/files.js";
import { git, gitLine, openRepository } from "../src/board/git.js";
import { checkoutsRoot, projectFolder } from "../src/orchestration/checkout-place.js";
import {
  createIntegrationWorktree, createSnapshotWorktree, createTaskWorktree, createWorktree, discardSnapshotWorktree,
  discardWorktree, findWorktreeProject, listWorktrees, readManagedWorktrees, removeLandedWorktree, requireManagedWorktree,
} from "../src/orchestration/worktrees.js";
import { exists, mergeTest, put, until, type MergeHarness, type MergeServer } from "./fixtures/merge-harness.js";
import { checkoutPath, isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

async function repository(run: (root: string, head: string, dir: string) => Promise<void>) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-place-")));
  const root = join(dir, "My project.app");
  try {
    await mkdir(root);
    await git(root, "init", "--quiet", "--template=", "--initial-branch=main");
    await writeFile(join(root, "tracked.txt"), "one\n");
    await git(root, "add", "--all");
    await git(root, "-c", "user.name=Person", "-c", "user.email=person@example.test", "commit", "--quiet", "--no-gpg-sign", "-m", "one");
    await run(root, await gitLine(root, "rev-parse", "HEAD"), dir);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Runs with another value of the variable that places checkouts. */
async function placed(value: string | undefined, run: () => Promise<void>) {
  const previous = process.env.YGG_WORKTREE_DIR;
  if (value === undefined) delete process.env.YGG_WORKTREE_DIR;
  else process.env.YGG_WORKTREE_DIR = value;
  try { await run(); } finally {
    if (previous === undefined) delete process.env.YGG_WORKTREE_DIR;
    else process.env.YGG_WORKTREE_DIR = previous;
  }
}

test("every kind of checkout lies outside the project and every .git folder, and its folder goes with the last one", () =>
  repository(async (root, head) => {
    const trees = [
      await createWorktree(root, "preset"), await createTaskWorktree(root, "task", head),
      await createSnapshotWorktree(root, "snapshot"), await createIntegrationWorktree(root, "attempt", head),
    ];
    const folder = dirname(checkoutPath(root, "any"));
    expect(folder).toMatch(/\/My-project-app-[0-9a-f]{8}$/);
    for (const { id, path } of trees) {
      expect(path).toBe(join(folder, id));
      expect(path.split("/")).not.toContain(".git");
      expect(within(root, path)).toBeFalse();
      expect(await gitLine(path, "rev-parse", "HEAD")).toBe(head);
      expect(await findWorktreeProject([root], id)).toBe(root);
    }
    // Git alone says which repository a checkout belongs to, so it is found again after the folder's name changed.
    const renamed = join(await checkoutsRoot(), "earlier-name", "task");
    await mkdir(dirname(renamed));
    await git(root, "worktree", "move", trees[1].path, renamed);
    const repo = await openRepository(root);
    expect(await requireManagedWorktree(repo, await listWorktrees(repo), "task")).toMatchObject({ path: renamed });
    await discardWorktree(root, "task");
    expect(await exists(dirname(renamed))).toBeFalse();

    await discardWorktree(root, "preset");
    await discardSnapshotWorktree(root, "snapshot");
    expect(await exists(folder)).toBeTrue();
    await discardSnapshotWorktree(root, "integration-attempt");
    expect(await exists(folder)).toBeFalse();
  }));

test("a duplicate checkout ID cannot select either detached snapshot for removal", () =>
  repository(async (root, head) => {
    const { id, path } = await createIntegrationWorktree(root, "attempt", head);
    const other = join(await checkoutsRoot(), "earlier-name", id);
    await git(root, "worktree", "add", "--detach", other, head);
    for (const checkout of [path, other]) await put(checkout, { "mine.txt": "keep" });
    await expect(discardSnapshotWorktree(root, id)).rejects.toMatchObject({ status: 409 });
    await expect(discardWorktree(root, id)).rejects.toMatchObject({ status: 409 });
    for (const checkout of [path, other]) expect(await Bun.file(join(checkout, "mine.txt")).text()).toBe("keep");
  }));

test("a worker with a duplicate ID in the earlier place keeps its checkout and branch", () =>
  repository(async (root, head) => {
    const { id, path } = await createTaskWorktree(root, "task", head);
    const other = join(root, ".git", "yggdrasill", "worktrees", id);
    await git(root, "worktree", "add", "--detach", other, head);
    await expect(removeLandedWorktree(root, id, head, async () => {})).rejects.toThrow("more than one checkout");
    await expect(discardWorktree(root, id)).rejects.toMatchObject({ status: 409 });
    expect((await readManagedWorktrees(await openRepository(root), new Set([path]))).managed)
      .toEqual([{ id, path, branch: `ygg/${id}` }]);
    for (const checkout of [path, other]) expect(await gitLine(checkout, "rev-parse", "HEAD")).toBe(head);
    expect(await gitLine(root, "rev-parse", `refs/heads/ygg/${id}`)).toBe(head);
  }));

test("the default folder has no hidden part or space, and doesn't depend on the server's data", () =>
  repository(async (_, __, dir) => {
    const home = join(dir, "home");
    await mkdir(home);
    // In a process of its own: Bun reads the home folder when it starts.
    const module = new URL("../src/orchestration/checkout-place.ts", import.meta.url).pathname;
    const child = Bun.spawnSync([process.execPath, "-e",
      `console.log(await (await import(${JSON.stringify(module)})).checkoutsRoot())`], { env: { HOME: home } });
    const root = child.stdout.toString().trim();
    expect(root).toBe(join(home, ...(process.platform === "darwin" ? ["Library"] : []), "yggdrasill", "worktrees"));
    expect(root.slice(home.length)).not.toMatch(/\/\.| /);
    expect(projectFolder("/work/.hidden project/.git")).toMatch(/^hidden-project-[0-9a-f]{8}$/);
    expect(projectFolder(`/work/${"long".repeat(20)}.git`).length).toBeLessThanOrEqual(33);
    await placed("relative", async () => { await expect(checkoutsRoot()).rejects.toThrow("absolute"); });
  }));

test("a checkout folder inside the project or a .git folder, or around the project, is refused", () =>
  repository(async (root, head, dir) => {
    for (const folder of [join(root, "checkouts"), join(root, ".git", "checkouts"), join(dir, "elsewhere", ".git"), dir]) {
      await placed(folder, async () => {
        await expect(createTaskWorktree(root, "task", head)).rejects.toThrow("outside the project");
      });
    }
    expect(await gitLine(root, "branch", "--list", "ygg/*")).toBe("");
  }));

/** One click, and the checkout and branch are gone afterwards. */
async function merged(h: MergeHarness, server: MergeServer, path: string, id: string) {
  await server.state(1, "ready");
  await server.click(1);
  await server.state(1, "landed");
  await until("the checkout to go", async () => !await exists(path) || undefined);
  await until("the branch to go", async () => !await h.git("branch", "--list", `ygg/${id}`) || undefined);
}

mergeTest("a Task that was Ready in the earlier place is merged from there and its checkout removed", async h => {
  const path = await h.finished("From before", { "before.txt": "before\n" }, {}, true);
  const server = await h.start();
  const { id } = await server.state(1, "ready");
  expect(path).toBe(join(h.root, ".git", "yggdrasill", "worktrees", id));
  expect(await exists(h.worktree(id))).toBeFalse();
  await merged(h, server, path, id);
  expect(await h.git("show", "main:before.txt")).toBe("before");
});

mergeTest("a follow-up to a Task from before runs in its checkout, and uncommitted work there is kept", async h => {
  await h.worker(`echo "in $(pwd)"; echo again >> before.txt`);
  const path = await h.finished("From before", { "before.txt": "before\n" }, {}, true);
  let server = await h.start();
  const { id, candidateSha } = await server.state(1, "ready");
  await server.message(1, "Once more");
  await server.when(1, "a new candidate", item => item.state === "ready" && item.candidateSha !== candidateSha);
  expect(await server.output(1)).toContain(`in ${path}\n`);
  await server.kill();
  await put(path, { "notes.txt": "mine\n" });
  server = await h.start();
  await server.state(1, "ready");
  await server.click(1);
  await server.state(1, "landed");
  expect(await h.git("show", "main:before.txt")).toBe("before\nagain");
  // The restart looks at merged Tasks again and must leave this one alone too.
  await server.kill();
  server = await h.start();
  await server.state(1, "landed");
  expect(await exists(join(path, "notes.txt"))).toBeTrue();
  expect(await h.git("branch", "--list", `ygg/${id}`)).not.toBe("");
});

for (const earlier of [true, false]) {
  mergeTest(`a turn cut off by a restart continues in the ${earlier ? "earlier" : "present"} place and is merged`, async h => {
    await h.worker(`echo "in $(pwd)"
      if ! test -f "$TEST_DIR/again"; then echo half > half.txt; echo started; await never; fi
      echo done > done.txt`);
    const id = randomUUID();
    const base = await h.git("rev-parse", "HEAD");
    // As after a server that stopped between making the checkout and recording it.
    const before = earlier ? await h.earlierCheckout(id, base) : undefined;
    h.queued("Cut off", "Work", { id, baseSha: base });
    let server = await h.start();
    await until("the worker to start", async () => (await server.output(1).catch(() => "")).includes("started") || undefined);
    const path = before ?? h.worktree(id);
    expect(await server.output(1)).toContain(`in ${path}\n`);
    await server.kill();

    await h.signal("again");
    server = await h.start();
    await server.state(1, "interrupted");
    await server.message(1, "Continue");
    await server.state(1, "ready");
    expect((await server.output(1)).split(`in ${path}\n`)).toHaveLength(3);
    await merged(h, server, path, id);
    expect(await h.git("show", "main:half.txt")).toBe("half");
    expect(await h.git("show", "main:done.txt")).toBe("done");
  });
}

mergeTest("after a move a resumed Task uses its own checkout even if the old path links to a different Task", async h => {
  await h.worker('echo "in $(pwd)"; if ! test -f "$TEST_DIR/again"; then echo started; await never; fi; echo mine > resumed.txt');
  const id = h.queued("Move", "Work");
  const other = await h.finished("Other", { "other.txt": "other\n" });
  let server = await h.start();
  await until("the worker to start", async () => (await server.output(1).catch(() => "")).includes("started") || undefined);
  await server.kill();
  const old = h.worktree(id);
  const moved = join(await checkoutsRoot(), "renamed", id);
  await mkdir(dirname(moved));
  await h.git("worktree", "move", old, moved);
  await symlink(other, old);
  await h.signal("again");
  server = await h.start();
  await server.state(1, "interrupted");
  await server.message(1, "Continue");
  await until("the resumed worker", async () => (await server.output(1)).split("in /").length === 3 || undefined);
  expect(await server.output(1)).toContain(`in ${moved}\n`);
  await server.state(1, "ready");
  expect(await exists(join(other, "resumed.txt"))).toBeFalse();
  expect(await exists(join(moved, "resumed.txt"))).toBeTrue();
});

mergeTest("a connected worker follows its checkout and cannot write to a new checkout at the old path", async h => {
  const id = h.queued("Move", "Work");
  const old = h.worktree(id);
  await h.worker("echo first > first.txt");
  const server = await h.start();
  const ready = await server.state(1, "ready");
  const moved = join(await checkoutsRoot(), "moved", id);
  await mkdir(dirname(moved));
  await h.git("worktree", "move", old, moved);
  await h.git("clone", "--quiet", "--local", "--no-hardlinks", h.root, old);
  await h.worker(`echo "in $(pwd)"
    echo wrong > '${old}/wrong.txt' || echo denied
    echo mine > more.txt`);
  await server.message(1, "Once more");
  const next = await server.when(1, "the follow-up", item =>
    item.state === "failed" || (item.state === "ready" && item.candidateSha !== ready.candidateSha));
  expect(await exists(join(old, "wrong.txt"))).toBeFalse();
  expect(await server.output(1)).toContain(`in ${moved}\ndenied`);
  expect(next.state, next.detail).toBe("ready");
  expect(await exists(join(moved, "more.txt"))).toBeTrue();
});
