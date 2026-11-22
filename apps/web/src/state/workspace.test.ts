import { describe, expect, test } from "bun:test";
import type { AgentEvent, Run, SessionInfo, SessionStatus } from "@ygg/protocol";
import { deriveProjectRuns } from "./orchestration.js";
import {
  deriveApprovalsInbox,
  deriveProjectSessions,
  deriveSessionStatus,
  deriveSessionViewModel,
  finalizeEndedTurnToolCalls,
  getStatusBadge,
} from "./viewModels.js";
import { initialWorkspace, reduceWorkspace, type WorkspaceState } from "./workspace.js";

function makeSession(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: "sess-1",
    projectId: "proj-1",
    profileId: "prof-1",
    agentId: "claude",
    title: "Implement feature",
    cwd: "/repo",
    status: "starting",
    createdAt: "2026-11-22T00:00:00.000Z",
    ...overrides,
  };
}

function sendEvent(
  state: WorkspaceState,
  seq: number,
  sessionId: string,
  event: AgentEvent,
): WorkspaceState {
  return reduceWorkspace(state, {
    type: "event",
    envelope: { seq, sessionId, ts: "2026-11-22T00:00:00.000Z", event },
  });
}

test("groups tagged timeline items by subagent and preserves parent tools with the same ID", () => {
  const session = makeSession();
  const tool = { kind: "tool_call", toolCallId: "tool", status: "pending" } as const;
  const events: AgentEvent[] = [
    { ...tool, title: "Parent tool" },
    { kind: "subagent", subagentId: "researcher", title: "Researcher", description: "Find the answer", state: "running" },
    { ...tool, subagentId: "researcher", title: "Child tool" },
    { kind: "agent_message", subagentId: "researcher", messageId: "reply", text: "Found it", final: false },
    { kind: "subagent", subagentId: "reviewer", title: "Reviewer", state: "requires_action" },
    { kind: "approval_request", subagentId: "reviewer", requestId: "approval", title: "Read file", options: [] },
    { ...tool, subagentId: "researcher", title: "", status: "completed", output: "result" },
    { kind: "agent_message", subagentId: "researcher", messageId: "reply", text: ".", final: true },
    { kind: "subagent", subagentId: "researcher", state: "idle" },
  ];
  const state = events.reduce((workspace, event, index) => sendEvent(workspace, index + 1, session.id, event), initialWorkspace);
  const vm = deriveSessionViewModel(session, state.timelines.get(session.id) ?? []);
  expect(vm.items).toEqual([
    expect.objectContaining({ kind: "tool_call", title: "Parent tool", status: "pending" }),
    expect.objectContaining({
      kind: "subagent", title: "Researcher", description: "Find the answer", status: "Done",
      items: [
        expect.objectContaining({ kind: "tool_call", title: "Child tool", status: "completed", output: "result" }),
        expect.objectContaining({ kind: "agent_message", text: "Found it.", final: true }),
      ],
    }),
    expect.objectContaining({
      kind: "subagent", title: "Reviewer", status: "Running",
      items: [expect.objectContaining({ kind: "approval", requestId: "approval", resolved: false })],
    }),
  ]);
  expect(vm.pendingApprovals).toEqual([expect.objectContaining({ sessionId: session.id, requestId: "approval" })]);
});

test("shows the no_output login hint with any advertised auth descriptions", () => {
  const session = makeSession();
  const status = { kind: "status", status: "idle", detail: "no_output" } as const;
  const hint = "Agent returned nothing — it may need login";
  const authDescriptions = ["Use your browser to sign in.", "Run the CLI login command."];
  expect(deriveSessionViewModel(session, [status]).items).toEqual([
    expect.objectContaining({ kind: "status_notice", detail: hint }),
  ]);
  expect(deriveSessionViewModel(session, [{ ...status, authDescriptions }]).items).toEqual([
    expect.objectContaining({ kind: "status_notice", detail: [hint, ...authDescriptions].join("\n") }),
  ]);
  expect(deriveSessionViewModel(session, [{ kind: "status", status: "idle" }]).items).toEqual([]);
});

