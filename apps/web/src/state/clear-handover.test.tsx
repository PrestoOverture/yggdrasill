import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  EventEnvelope,
  PendingDecisionEntry,
  Project,
  WorkItem,
  WorkItemMessage,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { ReviewVerdictLine } from "../views/CheckEvidence.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { MergeLineTriggerButton } from "../views/MergeLineControls.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  attachSettingsEscapeListener,
  evaluateSettingsCloseAttempt,
  type EscapeKeyEventLike,
  type EscapeKeyEventTargetLike,
} from "./agent-settings.js";
import { foldSessionEnvelopes } from "./events.js";
import {
  buildDecisionsTrayViewModel,
  buildLiveBarViewModel,
  deriveTaskRowViewModel,
  formatSidebarRunningTaskMeta,
  isLiveWorkItemForTimer,
} from "./m8-legibility.js";
import {
  createDiscardConfirmation,
  findDependentTasksBuildingOn,
  groupWorkItemsForSidebar,
  mergeTaskThreadEntries,
  summarizeNeedsYou,
} from "./m8-tasks.js";
import { resolveLineMergeProgress } from "./merge-line.js";
import type { TaskActivityByWorkItem, TaskActivityValue } from "./task-activity.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");
const SHA_BASE = "1".repeat(40);
const SHA_2 = "2".repeat(40);
const SHA_3 = "3".repeat(40);
const SHA_4 = "4".repeat(40);
const SHA_5 = "5".repeat(40);
const SHA_6 = "6".repeat(40);

const SAMPLE_PROJECT: Project = {
  id: "proj-1",
  name: "Ledger",
  path: "/tmp/ledger",
  addedAt: "2026-12-04T08:00:00.000Z",
};

const NOOP_CALLBACKS: CardActionCallbacks = {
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

type GenericElement = {
  type: unknown;
  props: Record<string, unknown> & { children?: ReactNode };
};

function findElements(
  node: ReactNode,
  predicate: (el: GenericElement) => boolean,
  found: GenericElement[] = [],
): GenericElement[] {
  if (!node) return found;
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, found);
    return found;
  }
  if (isValidElement(node)) {
    const el = node as unknown as GenericElement;
    if (predicate(el)) found.push(el);
    if (typeof el.type === "function") {
      try {
        findElements((el.type as (props: Record<string, unknown>) => ReactNode)(el.props), predicate, found);
      } catch {
        // Skip components that rely on hooks when walking pure trees.
      }
    } else if (el.props?.children) {
      findElements(el.props.children, predicate, found);
    }
  }
  return found;
}

function makeWorkingTask(overrides: {
  id: string;
  number: number;
  title?: string;
  createdAt?: string;
  workStartedAt?: string;
  buildsOn?: WorkItem["buildsOn"];
  mergeFirst?: number;
  dependsOn?: string[];
  phase?: WorkItem["phase"];
}): WorkItem {
  return {
    id: overrides.id,
    projectId: SAMPLE_PROJECT.id,
    number: overrides.number,
    title: overrides.title ?? `Task ${overrides.number}`,
    brief: `Implement feature #${overrides.number} cleanly.`,
    profileId: "default:codex",
    sessionId: `worker-${overrides.number}`,
    branch: `ygg/task-${overrides.number}`,
    targetBranch: "main",
    featureIds: ["feat-1"],
    dependsOn: overrides.dependsOn ?? [],
    ...(overrides.buildsOn ? { buildsOn: overrides.buildsOn } : {}),
    ...(overrides.mergeFirst !== undefined ? { mergeFirst: overrides.mergeFirst } : {}),
    overlappingWorkItemIds: [],
    createdAt: overrides.createdAt ?? "2026-12-04T09:00:00.000Z",
    updatedAt: "2026-12-04T09:05:00.000Z",
    ...(overrides.workStartedAt ? { workStartedAt: overrides.workStartedAt } : {}),
    state: "working",
    phase: overrides.phase ?? "worker",
  };
}

function makeReadyTask(overrides: {
  id: string;
  number: number;
  title?: string;
  candidateSha?: string;
  state?: "ready" | "landing" | "landed";
  buildsOn?: WorkItem["buildsOn"];
  mergeFirst?: number;
  dependsOn?: string[];
  mergeLine?: WorkItem["mergeLine"];
  reviewSummary?: string;
}): WorkItem {
  const sha = overrides.candidateSha ?? SHA_2;
  const state = overrides.state ?? "ready";
  const base = {
    id: overrides.id,
    projectId: SAMPLE_PROJECT.id,
    number: overrides.number,
    title: overrides.title ?? `Task ${overrides.number}`,
    brief: `Deliver #${overrides.number}.`,
    profileId: "default:codex",
    sessionId: `worker-${overrides.number}`,
    branch: `ygg/6ed8fb0e-ca96-4a8f-b324-task-${overrides.number}`,
    targetBranch: "main",
    featureIds: ["feat-1"],
    dependsOn: overrides.dependsOn ?? [],
    ...(overrides.buildsOn ? { buildsOn: overrides.buildsOn } : {}),
    ...(overrides.mergeFirst !== undefined ? { mergeFirst: overrides.mergeFirst } : {}),
    ...(overrides.mergeLine ? { mergeLine: overrides.mergeLine } : {}),
    overlappingWorkItemIds: [],
    createdAt: "2026-12-04T08:00:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
    readyAt: "2026-12-04T09:00:00.000Z",
    baseSha: SHA_BASE,
    tipSha: sha,
    targetSha: SHA_BASE,
    candidateSha: sha,
    diffStat: "1 file changed, 10 insertions(+)",
    commit: {
      subject: `feat: task ${overrides.number}`,
      author: { name: "Alex", email: "alex@example.com" },
      committer: { name: "Alex", email: "alex@example.com" },
      identityFallback: false,
      signingRequested: false,
    },
    checks: {
      outcome: "passed" as const,
      candidateSha: sha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 600,
      exitCode: 0 as const,
      finishedAt: "2026-12-04T09:00:00.000Z",
      counts: { passed: 5, failed: 0, skipped: 0 },
    },
    ...(overrides.reviewSummary
      ? {
          reviewVerdict: {
            outcome: "approved" as const,
            summary: overrides.reviewSummary,
          },
        }
      : {}),
  };
  if (state === "landed") {
    return { ...base, state: "landed", landedAt: "2026-12-04T09:05:00.000Z" };
  }
  return { ...base, state };
}

