import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  parseTaskAddress,
  workItemSchema,
  type ConversationCardEntry,
  type ProjectConversation,
  type WorkItem,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale, STRINGS_EN, STRINGS_ZH } from "../i18n/strings.js";
import { buildL0RailViewModel } from "./board-scene.js";
import {
  applyComposerSubmitResult,
  deriveCardActions,
  deriveComposerDestinationChip,
  executeComposerSubmit,
  executeStopCoordinatorTurn,
  formatStopCoordinatorResult,
  getReassignOptions,
  REASSIGN_COORDINATOR_VALUE,
  resolveReassignSelection,
  setComposerRouteOverride,
  toReassignRouteTarget,
  updateComposerDraft,
  type ComposerDraftState,
} from "./m8-cards.js";
import {
  buildLiveBarViewModel,
  deriveTaskRowViewModel,
} from "./m8-legibility.js";
import { getActiveMergeRefusal } from "./m8-tasks.js";
import { buildConversationMessagePayload } from "./m8-anchors.js";
import { L0AttentionRail } from "../views/BoardView.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import {
  ClosedTaskOfferBanner,
  ComposerDestinationChipBar,
  ConversationView,
} from "../views/ConversationView.js";
import { ConversationLiveBar } from "../views/PendingDecisionsTray.js";
import { TaskPanel } from "../views/TaskPanel.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);
const SHA_E = "e".repeat(40);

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

function makeWorkItem(overrides: Record<string, unknown> = {}): WorkItem {
  const state = (overrides.state as WorkItem["state"] | undefined) ?? "working";
  const candidateSha = (overrides.candidateSha as string | undefined) ?? SHA_D;
  const candidateFields =
    state === "ready" || state === "reviewing" || state === "landing" || state === "landed"
      ? {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha,
          diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
          checks: {
            outcome: "passed" as const,
            candidateSha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-18T10:00:00.000Z",
          },
          ...(state === "landed" ? { landedAt: "2026-12-18T10:05:00.000Z" } : {}),
        }
      : {};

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
    createdAt: "2026-12-18T09:50:00.000Z",
    updatedAt: "2026-12-18T10:00:00.000Z",
    state,
    ...candidateFields,
    ...overrides,
  });
}

afterEach(() => {
  setUiLocale("en");
});

