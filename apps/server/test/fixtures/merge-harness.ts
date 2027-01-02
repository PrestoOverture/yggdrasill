import { test } from "bun:test";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  eventEnvelopeSchema, projectConversationResponseSchema, workItemDetailResponseSchema, workItemListResponseSchema, workItemSchema,
  type ConversationCard, type WorkItem, type WorkItemMessage,
} from "@ygg/protocol";
import { gitLine } from "../../src/board/git.js";
import { createTaskWorktree } from "../../src/orchestration/worktrees.js";
import { openStore } from "../../src/store/index.js";
import type { TaskRecord } from "../../src/store/m8.js";
import { testAgentEnvironment } from "./server-env.js";
import { checkoutPath } from "./temp-root.js";

const serverFixture = fileURLToPath(new URL("./publish-server.ts", import.meta.url));
const agentFixture = fileURLToPath(new URL("./fake-acp-agent.ts", import.meta.url));
const person = ["-c", "user.name=Person", "-c", "user.email=person@example.test"];
const skipReason = process.env.YGG_CONFINED === "1" ? "sandbox-exec cannot be nested under YGG_CONFINED=1" :
  process.platform !== "darwin" ? "requires macOS sandbox-exec" : undefined;

export const exists = (path: string) => access(path).then(() => true, () => false);