function makeCoordinatorDecision(
  id: string,
  kind: "question" | "approval",
  text: string,
  seq = 10,
): PendingDecisionEntry {
  return {
    id,
    projectId: SAMPLE_PROJECT.id,
    seq,
    createdAt: "2026-12-04T09:10:00.000Z",
    kind: "card",
    card:
      kind === "question"
        ? {
            kind: "question",
            sessionId: "coordinator-1",
            text,
            resolution: null,
          }
        : {
            kind: "approval",
            sessionId: "coordinator-1",
            requestId: `req-${id}`,
            title: text,
            options: [
              { optionId: "allow", name: "Allow once", kind: "allow_once" },
              { optionId: "reject", name: "Reject", kind: "reject_once" },
            ],
            resolution: null,
          },
  };
}

function createFakeKeyTarget(): EscapeKeyEventTargetLike & {
  dispatch: (event: EscapeKeyEventLike) => void;
  listenerCount: () => number;
} {
  const listeners = new Set<(event: EscapeKeyEventLike) => void>();
  return {
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    dispatch(event) {
      for (const listener of [...listeners]) {
        listener(event);
      }
    },
    listenerCount: () => listeners.size,
  };
}

afterEach(() => {
  setUiLocale("en");
});

describe("see-the-work 2.8: live bar running Tasks, sidebar activity, and workStartedAt", () => {
  const nowMs = Date.parse("2026-12-04T09:10:00.000Z");

  it.each<UiLocale>(["en", "zh"])(
    "shows up to 3 running Tasks (+N more) in the live bar, keeps coordinator first, and opens clicked Task (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const t4 = makeWorkingTask({
        id: "task-4",
        number: 4,
        title: "Monthly budgets",
        createdAt: new Date(nowMs - 600_000).toISOString(), // 10m ago
        workStartedAt: new Date(nowMs - 72_000).toISOString(), // 1m 12s ago
      });
      const t5 = makeWorkingTask({
        id: "task-5",
        number: 5,
        title: "CSV export",
        createdAt: new Date(nowMs - 500_000).toISOString(),
        workStartedAt: new Date(nowMs - 140_000).toISOString(), // 2m 20s ago
      });
      const t6 = makeWorkingTask({
        id: "task-6",
        number: 6,
        title: "Tag filter",
        workStartedAt: new Date(nowMs - 30_000).toISOString(), // 30s
      });
      const t7 = makeWorkingTask({
        id: "task-7",
        number: 7,
        title: "Summary chart",
        workStartedAt: new Date(nowMs - 15_000).toISOString(),
      });
      const t8 = makeWorkingTask({
        id: "task-8",
        number: 8,
        title: "Print styles",
        workStartedAt: new Date(nowMs - 10_000).toISOString(),
      });

      const activities: TaskActivityByWorkItem = new Map<string, TaskActivityValue>([
        ["task-4", { activity: "edit", changedFiles: 7 }],
        [
          "task-5",
          {
            activity: "thinking",
            changedFiles: 3,
            lastStep: { kind: "edit", at: new Date(nowMs - 40_000).toISOString() },
          },
        ],
      ]);

      // 1. Coordinator idle, #4 running: live bar shows #4's activity, changed files, and workStartedAt elapsed
      const idleCoordBar = buildLiveBarViewModel({
        coordinator: {
          sessionId: "coord-1",
          profileId: "default:claude",
          status: "idle",
        },
        workItems: [t4],
        pendingDecisions: [],
        taskActivities: activities,
        nowMs,
        strings,
      });
      expect(idleCoordBar.visible).toBe(true);
      expect(idleCoordBar.activityText).toBeNull();
      expect(idleCoordBar.runningTasks).toHaveLength(1);
      expect(idleCoordBar.runningTasks[0]!.summary).toBe(
        locale === "zh"
          ? "#4 正在改文件 · 已改 7 个文件 · 1 分 12 秒"
          : "#4 Editing files · 7 files changed · 1m 12s",
      );
      expect(idleCoordBar.countsText).toBe(strings.legibility.liveCounts.working(1));

      // 2. Coordinator running + 5 running Tasks: coordinator stays first, max 3 Task lines, then +2 more
      const busyBar = buildLiveBarViewModel({
        coordinator: {
          sessionId: "coord-1",
          profileId: "default:claude",
          status: "running",
          activeTurnId: "turn-1",
          activity: {
            kind: "thinking",
            turnStartedAt: new Date(nowMs - 45_000).toISOString(),
          },
        },
        workItems: [t4, t5, t6, t7, t8],
        pendingDecisions: [],
        taskActivities: activities,
        nowMs,
        strings,
      });
      expect(busyBar.runningTasks).toHaveLength(3);
      expect(busyBar.runningTasks.map(t => t.taskNumber)).toEqual([4, 5, 6]);
      expect(busyBar.runningTasksOverflow).toBe(2);
      expect(busyBar.runningTasks[1]!.lastStepLabel).toBe(
        locale === "zh" ? "上一步：改文件，40 秒前" : "Last step: edited files, 40s ago",
      );

      const html = renderToStaticMarkup(<ConversationLiveBar liveBar={busyBar} />);
      const coordIdx = html.indexOf("m8-live-bar-activity");
      const tasksIdx = html.indexOf("m8-live-bar-tasks");
      const countsIdx = html.indexOf("m8-live-bar-counts");
      expect(coordIdx).toBeGreaterThan(-1);
      expect(tasksIdx).toBeGreaterThan(coordIdx);
      expect(countsIdx).toBeGreaterThan(tasksIdx);
      expect(html).toContain(strings.legibility.liveBarMoreTasks(2));
      expect(html).toContain('data-live-bar-task="task-4"');
      expect(html).toContain('data-live-bar-task="task-5"');
      expect(html).toContain('data-live-bar-task="task-6"');
      expect(html).not.toContain('data-live-bar-task="task-7"');

      // 3. Clicking a running Task line opens that Task
      const opened: Array<{ id: string; tab?: string }> = [];
      const tree = ConversationLiveBar({
        liveBar: idleCoordBar,
        onOpenTask: (id, tab) => opened.push({ id, tab }),
      });
      const taskBtns = findElements(
        tree,
        el => el.type === "button" && el.props["data-live-bar-task"] === "task-4",
      );
      expect(taskBtns).toHaveLength(1);
      (taskBtns[0]!.props.onClick as () => void)();
      expect(opened).toEqual([{ id: "task-4", tab: "thread" }]);

      // 4. Narrow-window container rules match the Task row's drop order (last-step -> files -> activity)
      const css = readFileSync(resolve(REPO_ROOT, "apps/web/src/views/M8Shell.css"), "utf8");
      expect(css).toMatch(
        /@container\s*\(max-width:\s*640px\)[\s\S]*?\.m8-live-bar-task-last-step\s*\{[^}]*display:\s*none;/,
      );
      expect(css).toMatch(
        /@container\s*\(max-width:\s*480px\)[\s\S]*?\.m8-live-bar-task-files\s*\{[^}]*display:\s*none;/,
      );
      expect(css).toMatch(/@container\s*\(max-width:\s*340px\)[\s\S]*?\.m8-live-bar-task-activity/);
    },
  );

  it.each<UiLocale>(["en", "zh"])(
    "shows short running activity, elapsed from workStartedAt, and On top of #n in the sidebar; waiting Tasks show no clock (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const stackedRunning = makeWorkingTask({
        id: "task-4",
        number: 4,
        title: "Monthly budgets",
        createdAt: new Date(nowMs - 900_000).toISOString(), // 15m ago (waiting)
        workStartedAt: new Date(nowMs - 72_000).toISOString(), // 1m 12s ago (working)
        buildsOn: { workItemId: "task-3", taskNumber: 3, candidateSha: SHA_3 },
        mergeFirst: 3,
      });
      const legacyRunning = makeWorkingTask({
        id: "task-5",
        number: 5,
        title: "Legacy task",
        createdAt: new Date(nowMs - 45_000).toISOString(), // no workStartedAt -> falls back to createdAt
      });
      const waitingTask: WorkItem = {
        id: "task-6",
        projectId: SAMPLE_PROJECT.id,
        number: 6,
        title: "Waiting task",
        brief: "Wait on #5",
        profileId: "default:codex",
        branch: "ygg/task-6",
        targetBranch: "main",
        featureIds: ["feat-1"],
        dependsOn: ["task-5"],
        overlappingWorkItemIds: [],
        createdAt: new Date(nowMs - 300_000).toISOString(),
        updatedAt: new Date(nowMs - 300_000).toISOString(),
        state: "waiting",
        wait: {
          reason: "dependency",
          dependency: { code: "ready", workItemId: "task-5", taskNumber: 5 },
          detail: "Waiting for #5 to be Ready",
          owner: { kind: "work_item", workItemId: "task-5" },
          since: new Date(nowMs - 300_000).toISOString(),
          nextCheckAt: new Date(nowMs + 60_000).toISOString(),
        },
      };

      const activities: TaskActivityByWorkItem = new Map([["task-4", "edit"]]);

      // Elapsed time uses workStartedAt when present, falls back to createdAt when absent, none when waiting
      const rowStacked = deriveTaskRowViewModel({
        workItemId: stackedRunning.id,
        taskNumber: stackedRunning.number,
        item: stackedRunning,
        lifecycleCards: [],
        taskActivity: "edit",
        nowMs,
        strings,
      });
      expect(rowStacked.elapsedLabel).toBe(locale === "zh" ? "1 分 12 秒" : "1m 12s");

      const rowLegacy = deriveTaskRowViewModel({
        workItemId: legacyRunning.id,
        taskNumber: legacyRunning.number,
        item: legacyRunning,
        lifecycleCards: [],
        nowMs,
        strings,
      });
      expect(rowLegacy.elapsedLabel).toBe(locale === "zh" ? "45 秒" : "45s");

      expect(isLiveWorkItemForTimer(waitingTask)).toBe(false);
      const rowWaiting = deriveTaskRowViewModel({
        workItemId: waitingTask.id,
        taskNumber: waitingTask.number,
        item: waitingTask,
        lifecycleCards: [],
        nowMs,
        strings,
      });
      expect(rowWaiting.timeKind).toBeNull();
      expect(rowWaiting.elapsedLabel).toBeNull();

      // Sidebar running Task second line: activity · elapsed + On top of #n
      const sidebarMeta = formatSidebarRunningTaskMeta({
        item: stackedRunning,
        taskActivity: "edit",
        nowMs,
        strings,
      });
      expect(sidebarMeta?.primaryText).toBe(
        locale === "zh" ? "正在改文件 · 1 分 12 秒" : "Editing files · 1m 12s",
      );
      expect(sidebarMeta?.buildsOnLabel).toBe(locale === "zh" ? "基于 #3" : "On top of #3");

      const groups = groupWorkItemsForSidebar([stackedRunning, waitingTask]);
      const sidebarHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[SAMPLE_PROJECT]}
          selectedProjectId={SAMPLE_PROJECT.id}
          taskGroups={groups}
          taskActivities={activities}
          nowMs={nowMs}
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
      expect(sidebarHtml).toContain(sidebarMeta!.primaryText);
      expect(sidebarHtml).toContain(sidebarMeta!.buildsOnLabel!);
    },
  );
});

