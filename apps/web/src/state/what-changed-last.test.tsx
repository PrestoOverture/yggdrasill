import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, ConversationCard, ConversationCardEntry, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import type { DemoBoardOptions } from "../api/m8-stub-board.js";
import { getStrings, setUiLocale, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { MergedTasksLine } from "../views/BoardTruth.js";
import { L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { WithoutFeatureSection } from "../views/BoardWithoutFeature.js";
import { TaskPanel } from "../views/TaskPanel.js";
import { WaitingClockContext } from "../views/WaitingTime.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { doesFeatureMatchBoardFilter } from "./board-filters.js";
import {
  formatMergedTimeDisplay,
  resolveAlsoTouchedForTask,
  sortMergedTasksNewestFirst,
} from "./board-m8.js";
import {
  buildL0RailViewModel,
  buildL1RailViewModel,
} from "./board-scene.js";
import { formatLocalizedDateTime } from "./m8-legibility.js";
import { findConflictingLandedTaskNumber, resolveConflictRepair } from "./pending-merge.js";

afterEach(() => setUiLocale("en"));

const noopDispatchM8 = async () => ({ ok: true as const, kind: "opened" as const });
const noopCards: CardActionCallbacks = {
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

const plainText = (html: string) =>
  html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

async function loadDemo(options: DemoBoardOptions = {}) {
  const runtime = createM8StubRuntime(options);
  const res = await runtime.api.getBoardScene("records");
  if (res.status !== "ok") throw new Error("expected demo board scene");
  const { workItems } = await runtime.m8.listWorkItems("records");
  return { runtime, scene: res.scene as BoardScene, workItems };
}

describe("what-changed-last: merged Tasks newest first with relative & exact hover times", () => {
  test("sortMergedTasksNewestFirst orders by mergedAt desc, tie-breaks by number desc, and falls back to number desc without mergedAt", () => {
    const withTimes = [
      { workItemId: "t1", number: 1, mergedAt: "2026-12-04T08:00:00.000Z" },
      { workItemId: "t2", number: 2, mergedAt: "2026-12-04T09:10:00.000Z" },
      { workItemId: "t3", number: 3, mergedAt: "2026-12-04T09:05:00.000Z" },
      { workItemId: "t4", number: 4, mergedAt: "2026-12-04T09:10:00.000Z" },
    ];
    expect(sortMergedTasksNewestFirst(withTimes).map(t => t.number)).toEqual([4, 2, 3, 1]);

    const legacyWithoutTimes = [
      { workItemId: "t1", number: 1 },
      { workItemId: "t5", number: 5 },
      { workItemId: "t3", number: 3 },
    ];
    expect(sortMergedTasksNewestFirst(legacyWithoutTimes).map(t => t.number)).toEqual([5, 3, 1]);

    const mixed = [
      { workItemId: "t10", number: 10 },
      { workItemId: "t2", number: 2, mergedAt: "2026-12-04T08:00:00.000Z" },
    ];
    expect(sortMergedTasksNewestFirst(mixed).map(t => t.number)).toEqual([2, 10]);
  });

  test.each(["en", "zh"] as UiLocale[])(
    "SC4: overview shows last merged Task and its relative + exact hover time without a click; unfolding shows all newest first (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const { runtime, scene } = await loadDemo({ merged: "recent" });
      const nowMs = runtime.now();
      const mergedTasks = scene.m8!.mergedTasks!;
      expect(mergedTasks).toHaveLength(5);

      const latest = sortMergedTasksNewestFirst(mergedTasks)[0]!;
      expect(latest.number).toBe(5);
      const expectedRelative = formatMergedTimeDisplay(latest.mergedAt, nowMs, locale)!;
      const expectedExact = formatLocalizedDateTime(latest.mergedAt, { locale })!;
      expect(expectedRelative.relative).toBe(locale === "zh" ? "2 分钟前" : "2m ago");
      expect(expectedRelative.exact).toBe(expectedExact);

      // Folded (default): latest merged Task + its time visible without a click; earlier 4 hidden.
      const foldedHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L0AttentionRail
            rail={buildL0RailViewModel(scene)}
            truth={{
              scene,
              health: null,
              unbound: null,
              activeFact: null,
              showProjectProblems: false,
              onSelectFact: () => {},
            }}
            onDispatchIntent={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(foldedHtml).toContain('aria-expanded="false"');
      expect(plainText(foldedHtml)).toContain(strings.boardTruth.tasksMerged(5));
      expect(foldedHtml).toContain('data-work-item-id="recent-5"');
      expect(foldedHtml).toContain('data-latest-merged="true"');
      expect(plainText(foldedHtml)).toContain(latest.title);
      expect(plainText(foldedHtml)).toContain(expectedRelative.relative);
      expect(foldedHtml).toContain(`title="${expectedExact}"`);
      expect(foldedHtml).not.toContain('data-work-item-id="recent-4"');
      expect(foldedHtml).not.toContain('data-work-item-id="recent-1"');

      // Unfolded: all 5 listed newest-first (#5 -> #4 -> #3 -> #2 -> #1), each with its relative & exact hover time.
      const unfoldedHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <MergedTasksLine
            tasks={mergedTasks}
            scene={scene}
            onDispatchM8={noopDispatchM8}
            locale={locale}
            defaultExpanded={true}
          />
        </WaitingClockContext.Provider>,
      );
      expect(unfoldedHtml).toContain('aria-expanded="true"');
      const idOrder = [...unfoldedHtml.matchAll(/data-work-item-id="([^"]+)"/g)].map(m => m[1]);
      expect(idOrder).toEqual(["recent-5", "recent-4", "recent-3", "recent-2", "recent-1"]);
      for (const task of mergedTasks) {
        const display = formatMergedTimeDisplay(task.mergedAt, nowMs, locale)!;
        expect(plainText(unfoldedHtml)).toContain(display.relative);
        expect(unfoldedHtml).toContain(`title="${display.exact}"`);
      }
    },
  );

  test.each(["en", "zh"] as UiLocale[])(
    "older data without mergedAt orders newest number first and renders no time (%s)",
    async locale => {
      setUiLocale(locale);
      const { runtime, scene } = await loadDemo({ merged: "recent" });
      const nowMs = runtime.now();
      const withoutTimes = scene.m8!.mergedTasks!.map(({ mergedAt: _, ...rest }) => rest);

      const html = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <MergedTasksLine
            tasks={withoutTimes}
            scene={scene}
            onDispatchM8={noopDispatchM8}
            locale={locale}
            defaultExpanded={true}
          />
        </WaitingClockContext.Provider>,
      );
      const idOrder = [...html.matchAll(/data-work-item-id="([^"]+)"/g)].map(m => m[1]);
      expect(idOrder).toEqual(["recent-5", "recent-4", "recent-3", "recent-2", "recent-1"]);
      expect(html).not.toContain("<time");
      expect(html).not.toContain("data-merged-at");
    },
  );
});

describe("what-changed-last: also touches and touched-vs-merged on feature detail", () => {
  test.each(["en", "zh"] as UiLocale[])(
    "running Task shows muted 'Also touches: …' with up to 3 names + '+N' and keeps untouched-by-declaration features out of Working (%s)",
    async locale => {
      setUiLocale(locale);
      const { runtime, scene, workItems } = await loadDemo({ tasks: "also-touches" });
      const nowMs = runtime.now();
      const workItemsById = new Map(workItems.map(item => [item.id, item] as const));

      // #1 names lookup + edit, touches links/csv/summary/audit-log; #2 waits on #1 and names csv.
      // Only lookup & edit are Working; csv stays Planned and not Working.
      expect(doesFeatureMatchBoardFilter(scene, "lookup", "working")).toBe(true);
      expect(doesFeatureMatchBoardFilter(scene, "edit", "working")).toBe(true);
      expect(doesFeatureMatchBoardFilter(scene, "csv", "working")).toBe(false);
      expect(doesFeatureMatchBoardFilter(scene, "csv", "planned")).toBe(true);

      const also = resolveAlsoTouchedForTask(scene, "also-1", { locale })!;
      expect(also.features).toHaveLength(4);
      expect(also.visibleFeatures).toHaveLength(3);
      expect(also.moreCount).toBe(1);
      expect(also.text).toContain("+1");
      expect(also.text).toContain(locale === "zh" ? "也改动了：" : "Also touches: ");
      expect(also.tooltip).not.toContain("+1");

      // L0 running Task entry renders muted Also touches line.
      const l0Html = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L0AttentionRail
            rail={buildL0RailViewModel(scene, undefined, workItemsById)}
            truth={{
              scene,
              health: null,
              unbound: null,
              activeFact: null,
              showProjectProblems: false,
              onSelectFact: () => {},
            }}
            workItemsById={workItemsById}
            onDispatchIntent={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(l0Html).toContain('data-also-touched="true"');
      expect(plainText(l0Html)).toContain(also.text);
      expect(l0Html).toContain(`title="${also.tooltip}"`);

      // L1 feature detail for lookup also renders the running Task with Also touches.
      const l1 = buildL1RailViewModel(scene, "lookup", workItemsById)!;
      expect(l1.workingTasks[0]?.alsoTouched?.text).toBe(also.text);
      const l1Html = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L1FeatureRail
            rail={l1}
            scene={scene}
            mutationBusy={false}
            workItemsById={workItemsById}
            onDispatchIntent={() => {}}
            onJumpToSession={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(l1Html).toContain('data-also-touched="true"');
      expect(plainText(l1Html)).toContain(also.text);

      // WithoutFeatureSection also renders Also touches when a task in withoutFeature has alsoTouched.
      const looseTask = {
        workItemId: "also-1",
        number: 1,
        label: getStrings(locale).boardEvidence.taskRef(1),
        title: "Build record lookup and inline editing",
        openIntent: scene.m8!.working![0]!.task.openIntent,
        state: { code: "working" as const, text: "Working" },
        executing: true,
        dependsOnNumbers: [],
      };
      const looseHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <WithoutFeatureSection
            tasks={[looseTask]}
            scene={scene}
            disconnected={false}
            locale={locale}
            onDispatchM8={noopDispatchM8}
          />
        </WaitingClockContext.Provider>,
      );
      expect(looseHtml).toContain('data-also-touched="true"');
      expect(plainText(looseHtml)).toContain(also.text);
    },
  );

  test.each(["en", "zh"] as UiLocale[])(
    "feature detail lists merged Tasks newest first with times, shows 'Also touches: …' on merged Task detail, and separates touched Tasks from those that built it (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const { runtime, scene, workItems } = await loadDemo({ merged: "recent" });
      const nowMs = runtime.now();

      // Lookup: built by #1, only touched by #5 (2m ago) and #4 (18m ago).
      const lookupL1 = buildL1RailViewModel(scene, "lookup")!;
      expect(lookupL1.mergedTasks.map(entry => entry.task.number)).toEqual([1]);
      expect(lookupL1.touchedTasks.map(entry => entry.task.number)).toEqual([5, 4]);

      const lookupHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L1FeatureRail
            rail={lookupL1}
            scene={scene}
            mutationBusy={false}
            onDispatchIntent={() => {}}
            onJumpToSession={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(lookupHtml).toContain('data-board-section="merged-tasks"');
      expect(lookupHtml).toContain('data-board-section="touched-tasks"');
      expect(plainText(lookupHtml)).toContain(strings.boardStatus.mergedTasks);
      expect(plainText(lookupHtml)).toContain(strings.boardStatus.touchedTasks);
      expect(lookupHtml).toContain("is-merged");
      expect(lookupHtml).toContain("is-touched");
      // Relative + exact hover times appear on both merged and touched Tasks in L1.
      const t5Display = formatMergedTimeDisplay(lookupL1.touchedTasks[0]!.task.mergedAt, nowMs, locale)!;
      const t1Display = formatMergedTimeDisplay(lookupL1.mergedTasks[0]!.task.mergedAt, nowMs, locale)!;
      expect(plainText(lookupHtml)).toContain(t5Display.relative);
      expect(lookupHtml).toContain(`title="${t5Display.exact}"`);
      expect(plainText(lookupHtml)).toContain(t1Display.relative);
      expect(lookupHtml).toContain(`title="${t1Display.exact}"`);

      // Audit-log: built by #5 which also touched 4 other features -> shows 3 names + "+1".
      const auditL1 = buildL1RailViewModel(scene, "audit-log")!;
      expect(auditL1.mergedTasks.map(entry => entry.task.number)).toEqual([5]);
      expect(auditL1.mergedTasks[0]?.alsoTouched?.moreCount).toBe(1);
      const auditHtml = renderToStaticMarkup(
        <WaitingClockContext.Provider value={() => nowMs}>
          <L1FeatureRail
            rail={auditL1}
            scene={scene}
            mutationBusy={false}
            onDispatchIntent={() => {}}
            onJumpToSession={() => {}}
          />
        </WaitingClockContext.Provider>,
      );
      expect(auditHtml).toContain('data-also-touched="true"');
      expect(plainText(auditHtml)).toContain(auditL1.mergedTasks[0]!.alsoTouched!.text);

      // TaskPanel for merged Task #5 also displays the muted Also touches line.
      const task5 = workItems.find(item => item.id === "recent-5")!;
      const detail = await runtime.m8.getWorkItemDetail("records", task5.id);
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task5}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={workItems}
          boardScene={scene}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={true}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCards}
          connectionStatus="Connected"
          isDemoMode={true}
        />,
      );
      expect(panelHtml).toContain('data-also-touched="true"');
      expect(plainText(panelHtml)).toContain(auditL1.mergedTasks[0]!.alsoTouched!.text);
    },
  );
});

