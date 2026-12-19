import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ConversationCardEntry,
  ConversationEntry,
  UpdateProjectSettingsRequest,
  WorkItem,
  WorkItemDetailResponse,
} from "@ygg/protocol";
import {
  createM8StubRuntime,
  DEMO_COORDINATOR_TABLE_MESSAGE,
  DEMO_REVIEW_SUMMARY_WITH_ID,
} from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { ReviewVerdictLine } from "../views/CheckEvidence.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { MarkdownText } from "../views/MarkdownText.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { TaskPanel, WorkerTimelineItem } from "../views/TaskPanel.js";
import { DEMO_CLOCK_TICK_MS, tickDemoClock } from "./demo-clock.js";
import { deriveCardActions, deriveCardSupersedingMaps } from "./m8-cards.js";
import { buildReviewVerdictViewModel } from "./m8-checks.js";
import { buildLiveBarViewModel, resolveDemoClockMs } from "./m8-legibility.js";
import { executeWorkerAutonomySave, resyncDraftField } from "./m8-settings.js";
import { formatTaskRebuildingDetail } from "./m8-tasks.js";
import type { TimelineItem } from "./viewModels.js";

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

const SERVER_REBUILD_DETAIL = "The target branch moved. Rebuilding and retesting on the new target.";

/** Visible text only: tags (and their attributes) removed, entities left as-is. */
function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

afterEach(() => {
  setUiLocale("en");
});

describe("34.2 D3: rebuild event and Ready header are localized", () => {
  test("ZH task_rebuilding card shows no English; unknown server details fall back as written", () => {
    setUiLocale("zh");
    const entry: ConversationCardEntry = {
      id: "rebuilding",
      projectId: "records",
      seq: 1,
      createdAt: "2026-12-04T00:00:00Z",
      kind: "card",
      card: {
        kind: "task_rebuilding",
        workItemId: "task-1",
        taskNumber: 1,
        detail: SERVER_REBUILD_DETAIL,
        refusedCandidateSha: "a".repeat(40),
        newTargetSha: "b".repeat(40),
      },
    };
    const html = renderToStaticMarkup(
      <ConversationCardView entry={entry} workItemsById={new Map()} callbacks={noopCallbacks} />,
    );
    expect(html).toContain(STRINGS_ZH.cards.rebuildingEvent);
    expect(html).not.toContain("target branch");
    expect(visibleText(html)).not.toMatch(/[A-Za-z]{2,}/);

    expect(formatTaskRebuildingDetail(SERVER_REBUILD_DETAIL, STRINGS_EN)).toBe(
      STRINGS_EN.cards.rebuildingEvent,
    );
    expect(formatTaskRebuildingDetail("Rebuilding and checking on the current target", STRINGS_ZH)).toBe(
      STRINGS_ZH.cards.rebuildingEvent,
    );
    expect(formatTaskRebuildingDetail("Some new server reason", STRINGS_ZH)).toBe(
      "Some new server reason",
    );
  });

  test("while rebuilding, the Task thread (ZH) shows the localized event and the Ready card header reads Rebuilding, not Ready to merge", async () => {
    const stub = createM8StubRuntime();
    const before = (await stub.m8.listWorkItems("records")).workItems.find(w => w.id === "task-19")!;
    const landed = await stub.m8.landWorkItem("records", "task-19", {
      candidateSha: before.candidateSha!,
    });
    expect(landed.status).toBe("accepted");

    const [{ workItems }, detail] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getWorkItemDetail("records", "task-19"),
    ]);
    const rebuilding = workItems.find(w => w.id === "task-19")!;
    expect(rebuilding.state).toBe("working");

    setUiLocale("zh");
    const html = renderToStaticMarkup(
      <TaskPanel
        workItem={rebuilding}
        detail={detail as WorkItemDetailResponse}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={workItems}
        activeTab="thread"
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
    expect(html).toContain(STRINGS_ZH.cards.rebuildingEvent);
    expect(html).not.toContain(SERVER_REBUILD_DETAIL);
    expect(html).not.toContain("Rebuilding and checking");

    // The Ready card's header label is the rebuilding state, never 可以合并.
    const readyCardHtml = html.slice(html.indexOf('data-card-kind="task_ready"'));
    const headerLabel = /class="m8-card-kind-label"[^>]*>([^<]*)</.exec(readyCardHtml)?.[1];
    expect(headerLabel).toBe(STRINGS_ZH.task.status.rebuilding);
    expect(html).not.toContain(`>${STRINGS_ZH.cards.kinds.task_ready}<`);

    // Same in English.
    setUiLocale("en");
    const readyEntry = (detail as WorkItemDetailResponse).cards.find(
      c => c.card.kind === "task_ready",
    )!;
    const enCard = renderToStaticMarkup(
      <ConversationCardView
        entry={readyEntry}
        workItemsById={new Map(workItems.map(w => [w.id, w] as const))}
        cardSuperseding={deriveCardSupersedingMaps((detail as WorkItemDetailResponse).cards)}
        openTaskId="task-19"
        callbacks={noopCallbacks}
      />,
    );
    expect(enCard).toContain(`data-merge-rebuilding="true">${STRINGS_EN.task.status.rebuilding}<`);
    expect(enCard).not.toContain(`>${STRINGS_EN.cards.kinds.task_ready}<`);
  });
});

