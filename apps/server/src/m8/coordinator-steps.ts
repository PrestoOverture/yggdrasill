import { isDeepStrictEqual } from "node:util";
import { toolKindSchema, type AgentEvent, type CoordinatorStep, type ProjectCoordinatorActivity, type ToolKind } from "@ygg/protocol";
import { signIntervalMs } from "./task-activity.js";

const stepsByTool: Record<string, CoordinatorStep["kind"]> = {
  get_board: "looked", inspect: "looked", list_tasks: "looked", get_task: "looked", list_profiles: "looked",
  acceptance_readiness: "looked", acceptance_status: "looked",
  set_board_meta: "board", upsert_branch: "board", remove_branch: "board", upsert_relation: "board", remove_relation: "board",
  upsert_feature: "board", remove_item: "board", remove_feature: "board", set_mapping: "board", bind_sample: "board",
  no_semantic_change: "board", set_test_command: "board", apply_board_changes: "board",
  create_task: "task", message_task: "task", cancel_task: "task",
  get_task_diff: "reviewed", approve_candidate: "reviewed", request_rework: "reviewed", acceptance_rebuild_decision: "reviewed",
  ask_question: "asked", run_tests: "looked",
};
const looking = new Set<ToolKind>(["read", "search", "fetch", "execute"]);

type Call = { toolKind?: ToolKind; own: boolean };
type Turn = { calls: Map<string, Call>; startedAt?: string; lastStep?: CoordinatorStep; lastSignAt?: string; testing?: true };

/** Whether the clients are told: every change at once, but a newer last sign alone only after a while. */
export function tellsMore(sent: ProjectCoordinatorActivity | undefined, next: ProjectCoordinatorActivity) {
  if (!sent) return true;
  const { lastSignAt: before, ...was } = sent;
  const { lastSignAt: after, ...is } = next;
  if (!isDeepStrictEqual(was, is)) return true;
  return after !== undefined && (before === undefined || Date.parse(after) - Date.parse(before) >= signIntervalMs);
}

/**
 * What the coordinator does now and finished last in its turn. The server's own tools say what they did. The agent's
 * tools only tell that it looked at something.
 */
export function createCoordinatorSteps(date: () => string) {
  const sessions = new Map<string, Turn>();
  const turn = (sessionId: string) => {
    let current = sessions.get(sessionId);
    if (!current) sessions.set(sessionId, current = { calls: new Map() });
    return current;
  };

  return {
    start(sessionId: string) {
      sessions.set(sessionId, { calls: new Map(), startedAt: date() });
    },
    toolCall(sessionId: string, event: Extract<AgentEvent, { kind: "tool_call" }>) {
      const current = turn(sessionId);
      const key = JSON.stringify([event.subagentId, event.toolCallId]);
      const known = current.calls.get(key);
      const call: Call = {
        toolKind: toolKindSchema.safeParse(event.toolKind).data ?? known?.toolKind,
        // A server tool reports itself, so its event must not read as a look at the project.
        own: known?.own || Boolean(event.title?.includes("yggdrasill")),
      };
      if (event.status === "completed" || event.status === "failed") {
        current.calls.delete(key);
        if (!call.own && call.toolKind && looking.has(call.toolKind)) current.lastStep = { kind: "looked", at: date() };
      } else {
        current.calls.set(key, call);
      }
    },
    /** A tool of this server finished. Whether that is a step the person is told about. */
    served(sessionId: string, tool: string) {
      const kind = stepsByTool[tool];
      if (!kind) return false;
      const current = turn(sessionId);
      for (const call of current.calls.values()) call.own = true;
      current.lastStep = { kind, at: date() };
      current.lastSignAt = current.lastStep.at;
      return true;
    },
    /** Something arrived from the coordinator, whatever it holds. */
    sign(sessionId: string) {
      turn(sessionId).lastSignAt = date();
    },
    /** The server runs the tests for this turn, or stopped doing it. */
    testing(sessionId: string, running: boolean) {
      turn(sessionId).testing = running || undefined;
    },
    activity(sessionId: string): ProjectCoordinatorActivity {
      const current = sessions.get(sessionId);
      const times = {
        ...(current?.startedAt && { turnStartedAt: current.startedAt }),
        ...(current?.lastStep && { lastStep: current.lastStep }),
        ...(current?.lastSignAt && { lastSignAt: current.lastSignAt }),
      };
      if (current?.testing) return { kind: "tool", toolKind: "execute", testing: true, ...times };
      const call = current && [...current.calls.values()].at(-1);
      if (!call) return { kind: "thinking", ...times };
      return { kind: "tool", ...(call.toolKind && { toolKind: call.toolKind }), ...times };
    },
    end(sessionId: string) {
      sessions.delete(sessionId);
    },
  };
}
