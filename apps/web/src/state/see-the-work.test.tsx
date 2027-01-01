import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  boardSceneSchema,
  conversationEntrySchema,
  workItemSchema,
  type BoardScene,
  type ConversationCardEntry,
  type Project,
  type ProjectCoordinator,
  type WorkItem,
  type WorkItemDetailResponse,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import {
  getStrings,
  setUiLocale,
  STRINGS_EN,
  STRINGS_ZH,
  type UiLocale,
} from "../i18n/strings.js";
import {
  createAddProjectFlowController,
  createFallbackAddProjectDialogController,
  extractGitInitOffer,
  getGitInitOfferCopy,
  localizeAddProjectServerMessage,
  type AddProjectOptions,
} from "./add-project.js";
import {
  buildBoardFilterHud,
  doesFeatureMatchBoardFilter,
  isWorkingRefRunning,
} from "./board-filters.js";
import { buildBoardInterruptedTasks, buildL0WorkingTasks } from "./board-m8.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildHudViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  formatLocalizedBranchStatusLine,
  localizeBoardStatusText,
} from "./board-scene.js";
import { buildDecisionSummary, buildProjectProblems } from "./board-truth.js";
import {
  describeCoordinatorActivity,
  formatCoordinatorLiveBarText,
} from "./m8-coordinator.js";
import {
  buildConversationTimeline,
  buildLiveBarViewModel,
  CLOCK_TICK_LIVE_FAST_MS,
  deriveTaskRowViewModel,
  resolveTaskRowClockIntervalMs,
} from "./m8-legibility.js";
import {
  classifyWorkItemGroup,
  getWorkItemActions,
  getWorkItemStatusMeta,
  groupWorkItemsForSidebar,
  shouldFoldTaskBrief,
} from "./m8-tasks.js";
import {
  applyTaskActivitySignal,
  computeRunningDiffRefetchDelayMs,
  EMPTY_TASK_ACTIVITIES,
  formatTaskActivityParts,
  getProjectTaskActivities,
  getTaskDiffRefreshFingerprint,
  TASK_DIFF_REFETCH_MIN_INTERVAL_MS,
  type TaskActivitySnapshot,
} from "./task-activity.js";
import {
  isDiffFileFolded,
  parseUnifiedDiff,
  toggleDiffFileFold,
} from "./task-diff.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);

const SAMPLE_PROJECT: Project = {
  id: "records",
  name: "Records App",
  path: "/workspace/records",
  addedAt: "2026-12-03T08:50:00.000Z",
};

function makePassedChecks(candidateSha: string) {
  return {
    outcome: "passed" as const,
    candidateSha,
    command: "bun test",
    cwd: ".",
    timeoutSec: 900,
    exitCode: 0 as const,
    finishedAt: "2026-12-03T09:04:00.000Z",
  };
}