describe("what-changed-last: findConflictingLandedTaskNumber with restarted workStartedAt", () => {
  const baseMs = Date.parse("2026-12-04T06:00:00.000Z");
  const iso = (offsetSec: number) => new Date(baseMs + offsetSec * 1000).toISOString();
  const sha = (ch: string) => ch.repeat(40);

  const mkLanded = (id: string, number: number, landedAtSec: number, targetBranch = "main"): WorkItem => ({
    id,
    projectId: "records",
    number,
    title: `Task ${number}`,
    brief: `Brief ${number}`,
    profileId: "default:claude",
    branch: `ygg/task-${number}`,
    targetBranch,
    featureIds: [],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: iso(landedAtSec - 120),
    updatedAt: iso(landedAtSec),
    state: "landed",
    landedAt: iso(landedAtSec),
    baseSha: sha("a"),
    tipSha: sha("b"),
    targetSha: sha("c"),
    candidateSha: sha("d"),
    diffStat: "1 file changed",
    checks: {
      outcome: "passed",
      candidateSha: sha("d"),
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: iso(landedAtSec - 5),
      counts: { passed: 1, failed: 0, skipped: 0 },
    },
  });

  const mkReadyCard = (workItemId: string, taskNumber: number, finishedAtSec: number): ConversationCard => ({
    kind: "task_ready",
    workItemId,
    taskNumber,
    candidate: {
      baseSha: sha("a"),
      tipSha: sha("b"),
      targetSha: sha("c"),
      candidateSha: sha("e"),
      diffStat: "1 file changed",
      checks: {
        outcome: "passed",
        candidateSha: sha("e"),
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: iso(finishedAtSec),
        counts: { passed: 1, failed: 0, skipped: 0 },
      },
    },
  });

  const mkConflictTask = (overrides: { overlappingWorkItemIds?: string[] } = {}): WorkItem => ({
    id: "task-5",
    projectId: "records",
    number: 5,
    title: "Add favorites",
    brief: "Add favorites",
    profileId: "default:claude",
    branch: "ygg/task-5",
    targetBranch: "main",
    featureIds: [],
    dependsOn: [],
    overlappingWorkItemIds: overrides.overlappingWorkItemIds ?? [],
    createdAt: iso(0),
    // Restarted clock: repair started AFTER the conflict at t=500.
    workStartedAt: iso(510),
    updatedAt: iso(515),
    state: "working",
    phase: "repairing",
    mergeFallback: {
      code: "conflict",
      reason: "The Task conflicts with the newer main.",
      at: iso(500),
    },
  });

  test("names the one Task that landed between the last Ready before the conflict and the conflict even when workStartedAt lies after the conflict", () => {
    const task3Earlier = mkLanded("task-3", 3, 100); // landed after #5 created, BEFORE #5 was Ready at 300
    const task4Between = mkLanded("task-4", 4, 420); // landed between last Ready (300) and conflict (500)
    const task5 = mkConflictTask(); // workStartedAt = 510 (> conflict 500), overlappingWorkItemIds = []
    const cards: ConversationCard[] = [
      mkReadyCard("task-5", 5, 150), // earlier Ready
      mkReadyCard("task-5", 5, 300), // last Ready before conflict
      mkReadyCard("task-5", 5, 600), // later Ready after conflict (must be ignored)
      mkReadyCard("task-99", 99, 490), // another Task's Ready card (must be ignored)
    ];

    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: [task3Earlier, task4Between, task5],
        lifecycleCards: cards,
      }),
    ).toBe(4);
  });

  test("falls back to generic words when several Tasks landed between last Ready and conflict without overlap", () => {
    const task4 = mkLanded("task-4", 4, 420);
    const task6 = mkLanded("task-6", 6, 460);
    const task5 = mkConflictTask({ overlappingWorkItemIds: [] });
    const cards: ConversationCard[] = [mkReadyCard("task-5", 5, 300)];

    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: [task4, task6, task5],
        lifecycleCards: cards,
      }),
    ).toBeNull();
    expect(
      resolveConflictRepair({
        item: task5,
        allWorkItems: [task4, task6, task5],
        lifecycleCards: cards,
        strings: getStrings("en"),
      }),
    ).toEqual({
      fromClickedMerge: true,
      otherTaskNumber: null,
      label: getStrings("en").mergeWait.resolvingConflict,
    });
    expect(
      resolveConflictRepair({
        item: task5,
        allWorkItems: [task4, task6, task5],
        lifecycleCards: cards,
        strings: getStrings("zh"),
      }),
    ).toEqual({
      fromClickedMerge: true,
      otherTaskNumber: null,
      label: getStrings("zh").mergeWait.resolvingConflict,
    });
  });

  test("disambiguates multiple landed Tasks when overlap points uniquely to one", () => {
    const task4 = mkLanded("task-4", 4, 420);
    const task6 = mkLanded("task-6", 6, 460);
    const task5 = mkConflictTask({ overlappingWorkItemIds: ["task-4"] });
    const cards: ConversationCard[] = [mkReadyCard("task-5", 5, 300)];

    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: [task4, task6, task5],
        lifecycleCards: cards,
      }),
    ).toBe(4);
  });

  test("uses entry.createdAt from lifecycleEntries when task_ready checks were unavailable", () => {
    const task3Earlier = mkLanded("task-3", 3, 100);
    const task4Between = mkLanded("task-4", 4, 420);
    const task5 = mkConflictTask();
    const readyEntry: ConversationCardEntry = {
      id: "c-ready-5",
      projectId: "records",
      seq: 10,
      createdAt: iso(300),
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-5",
        taskNumber: 5,
        candidate: {
          baseSha: sha("a"),
          tipSha: sha("b"),
          targetSha: sha("c"),
          candidateSha: sha("e"),
          diffStat: "1 file changed",
          checks: { outcome: "unavailable", candidateSha: sha("e") },
        },
      },
    };
    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: [task3Earlier, task4Between, task5],
        lifecycleEntries: [readyEntry],
      }),
    ).toBe(4);
  });

  test("ignores Tasks that landed on a different target branch", () => {
    const otherBranch = mkLanded("task-6", 6, 460, "release");
    const sameBranch = mkLanded("task-4", 4, 420, "main");
    const task5 = mkConflictTask();
    const cards: ConversationCard[] = [mkReadyCard("task-5", 5, 300)];

    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: [otherBranch, sameBranch, task5],
        lifecycleCards: cards,
      }),
    ).toBe(4);
  });

  test("demo merge=conflict-repair has restarted workStartedAt after conflictAt and still names #4", async () => {
    const { runtime, workItems } = await loadDemo({ merge: "conflict-repair" });
    const task5 = workItems.find(item => item.id === "task-5")!;
    expect(Date.parse(task5.workStartedAt!)).toBeGreaterThan(Date.parse(task5.mergeFallback!.at));
    const { entries } = await runtime.m8.getConversation("records");
    const cardEntries = entries.filter((e): e is ConversationCardEntry => e.kind === "card");
    expect(
      findConflictingLandedTaskNumber({
        item: task5,
        allWorkItems: workItems,
        lifecycleEntries: cardEntries,
      }),
    ).toBe(4);
    expect(findConflictingLandedTaskNumber({ item: task5, allWorkItems: workItems })).toBe(4);
  });
});

describe("what-changed-last: demo URL parsing and Chinese wording", () => {
  test("parses merged=recent and tasks=also-touches demo params", () => {
    expect(parseDemoConfig("?demo=m8&view=board&merged=recent")?.board).toEqual({
      merged: "recent",
    });
    expect(parseDemoConfig("?demo=m8&view=board&tasks=also-touches")?.board).toEqual({
      tasks: "also-touches",
    });
  });

  test("Chinese copy uses 改动/合并 and never contains 说", () => {
    const zhNewStrings = [
      STRINGS_ZH.boardStatus.touchedTasks,
      STRINGS_ZH.boardStatus.alsoTouches("注册登录、发文章 +1"),
      STRINGS_ZH.boardTruth.tasksMerged(5),
    ];
    for (const s of zhNewStrings) {
      expect(s).not.toContain("说");
    }
    expect(STRINGS_ZH.boardStatus.touchedTasks).toContain("改动");
    expect(STRINGS_ZH.boardStatus.alsoTouches("注册登录")).toContain("改动");
    expect(STRINGS_ZH.boardTruth.tasksMerged(5)).toContain("合并");
  });
});
