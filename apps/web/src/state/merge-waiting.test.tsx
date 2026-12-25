import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { MergeFallback, WorkItem, WorkItemDetailResponse } from "@ygg/protocol";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board-scene.js";
import { computeTaskAttempt, deriveTaskRowViewModel } from "./m8-legibility.js";
import { getWorkItemActions, groupWorkItemsForSidebar } from "./m8-tasks.js";
import { mergeFallbackText } from "./pending-merge.js";
import { readyLines } from "./waiting.js";

const callbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onTakeBackMerge: async () => {},
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

/** #19 rebuilds, #18 waits for it, #14 fell back. */
async function waitingDemo() {
  const stub = createM8StubRuntime({ merge: "waiting" });
  const [{ workItems }, { entries }, board] = await Promise.all([
    stub.m8.listWorkItems("records"),
    stub.m8.getConversation("records"),
    stub.api.getBoardScene("records"),
  ]);
  if (board.status !== "ok") throw new Error("Expected a Board scene");
  const item = (number: number) => workItems.find(task => task.number === number)!;
  return { stub, workItems, entries, scene: board.scene, item, byId: new Map(workItems.map(task => [task.id, task])) };
}

const row = (item: WorkItem) => renderToStaticMarkup(
  <ConversationTaskRow
    row={deriveTaskRowViewModel({
      workItemId: item.id, taskNumber: item.number, item, createdAt: item.createdAt, lifecycleCards: [], profiles: [],
    })}
    workItem={item}
    disconnected={false}
    landBusy={false}
    landConfirmation={null}
    onOpenTask={() => {}}
    onLandClick={() => {}}
    onConfirmLand={() => {}}
    onCancelLand={() => {}}
    onTakeBack={async () => {}}
  />,
);

const panel = (item: WorkItem, detail: WorkItemDetailResponse, activeTab: "thread" | "land") => renderToStaticMarkup(
  <TaskPanel
    workItem={item}
    detail={detail}
    detailLoading={false}
    detailError={null}
    workerEvents={[]}
    workItems={[item]}
    activeTab={activeTab}
    onChangeTab={() => {}}
    onBoardMode={false}
    onClose={() => {}}
    onSendMessage={async () => {}}
    onCancel={async () => {}}
    onDiscard={async () => {}}
    onRebaseRetest={async () => {}}
    onLand={async () => ({ status: "accepted" })}
    cardCallbacks={callbacks}
  />,
);

const MERGE_BUTTON = /<button[^>]*class="btn [^>]*>(Merge|合并)<\/button>/;

describe("a Merge that waits for its rebuild", () => {
  afterEach(() => setUiLocale("en"));

  test("the Task row says so quietly, offers Take back and no Merge", async () => {
    const { item } = await waitingDemo();
    const rebuilding = row(item(19));
    expect(rebuilding).toContain("Merges when checks pass<");
    expect(rebuilding).toContain('data-take-back="task-19"');
    expect(rebuilding).not.toMatch(MERGE_BUTTON);
    expect(rebuilding).not.toContain("click Merge again");

    const behind = row(item(18));
    expect(behind).toContain("Merges when checks pass, after #19");
    expect(behind).not.toContain('data-task-tone="ready"');
    expect(behind).not.toMatch(MERGE_BUTTON);

    setUiLocale("zh");
    expect(row(item(19))).toContain(STRINGS_ZH.mergeWait.line);
  });

  test("the sidebar groups it as working, not Ready or needing the person", async () => {
    const { workItems } = await waitingDemo();
    const groups = groupWorkItemsForSidebar(workItems);
    expect(groups.working.map(task => task.number)).toEqual(expect.arrayContaining([18, 19]));
    expect([...groups.ready, ...groups.needsYou].map(task => task.number)).not.toEqual(expect.arrayContaining([18]));
  });

  test("the tray keeps its line, with Take back instead of Merge", async () => {
    const { workItems, entries, item } = await waitingDemo();
    const lines = readyLines(workItems);
    expect(lines.map(task => task.number)).toEqual(expect.arrayContaining([14, 18, 19]));
    const html = renderToStaticMarkup(
      <ReadyTaskLines
        items={[item(18), item(19)]}
        entries={entries}
        disconnected={false}
        landBusyTaskId={null}
        confirmation={null}
        error={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
        onTakeBack={async () => {}}
      />,
    );
    expect(html).toContain("Merges when checks pass, after #19");
    expect(html.match(/data-take-back=/g)).toHaveLength(2);
    expect(html).not.toMatch(MERGE_BUTTON);
  });

  test("the Task panel says so on both tabs and offers nothing that would merge or rebuild", async () => {
    const { stub, item } = await waitingDemo();
    for (const number of [18, 19]) {
      const task = item(number);
      const detail = await stub.m8.getWorkItemDetail("records", task.id);
      for (const tab of ["thread", "land"] as const) {
        const html = panel(task, detail, tab);
        expect(html).toContain("Merges when checks pass");
        expect(html).toContain(`>${STRINGS_EN.mergeWait.status}<`);
        expect(html).toContain(`data-take-back="${task.id}"`);
        expect(html).not.toMatch(MERGE_BUTTON);
        expect(html).not.toContain(STRINGS_EN.cards.rebaseRetestButton);
      }
    }
    expect(getWorkItemActions({ ...item(18), baseBehindBy: 2 } as WorkItem)).toMatchObject({
      canLand: false, canRebaseRetest: false, canRunHostCheck: false,
    });
  });

  test("the Board rail moves it out of Ready and offers Take back", async () => {
    const { scene, byId, entries } = await waitingDemo();
    const html = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(scene)}
        workItemsById={byId}
        conversationEntries={entries}
        onDispatchIntent={() => {}}
        onTakeBack={async () => {}}
      />,
    );
    const ready = html.slice(html.indexOf('data-board-section="ready-to-merge"'), html.indexOf('data-board-section="waiting-merge"'));
    const waiting = html.slice(html.indexOf('data-board-section="waiting-merge"'));
    expect(ready).not.toContain('data-work-item-id="task-18"');
    expect(ready).not.toContain('data-work-item-id="task-19"');
    expect(ready).toContain('data-merge-fallback="checks_incomplete"');
    expect(waiting).toContain('data-take-back="task-18"');
    expect(waiting).toContain('data-take-back="task-19"');

    const feature = buildL1RailViewModel(scene, "lookup")!;
    const l1 = renderToStaticMarkup(
      <L1FeatureRail
        rail={feature}
        mutationBusy={false}
        workItemsById={byId}
        conversationEntries={entries}
        onDispatchIntent={() => {}}
        onJumpToSession={() => {}}
        onTakeBack={async () => {}}
      />,
    );
    // #19 rebuilds under "Working now"; #18 has its own line. Neither waits for the person.
    expect(l1.match(/data-take-back="task-19"/g)).toHaveLength(1);
    expect(l1.match(/data-take-back="task-18"/g)).toHaveLength(1);
    expect(l1).not.toContain('data-board-m8-card="ready" data-work-item-id="task-18"');
  });
});