describe("clear-handover 2.1: Discard confirmation names stacked Tasks without branch id or worktree", () => {
  it.each<UiLocale>(["en", "zh"])(
    "lists Tasks building directly or further up on #4 and omits branch/worktree (%s)",
    locale => {
      setUiLocale(locale);
      const t4 = makeReadyTask({ id: "task-4", number: 4, candidateSha: SHA_4 });
      const t5 = makeWorkingTask({
        id: "task-5",
        number: 5,
        buildsOn: { workItemId: "task-4", taskNumber: 4, candidateSha: SHA_4 },
        mergeFirst: 4,
      });
      const t6: WorkItem = {
        id: "task-6",
        projectId: SAMPLE_PROJECT.id,
        number: 6,
        title: "Exclude allergen CLI",
        brief: "Exclude allergen",
        profileId: "default:codex",
        branch: "ygg/task-6",
        targetBranch: "main",
        featureIds: ["feat-1"],
        dependsOn: ["task-5"],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T09:00:00.000Z",
        updatedAt: "2026-12-04T09:01:00.000Z",
        state: "waiting",
        wait: {
          reason: "dependency",
          dependency: { code: "ready", workItemId: "task-5", taskNumber: 5 },
          detail: "Waiting for #5",
          owner: { kind: "work_item", workItemId: "task-5" },
          since: "2026-12-04T09:01:00.000Z",
          nextCheckAt: "2026-12-04T09:05:00.000Z",
        },
      };
      const t7Discarded: WorkItem = {
        ...makeWorkingTask({
          id: "task-7",
          number: 7,
          buildsOn: { workItemId: "task-4", taskNumber: 4, candidateSha: SHA_4 },
        }),
        state: "discarded",
      };

      const deps = findDependentTasksBuildingOn(t4.id, [t4, t5, t6, t7Discarded]);
      expect(deps).toEqual([5, 6]);

      const confirm = createDiscardConfirmation(t4, [t4, t5, t6, t7Discarded]);
      expect(confirm?.dependentTaskNumbers).toEqual([5, 6]);

      const html = renderToStaticMarkup(
        <TaskPanel
          workItem={t4}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[t4, t5, t6, t7Discarded]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={NOOP_CALLBACKS}
          initialConfirmDiscard
        />,
      );
      const start = html.indexOf('data-discard-confirm="true"');
      const end = html.indexOf('class="m8-panel-tabs"', start);
      const box = html.slice(start, end > start ? end : undefined);
      expect(box).toContain(locale === "zh" ? "丢弃任务 #4？" : "Discard Task #4?");
      expect(box).toContain("#5");
      expect(box).toContain("#6");
      expect(box).not.toContain("#7");
      expect(box).not.toContain(t4.branch);
      expect(box).not.toContain("worktree");
      expect(box).not.toContain("工作树");
      if (locale === "zh") {
        expect(box).toContain("主 Agent 会提出怎么处理它们");
        expect(box).not.toContain("说");
      } else {
        expect(box).toContain("the coordinator will propose what happens to them");
      }
    },
  );
});

