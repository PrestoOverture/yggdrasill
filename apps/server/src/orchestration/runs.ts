import { randomUUID } from "node:crypto";
import { validatedPresetSchema, type CreateRunRequest, type Preset, type Run, type SessionInfo } from "@ygg/protocol";
import { gitLine } from "../board/git.js";
import { ApiError } from "../http/errors.js";
import type { SessionManager } from "../sessions/manager.js";
import type { Store } from "../store/index.js";
import type { createWebSocketHub } from "../ws/hub.js";
import {
  createSnapshotWorktree, createWorktree, discardSnapshotWorktree, discardWorktree, finishWorkerWorktree,
} from "./worktrees.js";

type Role = Preset["roles"][number];
type WorkerResult = { status: "done" | "error" | "cancelled"; finalMessage: string; diffStat: string };
type Worker = {
  workerId: string;
  role: Role;
  task: string;
  status: WorkerResult["status"] | "queued" | "running";
  sessionId?: string;
  finished: Promise<WorkerResult>;
  complete: (result: WorkerResult) => void;
};
type ActiveRun = {
  run: Run;
  preset: Preset;
  projectPath: string;
  stop: AbortController;
  cancelled: boolean;
  snapshots: Map<string, string | undefined>;
  workers: Map<string, Worker>;
  acceptingWorkers: boolean;
  stoppingSessions?: Promise<unknown>;
  finished: Promise<Run>;
};

function overridePreset(preset: Preset, overrides: CreateRunRequest["overrides"]): Preset {
  const roles = [...preset.roles];
  const seen = new Set<number>();
  for (const { index, profileId } of overrides?.roles ?? []) {
    if (!roles[index] || seen.has(index)) throw new ApiError(400, "Invalid or duplicate role index");
    seen.add(index);
    roles[index] = { ...roles[index], profileId };
  }
  const current = validatedPresetSchema.safeParse({
    ...preset, roles,
    rounds: overrides?.rounds ?? preset.rounds,
    maxConcurrentWorkers: overrides?.maxConcurrentWorkers ?? preset.maxConcurrentWorkers,
  });
  if (!current.success) throw new ApiError(400, current.error.issues[0].message);
  const limit = current.data.maxConcurrentWorkers;
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new ApiError(400, "maxConcurrentWorkers must be a positive integer");
  }
  return current.data;
}

function discussionPrompt(prompt: string, instruction: string, answers: string[], ownIndex = -1): string {
  const context = answers.flatMap((answer, index) =>
    index === ownIndex ? [] : [`Participant ${index + 1}:\n${answer}`],
  );
  return [prompt, instruction, ...context].join("\n\n");
}

export function getWorkerTask(store: Store, sessionId: string): string | undefined {
  // Persisted prompts have already been redacted by the session connection.
  const first = store.replayEvents(0, sessionId).find(({ event }) => event.kind === "user_message")?.event;
  return first?.kind === "user_message" ? first.text : undefined;
}

