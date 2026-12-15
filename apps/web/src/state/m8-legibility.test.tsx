import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  profileCheckResultSchema,
  projectConversationSchema,
  type ConversationCardEntry,
  type ConversationEntry,
  type PendingDecisionEntry,
  type Profile,
  type ProfileCheckResult,
  type ProjectConversationResponse,
  type WorkItem,
  workItemCandidateSchema,
  workItemSchema,
} from "@ygg/protocol";
import { setUiLocale, STRINGS, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import {
  analyzeApprovalCommand,
  buildConversationTimeline,
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
  CLOCK_TICK_FINISHED_MS,
  CLOCK_TICK_LIVE_FAST_MS,
  CLOCK_TICK_LIVE_SLOW_MS,
  deriveTaskRowViewModel,
  formatRelativeTimeAgo,
  formatTaskStartTooltip,
  formatTaskTimestamp,
  isLiveWorkItemForTimer,
  resolveDemoClockMs,
  resolveMergeConflictDisplay,
  resolveTaskRowClockIntervalMs,
  toggleExpandedCommandId,
} from "./m8-legibility.js";
import {
  applyConversationRefresh,
  applyConversationSnapshot,
  applyCoordinatorSessionStatus,
  applyM8Frame,
  applyRestConversationEntry,
  createInitialM8ProjectState,
} from "./m8-store.js";
import { ApprovalDecisionPanel } from "../views/M8DecisionControls.js";
import { ConversationView } from "../views/ConversationView.js";
import { ConversationCardView } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationLiveBar, PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  handleWorkerMarkKeyDown,
  resolveTaskWorkerMark,
  resolveWorkerTooltipPlacement,
} from "./worker-mark.js";
import { createM8StubRuntime } from "../api/m8-stub.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);

const noopCardCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" as const }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