describe("clear-handover 2.2: Messages in Thread in order of time and First brief heading", () => {
  it.each<UiLocale>(["en", "zh"])(
    "interleaves messages with worker steps by time, keeps queued messages last, and heads brief as First brief (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const envelopes: EventEnvelope[] = [
        {
          seq: 1,
          sessionId: "worker-1",
          ts: "2026-12-04T09:01:00.000Z",
          event: { kind: "tool_call", toolCallId: "tc-1", title: "edit src/shop.ts", status: "completed" },
        },
        {
          seq: 2,
          sessionId: "worker-1",
          ts: "2026-12-04T09:02:00.000Z",
          event: { kind: "agent_message", messageId: "m-1", text: "Turn 1 done.", final: true },
        },
        {
          seq: 3,
          sessionId: "worker-1",
          ts: "2026-12-04T09:05:00.000Z",
          event: { kind: "tool_call", toolCallId: "tc-2", title: "edit src/units.ts", status: "completed" },
        },
      ];

      // Workspace reducer preserves timestamps alongside folded events
      let ws = initialWorkspace;
      for (const envelope of envelopes) {
        ws = reduceWorkspace(ws, { type: "event", envelope });
      }
      expect(ws.timelineTimestamps.get("worker-1")).toEqual([
        "2026-12-04T09:01:00.000Z",
        "2026-12-04T09:02:00.000Z",
        "2026-12-04T09:05:00.000Z",
      ]);

      const folded = foldSessionEnvelopes(envelopes);
      const messages: WorkItemMessage[] = [
        {
          id: "msg-followup",
          workItemId: "task-1",
          source: "user",
          text: "Combine g and kg into kg.",
          createdAt: "2026-12-04T09:04:00.000Z",
          delivery: "delivered",
        },
        {
          id: "msg-queued",
          workItemId: "task-1",
          source: "user",
          text: "Also combine ml and l.",
          // Even with an earlier timestamp (e.g. clock skew), a queued message stands last
          createdAt: "2026-12-04T09:04:30.000Z",
          delivery: "queued",
        },
      ];

      const task1 = makeWorkingTask({
        id: "task-1",
        number: 1,
        title: "Shopping list",
        workStartedAt: "2026-12-04T09:00:30.000Z",
      });

      const merged = mergeTaskThreadEntries({
        messages,
        cards: [],
        workerItems: [
          {
            kind: "tool_call",
            key: "tc-1",
            ts: "2026-12-04T09:01:00.000Z",
            toolCallId: "tc-1",
            title: "edit src/shop.ts",
            status: "completed",
          },
          {
            kind: "agent_message",
            key: "m-1",
            ts: "2026-12-04T09:02:00.000Z",
            messageId: "m-1",
            text: "Turn 1 done.",
            final: true,
          },
          {
            kind: "tool_call",
            key: "tc-2",
            ts: "2026-12-04T09:05:00.000Z",
            toolCallId: "tc-2",
            title: "edit src/units.ts",
            status: "completed",
          },
        ],
      });
      expect(merged.map(e => e.key)).toEqual([
        "worker-tc-1",
        "worker-m-1",
        "msg-msg-followup",
        "worker-tc-2",
        "msg-msg-queued",
      ]);

      const htmlWithMessages = renderToStaticMarkup(
        <TaskPanel
          workItem={task1}
          detail={{
            revision: 1,
            workItem: task1,
            messages,
            cards: [],
            diff: null,
          }}
          detailLoading={false}
          detailError={null}
          workerEvents={folded.events}
          workerEventTimestamps={folded.timestamps}
          workItems={[task1]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={NOOP_CALLBACKS}
        />,
      );

      // Brief is headed as First brief once there are messages
      expect(htmlWithMessages).toContain(strings.task.firstBriefHeading);
      if (locale === "zh") {
        expect(strings.task.firstBriefHeading).not.toContain("说");
      }

      // Order in DOM: Turn 1 -> delivered follow-up -> Turn 2 -> queued message (with queued label)
      const turn1Idx = htmlWithMessages.indexOf("Turn 1 done.");
      const followupIdx = htmlWithMessages.indexOf("Combine g and kg into kg.");
      const turn2Idx = htmlWithMessages.indexOf("edit src/units.ts");
      const queuedIdx = htmlWithMessages.indexOf("Also combine ml and l.");
      expect(turn1Idx).toBeGreaterThan(-1);
      expect(followupIdx).toBeGreaterThan(turn1Idx);
      expect(turn2Idx).toBeGreaterThan(followupIdx);
      expect(queuedIdx).toBeGreaterThan(turn2Idx);
      expect(htmlWithMessages).toContain(strings.cards.deliveryLabels.queued);

      // Without messages, heading stays the normal Brief heading
      const htmlNoMessages = renderToStaticMarkup(
        <TaskPanel
          workItem={task1}
          detail={{ revision: 1, workItem: task1, messages: [], cards: [], diff: null }}
          detailLoading={false}
          detailError={null}
          workerEvents={folded.events}
          workerEventTimestamps={folded.timestamps}
          workItems={[task1]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={NOOP_CALLBACKS}
        />,
      );
      expect(htmlNoMessages).toContain(strings.task.briefHeading);
      expect(htmlNoMessages).not.toContain(strings.task.firstBriefHeading);
    },
  );
});