export function createRunEngine({ store, sessions, hub }: {
  store: Store;
  sessions: SessionManager;
  hub: ReturnType<typeof createWebSocketHub>;
}) {
  const active = new Map<string, ActiveRun>();
  const storedCancellations = new Map<string, Promise<Run>>();

  function save(run: Run): Run {
    store.saveRun(run);
    hub.publishRun(run);
    return run;
  }

  type SessionOptions = { snapshotCommit?: string; worker?: Worker };
  async function startSession(state: ActiveRun, role: Role, options: SessionOptions = {}) {
    const signal = state.stop.signal;
    signal.throwIfAborted();
    let cwd = state.projectPath;
    let worktreeId: string | undefined;
    if (role.isolation !== "none") {
      worktreeId = options.worker?.workerId ?? randomUUID();
      if (role.isolation === "snapshot") {
        cwd = (await createSnapshotWorktree(cwd, worktreeId, options.snapshotCommit)).path;
        state.snapshots.set(worktreeId, undefined);
      } else {
        cwd = (await createWorktree(cwd, worktreeId)).path;
      }
    }
    let recorded = false;
    try {
      signal.throwIfAborted();
      return await sessions.create({ projectId: state.run.projectId, profileId: role.profileId, cwd }, {
        runId: state.run.id, role: role.role, access: role.access, worktreeId, signal,
        onCreated(session) {
          recorded = true;
          if (role.isolation === "snapshot" && worktreeId) state.snapshots.set(worktreeId, session.id);
          if (options.worker) options.worker.sessionId = session.id;
          state.run = save({ ...state.run, sessionIds: [...state.run.sessionIds, session.id] });
        },
      });
    } catch (error) {
      if (!recorded && role.isolation === "worktree" && worktreeId) {
        await discardWorktree(state.projectPath, worktreeId, true);
      }
      throw error;
    }
  }

  async function answer(state: ActiveRun, session: SessionInfo, text: string): Promise<string> {
    state.stop.signal.throwIfAborted();
    const { stopReason, finalMessage, error } = await sessions.promptAndWait(session.id, text);
    if (stopReason === "error" || stopReason === "cancelled") {
      throw new ApiError(
        502,
        error
          ? `The ${session.role} turn ended with status ${stopReason}: ${error}`
          : `The ${session.role} turn ended with status ${stopReason}`,
      );
    }
    return finalMessage;
  }

  function cancelSessions(sessionIds: string[]) {
    return Promise.allSettled(sessionIds.map(async id => {
      await sessions.cancel(id).catch(() => {});
      await sessions.close(id);
    }));
  }

  function stopSessions(state: ActiveRun) {
    return state.stoppingSessions ??= cancelSessions(state.run.sessionIds);
  }

  async function cleanupSnapshots(projectPath: string, snapshots: Map<string, string | undefined>) {
    let error: string | undefined;
    for (const [worktreeId, sessionId] of snapshots) {
      try {
        if (sessionId) await sessions.close(sessionId);
        await discardSnapshotWorktree(projectPath, worktreeId);
      } catch {
        error = "Could not clean up all run snapshots";
      }
    }
    return error;
  }

  async function cancelStoredRun(run: Run): Promise<Run> {
    await cancelSessions(run.sessionIds);
    const project = store.getProject(run.projectId);
    let error: string | undefined;
    if (project && run.topology === "roundtable") {
      const snapshots = new Map<string, string>();
      for (const id of run.sessionIds) {
        const worktreeId = store.getSession(id)?.worktreeId;
        if (worktreeId) snapshots.set(worktreeId, id);
      }
      error = await cleanupSnapshots(project.path, snapshots);
    }
    return save({ ...run, status: "cancelled", error });
  }

  async function workerTurn(state: ActiveRun, worker: Worker): Promise<WorkerResult> {
    let finalMessage = "";
    try {
      const session = await startSession(state, worker.role, { worker });
      state.stop.signal.throwIfAborted();
      const turn = await sessions.promptAndWait(session.id, worker.task);
      state.stop.signal.throwIfAborted();
      const endedEarly = turn.stopReason === "error" || turn.stopReason === "cancelled";
      if (turn.stopReason === "error") finalMessage = turn.error || turn.finalMessage;
      else if (!endedEarly) finalMessage = turn.finalMessage;
      const diffStat = await finishWorkerWorktree(state.projectPath, worker.workerId, getWorkerTask(store, session.id));
      state.stop.signal.throwIfAborted();
      if (endedEarly) return { status: "error", finalMessage, diffStat };
      return { status: "done", finalMessage, diffStat };
    } catch (error) {
      if (state.stop.signal.aborted) {
        return { status: "cancelled", finalMessage: "", diffStat: "" };
      }
      return {
        status: "error",
        finalMessage: finalMessage || (error instanceof ApiError ? error.message : ""),
        diffStat: "",
      };
    }
  }

  function startQueuedWorkers(state: ActiveRun): void {
    const workers = [...state.workers.values()];
    const limit = state.preset.maxConcurrentWorkers ?? 1;
    let running = workers.filter(worker => worker.status === "running").length;
    for (const worker of workers) {
      if (worker.status !== "queued") continue;
      if (state.stop.signal.aborted) {
        worker.status = "cancelled";
        worker.complete({ status: "cancelled", finalMessage: "", diffStat: "" });
      } else if (running < limit) {
        running++;
        worker.status = "running";
        void workerTurn(state, worker).then(result => {
          worker.status = result.status;
          worker.complete(result);
          startQueuedWorkers(state);
        });
      }
    }
  }

  async function roundtable(state: ActiveRun): Promise<string> {
    const snapshotCommit = await gitLine(state.projectPath, "rev-parse", "HEAD");
    const participants: SessionInfo[] = [];
    const start = (role: Role) =>
      startSession(state, { ...role, access: "ro", isolation: "snapshot" }, { snapshotCommit });
    for (const role of state.preset.roles.filter(role => role.role === "participant")) {
      participants.push(await start(role));
    }
    const { prompt } = state.run;
    let answers = await Promise.all(participants.map(session => answer(state, session, prompt)));
    for (let round = 2; round <= state.preset.rounds!; round++) {
      answers = await Promise.all(participants.map((session, index) => answer(state, session, discussionPrompt(
        prompt, `Round ${round}: Respond after considering the other participants' previous answers.`, answers, index,
      ))));
    }
    const synthesizer = await start(state.preset.roles.find(role => role.role === "synthesizer")!);
    return answer(state, synthesizer, discussionPrompt(prompt, "Synthesize the participants' final answers.", answers));
  }

  async function execute(state: ActiveRun): Promise<Run> {
    let outcome: Pick<Run, "status" | "result" | "error"> = { status: "done" };
    try {
      switch (state.preset.topology) {
        case "solo": {
          const participants: SessionInfo[] = [];
          for (const role of state.preset.roles.filter(role => role.role === "participant")) {
            participants.push(await startSession(state, role));
          }
          await Promise.all(participants.map(session => answer(state, session, state.run.prompt)));
          break;
        }
        case "lead_workers": {
          state.acceptingWorkers = true;
          const lead = await startSession(state, state.preset.roles.find(role => role.role === "lead")!);
          await answer(state, lead, state.run.prompt);
          break;
        }
        case "roundtable":
          outcome.result = await roundtable(state);
          break;
      }
    } catch (error) {
      state.stop.abort();
      outcome = { status: "error", error: error instanceof ApiError ? error.message : "Could not execute run" };
    }
    state.acceptingWorkers = false;
    if (state.stop.signal.aborted) await stopSessions(state);
    await Promise.all([...state.workers.values()].map(worker => worker.finished));

    const cleanupError = await cleanupSnapshots(state.projectPath, state.snapshots);
    await state.stoppingSessions;
    if (cleanupError) outcome = { status: "error", error: cleanupError };
    if (state.cancelled) outcome = { status: "cancelled", error: cleanupError };
    active.delete(state.run.id);
    return save({ ...state.run, ...outcome });
  }

  return {
    create({ projectId, presetId, prompt, overrides }: CreateRunRequest): Run {
      if (!prompt.trim()) throw new ApiError(400, "Prompt text is required");
      const project = store.getProject(projectId);
      if (!project) throw new ApiError(404, "Project not found");
      const preset = store.getPreset(presetId);
      if (!preset) throw new ApiError(404, "Preset not found");
      const effectivePreset = overridePreset(preset, overrides);
      const run = save({
        id: randomUUID(), projectId, presetId, topology: preset.topology, prompt,
        status: "running", sessionIds: [], createdAt: new Date().toISOString(),
      });
      const stop = new AbortController();
      const state: ActiveRun = {
        run, preset: effectivePreset, projectPath: project.path, stop, cancelled: false,
        snapshots: new Map(), workers: new Map(), acceptingWorkers: false,
        finished: Promise.resolve().then(() => execute(state)),
      };
      stop.signal.addEventListener("abort", () => startQueuedWorkers(state), { once: true });
      active.set(run.id, state);
      return run;
    },
    async cancel(id: string): Promise<Run> {
      const state = active.get(id);
      if (!state) {
        const run = store.getRun(id);
        if (!run) throw new ApiError(404, "Run not found");
        if (run.status !== "running") return run;
        let cancellation = storedCancellations.get(id);
        if (!cancellation) {
          cancellation = cancelStoredRun(run).finally(() => storedCancellations.delete(id));
          storedCancellations.set(id, cancellation);
        }
        return cancellation;
      }
      state.cancelled = true;
      state.stop.abort();
      void stopSessions(state);
      return state.finished;
    },
    toolsFor(sessionId: string) {
      const session = store.getSession(sessionId);
      const state = session?.runId && active.get(session.runId);
      if (!state || session.role !== "lead") return;
      return {
        delegate(task: string, profileId?: string) {
          if (!state.acceptingWorkers || state.stop.signal.aborted) {
            throw new ApiError(409, "Run is no longer accepting worker tasks");
          }
          const roles = state.preset.roles.filter(role => role.role === "worker");
          const role = roles.find(role => role.profileId === profileId) ?? roles[0];
          const workerId = randomUUID();
          const { promise, resolve } = Promise.withResolvers<WorkerResult>();
          state.workers.set(workerId, {
            workerId, task, role: { ...role, profileId: profileId ?? role.profileId, isolation: "worktree" },
            status: "queued", finished: promise, complete: resolve,
          });
          startQueuedWorkers(state);
          return { workerId };
        },
        waitWorker(workerId: string) {
          const worker = state.workers.get(workerId);
          if (!worker) throw new ApiError(404, "Worker not found");
          return worker.finished;
        },
        listWorkers() {
          return { workers: [...state.workers.values()].map(({ workerId, sessionId, role, status }) => ({
            workerId, sessionId, profileId: role.profileId, status,
          })) };
        },
      };
    },
  };
}

export type RunEngine = ReturnType<typeof createRunEngine>;
