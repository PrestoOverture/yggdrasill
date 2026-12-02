import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  boardSceneSchema,
  conversationEntrySchema,
  projectConversationSchema,
  projectSettingsSchema,
  workItemSchema,
  type AgentEvent,
  type BoardScene,
  type ConversationCardEntry,
  type ConversationEntry,
  type ConversationMessageEntry,
  type Profile,
  type ProjectConversation,
  type ProjectSettings,
  type WorkItem,
  type WorkItemCheck,
  type WorkItemWait,
} from "@ygg/protocol";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import {
  addComposerAnchor,
  buildConversationMessagePayload,
  createAnchorChipFromBoard,
  removeComposerAnchor,
  resolveHistoricalAnchor,
  toProtocolBoardAnchors,
} from "./m8-anchors.js";
import {
  deriveCardActions,
  evaluateComposerSubmission,
  getPendingApprovalCardIds,
  isAffirmativeApprovalText,
} from "./m8-cards.js";
import {
  deriveCoordinatorProfileChoices,
  type CoordinatorAgentInfo,
} from "./m8-coordinator.js";
import { computeShellLayout } from "./m8-layout.js";
import {
  applyConversationOlderPage,
  applyConversationSnapshot,
  applyM8Frame,
  applyRestConversationEntry,
  applyRestWorkItem,
  applySettingsSnapshot,
  applyWorkItemsSnapshot,
  beginM8Sync,
  createInitialM8ProjectState,
  shouldRefetchWorkItemDetail,
} from "./m8-store.js";
import {
  classifyWorkItemGroup,
  filterWorkerSessionEventsForTaskThread,
  getWorkItemActions,
  groupWorkItemsForSidebar,
} from "./m8-tasks.js";
import { layoutBoardGraph } from "./board-graph.js";
import {
  BOARD_RAIL_WIDTH_PX,
  dispatchBoardIntent,
  layoutBoardScene,
  type BoardAnchorSelection,
} from "./board-scene.js";
import { createHelloMessage, createM8HelloMessage, type ReconnectState } from "./reconnect.js";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");

function loadBoardGoldenScene(name: string): BoardScene {
  const raw = readFileSync(
    resolve(REPO_ROOT, `packages/protocol/fixtures/board-scene/${name}/scene.json`),
    "utf8",
  );
  return boardSceneSchema.parse(JSON.parse(raw));
}

function makeSha(digit: string): string {
  return digit.repeat(40);
}

const BASE_TIME = "2026-12-03T10:00:00.000Z";

type WorkItemOverrides = {
  id: string;
  projectId?: string;
  number: number;
  title?: string;
  brief?: string;
  profileId?: string;
  branch?: string;
  targetBranch?: string;
  sessionId?: string;
  worktreeId?: string;
  featureIds?: string[];
  dependsOn?: string[];
  overlappingWorkItemIds?: string[];
  createdAt?: string;
  updatedAt?: string;
  lastActivityAt?: string;
  baseBehindBy?: number;
  detail?: string;
  state: WorkItem["state"];
  wait?: WorkItemWait;
  baseSha?: string;
  tipSha?: string;
  targetSha?: string;
  candidateSha?: string;
  diffStat?: string;
  checks?: WorkItemCheck;
  landedAt?: string;
};

function makeWorkItem(overrides: WorkItemOverrides): WorkItem {
  const baseCommon = {
    id: overrides.id,
    projectId: overrides.projectId ?? "proj-1",
    number: overrides.number,
    title: overrides.title ?? `Task ${overrides.number}`,
    brief: overrides.brief ?? `Implement and verify task ${overrides.number}`,
    profileId: overrides.profileId ?? "default:codex",
    branch: overrides.branch ?? `ygg/t${overrides.number}`,
    targetBranch: overrides.targetBranch ?? "main",
    sessionId: overrides.sessionId ?? `sess-${overrides.number}`,
    ...(overrides.worktreeId !== undefined ? { worktreeId: overrides.worktreeId } : {}),
    featureIds: overrides.featureIds ?? [],
    dependsOn: overrides.dependsOn ?? [],
    overlappingWorkItemIds: overrides.overlappingWorkItemIds ?? [],
    createdAt: overrides.createdAt ?? BASE_TIME,
    updatedAt: overrides.updatedAt ?? BASE_TIME,
    ...(overrides.lastActivityAt !== undefined ? { lastActivityAt: overrides.lastActivityAt } : {}),
    ...(overrides.baseBehindBy !== undefined ? { baseBehindBy: overrides.baseBehindBy } : {}),
    ...(overrides.detail !== undefined ? { detail: overrides.detail } : {}),
  };

  const candidateSha = overrides.candidateSha ?? makeSha("a");
  const candidateCommon = {
    baseSha: overrides.baseSha ?? makeSha("1"),
    tipSha: overrides.tipSha ?? candidateSha,
    targetSha: overrides.targetSha ?? makeSha("2"),
    candidateSha,
    diffStat: overrides.diffStat ?? " src/a.ts | 2 +-\n 1 file changed",
    checks: overrides.checks ?? {
      outcome: "passed" as const,
      candidateSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: BASE_TIME,
    },
  };

  switch (overrides.state) {
    case "queued":
    case "working":
    case "interrupted":
    case "cancelled":
    case "discarded":
      return workItemSchema.parse({ ...baseCommon, state: overrides.state });
    case "failed":
      return workItemSchema.parse({
        ...baseCommon,
        state: "failed",
        detail: overrides.detail ?? "Build failed",
      });
    case "waiting":
      return workItemSchema.parse({
        ...baseCommon,
        state: "waiting",
        wait: overrides.wait ?? {
          reason: "approval",
          detail: "Approve command",
          owner: { kind: "user" },
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
        },
      });
    case "ready":
      return workItemSchema.parse({
        ...baseCommon,
        state: "ready",
        ...candidateCommon,
      });
    case "landing":
      return workItemSchema.parse({
        ...baseCommon,
        state: "landing",
        ...candidateCommon,
      });
    case "landed":
      return workItemSchema.parse({
        ...baseCommon,
        state: "landed",
        ...candidateCommon,
        landedAt: overrides.landedAt ?? BASE_TIME,
      });
  }
}