function makeWorkItem(overrides: Partial<WorkItem> & { id: string; number: number }): WorkItem {
  const state = overrides.state ?? "working";
  const needsWorkspace = state !== "queued";
  const needsCandidate = state === "ready" || state === "landed" || state === "landing";
  const candidateSha = overrides.candidateSha ?? SHA_D;
  return workItemSchema.parse({
    projectId: "records",
    title: `Task ${overrides.number}`,
    brief: "Short brief.",
    profileId: "default:codex",
    branch: `ygg/task-${overrides.number}`,
    targetBranch: "main",
    featureIds: ["lookup"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:00:00.000Z",
    state,
    ...(needsWorkspace
      ? {
          sessionId: `worker-${overrides.number}`,
          worktreeId: `tree-${overrides.number}`,
          baseSha: SHA_A,
          lastActivityAt: "2026-12-03T09:00:00.000Z",
        }
      : {}),
    ...(needsCandidate
      ? {
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha,
          diffStat: " 1 file changed, 2 insertions(+)",
          checks: makePassedChecks(candidateSha),
        }
      : {}),
    ...overrides,
  });
}

function renderWithLocale(locale: UiLocale, element: React.ReactElement): string {
  setUiLocale(locale);
  return renderToStaticMarkup(element);
}

afterEach(() => {
  setUiLocale("en");
});

describe("see-the-work: running Task row activity, changed files, and last step", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "formats thinking + changed files + elapsed, adding last step once silent >= 20s (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const nowMs = Date.parse("2026-12-03T09:02:40.000Z");
      const running = makeWorkItem({
        id: "task-2",
        number: 2,
        title: "Improve the help text",
        state: "working",
        createdAt: "2026-12-03T09:00:00.000Z",
        updatedAt: "2026-12-03T09:02:00.000Z",
      });

      // Silent 10s (< 20s threshold): shows thinking + changed files + elapsed, no last step yet.
      const recentSnapshot: TaskActivitySnapshot = {
        activity: "thinking",
        changedFiles: 12,
        lastStep: { kind: "edit", at: "2026-12-03T09:02:30.000Z" },
      };
      const recentParts = formatTaskActivityParts(recentSnapshot, {
        nowMs,
        localeOrStrings: strings,
      });
      expect(recentParts?.activityLabel).toBe(locale === "zh" ? "思考中" : "Thinking");
      expect(recentParts?.changedFilesLabel).toBe(
        locale === "zh" ? "已改 12 个文件" : "12 files changed",
      );
      expect(recentParts?.lastStepLabel).toBeNull();

      // Silent 40s (>= 20s threshold): adds last step with elapsed time.
      const silentSnapshot: TaskActivitySnapshot = {
        activity: "thinking",
        changedFiles: 12,
        lastStep: { kind: "edit", at: "2026-12-03T09:02:00.000Z" },
      };
      const row = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: silentSnapshot,
        nowMs,
        strings,
      });

      expect(row.activityLabel).toBe(locale === "zh" ? "思考中" : "Thinking");
      expect(row.changedFilesLabel).toBe(locale === "zh" ? "已改 12 个文件" : "12 files changed");
      expect(row.lastStepLabel).toBe(
        locale === "zh" ? "上一步：改文件，40 秒前" : "Last step: edited files, 40s ago",
      );
      expect(row.timeLabel).toBe(locale === "zh" ? "2 分 40 秒" : "2m 40s");

      const html = renderWithLocale(
        locale,
        <ConversationTaskRow
          row={row}
          workItem={running}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(html).toContain('data-has-activity="true"');
      expect(html).toContain('data-changed-files="12"');
      expect(html).toContain('data-last-step="edit"');
      expect(html).toContain(row.changedFilesLabel!);
      expect(html).toContain(row.lastStepLabel!);
      expect(html).toContain(row.timeLabel!);
    },
  );

  it("ticks every second while a worker has live activity or a coordinator turn is running", () => {
    const nowMs = Date.parse("2026-12-03T09:05:00.000Z");
    const running = makeWorkItem({
      id: "task-2",
      number: 2,
      state: "working",
      createdAt: "2026-12-03T09:00:00.000Z",
    });
    const activities = getProjectTaskActivities(
      applyTaskActivitySignal(EMPTY_TASK_ACTIVITIES, {
        projectId: "records",
        workItemId: "task-2",
        activity: "thinking",
        changedFiles: 4,
        lastStep: { kind: "edit", at: "2026-12-03T09:04:20.000Z" },
      }),
      "records",
    );
    expect(
      resolveTaskRowClockIntervalMs({
        workItems: [running],
        nowMs,
        taskActivities: activities,
      }),
    ).toBe(CLOCK_TICK_LIVE_FAST_MS);

    const coordinator: ProjectCoordinator = {
      profileId: "default:claude",
      model: "claude-opus-4-6",
      sessionId: "c1",
      status: "running",
      activeTurnId: "t1",
      activity: {
        kind: "thinking",
        turnStartedAt: "2026-12-03T09:03:48.000Z",
        lastStep: { kind: "board", at: "2026-12-03T09:04:55.000Z" },
      },
    };
    expect(resolveTaskRowClockIntervalMs({ workItems: [], nowMs, coordinator })).toBe(
      CLOCK_TICK_LIVE_FAST_MS,
    );
  });

  it("keeps running Task rows single-line via CSS and drops least-important parts first", () => {
    const css = readFileSync(new URL("../views/M8Shell.css", import.meta.url), "utf8");
    expect(css).toContain('.m8-live-task-row-wrap[data-has-activity="true"] .m8-live-task-row-btn');
    expect(css).toContain("flex-wrap: nowrap");
    expect(css).toContain(".m8-live-task-last-step");
    expect(css).toContain(".m8-live-task-files");
  });
});

describe("see-the-work: coordinator live bar vs short header pill", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "shows running time and last step in the live bar while keeping the header pill short (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const nowMs = Date.parse("2026-12-03T09:05:00.000Z");
      const coordinator: ProjectCoordinator = {
        profileId: "default:claude",
        model: "claude-opus-4-6",
        sessionId: "c1",
        status: "running",
        activeTurnId: "t1",
        activity: {
          kind: "thinking",
          turnStartedAt: "2026-12-03T09:03:48.000Z",
          lastStep: { kind: "board", at: "2026-12-03T09:04:55.000Z" },
        },
      };

      const liveBarText = formatCoordinatorLiveBarText(coordinator, { nowMs, strings });
      expect(liveBarText?.text).toBe(
        locale === "zh"
          ? "思考中 · 1 分 12 秒 · 刚更新了看板"
          : "Thinking · 1m 12s · just updated the Board",
      );

      // After >= 20s since lastStep, names how long ago.
      const laterText = formatCoordinatorLiveBarText(coordinator, {
        nowMs: Date.parse("2026-12-03T09:05:35.000Z"),
        strings,
      });
      expect(laterText?.text).toBe(
        locale === "zh"
          ? "思考中 · 1 分 47 秒 · 40 秒前更新了看板"
          : "Thinking · 1m 47s · updated the Board 40s ago",
      );

      const liveBar = buildLiveBarViewModel({
        workItems: [],
        pendingDecisions: [],
        coordinator,
        nowMs,
        strings,
      });
      expect(liveBar.activityText).toBe(liveBarText!.text);

      // Header pill stays short without elapsed time or step text.
      const pill = describeCoordinatorActivity(coordinator, false, locale);
      expect(pill?.label).toBe(locale === "zh" ? "思考中…" : "Thinking…");

      const headerHtml = renderWithLocale(
        locale,
        <MiddleHeader
          project={SAMPLE_PROJECT}
          coordinator={coordinator}
          mode="chat"
          onChangeMode={() => {}}
          onOpenCoordinatorSettings={() => {}}
          isDemoMode={false}
          rightPanelOpen={false}
          onToggleRightPanel={() => {}}
          canToggleRightPanel={false}
        />,
      );
      expect(headerHtml).toContain(pill!.label);
      expect(headerHtml).not.toContain(">1 分 12 秒<");
      expect(headerHtml).not.toContain(">1m 12s<");
    },
  );
});

