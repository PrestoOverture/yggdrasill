import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ConversationCardEntry,
  ConversationEntry,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale } from "../i18n/strings.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import {
  ConversationCardView,
  type CardActionCallbacks,
} from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { deriveCardSupersedingMaps } from "./m8-cards.js";
import { deriveTaskRowViewModel } from "./m8-legibility.js";
import { getActiveMergeRebuild, getLatestTaskRebuildingByWorkItem } from "./m8-tasks.js";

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

describe("Merge rebuild notice when target branch moved (task_rebuilding)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  test("resolves active merge rebuild from latest task_rebuilding card or detail fallback and clears once a newer task_ready/task_landed arrives", () => {
    const baseTask: WorkItem = {
      id: "task-19",
      projectId: "records",
      number: 19,
      title: "Add empty-query lookup tests",
      brief: "Add tests.",
      profileId: "default:claude",
      branch: "ygg/task-19",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:10:00.000Z",
      state: "working",
      phase: "integrating",
      detail: "Rebuilding and checking on the current target",
    };

    const rebuildingCard: ConversationCardEntry = {
      id: "card-rebuild-1",
      projectId: "records",
      seq: 30,
      createdAt: "2026-12-03T09:10:00.000Z",
      kind: "card",
      card: {
        kind: "task_rebuilding",
        workItemId: "task-19",
        taskNumber: 19,
        refusedCandidateSha: "9".repeat(40),
        newTargetSha: "e".repeat(40),
        detail: "The target branch moved. Rebuilding and retesting on the new target.",
      },
    };

    const latestMap = getLatestTaskRebuildingByWorkItem([rebuildingCard]);
    expect(latestMap.get("task-19")?.cardEntryId).toBe("card-rebuild-1");
    expect(latestMap.get("task-19")?.refusedCandidateSha).toBe("9".repeat(40));

    const activeFromMap = getActiveMergeRebuild(baseTask, undefined, {
      latestTaskRebuildingByWorkItem: latestMap,
    });
    expect(activeFromMap).toEqual({
      targetBranch: "main",
      detail: "The target branch moved. Rebuilding and retesting on the new target.",
      refusedCandidateSha: "9".repeat(40),
      newTargetSha: "e".repeat(40),
      cardEntryId: "card-rebuild-1",
    });

    const activeFromEntries = getActiveMergeRebuild(baseTask, [rebuildingCard]);
    expect(activeFromEntries).toEqual(activeFromMap);

    // Detail fallback works even before conversation entries include the card
    const fallbackActive = getActiveMergeRebuild(baseTask, []);
    expect(fallbackActive?.targetBranch).toBe("main");

    // Once a newer task_ready card arrives after task_rebuilding, latestMap clears
    const newerReady: ConversationCardEntry = {
      id: "card-ready-2",
      projectId: "records",
      seq: 31,
      createdAt: "2026-12-03T09:11:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-19",
        taskNumber: 19,
        candidate: {
          baseSha: "a".repeat(40),
          tipSha: "b".repeat(40),
          targetSha: "e".repeat(40),
          candidateSha: "f".repeat(40),
          diffStat: " 1 file changed",
          checks: { outcome: "unavailable", candidateSha: "f".repeat(40) },
        },
      },
    };
    const clearedMap = getLatestTaskRebuildingByWorkItem([rebuildingCard, newerReady]);
    expect(clearedMap.has("task-19")).toBe(false);
    expect(
      getActiveMergeRebuild(
        {
          ...baseTask,
          state: "ready",
          baseSha: "a".repeat(40),
          tipSha: "b".repeat(40),
          targetSha: "e".repeat(40),
          candidateSha: "f".repeat(40),
          diffStat: " 1 file changed",
          checks: { outcome: "unavailable", candidateSha: "f".repeat(40) },
        },
        undefined,
        { latestTaskRebuildingByWorkItem: clearedMap },
      ),
    ).toBeNull();
  });

  test("shows rebuild notice next to where Merge was on all 4 surfaces (Conversation row, Ready card, Task panel Merge tab, Board rail) in EN and ZH via demo stub", async () => {
    const stub = createM8StubRuntime();
    const initialList = await stub.m8.listWorkItems("records");
    const task19Before = initialList.workItems.find(w => w.id === "task-19")!;
    expect(task19Before.state).toBe("ready");
    expect(task19Before.candidateSha).toBeDefined();

    // Clicking Merge on demo Task #19 simulates a moved target branch -> task_rebuilding
    const landResult = await stub.m8.landWorkItem("records", "task-19", {
      candidateSha: task19Before.candidateSha!,
    });
    expect(landResult.status).toBe("accepted");
    if (landResult.status !== "accepted") throw new Error("Expected accepted");
    expect(landResult.workItem.state).toBe("working");

    const [{ entries }, { workItems }, detail, boardSceneRes] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-19"),
      stub.api.getBoardScene("records"),
    ]);
    if (boardSceneRes.status !== "ok") throw new Error("Expected board scene");

    const remembered = workItems.find(w => w.id === "task-19")!;
    expect(remembered.state).toBe("working");
    expect(remembered.pendingMerge).toBeDefined();
    // Below: a card and a Task from a server that does not remember the click.
    const { pendingMerge: _remembered, ...rebuildingTask } = remembered;
    for (const entry of entries) {
      if (entry.kind === "card" && entry.card.kind === "task_rebuilding") delete entry.card.mergeRemembered;
    }
    const readyCardEntry = entries.find(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" &&
        entry.card.kind === "task_ready" &&
        entry.card.workItemId === "task-19",
    )!;
    expect(readyCardEntry).toBeDefined();
    expect(
      entries.some(
        entry =>
          entry.kind === "card" &&
          entry.card.kind === "task_rebuilding" &&
          entry.card.workItemId === "task-19",
      ),
    ).toBe(true);

    const workItemsById = new Map(workItems.map(item => [item.id, item.id === "task-19" ? rebuildingTask : item] as const));
    const cardSuperseding = deriveCardSupersedingMaps(entries);
    const profiles = (await stub.api.listProfiles()).data;

    const assertSurfaces = (locale: "en" | "zh", expectedNotice: string, expectedStatus: string) => {
      setUiLocale(locale);

      // 1. Conversation Task row
      const task19Cards = entries
        .filter(
          (entry): entry is ConversationCardEntry =>
            entry.kind === "card" &&
            "workItemId" in entry.card &&
            entry.card.workItemId === "task-19",
        )
        .map(entry => entry.card);
      const task19Row = deriveTaskRowViewModel({
        workItemId: "task-19",
        taskNumber: 19,
        item: rebuildingTask,
        createdAt: rebuildingTask.createdAt,
        lifecycleCards: task19Cards,
        profiles,
      });
      expect(task19Row.statusLabel).toBe(expectedStatus);
      expect(task19Row.mergeRebuild?.targetBranch).toBe("main");
      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={task19Row}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-merge-rebuilding="true"');
      expect(rowHtml).toContain(expectedNotice);

      // 2. Conversation Ready card
      const readyCardHtml = renderToStaticMarkup(
        <ConversationCardView
          entry={readyCardEntry}
          workItemsById={workItemsById}
          cardSuperseding={cardSuperseding}
          callbacks={noopCallbacks}
        />,
      );
      expect(readyCardHtml).toContain('data-merge-rebuilding="true"');
      expect(readyCardHtml).toContain(expectedNotice);

      // 3. Task panel Merge tab
      const taskPanelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={rebuildingTask}
          detail={detail as WorkItemDetailResponse}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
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
      expect(taskPanelHtml).toContain('data-merge-rebuilding="true"');
      expect(taskPanelHtml).toContain(expectedNotice);
      expect(taskPanelHtml).toContain(expectedStatus);

      // 4a. Board rail L0 (Ready to merge section)
      const l0Html = renderToStaticMarkup(
        <L0AttentionRail
          rail={buildL0RailViewModel(boardSceneRes.scene)}
          workItemsById={workItemsById}
          conversationEntries={entries as ConversationEntry[]}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l0Html).toContain('data-board-m8-card="rebuilding"');
      expect(l0Html).toContain('data-work-item-id="task-19"');
      expect(l0Html).toContain('data-merge-rebuilding="true"');
      expect(l0Html).toContain(expectedNotice);

      // 4b. Board rail L1 (feature rail for "lookup")
      const l1Vm = buildL1RailViewModel(boardSceneRes.scene, "lookup")!;
      const l1Html = renderToStaticMarkup(
        <L1FeatureRail
          rail={l1Vm}
          mutationBusy={false}
          workItemsById={workItemsById}
          conversationEntries={entries as ConversationEntry[]}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      expect(l1Html).toContain('data-merge-rebuilding="true"');
      expect(l1Html).toContain(expectedNotice);
    };

    assertSurfaces(
      "en",
      "main moved since this was checked. Rebuilding and retesting; click Merge again when it&#x27;s ready.",
      "Rebuilding",
    );
    assertSurfaces(
      "zh",
      "上次检查后 main 分支已有新提交，正在重建并重新测试；就绪后再点击“合并”。",
      "正在重建",
    );
  });
});
