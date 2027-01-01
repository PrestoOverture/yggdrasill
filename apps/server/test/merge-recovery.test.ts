import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { access, chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  projectConversationResponseSchema, workItemListResponseSchema, workItemSchema, type ConversationCard, type WorkItem,
} from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { reviewPaths } from "../src/m8/land.js";
import { createTaskWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";
import type { TaskRecord } from "../src/store/m8.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const serverFixture = fileURLToPath(new URL("./fixtures/publish-server.ts", import.meta.url));
const testTimeout = 40_000;
const person = ["-c", "user.name=Person", "-c", "user.email=person@example.test"];

// Each script runs in a `git` that the server finds first on its PATH. $PPID is the server.
const killAt = {
  preflight: `case " $* " in *" diff --name-only "*" --cached "*) kill -9 $PPID; exit 1 ;; esac`,
  recorded: `case " $* " in *" update-index -q --refresh "*) kill -9 $PPID; exit 1 ;; esac`,
  prepared: `case " $* " in *" read-tree -m -u "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
  moved: `case " $* " in *" update-ref --stdin -m ygg land: "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
};

async function until<T>(name: string, read: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(20);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

const exists = (path: string) => access(path).then(() => true, () => false);

async function put(root: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), text);
  }
}

/** The files a Merge touches in these tests: a change, a deletion, additions, a rename, a mode, a file that becomes a directory, an ignored path. */
const affected = ["added/deep/new.txt", "cache/kept.txt", "new name.txt", "old name.txt", "removed.txt", "script.sh", "swap", "swap/inner.txt", "tracked.txt"];

async function workerChanges(root: string) {
  await put(root, { "tracked.txt": "candidate\n", "added/deep/new.txt": "candidate\n", "cache/kept.txt": "candidate\n" });
  await rm(join(root, "removed.txt"));
  await rename(join(root, "old name.txt"), join(root, "new name.txt"));
  await chmod(join(root, "script.sh"), 0o755);
  await rm(join(root, "swap"));
  await put(root, { "swap/inner.txt": "candidate\n" });
}

/** Changes the person has in the same checkout, which neither Merge nor recovery may touch. */
async function unrelatedChanges(root: string) {
  await put(root, {
    "staged.txt": "my staged change\n", "unstaged.txt": "my unstaged change\n", "notes.txt": "my untracked file\n",
    "added/mine.txt": "my file next to an added one\n", "cache/mine.txt": "my ignored file\n",
  });
  await gitLine(root, "add", "staged.txt");
}

