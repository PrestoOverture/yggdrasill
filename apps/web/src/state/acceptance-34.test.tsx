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
import {
  advanceScopedDemoClock,
  DEMO_CLOCK_TICK_MS,
  demoClockAnchorEquals,
  tickDemoClock,
} from "./demo-clock.js";
import { deriveCardActions, deriveCardSupersedingMaps } from "./m8-cards.js";
import { buildReviewVerdictViewModel } from "./m8-checks.js";
import { buildLiveBarViewModel, resolveDemoClockMs } from "./m8-legibility.js";
import {
  buildProjectSettingsPatch,
  executeWorkerAutonomySave,
  isProjectSettingsDraftDirty,
  isProjectSettingsSaveDisabled,
  reconcileWorkerAutonomySaveStatus,
  resyncDraftField,
} from "./m8-settings.js";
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

  test("while rebuilding, the Task thread (ZH) shows the localized event and the Ready card header says the merge is queued, not Ready to merge", async () => {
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

    // The Ready card's header says that the merge waits, never 可以合并.
    const readyCardHtml = html.slice(html.indexOf('data-card-kind="task_ready"'));
    const headerLabel = /class="m8-card-kind-label"[^>]*>([^<]*)</.exec(readyCardHtml)?.[1];
    expect(headerLabel).toBe(STRINGS_ZH.mergeWait.status);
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
    expect(enCard).toContain(`>${STRINGS_EN.mergeWait.status}<`);
    expect(enCard).toContain(STRINGS_EN.mergeWait.line);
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

  test("dirty check and Save payload exclude workerAutonomy; Save disables while saving; external update resets status", async () => {
    const stub = createM8StubRuntime();
    const { settings } = await stub.m8.getProjectSettings("records");

    // Changing only workerAutonomy never dirties the Save form.
    expect(
      isProjectSettingsDraftDirty(settings, {
        instructions: settings.instructions,
        decisions: settings.decisions,
        maxConcurrentTasks: String(settings.maxConcurrentTasks),
        workerAutonomy: "autonomous",
        autoFalsify: settings.autoFalsify,
      }),
    ).toBe(false);
    expect(
      isProjectSettingsDraftDirty(settings, {
        instructions: `${settings.instructions}\nEdited`,
        decisions: settings.decisions,
        maxConcurrentTasks: String(settings.maxConcurrentTasks),
        workerAutonomy: "ask",
        autoFalsify: settings.autoFalsify,
      }),
    ).toBe(true);

    // Omitting workerAutonomy from the form draft keeps it out of both minimal and no-op Save payloads.
    const unchangedPatch = buildProjectSettingsPatch(settings, {
      instructions: settings.instructions,
      decisions: settings.decisions,
      maxConcurrentTasks: String(settings.maxConcurrentTasks),
      autoFalsify: settings.autoFalsify,
    });
    expect(unchangedPatch.ok).toBe(true);
    if (unchangedPatch.ok) {
      expect("workerAutonomy" in unchangedPatch.patch).toBe(false);
    }

    // Save button is disabled while workerAutonomy is saving.
    expect(isProjectSettingsSaveDisabled(false, { status: "idle" })).toBe(false);
    expect(isProjectSettingsSaveDisabled(false, { status: "saving", value: "autonomous" })).toBe(true);
    expect(isProjectSettingsSaveDisabled(true, { status: "idle" })).toBe(true);

    const [projectsRes, conv] = await Promise.all([
      stub.api.listProjects(),
      stub.m8.getConversation("records"),
    ]);
    const savingHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="project"
        initialAutonomySave={{ status: "saving", value: "autonomous" }}
        project={projectsRes.data.find(p => p.id === "records") ?? null}
        settings={settings}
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
    expect(savingHtml).toMatch(/<button type="submit"[^>]*disabled=""/);

    // External settings update resets "saved" / "error" when workerAutonomy changes away,
    // while keeping "saved" for the value we just saved and keeping in-flight "saving".
    expect(
      reconcileWorkerAutonomySaveStatus(
        { status: "saved", value: "autonomous" },
        "ask",
        "autonomous",
      ),
    ).toEqual({ status: "saved", value: "autonomous" });
    expect(
      reconcileWorkerAutonomySaveStatus(
        { status: "saved", value: "autonomous" },
        "autonomous",
        "ask",
      ),
    ).toEqual({ status: "idle" });
    expect(
      reconcileWorkerAutonomySaveStatus(
        { status: "error", error: "Conflict", previous: "ask" },
        "ask",
        "autonomous",
      ),
    ).toEqual({ status: "idle" });
    expect(
      reconcileWorkerAutonomySaveStatus(
        { status: "saving", value: "autonomous" },
        "ask",
        "autonomous",
      ),
    ).toEqual({ status: "saving", value: "autonomous" });
    expect(
      reconcileWorkerAutonomySaveStatus(
        { status: "saved", value: "autonomous" },
        "autonomous",
        "autonomous",
      ),
    ).toEqual({ status: "saved", value: "autonomous" });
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
    expect(actions).toMatchObject({
      kind: "task_failed",
      isSettled: true,
      mergedLater: true,
      canInspectLand: false,
    });

    // Before the merge it is still the live refusal.
    const live = deriveCardActions(
      refused,
      new Map([["task-1", readyItem]]),
      deriveCardSupersedingMaps([refused]),
    );
    expect(live).toMatchObject({ isSettled: false, canInspectLand: true });
    expect("mergedLater" in live && live.mergedLater).toBeFalsy();

    for (const [locale, strings] of [["zh", STRINGS_ZH], ["en", STRINGS_EN]] as const) {
      setUiLocale(locale);
      const html = renderToStaticMarkup(
        <ConversationCardView
          entry={refused}
          workItemsById={new Map([["task-1", { ...readyItem, state: "landed" } as WorkItem]])}
          callbacks={noopCallbacks}
        />,
      );
      expect(html).toContain('data-settled="true"');
      expect(html).toContain(strings.cards.landRefusedMergedLater);
      // Settled refusal card hides the Merge action button.
      expect(html).not.toContain(strings.cards.openLandButton);
      // data-merged-later="true" appears only on the <article>, never duplicated on the pill span.
      const mergedLaterMatches = html.match(/data-merged-later="true"/g) ?? [];
      expect(mergedLaterMatches).toHaveLength(1);
      expect(html).toMatch(/<article[^>]*data-merged-later="true"/);
      expect(html).not.toMatch(/m8-merged-later-pill[^>]*data-merged-later/);
    }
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

  test("switching demo projects and back leaves the acceptance timer at the seeded elapsed time (± the ticks)", async () => {
    const stub = createM8StubRuntime();
    const [recordsConv, recordsTasks, emptyConv, emptyTasks] = await Promise.all([
      stub.m8.getConversation("records"),
      stub.m8.listWorkItems("records"),
      stub.m8.getConversation("empty-repo"),
      stub.m8.listWorkItems("empty-repo"),
    ]);

    // Real wall clock is weeks ahead of the seeded 2026-12-04 records timestamps.
    const real0 = Date.parse("2026-12-20T16:00:00.000Z");
    const recordsStable = resolveDemoClockMs(
      recordsTasks.workItems,
      recordsConv.entries,
      real0,
      recordsConv.conversation.acceptanceChecks,
    );
    const step1 = advanceScopedDemoClock(null, {
      enabled: true,
      scopeKey: "records",
      stableDemoMs: recordsStable,
      realNowMs: real0,
    });
    expect(step1.nowMs).toBe(recordsStable);

    // Tick 2s on records.
    const step2 = advanceScopedDemoClock(step1.anchor, {
      enabled: true,
      scopeKey: "records",
      stableDemoMs: recordsStable,
      realNowMs: real0 + 2_000,
    });
    expect(step2.nowMs).toBe(recordsStable + 2_000);
    expect(demoClockAnchorEquals(step1.anchor, step2.anchor)).toBe(true);

    // Switch to empty-repo: its resolveDemoClockMs falls back to realNowMs (weeks later!).
    const emptyStable = resolveDemoClockMs(
      emptyTasks.workItems,
      emptyConv.entries,
      real0 + 3_000,
      emptyConv.conversation.acceptanceChecks,
    );
    expect(emptyStable).toBe(real0 + 3_000);
    const stepEmpty = advanceScopedDemoClock(step2.anchor, {
      enabled: true,
      scopeKey: "empty-repo",
      stableDemoMs: emptyStable,
      realNowMs: real0 + 3_000,
    });
    expect(stepEmpty.anchor?.scopeKey).toBe("empty-repo");
    expect(stepEmpty.nowMs).toBe(real0 + 3_000);

    // Switch back to records: anchor resets to records's seeded present (NOT empty-repo's 2026-12-20!).
    const stepBack = advanceScopedDemoClock(stepEmpty.anchor, {
      enabled: true,
      scopeKey: "records",
      stableDemoMs: recordsStable,
      realNowMs: real0 + 5_000,
    });
    expect(stepBack.anchor?.scopeKey).toBe("records");
    expect(stepBack.nowMs).toBe(recordsStable);

    // Tick 4s after returning: elapsed time is seeded + 4s.
    const stepBackTicked = advanceScopedDemoClock(stepBack.anchor, {
      enabled: true,
      scopeKey: "records",
      stableDemoMs: recordsStable,
      realNowMs: real0 + 9_000,
    });
    expect(stepBackTicked.nowMs).toBe(recordsStable + 4_000);

    const barAt = (nowMs: number) =>
      buildLiveBarViewModel({
        coordinator: recordsConv.conversation.coordinator,
        acceptanceChecks: recordsConv.conversation.acceptanceChecks,
        workItems: recordsTasks.workItems,
        pendingDecisions: [],
        nowMs,
        strings: STRINGS_EN,
      }).acceptanceCheck?.text;
    expect(barAt(stepBack.nowMs)).toBe(barAt(step1.nowMs));

    // Disabling demo mode clears the anchor and returns realNowMs.
    const disabled = advanceScopedDemoClock(stepBackTicked.anchor, {
      enabled: false,
      scopeKey: "records",
      stableDemoMs: recordsStable,
      realNowMs: real0 + 10_000,
    });
    expect(disabled).toEqual({ anchor: null, nowMs: real0 + 10_000 });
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