function makeWorkItem(overrides: Record<string, unknown> = {}): WorkItem {
  const state = (overrides.state as WorkItem["state"] | undefined) ?? "working";
  const base: Record<string, unknown> = {
    id: "task-1",
    projectId: "proj-1",
    number: 1,
    title: "Add user search filter",
    brief: "Implement user search filter",
    profileId: "default:codex",
    sessionId: "worker-1",
    branch: "ygg/task-1",
    targetBranch: "main",
    featureIds: ["search"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-13T10:00:00.000Z",
    updatedAt: "2026-12-13T10:04:00.000Z",
    state,
  };
  if (state === "waiting" && !overrides.wait) {
    base.wait = {
      reason: "approval",
      detail: "Needs permission",
      owner: { kind: "user" },
      since: "2026-12-13T10:02:00.000Z",
      nextCheckAt: "2026-12-13T10:07:00.000Z",
    };
  }
  if (state === "reviewing" || state === "ready" || state === "landing" || state === "landed") {
    const candidateSha = (overrides.candidateSha as string | undefined) ?? SHA_D;
    base.baseSha = SHA_A;
    base.tipSha = SHA_B;
    base.targetSha = SHA_C;
    base.candidateSha = candidateSha;
    base.diffStat = " 1 file changed";
    base.checks = {
      outcome: "passed",
      candidateSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: "2026-12-13T10:03:00.000Z",
      counts: { passed: 10, failed: 0, skipped: 0 },
    };
  }
  if (state === "landed") {
    base.landedAt = "2026-12-13T10:05:00.000Z";
  }
  return workItemSchema.parse({ ...base, ...overrides });
}

afterEach(() => {
  setUiLocale("en");
});

describe("Conversation legibility (27.3)", () => {
  test("SC1: folds Task lifecycle cards into one live row across created -> working -> needs you -> ready -> merged / failed and tracks Attempt N only when > 1", () => {
    const coordinator = projectConversationSchema.parse({
      projectId: "proj-1",
      coordinator: {
        profileId: "default:claude",
        sessionId: "coord-1",
        status: "idle",
      },
    });
    const candidate = workItemCandidateSchema.parse({
      baseSha: SHA_A,
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_D,
      diffStat: " 1 file changed",
      checks: {
        outcome: "passed",
        candidateSha: SHA_D,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-13T10:03:00.000Z",
      },
    });

    const userMsg = conversationEntrySchema.parse({
      id: "msg-user-1",
      projectId: "proj-1",
      seq: 1,
      createdAt: "2026-12-13T10:00:00.000Z",
      kind: "message",
      message: { role: "user", text: "Filter users by name", anchors: [] },
    });
    const createdEntry = conversationEntrySchema.parse({
      id: "c-created",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-13T10:00:05.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-1",
        taskNumber: 1,
        title: "Add user search filter",
        overlappingWorkItemIds: [],
      },
    });
    const followupUser = conversationEntrySchema.parse({
      id: "msg-user-2",
      projectId: "proj-1",
      seq: 3,
      createdAt: "2026-12-13T10:00:30.000Z",
      kind: "message",
      message: { role: "user", text: "#1 Also trim spaces", anchors: [] },
    });
    const routedCard = conversationEntrySchema.parse({
      id: "c-routed",
      projectId: "proj-1",
      seq: 4,
      createdAt: "2026-12-13T10:00:31.000Z",
      kind: "card",
      card: {
        kind: "task_routed",
        workItemId: "task-1",
        taskNumber: 1,
        messageId: "msg-user-2",
        workItemMessageId: "wm-1",
        delivery: "queued",
      },
    });
    const workerFinished = conversationEntrySchema.parse({
      id: "c-finished",
      projectId: "proj-1",
      seq: 5,
      createdAt: "2026-12-13T10:02:00.000Z",
      kind: "card",
      card: {
        kind: "task_worker_finished",
        workItemId: "task-1",
        taskNumber: 1,
        baseSha: SHA_A,
        tipSha: SHA_B,
        diffStat: "1 file",
      },
    });
    const rebuildingCard = conversationEntrySchema.parse({
      id: "c-rebuild",
      projectId: "proj-1",
      seq: 6,
      createdAt: "2026-12-13T10:02:30.000Z",
      kind: "card",
      card: {
        kind: "task_rebuilding",
        workItemId: "task-1",
        taskNumber: 1,
        detail: "Rebuilding on updated main",
        refusedCandidateSha: SHA_B,
        newTargetSha: SHA_C,
      },
    });
    const readyCard = conversationEntrySchema.parse({
      id: "c-ready",
      projectId: "proj-1",
      seq: 7,
      createdAt: "2026-12-13T10:03:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-1",
        taskNumber: 1,
        candidate,
      },
    });
    const landedCard = conversationEntrySchema.parse({
      id: "c-landed",
      projectId: "proj-1",
      seq: 8,
      createdAt: "2026-12-13T10:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_landed",
        workItemId: "task-1",
        taskNumber: 1,
        candidateSha: SHA_D,
        targetBranch: "main",
      },
    });
    const questionAnswered = conversationEntrySchema.parse({
      id: "q-1",
      projectId: "proj-1",
      seq: 9,
      createdAt: "2026-12-13T10:05:10.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-1",
        text: "Case sensitive search?",
        resolution: { status: "answered", messageId: "a-1", resolvedAt: "2026-12-13T10:05:20.000Z" },
      },
    });
    const answerMsg = conversationEntrySchema.parse({
      id: "a-1",
      projectId: "proj-1",
      seq: 10,
      createdAt: "2026-12-13T10:05:20.000Z",
      kind: "message",
      message: { role: "user", text: "Case insensitive", anchors: [], questionCardId: "q-1" },
    });

    const entries = [
      userMsg,
      createdEntry,
      followupUser,
      routedCard,
      workerFinished,
      rebuildingCard,
      readyCard,
      landedCard,
      questionAnswered,
      answerMsg,
    ];

    // 1. Working state on Attempt 1: shows title primary, animated working, NO Attempt badge
    const timelineWorking = buildConversationTimeline({
      entries: [userMsg, createdEntry, followupUser, routedCard],
      workItems: [makeWorkItem({ state: "working", phase: "worker" })],
      nowMs: Date.parse("2026-12-13T10:01:25.000Z"),
    });
    const taskRowsWorking = timelineWorking.filter(i => i.kind === "task_row");
    expect(taskRowsWorking).toHaveLength(1);
    expect(taskRowsWorking[0]!.kind === "task_row" && taskRowsWorking[0]!.row.title).toBe(
      "Add user search filter",
    );
    expect(taskRowsWorking[0]!.kind === "task_row" && taskRowsWorking[0]!.row.showAttempt).toBe(
      false,
    );
    expect(taskRowsWorking[0]!.kind === "task_row" && taskRowsWorking[0]!.row.animated).toBe(true);
    expect(taskRowsWorking[0]!.kind === "task_row" && taskRowsWorking[0]!.row.elapsedLabel).toBe(
      "1m 25s",
    );

    // Follow-up user message carries the quiet routed chip directly underneath
    const msg2 = timelineWorking.find(
      i => i.kind === "message" && i.id === "msg-user-2",
    );
    expect(msg2?.kind === "message" && msg2.routedChip?.title).toBe("Add user search filter");

    // 2. Needs you (static approval wait badge)
    const approvalCard = conversationEntrySchema.parse({
      id: "ap-wait",
      projectId: "proj-1",
      seq: 11,
      createdAt: "2026-12-13T10:01:30.000Z",
      kind: "card",
      card: {
        kind: "approval",
        workItemId: "task-1",
        sessionId: "worker-1",
        requestId: "req-wait",
        title: "bun test",
        toolKind: "execute",
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
        resolution: null,
      },
    }) as PendingDecisionEntry;
    const rowNeedsApproval = deriveTaskRowViewModel({
      workItemId: "task-1",
      taskNumber: 1,
      item: makeWorkItem({ state: "waiting" }),
      lifecycleCards: [],
      pendingDecisions: [approvalCard],
      nowMs: Date.parse("2026-12-13T10:02:30.000Z"),
    });
    expect(rowNeedsApproval.tone).toBe("needs_you");
    expect(rowNeedsApproval.needsYouLabel).toBe("Needs approval");
    expect(rowNeedsApproval.animated).toBe(false);

    // 3. Ready state after rebuild -> Attempt 2 + Merge primary action
    const timelineReady = buildConversationTimeline({
      entries: [userMsg, createdEntry, workerFinished, rebuildingCard, readyCard],
      workItems: [makeWorkItem({ state: "ready" })],
      nowMs: Date.parse("2026-12-13T10:04:00.000Z"),
    });
    const readyRow = timelineReady.find(i => i.kind === "task_row");
    expect(readyRow?.kind === "task_row" && readyRow.row.canMerge).toBe(true);
    expect(readyRow?.kind === "task_row" && readyRow.row.showAttempt).toBe(true);
    expect(readyRow?.kind === "task_row" && readyRow.row.attempt).toBe(2);
    expect(readyRow?.kind === "task_row" && readyRow.row.attemptLabel).toBe("Attempt 2");

    // 4. Merged state + collapsed Q/A line + rendered HTML has NO separate lifecycle cards
    const timelineMerged = buildConversationTimeline({
      entries,
      workItems: [makeWorkItem({ state: "landed" })],
      nowMs: Date.parse("2026-12-13T10:06:00.000Z"),
    });
    expect(timelineMerged.filter(i => i.kind === "task_row")).toHaveLength(1);
    const qaLine = timelineMerged.find(i => i.kind === "qa_line");
    expect(qaLine?.kind === "qa_line" && qaLine.questionText).toBe("Case sensitive search?");
    expect(qaLine?.kind === "qa_line" && qaLine.answerText).toBe("Case insensitive");
    // Answer user message is absorbed into qa_line so it doesn't duplicate
    expect(timelineMerged.some(i => i.kind === "message" && i.id === "a-1")).toBe(false);

    const html = renderToStaticMarkup(
      <ConversationView
        conversation={coordinator}
        entries={entries}
        pendingDecisions={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[makeWorkItem({ state: "landed" })]}
        boardScene={null}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCardCallbacks}
      />,
    );
    expect(html).toContain('data-task-row="task-1"');
    expect(html).toContain("Add user search filter");
    expect(html).toContain("Attempt 2");
    expect(html).toContain('data-qa-line="q-1"');
    expect(html).toContain("Q: Case sensitive search? — A: Case insensitive");
    expect(html).not.toContain('data-card-kind="task_created"');
    expect(html).not.toContain('data-card-kind="task_ready"');
    expect(html).not.toContain('data-card-kind="task_landed"');
  });

  test("SC2: Live bar hides when idle, shows coordinator activity + counts when active, and stops motion on disconnect", () => {
    const idleCoord = projectConversationSchema.parse({
      projectId: "proj-1",
      coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "idle" },
    }).coordinator;

    const idleBar = buildLiveBarViewModel({
      coordinator: idleCoord,
      workItems: [makeWorkItem({ state: "landed" })],
      pendingDecisions: [],
      disconnected: false,
    });
    expect(idleBar.visible).toBe(false);
    expect(renderToStaticMarkup(<ConversationLiveBar liveBar={idleBar} />)).toBe("");

    const activeCoord = projectConversationSchema.parse({
      projectId: "proj-1",
      coordinator: {
        profileId: "default:claude",
        sessionId: "coord-1",
        status: "running",
        activity: { kind: "tool", toolKind: "read" },
      },
    }).coordinator;

    const pendingQ = conversationEntrySchema.parse({
      id: "q-pending",
      projectId: "proj-1",
      seq: 10,
      createdAt: "2026-12-13T10:02:00.000Z",
      kind: "card",
      card: { kind: "question", sessionId: "coord-1", text: "Confirm schema?", resolution: null },
    }) as PendingDecisionEntry;

    const activeBar = buildLiveBarViewModel({
      coordinator: activeCoord,
      workItems: [
        makeWorkItem({ id: "t1", number: 1, state: "working" }),
        makeWorkItem({ id: "t2", number: 2, state: "reviewing" }),
        makeWorkItem({ id: "t3", number: 3, state: "ready" }),
      ],
      pendingDecisions: [pendingQ],
      disconnected: false,
    });
    expect(activeBar.visible).toBe(true);
    expect(activeBar.activityText).toBe("Using Read…");
    expect(activeBar.activityAnimated).toBe(true);
    expect(activeBar.countsText).toBe("2 working · 1 needs you · 1 ready");

    // Disconnect stops motion and shows Reconnecting · last known state
    const disconnectedBar = buildLiveBarViewModel({
      coordinator: activeCoord,
      workItems: [makeWorkItem({ id: "t1", number: 1, state: "working" })],
      pendingDecisions: [],
      disconnected: true,
    });
    expect(disconnectedBar.visible).toBe(true);
    expect(disconnectedBar.activityText).toBe("Reconnecting · last known state");
    expect(disconnectedBar.activityAnimated).toBe(false);
    const disconnectedHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={disconnectedBar} />);
    expect(disconnectedHtml).toContain('data-disconnected="true"');
    expect(disconnectedHtml).toContain('data-animated="false"');
    expect(disconnectedHtml).toContain("Reconnecting · last known state");

    // Gracefully degrades when optional `activity` field is omitted while status is running
    const fallbackCoord = projectConversationSchema.parse({
      projectId: "proj-1",
      coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "running" },
    }).coordinator;
    const fallbackBar = buildLiveBarViewModel({
      coordinator: fallbackCoord,
      workItems: [],
      pendingDecisions: [],
    });
    expect(fallbackBar.activityText).toBe("Thinking…");
  });

  test("SC2: Pending-decisions tray orders oldest first, collapses overflow, keeps long approval options enabled without expanding, and avoids HTML injection", () => {
    const shortCommand = "git status --short\ngit diff --stat";
    const longCommand = [
      "bun test apps/web/src/state/m8-legibility.test.tsx",
      "bun run typecheck",
      "bun run build && echo <script>alert(1)</script>",
    ].join("\n");

    expect(analyzeApprovalCommand(shortCommand).isLong).toBe(false);
    expect(analyzeApprovalCommand(longCommand).isLong).toBe(true);
    expect(analyzeApprovalCommand(longCommand).hiddenLineCount).toBe(1);

    const shortPanelHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={shortCommand}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ]}
        busy={false}
        onSelectOption={() => {}}
      />,
    );
    expect(shortPanelHtml).toContain('data-command-long="false"');
    expect(shortPanelHtml).toContain('data-command-expanded="true"');
    expect(shortPanelHtml).toContain("Run command");
    expect(shortPanelHtml).not.toContain('disabled=""');

    // Long command: renders collapsed, options are enabled immediately without expanding, no gate note
    const longCollapsedHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={longCommand}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ]}
        busy={false}
        initialExpanded={false}
        onSelectOption={() => {}}
      />,
    );
    expect(longCollapsedHtml).toContain('data-command-long="true"');
    expect(longCollapsedHtml).toContain('data-command-expanded="false"');
    expect(longCollapsedHtml).toContain('aria-expanded="false"');
    expect(longCollapsedHtml).toContain("Show full command");
    expect(longCollapsedHtml).toContain("+1 line");
    expect(longCollapsedHtml).not.toContain("Expand command to enable approval");
    expect(longCollapsedHtml).not.toContain("<script>");
    const allowBtnCollapsed = longCollapsedHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    const denyBtnCollapsed = longCollapsedHtml.match(/<button[^>]*approval-reject_once[^>]*>/)?.[0] ?? "";
    expect(allowBtnCollapsed).not.toContain("disabled");
    expect(denyBtnCollapsed).not.toContain("disabled");

    const longExpandedHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={longCommand}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ]}
        busy={false}
        initialExpanded={true}
        onSelectOption={() => {}}
      />,
    );
    expect(longExpandedHtml).toContain('data-command-expanded="true"');
    expect(longExpandedHtml).toContain('aria-expanded="true"');
    expect(longExpandedHtml).toContain(">Hide<");
    expect(longExpandedHtml).toContain("is-expanded");
    // Escaped plain text (never dangerous HTML injection)
    expect(longExpandedHtml).not.toContain("<script>");
    expect(longExpandedHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    const allowBtnExpanded = longExpandedHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    expect(allowBtnExpanded).not.toContain("disabled");

    // Oldest-first ordering & tray collapse behind +N more
    const newerCoordApproval = conversationEntrySchema.parse({
      id: "dec-newer",
      projectId: "proj-1",
      seq: 20,
      createdAt: "2026-12-13T10:02:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "coord-1",
        requestId: "req-2",
        title: "rm -rf dist",
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        resolution: null,
      },
    }) as PendingDecisionEntry;
    const olderTaskQuestion = conversationEntrySchema.parse({
      id: "dec-older",
      projectId: "proj-1",
      seq: 5,
      createdAt: "2026-12-13T10:01:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        workItemId: "task-1",
        sessionId: "worker-1",
        text: "Include deleted rows?",
        resolution: null,
      },
    }) as PendingDecisionEntry;

    const tray = buildDecisionsTrayViewModel({
      pendingDecisions: [newerCoordApproval, olderTaskQuestion],
      workItems: [makeWorkItem({ id: "task-1", number: 1, title: "Export audit logs" })],
    });
    expect(tray.totalCount).toBe(2);
    expect(tray.primary?.entry.id).toBe("dec-older");
    expect(tray.primary?.originLabel).toBe("Export audit logs");
    expect(tray.remainingCount).toBe(1);
    expect(tray.rest[0]?.originLabel).toBe("Coordinator");

    const trayHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    expect(trayHtml).toContain("+1 more · Show all (2)");
    expect(trayHtml).toContain("Export audit logs");
    expect(trayHtml).toContain('data-tray-decision="dec-older"');
    expect(trayHtml).not.toContain('data-tray-decision="dec-newer"');
  });

  test("SC4 & SC5: Merge-conflict failure shows short EN/ZH template without worker instructions in passive view", () => {
    const rawWorkerInstruction =
      "Rebase onto main, resolve conflict markers in bun.lock, run bun install, and re-run tests before calling task_ready.";
    const conflictCard = conversationEntrySchema.parse({
      id: "c-conflict",
      projectId: "proj-1",
      seq: 12,
      createdAt: "2026-12-13T10:04:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-1",
        taskNumber: 1,
        detail: rawWorkerInstruction,
        failure: {
          kind: "merge_conflict",
          files: ["bun.lock"],
          targetBranch: "main",
          repair: "retrying",
        },
      },
    }) as ConversationCardEntry;

    const retryingItem = makeWorkItem({
      state: "working",
      phase: "repairing",
    });

    // EN template
    setUiLocale("en");
    const enRow = deriveTaskRowViewModel({
      workItemId: "task-1",
      taskNumber: 1,
      item: retryingItem,
      lifecycleCards: [conflictCard.card],
      strings: STRINGS,
    });
    expect(enRow.statusLabel).toBe("Merge conflict in bun.lock · Retrying");
    expect(enRow.statusLabel).not.toContain("Rebase onto main");

    const convEnHtml = renderToStaticMarkup(
      <ConversationView
        conversation={{ projectId: "proj-1", coordinator: null }}
        entries={[conflictCard]}
        pendingDecisions={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[retryingItem]}
        boardScene={null}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCardCallbacks}
      />,
    );
    expect(convEnHtml).toContain("Merge conflict in bun.lock · Retrying");
    expect(convEnHtml).not.toContain(rawWorkerInstruction);

    const cardEnHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={conflictCard}
        workItemsById={new Map([[retryingItem.id, retryingItem]])}
        callbacks={noopCardCallbacks}
      />,
    );
    expect(cardEnHtml).toContain("Merge conflict in bun.lock · Retrying");
    expect(cardEnHtml).not.toContain(rawWorkerInstruction);

    // ZH template
    setUiLocale("zh");
    const zhConflict = resolveMergeConflictDisplay({
      card: conflictCard.card as Extract<ConversationCardEntry["card"], { kind: "task_failed" }>,
      item: retryingItem,
      strings: STRINGS,
    });
    expect(zhConflict?.label).toBe("bun.lock 存在合并冲突 · 正在重试");
  });

  test("m8-store preserves pendingDecisions across snapshot, refresh, WS frames, and legacy fallback", () => {
    const decision = conversationEntrySchema.parse({
      id: "old-pending-approval",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-13T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "coord-1",
        requestId: "req-old",
        title: "bun test",
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
        resolution: null,
      },
    }) as PendingDecisionEntry;
    const recentMessage = conversationEntrySchema.parse({
      id: "msg-latest",
      projectId: "proj-1",
      seq: 50,
      createdAt: "2026-12-13T10:00:00.000Z",
      kind: "message",
      message: { role: "user", text: "Status?", anchors: [] },
    });

    // Server sends pendingDecisions from an earlier page not in `entries`
    const snapshot: ProjectConversationResponse = {
      revision: 5,
      conversation: { projectId: "proj-1", coordinator: null },
      entries: [recentMessage],
      pendingDecisions: [decision],
      nextBeforeSeq: 50,
    };

    let state = applyConversationSnapshot(createInitialM8ProjectState("proj-1"), snapshot);
    expect(state.pendingDecisions.map(d => d.id)).toEqual(["old-pending-approval"]);
    expect(state.hasServerPendingDecisions).toBe(true);

    // Resolving via WS frame removes it immediately from pendingDecisions
    if (decision.card.kind !== "approval") throw new Error("expected approval");
    const resolvedEntry: ConversationEntry = {
      ...decision,
      card: {
        ...decision.card,
        resolution: { optionId: "allow", resolvedAt: "2026-12-13T10:01:00.000Z" },
      },
    };
    state = applyM8Frame(state, {
      type: "m8_conversation_entry",
      revision: 6,
      entry: resolvedEntry,
    });
    expect(state.pendingDecisions).toEqual([]);

    // Legacy server omitting `pendingDecisions`: derives from loaded `entries`
    const legacyState = applyConversationSnapshot(createInitialM8ProjectState("proj-1"), {
      revision: 1,
      conversation: { projectId: "proj-1", coordinator: null },
      entries: [decision, recentMessage],
      nextBeforeSeq: null,
    });
    expect(legacyState.hasServerPendingDecisions).toBe(false);
    expect(legacyState.pendingDecisions.map(d => d.id)).toEqual(["old-pending-approval"]);

    // REST answer / resolution updates pendingDecisions immediately too
    const afterRest = applyRestConversationEntry(legacyState, resolvedEntry);
    expect(afterRest.pendingDecisions).toEqual([]);

    // Refresh keeps server pendingDecisions reconciled
    const refreshed = applyConversationRefresh(state, {
      revision: 7,
      conversation: { projectId: "proj-1", coordinator: null },
      entries: [recentMessage],
      pendingDecisions: [decision],
      nextBeforeSeq: 50,
    });
    expect(refreshed.pendingDecisions.map(d => d.id)).toEqual(["old-pending-approval"]);
  });

  test("27.4 SC1: finished Task rows show quiet relative time (never a running elapsed timer or 0s) while live rows still tick across all states", () => {
    const t0 = Date.parse("2026-12-13T10:05:30.000Z");
    const tLater = t0 + 15_000;

    // 1. Live states: working, reviewing, landing (merging), waiting(approval), waiting(input), and stalled
    const liveCases: Array<{ label: string; item: WorkItem }> = [
      {
        label: "working",
        item: makeWorkItem({
          state: "working",
          phase: "worker",
          createdAt: "2026-12-13T10:03:00.000Z",
          updatedAt: "2026-12-13T10:04:00.000Z",
        }),
      },
      {
        label: "reviewing",
        item: makeWorkItem({
          state: "reviewing",
          createdAt: "2026-12-13T10:02:00.000Z",
          updatedAt: "2026-12-13T10:04:00.000Z",
        }),
      },
      {
        label: "landing",
        item: makeWorkItem({
          state: "landing",
          createdAt: "2026-12-13T10:01:00.000Z",
          updatedAt: "2026-12-13T10:04:00.000Z",
        }),
      },
      {
        label: "waiting(approval)",
        item: makeWorkItem({
          state: "waiting",
          wait: {
            reason: "approval",
            detail: "Needs permission",
            owner: { kind: "user" },
            since: "2026-12-13T10:04:00.000Z",
            nextCheckAt: "2026-12-13T10:09:00.000Z",
          },
        }),
      },
      {
        label: "waiting(input)",
        item: makeWorkItem({
          state: "waiting",
          wait: {
            reason: "input",
            detail: "Needs reply",
            owner: { kind: "user" },
            since: "2026-12-13T10:04:10.000Z",
            nextCheckAt: "2026-12-13T10:09:10.000Z",
          },
        }),
      },
      {
        label: "stalled(working)",
        item: makeWorkItem({
          state: "working",
          stall: { reason: "no_activity", since: "2026-12-13T10:01:20.000Z" },
        }),
      },
      {
        label: "stalled(ready_overdue)",
        item: makeWorkItem({
          state: "ready",
          stall: { reason: "ready_overdue", since: "2026-12-13T10:01:20.000Z" },
        }),
      },
    ];

    for (const { label, item } of liveCases) {
      expect(isLiveWorkItemForTimer(item), label).toBe(true);
      const rowNow = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: t0,
      });
      const rowLater = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: tLater,
      });
      expect(rowNow.timeKind, label).toBe("elapsed");
      expect(rowNow.elapsedLabel, label).not.toBeNull();
      expect(rowNow.relativeTimeLabel, label).toBeNull();
      expect(rowNow.timeLabel, label).toBe(rowNow.elapsedLabel);
      // Running timer advances when nowMs moves forward
      expect(rowLater.elapsedLabel, `${label} ticks forward`).not.toBe(rowNow.elapsedLabel);
    }

    // 2. Finished states: ready, landed, failed, interrupted, cancelled, discarded
    const finishedNowMs = Date.parse("2026-12-13T12:05:00.000Z");
    const finishedCases: Array<{ label: string; item: WorkItem; expectedEn: string; expectedZh: string }> = [
      {
        label: "ready",
        item: makeWorkItem({
          state: "ready",
          createdAt: "2026-12-04T09:00:00.000Z",
          updatedAt: "2026-12-13T10:05:00.000Z",
        }),
        expectedEn: "2h ago",
        expectedZh: "2 小时前",
      },
      {
        label: "landed (instantaneous createdAt === landedAt never shows 0s)",
        item: makeWorkItem({
          state: "landed",
          createdAt: "2026-12-13T12:05:00.000Z",
          updatedAt: "2026-12-13T12:05:00.000Z",
          landedAt: "2026-12-13T12:05:00.000Z",
        }),
        expectedEn: "just now",
        expectedZh: "刚刚",
      },
      {
        label: "landed (older)",
        item: makeWorkItem({
          state: "landed",
          createdAt: "2026-12-13T11:30:00.000Z",
          updatedAt: "2026-12-13T11:55:00.000Z",
          landedAt: "2026-12-13T11:55:00.000Z",
        }),
        expectedEn: "10m ago",
        expectedZh: "10 分钟前",
      },
      {
        label: "failed",
        item: makeWorkItem({
          state: "failed",
          createdAt: "2026-12-12T10:00:00.000Z",
          updatedAt: "2026-12-12T10:05:00.000Z",
        }),
        expectedEn: "1d ago",
        expectedZh: "1 天前",
      },
      {
        label: "interrupted",
        item: makeWorkItem({
          state: "interrupted",
          createdAt: "2026-12-13T08:00:00.000Z",
          updatedAt: "2026-12-13T09:00:00.000Z",
        }),
        expectedEn: "3h ago",
        expectedZh: "3 小时前",
      },
      {
        label: "cancelled",
        item: makeWorkItem({
          state: "cancelled",
          createdAt: "2026-12-13T11:50:00.000Z",
          updatedAt: "2026-12-13T12:00:00.000Z",
        }),
        expectedEn: "5m ago",
        expectedZh: "5 分钟前",
      },
      {
        label: "discarded",
        item: makeWorkItem({
          state: "discarded",
          createdAt: "2026-12-10T10:00:00.000Z",
          updatedAt: "2026-12-10T10:05:00.000Z",
        }),
        expectedEn: "3d ago",
        expectedZh: "3 天前",
      },
    ];

    for (const { label, item, expectedEn, expectedZh } of finishedCases) {
      expect(isLiveWorkItemForTimer(item), label).toBe(false);
      setUiLocale("en");
      const rowEn = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: finishedNowMs,
      });
      const rowEn15sLater = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: finishedNowMs + 15_000,
      });
      expect(rowEn.timeKind, label).toBe("relative");
      expect(rowEn.elapsedLabel, `${label} never has a running elapsed timer`).toBeNull();
      expect(rowEn.relativeTimeLabel, label).toBe(expectedEn);
      expect(rowEn.timeLabel, label).toBe(expectedEn);
      expect(rowEn.timeLabel, `${label} never shows 0s`).not.toBe("0s");
      // Does not tick every 15s
      expect(rowEn15sLater.timeLabel, `${label} stays steady over 15s`).toBe(expectedEn);

      // SSR renders quiet relative timestamp attribute
      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={rowEn}
          workItem={item}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-time-kind="relative"');
      expect(rowHtml).toContain(expectedEn);

      setUiLocale("zh");
      const rowZh = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: finishedNowMs,
      });
      expect(rowZh.timeKind, `${label} ZH`).toBe("relative");
      expect(rowZh.elapsedLabel, `${label} ZH`).toBeNull();
      expect(rowZh.relativeTimeLabel, `${label} ZH`).toBe(expectedZh);
    }

    setUiLocale("en");
    // 3. Queued & dependency-waiting states: not running yet -> neither elapsed timer nor finished time
    const queuedCases: WorkItem[] = [
      makeWorkItem({ state: "queued" }),
      makeWorkItem({
        state: "waiting",
        wait: {
          reason: "dependency",
          detail: "Waiting on #1",
          owner: { kind: "work_item", workItemId: "task-0" },
          since: "2026-12-13T10:00:00.000Z",
          nextCheckAt: "2026-12-13T10:05:00.000Z",
        },
      }),
    ];
    for (const item of queuedCases) {
      expect(isLiveWorkItemForTimer(item)).toBe(false);
      const row = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        nowMs: finishedNowMs,
      });
      expect(row.timeKind).toBeNull();
      expect(row.elapsedLabel).toBeNull();
      expect(row.relativeTimeLabel).toBeNull();
      expect(row.timeLabel).toBeNull();
    }

    // 4. Demo clock anchors cleanly near the newest stub timestamp instead of wall-clock drift
    const demoClock = resolveDemoClockMs(
      [
        makeWorkItem({
          state: "ready",
          createdAt: "2026-12-04T09:00:00.000Z",
          updatedAt: "2026-12-04T09:10:00.000Z",
        }),
      ],
      [],
      Date.parse("2026-12-13T12:00:00.000Z"),
    );
    expect(demoClock).toBe(Date.parse("2026-12-04T09:12:00.000Z"));
    expect(formatRelativeTimeAgo("2026-12-04T09:10:00.000Z", demoClock)).toBe("2m ago");
  });

  test("28.2 SC1: long command renders collapsed with short preview, +N lines hint, enabled allow/deny options, and no gate note (EN & ZH)", () => {
    const multiLineCmd = [
      "mkdir -p apps/web/src && cat > package.json <<'EOF'",
      '{ "name": "demo", "private": true,',
      '  "scripts": { "dev": "vite" },',
      '  "dependencies": { "react": "^19.0.0" }',
      "}",
      "EOF",
    ].join("\n");
    const analysis = analyzeApprovalCommand(multiLineCmd);
    expect(analysis.isLong).toBe(true);
    expect(analysis.hiddenLineCount).toBe(4);
    expect(analysis.previewText).toBe(
      "mkdir -p apps/web/src && cat > package.json <<'EOF'\n{ \"name\": \"demo\", \"private\": true,…",
    );

    // Long single wrapped line has 0 hidden lines -> no "+N lines" hint
    const singleLongLine = `bun run ${"a".repeat(220)}`;
    const singleAnalysis = analyzeApprovalCommand(singleLongLine);
    expect(singleAnalysis.isLong).toBe(true);
    expect(singleAnalysis.hiddenLineCount).toBe(0);
    expect(singleAnalysis.previewText.endsWith("…")).toBe(true);
    expect(singleAnalysis.previewText.length).toBeLessThan(singleLongLine.length);

    const singleLineHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={singleLongLine}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "Yes, proceed", kind: "allow_once" },
          { optionId: "deny", name: "No, reject", kind: "reject_once" },
        ]}
        busy={false}
        onSelectOption={() => {}}
      />,
    );
    expect(singleLineHtml).not.toContain("m8-command-lines-hint");

    // EN collapsed view: enabled options, short preview, +4 lines hint, no gate note
    setUiLocale("en");
    const enHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={multiLineCmd}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "Yes, proceed", kind: "allow_once" },
          { optionId: "deny", name: "No, reject", kind: "reject_once" },
        ]}
        busy={false}
        onSelectOption={() => {}}
      />,
    );
    expect(enHtml).toContain('data-command-long="true"');
    expect(enHtml).toContain('data-command-expanded="false"');
    expect(enHtml).toContain('aria-expanded="false"');
    expect(enHtml).toContain("m8-approval-command-pre is-collapsed");
    expect(enHtml).toContain("Run command");
    expect(enHtml).toContain("Show full command");
    expect(enHtml).toContain("+4 lines");
    expect(enHtml).not.toContain("dependencies");
    expect(enHtml).not.toContain("Expand command to enable approval");
    expect(enHtml).not.toContain("m8-command-gate-note");
    const enAllow = enHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    const enDeny = enHtml.match(/<button[^>]*approval-reject_once[^>]*>/)?.[0] ?? "";
    expect(enAllow).not.toContain("disabled");
    expect(enDeny).not.toContain("disabled");

    // ZH collapsed view: enabled options, +4 行 hint, no gate note
    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <ApprovalDecisionPanel
        commandText={multiLineCmd}
        toolKind="execute"
        options={[
          { optionId: "allow", name: "允许", kind: "allow_once" },
          { optionId: "deny", name: "拒绝", kind: "reject_once" },
        ]}
        busy={false}
        onSelectOption={() => {}}
      />,
    );
    expect(zhHtml).toContain("执行命令");
    expect(zhHtml).toContain("展开完整命令");
    expect(zhHtml).toContain("+4 行");
    expect(zhHtml).not.toContain("展开命令后方可选择操作");
    expect(zhHtml).not.toContain("m8-command-gate-note");
    const zhAllow = zhHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    const zhDeny = zhHtml.match(/<button[^>]*approval-reject_once[^>]*>/)?.[0] ?? "";
    expect(zhAllow).not.toContain("disabled");
    expect(zhDeny).not.toContain("disabled");
  });

  test("28.2 SC2: toggle expands then collapses again (aria-expanded true -> false), expanding one of two pending approvals leaves the other collapsed, and CSS bounds expanded box & tray height", () => {
    const longCmdA = [
      "mkdir -p apps/web/src",
      "cat > apps/web/package.json <<'EOF'",
      '{ "name": "web-a" }',
      "EOF",
      "bun install",
    ].join("\n");
    const longCmdB = [
      "bun run scripts/check.ts \\",
      "  --input fixtures/a.json \\",
      "  --compare fixtures/b.json \\",
      "  --strict",
    ].join("\n");

    const approvalA = conversationEntrySchema.parse({
      id: "ap-a",
      projectId: "proj-1",
      seq: 1,
      createdAt: "2026-12-13T10:00:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        workItemId: "task-1",
        sessionId: "worker-1",
        requestId: "req-a",
        title: longCmdA,
        toolKind: "execute",
        options: [
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ],
        resolution: null,
      },
    }) as PendingDecisionEntry;

    const approvalB = conversationEntrySchema.parse({
      id: "ap-b",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-13T10:01:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "coord-1",
        requestId: "req-b",
        title: longCmdB,
        toolKind: "execute",
        options: [
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ],
        resolution: null,
      },
    }) as PendingDecisionEntry;

    const tray = buildDecisionsTrayViewModel({
      pendingDecisions: [approvalA, approvalB],
      workItems: [makeWorkItem({ id: "task-1", number: 1, title: "Scaffold web app" })],
    });

    const extractCardHtml = (fullHtml: string, id: string) => {
      const marker = `data-tray-decision="${id}"`;
      const start = fullHtml.indexOf(marker);
      expect(start).toBeGreaterThan(-1);
      const nextCard = fullHtml.indexOf("data-tray-decision=", start + marker.length);
      return nextCard === -1 ? fullHtml.slice(start) : fullHtml.slice(start, nextCard);
    };

    // 1. Both start collapsed
    let expandedIds: ReadonlySet<string> = new Set();
    const initialHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        initialShowAll={true}
        expandedCommandIds={expandedIds}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    const cardA0 = extractCardHtml(initialHtml, "ap-a");
    const cardB0 = extractCardHtml(initialHtml, "ap-b");
    expect(cardA0).toContain('aria-expanded="false"');
    expect(cardA0).toContain("Show full command");
    expect(cardA0).toContain("+3 lines");
    expect(cardB0).toContain('aria-expanded="false"');
    expect(cardB0).toContain("Show full command");
    expect(cardB0).toContain("+2 lines");

    // 2. Toggle approval A -> A expands (aria-expanded="true", "Hide"), B stays collapsed (aria-expanded="false")
    expandedIds = toggleExpandedCommandId(expandedIds, "ap-a");
    expect(expandedIds.has("ap-a")).toBe(true);
    expect(expandedIds.has("ap-b")).toBe(false);

    const expandedAHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        initialShowAll={true}
        expandedCommandIds={expandedIds}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    const cardA1 = extractCardHtml(expandedAHtml, "ap-a");
    const cardB1 = extractCardHtml(expandedAHtml, "ap-b");
    expect(cardA1).toContain('aria-expanded="true"');
    expect(cardA1).toContain('data-command-expanded="true"');
    expect(cardA1).toContain(">Hide<");
    expect(cardA1).toContain("is-expanded");
    expect(cardA1).toContain("bun install");
    expect(cardB1).toContain('aria-expanded="false"');
    expect(cardB1).toContain('data-command-expanded="false"');
    expect(cardB1).toContain("Show full command");
    expect(cardB1).toContain("is-collapsed");
    expect(cardB1).not.toContain("--strict");

    // 3. Toggle approval A again -> collapses back (aria-expanded true -> false), B remains collapsed
    expandedIds = toggleExpandedCommandId(expandedIds, "ap-a");
    expect(expandedIds.has("ap-a")).toBe(false);
    expect(expandedIds.has("ap-b")).toBe(false);

    const collapsedAgainHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        initialShowAll={true}
        expandedCommandIds={expandedIds}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    const cardA2 = extractCardHtml(collapsedAgainHtml, "ap-a");
    const cardB2 = extractCardHtml(collapsedAgainHtml, "ap-b");
    expect(cardA2).toContain('aria-expanded="false"');
    expect(cardA2).toContain('data-command-expanded="false"');
    expect(cardA2).toContain("Show full command");
    expect(cardA2).toContain("is-collapsed");
    expect(cardB2).toContain('aria-expanded="false"');

    // ZH toggle label expands to "收起"
    setUiLocale("zh");
    const zhExpandedHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        initialShowAll={true}
        expandedCommandIds={new Set(["ap-a"])}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    expect(extractCardHtml(zhExpandedHtml, "ap-a")).toContain(">收起<");
    expect(extractCardHtml(zhExpandedHtml, "ap-b")).toContain("展开完整命令");

    // CSS bounds expanded command box and tray list so controls cannot be clipped off-screen
    const css = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.m8-approval-command-pre\.is-expanded\s*\{[^}]*max-height:[^;]+;[^}]*overflow:\s*auto;/su);
    expect(css).toMatch(/\.m8-decisions-tray\s*\{[^}]*max-height:/su);
    expect(css).toMatch(/\.m8-decisions-tray-list\s*\{[^}]*overflow-y:\s*auto;/su);
  });

  test("29.1 SC1: worker mark renders for Claude, Codex, and an unknown profile with EN/ZH accessible names and keeps one state signal per row", () => {
    const profiles: Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
    ];
    const agents = [
      { id: "claude", name: "Claude Code" },
      { id: "codex", name: "Codex" },
    ];
    const checksByProfileId = new Map<string, ProfileCheckResult>([
      [
        "default:claude",
        profileCheckResultSchema.parse({
          profileId: "default:claude",
          auth: "authenticated",
          mcp: true,
          models: [{ id: "claude-opus-4-6", name: "Claude Opus 4.6" }],
          checkedAt: "2026-12-15T08:00:00.000Z",
        }),
      ],
      [
        "default:codex",
        profileCheckResultSchema.parse({
          profileId: "default:codex",
          auth: "authenticated",
          mcp: true,
          models: [{ id: "gpt-5.4", name: "GPT-5.4" }],
          checkedAt: "2026-12-15T08:00:00.000Z",
        }),
      ],
    ]);

    const claudeItem = makeWorkItem({
      id: "task-claude",
      number: 11,
      title: "Build API routes",
      profileId: "default:claude",
      model: "claude-opus-4-6",
      state: "working",
    });
    const codexItem = makeWorkItem({
      id: "task-codex",
      number: 12,
      title: "Add health check",
      profileId: "default:codex",
      model: "gpt-5.4",
      state: "landed",
    });
    const unknownItem = makeWorkItem({
      id: "task-unknown",
      number: 13,
      title: "Legacy task",
      profileId: "prof:removed-agent",
      state: "failed",
    });

    // EN accessible names & tooltips
    setUiLocale("en");
    const claudeRowEn = deriveTaskRowViewModel({
      workItemId: claudeItem.id,
      taskNumber: claudeItem.number,
      item: claudeItem,
      lifecycleCards: [],
      profiles,
      agents,
      checksByProfileId,
    });
    const codexRowEn = deriveTaskRowViewModel({
      workItemId: codexItem.id,
      taskNumber: codexItem.number,
      item: codexItem,
      lifecycleCards: [],
      profiles,
      agents,
      checksByProfileId,
    });
    const unknownRowEn = deriveTaskRowViewModel({
      workItemId: unknownItem.id,
      taskNumber: unknownItem.number,
      item: unknownItem,
      lifecycleCards: [],
      profiles,
      agents,
      checksByProfileId,
    });

    expect(claudeRowEn.worker.kind).toBe("claude");
    expect(claudeRowEn.worker.monogram).toBe("Cl");
    expect(claudeRowEn.worker.tooltip).toBe("Worker: Claude Code · Claude Opus 4.6");

    expect(codexRowEn.worker.kind).toBe("codex");
    expect(codexRowEn.worker.monogram).toBe("Cx");
    expect(codexRowEn.worker.tooltip).toBe("Worker: Codex · GPT-5.4");

    expect(unknownRowEn.worker.kind).toBe("unknown");
    expect(unknownRowEn.worker.resolved).toBe(false);
    expect(unknownRowEn.worker.monogram).toBeNull();
    expect(unknownRowEn.worker.tooltip).toBe("Agent worker");

    for (const [row, item, expectedKind, expectedLabel] of [
      [claudeRowEn, claudeItem, "claude", "Worker: Claude Code · Claude Opus 4.6"],
      [codexRowEn, codexItem, "codex", "Worker: Codex · GPT-5.4"],
      [unknownRowEn, unknownItem, "unknown", "Agent worker"],
    ] as const) {
      const html = renderToStaticMarkup(
        <ConversationTaskRow
          row={row}
          workItem={item}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(html).toContain('data-worker-mark="true"');
      expect(html).toContain(`data-worker-kind="${expectedKind}"`);
      expect(html).toContain(`aria-label="${expectedLabel}"`);
      expect(html).toContain(`role="tooltip">${expectedLabel}</span>`);
      // Exactly one state icon per row (worker mark does not duplicate state)
      const stateIconMatches = html.match(/class="m8-task-row-icon/g) ?? [];
      expect(stateIconMatches).toHaveLength(1);
    }

    // Task panel header shows the same worker mark and name
    const panelHtmlEn = renderToStaticMarkup(
      <TaskPanel
        workItem={claudeItem}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[claudeItem]}
        profiles={profiles}
        agents={agents}
        profileChecksByProfileId={checksByProfileId}
        activeTab="thread"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCardCallbacks}
      />,
    );
    expect(panelHtmlEn).toContain('data-task-panel-worker="true"');
    expect(panelHtmlEn).toContain('data-worker-kind="claude"');
    expect(panelHtmlEn).toContain("Claude Code · Claude Opus 4.6");

    // ZH accessible names & tooltips
    setUiLocale("zh");
    const claudeZh = resolveTaskWorkerMark({
      choice: { profileId: "default:claude", model: "claude-opus-4-6" },
      profiles,
      agents,
      checksByProfileId,
    });
    const codexZh = resolveTaskWorkerMark({
      choice: { profileId: "default:codex", model: "gpt-5.4" },
      profiles,
      agents,
      checksByProfileId,
    });
    const unknownZh = resolveTaskWorkerMark({
      choice: { profileId: "prof:removed-agent" },
      profiles,
      agents,
      checksByProfileId,
    });
    expect(claudeZh.tooltip).toBe("执行 Agent：Claude Code · Claude Opus 4.6");
    expect(codexZh.tooltip).toBe("执行 Agent：Codex · GPT-5.4");
    expect(unknownZh.tooltip).toBe("执行 Agent");
  });

  test("29.1 SC2: CSS keeps positioned .sr-only copy announcements contained and locks the viewport to one scroll area", () => {
    const stylesCss = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");

    // Viewport root cannot produce an outer page scrollbar
    expect(stylesCss).toMatch(/html,\s*body,\s*#root\s*\{[^}]*height:\s*100%;[^}]*overflow:\s*hidden;/su);
    // Shell establishes a containing block and clips descendants
    expect(shellCss).toMatch(/\.m8-app-shell\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*hidden;/su);
    // Message header actions establishes a containing block for CopyMarkdownButton's abspos .sr-only span
    expect(shellCss).toMatch(/\.m8-msg-header-actions\s*\{[^}]*position:\s*relative;/su);
    // Worker tooltip stays positioned relative to its trigger rather than escaping to body
    expect(shellCss).toMatch(/\.m8-worker-mark-trigger\s*\{[^}]*position:\s*relative;/su);
  });

  test("30.1 item 1: narrow Task rows cap status width with ellipsis and expose full status text on hover", () => {
    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(shellCss).toMatch(
      /\.m8-live-task-status\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*min-width:\s*0;[^}]*max-width:\s*40%;/su,
    );
    expect(shellCss).toMatch(/\.m8-live-task-title\s*\{[^}]*flex:\s*0\s+1\s+auto;[^}]*min-width:\s*0;/su);

    const failedItem = makeWorkItem({
      id: "task-20",
      number: 20,
      title: "Merge tag filter helpers",
      state: "failed",
      detail: "Conflict markers were left in 2 files.",
    });
    const failedCard = conversationEntrySchema.parse({
      id: "c-conflict-20",
      projectId: "proj-1",
      seq: 20,
      createdAt: "2026-12-13T10:02:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-20",
        taskNumber: 20,
        detail: "Conflict markers were left in 2 files.",
        failure: {
          kind: "conflict_markers",
          tipSha: SHA_B,
          files: ["src/records.ts", "test/records.test.ts"],
        },
      },
    }) as ConversationCardEntry;

    const row = deriveTaskRowViewModel({
      workItemId: failedItem.id,
      taskNumber: failedItem.number,
      item: failedItem,
      lifecycleCards: [failedCard.card],
      nowMs: Date.parse("2026-12-13T10:05:00.000Z"),
    });
    const html = renderToStaticMarkup(
      <ConversationTaskRow
        row={row}
        workItem={failedItem}
        disconnected={false}
        landBusy={false}
        landConfirmation={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
      />,
    );
    expect(html).toContain('title="Failed: merge conflict in src/records.ts, test/records.test.ts"');
  });

  test("30.1 items 2 & 3: WorkerMark renders button semantics, activates on Enter/Space once, and places tooltip above (flipping below near top)", () => {
    const calls: string[] = [];
    const makeKeyEvent = (key: string) => {
      let defaultPrevented = false;
      let stopped = false;
      return {
        key,
        preventDefault: () => {
          defaultPrevented = true;
        },
        stopPropagation: () => {
          stopped = true;
        },
        get defaultPrevented() {
          return defaultPrevented;
        },
        get stopped() {
          return stopped;
        },
      };
    };

    const enterEv = makeKeyEvent("Enter");
    expect(handleWorkerMarkKeyDown(enterEv, () => calls.push("enter"))).toBe(true);
    expect(enterEv.defaultPrevented).toBe(true);
    expect(enterEv.stopped).toBe(true);

    const spaceEv = makeKeyEvent(" ");
    expect(handleWorkerMarkKeyDown(spaceEv, () => calls.push("space"))).toBe(true);
    expect(spaceEv.defaultPrevented).toBe(true);
    expect(spaceEv.stopped).toBe(true);

    const tabEv = makeKeyEvent("Tab");
    expect(handleWorkerMarkKeyDown(tabEv, () => calls.push("tab"))).toBe(false);
    expect(tabEv.defaultPrevented).toBe(false);
    expect(calls).toEqual(["enter", "space"]);

    // Tooltip placement defaults to above and flips to below when near the top of the transcript
    expect(
      resolveWorkerTooltipPlacement({
        preferred: "above",
        triggerTop: 180,
        containerTop: 60,
        triggerBottom: 202,
        containerBottom: 600,
      }),
    ).toBe("above");
    expect(
      resolveWorkerTooltipPlacement({
        preferred: "above",
        triggerTop: 74,
        containerTop: 60,
        triggerBottom: 96,
        containerBottom: 600,
      }),
    ).toBe("below");

    const item = makeWorkItem({ id: "task-kb", number: 24, state: "reviewing" });
    const row = deriveTaskRowViewModel({
      workItemId: item.id,
      taskNumber: item.number,
      item,
      lifecycleCards: [],
    });
    const html = renderToStaticMarkup(
      <ConversationTaskRow
        row={row}
        workItem={item}
        disconnected={false}
        landBusy={false}
        landConfirmation={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
      />,
    );
    expect(html).toContain('<button type="button" class="m8-worker-mark m8-worker-mark-md m8-worker-mark-trigger"');
    expect(html).toContain('data-tooltip-placement="above"');

    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(shellCss).toMatch(/\.m8-worker-tooltip\s*\{[^}]*bottom:\s*calc\(100%\s*\+\s*8px\);/su);
    expect(shellCss).toMatch(
      /\.m8-worker-mark-trigger\[data-tooltip-placement="below"\]\s+\.m8-worker-tooltip\s*\{[^}]*top:\s*calc\(100%\s*\+\s*8px\);/su,
    );
  });

  test("30.1 item 5: Task row elapsed timer counts continuously across phases, waits, and stalls without resetting to 0s", () => {
    const createdAt = "2026-12-13T10:00:00.000Z";
    const phases: Array<{ label: string; item: WorkItem; nowIso: string; expected: string }> = [
      {
        label: "working(worker)",
        item: makeWorkItem({ createdAt, state: "working", phase: "worker" }),
        nowIso: "2026-12-13T10:01:30.000Z",
        expected: "1m 30s",
      },
      {
        label: "waiting(approval)",
        item: makeWorkItem({
          createdAt,
          state: "waiting",
          wait: {
            reason: "approval",
            detail: "Needs permission",
            owner: { kind: "user" },
            since: "2026-12-13T10:02:10.000Z",
            nextCheckAt: "2026-12-13T10:07:10.000Z",
          },
        }),
        nowIso: "2026-12-13T10:02:15.000Z",
        expected: "2m 15s",
      },
      {
        label: "working(stalled)",
        item: makeWorkItem({
          createdAt,
          state: "working",
          phase: "worker",
          stall: { reason: "no_activity", since: "2026-12-13T10:03:00.000Z" },
        }),
        nowIso: "2026-12-13T10:03:20.000Z",
        expected: "3m 20s",
      },
      {
        label: "working(checking)",
        item: makeWorkItem({ createdAt, state: "working", phase: "checking" }),
        nowIso: "2026-12-13T10:04:05.000Z",
        expected: "4m 5s",
      },
      {
        label: "reviewing",
        item: makeWorkItem({ createdAt, state: "reviewing" }),
        nowIso: "2026-12-13T10:05:10.000Z",
        expected: "5m 10s",
      },
      {
        label: "landing(merging)",
        item: makeWorkItem({ createdAt, state: "landing" }),
        nowIso: "2026-12-13T10:06:00.000Z",
        expected: "6m",
      },
    ];

    for (const step of phases) {
      const row = deriveTaskRowViewModel({
        workItemId: step.item.id,
        taskNumber: step.item.number,
        item: step.item,
        lifecycleCards: [],
        nowMs: Date.parse(step.nowIso),
      });
      expect(row.timeKind, step.label).toBe("elapsed");
      expect(row.elapsedLabel, step.label).toBe(step.expected);
      expect(row.elapsedLabel, `${step.label} never resets`).not.toBe("0s");
    }

    // Stall and wait durations appear in tooltips (EN & ZH) rather than replacing the main timer
    const stalledItem = phases[2]!.item;
    setUiLocale("en");
    const stalledEn = deriveTaskRowViewModel({
      workItemId: stalledItem.id,
      taskNumber: stalledItem.number,
      item: stalledItem,
      lifecycleCards: [],
      nowMs: Date.parse("2026-12-13T10:03:20.000Z"),
    });
    expect(stalledEn.elapsedLabel).toBe("3m 20s");
    expect(stalledEn.timeTitle).toContain("Stalled for 20s");
    expect(stalledEn.tooltip).toContain("Stalled for 20s");

    const waitingItem = phases[1]!.item;
    setUiLocale("zh");
    const waitingZh = deriveTaskRowViewModel({
      workItemId: waitingItem.id,
      taskNumber: waitingItem.number,
      item: waitingItem,
      lifecycleCards: [],
      nowMs: Date.parse("2026-12-13T10:02:15.000Z"),
    });
    expect(waitingZh.elapsedLabel).toBe("2 分 15 秒");
    expect(waitingZh.timeTitle).toContain("已等待 5 秒");
    expect(waitingZh.tooltip).toContain("已等待 5 秒");
  });

  test("30.1 items 6, 7 & 8: demo stub has Needs-you and Interrupted conversation rows, collapsed preview clamps to 2 lines cleanly, and index.html defines an inline icon", async () => {
    const stub = createM8StubRuntime();
    const [{ entries, pendingDecisions }, { workItems }] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
    ]);
    const timeline = buildConversationTimeline({
      entries,
      workItems,
      pendingDecisions,
      nowMs: resolveDemoClockMs(workItems, entries, Date.now()),
    });
    const taskRows = timeline.filter(
      (item): item is Extract<typeof item, { kind: "task_row" }> => item.kind === "task_row",
    );
    expect(taskRows.some(item => item.row.tone === "needs_you")).toBe(true);
    expect(taskRows.some(item => item.row.state === "interrupted")).toBe(true);

    const shellCss = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(shellCss).toMatch(
      /\.m8-approval-command-pre\.is-collapsed\s*>\s*code\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*overflow:\s*hidden;/su,
    );

    const indexHtml = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    expect(indexHtml).toContain('rel="icon"');
  });

  test("30.2 items 2 & 3: shared clock interval picks 1s for <1m live timers, slower for >=1m live timers, slow tick for finished-only rows, and null when no timed rows exist", () => {
    const nowMs = Date.parse("2026-12-15T12:32:30.000Z");

    // No rows -> no timer
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [],
        nowMs,
      }),
    ).toBeNull();

    // Queued / dependency-waiting rows show no time -> no timer
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [
          makeWorkItem({ id: "q1", number: 1, state: "queued", createdAt: "2026-12-15T12:32:20.000Z" }),
          makeWorkItem({
            id: "dep1",
            number: 2,
            state: "waiting",
            createdAt: "2026-12-15T12:32:25.000Z",
            wait: {
              reason: "dependency",
              detail: "Waiting for #1",
              owner: { kind: "coordinator" },
              since: "2026-12-15T12:32:25.000Z",
              nextCheckAt: "2026-12-15T12:37:25.000Z",
            },
          }),
        ],
        nowMs,
      }),
    ).toBeNull();

    // Live timer under 1 minute -> 1s tick
    const shortLive = makeWorkItem({
      id: "live-short",
      number: 3,
      state: "working",
      createdAt: "2026-12-15T12:32:00.000Z", // 30s elapsed
    });
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [shortLive],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_LIVE_FAST_MS);
    expect(CLOCK_TICK_LIVE_FAST_MS).toBe(1_000);

    // Boundary: 59s elapsed -> 1s; 60s elapsed -> slower live tick
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [
          makeWorkItem({
            id: "live-59s",
            number: 4,
            state: "reviewing",
            createdAt: "2026-12-15T12:31:31.000Z",
          }),
        ],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_LIVE_FAST_MS);

    const longLive = makeWorkItem({
      id: "live-long",
      number: 5,
      state: "working",
      createdAt: "2026-12-15T12:31:30.000Z", // exactly 60s elapsed
    });
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [longLive],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_LIVE_SLOW_MS);
    expect(CLOCK_TICK_LIVE_SLOW_MS).toBeGreaterThan(CLOCK_TICK_LIVE_FAST_MS);

    // Mixed short + long live timers -> fastest needed (1s)
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [longLive, shortLive],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_LIVE_FAST_MS);

    // Only finished rows (ready / landed) -> slow relative-time tick so "just now" ages to "1m ago"
    const finishedMerged = makeWorkItem({
      id: "done-1",
      number: 6,
      state: "landed",
      createdAt: "2026-12-15T12:30:00.000Z",
      landedAt: "2026-12-15T12:32:20.000Z",
    });
    const finishedReady = makeWorkItem({
      id: "ready-1",
      number: 7,
      state: "ready",
      createdAt: "2026-12-15T12:30:00.000Z",
      updatedAt: "2026-12-15T12:32:10.000Z",
    });
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [finishedMerged],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_FINISHED_MS);
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [finishedReady],
        nowMs,
      }),
    ).toBe(CLOCK_TICK_FINISHED_MS);
    expect(CLOCK_TICK_FINISHED_MS).toBeGreaterThanOrEqual(30_000);
  });

  test("30.2 item 4: live bar clears Thinking… when coordinator leaves running via m8_conversation or live session status, even if stale activity lingers", () => {
    // 1. Stale activity on an idle / closed / error coordinator must never show Thinking…
    const idleWithStaleActivity = projectConversationSchema.parse({
      projectId: "proj-1",
      coordinator: {
        profileId: "default:claude",
        sessionId: "coord-1",
        status: "idle",
        activity: { kind: "thinking" },
      },
    }).coordinator;

    const bar = buildLiveBarViewModel({
      coordinator: idleWithStaleActivity,
      workItems: [makeWorkItem({ state: "landed" })],
      pendingDecisions: [],
      disconnected: false,
    });
    expect(bar.activityText).toBeNull();
    expect(bar.visible).toBe(false);

    // 2. Live { type: "session" } transition running -> idle clears coordinator status + activity
    //    without blocking subsequent m8_conversation frames.
    let state = applyConversationSnapshot(createInitialM8ProjectState("proj-1"), {
      revision: 10,
      conversation: {
        projectId: "proj-1",
        coordinator: {
          profileId: "default:claude",
          sessionId: "coord-1",
          status: "running",
          activity: { kind: "thinking" },
        },
      },
      entries: [],
      nextBeforeSeq: null,
    });
    expect(
      buildLiveBarViewModel({
        coordinator: state.conversation?.coordinator ?? null,
        workItems: [makeWorkItem({ state: "landed" })],
        pendingDecisions: [],
      }).activityText,
    ).toBe("Thinking…");

    state = applyCoordinatorSessionStatus(state, { id: "coord-1", status: "idle" });
    expect(state.conversation?.coordinator?.status).toBe("idle");
    expect(state.conversation?.coordinator?.activity).toBeUndefined();
    const afterSessionIdleBar = buildLiveBarViewModel({
      coordinator: state.conversation?.coordinator ?? null,
      workItems: [makeWorkItem({ state: "landed" })],
      pendingDecisions: [],
    });
    expect(afterSessionIdleBar.visible).toBe(false);
    expect(afterSessionIdleBar.activityText).toBeNull();

    // Unrelated session ID leaves coordinator untouched
    const runningAgain = applyM8Frame(state, {
      type: "m8_conversation",
      revision: 11,
      conversation: {
        projectId: "proj-1",
        coordinator: {
          profileId: "default:claude",
          sessionId: "coord-1",
          status: "running",
          activity: { kind: "tool", toolKind: "read" },
        },
      },
    });
    expect(runningAgain.conversation?.coordinator?.status).toBe("running");
    const afterWorkerIdle = applyCoordinatorSessionStatus(runningAgain, {
      id: "worker-1",
      status: "idle",
    });
    expect(afterWorkerIdle.conversation?.coordinator?.status).toBe("running");

    // Subsequent m8_conversation idle frame also clears cleanly
    const afterM8Idle = applyM8Frame(afterWorkerIdle, {
      type: "m8_conversation",
      revision: 12,
      conversation: {
        projectId: "proj-1",
        coordinator: {
          profileId: "default:claude",
          sessionId: "coord-1",
          status: "idle",
        },
      },
    });
    expect(
      buildLiveBarViewModel({
        coordinator: afterM8Idle.conversation?.coordinator ?? null,
        workItems: [makeWorkItem({ state: "landed" })],
        pendingDecisions: [],
      }).visible,
    ).toBe(false);
  });

  test("30.2 item 5: start-time tooltip formats localized EN/ZH human time (with date when not today) plus stall/wait notes and never raw ISO", () => {
    const startIso = "2026-12-15T12:31:36.330Z"; // 20:31:36 in Asia/Shanghai (+08:00)
    const sameDayNow = Date.parse("2026-12-15T12:40:00.000Z");
    const nextDayNow = Date.parse("2026-12-16T01:00:00.000Z");
    const nextYearNow = Date.parse("2027-01-02T01:00:00.000Z");

    // EN formatting
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: sameDayNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_EN,
      }),
    ).toBe("Started 20:31:36");
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: nextDayNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_EN,
      }),
    ).toBe("Started Dec 15, 20:31:36");
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: nextYearNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_EN,
      }),
    ).toBe("Started Dec 15, 2026, 20:31:36");

    // ZH formatting
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: sameDayNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_ZH,
      }),
    ).toBe("开始于 20:31:36");
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: nextDayNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_ZH,
      }),
    ).toBe("开始于 12月15日 20:31:36");
    expect(
      formatTaskStartTooltip(startIso, {
        nowMs: nextYearNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_ZH,
      }),
    ).toBe("开始于 2026年12月15日 20:31:36");

    // Finished timestamp also avoids raw ISO
    expect(
      formatTaskTimestamp(startIso, {
        nowMs: sameDayNow,
        timeZone: "Asia/Shanghai",
        strings: STRINGS_EN,
      }),
    ).toBe("20:31:36");

    // deriveTaskRowViewModel never emits raw ISO in timeTitle and keeps stall/wait note
    const stalledItem = makeWorkItem({
      createdAt: startIso,
      state: "working",
      phase: "worker",
      stall: { reason: "no_activity", since: "2026-12-15T12:34:00.000Z" },
    });
    setUiLocale("en");
    const enRow = deriveTaskRowViewModel({
      workItemId: stalledItem.id,
      taskNumber: stalledItem.number,
      item: stalledItem,
      lifecycleCards: [],
      nowMs: Date.parse("2026-12-15T12:34:25.000Z"),
    });
    expect(enRow.timeTitle).toMatch(/^Started \d{2}:\d{2}:\d{2} · Stalled for 25s$/);
    expect(enRow.timeTitle).not.toContain("2026-12-15T12:31:36");

    setUiLocale("zh");
    const zhRow = deriveTaskRowViewModel({
      workItemId: stalledItem.id,
      taskNumber: stalledItem.number,
      item: stalledItem,
      lifecycleCards: [],
      nowMs: Date.parse("2026-12-15T12:34:25.000Z"),
    });
    expect(zhRow.timeTitle).toMatch(/^开始于 \d{2}:\d{2}:\d{2} · 已停滞 25 秒$/);
    expect(zhRow.timeTitle).not.toContain("2026-12-15T12:31:36");

    // Rendered Task row keeps elapsed text clean while exposing tooltip via data-time-tooltip and title
    const rowHtml = renderToStaticMarkup(
      <ConversationTaskRow
        row={enRow}
        workItem={stalledItem}
        disconnected={false}
        landBusy={false}
        landConfirmation={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
      />,
    );
    expect(rowHtml).toContain(`data-time-tooltip="${enRow.timeTitle}"`);
    expect(rowHtml).toContain(`title="${enRow.timeTitle}"`);
    expect(rowHtml).toContain(`>${enRow.timeLabel}</span>`);
  });
});