describe("SC1: leading #n parser agreement, destination chip, Coordinator override, 409/404", () => {
  it("agrees with @ygg/protocol parseTaskAddress and shows destination chip only for leading #n", () => {
    const task1Ready = makeWorkItem({
      id: "task-1",
      number: 1,
      title: "Search by record ID",
      state: "ready",
    });
    const task2Working = makeWorkItem({
      id: "task-2",
      number: 2,
      title: "Improve the help text",
      state: "working",
    });
    const task3Reviewing = makeWorkItem({
      id: "task-3",
      number: 3,
      title: "Add index migration",
      state: "reviewing",
    });
    const workItems = [task1Ready, task2Working, task3Reviewing];

    // Parser agreement
    expect(parseTaskAddress("#2 fix")).toBe(2);
    expect(parseTaskAddress("#2: fix")).toBe(2);
    expect(parseTaskAddress("please cancel #2")).toBeNull();

    // Leading #2 fix -> chip for #2, no reset warning (working)
    const chipWorking = deriveComposerDestinationChip({
      draft: "#2 fix the typo",
      workItems,
    });
    expect(chipWorking).toEqual({
      mode: "task",
      taskNumber: 2,
      taskId: "task-2",
      taskTitle: "Improve the help text",
      taskState: "working",
      exists: true,
      warnsReadyReset: false,
      unavailable: false,
      label: "→ #2 · Improve the help text",
      warning: null,
    });

    // Mid-sentence #2 -> no chip
    expect(
      deriveComposerDestinationChip({
        draft: "please cancel #2",
        workItems,
      }),
    ).toBeNull();
    expect(
      deriveComposerDestinationChip({
        draft: "cancel Task #1 and start fresh",
        workItems,
      }),
    ).toBeNull();

    // Ready & Reviewing Tasks warn that sending resets the Ready result
    const chipReady = deriveComposerDestinationChip({
      draft: "#1 add prefix trim",
      workItems,
    });
    expect(chipReady?.mode).toBe("task");
    if (chipReady?.mode === "task") {
      expect(chipReady.label).toBe("→ #1 · Search by record ID");
      expect(chipReady.warnsReadyReset).toBe(true);
      expect(chipReady.warning).toBe(STRINGS_EN.conversation.destinationReadyResetWarning);
    }

    const chipReviewing = deriveComposerDestinationChip({
      draft: "#3: update rollback",
      workItems,
    });
    expect(chipReviewing?.mode).toBe("task");
    if (chipReviewing?.mode === "task") {
      expect(chipReviewing.warnsReadyReset).toBe(true);
      expect(chipReviewing.warning).toBe(STRINGS_EN.conversation.destinationReadyResetWarning);
    }

    // SSR rendering of Ready Task destination chip with warning and Send to Coordinator control
    const readyChipHtml = renderToStaticMarkup(
      <ComposerDestinationChipBar
        chip={chipReady!}
        onSendToCoordinator={() => {}}
        onRouteToTask={() => {}}
      />,
    );
    expect(readyChipHtml).toContain("→ #1 · Search by record ID");
    expect(readyChipHtml).toContain(STRINGS_EN.conversation.destinationReadyResetWarning);
    expect(readyChipHtml).toContain(STRINGS_EN.conversation.destinationToCoordinator);

    // Unknown #99 shows missing note
    const chipMissing = deriveComposerDestinationChip({
      draft: "#99 check",
      workItems,
    });
    expect(chipMissing?.mode).toBe("task");
    if (chipMissing?.mode === "task") {
      expect(chipMissing.exists).toBe(false);
      expect(chipMissing.warning).toBe(STRINGS_EN.conversation.destinationTaskNotFoundNote);
    }
  });

  it("toggles destination chip to Coordinator keeping draft unchanged, sends route: 'coordinator', and resets when draft loses leading #n", async () => {
    const workItems = [
      makeWorkItem({ id: "task-1", number: 1, title: "Search by record ID", state: "ready" }),
    ];
    let state: ComposerDraftState = {
      draft: "#1 explain what changed",
      routeOverride: null,
      sendError: null,
      pendingYesNudge: null,
      pendingClosedTaskOffer: null,
    };

    // Clicking "Send to Coordinator" keeps draft text unchanged and flips chip to "→ Coordinator"
    state = setComposerRouteOverride(state, "coordinator");
    expect(state.draft).toBe("#1 explain what changed");
    expect(state.routeOverride).toBe("coordinator");

    const overriddenChip = deriveComposerDestinationChip({
      draft: state.draft,
      workItems,
      routeOverride: state.routeOverride,
    });
    expect(overriddenChip).toEqual({
      mode: "coordinator",
      taskNumber: 1,
      label: "→ Coordinator",
    });

    const overriddenHtml = renderToStaticMarkup(
      <ComposerDestinationChipBar
        chip={overriddenChip!}
        onSendToCoordinator={() => {}}
        onRouteToTask={() => {}}
      />,
    );
    expect(overriddenHtml).toContain("→ Coordinator");
    expect(overriddenHtml).toContain("Route to #1");

    // Re-enabling Task route returns chip to #1
    const reenabled = setComposerRouteOverride(state, null);
    expect(
      deriveComposerDestinationChip({
        draft: reenabled.draft,
        workItems,
        routeOverride: reenabled.routeOverride,
      })?.mode,
    ).toBe("task");

    // Editing draft so it no longer starts with #n clears routeOverride and hides chip
    const editedAway = updateComposerDraft(state, "explain what #1 changed");
    expect(editedAway.routeOverride).toBeNull();
    expect(
      deriveComposerDestinationChip({
        draft: editedAway.draft,
        workItems,
        routeOverride: editedAway.routeOverride,
      }),
    ).toBeNull();

    // Sending while overridden sends route: "coordinator" with unchanged text
    const sentPayloads: ReturnType<typeof buildConversationMessagePayload>[] = [];
    const submitResult = await executeComposerSubmit({
      text: state.draft,
      entries: [],
      workItems,
      anchors: [],
      route: state.routeOverride ?? undefined,
      onSendMessage: async (msgText, anchors, options) => {
        sentPayloads.push(buildConversationMessagePayload(msgText, anchors, options));
      },
    });
    expect(submitResult).toEqual({ status: "sent" });
    expect(sentPayloads).toEqual([
      { text: "#1 explain what changed", route: "coordinator" },
    ]);
    const cleared = applyComposerSubmitResult(state, submitResult);
    expect(cleared.draft).toBe("");
    expect(cleared.routeOverride).toBeNull();
  });

  it("handles 409 task_unavailable by keeping draft and offering Send to Coordinator inline, and 404 by reporting missing Task", async () => {
    const workItems = [
      makeWorkItem({ id: "task-2", number: 2, title: "Improve the help text", state: "working" }),
    ];
    const draft = "#2 finish the docstring";
    const initialState: ComposerDraftState = {
      draft,
      routeOverride: null,
      sendError: null,
      pendingYesNudge: null,
      pendingClosedTaskOffer: null,
    };

    // 409 task_unavailable -> keeps draft, creates inline offer
    const res409 = await executeComposerSubmit({
      text: draft,
      entries: [],
      workItems,
      anchors: [],
      onSendMessage: async () => {
        throw new ApiClientError(409, "Task is stopping and cannot accept messages", "task_unavailable");
      },
    });
    expect(res409.status).toBe("offer_coordinator");
    const after409 = applyComposerSubmitResult(initialState, res409);
    expect(after409.draft).toBe(draft);
    expect(after409.pendingClosedTaskOffer?.taskNumber).toBe(2);
    expect(after409.pendingClosedTaskOffer?.text).toBe(draft);

    const bannerHtml = renderToStaticMarkup(
      <ClosedTaskOfferBanner
        offer={after409.pendingClosedTaskOffer!}
        sending={false}
        onSendToCoordinator={() => {}}
        onKeepEditing={() => {}}
      />,
    );
    expect(bannerHtml).toContain("Send to Coordinator");

    // 404 unknown Task -> keeps draft and reports the Task doesn't exist
    const draft404 = "#77 check logs";
    const res404 = await executeComposerSubmit({
      text: draft404,
      entries: [],
      workItems,
      anchors: [],
      onSendMessage: async () => {
        throw new ApiClientError(404, "Task #77 not found");
      },
    });
    expect(res404).toEqual({
      status: "error",
      message: "Task #77 does not exist.",
      canRetry: false,
    });
    const after404 = applyComposerSubmitResult({ ...initialState, draft: draft404 }, res404);
    expect(after404.draft).toBe(draft404);
    expect(after404.sendError).toBe("Task #77 does not exist.");

    // Composer placeholder describes leading #n in EN & ZH
    expect(STRINGS_EN.conversation.composerPlaceholder.toLowerCase()).toContain("start with #n");
    expect(STRINGS_ZH.conversation.composerPlaceholder).toContain("以 #n 开头");
  });
});