export async function until<T>(name: string, read: () => Promise<T | undefined>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await Bun.sleep(20);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${name}`);
}

export async function put(root: string, files: Record<string, string | null>) {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) await rm(join(root, file));
    else {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), text);
    }
  }
}

/** A report with this many passing and skipped cases, as the Board's test command writes it. */
const report = (skipped: number) =>
  `<testsuites><testsuite><testcase name="works"/>${"<testcase name=\"later\"><skipped/></testcase>".repeat(skipped)}</testsuite></testsuites>`;

/** A server in its own process that a test can kill at any Git command, with several Tasks on one real repository. */
async function harness(files: Record<string, string>) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-click-")));
  const [root, dataDir, home] = ["project", "data", "home"].map(name => join(dir, name));
  const hold = join(dir, "hold-checks");
  const reportFile = join(dir, "report.xml");
  const workerScript = join(dir, "worker.sh");
  const git = (...args: string[]) => gitLine(root, ...args);
  await Promise.all([mkdir(root), mkdir(dataDir), mkdir(join(home, ".npm", "_logs"), { recursive: true })]);
  await git("init", "--quiet", "--template=", "--initial-branch=main");
  const board = (rev: number) => JSON.stringify({
    version: 1, rev, branches: [{ id: "main", name: "Main" }], features: [], relations: [],
    // Two Tasks that each pass can fail together: "breaks.txt" and "two.txt" don't go with one another.
    testCommand: `while test -f '${hold}' && test -e "$(cat '${hold}')"; do sleep 0.03; done; cat '${reportFile}' > "$YGG_JUNIT_PATH"; ` +
      "test ! -f breaks.txt || test ! -f two.txt",
  });
  await put(root, { ".gitignore": "node_modules/\n*.log\n", ".yggdrasill/board.json": board(1), "readme.md": "Intro\n", ...files });
  await writeFile(reportFile, report(0));
  await writeFile(workerScript, "exit 1\n");
  await writeFile(join(dataDir, "agents.json"), JSON.stringify([{
    id: "codex", name: "Worker", command: process.execPath,
    args: [agentFixture, "--m8-role=worker", "--config-modes", "--codex-modes", "--models"],
    env: { FAKE_M8_CHECKOUT: root, FAKE_WORKER_SCRIPT: workerScript, TEST_DIR: dir },
  }]));
  async function commit(changes: Record<string, string | null>, message = "Change main") {
    await put(root, changes);
    await git("add", "-A");
    await git(...person, "commit", "--quiet", "--no-gpg-sign", "-m", message);
    return git("rev-parse", "HEAD");
  }
  await commit({}, "Initial project");

  function withStore<T>(use: (store: ReturnType<typeof openStore>) => T) {
    const store = openStore(join(dataDir, "ygg.db"));
    try { return use(store); } finally { store.close(); }
  }
  const project = withStore(store => {
    const { project } = store.addProject(root, join(root, ".git"));
    store.m8.saveProject(store.m8.project(project.id));
    return project;
  });
  let count = 0;

  function save(title: string, item: Partial<WorkItem>, record: Partial<TaskRecord> = {}) {
    const id = item.id ?? randomUUID();
    const at = new Date().toISOString();
    withStore(store => store.m8.tasks.set(project.id, id, {
      chainId: randomUUID(), ...record,
      item: workItemSchema.parse({
        id, projectId: project.id, number: ++count, title, brief: title, profileId: "default:codex", branch: `ygg/${id}`,
        targetBranch: "main", featureIds: [], dependsOn: [], overlappingWorkItemIds: [], createdAt: at, updatedAt: at, state: "queued", ...item,
      }),
    }));
    return id;
  }

  /** A Task checkout where versions before the present one made it, inside the Git directory. */
  async function earlierCheckout(id: string, baseSha: string) {
    const path = join(root, ".git", "yggdrasill", "worktrees", id);
    await git("worktree", "add", "--quiet", "-b", `ygg/${id}`, path, baseSha);
    await git("config", "--local", `branch.ygg/${id}.ygg-base`, baseSha);
    return path;
  }

  /** A Task the coordinator has approved. The first start builds its candidate without any agent. */
  async function finished(title: string, changes: Record<string, string | null>, record: Partial<TaskRecord> = {},
    earlier = false) {
    const id = randomUUID();
    const baseSha = await git("rev-parse", "HEAD");
    const worker = earlier ? { path: await earlierCheckout(id, baseSha) } : await createTaskWorktree(root, id, baseSha);
    await put(worker.path, changes);
    await gitLine(worker.path, "add", "-A");
    await gitLine(worker.path, ...person, "commit", "--quiet", "--no-gpg-sign", "-m", title);
    const tipSha = await gitLine(worker.path, "rev-parse", "HEAD");
    save(title, { id, state: "working", worktreeId: id, baseSha, tipSha }, {
      started: true, workerFinished: true, approval: { tipSha, summary: "Does what the brief asks" }, ...record,
    });
    return worker.path;
  }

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
      env: { ...testAgentEnvironment, PATH: path, TMPDIR: process.env.TMPDIR, HOME: home, YGG_NO_FOLDER_PICKER: "1",
        YGG_WORKER_ADAPTER_DIR: process.env.YGG_WORKER_ADAPTER_DIR, YGG_WORKTREE_DIR: process.env.YGG_WORKTREE_DIR },
      stdin: "ignore", stdout: "pipe", stderr: "ignore",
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
    const base = `/projects/${project.id}`;
    async function done(method: string, path: string, status: number, body?: unknown) {
      const response = await request(method, path, body);
      if (response.status !== status) throw new Error(`${method} ${path} returned ${response.status}: ${JSON.stringify(response.body)}`);
      return response.body;
    }
    const server = {
      async task(number: number) {
        const { workItems } = workItemListResponseSchema.parse(await done("GET", `${base}/tasks`, 200));
        return workItems.find(item => item.number === number)!;
      },
      when: (number: number, name: string, match: (item: WorkItem) => boolean) => until(`#${number} ${name}`, async () => {
        const item = await server.task(number);
        return match(item) ? item : undefined;
      }).catch(async error => {
        const { state, detail, mergeFallback, landRefusal } = await server.task(number);
        throw new Error(`${error.message}: ${JSON.stringify({ state, detail, mergeFallback, landRefusal })}`);
      }),
      state: (number: number, state: WorkItem["state"]) => server.when(number, state, item => item.state === state),
      detail: async (number: number) =>
        workItemDetailResponseSchema.parse(await done("GET", `${base}/tasks/${(await server.task(number)).id}`, 200)),
      async cards<K extends ConversationCard["kind"]>(kind: K) {
        const { entries } = projectConversationResponseSchema.parse(await done("GET", `${base}/conversation`, 200));
        return entries.flatMap(entry => entry.kind === "card" && entry.card.kind === kind ? [entry.card as Extract<ConversationCard, { kind: K }>] : []);
      },
      async events(number: number) {
        const { sessionId } = await server.task(number);
        return eventEnvelopeSchema.array().parse(await done("GET", `/sessions/${sessionId}/events`, 200)).map(({ event }) => event);
      },
      /** What the worker was told, turn by turn. */
      prompts: async (number: number) =>
        (await server.events(number)).flatMap(event => event.kind === "user_message" ? [event.text] : []),
      /** Everything the worker's scripts printed. */
      output: async (number: number) =>
        (await server.events(number)).flatMap(event => event.kind === "agent_message" ? [event.text] : []).join(""),
      /** One click on Merge for the candidate the person sees. */
      async click(number: number, confirm: { confirmPartialChecks?: true } = {}) {
        const { id, candidateSha } = await server.task(number);
        return workItemSchema.parse(await done("POST", `${base}/tasks/${id}/land`, 202, { candidateSha, ...confirm }));
      },
      async host(number: number) {
        const { id, candidateSha } = await server.task(number);
        return request("POST", `${base}/tasks/${id}/host-check`, { candidateSha });
      },
      editMessage: async (number: number, body: unknown) =>
        request("POST", `${base}/tasks/${(await server.task(number)).id}/commit-message`, body),
      cancel: async (number: number) =>
        workItemSchema.parse(await done("POST", `${base}/tasks/${(await server.task(number)).id}/cancel`, 200)),
      takeBack: async (number: number) => request("POST", `${base}/tasks/${(await server.task(number)).id}/land/take-back`),
      retest: async (number: number) => {
        const { id, candidateSha } = await server.task(number);
        return done("POST", `${base}/tasks/${id}/rebase-retest`, 202, { candidateSha });
      },
      message: async (number: number, text: string) =>
        await done("POST", `${base}/tasks/${(await server.task(number)).id}/message`, 202, { text }) as WorkItemMessage,
      async killed() {
        await child.exited;
        running.delete(child);
        if (child.signalCode !== "SIGKILL") throw new Error(`The server ended with ${child.signalCode ?? child.exitCode}`);
      },
      async kill() {
        child.kill("SIGKILL");
        await server.killed();
      },
    };
    return server;
  }

  return {
    dir, root, git, commit, finished, earlierCheckout, start, board,
    put: (files: Record<string, string | null>) => put(root, files),
    queued: (title: string, brief: string, item: Partial<WorkItem> = {}) => save(title, { ...item, brief } as Partial<WorkItem>),
    worktree: (id: string) => checkoutPath(root, id),
    /** The worker runs this script for each turn. The prompt is in $PROMPT. */
    worker: (script: string) => writeFile(workerScript, `set -eu
await() { i=0; while ! test -f "$TEST_DIR/$1" && test $i -lt 600; do i=$((i+1)); sleep 0.03; done; }
${script}
`),
    /** Lets a worker script go on that calls \`await <name>\`. */
    signal: (name: string) => writeFile(join(dir, name), ""),
    /** Holds the checks of every candidate that contains this file. */
    holdChecks: (file = "readme.md") => writeFile(hold, file),
    releaseChecks: () => rm(hold, { force: true }),
    skipCases: (skipped: number) => writeFile(reportFile, report(skipped)),
    /**
     * Skips one case only in a checkout where the shell condition holds, so that a target without it runs that case and the
     * skip is new. `skipCases` skips in every checkout, which the target's run then has too.
     */
    skipOnlyWhere: (condition: string) => commit({ ".yggdrasill/board.json": JSON.stringify({ ...JSON.parse(board(2)),
      testCommand: `if ${condition}; then result='<skipped/>'; else result=; fi; ` +
        `printf '<testsuite><testcase name="works"/><testcase name="later">%s</testcase></testsuite>' "$result" > "$YGG_JUNIT_PATH"` }) }),
    log: async (ref = "main") => (await git("log", "--first-parent", "--format=%s", ref)).split("\n"),
    record: (number: number) => withStore(store => store.m8.tasks.list(project.id).find(record => record.item.number === number)!),
    /** Rewrites a saved Task while no server runs. */
    edit: (number: number, change: (record: TaskRecord) => void) => withStore(store => {
      const record = store.m8.tasks.list(project.id).find(record => record.item.number === number)!;
      change(record);
      store.m8.tasks.set(project.id, record.item.id, record);
    }),
    async close() {
      for (const child of running) child.kill("SIGKILL");
      await Promise.all([...running].map(child => child.exited));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export type MergeHarness = Awaited<ReturnType<typeof harness>>;
export type MergeServer = Awaited<ReturnType<MergeHarness["start"]>>;

export function mergeTest(name: string, run: (h: MergeHarness) => Promise<void>, files: Record<string, string> = {}) {
  const body = async () => {
    const h = await harness(files);
    try {
      await run(h);
    } finally {
      await h.close();
    }
  };
  if (skipReason) test.skip(`${name} (${skipReason})`, body);
  else test(name, body, 60_000);
}

export const readText = (path: string) => readFile(path, "utf8");