describe("see-the-work: running Task panel brief folding, unfinished diff, and quiet Diff buttons", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "folds long briefs after start, shows unfinished/truncated diff banners, and renders Diff next to Merge (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const longBrief = [
        "Clarify CLI and lookup help copy and include keyboard shortcut hints.",
        "Keep command examples short and match the actual flags supported by lookup.",
        "Show / for focus search, Enter to open a record, and Esc to clear the filter.",
        "Update both the interactive help panel and the inline empty-state hint text.",
      ].join("\n");

      const queuedTask = makeWorkItem({ id: "t-q", number: 20, state: "queued", brief: longBrief });
      expect(shouldFoldTaskBrief(queuedTask, false)).toBe(false);

      const runningTask = makeWorkItem({
        id: "t-run",
        number: 2,
        state: "working",
        brief: longBrief,
      });
      expect(shouldFoldTaskBrief(runningTask, false)).toBe(true);

      const unfinishedDetail: WorkItemDetailResponse = {
        revision: 1,
        workItem: runningTask,
        messages: [],
        cards: [],
        diff: [
          "diff --git a/src/help.ts b/src/help.ts",
          "--- a/src/help.ts",
          "+++ b/src/help.ts",
          "@@ -1,2 +1,3 @@",
          " export const a = 1;",
          "+export const b = 2;",
        ].join("\n"),
        unfinished: true,
        diffTruncated: true,
      };

      const threadHtml = renderWithLocale(
        locale,
        <TaskPanel
          workItem={runningTask}
          detail={unfinishedDetail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[runningTask]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted", workItem: runningTask })}
          cardCallbacks={{
            onResolveApproval: async () => {},
            onAnswerQuestion: async () => {},
            onOpenTask: () => {},
            onLandTask: async () => ({ status: "accepted", workItem: runningTask }),
            onRunHostCheckTask: async () => {},
            onRebaseRetestTask: async () => {},
            onReassignRoute: async () => {},
            onCancelTask: async () => {},
            onDiscardTask: async () => {},
          }}
        />,
      );
      expect(threadHtml).toContain('data-brief-folded="true"');
      expect(threadHtml).toContain('data-action="toggle-brief"');
      expect(threadHtml).toContain(strings.task.briefExpand);

      const diffHtml = renderWithLocale(
        locale,
        <TaskPanel
          workItem={runningTask}
          detail={unfinishedDetail}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[runningTask]}
          activeTab="diff"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted", workItem: runningTask })}
          cardCallbacks={{
            onResolveApproval: async () => {},
            onAnswerQuestion: async () => {},
            onOpenTask: () => {},
            onLandTask: async () => ({ status: "accepted", workItem: runningTask }),
            onRunHostCheckTask: async () => {},
            onRebaseRetestTask: async () => {},
            onReassignRoute: async () => {},
            onCancelTask: async () => {},
            onDiscardTask: async () => {},
          }}
        />,
      );
      expect(diffHtml).toContain('data-diff-unfinished="true"');
      expect(diffHtml.replaceAll("&#x27;", "'")).toContain(strings.task.diff.unfinishedNotice);
      expect(diffHtml).toContain('data-diff-truncated="true"');
      expect(diffHtml.replaceAll("&#x27;", "'")).toContain(strings.task.diff.truncatedNotice);

      // Quiet Diff button next to Merge in ConversationTaskRow, ReadyTaskLines (single & line), and TaskPanel Land tab.
      const readyBase = makeWorkItem({
        id: "t-ready-1",
        number: 1,
        title: "Base change",
        state: "ready",
        candidateSha: SHA_A,
        checks: makePassedChecks(SHA_A),
        commit: {
          subject: "feat: base",
          author: { name: "Lin", email: "lin@example.com" },
          committer: { name: "Lin", email: "lin@example.com" },
          identityFallback: false,
          signingRequested: false,
        },
      });
      const readyChild = makeWorkItem({
        id: "t-ready-2",
        number: 2,
        title: "Follow-up change",
        state: "ready",
        candidateSha: SHA_B,
        checks: makePassedChecks(SHA_B),
        buildsOn: {
          workItemId: "t-ready-1",
          taskNumber: 1,
          candidateSha: SHA_A,
        },
        mergeFirst: 1,
        commit: {
          subject: "feat: follow-up",
          author: { name: "Lin", email: "lin@example.com" },
          committer: { name: "Lin", email: "lin@example.com" },
          identityFallback: false,
          signingRequested: false,
        },
        mergeLine: {
          enabled: true,
          candidates: [
            {
              workItemId: "t-ready-1",
              taskNumber: 1,
              title: "Base change",
              candidateSha: SHA_A,
              subject: "feat: base",
            },
            {
              workItemId: "t-ready-2",
              taskNumber: 2,
              title: "Follow-up change",
              candidateSha: SHA_B,
              subject: "feat: follow-up",
            },
          ],
        },
      });

      const readyRow = deriveTaskRowViewModel({
        workItemId: readyBase.id,
        taskNumber: readyBase.number,
        item: readyBase,
        lifecycleCards: [],
        nowMs: Date.parse("2026-12-03T09:05:00.000Z"),
        strings,
      });
      const rowHtml = renderWithLocale(
        locale,
        <ConversationTaskRow
          row={readyRow}
          workItem={readyBase}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-action="open-diff"');
      expect(rowHtml).toContain(strings.legibility.diff);

      const linesHtml = renderWithLocale(
        locale,
        <ReadyTaskLines
          items={[readyBase, readyChild]}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      const diffBtnMatches = linesHtml.match(/data-action="open-diff"/g) ?? [];
      expect(diffBtnMatches.length).toBe(2);
      expect(linesHtml).toContain(strings.legibility.diff);
    },
  );

  it("preserves file fold state by path when a growing diff inserts new files and throttles refetches", () => {
    const v1 = parseUnifiedDiff(
      [
        "diff --git a/src/b.ts b/src/b.ts",
        "--- a/src/b.ts",
        "+++ b/src/b.ts",
        "@@ -1 +1,2 @@",
        " const b = 1;",
        "+const b2 = 2;",
      ].join("\n"),
    );
    const overrides = toggleDiffFileFold({}, v1.files[0]!);
    expect(isDiffFileFolded(v1.files[0]!, overrides)).toBe(true);

    // A new file `src/a.ts` appears before `src/b.ts`, shifting positional ids.
    const v2 = parseUnifiedDiff(
      [
        "diff --git a/src/a.ts b/src/a.ts",
        "--- a/src/a.ts",
        "+++ b/src/a.ts",
        "@@ -1 +1,2 @@",
        " const a = 1;",
        "+const a2 = 2;",
        "diff --git a/src/b.ts b/src/b.ts",
        "--- a/src/b.ts",
        "+++ b/src/b.ts",
        "@@ -1 +1,2 @@",
        " const b = 1;",
        "+const b2 = 2;",
      ].join("\n"),
    );
    const fileA = v2.files.find(f => f.path === "src/a.ts")!;
    const fileB = v2.files.find(f => f.path === "src/b.ts")!;
    expect(isDiffFileFolded(fileA, overrides)).toBe(false);
    expect(isDiffFileFolded(fileB, overrides)).toBe(true);

    // Throttle refetch helper.
    const fp1 = getTaskDiffRefreshFingerprint({
      activity: "thinking",
      changedFiles: 2,
      lastStep: { kind: "edit", at: "2026-12-03T09:00:00.000Z" },
    });
    const fp2 = getTaskDiffRefreshFingerprint({
      activity: "thinking",
      changedFiles: 3,
      lastStep: { kind: "edit", at: "2026-12-03T09:00:01.000Z" },
    });
    expect(
      computeRunningDiffRefetchDelayMs({
        isDiffTabOpen: false,
        isTaskRunningOrUnfinished: true,
        prevFingerprint: fp1,
        nextFingerprint: fp2,
        lastFetchAtMs: 1_000,
        nowMs: 2_000,
      }),
    ).toBeNull();
    expect(
      computeRunningDiffRefetchDelayMs({
        isDiffTabOpen: true,
        isTaskRunningOrUnfinished: true,
        prevFingerprint: fp1,
        nextFingerprint: fp2,
        lastFetchAtMs: 1_000,
        nowMs: 2_000,
      }),
    ).toBe(TASK_DIFF_REFETCH_MIN_INTERVAL_MS - 1_000);
    expect(
      computeRunningDiffRefetchDelayMs({
        isDiffTabOpen: true,
        isTaskRunningOrUnfinished: true,
        prevFingerprint: fp1,
        nextFingerprint: fp2,
        lastFetchAtMs: 1_000,
        nowMs: 5_000,
      }),
    ).toBe(0);
  });
});