describe("clear-handover 2.3: Merging line progress and open list first button closes it", () => {
  it.each<UiLocale>(["en", "zh"])(
    "shows 'Merging in order, 4 of 5' (or certain fallback) without 'can't merge' or buttons, and open trigger reads Close (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const t1 = makeReadyTask({ id: "t1", number: 1, state: "landed", candidateSha: SHA_2 });
      const t2 = makeReadyTask({ id: "t2", number: 2, state: "landed", candidateSha: SHA_3 });
      const t3 = makeReadyTask({ id: "t3", number: 3, state: "landed", candidateSha: SHA_4 });
      const t4 = makeReadyTask({ id: "t4", number: 4, state: "landing", candidateSha: SHA_5 });
      const t5 = makeReadyTask({
        id: "t5",
        number: 5,
        state: "ready",
        candidateSha: SHA_6,
        buildsOn: { workItemId: "t4", taskNumber: 4, candidateSha: SHA_5 },
        mergeFirst: 4,
        mergeLine: {
          enabled: false,
          taskNumber: 4,
          code: "busy",
          reason: "Task #4 is busy.",
        },
      });
      const allFive = [t1, t2, t3, t4, t5];

      // 1. Clicked line known: 3 landed, 4th landing -> "Merging in order, 4 of 5"
      const exactProgress = resolveLineMergeProgress({
        lineItemIds: [t4.id, t5.id],
        allWorkItems: allFive,
        activeLineMerge: { taskIds: ["t1", "t2", "t3", "t4", "t5"] },
        inFlight: true,
        anyLanding: true,
        disabledMergeLine: t5.mergeLine && !t5.mergeLine.enabled ? t5.mergeLine : null,
        localeOrStrings: strings,
      });
      expect(exactProgress).toEqual({
        current: 4,
        total: 5,
        label: locale === "zh" ? "正在按顺序合并，第 4 / 5 项" : "Merging in order, 4 of 5",
      });

      const mergingHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[t4, t5]}
          allWorkItems={allFive}
          activeLineMerge={{ taskIds: ["t1", "t2", "t3", "t4", "t5"] }}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={async () => ({ merged: [], at: "2026-12-04T09:05:00.000Z" })}
        />,
      );
      expect(mergingHtml).toContain(exactProgress!.label);
      expect(mergingHtml).not.toContain("data-merge-line-disabled");
      expect(mergingHtml).not.toContain('data-action="open-merge-line"');
      expect(mergingHtml).not.toContain("m8-tray-merge-btn");

      // 1b. Final task of 5 (4 landed, 5th landing) still shows "5 of 5"
      const t4Landed = makeReadyTask({ id: "t4", number: 4, state: "landed", candidateSha: SHA_5 });
      const t5Landing = makeReadyTask({ id: "t5", number: 5, state: "landing", candidateSha: SHA_6 });
      const finalHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[t5Landing]}
          allWorkItems={[t1, t2, t3, t4Landed, t5Landing]}
          activeLineMerge={{ taskIds: ["t1", "t2", "t3", "t4", "t5"] }}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={async () => ({ merged: [], at: "2026-12-04T09:05:00.000Z" })}
        />,
      );
      expect(finalHtml).toContain(
        locale === "zh" ? "正在按顺序合并，第 5 / 5 项" : "Merging in order, 5 of 5",
      );
      expect(finalHtml).not.toContain("m8-tray-merge-btn");

      // 2. Without client click record (e.g. reload mid-merge): say only what is certain
      const fallbackHtml = renderToStaticMarkup(
        <ReadyTaskLines
          items={[t4, t5]}
          allWorkItems={[t4, t5]}
          activeLineMerge={null}
          entries={[]}
          disconnected={false}
          landBusyTaskId={null}
          confirmation={null}
          error={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
          onLandLine={async () => ({ merged: [], at: "2026-12-04T09:05:00.000Z" })}
        />,
      );
      expect(fallbackHtml).toContain(strings.chain.mergingInOrder);
      expect(fallbackHtml).not.toContain("data-merge-line-disabled");
      expect(fallbackHtml).not.toContain("m8-tray-merge-btn");

      // 3. Open preview list's first trigger button reads Close / 关闭 instead of repeating Merge #2 to #3
      const mergeLineEnabled = {
        enabled: true as const,
        candidates: [
          { workItemId: "c2", taskNumber: 2, candidateSha: SHA_2, title: "Two", subject: "feat: two" },
          { workItemId: "c3", taskNumber: 3, candidateSha: SHA_3, title: "Three", subject: "feat: three" },
        ],
      };
      const closedBtnHtml = renderToStaticMarkup(
        <MergeLineTriggerButton
          mergeLine={mergeLineEnabled}
          open={false}
          variant="primary"
          onToggle={() => {}}
        />,
      );
      expect(closedBtnHtml).toContain(strings.chain.mergeLineButton(2, 3));
      const openBtnHtml = renderToStaticMarkup(
        <MergeLineTriggerButton
          mergeLine={mergeLineEnabled}
          open={true}
          variant="primary"
          onToggle={() => {}}
        />,
      );
      expect(openBtnHtml).toContain(strings.chain.mergeLineClose);
      expect(openBtnHtml).not.toContain(strings.chain.mergeLineButton(2, 3));
    },
  );
});