describe("chunk folding by messageId", () => {
  test("folds chunks with one messageId into one final message per session", () => {
    const firstChunk: AgentEvent = {
      kind: "agent_message", messageId: "answer", text: "Hello", final: false,
    };
    let state = initialWorkspace;

    state = sendEvent(state, 1, "first", firstChunk);
    const firstState = state;
    state = sendEvent(state, 2, "second", { ...firstChunk, text: "Other", final: true });
    state = sendEvent(state, 3, "first", {
      ...firstChunk, messageId: "separate", text: "Separate", final: true,
    });
    state = sendEvent(state, 4, "first", { ...firstChunk, text: " world", final: true });
    state = sendEvent(state, 4, "first", { ...firstChunk, text: " world", final: true });
    // Trailing chunk after final is ignored even with a higher seq
    state = sendEvent(state, 5, "first", { ...firstChunk, text: " ignored", final: true });

    expect(state.timelines.get("first")).toEqual([
      { ...firstChunk, text: "Hello world", final: true },
      { ...firstChunk, messageId: "separate", text: "Separate", final: true },
    ]);
    expect(state.timelines.get("second")).toEqual([{ ...firstChunk, text: "Other", final: true }]);
    expect(firstState.timelines.get("first")).toEqual([firstChunk]);
    expect(initialWorkspace.timelines.size).toBe(0);
  });

  test("folds agent_thought chunks sharing a messageId", () => {
    let state = initialWorkspace;
    state = sendEvent(state, 1, "s1", { kind: "agent_thought", messageId: "t1", text: "Step 1. " });
    state = sendEvent(state, 2, "s1", { kind: "agent_thought", messageId: "t1", text: "Step 2." });
    state = sendEvent(state, 3, "s1", { kind: "agent_thought", messageId: "t2", text: "Other." });

    expect(state.timelines.get("s1")).toEqual([
      { kind: "agent_thought", messageId: "t1", text: "Step 1. Step 2." },
      { kind: "agent_thought", messageId: "t2", text: "Other." },
    ]);
  });
});

describe("tool_call update merging by toolCallId", () => {
  test("merges updates into existing tool_call without losing earlier fields and keeps distinct ids separate", () => {
    let state = initialWorkspace;
    state = sendEvent(state, 1, "s1", {
      kind: "tool_call",
      toolCallId: "tc-1",
      title: "Read file",
      toolKind: "read",
      status: "pending",
      locations: ["src/App.tsx"],
    });
    state = sendEvent(state, 2, "s1", {
      kind: "tool_call",
      toolCallId: "tc-2",
      title: "Run tests",
      toolKind: "exec",
      status: "in_progress",
    });
    // Update tc-1 with status + output, omitting toolKind and locations
    state = sendEvent(state, 3, "s1", {
      kind: "tool_call",
      toolCallId: "tc-1",
      title: "",
      status: "completed",
      output: "export function App() {}",
    });
    // Update tc-2 with failed status + locations + output
    state = sendEvent(state, 4, "s1", {
      kind: "tool_call",
      toolCallId: "tc-2",
      title: "Run bun test",
      status: "failed",
      locations: ["apps/web/src/state/workspace.test.ts"],
      output: "1 failed",
    });

    const timeline = state.timelines.get("s1");
    expect(timeline).toHaveLength(2);
    expect(timeline).toEqual([
      {
        kind: "tool_call",
        toolCallId: "tc-1",
        title: "Read file",
        toolKind: "read",
        status: "completed",
        locations: ["src/App.tsx"],
        output: "export function App() {}",
      },
      {
        kind: "tool_call",
        toolCallId: "tc-2",
        title: "Run bun test",
        toolKind: "exec",
        status: "failed",
        locations: ["apps/web/src/state/workspace.test.ts"],
        output: "1 failed",
      },
    ]);
  });
});