describe("see-the-work: sidebar Done vs Closed, coordinatorHandles, and multi-routed chips", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "puts merged Tasks in Done, cancelled/discarded in Closed, and omits Done when only cancelled exist (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const cancelled1 = makeWorkItem({ id: "t-c1", number: 1, title: "Cancelled one", state: "cancelled" });
      const cancelled2 = makeWorkItem({ id: "t-c2", number: 2, title: "Cancelled two", state: "cancelled" });
      const discarded = makeWorkItem({ id: "t-d1", number: 3, title: "Discarded one", state: "discarded" });
      const landed = makeWorkItem({
        id: "t-l1",
        number: 4,
        title: "Merged one",
        state: "landed",
        candidateSha: SHA_C,
        checks: makePassedChecks(SHA_C),
        landedAt: "2026-12-03T09:10:00.000Z",
      });

      expect(classifyWorkItemGroup(cancelled1)).toBe("closed");
      expect(classifyWorkItemGroup(discarded)).toBe("closed");
      expect(classifyWorkItemGroup(landed)).toBe("done");

      // Only two cancelled Tasks and none merged: Closed shows both, Done does not appear.
      const onlyCancelled = groupWorkItemsForSidebar([cancelled1, cancelled2]);
      expect(onlyCancelled.done).toHaveLength(0);
      expect(onlyCancelled.closed.map(t => t.id)).toEqual(["t-c2", "t-c1"]);

      const onlyCancelledHtml = renderWithLocale(
        locale,
        <SidebarContent
          projects={[SAMPLE_PROJECT]}
          selectedProjectId={SAMPLE_PROJECT.id}
          taskGroups={onlyCancelled}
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
      expect(onlyCancelledHtml).not.toContain('data-sidebar-group="done"');
      expect(onlyCancelledHtml).toContain('data-sidebar-group="closed"');
      expect(onlyCancelledHtml).toContain(strings.sidebar.groups.closed);

      // Mixed: Done holds only merged, Closed holds cancelled + discarded.
      const mixed = groupWorkItemsForSidebar([cancelled1, discarded, landed]);
      expect(mixed.done.map(t => t.id)).toEqual(["t-l1"]);
      expect(mixed.closed.map(t => t.id)).toEqual(["t-d1", "t-c1"]);
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "treats coordinatorHandles interrupted/failed Tasks as working (never Needs you, no Continue) everywhere (%s)",
    locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const handledInterrupted = makeWorkItem({
        id: "t-h1",
        number: 10,
        title: "Add a sort option",
        state: "interrupted",
        coordinatorHandles: true,
        detail: "Worker interrupted",
      });
      const handledFailed = makeWorkItem({
        id: "t-h2",
        number: 11,
        title: "Retry index build",
        state: "failed",
        coordinatorHandles: true,
        detail: "Check failed",
      });

      // Sidebar & icon rail counts.
      const groups = groupWorkItemsForSidebar([handledInterrupted, handledFailed]);
      expect(groups.needsYou).toHaveLength(0);
      expect(groups.attentionCount).toBe(0);
      expect(groups.working.map(t => t.id)).toEqual(["t-h1", "t-h2"]);
      expect(groups.activeCount).toBe(2);

      // Status meta & actions: no Continue button.
      expect(getWorkItemActions(handledInterrupted).canContinue).toBe(false);
      expect(getWorkItemActions(handledFailed).canContinue).toBe(false);
      expect(getWorkItemStatusMeta(handledInterrupted).label).toBe(
        strings.task.status.coordinatorHandling,
      );
      expect(getWorkItemStatusMeta(handledInterrupted).tone).toBe("active");

      // Live bar: working, 0 needsYou.
      const liveBar = buildLiveBarViewModel({
        coordinator: null,
        workItems: [handledInterrupted, handledFailed],
        pendingDecisions: [],
        strings,
      });
      expect(liveBar.needsYouCount).toBe(0);
      expect(liveBar.workingCount).toBe(2);

      // Conversation row: no Continue, not needs_you tone.
      const row = deriveTaskRowViewModel({
        workItemId: handledInterrupted.id,
        taskNumber: handledInterrupted.number,
        item: handledInterrupted,
        lifecycleCards: [],
        nowMs: Date.parse("2026-12-03T09:05:00.000Z"),
        strings,
      });
      expect(row.tone).toBe("working");
      expect(row.canContinue).toBe(false);
      expect(row.needsYouLabel).toBeNull();
      expect(row.statusLabel).toBe(strings.legibility.states.coordinatorHandling);

      // Board: excluded from interrupted tasks & project problems, still active in working refs.
      const workItemsById = new Map([
        [handledInterrupted.id, handledInterrupted],
        [handledFailed.id, handledFailed],
      ]);
      expect(buildBoardInterruptedTasks({ scene: null, workItemsById, locale })).toHaveLength(0);
      expect(
        isWorkingRefRunning(
          {
            featureId: "lookup",
            declared: true,
            observed: false,
            executing: false,
            task: {
              workItemId: handledInterrupted.id,
              number: handledInterrupted.number,
              label: `#${handledInterrupted.number}`,
              title: handledInterrupted.title,
              openIntent: {
                code: "open_task",
                params: { workItemId: handledInterrupted.id },
                enabled: true,
                disabledReason: null,
              },
            },
          },
          workItemsById,
        ),
      ).toBe(true);
    },
  );

  it("renders one routed chip for each Task a message went to", () => {
    const task4 = makeWorkItem({ id: "t-4", number: 4, title: "Sort options" });
    const task5 = makeWorkItem({ id: "t-5", number: 5, title: "Filter bar" });
    const entries = [
      conversationEntrySchema.parse({
        id: "msg-1",
        projectId: "records",
        seq: 1,
        createdAt: "2026-12-03T09:01:00.000Z",
        kind: "message",
        message: { role: "user", text: "Apply the same keyboard shortcuts to both.", anchors: [] },
      }),
      conversationEntrySchema.parse({
        id: "card-r1",
        projectId: "records",
        seq: 2,
        createdAt: "2026-12-03T09:01:01.000Z",
        kind: "card",
        card: {
          kind: "task_routed",
          workItemId: "t-4",
          taskNumber: 4,
          messageId: "msg-1",
          workItemMessageId: "wm-1",
          delivery: "delivered",
          source: "coordinator",
        },
      }),
      conversationEntrySchema.parse({
        id: "card-r2",
        projectId: "records",
        seq: 3,
        createdAt: "2026-12-03T09:01:02.000Z",
        kind: "card",
        card: {
          kind: "task_routed",
          workItemId: "t-5",
          taskNumber: 5,
          messageId: "msg-1",
          workItemMessageId: "wm-2",
          delivery: "delivered",
          source: "coordinator",
        },
      }),
    ];

    const timeline = buildConversationTimeline({
      entries,
      workItems: [task4, task5],
      nowMs: Date.parse("2026-12-03T09:02:00.000Z"),
    });
    const msgItem = timeline.find(item => item.kind === "message");
    expect(msgItem?.kind).toBe("message");
    if (msgItem?.kind === "message") {
      expect(msgItem.routedChips.map(chip => chip.taskNumber)).toEqual([4, 5]);
      expect(msgItem.routedChips.map(chip => chip.title)).toEqual(["Sort options", "Filter bar"]);
    }
  });
});