describe("clear-handover 2.4: Escape closes Settings without focus inside it", () => {
  it.each<UiLocale>(["en", "zh"])(
    "listens on document and window, deduplicates bubbling Escape, ignores composition, and renders focusable dialog (%s)",
    locale => {
      setUiLocale(locale);
      const doc = createFakeKeyTarget();
      const win = createFakeKeyTarget();
      let closedCount = 0;
      let confirmOpen = false;
      let dirty = false;

      const detach = attachSettingsEscapeListener({
        doc,
        win,
        onEscape: eventDefaultPrevented => {
          const decision = evaluateSettingsCloseAttempt({
            trigger: "escape",
            hasUnsavedChanges: dirty,
            confirmDiscardOpen: confirmOpen,
            eventDefaultPrevented,
          });
          if (decision.action === "close") {
            closedCount += 1;
            return true;
          }
          confirmOpen = decision.confirmDiscardOpen;
          return !eventDefaultPrevented;
        },
      });
      expect(doc.listenerCount()).toBe(1);
      expect(win.listenerCount()).toBe(1);

      // 1. Escape on document alone (without focus in Settings, non-bubbling) closes Settings
      let prevented = false;
      const docOnlyEscape: EscapeKeyEventLike = {
        key: "Escape",
        defaultPrevented: false,
        preventDefault: () => {
          prevented = true;
        },
      };
      doc.dispatch(docOnlyEscape);
      expect(closedCount).toBe(1);
      expect(prevented).toBe(true);

      // 2. Escape bubbling across doc -> win invokes onEscape exactly once
      const bubblingEscape: EscapeKeyEventLike = {
        key: "Escape",
        defaultPrevented: false,
        preventDefault: () => {},
      };
      doc.dispatch(bubblingEscape);
      win.dispatch(bubblingEscape);
      expect(closedCount).toBe(2);

      // 3. Escape during IME composition is ignored
      doc.dispatch({
        key: "Escape",
        isComposing: true,
        defaultPrevented: false,
        preventDefault: () => {},
      });
      expect(closedCount).toBe(2);

      // 4. Default-prevented Escape (e.g. open combobox) does not close Settings
      doc.dispatch({
        key: "Escape",
        defaultPrevented: true,
        preventDefault: () => {},
      });
      expect(closedCount).toBe(2);

      // 5. Dirty Settings asks first, then second Escape dismisses confirmation
      dirty = true;
      doc.dispatch({ key: "Escape", defaultPrevented: false, preventDefault: () => {} });
      expect(closedCount).toBe(2);
      expect(confirmOpen).toBe(true);
      doc.dispatch({ key: "Escape", defaultPrevented: false, preventDefault: () => {} });
      expect(closedCount).toBe(2);
      expect(confirmOpen).toBe(false);

      detach();
      expect(doc.listenerCount()).toBe(0);
      expect(win.listenerCount()).toBe(0);

      // 6. Rendered Settings dialog is focusable with tabIndex="-1"
      const dialogHtml = renderToStaticMarkup(
        <ProjectSettingsDialog
          project={SAMPLE_PROJECT}
          settings={{
            projectId: SAMPLE_PROJECT.id,
            coordinatorProfileId: null,
            instructions: "",
            decisions: "",
            maxConcurrentTasks: 2,
            workerAutonomy: "autonomous",
            autoFalsify: false,
          }}
          conversation={null}
          profiles={[]}
          agents={[]}
          catalogLoading={false}
          profilesUnavailable={false}
          agentsUnavailable={false}
          catalogError={null}
          legacySessions={[]}
          legacyRuns={[]}
          timelines={new Map()}
          pendingProviderChange={null}
          onRefreshCatalog={() => {}}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateSettings={async () => {}}
          onCreateProfile={async () => {
            throw new Error("unused");
          }}
          onUpdateProfile={async () => {
            throw new Error("unused");
          }}
          onDeleteProfile={async () => {}}
          onClose={() => {}}
        />,
      );
      expect(dialogHtml).toContain('role="dialog"');
      expect(dialogHtml).toContain('tabindex="-1"');
    },
  );
});