describe("34.2 D2: tool-call cards are localized (Task panel and the Board rail's Task view)", () => {
  const toolCall: TimelineItem = {
    kind: "tool_call",
    key: "tc-1",
    toolCallId: "tc-1",
    title: "bun test",
    status: "completed",
    output: "42 pass",
  };

  test("ZH: status and Output label are Chinese", () => {
    setUiLocale("zh");
    const html = renderToStaticMarkup(<WorkerTimelineItem item={toolCall} />);
    expect(html).toContain(`>${STRINGS_ZH.task.timeline.toolStatus.completed}<`);
    expect(html).toContain(`<summary>${STRINGS_ZH.task.timeline.output}</summary>`);
    expect(html).not.toContain(">completed<");
    expect(html).not.toContain(">Output<");

    const others = renderToStaticMarkup(
      <>
        <WorkerTimelineItem
          item={{ ...toolCall, key: "tc-2", title: "运行测试", status: "in_progress", output: "通过" }}
        />
        <WorkerTimelineItem item={{ kind: "agent_thought", key: "t", messageId: "m", text: "…" }} />
        <WorkerTimelineItem
          item={{ kind: "plan", key: "p", entries: [{ content: "步骤", priority: "medium", status: "completed" }] }}
        />
        <WorkerTimelineItem item={{ kind: "status_notice", key: "s", status: "interrupted", detail: "" }} />
        <WorkerTimelineItem item={{ kind: "turn_end", key: "e", stopReason: "cancelled" }} />
      </>,
    );
    expect(visibleText(others)).not.toMatch(/[A-Za-z]{2,}/);
  });

  test("EN keeps the English labels", () => {
    setUiLocale("en");
    const html = renderToStaticMarkup(<WorkerTimelineItem item={toolCall} />);
    expect(html).toContain(">completed<");
    expect(html).toContain("<summary>Output</summary>");
  });
});

