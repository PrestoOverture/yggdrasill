import { toolKindSchema, type AgentEvent, type TaskActivity, type TaskActivitySignal, type TaskStep } from "@ygg/protocol";

/** At most one update of a Task in this time, so that a run of quick tool calls doesn't flood the clients. */
export const activityIntervalMs = 1000;

/** The time of the last sign is sent with every update. Alone it makes one only this long after the one sent before. */
export const signIntervalMs = 5000;

/** Anything the agent itself sends during a turn says that it is alive, whatever it holds. */
export const isSign = ({ kind }: AgentEvent) => kind === "agent_message" || kind === "agent_thought" ||
  kind === "tool_call" || kind === "plan" || kind === "subagent" || kind === "approval_request";

type Turn = {
  projectId: string;
  /** The kinds of the tools that are still open, oldest first. */
  tools: Map<string, TaskActivity>;
  ended: Set<string>;
  lastStep?: TaskStep;
  changedFiles?: number;
  /** A count runs now; steps that end meanwhile ask for one more. */
  counting?: boolean;
  recount?: boolean;
  startedAt: string;
  signAt?: number;
  sentSignAt?: number;
  sent?: string;
  sentAt: number;
  timer?: ReturnType<typeof setTimeout>;
};

function activityOf(toolKind: string | undefined): TaskActivity {
  const kind = toolKindSchema.safeParse(toolKind).data ?? "other";
  return kind === "think" ? "thinking" : kind;
}

/**
 * What each Task's worker does now and did last, from its session events. Only kinds, times and a number of files leave
 * this file. It is kept in memory: it means nothing once the turn is over or the server has restarted.
 */
export function createTaskActivity(publish: (signal: TaskActivitySignal) => void, options: {
  intervalMs?: number;
  /** Counts the changed files of a Task's checkout from Git. */
  changedFiles?: (projectId: string, workItemId: string) => Promise<number | undefined>;
} = {}) {
  const { intervalMs = activityIntervalMs, changedFiles } = options;
  const turns = new Map<string, Turn>();
  const counts = new Set<Promise<void>>();
  const signal = (projectId: string, workItemId: string, activity: TaskActivity | null, rest: Partial<TaskActivitySignal> = {}) =>
    publish({ type: "m8_task_activity", projectId, workItemId, activity, ...rest });

  /** Sends what the worker does when the update is due, not what it did when one was asked for. */
  function send(workItemId: string, turn: Turn) {
    turn.timer = undefined;
    const activity = [...turn.tools.values()].at(-1) ?? "thinking";
    const rest = {
      ...(turn.lastStep && { lastStep: turn.lastStep }),
      ...(turn.changedFiles !== undefined && { changedFiles: turn.changedFiles }),
    };
    const next = JSON.stringify([activity, rest]);
    const { signAt, sentSignAt } = turn;
    const newerSign = signAt !== undefined && (sentSignAt === undefined || signAt - sentSignAt >= signIntervalMs);
    if (next === turn.sent && !newerSign) return;
    turn.sent = next;
    turn.sentSignAt = signAt;
    turn.sentAt = performance.now();
    signal(turn.projectId, workItemId, activity,
      { ...rest, turnStartedAt: turn.startedAt, ...(signAt !== undefined && { lastSignAt: new Date(signAt).toISOString() }) });
  }

  function schedule(workItemId: string, turn: Turn) {
    if (turn.timer) return;
    const wait = turn.sent ? turn.sentAt + intervalMs - performance.now() : 0;
    if (wait <= 0) return send(workItemId, turn);
    turn.timer = setTimeout(() => send(workItemId, turn), wait);
    turn.timer.unref?.();
  }

  /** Only after something happened, never on a timer. */
  function count(workItemId: string, turn: Turn) {
    if (!changedFiles) return;
    if (turn.counting) {
      turn.recount = true;
      return;
    }
    turn.counting = true;
    const run: Promise<void> = changedFiles(turn.projectId, workItemId).catch(() => undefined).then(files => {
      counts.delete(run);
      turn.counting = false;
      if (turns.get(workItemId) !== turn) return;
      if (files !== undefined) {
        turn.changedFiles = files;
        schedule(workItemId, turn);
      }
      if (turn.recount) {
        turn.recount = false;
        count(workItemId, turn);
      }
    });
    counts.add(run);
  }

  /** Whether a step ended with this. */
  function finish(turn: Turn, kind: TaskActivity) {
    if (kind === "thinking") return false;
    turn.lastStep = { kind, at: new Date().toISOString() };
    return true;
  }

  function end(workItemId: string) {
    const turn = turns.get(workItemId);
    if (!turn) return;
    clearTimeout(turn.timer);
    turns.delete(workItemId);
    if (turn.sent) signal(turn.projectId, workItemId, null);
  }

  return {
    event(projectId: string, workItemId: string, event: AgentEvent) {
      if (event.kind === "turn_end" ||
          (event.kind === "status" && ["idle", "error", "closed", "interrupted"].includes(event.status))) return end(workItemId);
      let turn = turns.get(workItemId);
      let stepped = false;
      // Only a prompt starts a turn. What arrives after its end, such as work in the background, shows nothing.
      if (event.kind === "user_message") {
        end(workItemId);
        turns.set(workItemId, turn = {
          projectId, tools: new Map(), ended: new Set(), startedAt: new Date().toISOString(), sentAt: 0,
        });
        stepped = true;
      } else if (!turn || !isSign(event)) {
        return;
      } else if (event.kind === "tool_call") {
        if (event.status === "completed" || event.status === "failed") {
          const open = turn.tools.get(event.toolCallId);
          turn.tools.delete(event.toolCallId);
          // Some agents report a tool only once, when it is done.
          const kind = open ?? (event.toolKind ? activityOf(event.toolKind) : undefined);
          if (kind && !turn.ended.has(event.toolCallId)) stepped = finish(turn, kind);
          turn.ended.add(event.toolCallId);
        } else {
          turn.tools.set(event.toolCallId, event.toolKind ? activityOf(event.toolKind) : turn.tools.get(event.toolCallId) ?? "other");
        }
      } else if ((event.kind === "agent_message" || event.kind === "agent_thought") && !event.subagentId) {
        // The worker writes again, so its tools are done, also one that never reported its end.
        for (const [id, kind] of turn.tools) {
          turn.ended.add(id);
          stepped = finish(turn, kind) || stepped;
        }
        turn.tools.clear();
      }
      if (event.kind !== "user_message") turn.signAt = Date.now();
      schedule(workItemId, turn);
      if (stepped) count(workItemId, turn);
    },
    async stop() {
      for (const { timer } of turns.values()) clearTimeout(timer);
      turns.clear();
      await Promise.all(counts);
    },
  };
}
