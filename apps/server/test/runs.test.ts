import { expect, test } from "bun:test";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runSchema, serverMessageSchema, type CreateRunRequest, type Preset, type Run } from "@ygg/protocol";
import { git, gitLine } from "../src/board/git.js";
import { startServer } from "../src/index.js";
import { createSnapshotWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

isolateServerTemp();

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const profile = (name: string) => `default:${name}`;
const participant = { role: "participant", profileId: profile("plain"), access: "rw", isolation: "none" } as const;
const leads = {
  id: "lead-workers", name: "Lead and workers", topology: "lead_workers", maxConcurrentWorkers: 2,
  roles: [
    { ...participant, role: "lead", profileId: profile("lead") },
    { ...participant, role: "worker", profileId: profile("worker"), isolation: "worktree" },
  ],
} satisfies Preset;

async function until<T>(description: string, read: () => T | undefined): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const result = read();
    if (result !== undefined) return result;
    await Bun.sleep(10);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function harness(leadArgs: string[] = []) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-engine-")));
  const path = join(dir, "project");
  await mkdir(path);
  await git(path, "init", "--template=");
  await writeFile(join(path, "tracked.txt"), "original\n");
  await git(path, "add", "tracked.txt");
  await git(path, "config", "user.name", "Test");
  await git(path, "config", "user.email", "test@example.test");
  await git(path, "config", "commit.gpgsign", "false");
  await git(path, "commit", "-m", "initial");

  const agents = [
    ["plain"], ["no-mcp", "--no-mcp"],
    ["lead", "--run-role=lead", ...leadArgs],
    ["worker", "--run-role=worker"], ["other-worker", "--run-role=worker"],
    ...["alpha", "beta", "synthesizer"].map(role => [role, `--run-role=${role}`]),
  ];
  await writeFile(join(dir, "agents.json"), JSON.stringify(agents.map(([id, ...args]) => ({
    id, name: id, command: process.execPath, args: [fixture, ...args],
  }))));

  const store = openStore(":memory:");
  store.savePreset(leads);
  const { project } = store.addProject(path);
  const { server, token, hub } = startServer({ store, agentEnvironment: testAgentEnvironment, dataDir: dir, port: 0 });
  const frames: Run[] = [];
  const persisted: (Run | undefined)[] = [];
  hub.websocket.message({
    send(frame) {
      const message = serverMessageSchema.parse(JSON.parse(frame));
      if (message.type !== "run") return;
      frames.push(message.run);
      persisted.push(store.listRuns().find(run => run.id === message.run.id));
    },
    close() { throw new Error("Unexpected WebSocket close"); },
  }, JSON.stringify({ type: "hello" }));

  function api(method: string, path: string, body?: object) {
    return fetch(new URL(`/api${path}`, server.url), {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  return {
    api, frames, persisted, store, project,
    async launch(presetId: string, prompt: string, overrides?: CreateRunRequest["overrides"]): Promise<Run> {
      const response = await api("POST", "/runs", { projectId: project.id, presetId, prompt, overrides });
      expect(response.status).toBe(201);
      return runSchema.parse(await response.json());
    },
    async cancel(id: string): Promise<Run> {
      const response = await api("POST", `/runs/${id}/cancel`);
      expect(response.status).toBe(200);
      return runSchema.parse(await response.json());
    },
    events(id: string) { return store.replayEvents(0, id).map(({ event }) => event); },
    terminal(id: string) { return until("terminal run", () => frames.find(run => run.id === id && run.status !== "running")); },
    async close() {
      try {
        for (const run of store.listRuns().filter(run => run.status === "running")) {
          await api("POST", `/runs/${run.id}/cancel`);
        }
        for (const { id } of store.listSessions()) await api("DELETE", `/sessions/${id}`);
      } finally {
        await server.stop(true);
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

test("solo prompts each participant, applies profile overrides, and publishes every stored run change", async () => {
  const h = await harness();
  try {
    const preset = { id: "solo-multiple", name: "Two participants", topology: "solo", roles: [participant, participant] } as const;
    h.store.savePreset({ ...preset, roles: [...preset.roles] });
    expect((await h.api("POST", "/runs", {
      projectId: h.project.id, presetId: preset.id, prompt: "hello",
      overrides: { roles: [{ index: 2, profileId: profile("no-mcp") }] },
    })).status).toBe(400);
    const initial = await h.launch(preset.id, "hello", { roles: [{ index: 1, profileId: profile("no-mcp") }] });
    const done = await h.terminal(initial.id);
    expect(initial).toMatchObject({ status: "running", sessionIds: [] });
    expect(done.status).toBe("done");
    expect(h.frames.map(run => [run.status, run.sessionIds.length])).toEqual([
      ["running", 0], ["running", 1], ["running", 2], ["done", 2],
    ]);
    expect(h.persisted).toEqual(h.frames);
    expect(await (await h.api("GET", "/runs")).json()).toEqual([done]);
    const sessions = h.store.listSessions();
    expect(sessions.map(session => session.profileId)).toEqual([profile("plain"), profile("no-mcp")]);
    expect(sessions.map(session => session.id)).toEqual(done.sessionIds);
    for (const session of sessions) {
      expect(session).toMatchObject({ runId: done.id, role: "participant", cwd: h.project.path });
      expect(h.events(session.id)).toContainEqual({ kind: "user_message", text: "hello" });
    }
  } finally {
    await h.close();
  }
});

test("roundtable passes the other answer into round two, synthesizes, and removes its read-only snapshots", async () => {
  const h = await harness();
  try {
    h.store.savePreset({
      id: "discussion", name: "Discussion", topology: "roundtable", rounds: 1,
      roles: [
        { ...participant, profileId: profile("alpha") },
        { ...participant, profileId: profile("beta") },
        { ...participant, profileId: profile("synthesizer"), role: "synthesizer" },
      ],
    });
    const original = "How should we approach this?";
    const { id } = await h.launch("discussion", original, { rounds: 2 });
    const waiting = await until("synthesizer's read approval", () =>
      h.store.listSessions().find(session => session.role === "synthesizer" && session.status === "awaiting_approval"));
    const read = h.events(waiting.id).find(event => event.kind === "approval_request");
    expect(read?.toolKind).toBe("read");
    const commit = await gitLine(h.project.path, "rev-parse", "HEAD");
    for (const session of h.store.listSessions()) {
      expect(await gitLine(session.cwd, "rev-parse", "--abbrev-ref", "HEAD")).toBe("HEAD");
      expect(await gitLine(session.cwd, "rev-parse", "HEAD")).toBe(commit);
    }
    expect((await h.api("POST", `/sessions/${waiting.id}/approval`, {
      requestId: read?.requestId, optionId: "allow-current",
    })).status).toBe(204);
    const done = await h.terminal(id);
    expect(done).toMatchObject({ status: "done", result: "Combined synthesis." });
    const messages = await (await h.api("GET", "/runs")).json();
    expect(messages).toEqual([done]);
    const sessions = h.store.listSessions();
    expect(sessions.map(session => session.id)).toEqual(done.sessionIds);
    expect(sessions.map(session => session.role)).toEqual(["participant", "participant", "synthesizer"]);
    expect(new Set(sessions.map(session => session.worktreeId)).size).toBe(3);
    for (const session of sessions) {
      expect(session).toMatchObject({ runId: id, access: "ro", status: "closed", worktreeId: expect.any(String) });
      await expect(lstat(session.cwd)).rejects.toMatchObject({ code: "ENOENT" });
    }
    expect((await git(h.project.path, "worktree", "list", "--porcelain")).match(/^worktree /gm)).toHaveLength(1);

    const [alpha, beta, synth] = sessions.map(session => h.events(session.id));
    const prompts = (events: typeof alpha) => events.flatMap(event => event.kind === "user_message" ? [event.text] : []);
    expect(prompts(alpha)).toEqual([original, expect.stringContaining("beta round-one answer (cancelled)")]);
    expect(prompts(alpha)[1]).not.toContain("alpha round-one answer");
    expect(prompts(beta)).toEqual([original, expect.stringContaining("alpha round-one answer (reject-current)")]);
    expect(prompts(beta)[1]).not.toContain("beta round-one answer");
    expect(prompts(synth)).toHaveLength(1);
    expect(prompts(synth)[0]).toContain("alpha round-two answer");
    expect(prompts(synth)[0]).toContain("beta round-two answer");
    for (const [events, kind, optionId] of [[alpha, "edit", "reject-current"], [beta, "execute", null]] as const) {
      const request = events.find(event => event.kind === "approval_request");
      if (!request) throw new Error(`Expected the ${kind} permission request`);
      expect(request).toMatchObject({ toolKind: kind });
      expect(events).toContainEqual({ kind: "approval_resolved", requestId: request.requestId, optionId });
      expect(events).not.toContainEqual({ kind: "status", status: "awaiting_approval" });
    }
  } finally {
    await h.close();
  }
});

test.each([["HTTP", []], ["stdio", ["--stdio-mcp"]]] as const)(
  "lead delegates over %s MCP, queues beyond the override, and waits for worker results",
  async (_, args) => {
    const h = await harness([...args]);
    try {
      const { id } = await h.launch(leads.id, "delegate two tasks", { maxConcurrentWorkers: 1 });
      const first = await until("first worker approval", () =>
        h.store.listSessions().find(session => session.role === "worker" && session.status === "awaiting_approval"));
      const lead = h.store.listSessions()[0];
      const initial = await until("lead's MCP observations", () =>
        h.events(lead.id).find(event => event.kind === "agent_message" && event.text.includes('"before"')));
      if (initial.kind !== "agent_message") throw new Error("Expected the lead's MCP message");
      const { tools, first: firstDelegate, second: secondDelegate, before } = JSON.parse(initial.text);
      expect(tools).toEqual(expect.arrayContaining(["list_workers", "delegate", "wait_worker"]));
      expect(first).toMatchObject({ runId: id, worktreeId: firstDelegate.workerId, profileId: profile("worker") });
      expect(before.workers).toEqual([
        expect.objectContaining({ workerId: firstDelegate.workerId, status: "running" }),
        { workerId: secondDelegate.workerId, profileId: profile("other-worker"), status: "queued" },
      ]);
      expect(h.store.listSessions().map(session => session.id)).toEqual([lead.id, first.id]);
      const task = "first task\nEdit a tracked file and add a new file.";
      expect(h.events(first.id)).toContainEqual({ kind: "user_message", text: task });

      const approval = h.events(first.id).find(event => event.kind === "approval_request");
      expect((await h.api("POST", `/sessions/${first.id}/approval`, {
        requestId: approval?.requestId, optionId: "allow-current",
      })).status).toBe(204);
      const done = await h.terminal(id);
      expect(done.status).toBe("done");
      const [, , second] = h.store.listSessions();
      expect(done.sessionIds).toEqual([lead.id, first.id, second.id]);
      expect(second).toMatchObject({ runId: id, worktreeId: secondDelegate.workerId, profileId: profile("other-worker") });
      expect(h.events(second.id)).toContainEqual({ kind: "user_message", text: "second task" });
      const firstEnd = h.store.replayEvents(0, first.id).find(({ event }) => event.kind === "turn_end");
      const secondPrompt = h.store.replayEvents(0, second.id).find(({ event }) => event.kind === "user_message");
      expect(secondPrompt!.seq).toBeGreaterThan(firstEnd!.seq);
      expect(await gitLine(first.cwd, "branch", "--show-current")).toBe(`ygg/${first.worktreeId}`);
      expect(await gitLine(second.cwd, "branch", "--show-current")).toBe(`ygg/${second.worktreeId}`);
      expect(await readFile(join(h.project.path, "tracked.txt"), "utf8")).toBe("original\n");
      const base = await gitLine(h.project.path, "rev-parse", "HEAD");
      const branch = `ygg/${first.worktreeId}`;
      expect(await gitLine(first.cwd, "rev-list", "--count", `${base}..${branch}`)).toBe("1");
      const subject = `ygg worker ${first.worktreeId}: first task`;
      expect(await gitLine(first.cwd, "log", "-1", "--format=%s", branch)).toBe(subject);
      expect(await gitLine(first.cwd, "log", "-1", "--format=%an <%ae> / %cn <%ce>", branch))
        .toBe("Test <test@example.test> / Test <test@example.test>");
      expect(await git(first.cwd, "show", `${branch}:tracked.txt`)).toBe("worker edit\n");
      expect(await git(first.cwd, "show", `${branch}:new.txt`)).toBe("worker addition\n");
      expect(await git(first.cwd, "status", "--porcelain")).toBe("");
      expect(await gitLine(second.cwd, "rev-parse", "HEAD")).toBe(base);

      const reply = h.events(lead.id).find(event => event.kind === "agent_message" && event.text.includes('"waits"'));
      if (reply?.kind !== "agent_message") throw new Error("Expected worker results from the lead");
      const { waits, after } = JSON.parse(reply.text);
      expect(waits).toEqual([
        {
          status: "done",
          finalMessage: `Worker reply: ${task}`,
          diffStat: (await gitLine(first.cwd, "diff", "--shortstat", `${base}..${branch}`, "--")).trim(),
        },
        { status: "done", finalMessage: "Worker reply: second task", diffStat: "" },
      ]);
      expect(waits[0].diffStat).toContain("2 files changed");
      expect(after.workers.map((worker: { status: string }) => worker.status)).toEqual(["done", "done"]);

      const endpoint = `/worktrees/${first.worktreeId}/merge`;
      const merge = await h.api("POST", endpoint);
      expect(merge.status).toBe(200);
      expect(await merge.json()).toEqual({ status: "merged" });
      expect(await readFile(join(h.project.path, "tracked.txt"), "utf8")).toBe("worker edit\n");
      expect(await readFile(join(h.project.path, "new.txt"), "utf8")).toBe("worker addition\n");
      expect(await git(h.project.path, "show", "HEAD:tracked.txt")).toBe("worker edit\n");
      expect(await git(h.project.path, "show", "HEAD:new.txt")).toBe("worker addition\n");

      const emptyMerge = await h.api("POST", `/worktrees/${second.worktreeId}/merge`);
      expect(emptyMerge.status).toBe(409);
      expect(await emptyMerge.json()).toEqual({ status: "nothing_to_merge" });

      await writeFile(join(first.cwd, "tracked.txt"), "late worker edit\n");
      await git(first.cwd, "add", "tracked.txt");
      await writeFile(join(first.cwd, "late.txt"), "late worker addition\n");
      const lateMerge = await h.api("POST", endpoint);
      expect(lateMerge.status).toBe(200);
      expect(await lateMerge.json()).toEqual({ status: "merged" });
      expect(await gitLine(first.cwd, "log", "-1", "--format=%s", branch)).toBe(subject);
      expect(await git(h.project.path, "show", "HEAD:tracked.txt")).toBe("late worker edit\n");
      expect(await git(h.project.path, "show", "HEAD:late.txt")).toBe("late worker addition\n");

      const repeat = await h.api("POST", endpoint);
      expect(repeat.status).toBe(409);
      expect(await repeat.json()).toEqual({ status: "nothing_to_merge" });
    } finally {
      await h.close();
    }
  },
);

test("lead completion leaves the run running while its workers finish", async () => {
  const h = await harness();
  try {
    const { id } = await h.launch(leads.id, "lead ends early");
    const worker = await until("worker approval", () =>
      h.store.listSessions().find(session => session.role === "worker" && session.status === "awaiting_approval"));
    await until("lead turn end", () => {
      const lead = h.store.listSessions().find(session => session.role === "lead");
      return lead && h.events(lead.id).find(event => event.kind === "turn_end");
    });
    expect(h.frames.at(-1)?.status).toBe("running");
    const approval = h.events(worker.id).find(event => event.kind === "approval_request");
    expect((await h.api("POST", `/sessions/${worker.id}/approval`, {
      requestId: approval?.requestId, optionId: "reject-current",
    })).status).toBe(204);
    expect((await h.terminal(id)).status).toBe("done");
  } finally {
    await h.close();
  }
});

test("a lead without HTTP or stdio MCP fails the run with a reason", async () => {
  const h = await harness();
  try {
    const { id } = await h.launch(leads.id, "unused", { roles: [{ index: 0, profileId: profile("no-mcp") }] });
    const failed = await h.terminal(id);
    expect(failed).toMatchObject({ status: "error", error: "Lead agent requires HTTP or stdio MCP support" });
    expect(failed.sessionIds).toHaveLength(1);
    expect(h.events(failed.sessionIds[0]).some(event => event.kind === "user_message")).toBe(false);
  } finally {
    await h.close();
  }
});

test("cancelling a run ends the lead and all worker sessions", async () => {
  const h = await harness();
  try {
    const { id } = await h.launch(leads.id, "cancel run");
    await until("both workers awaiting approval", () => {
      const workers = h.store.listSessions().filter(session => session.status === "awaiting_approval");
      return workers.length === 2 ? workers : undefined;
    });
    const cancelled = await h.cancel(id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.sessionIds).toHaveLength(3);
    expect(h.frames.at(-1)).toEqual(cancelled);
    for (const sessionId of cancelled.sessionIds) {
      expect(h.events(sessionId)).toContainEqual({ kind: "turn_end", stopReason: "cancelled" });
      expect(h.store.getSession(sessionId)).toMatchObject({ status: "closed" });
    }
    expect(await h.cancel(id)).toEqual(cancelled);
  } finally {
    await h.close();
  }
});

test("cancelling a stored roundtable closes interrupted sessions and discards their snapshots", async () => {
  const h = await harness();
  try {
    const snapshot = await createSnapshotWorktree(h.project.path, "interrupted-snapshot");
    const createdAt = new Date().toISOString();
    const run: Run = {
      id: "interrupted", projectId: h.project.id, presetId: "discussion", topology: "roundtable",
      status: "running", prompt: "Discuss", sessionIds: ["interrupted-session"], createdAt,
    };
    h.store.saveRun(run);
    h.store.saveSession({
      id: run.sessionIds[0], runId: run.id, projectId: h.project.id, profileId: profile("alpha"), agentId: "alpha",
      role: "participant", access: "ro", status: "interrupted", title: "alpha",
      cwd: snapshot.path, worktreeId: snapshot.id, createdAt,
    });
    const cancelled = await h.cancel(run.id);
    expect(cancelled.status).toBe("cancelled");
    expect(h.frames).toEqual([cancelled]);
    expect(h.store.getSession(run.sessionIds[0])?.status).toBe("closed");
    await expect(lstat(snapshot.path)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await h.close();
  }
});

test("lead–workers reports failed worker reason in wait_worker finalMessage and marks quota detail", async () => {
  const h = await harness();
  try {
    const { id } = await h.launch(leads.id, "worker quota fail");
    const done = await h.terminal(id);
    expect(done.status).toBe("done");

    const lead = h.store.listSessions().find(session => session.role === "lead");
    if (!lead) throw new Error("Expected lead session");
    const reply = h.events(lead.id).find(event => event.kind === "agent_message" && event.text.includes('"waits"'));
    if (reply?.kind !== "agent_message") throw new Error("Expected worker results from the lead");
    const { waits, after } = JSON.parse(reply.text);
    expect(waits).toEqual([
      {
        status: "error",
        finalMessage: "You've hit your usage limit — try again at 11:19 PM",
        diffStat: "",
      },
      {
        status: "done",
        finalMessage: "Worker reply: second task",
        diffStat: "",
      },
    ]);
    expect(after.workers.map((worker: { status: string }) => worker.status)).toEqual(["error", "done"]);

    const failedWorker = h.store.listSessions().find(session =>
      session.role === "worker" &&
      h.events(session.id).some(event => event.kind === "user_message" && event.text === "quota error"),
    );
    const succeededWorker = h.store.listSessions().find(session =>
      session.role === "worker" &&
      h.events(session.id).some(event => event.kind === "user_message" && event.text === "second task"),
    );
    if (!failedWorker || !succeededWorker) throw new Error("Expected both worker sessions");

    const failedEvents = h.events(failedWorker.id);
    expect(failedEvents).toContainEqual({
      kind: "error",
      message: "Agent prompt failed: You've hit your usage limit — try again at 11:19 PM",
      quota: { model: "agent default", hint: "Choose another model in the profile", code: "choose_another_model" },
    });
    expect(failedEvents.at(-1)).toEqual({ kind: "status", status: "error", detail: "quota" });
    expect(h.store.getSession(failedWorker.id)?.status).toBe("error");
    expect(h.store.getSession(succeededWorker.id)?.status).toBe("idle");
  } finally {
    await h.close();
  }
});