describe("approvals inbox derivation", () => {
  const options = [
    { optionId: "allow", name: "Allow once", kind: "allow_once" as const },
    { optionId: "reject", name: "Reject once", kind: "reject_once" as const },
  ];

  test("derives exactly unresolved requests across sessions and removes resolved or cancelled ones", () => {
    const s1 = makeSession({ id: "s1", title: "Frontend", agentId: "claude" });
    const s2 = makeSession({ id: "s2", title: "Backend", agentId: "codex" });

    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [s1, s2],
    });

    state = sendEvent(state, 1, "s1", {
      kind: "approval_request",
      requestId: "req-1",
      toolCallId: "tc-1",
      title: "Write apps/web/src/App.tsx",
      options,
    });
    state = sendEvent(state, 2, "s2", {
      kind: "approval_request",
      requestId: "req-2",
      title: "Run bun test",
      options,
    });
    state = sendEvent(state, 3, "s1", {
      kind: "approval_request",
      requestId: "req-3",
      title: "Delete temp file",
      options,
    });

    const agentNames = new Map([
      ["claude", "Claude Code"],
      ["codex", "Codex"],
    ]);

    const beforeResolve = deriveApprovalsInbox(state, { agentNames });
    expect(beforeResolve.map(item => item.requestId)).toEqual(["req-1", "req-2", "req-3"]);
    expect(beforeResolve[0]).toMatchObject({
      requestId: "req-1",
      sessionId: "s1",
      sessionTitle: "Frontend",
      agentName: "Claude Code",
      toolCallId: "tc-1",
      title: "Write apps/web/src/App.tsx",
    });

    // Resolve req-1 with an optionId
    state = sendEvent(state, 4, "s1", {
      kind: "approval_resolved",
      requestId: "req-1",
      optionId: "allow",
    });
    const afterOneResolved = deriveApprovalsInbox(state, { agentNames });
    expect(afterOneResolved.map(item => item.requestId)).toEqual(["req-2", "req-3"]);

    // Cancel req-3 with optionId: null
    state = sendEvent(state, 5, "s1", {
      kind: "approval_resolved",
      requestId: "req-3",
      optionId: null,
    });
    const afterCancelled = deriveApprovalsInbox(state, { agentNames });
    expect(afterCancelled.map(item => item.requestId)).toEqual(["req-2"]);

    // Session view model reflects resolved approvals inline and omits them from pendingApprovals
    const vm1 = deriveSessionViewModel(s1, state.timelines.get("s1") ?? [], { agentNames });
    expect(vm1.pendingApprovals).toEqual([]);
    const approvalItems = vm1.items.filter(item => item.kind === "approval");
    expect(approvalItems).toHaveLength(2);
    expect(approvalItems[0]).toMatchObject({
      requestId: "req-1",
      resolved: true,
      resolvedOptionId: "allow",
      resolvedOptionName: "Allow once",
    });
    expect(approvalItems[1]).toMatchObject({
      requestId: "req-3",
      resolved: true,
      resolvedOptionId: null,
      resolvedOptionName: "Cancelled",
    });

    // Resolve final request -> inbox becomes empty
    state = sendEvent(state, 6, "s2", {
      kind: "approval_resolved",
      requestId: "req-2",
      optionId: "reject",
    });
    expect(deriveApprovalsInbox(state, { agentNames })).toEqual([]);
  });
});