describe("M8 Task sidebar grouping and actions", () => {
  it("classifies all 10 WorkItem states and all waiting reasons into the 4 sidebar groups", () => {
    const items: WorkItem[] = [
      makeWorkItem({ id: "t-queued", number: 1, state: "queued" }),
      makeWorkItem({ id: "t-working", number: 2, state: "working" }),
      makeWorkItem({
        id: "t-wait-appr",
        number: 3,
        state: "waiting",
        wait: {
          reason: "approval",
          owner: { kind: "user" },
          detail: "Approve rm",
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
        },
      }),
      makeWorkItem({
        id: "t-wait-input",
        number: 4,
        state: "waiting",
        wait: {
          reason: "input",
          owner: { kind: "user" },
          detail: "Pick format",
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
        },
      }),
      makeWorkItem({
        id: "t-wait-dep-agent",
        number: 5,
        state: "waiting",
        wait: {
          reason: "dependency",
          owner: { kind: "work_item", workItemId: "t-working" },
          detail: "Waiting on #2",
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
        },
      }),
      makeWorkItem({
        id: "t-wait-dep-user",
        number: 6,
        state: "waiting",
        wait: {
          reason: "dependency",
          owner: { kind: "user" },
          detail: "Confirm prerequisite",
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
        },
      }),
      makeWorkItem({ id: "t-ready", number: 7, state: "ready" }),
      makeWorkItem({ id: "t-landing", number: 8, state: "landing" }),
      makeWorkItem({ id: "t-landed", number: 9, state: "landed" }),
      makeWorkItem({ id: "t-failed", number: 10, state: "failed" }),
      makeWorkItem({ id: "t-interrupted", number: 11, state: "interrupted" }),
      makeWorkItem({ id: "t-cancelled", number: 12, state: "cancelled" }),
      makeWorkItem({ id: "t-discarded", number: 13, state: "discarded" }),
    ];

    expect(classifyWorkItemGroup(items[0]!)).toBe("working"); // queued
    expect(classifyWorkItemGroup(items[1]!)).toBe("working"); // working
    expect(classifyWorkItemGroup(items[2]!)).toBe("needs_you"); // waiting:approval
    expect(classifyWorkItemGroup(items[3]!)).toBe("needs_you"); // waiting:input
    expect(classifyWorkItemGroup(items[4]!)).toBe("working"); // waiting:dependency(work_item)
    expect(classifyWorkItemGroup(items[5]!)).toBe("needs_you"); // waiting:dependency(user)
    expect(classifyWorkItemGroup(items[6]!)).toBe("ready"); // ready
    expect(classifyWorkItemGroup(items[7]!)).toBe("working"); // landing
    expect(classifyWorkItemGroup(items[8]!)).toBe("done"); // landed
    expect(classifyWorkItemGroup(items[9]!)).toBe("needs_you"); // failed
    expect(classifyWorkItemGroup(items[10]!)).toBe("needs_you"); // interrupted
    expect(classifyWorkItemGroup(items[11]!)).toBe("done"); // cancelled
    expect(classifyWorkItemGroup(items[12]!)).toBe("done"); // discarded

    const grouped = groupWorkItemsForSidebar(items);
    // Priority order in needsYou: approval (3) -> input (4) -> failed (10) -> interrupted (11) -> dep-user (6)
    expect(grouped.needsYou.map(item => item.id)).toEqual([
      "t-wait-appr",
      "t-wait-input",
      "t-failed",
      "t-interrupted",
      "t-wait-dep-user",
    ]);
    // Priority order in working: landing (8) -> working (2) -> queued (1) -> waiting-dep-agent (5)
    expect(grouped.working.map(item => item.id)).toEqual([
      "t-landing",
      "t-working",
      "t-queued",
      "t-wait-dep-agent",
    ]);
    expect(grouped.ready.map(item => item.id)).toEqual(["t-ready"]);
    // Done sorted newest number first
    expect(grouped.done.map(item => item.id)).toEqual(["t-discarded", "t-cancelled", "t-landed"]);
    expect(grouped.attentionCount).toBe(5);
    expect(grouped.activeCount).toBe(4);
    expect(grouped.readyCount).toBe(1);
  });

  it("derives exact WorkItem actions and filters duplicate approval/user events from worker timelines", () => {
    const candidateSha = makeSha("c");
    const readyUnavailBehind = makeWorkItem({
      id: "t-r",
      number: 2,
      state: "ready",
      candidateSha,
      checks: { outcome: "unavailable", candidateSha },
      baseBehindBy: 3,
    });
    const rActions = getWorkItemActions(readyUnavailBehind);
    expect(rActions.canLand).toBe(true);
    expect(rActions.landCandidateSha).toBe(candidateSha);
    expect(rActions.needsChecksUnavailableConfirm).toBe(true);
    expect(rActions.canRebaseRetest).toBe(true);
    expect(rActions.rebaseCandidateSha).toBe(candidateSha);
    expect(rActions.clearsCandidateOnMessage).toBe(true);
    expect(rActions.canDiscard).toBe(true);
    expect(rActions.canCancel).toBe(false);

    const landed = makeWorkItem({ id: "t-l", number: 3, state: "landed" });
    const lActions = getWorkItemActions(landed);
    expect(lActions.canLand).toBe(false);
    expect(lActions.canMessage).toBe(false);
    expect(lActions.canCancel).toBe(false);
    expect(lActions.canDiscard).toBe(false);

    const approvalCard = conversationEntrySchema.parse({
      id: "entry-card-1",
      projectId: "proj-1",
      seq: 10,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "sess-2",
        workItemId: "t-r",
        requestId: "req-dup",
        title: "Run rm -rf build",
        options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }],
        resolution: null,
      },
    }) as ConversationCardEntry;

    const events: AgentEvent[] = [
      { kind: "user_message", text: "dup follow-up" },
      { kind: "agent_message", text: "Starting edits", messageId: "m1", final: true },
      {
        kind: "approval_request",
        requestId: "req-dup",
        title: "Run rm -rf build",
        options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }],
      },
      { kind: "approval_resolved", requestId: "req-dup", optionId: "allow_once" },
      {
        kind: "approval_request",
        requestId: "req-other",
        title: "Other prompt",
        options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }],
      },
    ];

    const filtered = filterWorkerSessionEventsForTaskThread(events, [approvalCard]);
    expect(filtered.map(ev => ev.kind)).toEqual(["agent_message", "approval_request"]);
    expect((filtered[1] as Extract<AgentEvent, { kind: "approval_request" }>).requestId).toBe(
      "req-other",
    );
  });
});