describe("clear-handover 2.5: Sidebar coordinator requests, review inline code, and stacked panel head", () => {
  it.each<UiLocale>(["en", "zh"])(
    "lists coordinator questions and approvals under Needs you with exact count matching summarizeNeedsYou and opens card on click (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const failedTask: WorkItem = {
        ...makeWorkingTask({ id: "task-fail", number: 4, title: "Failed check" }),
        state: "failed",
        detail: "Tests failed",
      };
      const coordQuestion = makeCoordinatorDecision(
        "card-q-1",
        "question",
        "Skip #4 and move #5 onto main?",
        20,
      );
      const coordApproval = makeCoordinatorDecision("card-a-1", "approval", "npm test", 21);

      const pendingDecisions = [coordQuestion, coordApproval];
      const summary = summarizeNeedsYou([failedTask], pendingDecisions);
      const groups = groupWorkItemsForSidebar([failedTask], pendingDecisions);
      const liveBar = buildLiveBarViewModel({
        coordinator: null,
        workItems: [failedTask],
        pendingDecisions,
        strings,
      });
      const tray = buildDecisionsTrayViewModel({
        pendingDecisions,
        workItems: [failedTask],
        strings,
      });

      expect(summary.count).toBe(3);
      expect(groups.attentionCount).toBe(3);
      expect(groups.needsYou.length + groups.needsYouDecisions.length).toBe(groups.attentionCount);
      expect(liveBar.needsYouCount).toBe(summary.count);
      expect(tray.totalCount).toBe(pendingDecisions.length);

      const sidebarHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[SAMPLE_PROJECT]}
          selectedProjectId={SAMPLE_PROJECT.id}
          taskGroups={groups}
          selectedTaskId={null}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onShowApproval={() => {}}
          onOpenSettings={() => {}}
          onCollapse={() => {}}
          connectionStatus="Connected"
          isDemoMode={false}
        />,
      );
      expect(sidebarHtml).toContain(strings.legibility.coordinatorOrigin);
      expect(sidebarHtml).toContain("Skip #4 and move #5 onto main?");
      expect(sidebarHtml).toContain(strings.legibility.states.needsApproval);
      expect(sidebarHtml).toContain('data-sidebar-decision="card-q-1"');
      expect(sidebarHtml).toContain('data-sidebar-decision="card-a-1"');

      // Coordinator request alone (0 Tasks) still shows under Needs you instead of "No Tasks yet"
      const onlyQuestionGroups = groupWorkItemsForSidebar([], [coordQuestion]);
      const onlyQuestionHtml = renderToStaticMarkup(
        <SidebarContent
          projects={[SAMPLE_PROJECT]}
          selectedProjectId={SAMPLE_PROJECT.id}
          taskGroups={onlyQuestionGroups}
          selectedTaskId={null}
          onSelectProject={() => {}}
          onOpenAddProject={() => {}}
          onSelectTask={() => {}}
          onShowApproval={() => {}}
          onOpenSettings={() => {}}
          onCollapse={() => {}}
          connectionStatus="Connected"
          isDemoMode={false}
        />,
      );
      expect(onlyQuestionHtml).not.toContain(strings.sidebar.noTasks);
      expect(onlyQuestionHtml).toContain('data-sidebar-decision="card-q-1"');

      // Clicking a coordinator entry goes to its card via onShowApproval
      const jumped: string[] = [];
      const tree = SidebarContent({
        projects: [SAMPLE_PROJECT],
        selectedProjectId: SAMPLE_PROJECT.id,
        taskGroups: groups,
        selectedTaskId: null,
        onSelectProject: () => {},
        onOpenAddProject: () => {},
        onSelectTask: () => {},
        onShowApproval: id => jumped.push(id),
        onOpenSettings: () => {},
        onCollapse: () => {},
        connectionStatus: "Connected",
        isDemoMode: false,
      });
      const decisionBtns = findElements(
        tree,
        el => el.type === "button" && el.props["data-sidebar-decision"] === "card-q-1",
      );
      expect(decisionBtns).toHaveLength(1);
      (decisionBtns[0]!.props.onClick as () => void)();
      expect(jumped).toEqual(["card-q-1"]);
    },
  );

  it.each<UiLocale>(["en", "zh"])(
    "renders inline code in review summary and replaces '→ main' with On top of #n in stacked TaskPanel head (%s)",
    locale => {
      setUiLocale(locale);
      const strings = locale === "zh" ? STRINGS_ZH : STRINGS_EN;

      const verdictHtml = renderToStaticMarkup(
        <ReviewVerdictLine
          verdict={{
            outcome: "approved",
            summary: "Verified `--allergens/-a` and `parseQuery` with <script>x</script> escaped.",
          }}
        />,
      );
      expect(verdictHtml).toContain('<code class="md-codespan">--allergens/-a</code>');
      expect(verdictHtml).toContain('<code class="md-codespan">parseQuery</code>');
      expect(verdictHtml).not.toMatch(/<script\b/i);

      const t2 = makeReadyTask({ id: "task-2", number: 2, candidateSha: SHA_2 });
      const t3 = makeReadyTask({
        id: "task-3",
        number: 3,
        candidateSha: SHA_3,
        buildsOn: { workItemId: "task-2", taskNumber: 2, candidateSha: SHA_2 },
        mergeFirst: 2,
        reviewSummary: "Checks `parseQuery` cleanly.",
      });

      const stackedPanelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={t3}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[t2, t3]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={NOOP_CALLBACKS}
        />,
      );
      const branchStart = stackedPanelHtml.indexOf('class="m8-task-panel-branch"');
      const branchEnd = stackedPanelHtml.indexOf("</div>", branchStart);
      const branchSlice = stackedPanelHtml.slice(branchStart, branchEnd);
      expect(branchSlice).toContain(strings.chain.onTopOf(2));
      expect(branchSlice).not.toContain("→");
      expect(branchSlice).not.toContain("<code>main</code>");
      expect(stackedPanelHtml).toContain('<code class="md-codespan">parseQuery</code>');

      // Non-stacked Task still shows → main
      const basePanelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={t2}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[t2, t3]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={NOOP_CALLBACKS}
        />,
      );
      const baseStart = basePanelHtml.indexOf('class="m8-task-panel-branch"');
      const baseEnd = basePanelHtml.indexOf("</div>", baseStart);
      const baseSlice = basePanelHtml.slice(baseStart, baseEnd);
      expect(baseSlice).toContain("→");
      expect(baseSlice).toContain("<code>main</code>");
    },
  );
});

