import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  workItemSchema,
  type ConversationCardEntry,
  type ConversationEntry,
  type WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { deriveCardSupersedingMaps } from "./m8-cards.js";
import {
  buildConversationTimeline,
  computeTaskAttempt,
  deriveTaskRowViewModel,
} from "./m8-legibility.js";
import {
  getActiveMergeRefusal,
  getWorkItemStatusMeta,
  groupWorkItemsForSidebar,
} from "./m8-tasks.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationView } from "../views/ConversationView.js";
import { Sidebar } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);
const SHA_E = "e".repeat(40);

const REFUSAL_REASON =
  "Merge needs a clean checkout. Local changes in: .DS_Store. Commit, stash or remove them, then click Merge again.";

const noopCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

function makeReadyTask(overrides: Partial<WorkItem> & { candidateSha?: string } = {}): WorkItem {
  const candidateSha = overrides.candidateSha ?? SHA_D;
  return workItemSchema.parse({
    id: "task-1",
    projectId: "proj-1",
    number: 1,
    title: "Search by record ID",
    brief: "Implement record lookup",
    profileId: "default:codex",
    branch: "ygg/task-1",
    targetBranch: "main",
    featureIds: ["lookup"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:05:00.000Z",
    state: "ready",
    baseSha: SHA_A,
    tipSha: SHA_B,
    targetSha: SHA_C,
    candidateSha,
    diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
    checks: {
      outcome: "passed",
      candidateSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: "2026-12-03T09:04:00.000Z",
    },
    ...overrides,
  });
}

function makeLandRefusedEntry(
  seq: number,
  candidateSha: string,
  detail: string,
  workItemId = "task-1",
): ConversationCardEntry {
  return conversationEntrySchema.parse({
    id: `land-refused-${seq}`,
    projectId: "proj-1",
    seq,
    createdAt: "2026-12-03T09:06:00.000Z",
    kind: "card",
    card: {
      kind: "task_failed",
      workItemId,
      taskNumber: 1,
      detail,
      failure: {
        kind: "land_refused",
        candidateSha,
      },
    },
  }) as ConversationCardEntry;
}

function makeReadyCardEntry(seq: number, candidateSha: string, workItemId = "task-1"): ConversationCardEntry {
  return conversationEntrySchema.parse({
    id: `ready-${seq}`,
    projectId: "proj-1",
    seq,
    createdAt: "2026-12-03T09:05:00.000Z",
    kind: "card",
    card: {
      kind: "task_ready",
      workItemId,
      taskNumber: 1,
      candidate: {
        baseSha: SHA_A,
        tipSha: SHA_B,
        targetSha: SHA_C,
        candidateSha,
        diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
        checks: {
          outcome: "passed",
          candidateSha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: "2026-12-03T09:04:00.000Z",
        },
      },
    },
  }) as ConversationCardEntry;
}

function makeCreatedEntry(seq: number, workItemId = "task-1"): ConversationCardEntry {
  return conversationEntrySchema.parse({
    id: `created-${seq}`,
    projectId: "proj-1",
    seq,
    createdAt: "2026-12-03T09:00:00.000Z",
    kind: "card",
    card: {
      kind: "task_created",
      workItemId,
      taskNumber: 1,
      title: "Search by record ID",
      overlappingWorkItemIds: [],
    },
  }) as ConversationCardEntry;
}

afterEach(() => {
  setUiLocale("en");
});

describe("Merge refusal visibility (state & lifecycle)", () => {
  it("resolves the latest refusal for matching ready/reviewing candidate and clears on SHA change, landing, landed, or in-flight", () => {
    const task = makeReadyTask({ candidateSha: SHA_D, detail: REFUSAL_REASON });
    const olderRefusal = makeLandRefusedEntry(
      10,
      SHA_D,
      "Registered checkout has local modifications.",
    );
    const newerRefusal = makeLandRefusedEntry(12, SHA_D, REFUSAL_REASON);

    // Matching candidate shows latest refusal
    const active = getActiveMergeRefusal(task, [olderRefusal, newerRefusal]);
    expect(active).toEqual({
      candidateSha: SHA_D,
      reason: REFUSAL_REASON,
      cardEntryId: newerRefusal.id,
    });

    // Works for reviewing state too
    const reviewingTask = makeReadyTask({
      state: "reviewing",
      candidateSha: SHA_D,
      detail: REFUSAL_REASON,
    });
    expect(getActiveMergeRefusal(reviewingTask, [newerRefusal])?.reason).toBe(REFUSAL_REASON);

    // Clears while Merge click is in flight (either client inFlight flag or server state="landing")
    expect(getActiveMergeRefusal(task, [newerRefusal], { inFlight: true })).toBeNull();
    const landingTask = makeReadyTask({
      state: "landing",
      candidateSha: SHA_D,
      detail: undefined,
    });
    expect(getActiveMergeRefusal(landingTask, [newerRefusal])).toBeNull();

    // Clears when candidate SHA changes (even if old land_refused card remains in transcript)
    const newCandidateTask = makeReadyTask({
      candidateSha: SHA_E,
      detail: undefined,
    });
    expect(getActiveMergeRefusal(newCandidateTask, [olderRefusal, newerRefusal])).toBeNull();

    // Also guards against stale detail copied from the old candidate refusal
    const staleDetailNewCandidate = makeReadyTask({
      candidateSha: SHA_E,
      detail: REFUSAL_REASON,
    });
    expect(getActiveMergeRefusal(staleDetailNewCandidate, [newerRefusal])).toBeNull();

    // Clears after the Task lands
    const landedTask = workItemSchema.parse({
      ...task,
      state: "landed",
      landedAt: "2026-12-03T09:10:00.000Z",
      detail: undefined,
    });
    expect(getActiveMergeRefusal(landedTask, [newerRefusal])).toBeNull();

    // Does not misclassify host-check restart detail as a Merge refusal
    const hostRestartTask = makeReadyTask({
      candidateSha: SHA_D,
      detail:
        "The server restarted before saving a host check result. The Task is still ready. Review the candidate and run the host check again.",
    });
    expect(getActiveMergeRefusal(hostRestartTask, [])).toBeNull();
  });

  it("does not increment Attempt when Merge is refused repeatedly and sets Ready · Merge refused status", () => {
    const task = makeReadyTask({ candidateSha: SHA_D, detail: REFUSAL_REASON });
    const entries: ConversationEntry[] = [
      makeCreatedEntry(1),
      makeReadyCardEntry(2, SHA_D),
      makeLandRefusedEntry(3, SHA_D, "Local changes in: a.txt"),
      makeLandRefusedEntry(4, SHA_D, "Local changes in: b.txt"),
      makeLandRefusedEntry(5, SHA_D, REFUSAL_REASON),
    ];
    const cards = entries.map(e => (e.kind === "card" ? e.card : null)).filter(Boolean);

    expect(
      computeTaskAttempt({
        item: task,
        lifecycleCards: cards as ConversationCardEntry["card"][],
        workItemId: task.id,
      }),
    ).toBe(1);

    const row = deriveTaskRowViewModel({
      workItemId: task.id,
      taskNumber: 1,
      item: task,
      lifecycleCards: cards as ConversationCardEntry["card"][],
    });
    expect(row.attempt).toBe(1);
    expect(row.showAttempt).toBe(false);
    expect(row.statusLabel).toBe(STRINGS_EN.legibility.states.readyMergeRefused);
    expect(row.mergeRefusal?.reason).toBe(REFUSAL_REASON);

    // Status meta (Sidebar & TaskPanel header) reads "Ready · Merge refused"
    expect(getWorkItemStatusMeta(task, { entries })).toEqual({
      label: STRINGS_EN.task.status.readyMergeRefused,
      tone: "danger",
    });

    // Chinese strings
    setUiLocale("zh");
    const rowZh = deriveTaskRowViewModel({
      workItemId: task.id,
      taskNumber: 1,
      item: task,
      lifecycleCards: cards as ConversationCardEntry["card"][],
      strings: STRINGS,
    });
    expect(rowZh.statusLabel).toBe(STRINGS_ZH.legibility.states.readyMergeRefused);
    expect(getWorkItemStatusMeta(task, { entries }).label).toBe(
      STRINGS_ZH.task.status.readyMergeRefused,
    );

    // Keeps land_refused cards visible in buildConversationTimeline (not hidden/collapsed)
    const timeline = buildConversationTimeline({ entries, workItems: [task] });
    const refusedCards = timeline.filter(
      item => item.kind === "card" && item.entry.card.kind === "task_failed",
    );
    expect(refusedCards).toHaveLength(3);
  });
});

describe("Merge refusal rendering across all three surfaces (EN & ZH) and demo stub", () => {
  it("shows Merge refused and full reason in Conversation Ready row/card, Task panel Merge tab, Board rail, and Sidebar — and clears after candidate change or land", async () => {
    const stub = createM8StubRuntime();

    // 1. Trigger Merge refusal in the demo stub on Task #1 (initial candidate SHA_D)
    const initialList = await stub.m8.listWorkItems("records");
    const initialTask1 = initialList.workItems.find(item => item.id === "task-1")!;
    expect(initialTask1.state).toBe("ready");
    expect(initialTask1.candidateSha).toBe(SHA_D);

    const landRes = await stub.m8.landWorkItem("records", "task-1", {
      candidateSha: SHA_D,
    });
    expect(landRes.status).toBe("accepted");
    if (landRes.status === "accepted") {
      expect(landRes.workItem.state).toBe("ready");
      expect(landRes.workItem.detail).toBe(REFUSAL_REASON);
    }

    const [conv, itemsRes, detail1, sceneRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-1"),
      stub.api.getBoardScene("records"),
    ]);
    expect(sceneRes.status).toBe("ok");
    if (sceneRes.status !== "ok") return;
    const workItemsById = new Map(itemsRes.workItems.map(item => [item.id, item] as const));
    const refusedTask1 = workItemsById.get("task-1")!;
    expect(refusedTask1.state).toBe("ready");
    expect(refusedTask1.detail).toBe(REFUSAL_REASON);

    // Surface 1A: ConversationView (live Ready task row + uncollapsed land_refused card)
    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        pendingDecisions={conv.pendingDecisions}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={itemsRes.workItems}
        boardScene={sceneRes.scene}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convHtml).toContain(STRINGS_EN.legibility.states.readyMergeRefused);
    expect(convHtml).toContain(STRINGS_EN.cards.landRefusedTitle);
    expect(convHtml).toContain(REFUSAL_REASON);
    expect(convHtml).toContain('data-card-variant="land_refused"');

    // Surface 1B: ConversationCardView (task_ready card)
    const readyCard1 = detail1.cards.find(
      e => e.card.kind === "task_ready" && e.card.candidate.candidateSha === SHA_D,
    )!;
    const readyCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={readyCard1}
        workItemsById={workItemsById}
        cardSuperseding={deriveCardSupersedingMaps(detail1.cards)}
        callbacks={noopCallbacks}
      />,
    );
    expect(readyCardHtml).toContain('data-merge-refused="true"');
    expect(readyCardHtml).toContain(STRINGS_EN.cards.landRefusedTitle);
    expect(readyCardHtml).toContain(REFUSAL_REASON);

    // Surface 2: TaskPanel Merge tab & header status pill
    const taskPanelLandHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={refusedTask1}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
        conversationEntries={conv.entries}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(taskPanelLandHtml).toContain(STRINGS_EN.task.status.readyMergeRefused);
    expect(taskPanelLandHtml).toContain('data-merge-refused="true"');
    expect(taskPanelLandHtml).toContain(STRINGS_EN.cards.landRefusedTitle);
    expect(taskPanelLandHtml).toContain(REFUSAL_REASON);

    // Surface 3: Board rail (L0 Ready to merge + L1 Waiting for you)
    const l0Rail = buildL0RailViewModel(sceneRes.scene);
    const l0Html = renderToStaticMarkup(
      <L0AttentionRail
        rail={l0Rail}
        workItemsById={workItemsById}
        conversationEntries={conv.entries}
        onDispatchIntent={() => {}}
      />,
    );
    expect(l0Html).toContain(STRINGS_EN.task.status.readyMergeRefused);
    expect(l0Html).toContain(STRINGS_EN.cards.landRefusedTitle);
    expect(l0Html).toContain(REFUSAL_REASON);

    const l1Rail = buildL1RailViewModel(sceneRes.scene, "lookup")!;
    const l1Html = renderToStaticMarkup(
      <L1FeatureRail
        rail={l1Rail}
        mutationBusy={false}
        workItemsById={workItemsById}
        conversationEntries={conv.entries}
        onDispatchIntent={() => {}}
        onJumpToSession={() => {}}
      />,
    );
    expect(l1Html).toContain(STRINGS_EN.task.status.readyMergeRefused);
    expect(l1Html).toContain(STRINGS_EN.cards.landRefusedTitle);
    expect(l1Html).toContain(REFUSAL_REASON);

    // Sidebar status row reads "Ready · Merge refused"
    const sidebarHtml = renderToStaticMarkup(
      <Sidebar
        projects={[]}
        selectedProjectId="records"
        taskGroups={groupWorkItemsForSidebar(itemsRes.workItems)}
        conversationEntries={conv.entries}
        selectedTaskId="task-1"
        selectedFilePath={null}
        sidebarMode="expanded"
        canToggleExpandInPlace={true}
        onToggleExpandInPlace={() => {}}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        connectionStatus="Connected"
        isDemoMode={true}
        files={[]}
      />,
    );
    expect(sidebarHtml).toContain(STRINGS_EN.task.status.readyMergeRefused);

    // Chinese locale check across surfaces
    setUiLocale("zh");
    const zhTaskPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={refusedTask1}
        detail={detail1}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsRes.workItems}
        conversationEntries={conv.entries}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(zhTaskPanelHtml).toContain(STRINGS_ZH.task.status.readyMergeRefused);
    expect(zhTaskPanelHtml).toContain(STRINGS_ZH.cards.landRefusedTitle);
    expect(zhTaskPanelHtml).toContain(REFUSAL_REASON);

    const zhConvHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv.conversation}
        entries={conv.entries}
        pendingDecisions={conv.pendingDecisions}
        nextBeforeSeq={conv.nextBeforeSeq}
        loadingHistory={false}
        workItems={itemsRes.workItems}
        boardScene={sceneRes.scene}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(zhConvHtml).toContain(STRINGS_ZH.legibility.states.readyMergeRefused);
    expect(zhConvHtml).toContain(STRINGS_ZH.cards.landRefusedTitle);
    setUiLocale("en");

    // 2. Candidate SHA changes (via Rebase & retest) -> refusal clears in all three places
    const rebaseRes = await stub.m8.rebaseRetestWorkItem("records", "task-1", {
      candidateSha: SHA_D,
    });
    expect(rebaseRes.status).toBe("accepted");

    const [convAfterRebase, itemsAfterRebase, detailAfterRebase, sceneAfterRebase] =
      await Promise.all([
        stub.m8.getConversation("records"),
        stub.m8.listWorkItems("records"),
        stub.m8.getWorkItemDetail("records", "task-1"),
        stub.api.getBoardScene("records"),
      ]);
    expect(sceneAfterRebase.status).toBe("ok");
    if (sceneAfterRebase.status !== "ok") return;
    const byIdAfterRebase = new Map(itemsAfterRebase.workItems.map(i => [i.id, i] as const));
    const rebasedTask1 = byIdAfterRebase.get("task-1")!;
    expect(rebasedTask1.candidateSha).not.toBe(SHA_D);
    expect(getActiveMergeRefusal(rebasedTask1, convAfterRebase.entries)).toBeNull();

    const taskPanelAfterRebaseHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={rebasedTask1}
        detail={detailAfterRebase}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsAfterRebase.workItems}
        conversationEntries={convAfterRebase.entries}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(taskPanelAfterRebaseHtml).not.toContain('data-merge-refused="true"');
    expect(taskPanelAfterRebaseHtml).not.toContain(STRINGS_EN.task.status.readyMergeRefused);

    const l0AfterRebaseHtml = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(sceneAfterRebase.scene)}
        workItemsById={byIdAfterRebase}
        conversationEntries={convAfterRebase.entries}
        onDispatchIntent={() => {}}
      />,
    );
    expect(l0AfterRebaseHtml).not.toContain('data-work-item-id="task-1" data-merge-refused="true"');
    expect(l0AfterRebaseHtml).not.toContain(REFUSAL_REASON);

    // 3. Task lands -> refusal does not show
    const landedRes = await stub.m8.landWorkItem("records", "task-1", {
      candidateSha: rebasedTask1.candidateSha!,
    });
    expect(landedRes.status).toBe("accepted");
    if (landedRes.status === "accepted") {
      expect(landedRes.workItem.state).toBe("landed");
    }

    const [convAfterLand, itemsAfterLand, detailAfterLand] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-1"),
    ]);
    const landedTask1 = itemsAfterLand.workItems.find(i => i.id === "task-1")!;
    expect(getActiveMergeRefusal(landedTask1, convAfterLand.entries)).toBeNull();

    const taskPanelAfterLandHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={landedTask1}
        detail={detailAfterLand}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={itemsAfterLand.workItems}
        conversationEntries={convAfterLand.entries}
        activeTab="land"
        onChangeTab={() => {}}
        onBoardMode={false}
        onClose={() => {}}
        onSendMessage={async () => {}}
        onCancel={async () => {}}
        onDiscard={async () => {}}
        onRebaseRetest={async () => {}}
        onLand={async () => ({ status: "accepted" })}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(taskPanelAfterLandHtml).not.toContain('data-merge-refused="true"');
    expect(taskPanelAfterLandHtml).not.toContain(STRINGS_EN.task.status.readyMergeRefused);
  });
});