describe("reconnect replay deduplication", () => {
  test("replay after reconnect with overlapping seqs does not duplicate events", () => {
    const s1 = makeSession({ id: "s1", status: "running" });
    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [s1],
    });

    // Initial live stream: seqs 1..4
    state = sendEvent(state, 1, "s1", { kind: "user_message", text: "Fix the bug" });
    state = sendEvent(state, 2, "s1", {
      kind: "agent_message", messageId: "m1", text: "Looking ", final: false,
    });
    state = sendEvent(state, 3, "s1", {
      kind: "tool_call", toolCallId: "tc-1", title: "grep", status: "in_progress",
    });
    state = sendEvent(state, 4, "s1", {
      kind: "agent_message", messageId: "m1", text: "at it.", final: false,
    });
    expect(state.lastSeq).toBe(4);

    // Reconnect happens: snapshot arrives followed by overlapping replay of seqs 2, 3, 4 and new seqs 5, 6
    state = reduceWorkspace(state, {
      type: "snapshot",
      projects: [],
      sessions: [s1],
    });
    state = sendEvent(state, 2, "s1", {
      kind: "agent_message", messageId: "m1", text: "Looking ", final: false,
    });
    state = sendEvent(state, 3, "s1", {
      kind: "tool_call", toolCallId: "tc-1", title: "grep", status: "in_progress",
    });
    state = sendEvent(state, 4, "s1", {
      kind: "agent_message", messageId: "m1", text: "at it.", final: false,
    });
    state = sendEvent(state, 5, "s1", {
      kind: "agent_message", messageId: "m1", text: " Done!", final: true,
    });
    state = sendEvent(state, 6, "s1", { kind: "user_message", text: "Thanks" });

    expect(state.lastSeq).toBe(6);
    expect(state.timelines.get("s1")).toEqual([
      { kind: "user_message", text: "Fix the bug" },
      { kind: "agent_message", messageId: "m1", text: "Looking at it. Done!", final: true },
      { kind: "tool_call", toolCallId: "tc-1", title: "grep", status: "in_progress" },
      { kind: "user_message", text: "Thanks" },
    ]);
  });
});

describe("status badge derivation from status events", () => {
  test("derives current status, badge metadata, detail, and action affordances across all status transitions", () => {
    const session = makeSession({ id: "s1", status: "starting" });

    // Falls back to session.status when no status events exist
    expect(deriveSessionStatus(session.status, [])).toEqual({ status: "starting" });
    expect(deriveSessionViewModel(session, []).statusBadge).toEqual(getStatusBadge("starting"));

    const transitions: { status: SessionStatus; detail?: string; expectedLabel: string; canCancel: boolean; canResume: boolean; canPrompt: boolean }[] = [
      { status: "idle", expectedLabel: "Idle", canCancel: false, canResume: false, canPrompt: true },
      { status: "running", expectedLabel: "Running", canCancel: true, canResume: false, canPrompt: false },
      { status: "awaiting_approval", expectedLabel: "Awaiting approval", canCancel: true, canResume: false, canPrompt: false },
      { status: "error", detail: "exit code 1", expectedLabel: "Error", canCancel: false, canResume: true, canPrompt: true },
      { status: "interrupted", detail: "server restarted", expectedLabel: "Interrupted", canCancel: false, canResume: true, canPrompt: false },
      { status: "closed", expectedLabel: "Closed", canCancel: false, canResume: false, canPrompt: false },
    ];

    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [session],
    });

    transitions.forEach((step, idx) => {
      state = sendEvent(state, idx + 1, session.id, {
        kind: "status",
        status: step.status,
        ...(step.detail !== undefined ? { detail: step.detail } : {}),
      });

      const vm = deriveSessionViewModel(session, state.timelines.get(session.id) ?? []);
      expect(vm.status).toBe(step.status);
      expect(vm.statusBadge.status).toBe(step.status);
      expect(vm.statusBadge.label).toBe(step.expectedLabel);
      expect(vm.statusDetail).toBe(step.detail);
      expect(vm.canCancel).toBe(step.canCancel);
      expect(vm.canResume).toBe(step.canResume);
      expect(vm.canPrompt).toBe(step.canPrompt);
    });
  });

  test("derives Quota exhausted badge for error status with detail quota", () => {
    expect(getStatusBadge("error", "quota")).toEqual({
      status: "error",
      label: "Quota exhausted",
      tone: "danger",
    });
    expect(getStatusBadge("error")).toEqual({ status: "error", label: "Error", tone: "danger" });
    expect(getStatusBadge("error", "exit code 1")).toEqual({ status: "error", label: "Error", tone: "danger" });
    expect(getStatusBadge("idle", "quota")).toEqual({ status: "idle", label: "Idle", tone: "neutral" });

    const session = makeSession({ id: "s-quota", status: "running" });
    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [session],
    });
    state = sendEvent(state, 1, session.id, { kind: "status", status: "error", detail: "quota" });
    const quotaVm = deriveSessionViewModel(session, state.timelines.get(session.id) ?? []);
    expect(quotaVm.status).toBe("error");
    expect(quotaVm.statusDetail).toBe("quota");
    expect(quotaVm.statusBadge).toEqual({
      status: "error",
      label: "Quota exhausted",
      tone: "danger",
    });

    state = sendEvent(state, 2, session.id, { kind: "status", status: "error", detail: "exit code 1" });
    const genericVm = deriveSessionViewModel(session, state.timelines.get(session.id) ?? []);
    expect(genericVm.statusBadge).toEqual({ status: "error", label: "Error", tone: "danger" });
  });

  test("derives latest plan checklist and filters sessions by project", () => {
    const s1 = makeSession({ id: "s1", projectId: "p1" });
    const s2 = makeSession({ id: "s2", projectId: "p2" });
    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [s1, s2],
    });
    state = sendEvent(state, 1, "s1", {
      kind: "plan",
      entries: [{ content: "Step A", status: "in_progress", priority: "high" }],
    });
    state = sendEvent(state, 2, "s1", {
      kind: "plan",
      entries: [
        { content: "Step A", status: "completed", priority: "high" },
        { content: "Step B", status: "pending" },
      ],
    });

    const p1Sessions = deriveProjectSessions(state, "p1");
    expect(p1Sessions).toHaveLength(1);
    expect(p1Sessions[0]?.plan).toEqual([
      { content: "Step A", status: "completed", priority: "high" },
      { content: "Step B", status: "pending" },
    ]);
  });
});


