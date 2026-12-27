import { expect, test } from "bun:test";
import type { SessionInfo } from "@ygg/protocol";
import { STRINGS, setUiLocale } from "../i18n/strings.js";
import { formatQuotaHint } from "./m8-coordinator.js";
import {
  deriveSessionViewModel,
  getHistoryEventPresentation,
  getSessionModeControl,
  partitionHistorySessions,
} from "./viewModels.js";

test("the permission mode control shows the current label and the agent's options", () => {
  const mode = {
    currentId: "plan",
    available: [
      { id: "default", name: "Default" },
      { id: "plan", name: "Plan", description: "Plan before making edits" },
    ],
  };
  expect(getSessionModeControl({ mode, status: "idle" })).toEqual({
    currentId: "plan",
    currentLabel: "Plan",
    options: mode.available,
    disabled: false,
  });
});

test("the permission mode control is disabled when the agent has no modes", () => {
  expect(getSessionModeControl({ status: "idle" })).toEqual({
    currentId: "",
    currentLabel: "No modes",
    options: [],
    disabled: true,
  });
});

test("partitionHistorySessions separates M8 coordinator and Task worker sessions from legacy sessions", () => {
  const coordinatorSession: SessionInfo = {
    id: "sess-coord",
    projectId: "proj-1",
    profileId: "default:codex",
    agentId: "codex",
    title: "Project coordinator",
    cwd: "/repo",
    status: "idle",
    role: "coordinator",
    createdAt: "2026-12-04T10:00:00.000Z",
  };
  const workerSession: SessionInfo = {
    id: "sess-worker",
    projectId: "proj-1",
    profileId: "default:codex",
    agentId: "codex",
    title: "#1 Add clamp helper",
    cwd: "/repo/wt-1",
    status: "closed",
    role: "task-worker",
    createdAt: "2026-12-04T10:01:00.000Z",
  };
  const legacySession: SessionInfo = {
    id: "sess-legacy",
    projectId: "proj-1",
    profileId: "default:claude",
    agentId: "claude",
    title: "Old M2 free chat",
    cwd: "/repo",
    status: "closed",
    createdAt: "2026-12-01T10:00:00.000Z",
  };

  const vms = [
    deriveSessionViewModel(coordinatorSession, []),
    deriveSessionViewModel(workerSession, []),
    deriveSessionViewModel(legacySession, []),
  ];

  const partitioned = partitionHistorySessions(vms);
  expect(partitioned.managedSessions.map(e => ({ id: e.vm.session.id, role: e.managedRole }))).toEqual([
    { id: "sess-coord", role: "coordinator" },
    { id: "sess-worker", role: "task-worker" },
  ]);
  expect(partitioned.legacySessions.map(vm => vm.session.id)).toEqual(["sess-legacy"]);
});

test("History labels tagged coordinator prompts and falls back for legacy events", () => {
  const coordinatorSession: SessionInfo = {
    id: "sess-coord",
    projectId: "proj-1",
    profileId: "default:codex",
    agentId: "codex",
    title: "Project coordinator",
    cwd: "/repo",
    status: "idle",
    role: "coordinator",
    createdAt: "2026-12-04T10:00:00.000Z",
  };

  const briefing = getHistoryEventPresentation(coordinatorSession, {
    kind: "user_message",
    key: "u-0",
    text: "You are this project's coordinator. Read repository files and use get_board for Board facts.\n\nThis is your briefing. Acknowledge it briefly.",
  });
  expect(briefing).toEqual({
    kindCode: "system_briefing",
    label: STRINGS.settings.historyEventSystemBriefing,
  });

  const wake = getHistoryEventPresentation(coordinatorSession, {
    kind: "user_message",
    key: "u-1",
    text: "Server Task update. Use get_task or list_tasks for current facts.",
  });
  expect(wake).toEqual({
    kindCode: "server_wake",
    label: STRINGS.settings.historyEventServerWake,
  });

  const reviewWake = getHistoryEventPresentation(coordinatorSession, {
    kind: "user_message",
    key: "u-2",
    text: "Server candidate review for Task #1.",
  });
  expect(reviewWake).toEqual({
    kindCode: "review_wake",
    label: STRINGS.settings.historyEventReviewWake,
  });

  const realUser = getHistoryEventPresentation(coordinatorSession, {
    kind: "user_message",
    key: "u-3",
    text: "Start a Task to add clamp()",
  });
  expect(realUser).toEqual({
    kindCode: "user_message",
    label: STRINGS.settings.historyEventUserMessage,
  });

  const tagged = deriveSessionViewModel(coordinatorSession, [
    { kind: "user_message", text: "Startup context", coordinatorTurnKind: "briefing" },
    { kind: "user_message", text: "Task has finished", coordinatorTurnKind: "wake" },
    { kind: "user_message", text: "Candidate needs review", coordinatorTurnKind: "review_wake" },
    { kind: "user_message", text: "You are this project's coordinator. What should we do next?", coordinatorTurnKind: "user" },
  ]);
  expect(tagged.items.map(item => getHistoryEventPresentation(coordinatorSession, item))).toEqual([
    { kindCode: "system_briefing", label: STRINGS.settings.historyEventSystemBriefing },
    { kindCode: "server_wake", label: STRINGS.settings.historyEventServerWake },
    { kindCode: "review_wake", label: STRINGS.settings.historyEventReviewWake },
    { kindCode: "user_message", label: STRINGS.settings.historyEventUserMessage },
  ]);
});

test("deriveSessionViewModel preserves quota details on error events and omits quota when absent", () => {
  const session: SessionInfo = {
    id: "sess-err",
    projectId: "proj-1",
    profileId: "default:claude",
    agentId: "claude",
    title: "Coordinator",
    cwd: "/repo",
    status: "error",
    createdAt: "2026-12-05T10:00:00.000Z",
  };
  const quota = {
    model: "claude-sonnet-4",
    hint: "Choose another model in the profile",
    code: "choose_another_model" as const,
  };

  const withQuota = deriveSessionViewModel(session, [
    { kind: "status", status: "error", detail: "quota" },
    { kind: "error", message: "Quota exhausted", quota },
  ]);
  expect(withQuota.statusBadge).toEqual({ status: "error", label: "Quota exhausted", tone: "danger" });
  const quotaItem = withQuota.items.find(item => item.kind === "error");
  expect(quotaItem).toEqual({
    kind: "error",
    key: "err-1",
    message: "Quota exhausted",
    quota,
  });

  const withoutQuota = deriveSessionViewModel(session, [
    { kind: "error", message: "Adapter crashed" },
  ]);
  const plainErrorItem = withoutQuota.items.find(item => item.kind === "error");
  expect(plainErrorItem).toEqual({
    kind: "error",
    key: "err-0",
    message: "Adapter crashed",
  });
  expect("quota" in plainErrorItem!).toBe(false);
});

test("formatQuotaHint maps choose_another_model to localized UI strings and falls back to hint when code is absent", () => {
  setUiLocale("en");
  expect(
    formatQuotaHint({ code: "choose_another_model", hint: "Custom server text" }),
  ).toBe("Choose another agent or model in the agent settings");
  expect(formatQuotaHint({ hint: "Legacy server hint" })).toBe("Legacy server hint");

  setUiLocale("zh");
  try {
    expect(
      formatQuotaHint({ code: "choose_another_model", hint: "Choose another model in the profile" }),
    ).toBe(STRINGS.coordinator.quotaHints.choose_another_model);
    expect(formatQuotaHint({ hint: "Legacy server hint" })).toBe("Legacy server hint");
  } finally {
    setUiLocale("en");
  }
});
