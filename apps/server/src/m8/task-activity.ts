import { toolKindSchema, type AgentEvent, type TaskActivity, type TaskActivitySignal } from "@ygg/protocol";

/** At most one update of a Task in this time, so that a run of quick tool calls doesn't flood the clients. */
export const activityIntervalMs = 1000;

type Turn = {
  projectId: string;
  /** The kinds of the tools that are still open, oldest first. */
  tools: Map<string, TaskActivity>;
  sent?: TaskActivity;
  sentAt: number;
  timer?: ReturnType<typeof setTimeout>;
};

function activityOf(toolKind: string | undefined): TaskActivity {
  const kind = toolKindSchema.safeParse(toolKind).data ?? "other";
  return kind === "think" ? "thinking" : kind;
}

/**
 * What each Task's worker does now, from its session events. Only the kind leaves this file. It is kept in memory:
 * it means nothing once the turn is over or the server has restarted.
 */
export function createTaskActivity(publish: (signal: TaskActivitySignal) => void, intervalMs = activityIntervalMs) {
  const turns = new Map<string, Turn>();
  const signal = (projectId: string, workItemId: string, activity: TaskActivity | null) =>
    publish({ type: "m8_task_activity", projectId, workItemId, activity });

  /** Sends what the worker does when the update is due, not what it did when one was asked for. */
  function send(workItemId: string, turn: Turn) {
    turn.timer = undefined;
    const activity = [...turn.tools.values()].at(-1) ?? "thinking";
    if (activity === turn.sent) return;
    turn.sent = activity;
    turn.sentAt = performance.now();
    signal(turn.projectId, workItemId, activity);
  }

  function schedule(workItemId: string, turn: Turn) {
    if (turn.timer) return;
    const wait = turn.sent ? turn.sentAt + intervalMs - performance.now() : 0;
    if (wait <= 0) return send(workItemId, turn);
    turn.timer = setTimeout(() => send(workItemId, turn), wait);
    turn.timer.unref?.();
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
      // Only a prompt starts a turn. What arrives after its end, such as work in the background, shows nothing.
      if (event.kind === "user_message") {
        end(workItemId);
        turns.set(workItemId, turn = { projectId, tools: new Map(), sentAt: 0 });
      } else if (!turn) {
        return;
      } else if (event.kind === "tool_call") {
        if (event.status === "completed" || event.status === "failed") turn.tools.delete(event.toolCallId);
        else turn.tools.set(event.toolCallId, activityOf(event.toolKind));
      } else if ((event.kind === "agent_message" || event.kind === "agent_thought") && !event.subagentId) {
        // The worker writes again, so its tools are done, also one that never reported its end.
        turn.tools.clear();
      } else {
        return;
      }
      schedule(workItemId, turn);
    },
    stop() {
      for (const { timer } of turns.values()) clearTimeout(timer);
      turns.clear();
    },
  };
}