describe("M8 WS frame + REST page revision merging", () => {
  const baseConversation: ProjectConversation = projectConversationSchema.parse({
    projectId: "proj-1",
    coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "idle" },
  });
  const baseSettings: ProjectSettings = projectSettingsSchema.parse({
    projectId: "proj-1",
    coordinatorProfileId: "default:claude",
    instructions: "Keep changes concise.",
    decisions: "Use pure state reducers.",
    maxConcurrentTasks: 2,
  });
  const makeMsgEntry = (id: string, seq: number, text: string): ConversationMessageEntry =>
    conversationEntrySchema.parse({
      id,
      projectId: "proj-1",
      seq,
      createdAt: BASE_TIME,
      kind: "message",
      message: {
        role: "user",
        text,
        anchors: [],
      },
    }) as ConversationMessageEntry;

  const entryText = (entry: ConversationEntry | undefined): string | undefined =>
    entry && entry.kind === "message" ? entry.message.text : undefined;

  it("buffers WS frames during sync, ignores <= snapshotRev, applies shared-rev transactions, and drops stale/duplicate frames", () => {
    let state = createInitialM8ProjectState("proj-1");
    state = beginM8Sync(state);
    state = applyM8Frame(state, { type: "m8_ready" });
    expect(state.syncing).toEqual({ conversation: true, settings: true, workItems: true });

    const e1 = makeMsgEntry("e1", 1, "oldest");
    const e2 = makeMsgEntry("e2", 2, "snapshot-latest");
    const e3OutOfOrder = makeMsgEntry("e3", 3, "buffered-new-msg");
    const e4SharedRev = makeMsgEntry("e4", 4, "buffered-shared-rev");
    const eStale = makeMsgEntry("e-stale", 5, "should-ignore");
    const t1Snap = makeWorkItem({ id: "t1", number: 1, state: "queued", title: "Snapshot T1" });
    const t1Tx = makeWorkItem({ id: "t1", number: 1, state: "working", title: "Live T1 rev 6" });
    const t1Stale = makeWorkItem({ id: "t1", number: 1, state: "queued", title: "Stale T1 rev 5" });
    const convBusy: ProjectConversation = {
      projectId: "proj-1",
      coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "running" },
    };

    // Frames arriving while syncing is true get buffered (including one <= rev 5, two sharing rev 6)
    state = applyM8Frame(state, { type: "m8_conversation_entry", revision: 5, entry: eStale });
    state = applyM8Frame(state, { type: "m8_conversation_entry", revision: 7, entry: e4SharedRev });
    state = applyM8Frame(state, { type: "m8_conversation_entry", revision: 6, entry: e3OutOfOrder });
    state = applyM8Frame(state, { type: "m8_work_item", revision: 6, workItem: t1Tx });
    state = applyM8Frame(state, { type: "m8_conversation", revision: 6, conversation: convBusy });
    state = applyM8Frame(state, {
      type: "m8_project_settings",
      revision: 8,
      settings: { ...baseSettings, instructions: "Live rev 8" },
    });
    expect(state.bufferedFrames).toHaveLength(6);

    // Conversation snapshot at revision 5 flushes buffered rev 6 & 7, drops <= 5, and sorts by seq
    state = applyConversationSnapshot(state, {
      conversation: baseConversation,
      entries: [e2],
      nextBeforeSeq: 2,
      revision: 5,
    });
    expect(state.syncing.conversation).toBe(false);
    expect(state.entries.map(e => e.id)).toEqual(["e2", "e3", "e4"]);
    expect(state.conversation?.coordinator?.status).toBe("running");

    // Duplicate and out-of-order stale frame on e3 (currently at rev 6) are ignored / idempotent
    state = applyM8Frame(state, {
      type: "m8_conversation_entry",
      revision: 6,
      entry: makeMsgEntry("e3", 3, "buffered-new-msg"),
    });
    state = applyM8Frame(state, {
      type: "m8_conversation_entry",
      revision: 5,
      entry: makeMsgEntry("e3", 3, "older-overwrite-must-lose"),
    });
    expect(state.entries).toHaveLength(3);
    expect(entryText(state.entries[1])).toBe("buffered-new-msg");

    // Same-revision transaction for a new entry ID also applies!
    const e5SameRev = makeMsgEntry("e5", 5, "second-in-rev-7-tx");
    state = applyM8Frame(state, { type: "m8_conversation_entry", revision: 7, entry: e5SameRev });
    expect(state.entries.map(e => e.id)).toEqual(["e2", "e3", "e4", "e5"]);

    // WorkItems snapshot at revision 5 flushes buffered t1 rev 6, then rejects rev 5
    state = applyWorkItemsSnapshot(state, { workItems: [t1Snap], revision: 5 });
    expect(state.workItems[0]?.state).toBe("working");
    state = applyM8Frame(state, { type: "m8_work_item", revision: 5, workItem: t1Stale });
    expect(state.workItems[0]?.title).toBe("Live T1 rev 6");

    // Settings snapshot at rev 4 flushes buffered settings rev 8
    state = applySettingsSnapshot(state, { settings: baseSettings, revision: 4 });
    expect(state.settings?.instructions).toBe("Live rev 8");

    // Older REST pagination adds e1 without clobbering e2 (snapshot rev 5) or e3 (WS rev 6)
    state = applyConversationOlderPage(state, {
      conversation: baseConversation,
      entries: [e1, makeMsgEntry("e3", 3, "stale-paginated-text")],
      nextBeforeSeq: null,
      revision: 5,
    });
    expect(state.entries.map(e => e.id)).toEqual(["e1", "e2", "e3", "e4", "e5"]);
    expect(entryText(state.entries[2])).toBe("buffered-new-msg");
    expect(state.nextBeforeSeq).toBeNull();

    // REST optimistic entry / workItem helpers never clobber newer live WS state
    state = applyRestConversationEntry(state, makeMsgEntry("e3", 3, "rest-must-not-clobber"));
    state = applyRestWorkItem(state, t1Snap);
    expect(entryText(state.entries[2])).toBe("buffered-new-msg");
    expect(state.workItems[0]?.state).toBe("working");

    // Detail refetch detector
    expect(
      shouldRefetchWorkItemDetail("t1", { type: "m8_work_item", revision: 7, workItem: t1Tx }),
    ).toBe(true);
    expect(
      shouldRefetchWorkItemDetail("t2", { type: "m8_work_item", revision: 7, workItem: t1Tx }),
    ).toBe(false);
    expect(
      shouldRefetchWorkItemDetail("t1", {
        type: "m8_conversation_entry",
        revision: 8,
        entry: conversationEntrySchema.parse({
          id: "c-route",
          projectId: "proj-1",
          seq: 6,
          createdAt: BASE_TIME,
          kind: "card",
          card: {
            kind: "task_routed",
            workItemId: "t2",
            taskNumber: 2,
            messageId: "m1",
            workItemMessageId: "wm1",
            delivery: "queued",
            previousWorkItemId: "t1",
          },
        }),
      }),
    ).toBe(true);

    // Hello reconnect helpers include/omit m8 flag cleanly
    const reconnectState: ReconnectState = {
      status: "Connected",
      attempt: 0,
      maxSeq: 42,
      nextDelayMs: null,
    };
    expect(createHelloMessage(reconnectState)).toEqual({ type: "hello", afterSeq: 42 });
    expect(createM8HelloMessage(reconnectState)).toEqual({
      type: "hello",
      afterSeq: 42,
      m8: true,
    });
  });
});