describe("see-the-work: Board branch status line, deferred count, L1/L2 detail, and coordinatorHandles", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "formats branch status lines with passed samples and independent proof only when > 0 (%s)",
    locale => {
      const zeroCounts = {
        failed: 0,
        stale: 0,
        untested: 0,
        passed_verified: 0,
        passed_unfalsified: 0,
      };
      const noProof = formatLocalizedBranchStatusLine(4, zeroCounts, 0, 16, locale);
      expect(noProof).toContain(locale === "zh" ? "16 个样例通过" : "16 samples passed");
      expect(noProof).not.toContain("未验证");
      expect(noProof).not.toContain("unverified");
      expect(noProof).not.toContain("独立验收证明");
      expect(noProof).not.toContain("independent proof");

      const withProof = formatLocalizedBranchStatusLine(4, zeroCounts, 3, 13, locale);
      expect(withProof).toContain(locale === "zh" ? "16 个样例通过" : "16 samples passed");
      expect(withProof).toContain(
        locale === "zh" ? "其中 3 个有独立验收证明" : "3 with independent proof",
      );
    },
  );

  it.each(["en", "zh"] as UiLocale[])(
    "shows Deferred count in header when present, excludes deferred from untested, and keeps L1/L2 unverified explanation (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const config = parseDemoConfig("?demo=m8&see=work")!;
      const stub = createM8StubRuntime(config.board);
      const res = await stub.api.getBoardScene("records");
      expect(res.status).toBe("ok");
      if (res.status !== "ok") return;
      const scene: BoardScene = res.scene;

      // Deferred count appears in HUD counts & primary filter pills.
      expect(scene.hud.counts.deferred).toBe(1);
      const hud = buildHudViewModel(scene, "all");
      expect(hud.counts.find(c => c.key === "deferred")?.count).toBe(1);
      const deferredPill = hud.primaryFilters.find(p => p.key === "deferred");
      expect(deferredPill?.label).toBe(locale === "zh" ? "已推迟" : "Deferred");
      expect(deferredPill?.count).toBe(1);

      expect(doesFeatureMatchBoardFilter(scene, "bulk-import", "deferred")).toBe(true);
      expect(doesFeatureMatchBoardFilter(scene, "bulk-import", "untested")).toBe(false);

      // Export branch has passing samples without proof + 1 deferred feature (NOT counted in untested;
      // the 1 untested feature is the existing audit-log/summary feature, so it is 1 untested, not 2).
      const exportBranch = buildBranchNodeViewModels(scene, "all").find(
        b => b.branchId === "export",
      )!;
      const exportRail = buildBranchRailViewModel(scene, "export")!;
      for (const line of [exportBranch.statusLine, exportRail.statusLine]) {
        expect(line).toContain(locale === "zh" ? "个样例通过" : "samples passed");
        expect(line).not.toContain(locale === "zh" ? "2 个没测" : "2 untested");
        expect(line).not.toContain(locale === "zh" ? "独立验收证明" : "independent proof");
      }

      // L1 feature & L2 sample keep "Passed · Unverified" / "已通过 · 未验证" and its explanation.
      const featureWithUnverified = scene.rail.features.find(
        f => f.sampleCounts.passed_unfalsified > 0,
      )!;
      expect(featureWithUnverified).toBeDefined();
      const l1 = buildL1RailViewModel(scene, featureWithUnverified.featureId)!;
      const unverifiedSample = l1.samples.items.find(
        s => s.status.token.code === "passed_unfalsified",
      );
      expect(unverifiedSample).toBeDefined();
      expect(localizeBoardStatusText(unverifiedSample!.status.token.code, locale)).toBe(
        locale === "zh" ? "已通过 · 未验证" : "Passed · unverified",
      );

      const sampleRes = await stub.api.getBoardSampleScene(
        "records",
        featureWithUnverified.featureId,
        unverifiedSample!.id,
      );
      expect(sampleRes.status).toBe("ok");
      if (sampleRes.status === "ok") {
        const l2 = buildL2RailViewModel(sampleRes.sample, scene);
        expect(localizeBoardStatusText(l2.status.token.code, locale)).toBe(
          locale === "zh" ? "已通过 · 未验证" : "Passed · unverified",
        );
      }

      // Without deferred features, Deferred pill is absent.
      const noDeferredScene = boardSceneSchema.parse({
        ...scene,
        hud: { ...scene.hud, counts: { ...scene.hud.counts, deferred: undefined } },
        map: {
          ...scene.map,
          features: scene.map.features.filter(f => f.featureId !== "bulk-import"),
        },
      });
      expect(
        buildBoardFilterHud(noDeferredScene, null, strings).primaryFilters.some(
          p => p.key === "deferred",
        ),
      ).toBe(false);

      // Coordinator-handled Task #10 excluded from Board interrupted/problem lists.
      const workItems = (await stub.m8.listWorkItems("records")).workItems;
      const workItemsById = new Map(workItems.map(item => [item.id, item] as const));
      expect(buildBoardInterruptedTasks({ scene, workItemsById, locale })).toHaveLength(0);
      const handledProblemScene = boardSceneSchema.parse({
        ...scene,
        m8: {
          ...scene.m8!,
          problems: [
            {
              kind: "failed_task",
              featureIds: [],
              task: {
                workItemId: "task-10",
                number: 10,
                label: "#10",
                title: "Add a sort option",
                openIntent: {
                  code: "open_task",
                  params: { workItemId: "task-10" },
                  enabled: true,
                  disabledReason: null,
                },
              },
            },
          ],
          decisionSummary: {
            text: "No decisions pending",
            failedTasks: 1,
            planned: 0,
            untested: 0,
            untestedFeatureIds: [],
          },
        },
      });
      expect(buildProjectProblems(handledProblemScene, locale, workItemsById)).toHaveLength(0);
      expect(buildDecisionSummary(handledProblemScene, locale, workItemsById)?.facts).toHaveLength(0);
      expect(
        buildL0WorkingTasks(
          boardSceneSchema.parse({
            ...scene,
            m8: {
              ...scene.m8!,
              working: [
                ...(scene.m8?.working ?? []),
                {
                  featureId: "lookup",
                  declared: true,
                  observed: false,
                  executing: false,
                  task: {
                    workItemId: "task-10",
                    number: 10,
                    label: "#10",
                    title: "Add a sort option",
                    openIntent: {
                      code: "open_task",
                      params: { workItemId: "task-10" },
                      enabled: true,
                      disabledReason: null,
                    },
                  },
                },
              ],
            },
          }),
          locale,
          workItemsById,
        ).find(t => t.workItemId === "task-10")?.stateText,
      ).toBe(strings.task.status.coordinatorHandling);
    },
  );
});