describe("after the click ended", () => {
  afterEach(() => setUiLocale("en"));

  test("Merge is back with one line why", async () => {
    const { item, stub } = await waitingDemo();
    const task = item(14);
    const why = "Didn&#x27;t merge by itself: some checks were skipped or couldn&#x27;t run.";
    expect(row(task)).toContain(why);
    expect(row(task)).toMatch(MERGE_BUTTON);
    const detail = await stub.m8.getWorkItemDetail("records", task.id);
    expect(panel(task, detail, "land")).toContain(why);
    expect(panel(task, detail, "land")).toMatch(MERGE_BUTTON);
  });

  test("every code has its words in both languages, and a take-back needs none", () => {
    for (const code of Object.keys(STRINGS_EN.mergeWait.reasons)) {
      const fallback = { code, reason: "server text", at: "2026-12-26T00:00:00.000Z" } as MergeFallback;
      expect(mergeFallbackText(fallback, STRINGS_EN)).not.toContain("server text");
      expect(mergeFallbackText(fallback, STRINGS_ZH)).toContain("没有自动合并");
    }
    expect(mergeFallbackText({ code: "taken_back", reason: "x", at: "2026-12-26T00:00:00.000Z" })).toBeNull();
    expect(STRINGS_ZH.mergeWait.reasons.not_approved).toContain("主 Agent");
  });
});

describe("taking the click back", () => {
  test("the demo ends the wait, frees the click behind it, and refuses a second take-back", async () => {
    const { stub, item } = await waitingDemo();
    const taken = await stub.m8.takeBackMerge("records", "task-19");
    expect(taken.pendingMerge).toBeUndefined();
    expect(taken.mergeFallback?.code).toBe("taken_back");
    const behind = (await stub.m8.listWorkItems("records")).workItems.find(task => task.id === item(18).id)!;
    expect(behind.pendingMerge?.afterTaskNumber).toBeUndefined();
    await expect(stub.m8.takeBackMerge("records", "task-19")).rejects.toMatchObject({ code: "no_pending_merge" });
    await expect(stub.m8.takeBackMerge("records", "task-7")).rejects.toMatchObject({ code: "merge_started" });
  });

  test("the client posts without a body and keeps the refusal code", async () => {
    const { item } = await waitingDemo();
    const originalFetch = globalThis.fetch;
    const calls: { url: string; init: RequestInit }[] = [];
    let response = Response.json(item(19));
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return response;
    }) as unknown as typeof fetch;
    try {
      const client = createHttpM8Client("token");
      expect((await client.takeBackMerge("records", "task-19")).id).toBe("task-19");
      expect(calls[0]!.url).toContain("/api/projects/records/tasks/task-19/land/take-back");
      expect(calls[0]!.init.method).toBe("POST");
      expect(calls[0]!.init.body).toBeUndefined();
      response = Response.json({ error: "The merge has already started", code: "merge_started" }, { status: 409 });
      await expect(client.takeBackMerge("records", "task-19")).rejects.toMatchObject({ status: 409, code: "merge_started" });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("the demo URL asks for the waiting states", () => {
    expect(parseDemoConfig("?demo=m8&merge=waiting")?.board).toEqual({ merge: "waiting" });
  });
});

test("a remembered rebuild is no new attempt; one that needs another click still is", () => {
  const cards = (mergeRemembered?: true) => [
    { kind: "task_ready" },
    { kind: "task_rebuilding", ...(mergeRemembered && { mergeRemembered }) },
    { kind: "task_ready" },
  ] as unknown as Parameters<typeof computeTaskAttempt>[0]["lifecycleCards"];
  expect(computeTaskAttempt({ workItemId: "t", lifecycleCards: cards(true) })).toBe(1);
  expect(computeTaskAttempt({ workItemId: "t", lifecycleCards: cards() })).toBe(2);
});
