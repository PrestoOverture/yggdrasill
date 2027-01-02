import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  boardSampleSceneFields,
  boardSampleSceneSchema,
  compileBoardScene,
  workItemSchema,
  type BoardSampleScene,
  type BoardView,
  type ProjectCoordinator,
  type WorkItem,
} from "@ygg/protocol";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  doesFeatureMatchBoardFilter,
} from "./board-filters.js";
import {
  buildBranchNodeViewModels,
  buildFeatureNodeViewModels,
  buildL1RailViewModel,
  buildL2RailViewModel,
  resolveSampleMetadata,
} from "./board-scene.js";
import { formatCoordinatorLiveBarText } from "./m8-coordinator.js";
import {
  buildLiveBarViewModel,
  deriveTaskRowViewModel,
} from "./m8-legibility.js";
import {
  applyTaskActivitySignal,
  EMPTY_TASK_ACTIVITIES,
  getProjectTaskActivities,
  type TaskActivitySnapshot,
} from "./task-activity.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { SampleTooltipContent } from "../views/BoardNodeContent.js";
import { BoardTreeList } from "../views/BoardTreeList.js";
import { L2SampleRail } from "../views/BoardView.js";

const LOCALES: readonly UiLocale[] = ["en", "zh"];
const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);

function makeWorkItem(overrides: Partial<WorkItem> & { id: string; number: number }): WorkItem {
  const state = overrides.state ?? "working";
  const candidateSha = overrides.candidateSha ?? SHA_D;
  return workItemSchema.parse({
    projectId: "records",
    title: `Task ${overrides.number}`,
    brief: "Short brief.",
    profileId: "default:codex",
    branch: `ygg/task-${overrides.number}`,
    targetBranch: "main",
    featureIds: ["fmt"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:00:00.000Z",
    state,
    ...(state !== "queued"
      ? {
          sessionId: `worker-${overrides.number}`,
          worktreeId: `tree-${overrides.number}`,
          baseSha: SHA_A,
          lastActivityAt: "2026-12-03T09:00:00.000Z",
        }
      : {}),
    ...(state === "ready" || state === "landed" || state === "landing"
      ? {
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha,
          diffStat: " 1 file changed, 2 insertions(+)",
          checks: {
            outcome: "passed",
            candidateSha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:04:00.000Z",
          },
        }
      : {}),
    ...overrides,
  });
}

afterEach(() => {
  setUiLocale("en");
});

describe("signs-of-life 2.1: thinking or silent in coordinator's bar and Task row (EN + ZH)", () => {
  for (const locale of LOCALES) {
    test(`recent signs read as making progress and hide stale lastStep in both coordinator bar and Task row (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const nowMs = Date.parse("2026-12-03T09:02:34.000Z");
      const startedAt = "2026-12-03T09:00:00.000Z";
      const staleStepAt = "2026-12-03T09:00:34.000Z"; // 2m ago (>= 30s)
      const recentSignAt = "2026-12-03T09:02:31.000Z"; // 3s ago (<= 15s)

      const coordinator: ProjectCoordinator = {
        profileId: "default:claude",
        sessionId: "c1",
        status: "running",
        activeTurnId: "t1",
        activity: {
          kind: "thinking",
          turnStartedAt: startedAt,
          lastStep: { kind: "board", at: staleStepAt },
          lastSignAt: recentSignAt,
        },
      };

      const expectedBar =
        locale === "zh" ? "思考中 · 2 分 34 秒 · 有新进展" : "Thinking · 2m 34s · making progress";
      expect(formatCoordinatorLiveBarText(coordinator, { nowMs, strings })?.text).toBe(expectedBar);

      // Signal plumbing keeps turnStartedAt and lastSignAt and updates when lastSignAt advances.
      const actState1 = applyTaskActivitySignal(EMPTY_TASK_ACTIVITIES, {
        projectId: "records",
        workItemId: "task-2",
        activity: "thinking",
        lastStep: { kind: "read", at: staleStepAt },
        turnStartedAt: startedAt,
        lastSignAt: "2026-12-03T09:02:20.000Z",
      });
      const actState2 = applyTaskActivitySignal(actState1, {
        projectId: "records",
        workItemId: "task-2",
        activity: "thinking",
        lastStep: { kind: "read", at: staleStepAt },
        turnStartedAt: startedAt,
        lastSignAt: recentSignAt,
      });
      const taskActivities = getProjectTaskActivities(actState2, "records");

      const running = makeWorkItem({
        id: "task-2",
        number: 2,
        title: "Format tables",
        state: "working",
        createdAt: startedAt,
        workStartedAt: startedAt,
      });

      const row = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: taskActivities?.get(running.id) ?? null,
        nowMs,
        strings,
      });
      expect(row.activityLabel).toBe(locale === "zh" ? "思考中" : "Thinking");
      expect(row.timeLabel).toBe(locale === "zh" ? "2 分 34 秒" : "2m 34s");
      expect(row.thinkingSignKind).toBe("recent");
      expect(row.thinkingSignLabel).toBe(locale === "zh" ? "有新进展" : "making progress");
      expect(row.lastStepLabel).toBeNull();

      const rowHtml = renderToStaticMarkup(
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
      expect(rowHtml).toContain('data-thinking-sign="recent"');
      expect(rowHtml).toContain(locale === "zh" ? "有新进展" : "making progress");
      expect(rowHtml).not.toContain("data-last-step");

      const liveBar = buildLiveBarViewModel({
        coordinator,
        workItems: [running],
        pendingDecisions: [],
        taskActivities,
        nowMs,
        strings,
      });
      expect(liveBar.activityText).toBe(expectedBar);
      expect(liveBar.runningTasks[0]!.summary).toBe(
        locale === "zh"
          ? "#2 思考中 · 2 分 34 秒 · 有新进展"
          : "#2 Thinking · 2m 34s · making progress",
      );
      const barHtml = renderToStaticMarkup(<ConversationLiveBar liveBar={liveBar} />);
      expect(barHtml).toContain(expectedBar);
      expect(barHtml).toContain('data-thinking-sign="recent"');
    });

    test(`fresh lastStep (< 30s) stays beside recent signs, in-between (15s–60s) shows only thinking and time, and >= 60s silence names how long (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const nowMs = Date.parse("2026-12-03T09:02:34.000Z");
      const startedAt = "2026-12-03T09:00:00.000Z";
      const freshStepAt = "2026-12-03T09:02:24.000Z"; // 10s ago (< 30s)
      const recentSignAt = "2026-12-03T09:02:31.000Z"; // 3s ago
      const midSignAt = "2026-12-03T09:02:04.000Z"; // 30s ago (between 15s and 60s)
      const silentSignAt = "2026-12-03T09:01:14.000Z"; // 80s ago (>= 60s)

      // 1. Fresh step (< 30s) stays beside recent sign.
      const freshCoord: ProjectCoordinator = {
        profileId: "default:claude",
        sessionId: "c1",
        status: "running",
        activeTurnId: "t1",
        activity: {
          kind: "thinking",
          turnStartedAt: startedAt,
          lastStep: { kind: "board", at: freshStepAt },
          lastSignAt: recentSignAt,
        },
      };
      expect(formatCoordinatorLiveBarText(freshCoord, { nowMs, strings })?.text).toBe(
        locale === "zh"
          ? "思考中 · 2 分 34 秒 · 有新进展 · 刚更新了看板"
          : "Thinking · 2m 34s · making progress · just updated the Board",
      );

      // 2. Between 15s and 60s without a fresh step: just thinking and elapsed time.
      const midCoord: ProjectCoordinator = {
        ...freshCoord,
        activity: {
          kind: "thinking",
          turnStartedAt: startedAt,
          lastStep: { kind: "board", at: "2026-12-03T09:00:34.000Z" },
          lastSignAt: midSignAt,
        },
      };
      expect(formatCoordinatorLiveBarText(midCoord, { nowMs, strings })?.text).toBe(
        locale === "zh" ? "思考中 · 2 分 34 秒" : "Thinking · 2m 34s",
      );

      // 3. Silent for 80s: says nothing for 1 min in both coordinator bar and Task row.
      const expectedSilent = locale === "zh" ? "1 分钟没有动静" : "nothing for 1 min";
      const silentCoord: ProjectCoordinator = {
        ...freshCoord,
        activity: {
          kind: "thinking",
          turnStartedAt: startedAt,
          lastStep: { kind: "board", at: "2026-12-03T09:00:34.000Z" },
          lastSignAt: silentSignAt,
        },
      };
      expect(formatCoordinatorLiveBarText(silentCoord, { nowMs, strings })?.text).toBe(
        locale === "zh"
          ? `思考中 · 2 分 34 秒 · ${expectedSilent}`
          : `Thinking · 2m 34s · ${expectedSilent}`,
      );

      // 4. Before the first sign (lastSignAt missing): silence counts from turnStartedAt.
      const noSignYetTurnStart = "2026-12-03T09:01:14.000Z"; // 80s ago
      const noSignCoord: ProjectCoordinator = {
        ...freshCoord,
        activity: { kind: "thinking", turnStartedAt: noSignYetTurnStart },
      };
      expect(formatCoordinatorLiveBarText(noSignCoord, { nowMs, strings })?.text).toBe(
        locale === "zh"
          ? `思考中 · 1 分 20 秒 · ${expectedSilent}`
          : `Thinking · 1m 20s · ${expectedSilent}`,
      );

      // Before the first sign and under 1 min: NOT making progress, NOT silent.
      const earlyNoSignCoord: ProjectCoordinator = {
        ...freshCoord,
        activity: { kind: "thinking", turnStartedAt: "2026-12-03T09:02:24.000Z" },
      };
      expect(formatCoordinatorLiveBarText(earlyNoSignCoord, { nowMs, strings })?.text).toBe(
        locale === "zh" ? "思考中 · 10 秒" : "Thinking · 10s",
      );

      // Same silence behaviour for Task row (both with lastSignAt 80s ago and missing lastSignAt).
      const running = makeWorkItem({
        id: "task-2",
        number: 2,
        title: "Format tables",
        state: "working",
        createdAt: startedAt,
        workStartedAt: startedAt,
      });
      const silentSnap: TaskActivitySnapshot = {
        activity: "thinking",
        lastStep: { kind: "read", at: "2026-12-03T09:00:34.000Z" },
        turnStartedAt: startedAt,
        lastSignAt: silentSignAt,
      };
      const silentRow = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: silentSnap,
        nowMs,
        strings,
      });
      expect(silentRow.thinkingSignKind).toBe("silent");
      expect(silentRow.thinkingSignLabel).toBe(expectedSilent);
      expect(silentRow.lastStepLabel).toBeNull();

      const noSignRow = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: { activity: "thinking", turnStartedAt: noSignYetTurnStart },
        nowMs,
        strings,
      });
      expect(noSignRow.thinkingSignKind).toBe("silent");
      expect(noSignRow.thinkingSignLabel).toBe(expectedSilent);
    });
  }
});