describe("WS run list folding", () => {
  const run1: Run = {
    id: "run-1",
    projectId: "proj-1",
    presetId: "preset-a",
    topology: "lead_workers",
    prompt: "Build feature X",
    status: "running",
    sessionIds: ["s-lead"],
    createdAt: "2026-11-22T10:00:00.000Z",
  };

  const run2: Run = {
    id: "run-2",
    projectId: "proj-1",
    presetId: "preset-b",
    topology: "roundtable",
    prompt: "Review design",
    status: "running",
    sessionIds: ["s-p1", "s-p2", "s-synth"],
    createdAt: "2026-11-22T11:00:00.000Z",
  };

  const otherProjectRun: Run = {
    id: "run-other",
    projectId: "proj-2",
    presetId: "preset-a",
    topology: "solo",
    prompt: "Other project",
    status: "done",
    sessionIds: ["s-other"],
    createdAt: "2026-11-22T12:00:00.000Z",
  };

  test("upserts WS run messages by id without duplicating existing runs", () => {
    let state = reduceWorkspace(initialWorkspace, { type: "run", run: run1 });
    state = reduceWorkspace(state, { type: "run", run: run2 });
    expect(state.runs.map(r => r.id)).toEqual(["run-1", "run-2"]);

    const updatedRun1: Run = {
      ...run1,
      status: "done",
      sessionIds: ["s-lead", "s-w1"],
      result: "Completed",
    };
    state = reduceWorkspace(state, { type: "run", run: updatedRun1 });

    expect(state.runs).toHaveLength(2);
    expect(state.runs[0]).toEqual(updatedRun1);
    expect(state.runs[1]).toEqual(run2);
  });

  test("replaces runs on runs_loaded and filters/sorts by project newest first", () => {
    let state = reduceWorkspace(initialWorkspace, {
      type: "runs_loaded",
      runs: [run1, otherProjectRun, run2],
    });
    const p1Runs = deriveProjectRuns(state, "proj-1");
    expect(p1Runs.map(r => r.id)).toEqual(["run-2", "run-1"]);

    // Subsequent live WS update updates run-2 in place
    state = reduceWorkspace(state, {
      type: "run",
      run: { ...run2, status: "cancelled" },
    });
    expect(deriveProjectRuns(state, "proj-1")[0]?.status).toBe("cancelled");
  });
});