describe("Demo scenarios (see=work, chain=line) expose every point cleanly", () => {
  it("see=work exposes workStartedAt, running stacked Task, chronological Thread messages, and coordinator question in Needs you", async () => {
    const stub = createM8StubRuntime({ see: "work" });
    const [listRes, convRes, detail2] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getConversation("records"),
      stub.m8.getWorkItemDetail("records", "task-2"),
    ]);
    const task2 = listRes.workItems.find(i => i.id === "task-2")!;
    const task32 = listRes.workItems.find(i => i.id === "task-32")!;
    expect(task2.workStartedAt).toBeDefined();
    expect(Date.parse(task2.workStartedAt!)).toBeGreaterThan(Date.parse(task2.createdAt));
    expect(task32.workStartedAt).toBeDefined();
    expect(task32.mergeFirst).toBe(1);
    expect(detail2.messages.some(m => m.delivery === "delivered")).toBe(true);
    expect(detail2.messages.some(m => m.delivery === "queued")).toBe(true);
    const groups = groupWorkItemsForSidebar(listRes.workItems, convRes.pendingDecisions ?? []);
    expect(groups.needsYouDecisions.length).toBeGreaterThan(0);
    expect(groups.needsYou.length + groups.needsYouDecisions.length).toBe(groups.attentionCount);
  });

  it("chain=line exposes inline code in review summary, stacked panel head, and multi-dependent discard text", async () => {
    const stub = createM8StubRuntime({ chain: "line" });
    const listRes = await stub.m8.listWorkItems("records");
    const c2 = listRes.workItems.find(i => i.id === "chain-2")!;
    const c3 = listRes.workItems.find(i => i.id === "chain-3")!;
    expect(c3.reviewVerdict?.summary).toContain("`parseQuery`");
    expect(c3.mergeFirst).toBe(2);
    expect(findDependentTasksBuildingOn(c2.id, listRes.workItems)).toEqual([3, 4, 5]);
  });

  it("never uses the word 说 in any new or updated Chinese strings", () => {
    const zhSamples = [
      STRINGS_ZH.chain.mergingInOrder,
      STRINGS_ZH.chain.mergingInOrderProgress(3, 5),
      STRINGS_ZH.task.firstBriefHeading,
      STRINGS_ZH.task.discardConfirmTitle(4),
      STRINGS_ZH.task.discardConfirmBody([]),
      STRINGS_ZH.task.discardConfirmBody([5]),
      STRINGS_ZH.task.discardConfirmBody([5, 6]),
      STRINGS_ZH.task.discardConfirmBody([5, 6, 7]),
      STRINGS_ZH.legibility.liveBarMoreTasks(2),
    ];
    for (const sample of zhSamples) {
      expect(sample).not.toContain("说");
    }
  });
});