describe("34.2: the Autonomous worker setting takes effect when chosen", () => {
  test("choosing Autonomous sends the settings update at once, and reopening the dialog shows it saved", async () => {
    const stub = createM8StubRuntime();
    const before = await stub.m8.getProjectSettings("records");
    expect(before.settings.workerAutonomy ?? "ask").toBe("ask");

    const calls: UpdateProjectSettingsRequest[] = [];
    const result = await executeWorkerAutonomySave({
      current: before.settings,
      next: "autonomous",
      onUpdateSettings: async payload => {
        calls.push(payload);
        await stub.m8.updateProjectSettings("records", payload);
      },
    });
    // Only the permission is sent, so other unsaved drafts in the dialog are untouched.
    expect(calls).toEqual([{ workerAutonomy: "autonomous" }]);
    expect(result).toEqual({ status: "saved", value: "autonomous" });

    // "Reopen" the dialog: a fresh mount from the saved settings.
    const after = await stub.m8.getProjectSettings("records");
    expect(after.settings.workerAutonomy).toBe("autonomous");
    const [projectsRes, conv] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.getConversation("records"),
    ]);
    setUiLocale("zh");
    const html = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="project"
        project={projectsRes.data.find(p => p.id === "records") ?? null}
        settings={after.settings}
        conversation={conv.conversation}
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
        onCreateProfile={async p => ({ ...p, id: "x" })}
        onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "x", agentId: "claude", env: [] })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('data-worker-autonomy="autonomous"');
    expect(html).toMatch(/checked="" value="autonomous"/);
    expect(html).toContain(STRINGS_ZH.settings.workerAutonomyTimingNote);
  });

  test("a failed save reports the error and restores the previous choice", async () => {
    const result = await executeWorkerAutonomySave({
      current: { workerAutonomy: "ask" },
      next: "autonomous",
      onUpdateSettings: async () => {
        throw new Error("Revision conflict");
      },
    });
    expect(result).toEqual({ status: "error", error: "Revision conflict", previous: "ask" });
  });

  test("saved settings changes only move drafts the person had not edited", () => {
    expect(resyncDraftField("old", "old", "new")).toBe("new");
    expect(resyncDraftField("my edit", "old", "new")).toBe("my edit");
  });
});

describe("34.2: a Merge refusal reads as settled once the Task merged", () => {
  const refused: ConversationCardEntry = {
    id: "refused",
    projectId: "records",
    seq: 10,
    createdAt: "2026-12-04T09:00:00.000Z",
    kind: "card",
    card: {
      kind: "task_failed",
      workItemId: "task-1",
      taskNumber: 1,
      detail: "Local changes in README.md",
      failure: {
        kind: "land_refused",
        candidateSha: "c".repeat(40),
        refusal: { kind: "local_changes", paths: ["README.md"], untracked: false },
      },
    },
  } as ConversationCardEntry;
  const landedCard: ConversationCardEntry = {
    id: "landed",
    projectId: "records",
    seq: 11,
    createdAt: "2026-12-04T09:01:00.000Z",
    kind: "card",
    card: {
      kind: "task_landed",
      workItemId: "task-1",
      taskNumber: 1,
      candidateSha: "c".repeat(40),
      targetBranch: "main",
    },
  };
  const readyItem = {
    id: "task-1",
    projectId: "records",
    number: 1,
    title: "Search by record ID",
    brief: "b",
    profileId: "default:claude",
    branch: "ygg/task-1",
    targetBranch: "main",
    featureIds: [],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-04T08:00:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
    state: "ready",
    candidateSha: "c".repeat(40),
  } as unknown as WorkItem;

  test("after a task_landed card, the earlier land_refused card is settled and marked Merged later", () => {
    const entries: ConversationEntry[] = [refused, landedCard];
    // Even if the Task list has not caught up yet (still "ready"), the later card settles it.
    const actions = deriveCardActions(
      refused,
      new Map([["task-1", readyItem]]),
      deriveCardSupersedingMaps(entries),
    );
    expect(actions).toMatchObject({ kind: "task_failed", isSettled: true, mergedLater: true });

    // Before the merge it is still the live refusal.
    const live = deriveCardActions(
      refused,
      new Map([["task-1", readyItem]]),
      deriveCardSupersedingMaps([refused]),
    );
    expect(live).toMatchObject({ isSettled: false });
    expect("mergedLater" in live && live.mergedLater).toBeFalsy();

    setUiLocale("zh");
    const html = renderToStaticMarkup(
      <ConversationCardView
        entry={refused}
        workItemsById={new Map([["task-1", { ...readyItem, state: "landed" } as WorkItem]])}
        callbacks={noopCallbacks}
      />,
    );
    expect(html).toContain('data-settled="true"');
    expect(html).toContain('data-merged-later="true"');
    expect(html).toContain(STRINGS_ZH.cards.landRefusedMergedLater);
  });
});