describe("signs-of-life 2.2: planned behaviours and Ready features on the Board (EN + ZH)", () => {
  function buildPlannedScene(boardLanguage: "en" | "zh") {
    const readyTask = makeWorkItem({
      id: "task-1",
      number: 1,
      title: "Add wide border",
      state: "ready",
      featureIds: ["fmt"],
    });
    const view: BoardView = {
      boardRev: 2,
      head: SHA_A,
      language: boardLanguage,
      hasTestCommand: true,
      branches: [{ id: "b1", name: "Core" }],
      features: [
        {
          id: "fmt",
          title: "Table formatting",
          branchId: "b1",
          scope: { state: "planned" },
          paths: ["src/fmt.ts"],
          status: "passed_unfalsified",
          tests: { passed: 40, failed: 0, skipped: 0 },
          behaviours: [],
          samples: [
            {
              id: "s-pass",
              text: "Renders standard borders",
              layer: "intent",
              covers: { file: "test/fmt.test.ts" },
              tests: { passed: 40, failed: 0, skipped: 0 },
              status: "passed_unfalsified",
              reasons: [],
            },
            {
              id: "s-plan",
              text: "Supports three-wide borders",
              layer: "intent",
              planned: { tasks: [{ workItemId: "task-1", taskNumber: 1 }] },
              status: "untested",
              reasons: ["no_test_bound"],
            },
          ],
          changedSinceSeen: false,
          active: false,
        },
      ],
      relations: [],
      unlinked: { files: [], commits: [] },
      sinceLastSeen: null,
      lastRun: {
        id: "run-1",
        commit: SHA_A,
        startedAt: "2026-12-03T09:00:00.000Z",
        exitCode: 0,
        resultCount: 40,
      },
      coverageGap: { count: 0, paths: [] },
    };
    const scene = compileBoardScene(view, {
      m8: { revision: 1, workItems: [readyTask], cards: [], includeWorkStatus: true },
    });
    const plannedSample = view.features[0]!.samples[1]!;
    const sampleScene: BoardSampleScene = boardSampleSceneSchema.parse({
      version: 1,
      featureId: "fmt",
      language: boardLanguage,
      ...boardSampleSceneFields(plannedSample, boardLanguage),
      boundBy: null,
      failureMessage: null,
      source: { code: "not_found", text: "Source not found." },
      history: [],
      intents: [],
    });
    return { scene, sampleScene, readyTask };
  }

  for (const locale of LOCALES) {
    test(`planned sample shows localized Planned wording instead of No test everywhere, and Ready feature stays out of Working and Planned (${locale})`, () => {
      setUiLocale(locale);
      // Intentionally opposite board language to verify interface-language localization.
      const { scene, sampleScene } = buildPlannedScene(locale === "zh" ? "en" : "zh");
      const expectedPlanned = locale === "zh" ? "计划中 · 任务 #1" : "Planned · Task #1";
      const forbiddenNoTest = locale === "zh" ? "没有测试" : "No test";

      // Feature stays passed, not Working, not Planned, and shows Ready Task in waitingForYou.
      expect(doesFeatureMatchBoardFilter(scene, "fmt", "working")).toBe(false);
      expect(doesFeatureMatchBoardFilter(scene, "fmt", "planned")).toBe(false);
      expect(doesFeatureMatchBoardFilter(scene, "fmt", "untested")).toBe(false);

      // 1. Tree dot + accessible name.
      const features = buildFeatureNodeViewModels(scene, "all", null, false, new Set(["fmt"]));
      const fmtNode = features.find(f => f.featureId === "fmt")!;
      const plannedDot = fmtNode.samples.find(s => s.sampleId === "s-plan")!;
      expect(plannedDot.planned).toBe(true);
      expect(plannedDot.status.label).toBe(expectedPlanned);
      expect(plannedDot.ariaLabel).toContain(expectedPlanned);
      expect(plannedDot.ariaLabel).not.toContain(forbiddenNoTest);

      const branches = buildBranchNodeViewModels(scene, "all");
      const listHtml = renderToStaticMarkup(
        <BoardTreeList
          label="Board"
          scene={scene}
          branches={branches}
          features={features}
          selectedNode={null}
          focusedNode={null}
          tabStop={{ kind: "feature", featureId: "fmt" }}
          highlightPath={null}
          mutationBusy={false}
          tooltip={null}
          registerRef={() => () => {}}
          onDispatchIntent={() => {}}
          onKeyDown={() => {}}
          onHover={() => {}}
          onFocusNode={() => {}}
          onLeave={() => {}}
        />,
      );
      expect(listHtml).toContain('data-sample-planned="true"');
      expect(listHtml).toContain(expectedPlanned);

      // 2. Tooltip.
      const tooltipMeta = resolveSampleMetadata(scene, "fmt", "s-plan", locale)!;
      expect(tooltipMeta.status.label).toBe(expectedPlanned);
      expect(tooltipMeta.detailLine).toBeNull();
      const tooltipHtml = renderToStaticMarkup(
        <SampleTooltipContent meta={tooltipMeta} locale={locale} />,
      );
      expect(tooltipHtml).toContain(expectedPlanned);
      expect(tooltipHtml).not.toContain(forbiddenNoTest);

      // 3. Feature rail (L1).
      const l1 = buildL1RailViewModel(scene, "fmt")!;
      expect(l1.header.status.token.code).toBe("passed_unfalsified");
      expect(l1.header.statusSentence).toContain(locale === "zh" ? "1 个样例中有 1 个" : "1 of 1 sample");
      expect(l1.workingTasks).toEqual([]);
      expect(l1.waitingForYou?.ready.map(r => r.workItemId)).toEqual(["task-1"]);
      const l1Planned = l1.samples.items.find(s => s.id === "s-plan")!;
      expect(l1Planned.planned).toBe(true);
      expect(l1Planned.status.label).toBe(expectedPlanned);
      expect(l1Planned.summary).toBeNull();

      // 4. Sample detail (L2).
      const l2 = buildL2RailViewModel(sampleScene, scene);
      expect(l2.planned).toBe(true);
      expect(l2.status.label).toBe(expectedPlanned);
      expect(l2.reasons).toEqual([]);
      const l2Html = renderToStaticMarkup(
        <L2SampleRail rail={l2} onDispatchIntent={() => {}} />,
      );
      expect(l2Html).toContain(expectedPlanned);
      expect(l2Html).not.toContain(forbiddenNoTest);
      expect(l2Html).not.toContain("尚未绑定测试");
      expect(l2Html).not.toContain("No test is bound");
    });
  }
});