describe("see-the-work: missing folder creation flow and demo stub", () => {
  it.each(["en", "zh"] as UiLocale[])(
    "offers to create a missing folder on folder_missing and resends with createFolder: true (%s)",
    async locale => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const err = new ApiClientError(400, "This folder doesn't exist yet.", "folder_missing");
      const offer = extractGitInitOffer(err, "/workspace/new-folder");
      expect(offer).toEqual({ path: "/workspace/new-folder", code: "folder_missing" });

      const copy = getGitInitOfferCopy("folder_missing", strings);
      expect(copy.title).toBe(strings.addProject.folderMissingTitle);
      expect(copy.confirmLabel).toBe(strings.addProject.folderMissingCreate);

      // Fallback manual dialog flow
      const calls: { path: string; options?: AddProjectOptions }[] = [];
      let closed = false;
      const dialog = createFallbackAddProjectDialogController({
        onAdd: async (path, options) => {
          calls.push({ path, options });
          if (!options?.createFolder) throw err;
        },
        onClose: () => {
          closed = true;
        },
        onStateChange: () => {},
        getStrings: () => strings,
        getLocale: () => locale,
      });
      dialog.setPath("/workspace/new-folder");
      await dialog.submit();
      expect(dialog.getState().offer).toEqual(offer);
      await dialog.acceptOffer();
      expect(calls).toEqual([
        { path: "/workspace/new-folder", options: undefined },
        { path: "/workspace/new-folder", options: { createFolder: true } },
      ]);
      expect(closed).toBe(true);

      // Folder picker flow
      const pickerCalls: { path: string; options?: AddProjectOptions }[] = [];
      const flow = createAddProjectFlowController({
        onPickDirectory: async () => ({ status: "picked", path: "/workspace/new-folder" }),
        onAdd: async (path, options) => {
          pickerCalls.push({ path, options });
          if (!options?.createFolder) throw err;
        },
        onStateChange: () => {},
        getStrings: () => strings,
        getLocale: () => locale,
      });
      await flow.startAddProject();
      expect(flow.getState().pendingGitInit).toEqual(offer!);
      await flow.acceptGitInit();
      expect(pickerCalls).toEqual([
        { path: "/workspace/new-folder", options: undefined },
        { path: "/workspace/new-folder", options: { createFolder: true } },
      ]);

      // Parent folder missing message localization
      const localized = localizeAddProjectServerMessage(
        "The folder “/workspace/no-parent” doesn't exist. Create it first, or choose another place.",
        locale,
      );
      expect(localized).toContain("/workspace/no-parent");
      if (locale === "zh") {
        expect(localized).toContain("不存在");
      }
    },
  );

  it("demo stub supports add=missing and see=work without a server", async () => {
    const missingStub = createM8StubRuntime(parseDemoConfig("?demo=m8&add=missing")!.board);
    const picked = await missingStub.api.pickDirectory();
    expect(picked).toEqual({ status: "picked", path: "/workspace/new-folder" });
    await expect(missingStub.api.addProject("/workspace/new-folder")).rejects.toMatchObject({
      status: 400,
      code: "folder_missing",
    });
    const created = await missingStub.api.addProject("/workspace/new-folder", {
      createFolder: true,
    });
    expect(created.path).toBe("/workspace/new-folder");
    await expect(
      missingStub.api.addProject("/workspace/no-parent/new-folder"),
    ).rejects.toMatchObject({ status: 400 });

    const workStub = createM8StubRuntime(parseDemoConfig("?demo=m8&see=work")!.board);
    const detail = await workStub.m8.getWorkItemDetail("records", "task-2");
    expect(detail.unfinished).toBe(true);
    expect(detail.diff).toContain("src/help.ts");
    const conv = await workStub.m8.getConversation("records");
    expect(conv.conversation.coordinator?.activity?.lastStep?.kind).toBe("board");
    expect(conv.conversation.coordinator?.activity?.turnStartedAt).toBeTruthy();
    const routedForFollowup = conv.entries.filter(
      (e): e is ConversationCardEntry =>
        e.kind === "card" && e.card.kind === "task_routed" && e.card.messageId === "followup",
    );
    expect(routedForFollowup).toHaveLength(2);
  });
});