describe("M8 card actions and pending-approval 'yes' guard", () => {
  it("computes action availability across all 9 card kinds including candidate match and settled cards", async () => {
    const stub = createM8StubRuntime();
    const conv = await stub.m8.getConversation("records");
    const list = await stub.m8.listWorkItems("records");
    const byId = new Map(list.workItems.map(item => [item.id, item]));
    const cards = conv.entries.filter((entry): entry is ConversationCardEntry => entry.kind === "card");
    const kinds = new Set(cards.map(c => c.card.kind));
    expect(kinds).toEqual(
      new Set([
        "task_created",
        "task_routed",
        "task_ready",
        "task_failed",
        "task_stalled",
        "task_base_behind",
        "approval",
        "question",
        "task_landed",
      ]),
    );

    const byKind = (kind: ConversationCardEntry["card"]["kind"]) =>
      cards.find(entry => entry.card.kind === kind)!;

    // 1. task_ready matching ready candidate (#1) vs checks_unavailable (#13) vs mismatched SHA
    const readyCard1 = cards.find(
      c => c.card.kind === "task_ready" && c.card.workItemId === "task-1",
    )!;
    const readyActions1 = deriveCardActions(readyCard1, byId);
    expect(readyActions1.kind === "task_ready" && readyActions1.canLand).toBe(true);
    expect(readyActions1.kind === "task_ready" && readyActions1.needsChecksUnavailableConfirm).toBe(
      false,
    );
    expect(readyActions1.kind === "task_ready" && readyActions1.canRebaseRetest).toBe(true);
    expect(readyActions1.isSettled).toBe(false);

    const readyCard13 = cards.find(
      c => c.card.kind === "task_ready" && c.card.workItemId === "task-13",
    )!;
    const readyActions13 = deriveCardActions(readyCard13, byId);
    expect(readyActions13.kind === "task_ready" && readyActions13.canLand).toBe(true);
    expect(
      readyActions13.kind === "task_ready" && readyActions13.needsChecksUnavailableConfirm,
    ).toBe(true);

    // Superseded candidate SHA renders task_ready inert
    const readyInner1 = readyCard1.card as Extract<ConversationCardEntry["card"], { kind: "task_ready" }>;
    const staleSha = makeSha("0");
    const supersededReadyCard: ConversationCardEntry = {
      ...readyCard1,
      id: "stale-ready",
      card: {
        ...readyInner1,
        candidate: {
          ...readyInner1.candidate,
          candidateSha: staleSha,
          checks: {
            ...readyInner1.candidate.checks,
            candidateSha: staleSha,
          },
        },
      },
    };
    const supersededActions = deriveCardActions(supersededReadyCard, byId);
    expect(supersededActions.isSettled).toBe(true);
    expect(supersededActions.kind === "task_ready" && supersededActions.canLand).toBe(false);

    // 2. task_routed active only when queued and alternatives exist
    const routedActions = deriveCardActions(byKind("task_routed"), byId);
    expect(routedActions.kind === "task_routed" && routedActions.canReassign).toBe(true);

    // 3. approval: allowTextReply is strictly false, settled once resolved
    const apprEntry = byKind("approval");
    const apprActive = deriveCardActions(apprEntry, byId);
    expect(apprActive.kind === "approval" && apprActive.canResolve).toBe(true);
    expect(apprActive.kind === "approval" && apprActive.allowTextReply).toBe(false);
    const settledAppr: ConversationCardEntry = {
      ...apprEntry,
      card: {
        ...(apprEntry.card as Extract<ConversationCardEntry["card"], { kind: "approval" }>),
        resolution: { optionId: "allow_once", resolvedAt: BASE_TIME },
      },
    };
    const apprSettled = deriveCardActions(settledAppr, byId);
    expect(apprSettled.isSettled).toBe(true);
    expect(apprSettled.kind === "approval" && apprSettled.canResolve).toBe(false);

    // 4. question: settled once answered
    const qEntry = byKind("question");
    const qActive = deriveCardActions(qEntry, byId);
    expect(qActive.kind === "question" && qActive.canAnswer).toBe(true);
    const qSettled = deriveCardActions(
      {
        ...qEntry,
        card: {
          ...(qEntry.card as Extract<ConversationCardEntry["card"], { kind: "question" }>),
          resolution: { status: "answered", messageId: "msg-ans-1", resolvedAt: BASE_TIME },
        },
      },
      byId,
    );
    expect(qSettled.isSettled).toBe(true);
    expect(qSettled.kind === "question" && qSettled.canAnswer).toBe(false);

    // 5. task_failed, task_stalled, task_base_behind, task_created, task_landed
    const failedActions = deriveCardActions(byKind("task_failed"), byId);
    expect(failedActions.kind === "task_failed" && failedActions.canDiscard).toBe(true);
    const stalledActions = deriveCardActions(byKind("task_stalled"), byId);
    expect(stalledActions.kind === "task_stalled" && stalledActions.canCancel).toBe(true);
    const clearedStalled = deriveCardActions(
      {
        ...byKind("task_stalled"),
        card: {
          ...(byKind("task_stalled").card as Extract<
            ConversationCardEntry["card"],
            { kind: "task_stalled" }
          >),
          clearedAt: BASE_TIME,
        },
      },
      byId,
    );
    expect(clearedStalled.isSettled).toBe(true);
    expect(clearedStalled.kind === "task_stalled" && clearedStalled.canCancel).toBe(false);
    const behindActions = deriveCardActions(byKind("task_base_behind"), byId);
    expect(behindActions.kind === "task_base_behind" && behindActions.canRebaseRetest).toBe(true);
    const createdActions = deriveCardActions(byKind("task_created"), byId);
    expect(createdActions.kind === "task_created" && createdActions.canInspect).toBe(true);
    const landedActions = deriveCardActions(byKind("task_landed"), byId);
    expect(landedActions.isSettled).toBe(true);
  });

  it("points typed 'yes' to pending approval cards instead of acting as approval resolution", async () => {
    const stub = createM8StubRuntime();
    const conv = await stub.m8.getConversation("records");
    const pendingIds = getPendingApprovalCardIds(conv.entries);
    expect(pendingIds.length).toBeGreaterThan(0);

    for (const phrase of ["yes", "Yes.", "ok!", "approve", "allow", "是", "好的", "同意"]) {
      expect(isAffirmativeApprovalText(phrase)).toBe(true);
      const decision = evaluateComposerSubmission(phrase, conv.entries);
      expect(decision).toEqual({
        action: "point_to_approval",
        pendingApprovalCardIds: pendingIds,
      });
    }

    // Normal instruction or question answer text still sends cleanly
    expect(evaluateComposerSubmission("Please also add a CSV footer test", conv.entries)).toEqual({
      action: "send",
    });

    // When sent directly, the persisted user message carries pendingApprovalCardIds without resolving approvals
    const sentYes = await stub.m8.sendConversationMessage("records", { text: "yes" });
    expect(sentYes.message.role).toBe("user");
    if (sentYes.message.role === "user") {
      expect(sentYes.message.pendingApprovalCardIds).toEqual(pendingIds);
    }

    // Approval itself remains unresolved until an option button is clicked
    const stillConv = await stub.m8.getConversation("records");
    expect(getPendingApprovalCardIds(stillConv.entries)).toEqual(pendingIds);

    // Once resolved via option button, "yes" sends normally
    const pendingEntry = stillConv.entries.find(
      (e): e is ConversationCardEntry =>
        e.kind === "card" && e.card.kind === "approval" && e.card.resolution === null,
    )!;
    const optionId = (
      pendingEntry.card as Extract<ConversationCardEntry["card"], { kind: "approval" }>
    ).options[0]!.optionId;
    await stub.m8.resolveApprovalCard("records", pendingEntry.id, { optionId });
    const afterResolve = await stub.m8.getConversation("records");
    expect(getPendingApprovalCardIds(afterResolve.entries)).toEqual([]);
    expect(evaluateComposerSubmission("yes", afterResolve.entries)).toEqual({ action: "send" });
  });
});

