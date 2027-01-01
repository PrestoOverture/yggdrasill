import { expect, test } from "bun:test";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardSceneSchema, projectSchema } from "@ygg/protocol";
import { gitLine } from "../src/board/git.js";
import { updateBoard } from "../src/board/write.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const serverFixture = fileURLToPath(new URL("./fixtures/publish-server.ts", import.meta.url));
const boardFile = ".yggdrasill/board.json";
const localBoard = "refs/yggdrasill/board/main";
const testTimeout = 30_000;
const person = ["-c", "user.name=Person", "-c", "user.email=person@example.test"];

// Each script runs in a `git` that the server finds first on its PATH. $PPID is the server.
const killAt = {
  recorded: `case " $* " in *" update-index -q --refresh "*) kill -9 $PPID; exit 1 ;; esac`,
  prepared: `case " $* " in *" read-tree -m -u "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
  moved: `case " $* " in *" update-ref --stdin -m Publish Board edits "*) "$git" "$@"; kill -9 $PPID; exit 1 ;; esac`,
};

async function until<T>(name: string, read: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(10);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

const exists = (path: string) => access(path).then(() => true, () => false);

async function fixture({ tracked = true } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-publish-")));
  const root = join(dir, "project");
  const dataDir = join(dir, "data");
  const file = join(root, boardFile);
  const git = (...args: string[]) => gitLine(root, ...args);
  await Promise.all([mkdir(join(root, ".yggdrasill"), { recursive: true }), mkdir(dataDir), mkdir(join(dir, "home"))]);
  await git("init", "--quiet", "--template=", "--initial-branch=main");
  if (tracked) {
    await writeFile(file, JSON.stringify({ version: 1, rev: 1, branches: [{ id: "main", name: "Main" }], features: [
      { id: "one", title: "One", branchId: "main", place: 0, paths: ["tracked.txt"], behaviours: [], samples: [] },
      { id: "two", title: "Two", branchId: "main", place: 1, paths: ["tracked.txt"], behaviours: [], samples: [] },
    ] }));
  }
  await writeFile(join(root, "tracked.txt"), "original\n");
  await writeFile(join(root, "staged.txt"), "original\n");
  await git("add", "-A");
  await git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Initial project");
  const head = await git("rev-parse", "HEAD");
  const running = new Set<Bun.Subprocess>();

  async function start(gitScript?: string) {
    let path = process.env.PATH ?? "";
    if (gitScript) {
      const bin = join(dir, `git-${crypto.randomUUID()}`);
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
      const response = await fetch(`${origin}/api${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, Origin: origin, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      return { status: response.status, body: await response.json() };
    }
    const { id } = projectSchema.parse((await request("POST", "/projects", { path: root })).body);
    const base = `/projects/${id}`;
    const server = {
      request: (method: string, path: string, body?: unknown) => request(method, base + path, body),
      async kill() {
        child.kill("SIGKILL");
        await child.exited;
        running.delete(child);
      },
      /** Merge and every other Task request wait for this too. */
      async recovered() {
        expect((await request("GET", `${base}/tasks`)).status).toBe(200);
      },
      async hud() {
        return boardSceneSchema.parse((await request("GET", `${base}/board/scene`)).body).hud;
      },
      async publish() {
        const intent = (await server.hud()).boardSyncIntents?.find(({ code }) => code === "commit_board");
        if (!intent) throw new Error("Nothing to publish");
        return request("POST", `${base}/board/commit`, intent.params);
      },
      /** The request never gets an answer, because the process is gone. */
      async publishUntilKilled() {
        await expect(server.publish()).rejects.toThrow();
        expect(await child.exited).not.toBe(0);
        expect(child.signalCode).toBe("SIGKILL");
        running.delete(child);
      },
    };
    return server;
  }

  return {
    dir, root, file, head, git, start,
    edit: async (trunk: string) => {
      const rev = await git("cat-file", "blob", `${localBoard}:${boardFile}`).then(source => JSON.parse(source).rev, () => tracked ? 1 : 0);
      expect((await updateBoard(root, rev, board => { board.trunk = trunk; })).conflict).toBeFalse();
    },
    publications: () => git("log", "--format=%s", "main").then(log => log.split("\n").filter(title => title === "Publish Board edits").length),
    async close() {
      for (const child of running) child.kill("SIGKILL");
      await Promise.all([...running].map(child => child.exited));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

function publicationTest(name: string, run: (f: Fixture) => Promise<void>, options?: Parameters<typeof fixture>[0]) {
  test(name, async () => {
    const f = await fixture(options);
    try {
      await run(f);
    } finally {
      await f.close();
    }
  }, testTimeout);
}

/** Changes the person has in the same checkout, which neither publishing nor recovery may touch. */
async function unrelatedChanges(f: Fixture) {
  await writeFile(join(f.root, "staged.txt"), "my staged change\n");
  await f.git("add", "staged.txt");
  await writeFile(join(f.root, "tracked.txt"), "my unstaged change\n");
  await writeFile(join(f.root, "notes.txt"), "my untracked file\n");
  return "M  staged.txt\n M tracked.txt\n?? notes.txt";
}

async function publishes(f: Fixture, server: Awaited<ReturnType<Fixture["start"]>>, trunk: string) {
  expect(await server.publish()).toMatchObject({ status: 200, body: { state: "in_sync" } });
  expect(JSON.parse(await readFile(f.file, "utf8"))).toMatchObject({ trunk });
  expect(await f.git("diff", "--name-only", "HEAD^", "HEAD")).toBe(boardFile);
  expect(await f.git("status", "--porcelain", "--", boardFile)).toBe("");
}

for (const tracked of [true, false]) {
  publicationTest(`killed with the checkout prepared: restart puts back a ${tracked ? "tracked" : "missing"} Board file and keeps the edits pending`, async f => {
    await f.edit("Pending");
    const before = tracked ? await readFile(f.file) : undefined;
    const status = await unrelatedChanges(f);
    await (await f.start(killAt.prepared)).publishUntilKilled();
    // Git finished the checkout update and dropped the branch update.
    expect(await f.git("status", "--porcelain", "--", boardFile)).toBe(`${tracked ? "M" : "A"}  ${boardFile}`);
    expect(await f.git("rev-parse", "HEAD")).toBe(f.head);

    const server = await f.start();
    await server.recovered();
    expect(await f.git("status", "--porcelain")).toBe(status);
    if (before) expect(await readFile(f.file)).toEqual(before);
    else expect(await exists(f.file)).toBeFalse();
    expect(await f.git("rev-parse", "HEAD")).toBe(f.head);
    expect((await server.hud()).boardSync).toMatchObject({ state: "pending", pendingRevs: 1 });
    await publishes(f, server, "Pending");
    expect(await f.publications()).toBe(1);
    expect(await f.git("status", "--porcelain")).toBe(status);
  }, { tracked });
}

for (const later of ["nothing else", "a commit on top", "a soft reset"] as const) {
  publicationTest(`killed after the branch moved, then ${later}: restart counts one publication`, async f => {
    await f.edit("Published");
    const status = await unrelatedChanges(f);
    await (await f.start(killAt.moved)).publishUntilKilled();
    expect(await f.git("rev-parse", "HEAD^")).toBe(f.head);
    expect(await f.git("status", "--porcelain")).toBe(status);
    if (later === "a commit on top") await f.git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "My change");
    if (later === "a soft reset") await f.git("reset", "--quiet", "--soft", "HEAD^");
    const [head, index] = [await f.git("rev-parse", "HEAD"), await f.git("write-tree")];

    const server = await f.start();
    await server.recovered();
    expect(await f.git("rev-parse", "HEAD")).toBe(head);
    expect(await f.git("write-tree")).toBe(index);
    expect(JSON.parse(await readFile(f.file, "utf8"))).toMatchObject({ trunk: "Published" });
    if (later === "a soft reset") return;
    expect((await server.hud()).boardSync?.state).toBe("in_sync");
    expect(await f.publications()).toBe(1);
    await f.edit("Next");
    await publishes(f, server, "Next");
    expect(await f.publications()).toBe(2);
  });
}

publicationTest("killed before the checkout changed: restart changes nothing and publishing works", async f => {
  await f.edit("Pending");
  const status = await unrelatedChanges(f);
  await (await f.start(killAt.recorded)).publishUntilKilled();
  const before = await readFile(f.file);
  expect(await f.git("status", "--porcelain")).toBe(status);

  const server = await f.start();
  await server.recovered();
  expect(await f.git("status", "--porcelain")).toBe(status);
  expect(await readFile(f.file)).toEqual(before);
  expect(await f.git("rev-parse", "HEAD")).toBe(f.head);
  expect((await server.hud()).boardSync).toMatchObject({ state: "pending", pendingRevs: 1 });
  await publishes(f, server, "Pending");
});

for (const change of ["the person edited the Board file", "the person staged an edit", "the branch moved", "the person switched branches"] as const) {
  publicationTest(`killed with the checkout prepared, then ${change}: recovery leaves it alone and says what to do`, async f => {
    await f.edit("Pending");
    await (await f.start(killAt.prepared)).publishUntilKilled();
    if (change === "the branch moved") {
      await f.git("update-ref", "HEAD", await f.git(...person, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Elsewhere"));
    } else if (change === "the person switched branches") {
      await f.git("switch", "--quiet", "-c", "topic");
      await updateBoard(f.root, 1, board => { board.trunk = "Topic"; });
    } else {
      await writeFile(f.file, "my own Board text");
      if (change === "the person staged an edit") await f.git("add", "--", boardFile);
    }
    const state = async () => [await readFile(f.file, "utf8"), await f.git("ls-files", "-s"), await f.git("rev-parse", "HEAD")];
    const before = await state();

    const server = await f.start();
    await server.recovered();
    expect(await state()).toEqual(before);
    const refused = await server.publish();
    expect(refused).toMatchObject({ status: 409, body: { kind: "recovery_needed", paths: [boardFile] } });
    expect(refused.body.error).toContain("did not finish");
    expect(refused.body.error).toContain(boardFile);
    expect(await state()).toEqual(before);

    // Following the instruction clears the way.
    if (change === "the person switched branches") {
      expect(refused.body.error).toContain("Switch to main");
    } else {
      const command = /"git (restore [^"]+)"/.exec(refused.body.error)?.[1];
      expect(command).toBe(`restore --staged --worktree ${boardFile}`);
    }
    await f.git("restore", "--staged", "--worktree", boardFile);
    await publishes(f, server, change === "the person switched branches" ? "Topic" : "Pending");
  });
}

/** Git runs this filter while it holds the index lock, with the old Board file already removed. */
async function slowCheckout(f: Fixture) {
  const smudging = join(f.dir, "smudging");
  await writeFile(join(f.root, ".gitattributes"), "board.json filter=slow\n");
  await f.git("add", ".gitattributes");
  await f.git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", "Filter the Board");
  await f.git("config", "filter.slow.clean", "cat");
  await f.git("config", "filter.slow.smudge", `echo $PPID > '${smudging}'; sleep 1; cat`);
  return () => until("Git to write the Board file", async () =>
    Number(await readFile(smudging, "utf8").catch(() => "")) || undefined);
}

publicationTest("killed while Git still updates the checkout: restart waits for that Git command, then puts the file back", async f => {
  await f.edit("Pending");
  const writing = await slowCheckout(f);
  const first = await f.start();
  const publishing = first.publish().catch(() => "killed");
  await writing();
  await first.kill();
  expect(await publishing).toBe("killed");

  const server = await f.start();
  await server.recovered();
  expect(await f.git("status", "--porcelain")).toBe("");
  expect((await server.hud()).boardSync).toMatchObject({ state: "pending" });
  await publishes(f, server, "Pending");
});

publicationTest("killed while Git still moves the branch: the publication counts once", async f => {
  await f.edit("Published");
  // The commit instruction has left the server, and Git acts on it a second later.
  await (await f.start(`case " $* " in *" update-ref --stdin -m Publish Board edits "*)
    while read -r line; do
      if [ "$line" = commit ]; then kill -9 $PPID; sleep 1; fi
      echo "$line"
    done | "$git" "$@"
    exit 1 ;;
  esac`)).publishUntilKilled();
  const server = await f.start();
  await server.recovered();
  await until("Git to move the branch", async () => await f.git("rev-parse", "HEAD") !== f.head || undefined);
  expect((await server.hud()).boardSync?.state).toBe("in_sync");
  expect(await f.git("status", "--porcelain")).toBe("");
  expect(await f.publications()).toBe(1);
  await f.edit("Next");
  await publishes(f, server, "Next");
  expect(await f.publications()).toBe(2);
});

publicationTest("killed together with Git half-way through the checkout: recovery names the lock, then the Board file", async f => {
  await f.edit("Pending");
  const writing = await slowCheckout(f);
  const first = await f.start();
  const publishing = first.publish().catch(() => "killed");
  const gitPid = await writing();
  await first.kill();
  process.kill(gitPid, "SIGKILL");
  await publishing;
  const lock = join(f.root, ".git/index.lock");
  expect(await exists(lock)).toBeTrue();
  expect(await exists(f.file)).toBeFalse();

  const server = await f.start();
  await server.recovered();
  expect(await exists(f.file)).toBeFalse();
  const locked = await server.publish();
  expect(locked).toMatchObject({ status: 409, body: { kind: "other" } });
  expect(locked.body.error).toContain("index.lock");
  await rm(lock);
  const refused = await server.publish();
  expect(refused).toMatchObject({ status: 409, body: { kind: "recovery_needed", paths: [boardFile] } });
  await f.git("restore", "--staged", "--worktree", boardFile);
  await publishes(f, server, "Pending");
});

publicationTest("killed together with Git after the checkout is prepared: recovery names the locks, then puts the file back", async f => {
  await f.edit("Pending");
  const first = await f.start(`case " $* " in
    *" update-ref --stdin -m Publish Board edits "*) echo $$ > "$fixture/update-ref" ;;
    *" read-tree -m -u "*) "$git" "$@"; kill -9 $(cat "$fixture/update-ref") $PPID; exit 1 ;;
  esac`);
  await first.publishUntilKilled();
  const locks = ["HEAD.lock", "refs/heads/main.lock", `${localBoard}.lock`].map(name => join(f.root, ".git", name));
  expect(await Promise.all(locks.map(exists))).toEqual([true, true, true]);
  const staged = `M  ${boardFile}`;
  expect(await f.git("status", "--porcelain")).toBe(staged);

  const server = await f.start();
  await server.recovered();
  const refused = await server.publish();
  expect(refused).toMatchObject({ status: 409, body: { kind: "other" } });
  expect(refused.body.error).toContain(".lock files");
  expect(await f.git("status", "--porcelain")).toBe(staged);
  await Promise.all(locks.map(lock => rm(lock)));
  await publishes(f, server, "Pending");
  expect(await f.publications()).toBe(1);
});

publicationTest("killed again during recovery: the next start finishes it", async f => {
  await f.edit("Pending");
  const before = await readFile(f.file);
  await (await f.start(killAt.prepared)).publishUntilKilled();
  // This start dies right after it has put the checkout back.
  await expect(f.start(killAt.prepared).then(server => server.recovered())).rejects.toThrow();

  const server = await f.start();
  await server.recovered();
  expect(await f.git("status", "--porcelain")).toBe("");
  expect(await readFile(f.file)).toEqual(before);
  await publishes(f, server, "Pending");
});

publicationTest("a Board edit sent right after the restart waits for recovery", async f => {
  await f.edit("Pending");
  await (await f.start(killAt.prepared)).publishUntilKilled();
  const log = join(f.dir, "order");
  const server = await f.start(`case " $* " in
    *" read-tree -m -u "*) sleep 1; "$git" "$@"; status=$?; echo restored >> "$fixture/order"; exit $status ;;
    *" update-ref --stdin -m Save local Board "*) echo saved >> "$fixture/order" ;;
  esac`);
  const moved = await server.request("POST", "/board/features/one/move", { expectedRev: 2, branchId: "main", place: 1 });
  expect(moved.status).toBe(200);
  expect(await readFile(log, "utf8")).toBe("restored\nsaved\n");
  expect(await f.git("status", "--porcelain")).toBe("");
});
