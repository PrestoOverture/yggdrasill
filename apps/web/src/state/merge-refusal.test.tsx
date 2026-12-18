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
  formatMergeRefusalReason,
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
  "The checkout has local files in .DS_Store. Move these files out of the checkout, then click Merge again.";
const REFUSAL_REASON_ZH =
  "项目文件夹中有本地文件 .DS_Store。把这些文件移出项目文件夹后，再点一次合并。";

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

    // Chinese locale check across surfaces (no English refusal text leaks in ZH)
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
    expect(zhTaskPanelHtml).toContain(REFUSAL_REASON_ZH);
    expect(zhTaskPanelHtml).not.toContain(REFUSAL_REASON);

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
    expect(zhConvHtml).toContain(REFUSAL_REASON_ZH);
    expect(zhConvHtml).not.toContain(REFUSAL_REASON);

    const zhReadyCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={readyCard1}
        workItemsById={workItemsById}
        cardSuperseding={deriveCardSupersedingMaps(detail1.cards)}
        callbacks={noopCallbacks}
      />,
    );
    expect(zhReadyCardHtml).toContain(REFUSAL_REASON_ZH);
    expect(zhReadyCardHtml).not.toContain(REFUSAL_REASON);

    const zhLandRefusedCard = conv.entries
      .filter(
        (e): e is ConversationCardEntry =>
          e.kind === "card" &&
          e.card.kind === "task_failed" &&
          e.card.workItemId === "task-1" &&
          e.card.failure?.kind === "land_refused",
      )
      .at(-1)!;
    const zhLandRefusedCardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={zhLandRefusedCard}
        workItemsById={workItemsById}
        callbacks={noopCallbacks}
      />,
    );
    expect(zhLandRefusedCardHtml).toContain(REFUSAL_REASON_ZH);
    expect(zhLandRefusedCardHtml).not.toContain(REFUSAL_REASON);

    const zhL0Html = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(sceneRes.scene)}
        workItemsById={workItemsById}
        conversationEntries={conv.entries}
        onDispatchIntent={() => {}}
      />,
    );
    expect(zhL0Html).toContain(REFUSAL_REASON_ZH);
    expect(zhL0Html).not.toContain(REFUSAL_REASON);
    // Task #35 also uses structured local_changes (hasTracked: true) in ZH on Board rail
    expect(zhL0Html).toContain("项目文件夹在 src/edit.ts 有本地改动。提交或移走这些改动后，再点一次合并。");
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

  it("formats every structured refusal kind in EN and ZH with verbatim paths/branches, >5 path truncation, and fallback for other/missing kind", () => {
    const serverFallback = "Server fallback reason text.";

    // 1. local_changes (tracked)
    const trackedEn = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: ["package.json", "src/app.ts"], hasTracked: true },
        reason: serverFallback,
      },
      "en",
    );
    const trackedZh = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: ["package.json", "src/app.ts"], hasTracked: true },
        reason: serverFallback,
      },
      "zh",
    );
    expect(trackedEn).toContain("package.json, src/app.ts");
    expect(trackedEn).toContain("Commit or move these changes");
    expect(trackedZh).toContain("package.json、src/app.ts");
    expect(trackedZh).toContain("提交或移走这些改动后，再点一次合并");

    // 2. local_changes (untracked)
    const untrackedEn = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: [".DS_Store"], hasTracked: false },
        reason: serverFallback,
      },
      "en",
    );
    const untrackedZh = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: [".DS_Store"], hasTracked: false },
        reason: serverFallback,
      },
      "zh",
    );
    expect(untrackedEn).toContain(".DS_Store");
    expect(untrackedEn).toContain("Move these files out of the checkout");
    expect(untrackedZh).toContain(".DS_Store");
    expect(untrackedZh).toContain("把这些文件移出项目文件夹后，再点一次合并");

    // 3. ignored_overlap
    const ignoredEn = formatMergeRefusalReason(
      {
        refusal: { kind: "ignored_overlap", paths: ["dist/bundle.js"] },
        reason: serverFallback,
      },
      "en",
    );
    const ignoredZh = formatMergeRefusalReason(
      {
        refusal: { kind: "ignored_overlap", paths: ["dist/bundle.js"] },
        reason: serverFallback,
      },
      "zh",
    );
    expect(ignoredEn).toContain("dist/bundle.js");
    expect(ignoredEn).toContain("ignored local files");
    expect(ignoredZh).toContain("dist/bundle.js");
    expect(ignoredZh).toContain("被忽略的本地文件");

    // 4. wrong_branch (named branch & detached HEAD)
    const branchEn = formatMergeRefusalReason(
      {
        refusal: { kind: "wrong_branch", currentBranch: "feature/wip", expectedBranch: "main" },
        reason: serverFallback,
      },
      "en",
    );
    const branchZh = formatMergeRefusalReason(
      {
        refusal: { kind: "wrong_branch", currentBranch: "feature/wip", expectedBranch: "main" },
        reason: serverFallback,
      },
      "zh",
    );
    expect(branchEn).toContain("feature/wip");
    expect(branchEn).toContain("main");
    expect(branchZh).toBe("项目文件夹当前在 feature/wip 分支，切到 main 后再点合并。");

    const detachedEn = formatMergeRefusalReason(
      {
        refusal: { kind: "wrong_branch", expectedBranch: "main" },
        reason: serverFallback,
      },
      "en",
    );
    const detachedZh = formatMergeRefusalReason(
      {
        refusal: { kind: "wrong_branch", expectedBranch: "main" },
        reason: serverFallback,
      },
      "zh",
    );
    expect(detachedEn).toContain("not on a branch");
    expect(detachedEn).toContain("main");
    expect(detachedZh).toContain("不在任何分支上");
    expect(detachedZh).toContain("main");

    // 5. git_operation
    const gitOpEn = formatMergeRefusalReason(
      { refusal: { kind: "git_operation" }, reason: serverFallback },
      "en",
    );
    const gitOpZh = formatMergeRefusalReason(
      { refusal: { kind: "git_operation" }, reason: serverFallback },
      "zh",
    );
    expect(gitOpEn).toContain("Finish the Git operation");
    expect(gitOpZh).toContain("Git 操作");

    // 6. hidden_index
    const hiddenEn = formatMergeRefusalReason(
      { refusal: { kind: "hidden_index", paths: ["config/local.json"] }, reason: serverFallback },
      "en",
    );
    const hiddenZh = formatMergeRefusalReason(
      { refusal: { kind: "hidden_index", paths: ["config/local.json"] }, reason: serverFallback },
      "zh",
    );
    expect(hiddenEn).toContain("config/local.json");
    expect(hiddenEn).toContain("skips changes");
    expect(hiddenZh).toContain("config/local.json");
    expect(hiddenZh).toContain("跳过");

    // 7. conflicts
    const conflictsEn = formatMergeRefusalReason(
      { refusal: { kind: "conflicts", paths: ["src/index.ts", "README.md"] }, reason: serverFallback },
      "en",
    );
    const conflictsZh = formatMergeRefusalReason(
      { refusal: { kind: "conflicts", paths: ["src/index.ts", "README.md"] }, reason: serverFallback },
      "zh",
    );
    expect(conflictsEn).toContain("src/index.ts, README.md");
    expect(conflictsEn).toContain("Git conflicts");
    expect(conflictsZh).toContain("src/index.ts、README.md");
    expect(conflictsZh).toContain("Git 冲突");

    // 8. recovery_needed (with paths and without paths)
    const recoveryWithPathsEn = formatMergeRefusalReason(
      { refusal: { kind: "recovery_needed", paths: ["src/a.ts", "src/b.ts"] }, reason: serverFallback },
      "en",
    );
    const recoveryWithPathsZh = formatMergeRefusalReason(
      { refusal: { kind: "recovery_needed", paths: ["src/a.ts", "src/b.ts"] }, reason: serverFallback },
      "zh",
    );
    expect(recoveryWithPathsEn).toContain("interrupted");
    expect(recoveryWithPathsEn).toContain("src/a.ts, src/b.ts");
    expect(recoveryWithPathsZh).toContain("中断");
    expect(recoveryWithPathsZh).toContain("src/a.ts、src/b.ts");

    const recoveryNoPathsZh = formatMergeRefusalReason(
      { refusal: { kind: "recovery_needed" }, reason: serverFallback },
      "zh",
    );
    expect(recoveryNoPathsZh).toContain("中断");
    expect(recoveryNoPathsZh).toContain("分支");

    // 9. candidate_changed
    const candEn = formatMergeRefusalReason(
      { refusal: { kind: "candidate_changed" }, reason: serverFallback },
      "en",
    );
    const candZh = formatMergeRefusalReason(
      { refusal: { kind: "candidate_changed" }, reason: serverFallback },
      "zh",
    );
    expect(candEn).toContain("newer candidate");
    expect(candZh).toContain("新的候选提交");

    // 10. >5 paths + server `more` count -> first 5 paths + "and N more" / "等另外 N 个"
    const sevenPaths = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts"];
    const truncatedEn = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: sevenPaths, more: 3, hasTracked: true },
        reason: serverFallback,
      },
      "en",
    );
    const truncatedZh = formatMergeRefusalReason(
      {
        refusal: { kind: "local_changes", paths: sevenPaths, more: 3, hasTracked: true },
        reason: serverFallback,
      },
      "zh",
    );
    expect(truncatedEn).toContain("a.ts, b.ts, c.ts, d.ts, e.ts and 5 more");
    expect(truncatedEn).not.toContain("f.ts");
    expect(truncatedZh).toContain("a.ts、b.ts、c.ts、d.ts、e.ts 等另外 5 个");
    expect(truncatedZh).not.toContain("f.ts");

    // 11. `other` and missing `kind` fall back to server `reason`
    expect(
      formatMergeRefusalReason({ refusal: { kind: "other" }, reason: serverFallback }, "en"),
    ).toBe(serverFallback);
    expect(
      formatMergeRefusalReason({ refusal: { kind: "other" }, reason: serverFallback }, "zh"),
    ).toBe(serverFallback);
    expect(
      formatMergeRefusalReason({ refusal: undefined, reason: serverFallback }, "zh"),
    ).toBe(serverFallback);
    expect(
      formatMergeRefusalReason({ refusal: {}, reason: serverFallback }, "zh"),
    ).toBe(serverFallback);
  });
});