describe("34.2: demo stub clock and Markdown seeds", () => {
  test("the demo clock advances with an injected real clock and never runs backwards", () => {
    const stable = Date.parse("2026-12-04T09:12:00.000Z");
    const real0 = 1_000_000;
    const first = tickDemoClock(null, stable, real0);
    expect(first.nowMs).toBe(stable);
    const later = tickDemoClock(first.anchor, stable, real0 + 90_000);
    expect(later.nowMs).toBe(stable + 90_000);
    // A demo action moves the seeded present ahead: the clock re-anchors there.
    const jumped = tickDemoClock(later.anchor, stable + 10 * 60_000, real0 + 91_000);
    expect(jumped.nowMs).toBe(stable + 10 * 60_000);
    const afterJump = tickDemoClock(jumped.anchor, stable + 10 * 60_000, real0 + 92_000);
    expect(afterJump.nowMs).toBe(stable + 10 * 60_000 + 1_000);
    // Clock skew backwards never rewinds.
    expect(tickDemoClock(afterJump.anchor, stable, real0).nowMs).toBe(stable + 10 * 60_000);
    expect(DEMO_CLOCK_TICK_MS).toBeLessThanOrEqual(1_000);
  });

  test("with the stub's seeds, the acceptance line's elapsed time goes up as the clock ticks", async () => {
    const stub = createM8StubRuntime();
    const [{ conversation, entries }, { workItems }] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
    ]);
    expect(conversation.acceptanceChecks?.length ?? 0).toBeGreaterThan(0);
    const stable = resolveDemoClockMs(workItems, entries, 0, conversation.acceptanceChecks);
    const real0 = 5_000;
    const t0 = tickDemoClock(null, stable, real0);
    const t1 = tickDemoClock(t0.anchor, stable, real0 + 3 * 60_000);
    const bar = (nowMs: number) =>
      buildLiveBarViewModel({
        coordinator: conversation.coordinator,
        acceptanceChecks: conversation.acceptanceChecks,
        workItems,
        pendingDecisions: [],
        nowMs,
        strings: STRINGS_EN,
      }).acceptanceCheck?.text;
    expect(bar(t0.nowMs)).toBeDefined();
    expect(bar(t1.nowMs)).toBeDefined();
    expect(bar(t1.nowMs)).not.toBe(bar(t0.nowMs));
  });

  test("seeds a coordinator table with <br> cells that renders real line breaks", async () => {
    const stub = createM8StubRuntime();
    const { entries } = await stub.m8.getConversation("records");
    const tableMessage = entries.find(e => e.id === "coordinator-table-br");
    expect(tableMessage?.kind).toBe("message");
    if (tableMessage?.kind !== "message") throw new Error("expected message");
    expect(tableMessage.message.role).toBe("coordinator");
    expect(tableMessage.message.text).toBe(DEMO_COORDINATOR_TABLE_MESSAGE);
    expect(tableMessage.message.text).toContain("<br>");

    const html = renderToStaticMarkup(<MarkdownText text={tableMessage.message.text} />);
    expect(html).toContain("<table");
    expect(html).toMatch(/<td[^>]*>Ready<br\/?>4 tests missing<\/td>/);
    expect(html).not.toContain("&lt;br&gt;");
  });

  test("seeds a review summary with &lt;id&gt; that reads <id>", async () => {
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const task28 = workItems.find(w => w.id === "task-28")!;
    expect(task28.reviewVerdict?.summary).toBe(DEMO_REVIEW_SUMMARY_WITH_ID);
    expect(DEMO_REVIEW_SUMMARY_WITH_ID).toContain("&lt;id&gt;");
    expect(buildReviewVerdictViewModel(task28.reviewVerdict)?.summary).toContain("<id>");
    const html = renderToStaticMarkup(<ReviewVerdictLine verdict={task28.reviewVerdict} />);
    // React escapes "<id>" once; the double-escaped form would show &lt;id&gt; on screen.
    expect(html).toContain("&lt;id&gt;");
    expect(html).not.toContain("&amp;lt;id&amp;gt;");
  });
});