describe("M8 structured Board anchors and 1280x800 / 1440x900 layout stability", () => {
  it("carries structured Board feature/sample + boardRev chips into sent conversation messages", async () => {
    const scene = loadBoardGoldenScene("twelve");
    let capturedPrompt: string | null = null;
    let capturedAnchor: BoardAnchorSelection | undefined;

    const firstFeature = scene.rail.features[0]!;
    const firstSample = firstFeature.samples.items[0]!;

    const result = await dispatchBoardIntent(
      {
        code: "ask_agent",
        enabled: true,
        disabledReason: null,
        params: {
          anchor: {
            featureId: firstFeature.featureId,
            sampleId: firstSample.id,
          },
        },
      },
      {
        projectId: "records",
        scene,
        lastSeq: 1,
        api: {
          runBoardTests: async () => ({ status: "started", runId: "run-1" }),
          markBoardSeen: async () => {},
          draftBoard: async () => ({ sessionId: "draft-1" }),
          rearrangeBoardGraph: async () => ({ status: "ok", boardRev: 4 }),
          moveBoardFeature: async () => ({ status: "ok", boardRev: 4 }),
        },
        navigate: () => {},
        zoomOut: () => {},
        setLens: () => {},
        setView: () => {},
        confirmGraphRearrange: () => true,
        openDraftDialog: () => {},
        onDraftStarted: () => {},
        openMoveDialog: () => {},
        onAskAgent: (promptText, anchor) => {
          capturedPrompt = promptText;
          capturedAnchor = anchor;
        },
        refetchScene: async () => {},
        onConflict: () => {},
        onError: () => {},
      },
    );

    expect(result.ok).toBe(true);
    expect(capturedPrompt).toBeTruthy();
    expect(capturedAnchor).toBeDefined();
    expect(capturedAnchor?.featureId).toBe(firstFeature.featureId);
    expect(capturedAnchor?.sampleId).toBe(firstSample.id);
    expect(capturedAnchor?.boardRev).toBeGreaterThanOrEqual(0);

    // Deduplicate same feature/sample and build protocol anchors without flattening text
    const chip2 = createAnchorChipFromBoard({ featureId: firstFeature.featureId }, scene);
    let chips = addComposerAnchor([], capturedAnchor!);
    chips = addComposerAnchor(chips, capturedAnchor!);
    chips = addComposerAnchor(chips, chip2);
    expect(chips).toHaveLength(2);

    const payload = buildConversationMessagePayload("Inspect why this check failed", chips);
    expect(payload.text).toBe("Inspect why this check failed");
    expect(payload.anchors).toEqual(toProtocolBoardAnchors(chips));
    expect(payload.anchors).toHaveLength(2);
    expect(payload.anchors?.[0]?.featureId).toBe(firstFeature.featureId);
    expect(payload.anchors?.[0]?.sampleId).toBe(firstSample.id);

    const stub = createM8StubRuntime();
    const sent = await stub.m8.sendConversationMessage("records", payload);
    expect(sent.message.role).toBe("user");
    if (sent.message.role === "user") {
      expect(sent.message.anchors).toEqual(payload.anchors!);
    }

    const removed = removeComposerAnchor(chips, {
      featureId: firstFeature.featureId,
      sampleId: firstSample.id,
    });
    expect(removed).toHaveLength(1);
    expect(removed[0]?.sampleId).toBeUndefined();

    // Historical anchor resolution across matching rev vs changed rev / deleted feature
    const currentResolved = resolveHistoricalAnchor(payload.anchors![0]!, scene);
    expect(currentResolved.navigable).toBe(true);
    expect(currentResolved.stale).toBe(false);
    const staleRevResolved = resolveHistoricalAnchor(
      { featureId: firstFeature.featureId, boardRev: currentResolved.boardRev + 99 },
      scene,
    );
    expect(staleRevResolved.stale).toBe(true);
    expect(staleRevResolved.navigable).toBe(true);
    const missingFeatureResolved = resolveHistoricalAnchor(
      { featureId: "deleted-feature", boardRev: 1 },
      scene,
    );
    expect(missingFeatureResolved.stale).toBe(true);
    expect(missingFeatureResolved.navigable).toBe(false);
  });

  it("keeps Board Tree and Graph geometry identical with the right panel open/closed and fits 1280x800 and 1440x900 with zero overflow", () => {
    const board1280Closed = computeShellLayout(1280, "board", false);
    const board1280Open = computeShellLayout(1280, "board", true);
    expect(board1280Closed.sidebarMode).toBe("rail");
    expect(board1280Closed.rightPanelDocked).toBe(true);
    expect(board1280Closed.rightPanelWidthPx).toBe(BOARD_RAIL_WIDTH_PX);
    expect(board1280Closed.fitsWithoutHorizontalScroll).toBe(true);
    expect(board1280Open).toEqual(board1280Closed);

    const board1440Closed = computeShellLayout(1440, "board", false);
    const board1440Open = computeShellLayout(1440, "board", true);
    expect(board1440Closed.sidebarMode).toBe("expanded");
    expect(board1440Closed.sidebarWidthPx).toBe(220);
    expect(board1440Closed.fitsWithoutHorizontalScroll).toBe(true);
    expect(board1440Open).toEqual(board1440Closed);

    const chat1280Closed = computeShellLayout(1280, "chat", false);
    const chat1280Open = computeShellLayout(1280, "chat", true);
    expect(chat1280Closed.sidebarMode).toBe("expanded");
    expect(chat1280Closed.rightPanelVisible).toBe(false);
    expect(chat1280Closed.middleWidthPx).toBe(1060);
    expect(chat1280Closed.fitsWithoutHorizontalScroll).toBe(true);
    expect(chat1280Open.rightPanelVisible).toBe(true);
    expect(chat1280Open.rightPanelWidthPx).toBe(340);
    expect(chat1280Open.middleWidthPx).toBe(720);
    expect(chat1280Open.sidebarWidthPx + chat1280Open.middleWidthPx + chat1280Open.rightPanelWidthPx).toBe(1280);
    expect(chat1280Open.fitsWithoutHorizontalScroll).toBe(true);

    for (const fixtureName of ["twelve", "relations", "tree", "dense"]) {
      const scene = loadBoardGoldenScene(fixtureName);
      for (const width of [1280, 1440]) {
        const closed = computeShellLayout(width, "board", false);
        const open = computeShellLayout(width, "board", true);

        const treeClosed = layoutBoardScene(scene, closed.boardContainerWidthPx, "L0", "all", {
          mapClientWidthPx: closed.boardMapWidthPx,
        });
        const treeOpen = layoutBoardScene(scene, open.boardContainerWidthPx, "L0", "all", {
          mapClientWidthPx: open.boardMapWidthPx,
        });
        expect(treeOpen.trunkNode.pxRect).toEqual(treeClosed.trunkNode.pxRect);
        expect(treeOpen.branches.map(b => b.pxRect)).toEqual(treeClosed.branches.map(b => b.pxRect));
        expect(treeOpen.features.map(f => f.pxRect)).toEqual(treeClosed.features.map(f => f.pxRect));
        expect(treeOpen.features.flatMap(f => f.samples.map(s => s.pxPoint))).toEqual(
          treeClosed.features.flatMap(f => f.samples.map(s => s.pxPoint)),
        );

        const graphClosed = layoutBoardGraph(scene.graph, closed.boardMapWidthPx);
        const graphOpen = layoutBoardGraph(scene.graph, open.boardMapWidthPx);
        expect(graphOpen.nodes.map(n => n.pxRect)).toEqual(graphClosed.nodes.map(n => n.pxRect));
        expect(graphOpen.edges.map(e => e.path)).toEqual(graphClosed.edges.map(e => e.path));
      }
    }
  });
});

