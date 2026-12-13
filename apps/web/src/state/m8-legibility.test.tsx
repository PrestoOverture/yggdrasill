import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  projectConversationSchema,
  type ConversationCardEntry,
  type ConversationEntry,
  type PendingDecisionEntry,
  type ProjectConversationResponse,
  type WorkItem,
  workItemCandidateSchema,
  workItemSchema,
} from "@ygg/protocol";
import { setUiLocale, STRINGS } from "../i18n/strings.js";
import {
  analyzeApprovalCommand,
  buildConversationTimeline,
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
  deriveTaskRowViewModel,
  formatRelativeTimeAgo,
  isLiveWorkItemForTimer,
  resolveDemoClockMs,
  resolveMergeConflictDisplay,
} from "./m8-legibility.js";
import {
  applyConversationRefresh,
  applyConversationSnapshot,
  applyM8Frame,
  applyRestConversationEntry,
  createInitialM8ProjectState,
} from "./m8-store.js";
import { ApprovalDecisionPanel } from "../views/M8DecisionControls.js";
import { ConversationView } from "../views/ConversationView.js";
import { ConversationCardView } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationLiveBar, PendingDecisionsTray } from "../views/PendingDecisionsTray.js";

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

  test("SC2: Pending-decisions tray orders oldest first, collapses overflow, gates >2-line approval commands until expanded, and avoids HTML injection", () => {
    const shortCommand = "git status --short\ngit diff --stat";
    const longCommand = [
      "bun test apps/web/src/state/m8-legibility.test.tsx",
      "bun run typecheck",
      "bun run build && echo <script>alert(1)</script>",
    ].join("\n");

    expect(analyzeApprovalCommand(shortCommand).isLong).toBe(false);
    expect(analyzeApprovalCommand(longCommand).isLong).toBe(true);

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

    // Long command: options MUST be disabled before expansion, and enabled after expand
    const longLockedHtml = renderToStaticMarkup(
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
    expect(longLockedHtml).toContain('data-command-long="true"');
    expect(longLockedHtml).toContain('data-command-expanded="false"');
    expect(longLockedHtml).toContain("Expand command to enable approval");
    expect(longLockedHtml).not.toContain("<script>");
    const allowBtnLocked = longLockedHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    expect(allowBtnLocked).toContain("disabled");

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
    // Escaped plain text (never dangerous HTML injection)
    expect(longExpandedHtml).not.toContain("<script>");
    expect(longExpandedHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    const allowBtnUnlocked = longExpandedHtml.match(/<button[^>]*approval-allow_once[^>]*>/)?.[0] ?? "";
    expect(allowBtnUnlocked).not.toContain("disabled");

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
});