async function fixture() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-merge-")));
  const root = join(dir, "project");
  const dataDir = join(dir, "data");
  const git = (...args: string[]) => gitLine(root, ...args);
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(join(dir, "home"))]);
  await git("init", "--quiet", "--template=", "--initial-branch=main");
  await put(root, {
    ".gitattributes": "script.sh filter=slow\n", ".gitignore": "cache/\n",
    "tracked.txt": "original\n", "removed.txt": "original\n", "old name.txt": "renamed file\n", "script.sh": "echo script\n",
    "swap": "original\n", "staged.txt": "original\n", "unstaged.txt": "original\n",
  });
  await git("add", "-A");
  await git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
  const head = await git("rev-parse", "HEAD");

  // A Task whose worker has finished. The first start builds its candidate without any agent.
  const taskId = randomUUID();
  const worker = await createTaskWorktree(root, taskId, head);
  await workerChanges(worker.path);
  await gitLine(worker.path, "add", "-A", "-f");
  await gitLine(worker.path, ...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Worker changes");
  const tipSha = await gitLine(worker.path, "rev-parse", "HEAD");
  await git("update-ref", `refs/yggdrasill/tasks/${taskId}`, tipSha);
  function withStore<T>(use: (store: ReturnType<typeof openStore>) => T) {
    const store = openStore(join(dataDir, "ygg.db"));
    try { return use(store); } finally { store.close(); }
  }
  const project = withStore(store => {
    const { project } = store.addProject(root, join(root, ".git"));
    const at = new Date().toISOString();
    store.m8.saveProject(store.m8.project(project.id));
    store.m8.tasks.set(project.id, taskId, {
      chainId: randomUUID(), started: true, workerFinished: true,
      item: workItemSchema.parse({
        id: taskId, projectId: project.id, number: 1, title: "Change many files", brief: "Change many files", profileId: "default:codex",
        branch: worker.branch, targetBranch: "main", worktreeId: worker.id, featureIds: [], dependsOn: [], overlappingWorkItemIds: [],
        createdAt: at, updatedAt: at, state: "working", baseSha: head, tipSha,
      }),
    });
    return project;
  });
  const running = new Set<Bun.Subprocess>();

  async function start(gitScript?: string) {
    let path = process.env.PATH ?? "";
    if (gitScript) {
      const bin = join(dir, `git-${randomUUID()}`);
      await mkdir(bin);
      await writeFile(join(bin, "git"), `#!/bin/sh\ngit='${Bun.which("git")}'\nfixture='${dir}'\n${gitScript}\nexec "$git" "$@"\n`, { mode: 0o755 });
      path = `${bin}:${path}`;
    }
    const child = Bun.spawn([process.execPath, serverFixture, dataDir], {
      env: { ...testAgentEnvironment, PATH: path, TMPDIR: process.env.TMPDIR, HOME: join(dir, "home"), YGG_NO_FOLDER_PICKER: "1",
        YGG_WORKER_ADAPTER_DIR: process.env.YGG_WORKER_ADAPTER_DIR, YGG_WORKTREE_DIR: process.env.YGG_WORKTREE_DIR },
      stdin: "ignore", stdout: "pipe", stderr: "inherit",
    });
    running.add(child);
    const reader = child.stdout.getReader();
    const { value } = await reader.read();
    reader.releaseLock();
    if (!value) throw new Error("The server did not start");
    const { origin, token } = JSON.parse(new TextDecoder().decode(value)) as { origin: string; token: string };
    async function request(method: string, path: string, body?: unknown) {
      const response = await fetch(`${origin}/api/projects/${project.id}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, Origin: origin, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      return { status: response.status, body: await response.json() };
    }
    const server = {
      /** Answers only once recovery has finished. */
      async task() {
        return workItemListResponseSchema.parse((await request("GET", "/tasks")).body).workItems[0];
      },
      async when(name: string, match: (item: WorkItem) => boolean) {
        return until(name, async () => {
          const item = await server.task();
          return match(item) ? item : undefined;
        });
      },
      ready: (match: (item: WorkItem) => boolean = () => true) => server.when("a ready Task", item => item.state === "ready" && match(item)),
      async cards<K extends ConversationCard["kind"]>(kind: K) {
        const { entries } = projectConversationResponseSchema.parse((await request("GET", "/conversation")).body);
        return entries.flatMap(entry => entry.kind === "card" && entry.card.kind === kind ? [entry.card as Extract<ConversationCard, { kind: K }>] : []);
      },
      refusals: async () => (await server.cards("task_failed")).filter(({ failure }) => failure?.kind === "land_refused"),
      retest: ({ candidateSha }: WorkItem) => request("POST", `/tasks/${taskId}/rebase-retest`, { candidateSha }),
      merge: ({ candidateSha }: WorkItem) => request("POST", `/tasks/${taskId}/land`, { candidateSha, confirmChecksUnavailable: true }),
      /** Clicks Merge and returns the Task once it was refused or merged. */
      async merged(item: WorkItem) {
        expect((await server.merge(item)).status).toBe(202);
        return server.when("the Merge to end", ({ state }) => state !== "landing");
      },
      async killed() {
        expect(await child.exited).not.toBe(0);
        expect(child.signalCode).toBe("SIGKILL");
        running.delete(child);
      },
      /** The server dies part-way through this Merge. */
      async mergeUntilKilled() {
        const ready = await server.ready();
        await server.merge(ready).catch(() => {});
        await server.killed();
        return ready;
      },
      async kill() {
        child.kill("SIGKILL");
        await server.killed();
      },
    };
    return server;
  }

  /** Everything recovery could change: the branch, the index, and every file with its mode. */
  async function checkout() {
    const files: Record<string, string> = {};
    for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      if (entry.isDirectory() || path.startsWith(join(root, ".git") + "/")) continue;
      files[path.slice(root.length + 1)] = `${((await lstat(path)).mode & 0o777).toString(8)} ${await readFile(path, "utf8")}`;
    }
    return { files, head: await git("rev-parse", "HEAD"), index: await git("ls-files", "-s") };
  }

  return {
    dir, root, head, git, start, checkout, taskId,
    put: (files: Record<string, string>) => put(root, files),
    status: (...paths: string[]) => git("--no-optional-locks", "status", "--porcelain", "-uall", "--ignored", "--no-renames", "--", ...paths),
    /** Rewrites the saved Task while no server runs. */
    editRecord: (edit: (record: TaskRecord) => void) => withStore(store => {
      const record = store.m8.tasks.get(project.id, taskId)!;
      edit(record);
      store.m8.tasks.set(project.id, taskId, record);
    }),
    async close() {
      for (const child of running) child.kill("SIGKILL");
      await Promise.all([...running].map(child => child.exited));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Server = Awaited<ReturnType<Fixture["start"]>>;

function mergeTest(name: string, run: (f: Fixture) => Promise<void>) {
  test(name, async () => {
    const f = await fixture();
    try {
      await run(f);
    } finally {
      await f.close();
    }
  }, testTimeout);
}

/** The Task merges, once, and the person's other changes are as before. */
async function merges(f: Fixture, server: Server, ready: WorkItem) {
  const merged = await server.merged(ready);
  expect(merged).toMatchObject({ state: "landed", candidateSha: ready.candidateSha });
  await landedOnce(f, server, ready);
}

async function landedOnce(f: Fixture, server: Server, ready: WorkItem) {
  expect(await f.git("rev-parse", "main")).toBe(ready.candidateSha!);
  expect(await server.cards("task_landed")).toMatchObject([{ candidateSha: ready.candidateSha }]);
  expect(await f.status(...affected)).toBe("");
}

mergeTest("killed after Git updated the checkout: restart puts every file back and the Task merges", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  const first = await (await f.start(killAt.prepared)).mergeUntilKilled();
  // Git finished the checkout update and dropped the branch update.
  expect(await f.git("diff", "--name-only", "--no-renames", "--cached", first.candidateSha!, "--", ...affected)).toBe("");
  expect((await f.checkout()).head).toBe(f.head);

  const server = await f.start();
  await server.task();
  expect(await f.checkout()).toEqual(before);
  const ready = await server.ready();
  expect(ready.landRefusal).toBeUndefined();
  expect(await server.refusals()).toEqual([]);
  await merges(f, server, ready);
  const after = await f.checkout();
  for (const file of ["staged.txt", "unstaged.txt", "notes.txt", "added/mine.txt", "cache/mine.txt"]) {
    expect(after.files[file]).toBe(before.files[file]);
  }
});

mergeTest("killed before Git changed the checkout: restart changes nothing, asks for nothing, and the Task merges", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  await (await f.start(killAt.recorded)).mergeUntilKilled();
  expect(await f.checkout()).toEqual(before);

  const server = await f.start();
  await server.task();
  expect(await f.checkout()).toEqual(before);
  const ready = await server.ready();
  expect(ready.landRefusal).toBeUndefined();
  expect(await server.refusals()).toEqual([]);
  await merges(f, server, ready);
});

mergeTest("killed while Merge still checks the checkout: the person's own edit is not taken for an interrupted Merge", async f => {
  await f.put({ "tracked.txt": "my own edit\n" });
  const before = await f.checkout();
  await (await f.start(killAt.preflight)).mergeUntilKilled();

  const server = await f.start();
  const ready = await server.ready();
  expect(await server.refusals()).toEqual([]);
  expect(await f.checkout()).toEqual(before);
  expect(await server.merged(ready)).toMatchObject({ state: "ready", landRefusal: { kind: "local_changes", paths: ["tracked.txt"] } });
  expect(await f.checkout()).toEqual(before);
});

for (const later of ["nothing else", "a commit on top"] as const) {
  mergeTest(`killed after the branch moved, then ${later}: restart records one landing`, async f => {
    await unrelatedChanges(f.root);
    const ready = await (await f.start(killAt.moved)).mergeUntilKilled();
    expect(await f.git("rev-parse", "HEAD")).toBe(ready.candidateSha!);
    if (later === "a commit on top") await f.git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "My change");
    const before = await f.checkout();

    for (let start = 0; start < 2; start++) {
      const server = await f.start();
      expect(await server.task()).toMatchObject({ state: "landed", candidateSha: ready.candidateSha });
      expect(await server.cards("task_landed")).toMatchObject([{ candidateSha: ready.candidateSha }]);
      expect(await server.refusals()).toEqual([]);
      expect(await f.checkout()).toEqual(before);
      await server.kill();
    }
  });
}

/** Git runs this filter while it holds the index lock, after it removed old files and wrote only some new ones. */
async function killWhileGitWrites(f: Fixture) {
  const smudging = join(f.dir, "smudging");
  const server = await f.start();
  const ready = await server.ready();
  await f.git("config", "filter.slow.clean", "cat");
  await f.git("config", "filter.slow.smudge", `echo $PPID > '${smudging}'; sleep 1; cat`);
  await server.merge(ready);
  const gitPid = await until("Git to write script.sh", async () => Number(await readFile(smudging, "utf8").catch(() => "")) || undefined);
  await server.kill();
  await f.git("config", "--remove-section", "filter.slow");
  return { ready, gitPid };
}

mergeTest("killed while Git still writes the checkout: restart waits for that Git command, then puts every file back", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  await killWhileGitWrites(f);
  expect(await exists(join(f.root, ".git/index.lock"))).toBeTrue();

  const server = await f.start();
  await server.task();
  expect(await exists(join(f.root, ".git/index.lock"))).toBeFalse();
  expect(await f.checkout()).toEqual(before);
  const ready = await server.ready();
  expect(await server.refusals()).toEqual([]);
  await merges(f, server, ready);
});

mergeTest("killed together with Git half-way through the checkout: recovery names the lock, then the files", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  const { ready, gitPid } = await killWhileGitWrites(f);
  process.kill(gitPid, "SIGKILL");
  const half = await f.checkout();
  expect(half.index).toBe(before.index);
  expect(half.files).not.toEqual(before.files);

  const server = await f.start();
  const lock = join(f.root, ".git/index.lock");
  const locked = await server.task();
  expect(locked).toMatchObject({ state: "ready", candidateSha: ready.candidateSha, landRefusal: { kind: "other" } });
  expect(locked.landRefusal!.reason).toContain(lock);
  expect(locked.landRefusal!.reason).toContain("click Merge again");
  expect(await f.checkout()).toEqual(half);
  await rm(lock);

  const refused = await server.merged(locked);
  expect(refused).toMatchObject({ state: "ready", landRefusal: { kind: "recovery_needed", more: 0 } });
  const left = (await f.status(...affected)).split("\n").map(line => line.slice(3).replaceAll('"', ""));
  expect(left).toContain("script.sh");
  expect([...refused.landRefusal!.paths!].sort()).toEqual([...left].sort());
  expect(await f.checkout()).toEqual(half);

  // Following the message clears the way.
  const { reason } = refused.landRefusal!;
  const command = /run "git (.+?)"/.exec(reason)![1];
  expect(await Bun.spawn(["sh", "-c", `git -C "$0" ${command}`, f.root], { stderr: "inherit" }).exited).toBe(0);
  for (const file of ["added/deep/new.txt", "cache/kept.txt", "new name.txt"]) {
    expect(reason).toContain(file);
    await rm(join(f.root, file));
  }
  expect((await f.checkout()).files).toEqual(before.files);
  await merges(f, server, refused);
});

mergeTest("killed while Git still moves the branch: restart records one landing", async f => {
  await unrelatedChanges(f.root);
  // The commit instruction has left the server, and Git acts on it a second later.
  const ready = await (await f.start(`case " $* " in *" update-ref --stdin -m ygg land: "*)
    while read -r line; do
      if [ "$line" = commit ]; then kill -9 $PPID; sleep 1; fi
      echo "$line"
    done | "$git" "$@"
    exit 1 ;;
  esac`)).mergeUntilKilled();
  const server = await f.start();
  expect(await server.task()).toMatchObject({ state: "landed", candidateSha: ready.candidateSha });
  expect(await server.refusals()).toEqual([]);
  await landedOnce(f, server, ready);
});

/** The server and the Git that holds the branch die together, so its locks stay and the first restart has to refuse. */
async function refusedForLocks(f: Fixture) {
  const ready = await (await f.start(`case " $* " in
    *" update-ref --stdin -m ygg land: "*) echo $$ > "$fixture/update-ref" ;;
    *" read-tree -m -u "*) "$git" "$@"; kill -9 $(cat "$fixture/update-ref") $PPID; exit 1 ;;
  esac`)).mergeUntilKilled();
  const locks = ["HEAD.lock", "refs/heads/main.lock"].map(name => join(f.root, ".git", name));
  expect(await Promise.all(locks.map(exists))).toEqual([true, true]);
  const prepared = await f.checkout();

  const server = await f.start();
  const refused = await server.task();
  expect(refused).toMatchObject({ state: "ready", candidateSha: ready.candidateSha, landRefusal: { kind: "other" } });
  for (const lock of locks) expect(refused.landRefusal!.reason).toContain(lock);
  expect(await f.checkout()).toEqual(prepared);
  await Promise.all(locks.map(lock => rm(lock)));
  return { server, refused };
}

mergeTest("killed together with Git after the checkout is prepared: recovery names the locks, and the next Merge finishes", async f => {
  await unrelatedChanges(f.root);
  const { server, refused } = await refusedForLocks(f);
  await merges(f, server, refused);
});

mergeTest("recovery refused, then the Task is rebuilt: the next Merge still puts the old files back first", async f => {
  await unrelatedChanges(f.root);
  const { server, refused } = await refusedForLocks(f);
  expect((await server.retest(refused)).status).toBe(202);
  const rebuilt = await server.ready(item => item.candidateSha !== refused.candidateSha);
  await merges(f, server, rebuilt);
});

mergeTest("recovery refused, then the way is clear at the next start: it puts every file back and rebuilds the Task", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  const { server: first, refused } = await refusedForLocks(f);
  await first.kill();
  const server = await f.start();
  await server.task();
  expect(await f.checkout()).toEqual(before);
  // The refusal belongs to the old candidate, so nothing asks for attention any more.
  const ready = await server.ready(item => item.candidateSha !== refused.candidateSha);
  expect(ready.landRefusal).toBeUndefined();
  expect(await server.refusals()).toHaveLength(1);
  await merges(f, server, ready);
});

for (const next of ["the next start", "the next Merge"] as const) {
  mergeTest(`recovery refused, then Git moves the branch after all: ${next} records one landing`, async f => {
    const { server: first, refused } = await refusedForLocks(f);
    await f.git("update-ref", "-m", `ygg land: ${f.taskId}`, "HEAD", refused.candidateSha!, f.head);
    let server = first;
    if (next === "the next start") {
      await first.kill();
      server = await f.start();
      expect((await server.task()).state).toBe("landed");
    } else {
      expect((await server.merged(refused)).state).toBe("landed");
    }
    await landedOnce(f, server, refused);
  });
}

for (const saved of [undefined, true]) {
  mergeTest(`killed after Git updated the checkout by an older version (checkoutPrepared: ${saved}): restart puts every file back`, async f => {
    await unrelatedChanges(f.root);
    const before = await f.checkout();
    await (await f.start(killAt.prepared)).mergeUntilKilled();
    f.editRecord(record => {
      delete record.checkoutUpdate;
      record.checkoutPrepared = saved;
    });
    const server = await f.start();
    await server.task();
    expect(await f.checkout()).toEqual(before);
    const ready = await server.ready();
    expect(await server.refusals()).toEqual([]);
    await merges(f, server, ready);
  });
}

mergeTest("an older version saved nothing about the checkout and a file was edited: it stays, and the next Merge names it", async f => {
  await (await f.start(killAt.prepared)).mergeUntilKilled();
  f.editRecord(record => {
    delete record.checkoutUpdate;
    delete record.checkoutPrepared;
  });
  await f.put({ "tracked.txt": "mine\n" });
  const before = await f.checkout();
  const server = await f.start();
  const ready = await server.ready();
  expect(await server.refusals()).toEqual([]);
  const refused = await server.merged(ready);
  expect(refused).toMatchObject({ state: "ready", landRefusal: { kind: "local_changes" } });
  expect(refused.landRefusal!.paths).toContain("tracked.txt");
  expect(await f.checkout()).toEqual(before);
});

const edits: Record<string, { paths: string[]; edit: (f: Fixture) => Promise<unknown> }> = {
  "edited a changed file": { paths: ["tracked.txt"], edit: f => f.put({ "tracked.txt": "mine\n" }) },
  "staged an edit to a changed file": { paths: ["tracked.txt"], edit: async f => {
    await f.put({ "tracked.txt": "mine\n" });
    await f.git("add", "tracked.txt");
  } },
  "edited an added ignored file": { paths: ["cache/kept.txt"], edit: f => f.put({ "cache/kept.txt": "mine\n" }) },
  "wrote a deleted file again": { paths: ["removed.txt"], edit: f => f.put({ "removed.txt": "mine\n" }) },
  "deleted a renamed file": { paths: ["new name.txt"], edit: f => rm(join(f.root, "new name.txt")) },
  "edited two files": { paths: ["script.sh", "swap/inner.txt"], edit: f => f.put({ "script.sh": "mine\n", "swap/inner.txt": "mine\n" }) },
};

for (const [change, { paths, edit }] of Object.entries(edits)) {
  mergeTest(`killed after Git updated the checkout, then the person ${change}: recovery leaves it alone and names it`, async f => {
    await unrelatedChanges(f.root);
    const before = await f.checkout();
    const ready = await (await f.start(killAt.prepared)).mergeUntilKilled();
    await edit(f);
    const edited = await f.checkout();

    const server = await f.start();
    const refused = await server.task();
    expect(refused).toMatchObject({ state: "ready", candidateSha: ready.candidateSha, landRefusal: { kind: "recovery_needed", paths, more: 0 } });
    expect(refused.landRefusal!.reason).toContain(paths[0]);
    expect(await f.checkout()).toEqual(edited);
    // Nothing is overwritten by clicking Merge without looking, either.
    expect(await server.merged(refused)).toMatchObject({ state: "ready", landRefusal: { kind: "recovery_needed", paths } });
    expect(await f.checkout()).toEqual(edited);

    // The message covers only the person's files. The next Merge puts the others back itself.
    const { reason } = (await server.task()).landRefusal!;
    const command = /run "git (.+?)"/.exec(reason)?.[1];
    if (command) expect(await Bun.spawn(["sh", "-c", `git -C "$0" ${command}`, f.root], { stderr: "inherit" }).exited).toBe(0);
    else for (const path of paths) await rm(join(f.root, path));
    for (const path of paths) expect((await f.checkout()).files[path]).toBe(before.files[path]);
    await merges(f, server, await server.task());
  });
}

for (const next of ["commits the files", "puts them back"] as const) mergeTest(`killed after Git updated the checkout, then the person moved the branch: recovery leaves the files alone until the person ${next}`, async f => {
  await (await f.start(killAt.prepared)).mergeUntilKilled();
  await f.git("update-ref", "HEAD", await f.git(...person, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Elsewhere"));
  const before = await f.checkout();
  const server = await f.start();
  const refused = await server.task();
  expect(refused).toMatchObject({ state: "ready", landRefusal: { kind: "recovery_needed" } });
  expect(refused.landRefusal!.reason).toContain("branch has moved");
  expect([...refused.landRefusal!.paths!].sort()).toEqual([...affected].sort());
  expect(await f.checkout()).toEqual(before);

  // Clicking Merge again changes nothing until the leftovers are committed or put back.
  expect(await server.merged(refused)).toMatchObject({ state: "ready", landRefusal: { kind: "recovery_needed" } });
  expect(await f.checkout()).toEqual(before);
  if (next === "commits the files") await f.git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Keep them");
  else {
    // Too many files for one command, so the message names the command and the files.
    expect(refused.landRefusal!.reason).toContain('run "git restore --staged --worktree" on ');
    await f.git("restore", "--staged", "--worktree", ...affected.filter(path => path !== "swap/inner.txt"));
    expect(await f.status(...affected)).toBe("");
  }
  await server.merge(refused);
  const rebuilt = await server.ready(item => item.candidateSha !== refused.candidateSha);
  expect(rebuilt.landRefusal).toBeUndefined();
  await merges(f, server, rebuilt);
});

mergeTest("killed after Git updated the checkout, then the person switched branches: recovery names the branch and finishes there", async f => {
  await (await f.start(killAt.prepared)).mergeUntilKilled();
  await f.git("switch", "--quiet", "-c", "topic");
  const before = await f.checkout();
  const server = await f.start();
  const refused = await server.task();
  expect(refused).toMatchObject({ state: "ready", landRefusal: { kind: "recovery_needed", currentBranch: "topic", expectedBranch: "main" } });
  expect(refused.landRefusal!.reason).toContain("Switch to main");
  expect(await f.checkout()).toEqual(before);
  await f.git("switch", "--quiet", "main");
  await merges(f, server, refused);
});

mergeTest("killed again during recovery: the next start finishes it", async f => {
  await unrelatedChanges(f.root);
  const before = await f.checkout();
  await (await f.start(killAt.prepared)).mergeUntilKilled();
  // This start dies right after it has put the checkout back.
  await expect(f.start(killAt.prepared).then(server => server.task())).rejects.toThrow();

  const server = await f.start();
  await server.task();
  expect(await f.checkout()).toEqual(before);
  const ready = await server.ready();
  expect(await server.refusals()).toEqual([]);
  await merges(f, server, ready);
});

test("the command in a recovery refusal is safe to paste and restores only the named files", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-review-")));
  try {
    const odd = "it's $(touch ran) *.txt";
    await gitLine(root, "init", "--quiet", "--template=", "--initial-branch=main");
    await put(root, { [odd]: "original\n", "it's $(touch ran) other.txt": "original\n" });
    await gitLine(root, "add", "-A");
    await gitLine(root, ...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
    await put(root, { [odd]: "changed\n", "it's $(touch ran) other.txt": "mine\n" });
    const { message, details } = reviewPaths({ id: "task", targetBranch: "main", targetSha: "", candidateSha: "" }, "Changed.", [odd, "new.txt"], [odd]);
    expect(details).toEqual({ kind: "recovery_needed", paths: [odd, "new.txt"], more: 0, hasTracked: true });
    expect(message).toEndWith(", move new.txt out of the checkout, then click Merge again.");
    const command = /run "(git .+)", move/.exec(message)![1];
    expect(await Bun.spawn(["sh", "-c", command], { cwd: root, stderr: "inherit" }).exited).toBe(0);
    expect(await readFile(join(root, odd), "utf8")).toBe("original\n");
    expect(await readFile(join(root, "it's $(touch ran) other.txt"), "utf8")).toBe("mine\n");
    expect((await readdir(root)).sort()).toEqual([".git", odd, "it's $(touch ran) other.txt"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