describe("see-the-work: Chinese copy conventions", () => {
  it("never uses 说 and keeps 主 Agent, 执行 Agent, 改动, 合并 in new strings", () => {
    const zhSamples = [
      STRINGS_ZH.board.counts.deferred,
      STRINGS_ZH.board.branchPassedSamples(16),
      STRINGS_ZH.board.branchVerifiedSamples(3),
      STRINGS_ZH.boardFilters.deferred,
      STRINGS_ZH.sidebar.groups.closed,
      STRINGS_ZH.task.status.coordinatorHandling,
      STRINGS_ZH.task.briefExpand,
      STRINGS_ZH.task.briefCollapse,
      STRINGS_ZH.task.diff.unfinishedNotice,
      STRINGS_ZH.task.diff.truncatedNotice,
      STRINGS_ZH.legibility.diff,
      STRINGS_ZH.legibility.merge,
      STRINGS_ZH.taskActivity.changedFiles(12),
      STRINGS_ZH.taskActivity.lastStep(STRINGS_ZH.taskActivity.stepKinds.edit, STRINGS_ZH.taskActivity.stepAgo.seconds(40)),
      STRINGS_ZH.coordinatorActivity.stepsJust.board,
      STRINGS_ZH.coordinatorActivity.stepsAgo.board(STRINGS_ZH.taskActivity.stepAgo.seconds(40)),
      STRINGS_ZH.addProject.folderMissingTitle,
      STRINGS_ZH.addProject.folderMissingBody,
      STRINGS_ZH.addProject.folderMissingNote,
      STRINGS_ZH.addProject.folderMissingCreate,
      STRINGS_ZH.serverMessages.folderMissing,
      STRINGS_ZH.serverMessageFormats.parentFolderMissing("/tmp/parent"),
    ];
    for (const sample of zhSamples) {
      expect(sample).not.toContain("说");
      expect(sample).not.toContain("协调器");
    }
    expect(STRINGS_ZH.task.status.coordinatorHandling).toContain("主 Agent");
    expect(STRINGS_ZH.task.diff.unfinishedNotice).toContain("执行 Agent");
    expect(STRINGS_ZH.legibility.diff).toBe("改动");
    expect(STRINGS_ZH.legibility.merge).toBe("合并");
    expect(STRINGS_EN.sidebar.groups.closed).toBe("Closed");
    expect(STRINGS_ZH.sidebar.groups.closed).toBe("已关闭");
  });
});