describe("WS board signal folding", () => {
  test("records projectId, rev, and monotonically increments tick even when rev repeats", () => {
    expect(initialWorkspace.boardSignal).toBeNull();

    let state = reduceWorkspace(initialWorkspace, {
      type: "board",
      projectId: "proj-1",
      rev: 4,
    });
    expect(state.boardSignal).toEqual({ projectId: "proj-1", rev: 4, tick: 1 });

    // A test-run or seen update may broadcast the same board rev — tick must still advance
    state = reduceWorkspace(state, {
      type: "board",
      projectId: "proj-1",
      rev: 4,
    });
    expect(state.boardSignal).toEqual({ projectId: "proj-1", rev: 4, tick: 2 });

    state = reduceWorkspace(state, {
      type: "board",
      projectId: "proj-2",
      rev: 1,
    });
    expect(state.boardSignal).toEqual({ projectId: "proj-2", rev: 1, tick: 3 });
  });
});

describe("tool_call display status on turn_end", () => {
  test("renders pending and in_progress tool calls of a cancelled turn as cancelled without mutating stored events", () => {
    const session = makeSession({ id: "s1", status: "idle" });
    let state = reduceWorkspace(initialWorkspace, {
      type: "snapshot",
      projects: [],
      sessions: [session],
    });

    state = sendEvent(state, 1, "s1", { kind: "user_message", text: "Run checks" });
    state = sendEvent(state, 2, "s1", {
      kind: "tool_call",
      toolCallId: "tc-done",
      title: "Read package.json",
      status: "completed",
    });
    state = sendEvent(state, 3, "s1", {
      kind: "tool_call",
      toolCallId: "tc-failed",
      title: "Run lint",
      status: "failed",
    });
    state = sendEvent(state, 4, "s1", {
      kind: "tool_call",
      toolCallId: "tc-pending",
      title: "Queued check",
      status: "pending",
    });
    state = sendEvent(state, 5, "s1", {
      kind: "tool_call",
      toolCallId: "tc-running",
      title: "Long test suite",
      status: "in_progress",
    });
    state = sendEvent(state, 6, "s1", { kind: "turn_end", stopReason: "cancelled" });

    // A later active turn keeps its own in_progress tool call active
    state = sendEvent(state, 7, "s1", { kind: "user_message", text: "Try again" });
    state = sendEvent(state, 8, "s1", {
      kind: "tool_call",
      toolCallId: "tc-active",
      title: "New check",
      status: "in_progress",
    });

    const vm = deriveSessionViewModel(session, state.timelines.get("s1") ?? []);
    const toolStatuses = vm.items
      .filter(item => item.kind === "tool_call")
      .map(item => [item.toolCallId, item.status]);

    expect(toolStatuses).toEqual([
      ["tc-done", "completed"],
      ["tc-failed", "failed"],
      ["tc-pending", "cancelled"],
      ["tc-running", "cancelled"],
      ["tc-active", "in_progress"],
    ]);

    // Stored timeline events are never rewritten
    const storedToolStatuses = (state.timelines.get("s1") ?? [])
      .filter(event => event.kind === "tool_call")
      .map(event => [event.toolCallId, event.status]);
    expect(storedToolStatuses).toEqual([
      ["tc-done", "completed"],
      ["tc-failed", "failed"],
      ["tc-pending", "pending"],
      ["tc-running", "in_progress"],
      ["tc-active", "in_progress"],
    ]);
  });

  test("marks incomplete tool calls as interrupted when a turn ends with error or other non-cancel stopReason", () => {
    const stopReasons = ["error", "end_turn", "max_tokens", "refusal"] as const;
    for (const stopReason of stopReasons) {
      const finalized = finalizeEndedTurnToolCalls([
        { kind: "user_message", key: "u-0", text: "Go" },
        { kind: "tool_call", key: "tc-1", toolCallId: "tc-1", title: "Pending", status: "pending" },
        { kind: "tool_call", key: "tc-2", toolCallId: "tc-2", title: "Running", status: "in_progress" },
        { kind: "tool_call", key: "tc-3", toolCallId: "tc-3", title: "Done", status: "completed" },
        { kind: "turn_end", key: "te-4", stopReason },
      ]);

      expect(
        finalized
          .filter(item => item.kind === "tool_call")
          .map(item => [item.toolCallId, item.status]),
      ).toEqual([
        ["tc-1", "interrupted"],
        ["tc-2", "interrupted"],
        ["tc-3", "completed"],
      ]);
    }
  });
});