describe("M8 coordinator picker, stub runtime workflows, REST client, and protocol golden fixture", () => {
  it("disables unavailable or non-MCP coordinator profiles with clear reasons", () => {
    const profiles: Profile[] = [
      {
        id: "p-claude",
        name: "Claude Lead",
        agentId: "claude-acp",
        env: [],
      },
      {
        id: "p-nomcp",
        name: "No MCP CLI",
        agentId: "plain-cli",
        env: [],
      },
      {
        id: "p-missing",
        name: "Offline Agent",
        agentId: "offline",
        env: [],
      },
    ];
    const agents: CoordinatorAgentInfo[] = [
      { id: "claude-acp", name: "Claude", command: "claude", available: true, mcpSupported: true },
      { id: "plain-cli", name: "Plain", command: "plain", available: true, mcpSupported: false },
      {
        id: "offline",
        name: "Offline",
        command: "offline",
        available: false,
        reason: "Binary not installed",
        mcpSupported: true,
      },
    ];

    const choices = deriveCoordinatorProfileChoices(profiles, agents);
    expect(choices[0]?.compatible).toBe(true);
    expect(choices[1]?.compatible).toBe(false);
    expect(choices[1]?.incompatibleReason).toContain("MCP");
    expect(choices[2]?.compatible).toBe(false);
    expect(choices[2]?.incompatibleReason).toBe("Binary not installed");
  });

  it("supports empty-repo coordinator selection, provider switch confirmation, Land confirmations, Rebase, and Reassign in m8-stub", async () => {
    expect(parseDemoConfig("?demo=m8&project=empty-repo&task=task-1&view=board")).toEqual({
      mode: "m8",
      projectId: "empty-repo",
      taskId: "task-1",
      view: "board",
    });
    expect(parseDemoConfig("")).toBeNull();

    const stub = createM8StubRuntime();
    const emptyConv = await stub.m8.getConversation("empty-repo");
    expect(emptyConv.conversation.coordinator).toBeNull();

    // Selecting coordinator on empty-repo succeeds immediately
    const initialSelect = await stub.m8.selectCoordinator("empty-repo", {
      profileId: "default:claude",
    });
    expect(initialSelect.status).toBe("ok");

    // Switching coordinator on records triggers 409 confirmation first, then succeeds with token
    const switchNeedsConfirm = await stub.m8.selectCoordinator("records", {
      profileId: "default:codex",
    });
    expect(switchNeedsConfirm.status).toBe("confirmation_required");
    if (switchNeedsConfirm.status === "confirmation_required") {
      const confirmed = await stub.m8.selectCoordinator("records", {
        profileId: "default:codex",
        providerChangeConfirmation: switchNeedsConfirm.confirmation.confirmationToken,
      });
      expect(confirmed.status).toBe("ok");
      if (confirmed.status === "ok") {
        expect(confirmed.data.conversation.coordinator?.profileId).toBe("default:codex");
      }
    }

    // Reassign task-routed entry -> #1
    const convRecords = await stub.m8.getConversation("records");
    const routeCard = convRecords.entries.find(
      (e): e is ConversationCardEntry => e.kind === "card" && e.card.kind === "task_routed",
    )!;
    const reassigned = await stub.m8.reassignWorkItem("records", "task-2", {
      routeCardId: routeCard.id,
      targetWorkItemId: "task-1",
    });
    expect(reassigned.card.workItemId).toBe("task-1");

    // Rebase & retest on task-1 clears baseBehindBy
    const t1Detail = await stub.m8.getWorkItemDetail("records", "task-1");
    expect(t1Detail.workItem.state).toBe("ready");
    if (t1Detail.workItem.state === "ready") {
      const rebased = await stub.m8.rebaseRetestWorkItem("records", "task-1", {
        candidateSha: t1Detail.workItem.candidateSha,
      });
      expect(rebased.status).toBe("accepted");
    }

    // Land task-13 (checks: unavailable) -> requires explicit confirmation, stale SHA returns candidate_changed
    const t13Detail = await stub.m8.getWorkItemDetail("records", "task-13");
    expect(t13Detail.workItem.state).toBe("ready");
    if (t13Detail.workItem.state === "ready") {
      const stale = await stub.m8.landWorkItem("records", "task-13", {
        candidateSha: makeSha("9"),
      });
      expect(stale.status).toBe("candidate_changed");

      const needsChecksConfirm = await stub.m8.landWorkItem("records", "task-13", {
        candidateSha: t13Detail.workItem.candidateSha,
      });
      expect(needsChecksConfirm.status).toBe("confirmation_required");

      const landedRes = await stub.m8.landWorkItem("records", "task-13", {
        candidateSha: t13Detail.workItem.candidateSha,
        confirmChecksUnavailable: true,
      });
      expect(landedRes.status).toBe("accepted");
      if (landedRes.status === "accepted") {
        expect(landedRes.workItem.state).toBe("landed");
      }
    }
  });

  it("serializes M8 REST requests and parses structured 409 responses in createHttpM8Client", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const originalFetch = globalThis.fetch;

    try {
      const client = createHttpM8Client("secret-token");

      globalThis.fetch = (async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ url, method, body });
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer secret-token");

        if (url.endsWith("/coordinator")) {
          return new Response(
            JSON.stringify({
              error: "Switch coordinator?",
              code: "provider_change_confirmation_required",
              confirmationToken: "tok-switch",
              fromProfileId: "p1",
              toProfileId: "p2",
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.endsWith("/land")) {
          return new Response(
            JSON.stringify({
              error: "Checks unavailable",
              code: "checks_unavailable_confirmation_required",
              candidateSha: makeSha("a"),
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response(
          JSON.stringify({
            error: "Candidate changed",
            code: "candidate_changed",
            candidateSha: makeSha("b"),
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const switchRes = await client.selectCoordinator("proj-1", { profileId: "p2" });
      expect(switchRes.status).toBe("confirmation_required");

      const landRes = await client.landWorkItem("proj-1", "task-1", { candidateSha: makeSha("a") });
      expect(landRes.status).toBe("confirmation_required");

      const rebaseRes = await client.rebaseRetestWorkItem("proj-1", "task-1", {
        candidateSha: makeSha("a"),
      });
      expect(rebaseRes.status).toBe("candidate_changed");

      expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
        "PUT /api/projects/proj-1/conversation/coordinator",
        "POST /api/projects/proj-1/tasks/task-1/land",
        "POST /api/projects/proj-1/tasks/task-1/rebase-retest",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("folds packages/protocol/fixtures/m8/project.json through M8 state helpers without errors", () => {
    const raw = JSON.parse(
      readFileSync(resolve(REPO_ROOT, "packages/protocol/fixtures/m8/project.json"), "utf8"),
    ) as {
      conversation: unknown;
      entries: unknown[];
      settings: unknown;
      workItems: unknown[];
    };

    const conversation = projectConversationSchema.parse(raw.conversation);
    const settings = projectSettingsSchema.parse(raw.settings);
    const entries: ConversationEntry[] = raw.entries.map(e => conversationEntrySchema.parse(e));
    const workItems: WorkItem[] = raw.workItems.map(w => workItemSchema.parse(w));

    let state = createInitialM8ProjectState(conversation.projectId);
    state = applyConversationSnapshot(state, {
      conversation,
      entries,
      nextBeforeSeq: null,
      revision: 1,
    });
    state = applySettingsSnapshot(state, { settings, revision: 1 });
    state = applyWorkItemsSnapshot(state, { workItems, revision: 1 });

    const groups = groupWorkItemsForSidebar(state.workItems);
    expect(groups.needsYou.length + groups.working.length + groups.ready.length + groups.done.length).toBe(
      workItems.length,
    );

    const byId = new Map(state.workItems.map(item => [item.id, item]));
    for (const entry of state.entries) {
      if (entry.kind === "card") {
        expect(() => deriveCardActions(entry, byId)).not.toThrow();
      }
    }
  });
});