describe("SC2: Stop button in live bar, stop endpoint, summary line, and 409 already stopped", () => {
  it("shows Stop only when activeTurnId is set (starting, running, awaiting_approval) and hides without it or when disconnected", () => {
    const baseCoord = {
      profileId: "default:claude",
      sessionId: "coord-1",
    };

    // Idle without activeTurnId -> no Stop
    const idleBar = buildLiveBarViewModel({
      coordinator: { ...baseCoord, status: "idle" },
      workItems: [],
      pendingDecisions: [],
    });
    expect(idleBar.canStop).toBe(false);
    expect(idleBar.activeTurnId).toBeNull();

    // Running WITHOUT activeTurnId -> no Stop
    const runningNoTurn = buildLiveBarViewModel({
      coordinator: { ...baseCoord, status: "running", activity: { kind: "thinking" } },
      workItems: [],
      pendingDecisions: [],
    });
    expect(runningNoTurn.canStop).toBe(false);
    const noStopHtml = renderToStaticMarkup(
      <ConversationLiveBar liveBar={runningNoTurn} onStop={() => {}} />,
    );
    expect(noStopHtml).not.toContain('data-action="stop-coordinator"');

    // Starting, running, awaiting_approval WITH activeTurnId -> Stop visible
    for (const status of ["starting", "running", "awaiting_approval"] as const) {
      const bar = buildLiveBarViewModel({
        coordinator: { ...baseCoord, status, activeTurnId: `turn-${status}` },
        workItems: [],
        pendingDecisions: [],
      });
      expect(bar.visible).toBe(true);
      expect(bar.canStop).toBe(true);
      expect(bar.activeTurnId).toBe(`turn-${status}`);
      expect(bar.activityText).not.toBeNull();

      const html = renderToStaticMarkup(
        <ConversationLiveBar liveBar={bar} onStop={() => {}} />,
      );
      expect(html).toContain('data-action="stop-coordinator"');
      expect(html).toContain(`data-turn-id="turn-${status}"`);
      expect(html).toContain(STRINGS_EN.conversation.stop);
    }

    // Disconnected hides Stop even with activeTurnId
    const disconnectedBar = buildLiveBarViewModel({
      coordinator: { ...baseCoord, status: "running", activeTurnId: "turn-1" },
      workItems: [],
      pendingDecisions: [],
      disconnected: true,
    });
    expect(disconnectedBar.canStop).toBe(false);
  });

  it("calls POST /conversation/stop with turnId, formats running-Task summary in EN & ZH, and shows Already stopped on 409", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const originalFetch = globalThis.fetch;

    try {
      const client = createHttpM8Client("tok-1");
      let attempt = 0;
      globalThis.fetch = (async (input, init) => {
        attempt += 1;
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ url, method, body });

        if (attempt === 1) {
          return new Response(
            JSON.stringify({
              turnId: "turn-42",
              workingTaskNumbers: [2, 3],
              runningAcceptanceChecks: 0,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ error: "This coordinator turn is no longer active" }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      // First stop -> 200 with running Tasks #2, #3
      const stopped = await executeStopCoordinatorTurn({
        turnId: "turn-42",
        onStopTurn: turnId => client.stopCoordinatorTurn("proj-1", { turnId }),
      });
      expect(calls[0]).toEqual({
        url: "/api/projects/proj-1/conversation/stop",
        method: "POST",
        body: JSON.stringify({ turnId: "turn-42" }),
      });
      expect(stopped.status).toBe("stopped");
      if (stopped.status === "stopped") {
        expect(stopped.notice).toBe("Stopped. Tasks #2, #3 keep running.");
      }

      // Render post-stop line in ConversationLiveBar (even when liveBar is otherwise idle)
      const idleAfterStop = buildLiveBarViewModel({
        coordinator: { profileId: "default:claude", sessionId: null, status: "closed" },
        workItems: [],
        pendingDecisions: [],
      });
      const postStopHtml = renderToStaticMarkup(
        <ConversationLiveBar
          liveBar={idleAfterStop}
          stopNotice={stopped.status === "stopped" ? stopped.notice : null}
        />,
      );
      expect(postStopHtml).toContain('data-stop-notice="true"');
      expect(postStopHtml).toContain("Stopped. Tasks #2, #3 keep running.");

      // Second stop -> 409 already stopped
      const alreadyStopped = await executeStopCoordinatorTurn({
        turnId: "turn-42",
        onStopTurn: turnId => client.stopCoordinatorTurn("proj-1", { turnId }),
      });
      expect(alreadyStopped).toEqual({
        status: "already_stopped",
        turnId: "turn-42",
        notice: "Already stopped.",
      });

      // ZH formatting (space after last #n before Chinese text)
      expect(
        formatStopCoordinatorResult(
          { turnId: "t", workingTaskNumbers: [2, 3], runningAcceptanceChecks: 0 },
          STRINGS_ZH,
        ),
      ).toBe("已停止。任务 #2、#3 仍在运行。");
      expect(
        formatStopCoordinatorResult(
          { turnId: "t", workingTaskNumbers: [2, 7], runningAcceptanceChecks: 0 },
          STRINGS_ZH,
        ),
      ).toBe("已停止。任务 #2、#7 仍在运行。");
      expect(
        formatStopCoordinatorResult(
          { turnId: "t", workingTaskNumbers: [2, 7], runningAcceptanceChecks: 1 },
          STRINGS_ZH,
        ),
      ).toBe("已停止。任务 #2、#7 和 1 项验收检查仍在运行。");
      expect(
        formatStopCoordinatorResult(
          { turnId: "t", workingTaskNumbers: [], runningAcceptanceChecks: 1 },
          STRINGS_EN,
        ),
      ).toBe("Stopped. 1 acceptance check keeps running.");
      expect(
        formatStopCoordinatorResult(
          { turnId: "t", workingTaskNumbers: [], runningAcceptanceChecks: 0 },
          STRINGS_ZH,
        ),
      ).toBe("已停止。");
      expect(STRINGS_ZH.conversation.alreadyStoppedNotice).toBe("该轮次已停止。");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("SC3: Reassign Coordinator first, personInstructionCount on Ready surfaces, landRefusal priority", () => {
  it("lists Coordinator first in Reassign menu even with only one Task, and renders → Coordinator when reassigned", () => {
    const onlyTask = makeWorkItem({ id: "task-1", number: 1, title: "Only task", state: "working" });
    const byId = new Map([[onlyTask.id, onlyTask]]);

    const queuedRouteEntry = conversationEntrySchema.parse({
      id: "route-1",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-18T10:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_routed",
        workItemId: "task-1",
        taskNumber: 1,
        messageId: "msg-1",
        workItemMessageId: "wm-1",
        delivery: "queued",
        source: "user",
      },
    }) as ConversationCardEntry;

    // Even with only ONE Task, canReassign is true and Coordinator is the first option
    const actions = deriveCardActions(queuedRouteEntry, byId);
    expect(actions.kind).toBe("task_routed");
    if (actions.kind === "task_routed") {
      expect(actions.canReassign).toBe(true);
      expect(actions.canReassignToCoordinator).toBe(true);
      expect(actions.reassignTargets).toHaveLength(0);
    }

    const optsSingle = getReassignOptions(
      queuedRouteEntry.card as Extract<ConversationCardEntry["card"], { kind: "task_routed" }>,
      byId,
    );
    expect(optsSingle).toHaveLength(1);
    expect(optsSingle[0]).toEqual({
      value: REASSIGN_COORDINATOR_VALUE,
      kind: "coordinator",
      label: "Coordinator",
    });
    expect(resolveReassignSelection("", optsSingle)).toBe(REASSIGN_COORDINATOR_VALUE);
    expect(toReassignRouteTarget(REASSIGN_COORDINATOR_VALUE)).toEqual({ target: "coordinator" });

    // With another Task too, Coordinator is STILL first
    const secondTask = makeWorkItem({ id: "task-2", number: 2, title: "Second task", state: "working" });
    const optsTwo = getReassignOptions(
      queuedRouteEntry.card as Extract<ConversationCardEntry["card"], { kind: "task_routed" }>,
      new Map([
        [onlyTask.id, onlyTask],
        [secondTask.id, secondTask],
      ]),
    );
    expect(optsTwo.map(o => o.kind)).toEqual(["coordinator", "task"]);
    expect(optsTwo[0]?.label).toBe("Coordinator");
    expect(toReassignRouteTarget(optsTwo[1]!.value)).toEqual({ targetWorkItemId: "task-2" });

    // Reassigned route renders "→ Coordinator" in both ConversationView inline chip and ConversationCardView
    const msgEntry = conversationEntrySchema.parse({
      id: "msg-1",
      projectId: "proj-1",
      seq: 1,
      createdAt: "2026-12-18T10:00:00.000Z",
      kind: "message",
      message: { role: "user", text: "#1 actually pause", anchors: [] },
    });
    const reassignedEntry = conversationEntrySchema.parse({
      id: "route-1",
      projectId: "proj-1",
      seq: 2,
      createdAt: "2026-12-18T10:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_routed",
        workItemId: "task-1",
        taskNumber: 1,
        messageId: "msg-1",
        workItemMessageId: "wm-1",
        delivery: "cancelled",
        source: "user",
        reassignedTo: "coordinator",
      },
    }) as ConversationCardEntry;

    const conv: ProjectConversation = {
      projectId: "proj-1",
      coordinator: { profileId: "default:claude", sessionId: "c1", status: "idle" },
    };
    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conv}
        entries={[msgEntry, reassignedEntry]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[onlyTask]}
        boardScene={null}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convHtml).toContain('data-reassigned-to="coordinator"');
    expect(convHtml).toContain("Coordinator");

    const cardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={reassignedEntry}
        workItemsById={byId}
        callbacks={noopCallbacks}
      />,
    );
    expect(cardHtml).toContain('data-reassigned-to="coordinator"');
    expect(cardHtml).toContain("→ Coordinator");
  });

  it("renders 'Your instructions · N' on task_ready card, Task panel Merge tab, and Board Ready card for N > 0, omits for 0, and leaves ConversationTaskRow unchanged", async () => {
    const taskWith2 = makeWorkItem({
      id: "task-1",
      number: 1,
      title: "Search by record ID",
      state: "ready",
      candidateSha: SHA_D,
      personInstructionCount: 2,
    });
    const taskWith0 = makeWorkItem({
      id: "task-2",
      number: 2,
      title: "Clean task",
      state: "ready",
      candidateSha: SHA_E,
      personInstructionCount: 0,
    });
    const byId = new Map([
      [taskWith2.id, taskWith2],
      [taskWith0.id, taskWith0],
    ]);

    const readyCard2 = conversationEntrySchema.parse({
      id: "ready-1",
      projectId: "proj-1",
      seq: 3,
      createdAt: "2026-12-18T10:01:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-1",
        taskNumber: 1,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_D,
          diffStat: " src/records.ts | 5 +++++",
          personInstructionCount: 2,
          checks: {
            outcome: "passed",
            candidateSha: SHA_D,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-18T10:00:00.000Z",
          },
        },
      },
    }) as ConversationCardEntry;

    const readyCard0 = conversationEntrySchema.parse({
      id: "ready-2",
      projectId: "proj-1",
      seq: 4,
      createdAt: "2026-12-18T10:01:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-2",
        taskNumber: 2,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_E,
          diffStat: " src/clean.ts | 2 ++",
          personInstructionCount: 0,
          checks: {
            outcome: "passed",
            candidateSha: SHA_E,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-18T10:00:00.000Z",
          },
        },
      },
    }) as ConversationCardEntry;

    // 1. task_ready card
    const ready2Html = renderToStaticMarkup(
      <ConversationCardView entry={readyCard2} workItemsById={byId} callbacks={noopCallbacks} />,
    );
    expect(ready2Html).toContain('data-person-instructions="2"');
    expect(ready2Html).toContain("Your instructions · 2");

    const ready0Html = renderToStaticMarkup(
      <ConversationCardView entry={readyCard0} workItemsById={byId} callbacks={noopCallbacks} />,
    );
    expect(ready0Html).not.toContain("data-person-instructions");
    expect(ready0Html).not.toContain("Your instructions");

    // 2. TaskPanel Merge tab
    const panel2Html = renderToStaticMarkup(
      <TaskPanel
        workItem={taskWith2}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[taskWith2, taskWith0]}
        conversationEntries={[readyCard2]}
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
    expect(panel2Html).toContain('data-person-instructions="2"');
    expect(panel2Html).toContain("Your instructions · 2");

    const panel0Html = renderToStaticMarkup(
      <TaskPanel
        workItem={taskWith0}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[taskWith2, taskWith0]}
        conversationEntries={[readyCard0]}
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
    expect(panel0Html).not.toContain("data-person-instructions");

    // 3. One-line ConversationTaskRow must NOT show instruction count
    const rowVm = deriveTaskRowViewModel({
      workItemId: taskWith2.id,
      taskNumber: 1,
      item: taskWith2,
      lifecycleCards: [],
    });
    const rowHtml = renderToStaticMarkup(
      <ConversationTaskRow
        row={rowVm}
        workItem={taskWith2}
        disconnected={false}
        landBusy={false}
        landConfirmation={null}
        onOpenTask={() => {}}
        onLandClick={() => {}}
        onConfirmLand={() => {}}
        onCancelLand={() => {}}
      />,
    );
    expect(rowHtml).not.toContain("Your instructions");
    expect(rowHtml).not.toContain("data-person-instructions");

    // 4. ZH locale
    setUiLocale("zh");
    const zhPanelHtml = renderToStaticMarkup(
      <TaskPanel
        workItem={taskWith2}
        detail={null}
        detailLoading={false}
        detailError={null}
        workerEvents={[]}
        workItems={[taskWith2]}
        conversationEntries={[readyCard2]}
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
    expect(zhPanelHtml).toContain("你的指令 · 2");
  });

  it("prefers WorkItem.landRefusal when candidateSha matches, hides when candidateSha differs, and falls back to card scan", () => {
    const taskWithMatchingRefusal = makeWorkItem({
      id: "task-1",
      number: 1,
      state: "ready",
      candidateSha: SHA_D,
      landRefusal: {
        candidateSha: SHA_D,
        reason: "Merge refused: local changes overlap src/records.ts.",
        at: "2026-12-18T10:02:00.000Z",
      },
    });
    // Works even with NO conversation entries (card not in loaded page)
    expect(getActiveMergeRefusal(taskWithMatchingRefusal, [])).toEqual({
      candidateSha: SHA_D,
      reason: "Merge refused: local changes overlap src/records.ts.",
    });

    // Prefers landRefusal over an older card reason
    const olderCard = conversationEntrySchema.parse({
      id: "old-refusal",
      projectId: "proj-1",
      seq: 5,
      createdAt: "2026-12-18T10:01:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-1",
        taskNumber: 1,
        detail: "Older card refusal text",
        failure: { kind: "land_refused", candidateSha: SHA_D },
      },
    }) as ConversationCardEntry;
    expect(getActiveMergeRefusal(taskWithMatchingRefusal, [olderCard])?.reason).toBe(
      "Merge refused: local changes overlap src/records.ts.",
    );

    // Hides when landRefusal.candidateSha differs from current candidateSha
    const taskWithStaleRefusal = makeWorkItem({
      id: "task-1",
      number: 1,
      state: "ready",
      candidateSha: SHA_E,
      landRefusal: {
        candidateSha: SHA_D,
        reason: "Stale refusal for older candidate",
        at: "2026-12-18T10:02:00.000Z",
      },
    });
    expect(getActiveMergeRefusal(taskWithStaleRefusal, [olderCard])).toBeNull();

    // Falls back to card scan when workItem.landRefusal is absent
    const taskWithoutField = makeWorkItem({
      id: "task-1",
      number: 1,
      state: "ready",
      candidateSha: SHA_D,
    });
    expect(getActiveMergeRefusal(taskWithoutField, [olderCard])?.reason).toBe(
      "Older card refusal text",
    );
  });
});

