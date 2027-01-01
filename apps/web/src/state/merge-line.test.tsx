import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BoardM8Ready,
  BoardScene,
  ConversationCardEntry,
  DependencyWait,
  MergeLine,
  MergeLineResult,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { BoardM8ComingUpSection, BoardM8ReadyCard } from "../views/BoardM8Cards.js";
import { WithoutFeatureSection } from "../views/BoardWithoutFeature.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { MergeLinePreviewList, MergeLineStopNotice } from "../views/MergeLineControls.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import {
  buildLandLinePayload,
  formatDependencyWait,
  formatMergeLineButtonLabel,
  formatMergeLineDisabledReason,
  formatMergeLineStopNotice,
  getTaskBuildsOnDisplay,
  hasUnsavedCommitInLine,
  isTopOfReadyLine,
  resolveOpenMergeLineCandidates,
} from "./merge-line.js";
import { deriveTaskRowViewModel } from "./m8-legibility.js";
import { getWorkItemActions, getWorkItemStatusMeta, groupWorkItemsForSidebar } from "./m8-tasks.js";
import { localizeBoardDisabledReason } from "./board-m8.js";

const SHA_BASE = "a".repeat(40);
const SHA_2 = "2".repeat(40);
const SHA_3 = "3".repeat(40);
const SHA_4 = "4".repeat(40);

const AUTHOR = { name: "Alex", email: "alex@example.com" };

const noopCardCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onLandLine: async () => ({ merged: [], at: "2026-12-04T09:10:00.000Z" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

type ReadyWorkItem = Extract<WorkItem, { state: "ready" | "landing" }> & { state: "ready" };

function makeReadyTask(overrides: Partial<ReadyWorkItem> = {}): ReadyWorkItem {
  const number = overrides.number ?? 2;
  const candidateSha = overrides.candidateSha ?? SHA_2;
  return {
    id: overrides.id ?? `task-${number}`,
    projectId: "proj-1",
    number,
    title: overrides.title ?? `Task ${number} title`,
    brief: `Brief for #${number}`,
    profileId: "default:codex",
    branch: `ygg/task-${number}`,
    targetBranch: "main",
    featureIds: ["feat-1"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-04T08:00:00.000Z",
    updatedAt: "2026-12-04T08:10:00.000Z",
    readyAt: "2026-12-04T08:10:00.000Z",
    state: "ready",
    baseSha: SHA_BASE,
    tipSha: candidateSha,
    targetSha: SHA_BASE,
    candidateSha,
    diffStat: "1 file changed, 5 insertions(+)",
    commit: {
      subject: `feat: implement task ${number}`,
      author: AUTHOR,
      committer: AUTHOR,
      identityFallback: false,
      signingRequested: false,
    },
    checks: {
      outcome: "passed",
      candidateSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: "2026-12-04T08:10:00.000Z",
      counts: { passed: 10, failed: 0, skipped: 0 },
    },
    reviewVerdict: {
      outcome: "approved",
      summary: "Looks good.",
      mergeNote: `Note for #${number}`,
    },
    ...overrides,
  };
}

function makeWaitingTask(
  dependency: DependencyWait,
  detail = "Waiting for #2 to merge",
): Extract<WorkItem, { state: "waiting" }> {
  return {
    id: "task-5",
    projectId: "proj-1",
    number: 5,
    title: "Export query matches",
    brief: "Export after prerequisite",
    profileId: "default:codex",
    branch: "ygg/task-5",
    targetBranch: "main",
    featureIds: ["feat-1"],
    dependsOn: [dependency.workItemId],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-04T08:30:00.000Z",
    updatedAt: "2026-12-04T08:30:00.000Z",
    state: "waiting",
    wait: {
      reason: "dependency",
      dependency,
      detail,
      owner: { kind: "work_item", workItemId: dependency.workItemId },
      since: "2026-12-04T08:30:00.000Z",
      nextCheckAt: "2026-12-04T08:35:00.000Z",
    },
  };
}

function makeBoardReady(item: ReadyWorkItem): BoardM8Ready {
  return {
    workItemId: item.id,
    number: item.number,
    label: `Task #${item.number}`,
    title: item.title,
    featureIds: item.featureIds,
    since: item.readyAt,
    candidateSha: item.candidateSha,
    diffStat: item.diffStat,
    ...(item.buildsOn ? { buildsOn: item.buildsOn } : {}),
    ...(item.mergeFirst !== undefined ? { mergeFirst: item.mergeFirst } : {}),
    ...(item.mergeLine ? { mergeLine: item.mergeLine } : {}),
    ...(item.mergeLineResult ? { mergeLineResult: item.mergeLineResult } : {}),
    checks: { code: "passed", text: "Checks passed", counts: { passed: 10, failed: 0, skipped: 0 } },
    reviewVerdict: item.reviewVerdict
      ? {
          code: item.reviewVerdict.outcome,
          text: "Review approved",
          summary: item.reviewVerdict.summary,
          ...(item.reviewVerdict.mergeNote ? { mergeNote: item.reviewVerdict.mergeNote } : {}),
        }
      : undefined,
    requiredConfirmations: [],
    openIntent: {
      code: "open_task",
      params: { workItemId: item.id },
      enabled: true,
      disabledReason: null,
    },
    diffIntent: {
      code: "open_task",
      params: { workItemId: item.id, tab: "diff" },
      enabled: true,
      disabledReason: null,
    },
    mergeIntent: {
      code: "merge_task",
      params: { workItemId: item.id, candidateSha: item.candidateSha },
      ...(item.mergeFirst !== undefined
        ? { enabled: false, disabledReason: `Merge #${item.mergeFirst} first` }
        : { enabled: true, disabledReason: null }),
    },
  };
}

describe("unattended-chains web helpers, views, client, and demo (SC8)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  it("localizes all dependency wait codes in EN and ZH without leaking English wait.detail", () => {
    const codes: readonly DependencyWait["code"][] = [
      "ready",
      "merge",
      "changed",
      "line_full",
      "project_full",
      "blocked",
    ];
    for (const code of codes) {
      const dep: DependencyWait = { code, workItemId: "task-2", taskNumber: 2 };
      const en = formatDependencyWait(dep, "en");
      const zh = formatDependencyWait(dep, "zh");
      expect(en).toContain("#2");
      expect(zh).toContain("#2");
      expect(zh).not.toMatch(/[A-Za-z]/);
      expect(zh).not.toContain("说");
    }

    // Sidebar, Conversation Task Row, and Task Panel must never show English wait.detail in ZH.
    setUiLocale("zh");
    const waiting = makeWaitingTask(
      { code: "ready", workItemId: "task-1", taskNumber: 1 },
      "Waiting for #1 to merge",
    );
    const meta = getWorkItemStatusMeta(waiting);
    expect(meta.sublabel).toBe("等待 #1 就绪");
    expect(meta.sublabel).not.toContain("Waiting");

    const sidebarHtml = renderToStaticMarkup(
      <SidebarContent
        projects={[{ id: "proj-1", name: "records", path: "/tmp/records", addedAt: "2026-12-04T08:00:00.000Z" }]}
        selectedProjectId="proj-1"
        taskGroups={groupWorkItemsForSidebar([waiting])}
        selectedTaskId={null}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onOpenSettings={() => {}}
        onCollapse={() => {}}
        connectionStatus="Connected"
        isDemoMode={false}
      />,
    );
    expect(sidebarHtml).toContain("等待 #1 就绪");
    expect(sidebarHtml).not.toContain("Waiting for #1");

    const rowVm = deriveTaskRowViewModel({
      workItemId: waiting.id,
      taskNumber: waiting.number,
      item: waiting,
      lifecycleCards: [],
      strings: STRINGS_ZH,
    });
    expect(rowVm.statusLabel).toBe("等待 #1 就绪");
    expect(rowVm.statusLabel).not.toContain("Waiting");

    const panelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={waiting}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[waiting]}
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
    expect(panelHtml).toContain("等待 #1 就绪");
    expect(panelHtml).not.toContain("Waiting for #1");

    const comingUpHtml = renderToStaticMarkup(
      <BoardM8ComingUpSection
        comingUp={{
          title: "即将开始",
          alsoAffectsTitle: "也影响",
          items: [
            {
              workItemId: waiting.id,
              number: waiting.number,
              label: "任务 #5",
              title: waiting.title,
              featureIds: ["feat-1"],
              scope: { code: "planned", text: "计划范围" },
              state: { code: "waiting", text: "等待依赖任务" },
              dependency: { code: "line_full", workItemId: "task-4", taskNumber: 4 },
              dependsOnNumbers: [4],
              otherFeatures: [],
              openIntent: {
                code: "open_task",
                params: { workItemId: waiting.id },
                enabled: true,
                disabledReason: null,
              },
            },
          ],
        }}
        boardLocale="zh"
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onDispatchM8={async () => ({ ok: true, kind: "opened" })}
      />,
    );
    expect(comingUpHtml).toContain("连续任务已满 · 等待 #4 合并");

    const withoutFeatureHtml = renderToStaticMarkup(
      <WithoutFeatureSection
        tasks={[
          {
            workItemId: waiting.id,
            number: waiting.number,
            label: "任务 #5",
            title: waiting.title,
            state: { code: "waiting", text: "等待依赖任务" },
            executing: false,
            dependency: { code: "project_full", workItemId: "task-4", taskNumber: 4 },
            dependsOnNumbers: [4],
            openIntent: {
              code: "open_task",
              params: { workItemId: waiting.id },
              enabled: true,
              disabledReason: null,
            },
          },
        ]}
        disconnected={false}
        locale="zh"
        onDispatchM8={async () => ({ ok: true, kind: "opened" })}
      />,
    );
    expect(withoutFeatureHtml).toContain("项目待合并数已满 · 等待 #4 合并");
  });

  it("shows 'On top of #2' only while mergeFirst is set, and disables Merge with 'Merge #2 first' in EN and ZH", () => {
    const task3StillStacked = makeReadyTask({
      id: "task-3",
      number: 3,
      candidateSha: SHA_3,
      buildsOn: { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
      mergeFirst: 2,
      baseBehindBy: 1,
    });
    const task3AfterLowerMerged = makeReadyTask({
      id: "task-3",
      number: 3,
      candidateSha: SHA_3,
      buildsOn: { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
      // mergeFirst cleared after #2 merged; buildsOn remains for history.
    });

    expect(getTaskBuildsOnDisplay(task3StillStacked)).toEqual({
      taskNumber: 2,
      workItemId: "task-2",
      candidateSha: SHA_2,
    });
    expect(getTaskBuildsOnDisplay(task3AfterLowerMerged)).toBeNull();
    expect(getWorkItemActions(task3StillStacked).canRebaseRetest).toBe(false);
    expect(getWorkItemActions(task3StillStacked).mergeFirst).toBe(2);

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const expectedOnTop = locale === "zh" ? "基于 #2" : "On top of #2";
      const expectedMergeFirst = locale === "zh" ? "先合并 #2" : "Merge #2 first";
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      expect(localizeBoardDisabledReason("Merge #2 first", locale)).toBe(expectedMergeFirst);
      expect(localizeBoardDisabledReason("请先合并 #2", locale)).toBe(expectedMergeFirst);

      // Conversation Task Row
      const stackedVm = deriveTaskRowViewModel({
        workItemId: task3StillStacked.id,
        taskNumber: 3,
        item: task3StillStacked,
        lifecycleCards: [],
        strings,
      });
      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={stackedVm}
          workItem={task3StillStacked}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={noopCardCallbacks.onLandLine}
        />,
      );
      expect(rowHtml).toContain(expectedOnTop);
      expect(rowHtml).toContain(expectedMergeFirst);

      // After #2 merged, "On top of #2" disappears even though buildsOn stays on the Task.
      const unstackedVm = deriveTaskRowViewModel({
        workItemId: task3AfterLowerMerged.id,
        taskNumber: 3,
        item: task3AfterLowerMerged,
        lifecycleCards: [],
        strings,
      });
      const unstackedRowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={unstackedVm}
          workItem={task3AfterLowerMerged}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={noopCardCallbacks.onLandLine}
        />,
      );
      expect(unstackedRowHtml).not.toContain(expectedOnTop);
      expect(unstackedRowHtml).not.toContain(expectedMergeFirst);

      // Ready bar
      const trayHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[task3StillStacked]}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={noopCardCallbacks.onLandLine}
        />,
      );
      expect(trayHtml).toContain(expectedOnTop);
      expect(trayHtml).toContain(expectedMergeFirst);

      // Task Panel Merge tab
      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={task3StillStacked}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[makeReadyTask({ id: "task-2", number: 2 }), task3StillStacked]}
          activeTab="land"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          onLandLine={noopCardCallbacks.onLandLine}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(panelHtml).toContain(expectedOnTop);
      expect(panelHtml).toContain(expectedMergeFirst);

      // Board Ready card
      const boardCardHtml = renderToStaticMarkup(
        <BoardM8ReadyCard
          item={makeBoardReady(task3StillStacked)}
          liveWorkItem={task3StillStacked}
          features={[]}
          boardLocale={locale}
          mutationBusy={false}
          onLandLine={noopCardCallbacks.onLandLine}
          onDispatchIntent={() => {}}
          onDispatchM8={async () => ({ ok: true, kind: "opened" })}
        />,
      );
      expect(boardCardHtml).toContain(expectedOnTop);
      expect(boardCardHtml).toContain(expectedMergeFirst);
    }
  });

  it("offers the line button only on the top Task, renders the preview list with commit subjects and notes, and drops open state when a lower Task changes", () => {
    const enabledLine: Extract<MergeLine, { enabled: true }> = {
      enabled: true,
      candidates: [
        {
          workItemId: "task-2",
          taskNumber: 2,
          candidateSha: SHA_2,
          title: "Parser",
          subject: "feat: add parser",
          mergeNote: "Parser only.",
        },
        {
          workItemId: "task-3",
          taskNumber: 3,
          candidateSha: SHA_3,
          title: "Index",
          subject: "feat: add index",
          mergeNote: "Rebuilds index.",
        },
        {
          workItemId: "task-4",
          taskNumber: 4,
          candidateSha: SHA_4,
          title: "Filter",
          subject: "feat: add filter",
          mergeNote: "Back up records.db.",
        },
      ],
    };

    const t2 = makeReadyTask({ id: "task-2", number: 2, candidateSha: SHA_2 });
    const t3 = makeReadyTask({
      id: "task-3",
      number: 3,
      candidateSha: SHA_3,
      buildsOn: { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
      mergeFirst: 2,
      // Even if a server includes mergeLine on middle Task #3, UI shows the line button only on top Task #4.
      mergeLine: { enabled: true, candidates: enabledLine.candidates.slice(0, 2) },
    });
    const t4 = makeReadyTask({
      id: "task-4",
      number: 4,
      candidateSha: SHA_4,
      buildsOn: { workItemId: "task-3", taskNumber: 3, candidateSha: SHA_3 },
      mergeFirst: 3,
      mergeLine: enabledLine,
    });

    expect(isTopOfReadyLine("task-2", [t2, t3, t4])).toBe(false);
    expect(isTopOfReadyLine("task-3", [t2, t3, t4])).toBe(false);
    expect(isTopOfReadyLine("task-4", [t2, t3, t4])).toBe(true);

    // Exact payload matches displayed candidates.
    expect(buildLandLinePayload(enabledLine.candidates)).toEqual({
      candidates: [
        { workItemId: "task-2", candidateSha: SHA_2 },
        { workItemId: "task-3", candidateSha: SHA_3 },
        { workItemId: "task-4", candidateSha: SHA_4 },
      ],
    });

    // If a lower Task changes while the list is open, resolveOpenMergeLineCandidates closes it immediately.
    const openedSnapshot = enabledLine.candidates.map(({ workItemId, candidateSha }) => ({
      workItemId,
      candidateSha,
    }));
    expect(resolveOpenMergeLineCandidates(openedSnapshot, enabledLine)).toHaveLength(3);
    expect(resolveOpenMergeLineCandidates(openedSnapshot, undefined)).toBeNull();
    expect(
      resolveOpenMergeLineCandidates(openedSnapshot, {
        enabled: false,
        taskNumber: 3,
        code: "not_ready",
        reason: "Task #3 is working",
      }),
    ).toBeNull();
    expect(
      resolveOpenMergeLineCandidates(openedSnapshot, {
        enabled: true,
        candidates: [
          enabledLine.candidates[0]!,
          { ...enabledLine.candidates[1]!, candidateSha: "9".repeat(40) },
          enabledLine.candidates[2]!,
        ],
      }),
    ).toBeNull();

    expect(hasUnsavedCommitInLine(enabledLine, new Set(["task-3"]))).toBe(true);
    expect(hasUnsavedCommitInLine(enabledLine, new Set(["task-9"]))).toBe(false);

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const expectedLineBtn = locale === "zh" ? "合并 #2 到 #4" : "Merge #2 to #4";
      expect(formatMergeLineButtonLabel(enabledLine, locale)).toBe(expectedLineBtn);

      // Ready bar: #3 has NO line button; #4 has "Merge #2 to #4".
      const trayHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[t2, t3, t4]}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={noopCardCallbacks.onLandLine}
        />,
      );
      expect(trayHtml).toContain(expectedLineBtn);
      expect(trayHtml).not.toContain(locale === "zh" ? "合并 #2 到 #3" : "Merge #2 to #3");

      // Preview list renders every Task, commit subject, and note in order.
      const listHtml = renderToStaticMarkup(
        <MergeLinePreviewList
          candidates={enabledLine.candidates}
          locale={locale}
          onConfirm={() => {}}
          onClose={() => {}}
        />,
      );
      expect(listHtml).toContain("#2");
      expect(listHtml).toContain("feat: add parser");
      expect(listHtml).toContain("Parser only.");
      expect(listHtml).toContain("#3");
      expect(listHtml).toContain("feat: add index");
      expect(listHtml).toContain("Rebuilds index.");
      expect(listHtml).toContain("#4");
      expect(listHtml).toContain("feat: add filter");
      expect(listHtml).toContain("Back up records.db.");
      expect(listHtml).toContain(expectedLineBtn);
    }
  });

  it("localizes disabled mergeLine reasons and stopped mergeLineResult notices in EN and ZH", () => {
    const disabledCodes: readonly Extract<MergeLine, { enabled: false }>["code"][] = [
      "confirmation_required",
      "not_ready",
      "not_approved",
      "base_changed",
      "busy",
    ];
    for (const code of disabledCodes) {
      const ml: Extract<MergeLine, { enabled: false }> = {
        enabled: false,
        taskNumber: 3,
        code,
        reason: "English server reason",
      };
      const en = formatMergeLineDisabledReason(ml, "en");
      const zh = formatMergeLineDisabledReason(ml, "zh");
      expect(en).toContain("#3");
      expect(zh).toContain("#3");
      expect(zh).not.toContain("English");
      expect(zh).not.toContain("说");
    }

    const stopResult: MergeLineResult = {
      merged: [{ workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 }],
      stopped: {
        workItemId: "task-3",
        taskNumber: 3,
        candidateSha: SHA_3,
        code: "land_refused",
        reason: "Local edits in src/query-index.ts",
        refusal: {
          kind: "local_changes",
          paths: ["src/query-index.ts"],
          more: 0,
          hasTracked: true,
        },
      },
      at: "2026-12-04T09:10:00.000Z",
    };

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const formatted = formatMergeLineStopNotice(stopResult, locale);
      expect(formatted).not.toBeNull();
      expect(formatted!.mergedText).toContain("#2");
      expect(formatted!.stoppedText).toContain("#3");
      expect(formatted!.stoppedText).toContain("src/query-index.ts");
      if (locale === "zh") {
        expect(formatted!.fullText).toContain("已合并 #2");
        expect(formatted!.fullText).toContain("在 #3 处停下");
        expect(formatted!.fullText).not.toContain("Local edits");
      }

      const stopHtml = renderToStaticMarkup(
        <MergeLineStopNotice result={stopResult} locale={locale} />,
      );
      expect(stopHtml).toContain("src/query-index.ts");
      expect(stopHtml).toContain("#2");
      expect(stopHtml).toContain("#3");
    }
  });

  it("renders Task panel Diff tab with this Task alone by default and offers the whole-line diff toggle in EN and ZH", () => {
    const task4 = makeReadyTask({
      id: "task-4",
      number: 4,
      candidateSha: SHA_4,
      buildsOn: { workItemId: "task-3", taskNumber: 3, candidateSha: SHA_3 },
      mergeFirst: 3,
    });
    const detail: WorkItemDetailResponse = {
      revision: 1,
      workItem: task4,
      messages: [],
      cards: [],
      diff: "diff --git a/src/filter.ts b/src/filter.ts\n--- /dev/null\n+++ b/src/filter.ts\n@@ -0,0 +1 @@\n+export const f = 1;\n",
      lineDiff: {
        baseSha: SHA_BASE,
        candidateSha: SHA_4,
        diff:
          "diff --git a/src/parser.ts b/src/parser.ts\n--- /dev/null\n+++ b/src/parser.ts\n@@ -0,0 +1 @@\n+export const p = 1;\n" +
          "diff --git a/src/filter.ts b/src/filter.ts\n--- /dev/null\n+++ b/src/filter.ts\n@@ -0,0 +1 @@\n+export const f = 1;\n",
      },
    };

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const html = renderToStaticMarkup(
        <TaskPanel
          workItem={task4}
          detail={detail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[task4]}
          activeTab="diff"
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
      expect(html).toContain('data-active-diff-scope="task"');
      expect(html).toContain('data-diff-scope="line"');
      expect(html).toContain("src/filter.ts");
      expect(html).not.toContain("src/parser.ts");
      if (locale === "zh") {
        expect(html).toContain("仅此任务");
        expect(html).toContain("整条线改动");
        expect(html).toContain("#3");
      } else {
        expect(html).toContain("This Task");
        expect(html).toContain("Whole line");
      }
    }
  });

  it("HTTP client posts exact candidates to /land-line and localizes 409 merge_first", async () => {
    const origFetch = globalThis.fetch;
    const calls: { url: string; method?: string; body?: string }[] = [];
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method, body: typeof init?.body === "string" ? init.body : undefined });
        if (url.endsWith("/land-line")) {
          return new Response(
            JSON.stringify({
              merged: [
                { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
                { workItemId: "task-3", taskNumber: 3, candidateSha: SHA_3 },
              ],
              at: "2026-12-04T09:10:00.000Z",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            error: "Merge #2 first",
            code: "merge_first",
            buildsOn: { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const client = createHttpM8Client("tok");
      const res = await client.landLine("proj-1", "task-3", {
        candidates: [
          { workItemId: "task-2", candidateSha: SHA_2 },
          { workItemId: "task-3", candidateSha: SHA_3 },
        ],
      });
      expect(res.merged).toHaveLength(2);
      expect(calls[0]!.url).toBe("/api/projects/proj-1/tasks/task-3/land-line");
      expect(calls[0]!.method).toBe("POST");
      expect(JSON.parse(calls[0]!.body!)).toEqual({
        candidates: [
          { workItemId: "task-2", candidateSha: SHA_2 },
          { workItemId: "task-3", candidateSha: SHA_3 },
        ],
      });

      setUiLocale("zh");
      await expect(
        client.landWorkItem("proj-1", "task-3", { candidateSha: SHA_3 }),
      ).rejects.toThrow("先合并 #2");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("demo stub supports chain=line, chain=confirm, and chain=stop for all 7 acceptance scenarios", async () => {
    expect(parseDemoConfig("?demo=m8&chain=line")?.board?.chain).toBe("line");
    expect(parseDemoConfig("?demo=m8&chain=confirm")?.board?.chain).toBe("confirm");
    expect(parseDemoConfig("?demo=m8&chain=stop")?.board?.chain).toBe("stop");

    // 1) chain=line: 4 Tasks, #2-#4 Ready in line, #5 waiting, #4 has lineDiff and enabled mergeLine.
    const lineStub = createM8StubRuntime({ chain: "line" });
    const { workItems: lineItems } = await lineStub.m8.listWorkItems("records");
    expect(lineItems.map(i => i.number)).toEqual([2, 3, 4, 5]);
    const c2 = lineItems.find(i => i.id === "chain-2")!;
    const c3 = lineItems.find(i => i.id === "chain-3")!;
    const c4 = lineItems.find(i => i.id === "chain-4")!;
    const c5 = lineItems.find(i => i.id === "chain-5")!;
    expect(c2.state).toBe("ready");
    expect(c2.mergeFirst).toBeUndefined();
    expect(c3.mergeFirst).toBe(2);
    expect(c4.mergeFirst).toBe(3);
    expect(c4.mergeLine?.enabled).toBe(true);
    expect(c5.state === "waiting" && c5.wait.dependency?.code).toBe("merge");

    const c4Detail = await lineStub.m8.getWorkItemDetail("records", "chain-4");
    expect(c4Detail.diff).toContain("src/filter.ts");
    expect(c4Detail.diff).not.toContain("src/parser.ts");
    expect(c4Detail.lineDiff?.diff).toContain("src/parser.ts");
    expect(c4Detail.lineDiff?.diff).toContain("src/query-index.ts");
    expect(c4Detail.lineDiff?.diff).toContain("src/filter.ts");

    // Single merge of #3 while #2 is unmerged is refused with merge_first.
    await expect(
      lineStub.m8.landWorkItem("records", "chain-3", { candidateSha: c3.candidateSha! }),
    ).rejects.toThrow("Merge #2 first");

    // Merging the whole line lands #2, #3, #4 in order.
    const mergedAll = await lineStub.m8.landLine("records", "chain-4", {
      candidates: c4.mergeLine!.enabled
        ? c4.mergeLine!.candidates.map(({ workItemId, candidateSha }) => ({
            workItemId,
            candidateSha,
          }))
        : [],
    });
    expect(mergedAll.merged.map(m => m.taskNumber)).toEqual([2, 3, 4]);
    expect(mergedAll.stopped).toBeUndefined();
    const afterAll = (await lineStub.m8.listWorkItems("records")).workItems;
    expect(afterAll.filter(i => i.state === "landed").map(i => i.number)).toEqual([2, 3, 4]);

    // 2) chain=confirm: #3 needs confirmation so #4 has disabled mergeLine naming #3.
    const confirmStub = createM8StubRuntime({ chain: "confirm" });
    const confirmItems = (await confirmStub.m8.listWorkItems("records")).workItems;
    const confirmC4 = confirmItems.find(i => i.id === "chain-4")!;
    expect(confirmC4.mergeLine).toEqual({
      enabled: false,
      taskNumber: 3,
      code: "confirmation_required",
      reason: "Task #3 requires confirmation before merging.",
    });

    // 3) chain=stop: clicking Merge #2 to #4 lands #2, stops at #3 on local edits, leaves #3 & #4 Ready.
    const stopStub = createM8StubRuntime({ chain: "stop" });
    const stopBefore = (await stopStub.m8.listWorkItems("records")).workItems;
    const stopC4Before = stopBefore.find(i => i.id === "chain-4")!;
    const stopRes = await stopStub.m8.landLine("records", "chain-4", {
      candidates: stopC4Before.mergeLine!.enabled
        ? stopC4Before.mergeLine!.candidates.map(({ workItemId, candidateSha }) => ({
            workItemId,
            candidateSha,
          }))
        : [],
    });
    expect(stopRes.merged.map(m => m.taskNumber)).toEqual([2]);
    expect(stopRes.stopped?.taskNumber).toBe(3);
    expect(stopRes.stopped?.code).toBe("land_refused");

    const stopAfter = (await stopStub.m8.listWorkItems("records")).workItems;
    expect(stopAfter.find(i => i.id === "chain-2")?.state).toBe("landed");
    expect(stopAfter.find(i => i.id === "chain-3")?.state).toBe("ready");
    expect(stopAfter.find(i => i.id === "chain-3")?.mergeFirst).toBeUndefined();
    expect(stopAfter.find(i => i.id === "chain-3")?.buildsOn?.taskNumber).toBe(2);
    expect(stopAfter.find(i => i.id === "chain-4")?.state).toBe("ready");
    expect(stopAfter.find(i => i.id === "chain-4")?.mergeLineResult?.stopped?.taskNumber).toBe(3);
  });
});