describe("SC4: Demo stub supports Stop, Reassign to Coordinator, personInstructionCount 2, and landRefusal", () => {
  it("exercises all four demo stub capabilities end to end", async () => {
    const stub = createM8StubRuntime();

    // 1. Running coordinator turn that can be stopped (and returns 409 on stale/repeat stop)
    const conv = await stub.m8.getConversation("records");
    expect(conv.conversation.coordinator?.status).toBe("running");
    const activeTurnId = conv.conversation.coordinator?.activeTurnId;
    expect(activeTurnId).toBeTruthy();

    const stopRes = await stub.m8.stopCoordinatorTurn("records", { turnId: activeTurnId! });
    expect(stopRes.turnId).toBe(activeTurnId!);
    expect(stopRes.workingTaskNumbers.length).toBeGreaterThan(0);

    const afterStopConv = await stub.m8.getConversation("records");
    expect(afterStopConv.conversation.coordinator?.activeTurnId).toBeUndefined();
    expect(afterStopConv.conversation.coordinator?.status).toBe("closed");

    await expect(
      stub.m8.stopCoordinatorTurn("records", { turnId: activeTurnId! }),
    ).rejects.toMatchObject({ status: 409 });

    // 2. Queued person route that can be reassigned to Coordinator
    const queuedRoute = conv.entries.find(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" &&
        entry.card.kind === "task_routed" &&
        entry.card.delivery === "queued",
    );
    expect(queuedRoute).toBeDefined();
    const reassigned = await stub.m8.reassignWorkItem("records", queuedRoute!.card.workItemId!, {
      routeCardId: queuedRoute!.id,
      target: "coordinator",
    });
    expect(reassigned.card.delivery).toBe("cancelled");
    expect(reassigned.card.reassignedTo).toBe("coordinator");

    // 3. Ready Task #1 has personInstructionCount 2 across WorkItem, task_ready card, and Board Ready card
    const { workItems } = await stub.m8.listWorkItems("records");
    const task1 = workItems.find(item => item.id === "task-1")!;
    expect(task1.state).toBe("ready");
    expect(task1.personInstructionCount).toBe(2);

    const sceneRes = await stub.api.getBoardScene("records");
    expect(sceneRes.status).toBe("ok");
    if (sceneRes.status !== "ok") return;
    const boardReady1 = sceneRes.scene.m8?.ready.find(item => item.workItemId === "task-1");
    expect(boardReady1?.personInstructionCount).toBe(2);

    const byId = new Map(workItems.map(item => [item.id, item] as const));
    const l0Html = renderToStaticMarkup(
      <L0AttentionRail
        rail={buildL0RailViewModel(sceneRes.scene)}
        workItemsById={byId}
        conversationEntries={[]}
        onDispatchIntent={() => {}}
      />,
    );
    expect(l0Html).toContain("Your instructions · 2");

    // 4. Task #35 has landRefusal directly on WorkItem (shows on Board rail even with empty conversationEntries)
    const task35 = workItems.find(item => item.id === "task-35")!;
    expect(task35.state).toBe("ready");
    expect(task35.landRefusal?.candidateSha).toBe(task35.candidateSha);
    expect(getActiveMergeRefusal(task35, [])?.reason).toContain("src/edit.ts");
    expect(l0Html).toContain("src/edit.ts");
  });
});
