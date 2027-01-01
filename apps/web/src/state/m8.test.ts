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
  type WorkItemHostCheck,
  type WorkItemWait,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";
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
  applyComposerSubmitResult,
  buildClosedTaskOfferFromError,
  deriveCardActions,
  deriveCardSupersedingMaps,
  evaluateComposerSubmission,
  executeComposerSubmit,
  extractExplicitTaskNumber,
  formatConflictMarkersFailure,
  getActiveConflictMarkersFailure,
  getLatestBaseBehindCardIdByWorkItem,
  getLatestOutcomeCardIdByWorkItem,
  getLatestReadyCardIdByWorkItem,
  getPendingApprovalCardIds,
  isAffirmativeApprovalText,
  isConflictMarkersCard,
  isLandRefusedCard,
  keepEditingClosedTaskOffer,
  MAX_VISIBLE_CONFLICT_MARKER_FILES,
  resolveReassignTargetId,
  type ComposerDraftState,
} from "./m8-cards.js";
import {
  applyProjectSettingsSaveResult,
  buildProjectSettingsPatch,
  createProjectSettingsFormState,
  DEFAULT_AUTO_FALSIFY,
  executeProjectSettingsSave,
  resolveAutoFalsify,
  resolveWorkerAutonomy,
} from "./m8-settings.js";
import {
  buildFalsificationViewModel,
  buildReviewVerdictViewModel,
  canRunHostCheckForWorkItem,
  createHostCheckConfirmation,
  executeHostCheckConfirmation,
  executeLandAttempt,
  executeLandConfirmation,
  extractChangedFilesFromDiff,
  extractChangedFilesFromDiffStat,
  extractChangedTestFiles,
  findWorkItemIdsNeedingFalsificationDiff,
  formatCheckCounts,
  formatFalsificationCounts,
  formatReworkCount,
  formatSetupDuration,
  getActiveDiffFlags,
  getCheckFailureKind,
  getCheckOutcomeLabel,
  getCheckSetup,
  getHostCheckDetail,
  getInitialLandConfirmation,
  getLandConfirmationFromResponse,
  getSetupOutcomeLabel,
  getWorkItemDiffFlags,
  hasPassedHostCheck,
  isTestFilePath,
  resolveFailedCheckEvidence,
  resolveVisibleHostCheckConfirmation,
  resolveVisibleLandConfirmation,
  type LandConfirmOptions,
  type LandTaskFn,
} from "./m8-checks.js";
import {
  deriveCoordinatorProfileChoices,
  resolveCoordinatorSuccessNotice,
  type CoordinatorAgentInfo,
} from "./m8-coordinator.js";
import { computeShellLayout } from "./m8-layout.js";
import {
  abortM8Sync,
  applyConversationOlderPage,
  applyConversationRefresh,
  applyConversationSnapshot,
  applyM8Frame,
  applyRestConversationEntry,
  applyRestWorkItem,
  applySettingsSnapshot,
  applyWorkItemsSnapshot,
  beginM8Sync,
  createInitialM8ProjectState,
  createInitialTaskDetailState,
  executeM8ProjectSync,
  executeTaskDetailLoad,
  makeTaskDetailKey,
  selectTaskDetail,
  shouldRefetchWorkItemDetail,
  type M8ProjectSyncSnapshots,
  type TaskDetailState,
} from "./m8-store.js";
import { setUiLocale } from "../i18n/strings.js";
import {
  classifyWorkItemGroup,
  filterWorkerSessionEventsForTaskThread,
  formatBlockedDependencyDetail,
  formatBlockedDependencySublabel,
  formatWorkItemEffectiveModeTitle,
  getWorkItemActions,
  getWorkItemDependencyBlocker,
  getWorkItemEffectiveMode,
  getWorkItemHeaderBase,
  getWorkItemStatusMeta,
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
  diffFlags?: {
    testsChanged: boolean;
    testEntryPointsChanged: boolean;
    dependencyFilesChanged: boolean;
  };
  checks?: WorkItemCheck;
  hostCheck?: WorkItemHostCheck;
  falsification?: WorkItem["falsification"];
  hostCheckRunning?: true;
  effectiveMode?: { id: string; name: string };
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
    ...(overrides.effectiveMode !== undefined ? { effectiveMode: overrides.effectiveMode } : {}),
    ...(overrides.hostCheckRunning ? { hostCheckRunning: true as const } : {}),
  };

  const candidateSha = overrides.candidateSha ?? makeSha("a");
  const candidateCommon = {
    baseSha: overrides.baseSha ?? makeSha("1"),
    tipSha: overrides.tipSha ?? candidateSha,
    targetSha: overrides.targetSha ?? makeSha("2"),
    candidateSha,
    diffStat: overrides.diffStat ?? " src/a.ts | 2 +-\n 1 file changed",
    ...(overrides.diffFlags !== undefined ? { diffFlags: overrides.diffFlags } : {}),
    ...(overrides.hostCheck !== undefined ? { hostCheck: overrides.hostCheck } : {}),
    ...(overrides.falsification !== undefined ? { falsification: overrides.falsification } : {}),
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
    case "reviewing":
      return workItemSchema.parse({
        ...baseCommon,
        state: overrides.state,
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

    expect(classifyWorkItemGroup(items[0]!)).toBe("up_next"); // queued
    expect(classifyWorkItemGroup(items[1]!)).toBe("working"); // working
    expect(classifyWorkItemGroup(items[2]!)).toBe("needs_you"); // waiting:approval
    expect(classifyWorkItemGroup(items[3]!)).toBe("needs_you"); // waiting:input
    expect(classifyWorkItemGroup(items[4]!)).toBe("up_next"); // waiting:dependency(work_item)
    expect(classifyWorkItemGroup(items[5]!)).toBe("needs_you"); // waiting:dependency(user)
    expect(classifyWorkItemGroup(items[6]!)).toBe("ready"); // ready
    expect(classifyWorkItemGroup(items[7]!)).toBe("working"); // landing
    expect(classifyWorkItemGroup(items[8]!)).toBe("done"); // landed
    expect(classifyWorkItemGroup(items[9]!)).toBe("needs_you"); // failed
    expect(classifyWorkItemGroup(items[10]!)).toBe("needs_you"); // interrupted
    expect(classifyWorkItemGroup(items[11]!)).toBe("closed"); // cancelled
    expect(classifyWorkItemGroup(items[12]!)).toBe("closed"); // discarded

    const grouped = groupWorkItemsForSidebar(items);
    // Priority order in needsYou: approval (3) -> input (4) -> failed (10) -> interrupted (11) -> dep-user (6)
    expect(grouped.needsYou.map(item => item.id)).toEqual([
      "t-wait-appr",
      "t-wait-input",
      "t-failed",
      "t-interrupted",
      "t-wait-dep-user",
    ]);
    // Priority order in working: landing (8) -> working (2)
    expect(grouped.working.map(item => item.id)).toEqual([
      "t-landing",
      "t-working",
    ]);
    // Priority order in upNext: queued (1) -> waiting-dep-agent (5)
    expect(grouped.upNext.map(item => item.id)).toEqual([
      "t-queued",
      "t-wait-dep-agent",
    ]);
    expect(grouped.ready.map(item => item.id)).toEqual(["t-ready"]);
    // Done holds merged Tasks only (excludes cancelled and discarded)
    expect(grouped.done.map(item => item.id)).toEqual(["t-landed"]);
    // Closed holds cancelled and discarded Tasks, sorted newest number first
    expect(grouped.closed.map(item => item.id)).toEqual(["t-discarded", "t-cancelled"]);
    expect(grouped.attentionCount).toBe(5);
    expect(grouped.activeCount).toBe(2);
    expect(grouped.upNextCount).toBe(2);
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

  it("derives the Task panel header base from candidate targetSha when a candidate exists and dispatch baseSha otherwise", async () => {
    const dispatchSha = "55f6ec0111111111111111111111111111111111";
    const candidateTargetSha = "89ab123222222222222222222222222222222222";
    const rebasedTargetSha = "def4567333333333333333333333333333333333";
    const candidateSha = "c0ffee1444444444444444444444444444444444";

    const queuedNoBase = makeWorkItem({ id: "t-q", number: 1, state: "queued" });
    expect(getWorkItemHeaderBase(queuedNoBase)).toBeNull();

    const workingWithBase = workItemSchema.parse({
      ...makeWorkItem({ id: "t-w", number: 2, state: "working" }),
      baseSha: dispatchSha,
    });
    const workingBase = getWorkItemHeaderBase(workingWithBase);
    expect(workingBase).toEqual({
      kind: "dispatch",
      sha: dispatchSha,
      shortSha: "55f6ec0",
      label: "Dispatch base",
    });

    const readyTask = makeWorkItem({
      id: "t-ready",
      number: 3,
      state: "ready",
      baseSha: dispatchSha,
      targetSha: candidateTargetSha,
      candidateSha,
    });
    const readyBase = getWorkItemHeaderBase(readyTask);
    expect(readyBase).toEqual({
      kind: "candidate",
      sha: candidateTargetSha,
      shortSha: "89ab123",
      label: "Candidate base",
    });
    expect(readyBase?.label).not.toBe(workingBase?.label);

    const rebasedTask = makeWorkItem({
      id: "t-ready",
      number: 3,
      state: "ready",
      baseSha: dispatchSha,
      targetSha: rebasedTargetSha,
      candidateSha: "f00ba45555555555555555555555555555555555",
    });
    expect(getWorkItemHeaderBase(rebasedTask)).toEqual({
      kind: "candidate",
      sha: rebasedTargetSha,
      shortSha: "def4567",
      label: "Candidate base",
    });

    const failedWithCandidate = workItemSchema.parse({
      ...makeWorkItem({ id: "t-fail-cand", number: 4, state: "failed" }),
      baseSha: dispatchSha,
      targetSha: candidateTargetSha,
      candidateSha,
    });
    expect(getWorkItemHeaderBase(failedWithCandidate)).toEqual({
      kind: "candidate",
      sha: candidateTargetSha,
      shortSha: "89ab123",
      label: "Candidate base",
    });

    const failedWithoutCandidate = workItemSchema.parse({
      ...makeWorkItem({ id: "t-fail-nocand", number: 5, state: "failed" }),
      baseSha: dispatchSha,
    });
    expect(getWorkItemHeaderBase(failedWithoutCandidate)).toEqual({
      kind: "dispatch",
      sha: dispatchSha,
      shortSha: "55f6ec0",
      label: "Dispatch base",
    });

    // Edge case: candidateSha present without targetSha falls back safely to dispatch base
    const partialCandidate = workItemSchema.parse({
      ...makeWorkItem({ id: "t-fail-notarget", number: 6, state: "failed" }),
      baseSha: dispatchSha,
      candidateSha,
    });
    expect(getWorkItemHeaderBase(partialCandidate)).toEqual({
      kind: "dispatch",
      sha: dispatchSha,
      shortSha: "55f6ec0",
      label: "Dispatch base",
    });

    // Rebase & retest in the demo stub updates targetSha while keeping baseSha unchanged
    const stub = createM8StubRuntime();
    const beforeRebase = (await stub.m8.getWorkItemDetail("records", "task-1")).workItem;
    expect(getWorkItemHeaderBase(beforeRebase)).toEqual({
      kind: "candidate",
      sha: "c".repeat(40),
      shortSha: "ccccccc",
      label: "Candidate base",
    });
    expect(beforeRebase.state).toBe("ready");
    if (beforeRebase.state === "ready") {
      const rebased = await stub.m8.rebaseRetestWorkItem("records", "task-1", {
        candidateSha: beforeRebase.candidateSha,
      });
      expect(rebased.status).toBe("accepted");
      if (rebased.status === "accepted") {
        expect(rebased.workItem.baseSha).toBe("a".repeat(40));
        expect(getWorkItemHeaderBase(rebased.workItem)).toEqual({
          kind: "candidate",
          sha: "e".repeat(40),
          shortSha: "eeeeeee",
          label: "Candidate base",
        });
      }
    }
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
      hasConnected: true,
      shouldRetry: true,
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
    const pendingEntries = stillConv.entries.filter(
      (e): e is ConversationCardEntry =>
        e.kind === "card" && e.card.kind === "approval" && e.card.resolution === null,
    );
    expect(pendingEntries.length).toBeGreaterThanOrEqual(2);
    for (const pendingEntry of pendingEntries) {
      const optionId = (
        pendingEntry.card as Extract<ConversationCardEntry["card"], { kind: "approval" }>
      ).options[0]!.optionId;
      await stub.m8.resolveApprovalCard("records", pendingEntry.id, { optionId });
    }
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
          draftBoard: async () => ({ status: "started", sessionId: "draft-1" }),
          rearrangeBoardGraph: async () => ({ status: "ok", boardRev: 4 }),
          moveBoardFeature: async () => ({ status: "ok", boardRev: 4 }),
        },
        navigate: () => {},
        zoomOut: () => {},
        setLens: () => {},
        setView: () => {},
        confirmGraphRearrange: () => true,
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
    expect(
      groups.needsYou.length +
        groups.working.length +
        groups.upNext.length +
        groups.ready.length +
        groups.done.length +
        groups.closed.length,
    ).toBe(workItems.length);

    const byId = new Map(state.workItems.map(item => [item.id, item]));
    for (const entry of state.entries) {
      if (entry.kind === "card") {
        expect(() => deriveCardActions(entry, byId)).not.toThrow();
      }
    }
  });
});

describe("M8 partial checks, diff flags, failure kinds, and Land confirmation flow (12.3)", () => {
  it("distinguishes partial checks from passed checks, formats counts, and extracts active diff flags and failure kinds", () => {
    const sha = makeSha("7");
    const partialTask = makeWorkItem({
      id: "t-partial",
      number: 14,
      state: "ready",
      candidateSha: sha,
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: true,
      },
      checks: {
        outcome: "partial",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        counts: { passed: 33, failed: 0, skipped: 2 },
      },
    });

    expect(getCheckOutcomeLabel("partial")).toBe("Partial checks");
    expect(getCheckOutcomeLabel("partial")).not.toBe("Checks passed");
    expect(formatCheckCounts({ passed: 33, failed: 0, skipped: 2 })).toBe(
      "33 passed · 0 failed · 2 skipped",
    );

    const statusMeta = getWorkItemStatusMeta(partialTask);
    expect(statusMeta.tone).toBe("warning");
    expect(statusMeta.sublabel).toContain("2 skipped");

    const actions = getWorkItemActions(partialTask);
    expect(actions.canLand).toBe(true);
    expect(actions.needsPartialChecksConfirm).toBe(true);
    expect(actions.partialSkippedCount).toBe(2);
    expect(actions.needsChecksUnavailableConfirm).toBe(false);

    // Diff flags: only true flags returned, nothing for false or undefined
    expect(getActiveDiffFlags(undefined)).toEqual([]);
    expect(
      getActiveDiffFlags({
        testsChanged: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      }),
    ).toEqual([]);
    expect(
      getActiveDiffFlags({
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: true,
      }).map(f => f.label),
    ).toEqual(["Tests changed", "Dependency files changed"]);

    // Failure kinds extracted for failed / timed_out / error and absent otherwise
    for (const failureKind of ["setup", "runner", "tests"] as const) {
      expect(
        getCheckFailureKind({
          outcome: "failed",
          candidateSha: sha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 1,
          finishedAt: BASE_TIME,
          failureKind,
        }),
      ).toBe(failureKind);
    }
    expect(
      getCheckFailureKind({
        outcome: "failed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: BASE_TIME,
      }),
    ).toBeUndefined();
  });

  it("opens local confirmation for partial checks without sending, sends confirmPartialChecks on confirm, sends nothing on cancel, and handles 409 partial_checks_confirmation_required for rebuilt SHAs", async () => {
    const partialSha = makeSha("4");
    const diffFlags = {
      testsChanged: true,
      testEntryPointsChanged: true,
      dependencyFilesChanged: false,
    };
    const partialCheck: WorkItemCheck = {
      outcome: "partial",
      candidateSha: partialSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: BASE_TIME,
      counts: { passed: 33, failed: 0, skipped: 2 },
    };
    const partialWorkItem = makeWorkItem({
      id: "task-partial",
      number: 14,
      state: "ready",
      candidateSha: partialSha,
      diffFlags,
      checks: partialCheck,
    });

    const landCalls: { taskId: string; candidateSha: string; confirm?: LandConfirmOptions }[] = [];
    const onLand: LandTaskFn = async (taskId, candidateSha, confirm) => {
      landCalls.push({ taskId, candidateSha, confirm });
      return { status: "accepted" };
    };

    // 1. Clicking Land on a partial candidate opens confirmation without sending any request
    const attempt = await executeLandAttempt({
      workItemId: partialWorkItem.id,
      candidateSha: partialSha,
      checks: partialCheck,
      diffFlags,
      liveWorkItem: partialWorkItem,
      onLand,
    });
    expect(landCalls).toHaveLength(0);
    expect(attempt.pendingConfirmation).not.toBeNull();
    expect(attempt.pendingConfirmation?.kind).toBe("partial");
    if (attempt.pendingConfirmation?.kind === "partial") {
      expect(attempt.pendingConfirmation.candidateSha).toBe(partialSha);
      expect(attempt.pendingConfirmation.skippedCount).toBe(2);
      expect(attempt.pendingConfirmation.diffFlags).toEqual(diffFlags);
    }

    // 2. Cancelling clears confirmation and sends nothing
    expect(landCalls).toHaveLength(0);

    // 3. Confirming sends confirmPartialChecks: true with the exact same candidateSha
    const confirmed = await executeLandConfirmation({
      workItemId: partialWorkItem.id,
      pending: attempt.pendingConfirmation!,
      liveWorkItem: partialWorkItem,
      onLand,
    });
    expect(confirmed.pendingConfirmation).toBeNull();
    expect(landCalls).toEqual([
      {
        taskId: partialWorkItem.id,
        candidateSha: partialSha,
        confirm: { confirmPartialChecks: true },
      },
    ]);

    // 4. A 409 partial_checks_confirmation_required response (e.g. candidate rebuilt) opens confirmation for that response's SHA
    const oldSha = makeSha("5");
    const rebuiltSha = makeSha("6");
    const passedOldWorkItem = makeWorkItem({
      id: "task-rebuilt",
      number: 15,
      state: "ready",
      candidateSha: oldSha,
      diffFlags: { testsChanged: false, testEntryPointsChanged: false, dependencyFilesChanged: true },
    });
    const rebuiltCalls: { taskId: string; candidateSha: string; confirm?: LandConfirmOptions }[] = [];
    const onLand409: LandTaskFn = async (taskId, candidateSha, confirm) => {
      rebuiltCalls.push({ taskId, candidateSha, confirm });
      if (!confirm?.confirmPartialChecks) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Candidate rebuilt with partial checks",
            code: "partial_checks_confirmation_required",
            candidateSha: rebuiltSha,
            skippedCount: 4,
          },
        };
      }
      return { status: "accepted" };
    };

    const serverAttempt = await executeLandAttempt({
      workItemId: passedOldWorkItem.id,
      candidateSha: oldSha,
      checks: passedOldWorkItem.state === "ready" ? passedOldWorkItem.checks : undefined,
      diffFlags: passedOldWorkItem.state === "ready" ? passedOldWorkItem.diffFlags : undefined,
      liveWorkItem: passedOldWorkItem,
      onLand: onLand409,
    });
    expect(rebuiltCalls).toHaveLength(1);
    expect(serverAttempt.pendingConfirmation?.kind).toBe("partial");
    if (serverAttempt.pendingConfirmation?.kind === "partial") {
      expect(serverAttempt.pendingConfirmation.candidateSha).toBe(rebuiltSha);
      expect(serverAttempt.pendingConfirmation.skippedCount).toBe(4);
      // Must not carry stale diffFlags from oldSha when SHA changed
      expect(serverAttempt.pendingConfirmation.diffFlags).toBeUndefined();
    }

    // Visible both while workItem is still at oldSha and after refresh to rebuiltSha (which enriches diffFlags)
    const visibleBeforeRefresh = resolveVisibleLandConfirmation(
      serverAttempt.pendingConfirmation,
      passedOldWorkItem,
      oldSha,
    );
    expect(visibleBeforeRefresh?.candidateSha).toBe(rebuiltSha);

    const refreshedRebuiltWorkItem = makeWorkItem({
      id: "task-rebuilt",
      number: 15,
      state: "ready",
      candidateSha: rebuiltSha,
      diffFlags: { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false },
      checks: {
        outcome: "partial",
        candidateSha: rebuiltSha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        counts: { passed: 20, failed: 0, skipped: 4 },
      },
    });
    const visibleAfterRefresh = resolveVisibleLandConfirmation(
      serverAttempt.pendingConfirmation,
      refreshedRebuiltWorkItem,
      oldSha,
    );
    expect(visibleAfterRefresh?.kind).toBe("partial");
    if (visibleAfterRefresh?.kind === "partial") {
      expect(visibleAfterRefresh.candidateSha).toBe(rebuiltSha);
      expect(visibleAfterRefresh.diffFlags?.testsChanged).toBe(true);
    }

    // Confirming the 409 confirmation sends confirmPartialChecks: true with rebuiltSha
    const confirmRebuilt = await executeLandConfirmation({
      workItemId: passedOldWorkItem.id,
      pending: visibleAfterRefresh!,
      liveWorkItem: refreshedRebuiltWorkItem,
      onLand: onLand409,
    });
    expect(confirmRebuilt.pendingConfirmation).toBeNull();
    expect(rebuiltCalls[1]).toEqual({
      taskId: passedOldWorkItem.id,
      candidateSha: rebuiltSha,
      confirm: { confirmPartialChecks: true },
    });

    // Stale local confirmation disappears when candidate changes on the Task
    const staleLocal = resolveVisibleLandConfirmation(
      attempt.pendingConfirmation,
      refreshedRebuiltWorkItem,
      partialSha,
    );
    expect(staleLocal).toBeNull();
  });

  it("parses 409 partial_checks_confirmation_required in createHttpM8Client and supports partial Land in m8-stub", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const originalFetch = globalThis.fetch;
    const sha = makeSha("8");

    try {
      const client = createHttpM8Client("secret-token");
      globalThis.fetch = (async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ url, method, body });

        const parsed = body ? (JSON.parse(body) as { confirmPartialChecks?: boolean }) : {};
        if (!parsed.confirmPartialChecks) {
          return new Response(
            JSON.stringify({
              error: "Partial checks require confirmation",
              code: "partial_checks_confirmation_required",
              candidateSha: sha,
              skippedCount: 3,
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }

        const landingTask = makeWorkItem({
          id: "task-14",
          number: 14,
          state: "landing",
          candidateSha: sha,
          checks: {
            outcome: "partial",
            candidateSha: sha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: BASE_TIME,
            counts: { passed: 10, failed: 0, skipped: 3 },
          },
        });
        return new Response(JSON.stringify(landingTask), {
          status: 202,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const first = await client.landWorkItem("proj-1", "task-14", { candidateSha: sha });
      expect(first.status).toBe("confirmation_required");
      if (first.status === "confirmation_required") {
        expect(first.confirmation.code).toBe("partial_checks_confirmation_required");
        if (first.confirmation.code === "partial_checks_confirmation_required") {
          expect(first.confirmation.candidateSha).toBe(sha);
          expect(first.confirmation.skippedCount).toBe(3);
        }
      }

      const second = await client.landWorkItem("proj-1", "task-14", {
        candidateSha: sha,
        confirmPartialChecks: true,
      });
      expect(second.status).toBe("accepted");
      expect(JSON.parse(calls[1]!.body!)).toEqual({
        candidateSha: sha,
        confirmPartialChecks: true,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Demo stub includes partial ready task (#14) and failed check with failureKind (#9)
    const stub = createM8StubRuntime();
    const detail9 = await stub.m8.getWorkItemDetail("records", "task-9");
    expect(getCheckFailureKind(detail9.workItem.checks)).toBe("tests");

    const detail14 = await stub.m8.getWorkItemDetail("records", "task-14");
    expect(detail14.workItem.state).toBe("ready");
    if (detail14.workItem.state === "ready") {
      expect(detail14.workItem.checks.outcome).toBe("partial");
      expect(detail14.workItem.diffFlags?.testsChanged).toBe(true);

      const unconfirmed = await stub.m8.landWorkItem("records", "task-14", {
        candidateSha: detail14.workItem.candidateSha,
      });
      expect(unconfirmed.status).toBe("confirmation_required");
      if (unconfirmed.status === "confirmation_required") {
        expect(unconfirmed.confirmation.code).toBe("partial_checks_confirmation_required");
        if (unconfirmed.confirmation.code === "partial_checks_confirmation_required") {
          expect(unconfirmed.confirmation.skippedCount).toBe(2);
          expect(unconfirmed.confirmation.candidateSha).toBe(detail14.workItem.candidateSha);
        }
      }

      const confirmedStub = await stub.m8.landWorkItem("records", "task-14", {
        candidateSha: detail14.workItem.candidateSha,
        confirmPartialChecks: true,
      });
      expect(confirmedStub.status).toBe("accepted");
      if (confirmedStub.status === "accepted") {
        expect(confirmedStub.workItem.state).toBe("landed");
      }
    }
  });
});

describe("M8 closed-Task #n coordinator fallback (12.8 + 32.5 leading-#n)", () => {
  it("agrees with @ygg/protocol parseTaskAddress: only leading #n routes; mid-sentence #n is prose", () => {
    expect(extractExplicitTaskNumber("#2 fix the check")).toBe(2);
    expect(extractExplicitTaskNumber("#2: fix the check")).toBe(2);
    expect(extractExplicitTaskNumber("  #12 retry")).toBe(12);
    expect(extractExplicitTaskNumber("please ask #2 to retry")).toBeNull();
    expect(extractExplicitTaskNumber("check (#12) and #3")).toBeNull();
    expect(extractExplicitTaskNumber("see #2.")).toBeNull();
    expect(extractExplicitTaskNumber("line1\n#42 done")).toBeNull();
    expect(extractExplicitTaskNumber("#2")).toBeNull();
    expect(extractExplicitTaskNumber("#2   ")).toBeNull();
    expect(extractExplicitTaskNumber("foo#2")).toBeNull();
    expect(extractExplicitTaskNumber("#2abc")).toBeNull();
    expect(extractExplicitTaskNumber("_#2")).toBeNull();
    expect(extractExplicitTaskNumber("#2_bar")).toBeNull();
    expect(extractExplicitTaskNumber("no task reference here")).toBeNull();
  });

  it("blocks leading #2 for closed states, lets mid-sentence #2 go to coordinator, and keeps text on Keep editing", async () => {
    const closedStates = ["failed", "landed", "discarded", "cancelled", "landing"] as const;
    const leadingText = "#2 retry with the updated test";
    const midSentenceText = "please ask #2 why it failed";

    for (const state of closedStates) {
      const workItems = [makeWorkItem({ id: "t-2", number: 2, title: "Indexed search", state })];

      // Mid-sentence #2 is prose for the coordinator — never blocked by closed-task offer
      const midPayloads: ReturnType<typeof buildConversationMessagePayload>[] = [];
      const midResult = await executeComposerSubmit({
        text: midSentenceText,
        entries: [],
        workItems,
        anchors: [],
        onSendMessage: async (msgText, anchors, options) => {
          midPayloads.push(buildConversationMessagePayload(msgText, anchors, options));
        },
      });
      expect(midResult).toEqual({ status: "sent" });
      expect(midPayloads).toEqual([{ text: midSentenceText }]);

      const sentPayloads: ReturnType<typeof buildConversationMessagePayload>[] = [];
      const onSendMessage = async (
        msgText: string,
        anchors: readonly Parameters<typeof buildConversationMessagePayload>[1][number][],
        options?: { route?: "coordinator" },
      ) => {
        sentPayloads.push(buildConversationMessagePayload(msgText, anchors, options));
      };

      const initialDraftState: ComposerDraftState = {
        draft: leadingText,
        sendError: null,
        pendingYesNudge: null,
        pendingClosedTaskOffer: null,
      };

      // 1. Initial submit does NOT call the Task route and produces the coordinator offer
      const attempt = await executeComposerSubmit({
        text: leadingText,
        entries: [],
        workItems,
        anchors: [],
        onSendMessage,
      });
      expect(sentPayloads).toHaveLength(0);
      expect(attempt.status).toBe("offer_coordinator");
      const offeredState = applyComposerSubmitResult(initialDraftState, attempt);
      expect(offeredState.pendingClosedTaskOffer).not.toBeNull();
      expect(offeredState.pendingClosedTaskOffer?.taskNumber).toBe(2);
      expect(offeredState.pendingClosedTaskOffer?.taskState).toBe(state);
      expect(offeredState.pendingClosedTaskOffer?.text).toBe(leadingText);
      expect(offeredState.pendingClosedTaskOffer?.source).toBe("local");
      expect(offeredState.draft).toBe(leadingText);

      // 2. "Keep editing" sends nothing, dismisses the notice, and keeps the draft text unchanged
      const keptEditing = keepEditingClosedTaskOffer(offeredState);
      expect(sentPayloads).toHaveLength(0);
      expect(keptEditing.pendingClosedTaskOffer).toBeNull();
      expect(keptEditing.draft).toBe(leadingText);

      // 3. "Send to Coordinator" sends { text: <unchanged>, route: "coordinator" }
      const coordAttempt = await executeComposerSubmit({
        text: offeredState.pendingClosedTaskOffer!.text,
        entries: [],
        workItems,
        anchors: [],
        route: "coordinator",
        onSendMessage,
      });
      expect(coordAttempt).toEqual({ status: "sent" });
      expect(sentPayloads).toEqual([{ text: leadingText, route: "coordinator" }]);
      const afterSent = applyComposerSubmitResult(offeredState, coordAttempt);
      expect(afterSent.draft).toBe("");
      expect(afterSent.pendingClosedTaskOffer).toBeNull();
    }
  });

  it("sends leading #2 normally for accepting states and reports non-existent #99 on 404", async () => {
    const acceptingStates = ["queued", "working", "waiting", "ready", "interrupted"] as const;

    for (const state of acceptingStates) {
      const workItems = [makeWorkItem({ id: "t-2", number: 2, state })];
      const sentPayloads: ReturnType<typeof buildConversationMessagePayload>[] = [];

      const text = "#2 please update the error message";
      const result = await executeComposerSubmit({
        text,
        entries: [],
        workItems,
        anchors: [],
        onSendMessage: async (msgText, anchors, options) => {
          sentPayloads.push(buildConversationMessagePayload(msgText, anchors, options));
        },
      });
      expect(result).toEqual({ status: "sent" });
      expect(sentPayloads).toEqual([{ text }]);
    }

    // Unknown #99 is not intercepted locally and reports that Task #99 does not exist on 404
    const workItems = [makeWorkItem({ id: "t-2", number: 2, state: "failed" })];
    const unknownSent: ReturnType<typeof buildConversationMessagePayload>[] = [];
    const unknownResult = await executeComposerSubmit({
      text: "#99 hello",
      entries: [],
      workItems,
      anchors: [],
      onSendMessage: async (msgText, anchors, options) => {
        unknownSent.push(buildConversationMessagePayload(msgText, anchors, options));
        throw new ApiClientError(404, "Task #99 not found");
      },
    });
    expect(unknownSent).toEqual([{ text: "#99 hello" }]);
    expect(unknownResult).toEqual({
      status: "error",
      message: "Task #99 does not exist.",
      canRetry: false,
    });
  });

  it("shows the same coordinator fallback offer after a 409 task_unavailable response", async () => {
    // Shell thinks Task #2 is working (accepting), but server answers 409 task_unavailable (e.g. Task is stopping)
    const workItems = [makeWorkItem({ id: "t-2", number: 2, title: "Improve help", state: "working" })];
    const sentPayloads: ReturnType<typeof buildConversationMessagePayload>[] = [];
    const text = "#2 please wrap up";

    const onSendMessage = async (
      msgText: string,
      anchors: readonly Parameters<typeof buildConversationMessagePayload>[1][number][],
      options?: { route?: "coordinator" },
    ) => {
      const payload = buildConversationMessagePayload(msgText, anchors, options);
      sentPayloads.push(payload);
      if (payload.route !== "coordinator") {
        throw new ApiClientError(
          409,
          "Task cannot accept messages in its current state",
          "task_unavailable",
        );
      }
    };

    const initialState: ComposerDraftState = {
      draft: text,
      sendError: null,
      pendingYesNudge: null,
      pendingClosedTaskOffer: null,
    };

    const firstAttempt = await executeComposerSubmit({
      text,
      entries: [],
      workItems,
      anchors: [],
      onSendMessage,
    });
    expect(sentPayloads).toEqual([{ text }]);
    expect(firstAttempt.status).toBe("offer_coordinator");

    const after409 = applyComposerSubmitResult(initialState, firstAttempt);
    expect(after409.sendError).toBeNull();
    expect(after409.draft).toBe(text);
    expect(after409.pendingClosedTaskOffer).toEqual({
      taskNumber: 2,
      taskTitle: "Improve help",
      taskState: "working",
      reason: "Task cannot accept messages in its current state",
      text,
      source: "server_409",
    });

    // Clicking "Send to Coordinator" sends verbatim text with route: "coordinator"
    const retryAttempt = await executeComposerSubmit({
      text: after409.pendingClosedTaskOffer!.text,
      entries: [],
      workItems,
      anchors: [],
      route: "coordinator",
      onSendMessage,
    });
    expect(retryAttempt).toEqual({ status: "sent" });
    expect(sentPayloads).toEqual([
      { text },
      { text, route: "coordinator" },
    ]);

    // A 409 without leading #n or when already routing to coordinator stays a plain error (no offer loop)
    expect(
      buildClosedTaskOfferFromError(
        new ApiClientError(409, "Coordinator is busy"),
        "hello coordinator",
        workItems,
      ),
    ).toBeNull();
    expect(
      buildClosedTaskOfferFromError(
        new ApiClientError(409, "Coordinator configuration changed"),
        "#2 retry",
        workItems,
        "coordinator",
      ),
    ).toBeNull();
  });

  it("serializes route: 'coordinator' in createHttpM8Client and demonstrates closed-Task fallback in ?demo=m8 stub", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const originalFetch = globalThis.fetch;

    try {
      const client = createHttpM8Client("secret-token");
      globalThis.fetch = (async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ url, method, body });

        const parsed = body ? (JSON.parse(body) as { text: string; route?: string }) : { text: "" };
        if (parsed.route !== "coordinator") {
          return new Response(
            JSON.stringify({
              error: "Task cannot accept messages in its current state",
              code: "task_unavailable",
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            id: "msg-coord-1",
            projectId: "proj-1",
            seq: 10,
            createdAt: BASE_TIME,
            kind: "message",
            message: { role: "user", text: parsed.text, anchors: [] },
          }),
          { status: 202, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      await expect(
        client.sendConversationMessage("proj-1", { text: "#2 retry" }),
      ).rejects.toMatchObject({
        status: 409,
        code: "task_unavailable",
        message: "Task cannot accept messages in its current state",
      });

      const entry = await client.sendConversationMessage("proj-1", {
        text: "#2 retry",
        route: "coordinator",
      });
      expect(entry.message.role).toBe("user");
      if (entry.message.role === "user") {
        expect(entry.message.text).toBe("#2 retry");
      }
      expect(JSON.parse(calls[1]!.body!)).toEqual({
        text: "#2 retry",
        route: "coordinator",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    // ?demo=m8 stub has failed Task #9 and working Task #2
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const task9 = workItems.find(item => item.number === 9);
    expect(task9?.state).toBe("failed");

    // Pre-send check catches leading #9 locally without hitting stub; mid-sentence #9 goes to coordinator
    expect(evaluateComposerSubmission("#9 investigate", [], workItems).action).toBe(
      "offer_coordinator_for_closed_task",
    );
    expect(evaluateComposerSubmission("please investigate #9", [], workItems).action).toBe("send");

    // Direct unrouted send to failed #9 throws 409 task_unavailable (matching server)
    await expect(
      stub.m8.sendConversationMessage("records", { text: "#9 investigate" }),
    ).rejects.toMatchObject({
      status: 409,
      code: "task_unavailable",
      message: "Task cannot accept messages in its current state",
    });

    // Direct unrouted send to unknown #99 throws 404 (matching server)
    await expect(
      stub.m8.sendConversationMessage("records", { text: "#99 unknown" }),
    ).rejects.toMatchObject({
      status: 404,
      message: "Task #99 not found",
    });

    // Coordinator override delivers verbatim text (including leading #9) to coordinator without routing to Task #9
    const beforeConv = await stub.m8.getConversation("records");
    const sentToCoord = await stub.m8.sendConversationMessage("records", {
      text: "#9 investigate",
      route: "coordinator",
    });
    expect(sentToCoord.message.role).toBe("user");
    if (sentToCoord.message.role === "user") {
      expect(sentToCoord.message.text).toBe("#9 investigate");
    }
    const afterConv = await stub.m8.getConversation("records");
    const added = afterConv.entries.slice(beforeConv.entries.length);
    expect(added.some(e => e.kind === "card" && e.card.kind === "task_routed")).toBe(false);
    expect(added.some(e => e.kind === "message" && e.message.role === "coordinator")).toBe(true);

    // Mid-sentence #2 goes to coordinator without creating a task_routed card
    const beforeMid2 = await stub.m8.getConversation("records");
    await stub.m8.sendConversationMessage("records", { text: "please ask #2 to add examples" });
    const afterMid2 = await stub.m8.getConversation("records");
    const addedMid2 = afterMid2.entries.slice(beforeMid2.entries.length);
    expect(addedMid2.some(e => e.kind === "card" && e.card.kind === "task_routed")).toBe(false);
    expect(addedMid2.some(e => e.kind === "message" && e.message.role === "coordinator")).toBe(true);

    // Leading #2 still routes via task_routed card
    const beforeRoute2 = await stub.m8.getConversation("records");
    await stub.m8.sendConversationMessage("records", { text: "#2 add examples" });
    const afterRoute2 = await stub.m8.getConversation("records");
    const added2 = afterRoute2.entries.slice(beforeRoute2.entries.length);
    expect(
      added2.some(
        e => e.kind === "card" && e.card.kind === "task_routed" && e.card.taskNumber === 2,
      ),
    ).toBe(true);
  });
});

describe("M8 host checks, Land refusals, setup evidence, and effective mode (13.4)", () => {
  const partialCheck = (candidateSha: string): Extract<WorkItemCheck, { outcome: "partial" }> => ({
    outcome: "partial",
    candidateSha,
    command: "bun test",
    cwd: ".",
    timeoutSec: 900,
    exitCode: 0,
    finishedAt: BASE_TIME,
    counts: { passed: 33, failed: 0, skipped: 2 },
  });

  const makeReadyCard = (
    workItemId: string,
    taskNumber: number,
    candidateSha: string,
    checks: Extract<WorkItemCheck, { outcome: "passed" | "partial" | "unavailable" }>,
    hostCheck?: WorkItemHostCheck,
  ): ConversationCardEntry =>
    conversationEntrySchema.parse({
      id: `card-ready-${workItemId}-${candidateSha.slice(0, 6)}`,
      projectId: "proj-1",
      seq: 50,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId,
        taskNumber,
        candidate: {
          baseSha: makeSha("1"),
          tipSha: candidateSha,
          targetSha: makeSha("2"),
          candidateSha,
          diffStat: " src/a.ts | 2 +-\n 1 file changed",
          checks,
          ...(hostCheck ? { hostCheck } : {}),
        },
      },
    }) as ConversationCardEntry;

  it("offers Run full check on host only for ready + partial, disables actions while running, sends candidateSha on confirm, sends nothing on cancel, and reports 409 reasons", async () => {
    const sha = makeSha("4");
    const partialReady = makeWorkItem({
      id: "t-partial",
      number: 14,
      state: "ready",
      candidateSha: sha,
      diffFlags: { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false },
      checks: partialCheck(sha),
      baseBehindBy: 1,
    });
    const passedReady = makeWorkItem({
      id: "t-passed",
      number: 15,
      state: "ready",
      candidateSha: sha,
    });
    const unavailableReady = makeWorkItem({
      id: "t-unavail",
      number: 16,
      state: "ready",
      candidateSha: sha,
      checks: { outcome: "unavailable", candidateSha: sha },
    });
    const runningPartial = makeWorkItem({
      id: "t-running",
      number: 17,
      state: "ready",
      candidateSha: sha,
      checks: partialCheck(sha),
      baseBehindBy: 2,
      hostCheckRunning: true,
    });

    // Only ready + partial (not running) can run host check
    expect(canRunHostCheckForWorkItem(partialReady)).toBe(true);
    expect(getWorkItemActions(partialReady).canRunHostCheck).toBe(true);
    expect(getWorkItemActions(partialReady).hostCheckCandidateSha).toBe(sha);

    expect(canRunHostCheckForWorkItem(passedReady)).toBe(false);
    expect(getWorkItemActions(passedReady).canRunHostCheck).toBe(false);
    expect(canRunHostCheckForWorkItem(unavailableReady)).toBe(false);
    expect(getWorkItemActions(unavailableReady).canRunHostCheck).toBe(false);
    expect(canRunHostCheckForWorkItem(runningPartial)).toBe(false);

    for (const state of [
      "queued",
      "working",
      "waiting",
      "landing",
      "landed",
      "failed",
      "interrupted",
      "cancelled",
      "discarded",
    ] as const) {
      const item = makeWorkItem({ id: `t-${state}`, number: 20, state });
      expect(canRunHostCheckForWorkItem(item)).toBe(false);
      expect(getWorkItemActions(item).canRunHostCheck).toBe(false);
    }

    // While hostCheckRunning is true, Land, Rebase & retest, Discard, and Message are all disabled
    const runningActions = getWorkItemActions(runningPartial);
    expect(runningActions.hostCheckRunning).toBe(true);
    expect(runningActions.canRunHostCheck).toBe(false);
    expect(runningActions.canLand).toBe(false);
    expect(runningActions.canRebaseRetest).toBe(false);
    expect(runningActions.canDiscard).toBe(false);
    expect(runningActions.canMessage).toBe(false);
    expect(getWorkItemStatusMeta(runningPartial)).toEqual({
      label: "Ready",
      tone: "active",
      sublabel: "Host check running…",
    });

    // On task_ready cards: active partial -> true, superseded SHA -> false, running -> Land false + running state
    const byId = new Map<string, WorkItem>([
      [partialReady.id, partialReady],
      [passedReady.id, passedReady],
      [unavailableReady.id, unavailableReady],
      [runningPartial.id, runningPartial],
    ]);

    const partialCardActions = deriveCardActions(
      makeReadyCard(partialReady.id, 14, sha, partialCheck(sha)),
      byId,
    );
    expect(partialCardActions.kind === "task_ready" && partialCardActions.canRunHostCheck).toBe(true);
    expect(partialCardActions.kind === "task_ready" && partialCardActions.canLand).toBe(true);

    const supersededPartialCardActions = deriveCardActions(
      makeReadyCard(partialReady.id, 14, makeSha("0"), partialCheck(makeSha("0"))),
      byId,
    );
    expect(
      supersededPartialCardActions.kind === "task_ready" &&
        supersededPartialCardActions.canRunHostCheck,
    ).toBe(false);

    const passedCardActions = deriveCardActions(
      makeReadyCard(passedReady.id, 15, sha, {
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
      }),
      byId,
    );
    expect(passedCardActions.kind === "task_ready" && passedCardActions.canRunHostCheck).toBe(false);

    const runningCardActions = deriveCardActions(
      makeReadyCard(runningPartial.id, 17, sha, partialCheck(sha)),
      byId,
    );
    expect(runningCardActions.kind === "task_ready" && runningCardActions.hostCheckRunning).toBe(
      true,
    );
    expect(runningCardActions.kind === "task_ready" && runningCardActions.canLand).toBe(false);
    expect(runningCardActions.kind === "task_ready" && runningCardActions.canRunHostCheck).toBe(
      false,
    );
    expect(runningCardActions.kind === "task_ready" && runningCardActions.canRebaseRetest).toBe(
      false,
    );
    expect(runningCardActions.kind === "task_ready" && runningCardActions.disabledReason).toBe(
      "Host check running…",
    );

    // Confirmation flow: opening sends nothing, cancelling sends nothing, confirming sends {candidateSha}
    const calls: { taskId: string; candidateSha: string }[] = [];
    const confirmation = createHostCheckConfirmation(partialReady, sha);
    expect(confirmation).toEqual({
      candidateSha: sha,
      diffFlags: { testsChanged: true, testEntryPointsChanged: false, dependencyFilesChanged: false },
    });
    expect(calls).toHaveLength(0);

    // Confirmation hides automatically if hostCheckRunning flips true or candidate changes
    expect(resolveVisibleHostCheckConfirmation(confirmation, runningPartial)).toBeNull();
    expect(resolveVisibleHostCheckConfirmation(confirmation, partialReady, makeSha("9"))).toBeNull();
    expect(resolveVisibleHostCheckConfirmation(confirmation, partialReady, sha)).toEqual(confirmation);

    const confirmed = await executeHostCheckConfirmation({
      workItemId: partialReady.id,
      pending: confirmation!,
      onRunHostCheck: async (taskId, candidateSha) => {
        calls.push({ taskId, candidateSha });
      },
    });
    expect(confirmed).toEqual({ ok: true });
    expect(calls).toEqual([{ taskId: partialReady.id, candidateSha: sha }]);

    // 409 error reason is surfaced cleanly
    const rejected = await executeHostCheckConfirmation({
      workItemId: partialReady.id,
      pending: confirmation!,
      onRunHostCheck: async () => {
        throw new ApiClientError(409, "A host check is already running for this Task");
      },
    });
    expect(rejected).toEqual({
      ok: false,
      error: "A host check is already running for this Task",
    });

    // HTTP client: serializes POST /host-check {candidateSha}, parses 202, candidate_changed 409, and plain 409 reason
    const fetchCalls: { url: string; method: string; body?: string }[] = [];
    const originalFetch = globalThis.fetch;
    try {
      const client = createHttpM8Client("secret-token");
      let mode: "ok" | "stale" | "busy" = "ok";
      globalThis.fetch = (async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        fetchCalls.push({ url, method, body });

        if (mode === "ok") {
          return new Response(JSON.stringify(runningPartial), {
            status: 202,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (mode === "stale") {
          return new Response(
            JSON.stringify({
              error: "The Task candidate changed",
              code: "candidate_changed",
              candidateSha: makeSha("9"),
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ error: "A host check is already running for this Task" }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const accepted = await client.runHostCheckWorkItem("proj-1", "t-partial", {
        candidateSha: sha,
      });
      expect(accepted.status).toBe("accepted");
      if (accepted.status === "accepted") {
        expect(accepted.workItem.hostCheckRunning).toBe(true);
      }
      expect(fetchCalls[0]).toEqual({
        url: "/api/projects/proj-1/tasks/t-partial/host-check",
        method: "POST",
        body: JSON.stringify({ candidateSha: sha }),
      });

      mode = "stale";
      const staleRes = await client.runHostCheckWorkItem("proj-1", "t-partial", {
        candidateSha: sha,
      });
      expect(staleRes.status).toBe("candidate_changed");
      if (staleRes.status === "candidate_changed") {
        expect(staleRes.error.error).toBe("The Task candidate changed");
      }

      mode = "busy";
      await expect(
        client.runHostCheckWorkItem("proj-1", "t-partial", { candidateSha: sha }),
      ).rejects.toMatchObject({
        status: 409,
        message: "A host check is already running for this Task",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("skips partial Land confirmation only when hostCheck passed for the current candidate SHA", async () => {
    const currentSha = makeSha("6");
    const otherSha = makeSha("8");

    const passedHostCheck: WorkItemHostCheck = {
      boundary: "host",
      outcome: "passed",
      candidateSha: currentSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: BASE_TIME,
      counts: { passed: 35, failed: 0, skipped: 0 },
    };

    const failedHostCheck: WorkItemHostCheck = {
      boundary: "host",
      outcome: "failed",
      candidateSha: currentSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 1,
      finishedAt: BASE_TIME,
      failureKind: "tests",
      counts: { passed: 34, failed: 1, skipped: 0 },
    };

    const otherShaPassedHostCheck: WorkItemHostCheck = {
      boundary: "host",
      outcome: "passed",
      candidateSha: otherSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: BASE_TIME,
      counts: { passed: 35, failed: 0, skipped: 0 },
    };

    // 1. hostCheck passed for currentSha -> waives partial confirmation
    expect(hasPassedHostCheck(passedHostCheck, currentSha)).toBe(true);
    expect(
      getInitialLandConfirmation(partialCheck(currentSha), currentSha, undefined, passedHostCheck),
    ).toBeNull();

    const taskHostPassed = makeWorkItem({
      id: "t-host-passed",
      number: 16,
      state: "ready",
      candidateSha: currentSha,
      checks: partialCheck(currentSha),
      hostCheck: passedHostCheck,
    });
    expect(getWorkItemActions(taskHostPassed).needsPartialChecksConfirm).toBe(false);
    expect(getWorkItemActions(taskHostPassed).hostCheckPassedForCandidate).toBe(true);
    expect(getWorkItemStatusMeta(taskHostPassed)).toEqual({
      label: "Ready",
      tone: "positive",
      sublabel: "Host check passed",
    });

    const directLandCalls: { taskId: string; candidateSha: string; confirm?: LandConfirmOptions }[] =
      [];
    const onLand: LandTaskFn = async (taskId, candidateSha, confirm) => {
      directLandCalls.push({ taskId, candidateSha, confirm });
      return { status: "accepted" };
    };
    const directAttempt = await executeLandAttempt({
      workItemId: taskHostPassed.id,
      candidateSha: currentSha,
      checks: partialCheck(currentSha),
      hostCheck: passedHostCheck,
      liveWorkItem: taskHostPassed,
      onLand,
    });
    expect(directAttempt.pendingConfirmation).toBeNull();
    expect(directLandCalls).toEqual([
      { taskId: taskHostPassed.id, candidateSha: currentSha, confirm: undefined },
    ]);

    // 2. Failed hostCheck for currentSha -> still asks for partial confirmation
    expect(hasPassedHostCheck(failedHostCheck, currentSha)).toBe(false);
    const taskHostFailed = makeWorkItem({
      id: "t-host-failed",
      number: 17,
      state: "ready",
      candidateSha: currentSha,
      checks: partialCheck(currentSha),
      hostCheck: failedHostCheck,
    });
    expect(getWorkItemActions(taskHostFailed).needsPartialChecksConfirm).toBe(true);
    expect(getWorkItemActions(taskHostFailed).hostCheckPassedForCandidate).toBe(false);

    const failedHostCalls: unknown[] = [];
    const failedHostAttempt = await executeLandAttempt({
      workItemId: taskHostFailed.id,
      candidateSha: currentSha,
      checks: partialCheck(currentSha),
      hostCheck: failedHostCheck,
      liveWorkItem: taskHostFailed,
      onLand: async (...args) => {
        failedHostCalls.push(args);
        return { status: "accepted" };
      },
    });
    expect(failedHostCalls).toHaveLength(0);
    expect(failedHostAttempt.pendingConfirmation?.kind).toBe("partial");

    // 3. Passed hostCheck for ANOTHER SHA -> still asks for partial confirmation
    expect(hasPassedHostCheck(otherShaPassedHostCheck, currentSha)).toBe(false);
    const otherShaCalls: unknown[] = [];
    const otherShaAttempt = await executeLandAttempt({
      workItemId: "t-other-sha",
      candidateSha: currentSha,
      checks: partialCheck(currentSha),
      hostCheck: otherShaPassedHostCheck,
      onLand: async (...args) => {
        otherShaCalls.push(args);
        return { status: "accepted" };
      },
    });
    expect(otherShaCalls).toHaveLength(0);
    expect(otherShaAttempt.pendingConfirmation?.kind).toBe("partial");

    // 4. Unavailable confined check still requires confirmation even if hostCheck passed
    const unavailConfirm = getInitialLandConfirmation(
      { outcome: "unavailable", candidateSha: currentSha },
      currentSha,
      undefined,
      passedHostCheck,
    );
    expect(unavailConfirm?.kind).toBe("unavailable");

    // 5. Existing partial confirmation clears automatically if a passing host check arrives
    const openPartialConfirm = getInitialLandConfirmation(partialCheck(currentSha), currentSha)!;
    expect(resolveVisibleLandConfirmation(openPartialConfirm, taskHostPassed)).toBeNull();
    expect(resolveVisibleLandConfirmation(openPartialConfirm, taskHostFailed)).not.toBeNull();

    // 6. Demo stub verifies task-15 (running 409), task-16 (host passed -> skips confirm), task-17 (host failed -> asks confirm), and Rebase clears hostCheck
    const stub = createM8StubRuntime();
    const detail15 = await stub.m8.getWorkItemDetail("records", "task-15");
    expect(detail15.workItem.hostCheckRunning).toBe(true);
    if (detail15.workItem.state === "ready") {
      await expect(
        stub.m8.landWorkItem("records", "task-15", { candidateSha: detail15.workItem.candidateSha }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        stub.m8.runHostCheckWorkItem("records", "task-15", {
          candidateSha: detail15.workItem.candidateSha,
        }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(stub.m8.discardWorkItem("records", "task-15")).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        stub.m8.messageWorkItem("records", "task-15", { text: "hi" }),
      ).rejects.toMatchObject({ status: 409 });
    }

    const detail16 = await stub.m8.getWorkItemDetail("records", "task-16");
    expect(detail16.workItem.state).toBe("ready");
    if (detail16.workItem.state === "ready") {
      const land16 = await stub.m8.landWorkItem("records", "task-16", {
        candidateSha: detail16.workItem.candidateSha,
      });
      expect(land16.status).toBe("accepted");
    }

    const detail17 = await stub.m8.getWorkItemDetail("records", "task-17");
    expect(detail17.workItem.state).toBe("ready");
    if (detail17.workItem.state === "ready") {
      const land17 = await stub.m8.landWorkItem("records", "task-17", {
        candidateSha: detail17.workItem.candidateSha,
      });
      expect(land17.status).toBe("confirmation_required");

      // Rebase & retest clears hostCheck evidence
      const rebased17 = await stub.m8.rebaseRetestWorkItem("records", "task-17", {
        candidateSha: detail17.workItem.candidateSha,
      });
      expect(rebased17.status).toBe("accepted");
      if (rebased17.status === "accepted") {
        expect(rebased17.workItem.hostCheck).toBeUndefined();
      }
    }
  });

  it("identifies Land-refused cards separately from ordinary task_failed cards and extracts setup evidence and effectiveMode", () => {
    const sha = makeSha("d");
    const readyTask = makeWorkItem({
      id: "t-1",
      number: 1,
      state: "ready",
      candidateSha: sha,
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
    });
    const failedTask = makeWorkItem({
      id: "t-9",
      number: 9,
      state: "failed",
      detail: "Tests failed.",
    });

    const landRefusedEntry = conversationEntrySchema.parse({
      id: "c-refused",
      projectId: "proj-1",
      seq: 1,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: readyTask.id,
        taskNumber: 1,
        detail: "Registered checkout has local modifications.",
        failure: { kind: "land_refused", candidateSha: sha },
      },
    }) as ConversationCardEntry;

    const regularFailedEntry = conversationEntrySchema.parse({
      id: "c-failed",
      projectId: "proj-1",
      seq: 2,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedTask.id,
        taskNumber: 9,
        detail: "Tests failed.",
      },
    }) as ConversationCardEntry;

    expect(isLandRefusedCard(landRefusedEntry.card)).toBe(true);
    expect(isLandRefusedCard(regularFailedEntry.card)).toBe(false);

    const byId = new Map<string, WorkItem>([
      [readyTask.id, readyTask],
      [failedTask.id, failedTask],
    ]);

    const refusedActions = deriveCardActions(landRefusedEntry, byId);
    expect(refusedActions).toEqual({
      kind: "task_failed",
      isSettled: false,
      canDiscard: false,
      isLandRefused: true,
      candidateSha: sha,
      canInspectLand: true,
    });

    const regularActions = deriveCardActions(regularFailedEntry, byId);
    expect(regularActions).toEqual({
      kind: "task_failed",
      isSettled: false,
      canDiscard: true,
      isLandRefused: false,
      candidateSha: null,
      canInspectLand: false,
    });

    // Setup evidence helpers
    expect(
      getCheckSetup({
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        setup: { outcome: "skipped" },
      }),
    ).toEqual({ outcome: "skipped" });
    expect(getCheckSetup({ outcome: "unavailable", candidateSha: sha })).toBeUndefined();
    expect(formatSetupDuration(650)).toBe("650ms");
    expect(formatSetupDuration(1420)).toBe("1.42s");
    expect(formatSetupDuration(12540)).toBe("12.5s");
    expect(getSetupOutcomeLabel("skipped")).toBe("Skipped");
    expect(getSetupOutcomeLabel("passed")).toBe("Passed");
    expect(getSetupOutcomeLabel("failed")).toBe("Failed");
    expect(getSetupOutcomeLabel("timed_out")).toBe("Timed out");
    expect(getSetupOutcomeLabel("error")).toBe("Error");

    // Effective mode helpers: Claude + Codex manual / autonomous mode IDs map to Ask / Autonomous
    // (EN) and 询问 / 自主 (ZH), while preserving raw adapter mode names for tooltips.
    expect(getWorkItemEffectiveMode(readyTask)).toEqual({
      id: "workspace-write",
      label: "Ask",
      rawLabel: "Workspace write",
      autonomy: "ask",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(readyTask)!)).toBe(
      "Mode: Ask — Workspace write (workspace-write)",
    );
    expect(getWorkItemEffectiveMode(failedTask)).toBeNull();

    const claudeManual = makeWorkItem({
      id: "t-claude-manual",
      number: 10,
      state: "working",
      effectiveMode: { id: "default", name: "Manual" },
    });
    expect(getWorkItemEffectiveMode(claudeManual)).toEqual({
      id: "default",
      label: "Ask",
      rawLabel: "Manual",
      autonomy: "ask",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(claudeManual)!)).toBe(
      "Mode: Ask — Manual",
    );

    const claudeAuto = makeWorkItem({
      id: "t-claude-auto",
      number: 11,
      state: "working",
      effectiveMode: { id: "bypassPermissions", name: "Bypass permissions" },
    });
    expect(getWorkItemEffectiveMode(claudeAuto)).toEqual({
      id: "bypassPermissions",
      label: "Autonomous",
      rawLabel: "Bypass permissions",
      autonomy: "autonomous",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(claudeAuto)!)).toBe(
      "Mode: Autonomous — Bypass permissions (bypassPermissions)",
    );

    const codexAuto = makeWorkItem({
      id: "t-codex-auto",
      number: 12,
      state: "working",
      effectiveMode: { id: "agent-full-access", name: "Full access" },
    });
    expect(getWorkItemEffectiveMode(codexAuto)).toEqual({
      id: "agent-full-access",
      label: "Autonomous",
      rawLabel: "Full access",
      autonomy: "autonomous",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(codexAuto)!)).toBe(
      "Mode: Autonomous — Full access (agent-full-access)",
    );

    const emptyNameMode = makeWorkItem({
      id: "t-empty-mode",
      number: 13,
      state: "working",
      effectiveMode: { id: "default", name: "" },
    });
    expect(getWorkItemEffectiveMode(emptyNameMode)).toEqual({
      id: "default",
      label: "Ask",
      rawLabel: "default",
      autonomy: "ask",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(emptyNameMode)!)).toBe(
      "Mode: Ask",
    );

    const otherAgentMode = makeWorkItem({
      id: "t-other-mode",
      number: 14,
      state: "working",
      effectiveMode: { id: "custom-sandbox", name: "Custom sandbox" },
    });
    expect(getWorkItemEffectiveMode(otherAgentMode)).toEqual({
      id: "custom-sandbox",
      label: "Custom sandbox",
      rawLabel: "Custom sandbox",
    });
    expect(formatWorkItemEffectiveModeTitle(getWorkItemEffectiveMode(otherAgentMode)!)).toBe(
      "Mode: Custom sandbox (custom-sandbox)",
    );

    setUiLocale("zh");
    try {
      expect(getWorkItemEffectiveMode(claudeManual)?.label).toBe("询问");
      expect(getWorkItemEffectiveMode(readyTask)?.label).toBe("询问");
      expect(getWorkItemEffectiveMode(claudeAuto)?.label).toBe("自主");
      expect(getWorkItemEffectiveMode(codexAuto)?.label).toBe("自主");
    } finally {
      setUiLocale("en");
    }
  });

  it("handles workerAutonomy defaults, PATCH {workerAutonomy}, revision ordering, and rollback on conflict or error", async () => {
    const legacySettings: ProjectSettings = projectSettingsSchema.parse({
      projectId: "proj-1",
      coordinatorProfileId: "default:claude",
      instructions: "Keep it simple.",
      decisions: "Use bun test.",
      maxConcurrentTasks: 2,
    });

    // Missing workerAutonomy defaults to "ask"
    expect(legacySettings.workerAutonomy).toBeUndefined();
    expect(resolveWorkerAutonomy(legacySettings)).toBe("ask");
    expect(resolveWorkerAutonomy(null)).toBeUndefined();
    expect(resolveWorkerAutonomy({ workerAutonomy: "autonomous" })).toBe("autonomous");

    const initialForm = createProjectSettingsFormState(legacySettings);
    expect(initialForm.workerAutonomy).toBe("ask");

    // Switching only workerAutonomy produces PATCH { workerAutonomy }
    const patchRes = buildProjectSettingsPatch(legacySettings, {
      instructions: legacySettings.instructions,
      decisions: legacySettings.decisions,
      maxConcurrentTasks: String(legacySettings.maxConcurrentTasks),
      workerAutonomy: "autonomous",
    });
    expect(patchRes).toEqual({ ok: true, patch: { workerAutonomy: "autonomous" } });

    // HTTP client sends PATCH /api/projects/:projectId/settings with { workerAutonomy }
    const originalFetch = globalThis.fetch;
    const calls: { url: string; method?: string; body?: string }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({
        url,
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return new Response(
        JSON.stringify({
          revision: 5,
          settings: { ...legacySettings, workerAutonomy: "autonomous" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const client = createHttpM8Client("secret-token");
      let store = createInitialM8ProjectState("proj-1");
      store = applySettingsSnapshot(store, { revision: 4, settings: legacySettings });
      expect(resolveWorkerAutonomy(store.settings)).toBe("ask");

      const saveResult = await executeProjectSettingsSave({
        current: legacySettings,
        draft: {
          instructions: legacySettings.instructions,
          decisions: legacySettings.decisions,
          maxConcurrentTasks: String(legacySettings.maxConcurrentTasks),
          workerAutonomy: "autonomous",
        },
        onUpdateSettings: async payload => {
          const res = await client.updateProjectSettings("proj-1", payload);
          store = applySettingsSnapshot(store, res);
        },
      });
      expect(saveResult.ok).toBe(true);
      expect(calls).toEqual([
        {
          url: "/api/projects/proj-1/settings",
          method: "PATCH",
          body: JSON.stringify({ workerAutonomy: "autonomous" }),
        },
      ]);
      expect(store.settingsRev).toBe(5);
      expect(store.settings?.workerAutonomy).toBe("autonomous");

      // Monotonic revision handling: stale PATCH response cannot overwrite a newer WS revision
      store = applyM8Frame(store, {
        type: "m8_project_settings",
        revision: 7,
        settings: { ...legacySettings, workerAutonomy: "ask" },
      });
      expect(store.settingsRev).toBe(7);
      expect(store.settings?.workerAutonomy).toBe("ask");

      store = applySettingsSnapshot(store, {
        revision: 6,
        settings: { ...legacySettings, workerAutonomy: "autonomous" },
      });
      expect(store.settingsRev).toBe(7);
      expect(store.settings?.workerAutonomy).toBe("ask");
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Conflict (409) or server error shows reason and keeps previous value in both store and form
    const conflictError = new ApiClientError(
      409,
      "The limit cannot be lower than the number of occupied Task slots",
    );
    let storeBeforeConflict = applySettingsSnapshot(createInitialM8ProjectState("proj-1"), {
      revision: 8,
      settings: { ...legacySettings, workerAutonomy: "ask" },
    });
    const failedSave = await executeProjectSettingsSave({
      current: storeBeforeConflict.settings!,
      draft: {
        instructions: legacySettings.instructions,
        decisions: legacySettings.decisions,
        maxConcurrentTasks: "2",
        workerAutonomy: "autonomous",
      },
      onUpdateSettings: async () => {
        throw conflictError;
      },
    });
    expect(failedSave).toEqual({
      ok: false,
      error: "The limit cannot be lower than the number of occupied Task slots",
      previousWorkerAutonomy: "ask",
    });

    const formAfterConflict = applyProjectSettingsSaveResult(
      { ...createProjectSettingsFormState(storeBeforeConflict.settings), workerAutonomy: "autonomous", saving: true },
      failedSave,
    );
    expect(formAfterConflict.saving).toBe(false);
    expect(formAfterConflict.error).toBe(
      "The limit cannot be lower than the number of occupied Task slots",
    );
    expect(formAfterConflict.workerAutonomy).toBe("ask");
    expect(storeBeforeConflict.settings?.workerAutonomy).toBe("ask");

    // Demo stub (?demo=m8) supports toggling workerAutonomy and broadcasts m8_project_settings
    const stub = createM8StubRuntime();
    const receivedFrames: string[] = [];
    const disconnect = stub.connect(
      msg => {
        if (msg.type === "m8_project_settings") {
          receivedFrames.push(`${msg.revision}:${msg.settings.workerAutonomy}`);
        }
      },
      () => {},
    );
    try {
      const initialDemoSettings = await stub.m8.getProjectSettings("records");
      expect(resolveWorkerAutonomy(initialDemoSettings.settings)).toBe("ask");
      const emptyDemoSettings = await stub.m8.getProjectSettings("empty-repo");
      expect(emptyDemoSettings.settings.workerAutonomy).toBe("autonomous");
      expect(resolveWorkerAutonomy(emptyDemoSettings.settings)).toBe("autonomous");

      const updatedDemo = await stub.m8.updateProjectSettings("records", {
        workerAutonomy: "autonomous",
      });
      expect(updatedDemo.revision).toBeGreaterThan(initialDemoSettings.revision);
      expect(updatedDemo.settings.workerAutonomy).toBe("autonomous");
      expect(receivedFrames).toContain(`${updatedDemo.revision}:autonomous`);

      const revertedDemo = await stub.m8.updateProjectSettings("records", {
        workerAutonomy: "ask",
      });
      expect(revertedDemo.settings.workerAutonomy).toBe("ask");
    } finally {
      disconnect();
    }
  });

  it("marks earlier task_ready cards settled when a newer task_ready card exists for the same Task", () => {
    const sha = makeSha("6");
    const readyTask = makeWorkItem({
      id: "task-16",
      number: 16,
      state: "ready",
      candidateSha: sha,
      checks: {
        outcome: "partial",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        counts: { passed: 34, failed: 0, skipped: 2 },
      },
      hostCheck: {
        boundary: "host",
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        counts: { passed: 36, failed: 0, skipped: 0 },
      },
    });
    const earlierCard = conversationEntrySchema.parse({
      id: "ready-earlier",
      projectId: "proj-1",
      seq: 10,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: readyTask.id,
        taskNumber: 16,
        candidate: {
          baseSha: makeSha("1"),
          tipSha: sha,
          targetSha: makeSha("2"),
          candidateSha: sha,
          diffStat: " src/edit.ts | 2 +-",
          checks: {
            outcome: "partial",
            candidateSha: sha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: BASE_TIME,
            counts: { passed: 34, failed: 0, skipped: 2 },
          },
        },
      },
    }) as ConversationCardEntry;
    const newerCard = conversationEntrySchema.parse({
      id: "ready-newer",
      projectId: "proj-1",
      seq: 11,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: readyTask.id,
        taskNumber: 16,
        candidate: {
          baseSha: makeSha("1"),
          tipSha: sha,
          targetSha: makeSha("2"),
          candidateSha: sha,
          diffStat: " src/edit.ts | 2 +-",
          checks: {
            outcome: "partial",
            candidateSha: sha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: BASE_TIME,
            counts: { passed: 34, failed: 0, skipped: 2 },
          },
          hostCheck: {
            boundary: "host",
            outcome: "passed",
            candidateSha: sha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: BASE_TIME,
            counts: { passed: 36, failed: 0, skipped: 0 },
          },
        },
      },
    }) as ConversationCardEntry;

    const latestByWorkItem = getLatestReadyCardIdByWorkItem([earlierCard, newerCard]);
    expect(latestByWorkItem.get(readyTask.id)).toBe("ready-newer");

    const byId = new Map([[readyTask.id, readyTask]]);
    const earlierActions = deriveCardActions(earlierCard, byId, {
      latestReadyCardIdByWorkItem: latestByWorkItem,
    });
    expect(earlierActions.kind).toBe("task_ready");
    if (earlierActions.kind === "task_ready") {
      expect(earlierActions.isSettled).toBe(true);
      expect(earlierActions.canLand).toBe(false);
      expect(earlierActions.canRunHostCheck).toBe(false);
      expect(earlierActions.disabledReason).toBe("Superseded by a newer update");
    }

    const newerActions = deriveCardActions(newerCard, byId, {
      latestReadyCardIdByWorkItem: latestByWorkItem,
    });
    expect(newerActions.kind).toBe("task_ready");
    if (newerActions.kind === "task_ready") {
      expect(newerActions.isSettled).toBe(false);
      expect(newerActions.canLand).toBe(true);
      expect(newerActions.hostCheckPassedForCandidate).toBe(true);
      expect(newerActions.disabledReason).toBeNull();
    }
  });
});

describe("Task 14.6 M8 web review defect regressions", () => {
  const baseConversation: ProjectConversation = projectConversationSchema.parse({
    projectId: "proj-1",
    coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "idle" },
  });
  const baseSettings: ProjectSettings = projectSettingsSchema.parse({
    projectId: "proj-1",
    coordinatorProfileId: "default:claude",
    instructions: "Keep changes concise.",
    decisions: "",
    maxConcurrentTasks: 2,
  });
  const makeMsg = (id: string, seq: number, text: string): ConversationMessageEntry =>
    conversationEntrySchema.parse({
      id,
      projectId: "proj-1",
      seq,
      createdAt: BASE_TIME,
      kind: "message",
      message: { role: "user", text, anchors: [] },
    }) as ConversationMessageEntry;

  it("Item 1: sync failure clears syncing, replays/drops buffered frames so WS updates never freeze, and answer-question refresh keeps earlier pages", async () => {
    // 1a. Already-loaded project: reconnect sync fails while a live WS frame arrives
    let state = createInitialM8ProjectState("proj-1");
    state = beginM8Sync(state, 1);
    state = applyConversationSnapshot(
      state,
      {
        revision: 5,
        conversation: baseConversation,
        entries: [makeMsg("e2", 2, "second")],
        nextBeforeSeq: 2,
      },
      { syncId: 1 },
    );
    state = applySettingsSnapshot(state, { revision: 5, settings: baseSettings }, { syncId: 1 });
    state = applyWorkItemsSnapshot(
      state,
      {
        revision: 5,
        workItems: [makeWorkItem({ id: "t1", number: 1, state: "queued" })],
      },
      { syncId: 1 },
    );

    // Load an earlier page before answering a question
    state = applyConversationOlderPage(state, {
      revision: 5,
      conversation: baseConversation,
      entries: [makeMsg("e1", 1, "first-earlier")],
      nextBeforeSeq: null,
    });
    expect(state.entries.map(e => e.id)).toEqual(["e1", "e2"]);
    expect(state.nextBeforeSeq).toBeNull();

    // Non-destructive refresh after answering a question preserves earlier loaded page + nextBeforeSeq
    state = applyConversationRefresh(state, {
      revision: 6,
      conversation: baseConversation,
      entries: [makeMsg("e2", 2, "second"), makeMsg("e3", 3, "answer-msg")],
      nextBeforeSeq: 2,
    });
    expect(state.entries.map(e => e.id)).toEqual(["e1", "e2", "e3"]);
    expect(state.nextBeforeSeq).toBeNull();

    // Reconnect sync fails mid-flight after a rev 7 WS frame is buffered
    let lastError: string | null = null;
    let loading = false;
    let activeSyncId = 2;
    let rejectSync!: (err: Error) => void;
    const syncPromise = executeM8ProjectSync({
      projectId: "proj-1",
      syncId: 2,
      isCurrentSync: (_pid, id) => id === activeSyncId,
      fetchSnapshots: () =>
        new Promise<M8ProjectSyncSnapshots>((_resolve, reject) => {
          rejectSync = reject;
        }),
      updateState: (_pid, updater) => {
        state = updater(state);
      },
      setLoading: (_pid, nextLoading) => {
        loading = nextLoading;
      },
      setUnavailable: () => {},
      setError: (_pid, err) => {
        lastError = err;
      },
    });

    expect(state.syncing).toEqual({ conversation: true, settings: true, workItems: true });
    state = applyM8Frame(state, {
      type: "m8_work_item",
      revision: 7,
      workItem: makeWorkItem({ id: "t1", number: 1, state: "working" }),
    });
    expect(state.bufferedFrames).toHaveLength(1);

    rejectSync(new Error("Backend 500"));
    await syncPromise;

    expect(loading).toBe(false);
    expect(lastError as string | null).toBe("Backend 500");
    expect(state.syncing).toEqual({ conversation: false, settings: false, workItems: false });
    expect(state.bufferedFrames).toHaveLength(0);
    // Buffered rev 7 frame was replayed
    expect(state.workItems[0]?.state).toBe("working");

    // Subsequent live WS frame at rev 8 applies immediately (not frozen/dropped)
    state = applyM8Frame(state, {
      type: "m8_work_item",
      revision: 8,
      workItem: makeWorkItem({ id: "t1", number: 1, state: "ready" }),
    });
    expect(state.workItems[0]?.state).toBe("ready");

    // 1b. Initial unloaded project sync failure clears syncing and drops buffered frames (no ghost state)
    let fresh = createInitialM8ProjectState("proj-1");
    fresh = beginM8Sync(fresh, 1);
    fresh = applyM8Frame(fresh, {
      type: "m8_conversation",
      revision: 3,
      conversation: baseConversation,
    });
    expect(fresh.bufferedFrames).toHaveLength(1);
    fresh = abortM8Sync(fresh, 1);
    expect(fresh.syncing).toEqual({ conversation: false, settings: false, workItems: false });
    expect(fresh.bufferedFrames).toHaveLength(0);
    expect(fresh.conversation).toBeNull();
  });

  it("Item 2: monotonic revision guards prevent REST snapshots from rolling back newer WS frames, and overlapping syncs never race", async () => {
    let state = createInitialM8ProjectState("proj-1");
    state = applyConversationSnapshot(state, {
      revision: 5,
      conversation: baseConversation,
      entries: [makeMsg("e1", 1, "initial")],
      nextBeforeSeq: null,
    });
    state = applyWorkItemsSnapshot(state, {
      revision: 5,
      workItems: [makeWorkItem({ id: "t1", number: 1, state: "queued" })],
    });

    // Live WS advances workItem to working (rev 6) and conversation to running + e2 (rev 6)
    state = applyM8Frame(state, {
      type: "m8_work_item",
      revision: 6,
      workItem: makeWorkItem({ id: "t1", number: 1, state: "working" }),
    });
    state = applyM8Frame(state, {
      type: "m8_conversation",
      revision: 6,
      conversation: {
        projectId: "proj-1",
        coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "running" },
      },
    });
    state = applyM8Frame(state, {
      type: "m8_conversation_entry",
      revision: 6,
      entry: makeMsg("e2", 2, "live-ws-entry"),
    });
    expect(state.workItems[0]?.state).toBe("working");
    expect(state.conversation?.coordinator?.status).toBe("running");

    // Older REST snapshots at rev 5 must NOT roll back working -> queued or drop e2
    state = applyWorkItemsSnapshot(state, {
      revision: 5,
      workItems: [makeWorkItem({ id: "t1", number: 1, state: "queued" })],
    });
    state = applyConversationSnapshot(state, {
      revision: 5,
      conversation: baseConversation,
      entries: [makeMsg("e1", 1, "initial")],
      nextBeforeSeq: null,
    });
    expect(state.workItems[0]?.state).toBe("working");
    expect(state.conversation?.coordinator?.status).toBe("running");
    expect(state.entries.map(e => e.id)).toEqual(["e1", "e2"]);

    // Overlapping executeM8ProjectSync calls: sync #1 resolves late with older state after sync #2 wins
    let activeSyncId = 0;
    let error: string | null = null;
    let resolveSync1!: (val: M8ProjectSyncSnapshots) => void;
    let resolveSync2!: (val: M8ProjectSyncSnapshots) => void;

    activeSyncId = 10;
    const sync1 = executeM8ProjectSync({
      projectId: "proj-1",
      syncId: 10,
      isCurrentSync: (_pid, id) => id === activeSyncId,
      fetchSnapshots: () =>
        new Promise<M8ProjectSyncSnapshots>(resolve => {
          resolveSync1 = resolve;
        }),
      updateState: (_pid, updater) => {
        state = updater(state);
      },
      setLoading: () => {},
      setUnavailable: () => {},
      setError: (_pid, err) => {
        error = err;
      },
    });

    activeSyncId = 11;
    const sync2 = executeM8ProjectSync({
      projectId: "proj-1",
      syncId: 11,
      isCurrentSync: (_pid, id) => id === activeSyncId,
      fetchSnapshots: () =>
        new Promise<M8ProjectSyncSnapshots>(resolve => {
          resolveSync2 = resolve;
        }),
      updateState: (_pid, updater) => {
        state = updater(state);
      },
      setLoading: () => {},
      setUnavailable: () => {},
      setError: (_pid, err) => {
        error = err;
      },
    });

    resolveSync2({
      conversation: {
        revision: 12,
        conversation: {
          projectId: "proj-1",
          coordinator: { profileId: "default:claude", sessionId: "coord-1", status: "idle" },
        },
        entries: [makeMsg("e1", 1, "initial"), makeMsg("e2", 2, "live-ws-entry")],
        nextBeforeSeq: null,
      },
      settings: { revision: 12, settings: { ...baseSettings, instructions: "rev-12" } },
      workItems: {
        revision: 12,
        workItems: [makeWorkItem({ id: "t1", number: 1, state: "ready" })],
      },
    });
    await sync2;
    expect(state.workItems[0]?.state).toBe("ready");
    expect(state.settings?.instructions).toBe("rev-12");

    // Stale sync #1 resolves late (even with a bogus higher/lower rev) — request-id guard ignores it
    resolveSync1({
      conversation: {
        revision: 9,
        conversation: baseConversation,
        entries: [makeMsg("e1", 1, "initial")],
        nextBeforeSeq: null,
      },
      settings: { revision: 9, settings: { ...baseSettings, instructions: "stale-rev-9" } },
      workItems: {
        revision: 9,
        workItems: [makeWorkItem({ id: "t1", number: 1, state: "queued" })],
      },
    });
    await sync1;
    expect(state.workItems[0]?.state).toBe("ready");
    expect(state.settings?.instructions).toBe("rev-12");
    expect(error).toBeNull();
  });

  it("Item 4: historical task_failed cards settle when superseded by a later ready/landed/failed card or when the Task is no longer failed", () => {
    const sha = makeSha("d");
    const failedCard1 = conversationEntrySchema.parse({
      id: "fail-1",
      projectId: "proj-1",
      seq: 10,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "t1",
        taskNumber: 1,
        detail: "First attempt failed during setup.",
      },
    }) as ConversationCardEntry;

    // 4a. Task recovered to ready (even without a newer card in view): failed card is settled & Discard is inactive
    const recoveredReadyTask = makeWorkItem({ id: "t1", number: 1, state: "ready", candidateSha: sha });
    const afterRecovery = deriveCardActions(
      failedCard1,
      new Map([[recoveredReadyTask.id, recoveredReadyTask]]),
    );
    expect(afterRecovery.kind).toBe("task_failed");
    if (afterRecovery.kind === "task_failed") {
      expect(afterRecovery.isSettled).toBe(true);
      expect(afterRecovery.canDiscard).toBe(false);
    }

    // 4b. Task failed a second time: earlier task_failed card is superseded and settled; latest stays active
    const failedCard2 = conversationEntrySchema.parse({
      id: "fail-2",
      projectId: "proj-1",
      seq: 14,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "t1",
        taskNumber: 1,
        detail: "Second attempt failed tests.",
      },
    }) as ConversationCardEntry;
    const stillFailedTask = makeWorkItem({ id: "t1", number: 1, state: "failed" });
    const mapsTwoFailures = deriveCardSupersedingMaps([failedCard1, failedCard2]);
    expect(getLatestOutcomeCardIdByWorkItem([failedCard1, failedCard2]).get("t1")).toBe("fail-2");

    const earlierFailActions = deriveCardActions(
      failedCard1,
      new Map([[stillFailedTask.id, stillFailedTask]]),
      mapsTwoFailures,
    );
    expect(earlierFailActions.kind).toBe("task_failed");
    if (earlierFailActions.kind === "task_failed") {
      expect(earlierFailActions.isSettled).toBe(true);
      expect(earlierFailActions.canDiscard).toBe(false);
    }

    const latestFailActions = deriveCardActions(
      failedCard2,
      new Map([[stillFailedTask.id, stillFailedTask]]),
      mapsTwoFailures,
    );
    expect(latestFailActions.kind).toBe("task_failed");
    if (latestFailActions.kind === "task_failed") {
      expect(latestFailActions.isSettled).toBe(false);
      expect(latestFailActions.canDiscard).toBe(true);
    }

    // 4c. Superseded by a later task_landed card
    const landedCard = conversationEntrySchema.parse({
      id: "landed-1",
      projectId: "proj-1",
      seq: 20,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_landed",
        workItemId: "t1",
        taskNumber: 1,
        candidateSha: sha,
        targetBranch: "main",
      },
    }) as ConversationCardEntry;
    const mapsLanded = deriveCardSupersedingMaps([failedCard1, landedCard]);
    const supersededByLanded = deriveCardActions(
      failedCard1,
      new Map([[stillFailedTask.id, stillFailedTask]]),
      mapsLanded,
    );
    expect(supersededByLanded.isSettled).toBe(true);
    expect(supersededByLanded.kind === "task_failed" && supersededByLanded.canDiscard).toBe(false);
  });

  it("Item 5: historical task_base_behind cards are superseded by later ready/base-behind cards and never revive after a later land", () => {
    const sha1 = makeSha("a");
    const sha2 = makeSha("b");
    const readyCard1 = conversationEntrySchema.parse({
      id: "ready-1",
      projectId: "proj-1",
      seq: 10,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "t1",
        taskNumber: 1,
        candidate: {
          baseSha: makeSha("1"),
          tipSha: sha1,
          targetSha: makeSha("2"),
          candidateSha: sha1,
          diffStat: " a.ts | 1 +",
          checks: { outcome: "unavailable", candidateSha: sha1 },
        },
      },
    }) as ConversationCardEntry;
    const baseBehind1 = conversationEntrySchema.parse({
      id: "behind-1",
      projectId: "proj-1",
      seq: 11,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_base_behind",
        workItemId: "t1",
        taskNumber: 1,
        targetBranch: "main",
        targetSha: makeSha("3"),
        commitsBehind: 1,
      },
    }) as ConversationCardEntry;
    const readyCard2 = conversationEntrySchema.parse({
      id: "ready-2",
      projectId: "proj-1",
      seq: 12,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "t1",
        taskNumber: 1,
        candidate: {
          baseSha: makeSha("1"),
          tipSha: sha2,
          targetSha: makeSha("3"),
          candidateSha: sha2,
          diffStat: " a.ts | 1 +",
          checks: { outcome: "unavailable", candidateSha: sha2 },
        },
      },
    }) as ConversationCardEntry;
    const baseBehind2 = conversationEntrySchema.parse({
      id: "behind-2",
      projectId: "proj-1",
      seq: 13,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_base_behind",
        workItemId: "t1",
        taskNumber: 1,
        targetBranch: "main",
        targetSha: makeSha("4"),
        commitsBehind: 2,
      },
    }) as ConversationCardEntry;

    // Task #1 is ready and baseBehindBy = 2 after a later land
    const taskBehindAgain = makeWorkItem({
      id: "t1",
      number: 1,
      state: "ready",
      candidateSha: sha2,
      baseBehindBy: 2,
    });
    const byId = new Map([[taskBehindAgain.id, taskBehindAgain]]);

    // Even before behind-2 arrives, ready-2 superseded behind-1 so behind-1 does NOT revive
    const mapsBeforeSecondBehind = deriveCardSupersedingMaps([readyCard1, baseBehind1, readyCard2]);
    expect(getLatestBaseBehindCardIdByWorkItem([readyCard1, baseBehind1, readyCard2]).get("t1")).toBe(
      "ready-2",
    );
    const oldBehindBefore = deriveCardActions(baseBehind1, byId, mapsBeforeSecondBehind);
    expect(oldBehindBefore.isSettled).toBe(true);
    expect(oldBehindBefore.kind === "task_base_behind" && oldBehindBefore.canRebaseRetest).toBe(
      false,
    );

    // Once behind-2 arrives, behind-1 stays settled and only behind-2 is active
    const mapsWithSecondBehind = deriveCardSupersedingMaps([
      readyCard1,
      baseBehind1,
      readyCard2,
      baseBehind2,
    ]);
    const oldBehindAfter = deriveCardActions(baseBehind1, byId, mapsWithSecondBehind);
    expect(oldBehindAfter.isSettled).toBe(true);
    expect(oldBehindAfter.kind === "task_base_behind" && oldBehindAfter.canRebaseRetest).toBe(
      false,
    );

    const latestBehind = deriveCardActions(baseBehind2, byId, mapsWithSecondBehind);
    expect(latestBehind.isSettled).toBe(false);
    expect(latestBehind.kind === "task_base_behind" && latestBehind.canRebaseRetest).toBe(true);
  });

  it("Item 6: coordinator success notice is shown only on actual update, never on confirmation_required", () => {
    expect(resolveCoordinatorSuccessNotice("confirmation_required", "update")).toBeNull();
    expect(resolveCoordinatorSuccessNotice("confirmation_required", "switch")).toBeNull();
    expect(resolveCoordinatorSuccessNotice("noop", "update")).toBeNull();
    expect(resolveCoordinatorSuccessNotice(undefined, "update")).toBeNull();
    expect(resolveCoordinatorSuccessNotice("updated", "update")).toBe("Coordinator updated.");
    expect(resolveCoordinatorSuccessNotice("updated", "switch")).toBe(
      "Coordinator provider switched.",
    );
  });

  it("Item 7: TaskDetailState guards revisions, clears errors on background refresh success, and drops late failures from other Tasks", async () => {
    const taskA = makeWorkItem({ id: "task-a", number: 1, state: "working", title: "Task A" });
    const taskB = makeWorkItem({ id: "task-b", number: 2, state: "ready", title: "Task B" });

    let detailState: TaskDetailState = createInitialTaskDetailState();
    const latestReq = new Map<string, number>();
    const acceptedRev = new Map<string, number>();

    // Open Task A
    detailState = selectTaskDetail(detailState, "proj-1", "task-a");

    // 7a. Older response (rev 4, req 1) resolves AFTER newer response (rev 6, req 2) -> must NOT overwrite rev 6
    let resolveReq1!: (val: {
      revision: number;
      workItem: WorkItem;
      messages: [];
      cards: [];
      diff: string;
    }) => void;
    let resolveReq2!: (val: {
      revision: number;
      workItem: WorkItem;
      messages: [];
      cards: [];
      diff: string;
    }) => void;

    latestReq.set(makeTaskDetailKey("proj-1", "task-a"), 1);
    const req1 = executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-a",
      requestId: 1,
      showLoading: true,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      getAcceptedRevision: k => acceptedRev.get(k) ?? -1,
      recordAcceptedRevision: (k, rev) => {
        acceptedRev.set(k, rev);
      },
      fetchDetail: () => new Promise(resolve => { resolveReq1 = resolve; }),
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });

    latestReq.set(makeTaskDetailKey("proj-1", "task-a"), 2);
    const req2 = executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-a",
      requestId: 2,
      showLoading: false,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      getAcceptedRevision: k => acceptedRev.get(k) ?? -1,
      recordAcceptedRevision: (k, rev) => {
        acceptedRev.set(k, rev);
      },
      fetchDetail: () => new Promise(resolve => { resolveReq2 = resolve; }),
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });

    resolveReq2({ revision: 6, workItem: taskA, messages: [], cards: [], diff: "diff-rev-6" });
    await req2;
    expect(detailState.detailsByTaskKey.get("proj-1:task-a")?.diff).toBe("diff-rev-6");

    resolveReq1({ revision: 4, workItem: taskA, messages: [], cards: [], diff: "stale-diff-rev-4" });
    await req1;
    expect(detailState.detailsByTaskKey.get("proj-1:task-a")?.diff).toBe("diff-rev-6");

    // 7b. A foreground error is cleared when a subsequent background refresh (showLoading: false) succeeds
    latestReq.set(makeTaskDetailKey("proj-1", "task-a"), 3);
    await executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-a",
      requestId: 3,
      showLoading: true,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      fetchDetail: async () => {
        throw new Error("Temporary failure");
      },
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });
    expect(detailState.error).toBe("Temporary failure");

    latestReq.set(makeTaskDetailKey("proj-1", "task-a"), 4);
    await executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-a",
      requestId: 4,
      showLoading: false,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      fetchDetail: async () => ({
        revision: 7,
        workItem: taskA,
        messages: [],
        cards: [],
        diff: "diff-rev-7",
      }),
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });
    expect(detailState.error).toBeNull();
    expect(detailState.detailsByTaskKey.get("proj-1:task-a")?.diff).toBe("diff-rev-7");

    // 7c. Late failure from Task A after switching to Task B must NOT land on Task B
    let rejectTaskALate!: (err: Error) => void;
    latestReq.set(makeTaskDetailKey("proj-1", "task-a"), 5);
    const lateA = executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-a",
      requestId: 5,
      showLoading: false,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      fetchDetail: () => new Promise((_resolve, reject) => { rejectTaskALate = reject; }),
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });

    // User switches to Task B and loads it cleanly
    detailState = selectTaskDetail(detailState, "proj-1", "task-b");
    latestReq.set(makeTaskDetailKey("proj-1", "task-b"), 6);
    await executeTaskDetailLoad({
      projectId: "proj-1",
      taskId: "task-b",
      requestId: 6,
      showLoading: true,
      isLatestRequest: (k, id) => latestReq.get(k) === id,
      fetchDetail: async () => ({
        revision: 8,
        workItem: taskB,
        messages: [],
        cards: [],
        diff: "diff-task-b",
      }),
      updateDetailState: updater => {
        detailState = updater(detailState);
      },
      onWorkItem: () => {},
    });
    expect(detailState.error).toBeNull();

    // Task A's in-flight request fails late -> Task B remains error-free
    rejectTaskALate(new Error("Task A blew up"));
    await lateA;
    expect(detailState.selectedTaskKey).toBe("proj-1:task-b");
    expect(detailState.error).toBeNull();
  });

  it("Item 9: reassignTargets excludes Tasks with hostCheckRunning and open select resolves away stale targets", () => {
    const task1 = makeWorkItem({ id: "t1", number: 1, state: "working" });
    const task2HostRunning = makeWorkItem({
      id: "t2",
      number: 2,
      state: "ready",
      hostCheckRunning: true,
    });
    const task3Ready = makeWorkItem({ id: "t3", number: 3, state: "ready" });

    const routeCard = conversationEntrySchema.parse({
      id: "route-1",
      projectId: "proj-1",
      seq: 5,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_routed",
        workItemId: "t1",
        taskNumber: 1,
        messageId: "m1",
        workItemMessageId: "wm1",
        delivery: "queued",
      },
    }) as ConversationCardEntry;

    // Only t2 (hostCheckRunning) is present -> no Task reassign targets, but queued person route can still move to Coordinator
    const onlyHostRunning = deriveCardActions(
      routeCard,
      new Map([
        [task1.id, task1],
        [task2HostRunning.id, task2HostRunning],
      ]),
    );
    expect(onlyHostRunning.kind).toBe("task_routed");
    if (onlyHostRunning.kind === "task_routed") {
      expect(onlyHostRunning.reassignTargets).toHaveLength(0);
      expect(onlyHostRunning.canReassignToCoordinator).toBe(true);
      expect(onlyHostRunning.canReassign).toBe(true);
    }

    // A non-person route (source: "coordinator") with only hostCheckRunning Tasks cannot reassign
    const coordRouteCard: ConversationCardEntry = {
      ...routeCard,
      card: { ...routeCard.card, source: "coordinator" },
    } as ConversationCardEntry;
    const coordOnlyHostRunning = deriveCardActions(
      coordRouteCard,
      new Map([
        [task1.id, task1],
        [task2HostRunning.id, task2HostRunning],
      ]),
    );
    expect(coordOnlyHostRunning.kind).toBe("task_routed");
    if (coordOnlyHostRunning.kind === "task_routed") {
      expect(coordOnlyHostRunning.reassignTargets).toHaveLength(0);
      expect(coordOnlyHostRunning.canReassignToCoordinator).toBe(false);
      expect(coordOnlyHostRunning.canReassign).toBe(false);
    }

    // With t2 (hostCheckRunning) and t3 (eligible) -> only t3 appears
    const withEligible = deriveCardActions(
      routeCard,
      new Map([
        [task1.id, task1],
        [task2HostRunning.id, task2HostRunning],
        [task3Ready.id, task3Ready],
      ]),
    );
    expect(withEligible.kind).toBe("task_routed");
    if (withEligible.kind === "task_routed") {
      expect(withEligible.reassignTargets.map(t => t.id)).toEqual(["t3"]);
      expect(resolveReassignTargetId("t2", withEligible.reassignTargets)).toBe("t3");
      expect(resolveReassignTargetId("t3", withEligible.reassignTargets)).toBe("t3");
      expect(resolveReassignTargetId("t2", [])).toBe("");
    }
  });

  it("Item 10: uncleared ready_overdue stall card stays unsettled and superseded task_ready confirmation boxes close", () => {
    const sha = makeSha("e");
    const readyPartialTask = makeWorkItem({
      id: "t1",
      number: 1,
      state: "ready",
      candidateSha: sha,
      checks: {
        outcome: "partial",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: BASE_TIME,
        counts: { passed: 10, failed: 0, skipped: 2 },
      },
    });
    const stallCard = conversationEntrySchema.parse({
      id: "stall-ready",
      projectId: "proj-1",
      seq: 15,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_stalled",
        workItemId: "t1",
        taskNumber: 1,
        reason: "ready_overdue",
        since: BASE_TIME,
      },
    }) as ConversationCardEntry;

    // Uncleared ready_overdue on a ready Task is NOT settled
    const activeStall = deriveCardActions(
      stallCard,
      new Map([[readyPartialTask.id, readyPartialTask]]),
    );
    expect(activeStall.kind).toBe("task_stalled");
    expect(activeStall.isSettled).toBe(false);

    // Cleared ready_overdue IS settled
    const clearedStall = deriveCardActions(
      {
        ...stallCard,
        card: {
          ...(stallCard.card as Extract<ConversationCardEntry["card"], { kind: "task_stalled" }>),
          clearedAt: BASE_TIME,
        },
      },
      new Map([[readyPartialTask.id, readyPartialTask]]),
    );
    expect(clearedStall.isSettled).toBe(true);

    // Land & host-check confirmation boxes close when the ready card is settled/superseded
    const pendingLand = getInitialLandConfirmation(readyPartialTask.checks, sha);
    const pendingHost = createHostCheckConfirmation(readyPartialTask, sha);
    expect(pendingLand).not.toBeNull();
    expect(pendingHost).not.toBeNull();
    expect(
      resolveVisibleLandConfirmation(pendingLand, readyPartialTask, sha, { isCardSettled: false }),
    ).not.toBeNull();
    expect(
      resolveVisibleHostCheckConfirmation(pendingHost, readyPartialTask, sha, {
        isCardSettled: false,
      }),
    ).not.toBeNull();
    expect(
      resolveVisibleLandConfirmation(pendingLand, readyPartialTask, sha, { isCardSettled: true }),
    ).toBeNull();
    expect(
      resolveVisibleHostCheckConfirmation(pendingHost, readyPartialTask, sha, {
        isCardSettled: true,
      }),
    ).toBeNull();
  });
});

describe("M9.1 Task evidence (15.3)", () => {
  it("chooses the right diff-flag chip and tone for existingTestsModified true, false, and absent", () => {
    // 1. existingTestsModified: true -> amber "Existing tests modified"
    expect(
      getActiveDiffFlags({
        testsChanged: true,
        existingTestsModified: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      }),
    ).toEqual([
      { key: "existingTestsModified", label: "Existing tests modified", tone: "warning" },
    ]);

    // 2. testsChanged: true with existingTestsModified: false -> neutral "Tests added"
    expect(
      getActiveDiffFlags({
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: true,
      }),
    ).toEqual([
      { key: "testsAdded", label: "Tests added", tone: "neutral" },
      { key: "dependencyFilesChanged", label: "Dependency files changed", tone: "warning" },
    ]);

    // 3. Field absent (legacy candidate) -> amber "Tests changed"
    expect(
      getActiveDiffFlags({
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      }),
    ).toEqual([{ key: "testsChanged", label: "Tests changed", tone: "warning" }]);

    // 4. testsChanged: false and existingTestsModified: false -> no test chip
    expect(
      getActiveDiffFlags({
        testsChanged: false,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      }),
    ).toEqual([]);
  });

  it("formats conflict-marker failure text, truncates long file lists with a count, and keeps land_refused unchanged", () => {
    const tipSha = makeSha("b");
    const single = formatConflictMarkersFailure({
      tipSha,
      files: ["src/records.ts"],
    });
    expect(single).toEqual({
      tipSha,
      totalCount: 1,
      headline: "Conflict markers were left in 1 file",
      visibleFiles: ["src/records.ts"],
      hiddenCount: 0,
      overflowLabel: null,
    });

    const exactLimitFiles = Array.from(
      { length: MAX_VISIBLE_CONFLICT_MARKER_FILES },
      (_, i) => `src/f${i + 1}.ts`,
    );
    const atLimit = formatConflictMarkersFailure({ tipSha, files: exactLimitFiles });
    expect(atLimit.totalCount).toBe(MAX_VISIBLE_CONFLICT_MARKER_FILES);
    expect(atLimit.visibleFiles).toEqual(exactLimitFiles);
    expect(atLimit.hiddenCount).toBe(0);
    expect(atLimit.overflowLabel).toBeNull();

    const longFiles = Array.from({ length: 8 }, (_, i) => `src/module-${i + 1}.ts`);
    const truncated = formatConflictMarkersFailure({ tipSha, files: longFiles });
    expect(truncated.totalCount).toBe(8);
    expect(truncated.headline).toBe("Conflict markers were left in 8 files");
    expect(truncated.visibleFiles).toEqual(longFiles.slice(0, MAX_VISIBLE_CONFLICT_MARKER_FILES));
    expect(truncated.hiddenCount).toBe(3);
    expect(truncated.overflowLabel).toBe("+3 more files");

    const oneMore = formatConflictMarkersFailure({ tipSha, files: longFiles.slice(0, 6) });
    expect(oneMore.hiddenCount).toBe(1);
    expect(oneMore.overflowLabel).toBe("+1 more file");

    // Card identification and TaskPanel active-failure resolution
    const failedTask = makeWorkItem({ id: "t-cm", number: 20, state: "failed" });
    const conflictCard = conversationEntrySchema.parse({
      id: "card-cm",
      projectId: "proj-1",
      seq: 10,
      createdAt: BASE_TIME,
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: failedTask.id,
        taskNumber: 20,
        detail: "Unresolved conflict markers detected.",
        failure: {
          kind: "conflict_markers",
          tipSha,
          files: longFiles,
        },
      },
    }) as ConversationCardEntry;

    expect(isConflictMarkersCard(conflictCard.card)).toBe(true);
    expect(isLandRefusedCard(conflictCard.card)).toBe(false);

    const cardActions = deriveCardActions(
      conflictCard,
      new Map([[failedTask.id, failedTask]]),
      deriveCardSupersedingMaps([conflictCard]),
    );
    expect(cardActions).toEqual({
      kind: "task_failed",
      isSettled: false,
      canDiscard: true,
      isLandRefused: false,
      candidateSha: null,
      canInspectLand: false,
    });
    const taskActions = getWorkItemActions(failedTask);
    expect(taskActions.canLand).toBe(false);
    expect(taskActions.canRunHostCheck).toBe(false);

    const active = getActiveConflictMarkersFailure(failedTask, [conflictCard]);
    expect(active?.entryId).toBe("card-cm");
    expect(active?.summary.headline).toBe("Conflict markers were left in 8 files");
    expect(active?.summary.overflowLabel).toBe("+3 more files");

    // Superseded by a later task_ready card or recovered Task state clears the active failure
    const readyTask = makeWorkItem({
      id: "t-cm",
      number: 20,
      state: "ready",
      candidateSha: makeSha("c"),
    });
    expect(getActiveConflictMarkersFailure(readyTask, [conflictCard])).toBeNull();
  });

  it("classifies and labels blocked dependency waits under needs_you while keeping unblocked waits under up_next", () => {
    const plainWaitTask = makeWorkItem({
      id: "dep-plain",
      number: 5,
      state: "waiting",
      wait: {
        reason: "dependency",
        detail: "Waiting for #1 to land",
        owner: { kind: "work_item", workItemId: "task-1" },
        since: BASE_TIME,
        nextCheckAt: BASE_TIME,
      },
    });
    expect(getWorkItemDependencyBlocker(plainWaitTask)).toBeNull();
    expect(classifyWorkItemGroup(plainWaitTask)).toBe("up_next");
    expect(getWorkItemStatusMeta(plainWaitTask)).toEqual({
      label: "Waiting on task",
      tone: "neutral",
      sublabel: "Waiting for #1 to land",
    });

    const states = ["failed", "cancelled", "discarded"] as const;
    const blockedTasks = states.map((blockerState, idx) =>
      makeWorkItem({
        id: `dep-blocked-${blockerState}`,
        number: 30 + idx,
        state: "waiting",
        wait: {
          reason: "dependency",
          detail: "Waiting for #11 to land",
          owner: { kind: "work_item", workItemId: `prereq-${idx}` },
          since: BASE_TIME,
          nextCheckAt: BASE_TIME,
          blocker: {
            workItemId: `prereq-${idx}`,
            taskNumber: 11 + idx,
            state: blockerState,
          },
        },
      }),
    );

    for (const [idx, task] of blockedTasks.entries()) {
      const state = states[idx]!;
      const taskNumber = 11 + idx;
      const blocker = getWorkItemDependencyBlocker(task);
      expect(blocker).toEqual({ workItemId: `prereq-${idx}`, taskNumber, state });
      expect(classifyWorkItemGroup(task)).toBe("needs_you");
      expect(getWorkItemStatusMeta(task)).toEqual({
        label: "Blocked",
        tone: "warning",
        sublabel: `Blocked by #${taskNumber} (${state})`,
      });
      expect(formatBlockedDependencySublabel(blocker!)).toBe(
        `Blocked by #${taskNumber} (${state})`,
      );
      expect(formatBlockedDependencyDetail(blocker!)).toBe(
        state === "failed"
          ? `Prerequisite #${taskNumber} failed.`
          : `Prerequisite #${taskNumber} was ${state}.`,
      );
    }

    const grouped = groupWorkItemsForSidebar([plainWaitTask, ...blockedTasks]);
    expect(grouped.needsYou.map(t => t.id)).toEqual(blockedTasks.map(t => t.id));
    expect(grouped.working).toEqual([]);
    expect(grouped.upNext.map(t => t.id)).toEqual(["dep-plain"]);
    expect(grouped.attentionCount).toBe(3);
  });

  it("includes M9.1 fixtures in ?demo=m8 stub (existing tests modified, tests added, conflict markers, blocked dependency)", async () => {
    const stub = createM8StubRuntime();
    const [listRes, convRes, detail18, detail19, detail20, detail21] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getConversation("records"),
      stub.m8.getWorkItemDetail("records", "task-18"),
      stub.m8.getWorkItemDetail("records", "task-19"),
      stub.m8.getWorkItemDetail("records", "task-20"),
      stub.m8.getWorkItemDetail("records", "task-21"),
    ]);

    expect(detail18.workItem.state).toBe("ready");
    if (detail18.workItem.state === "ready") {
      expect(getActiveDiffFlags(detail18.workItem.diffFlags)).toEqual([
        { key: "existingTestsModified", label: "Existing tests modified", tone: "warning" },
      ]);
    }

    expect(detail19.workItem.state).toBe("ready");
    if (detail19.workItem.state === "ready") {
      expect(getActiveDiffFlags(detail19.workItem.diffFlags)).toEqual([
        { key: "testsAdded", label: "Tests added", tone: "neutral" },
      ]);
    }

    expect(detail20.workItem.state).toBe("failed");
    const activeCm = getActiveConflictMarkersFailure(detail20.workItem, detail20.cards);
    expect(activeCm).not.toBeNull();
    expect(activeCm?.summary.headline).toBe("Conflict markers were left in 2 files");
    expect(activeCm?.summary.visibleFiles).toEqual(["src/records.ts", "test/records.test.ts"]);
    expect(
      convRes.entries.some(
        entry =>
          entry.kind === "card" &&
          isConflictMarkersCard(entry.card) &&
          entry.card.workItemId === "task-20",
      ),
    ).toBe(true);

    expect(detail21.workItem.state).toBe("waiting");
    const blocker21 = getWorkItemDependencyBlocker(detail21.workItem);
    expect(blocker21).toEqual({ workItemId: "task-11", taskNumber: 11, state: "cancelled" });
    const grouped = groupWorkItemsForSidebar(listRes.workItems);
    expect(grouped.needsYou.some(item => item.id === "task-21")).toBe(true);
    expect(grouped.working.some(item => item.id === "task-21")).toBe(false);
  });
});

describe("M9.2 falsification block, autoFalsify settings, and demo fixtures (15.5)", () => {
  it("buildFalsificationViewModel handles absent, completed, mixed, declined, skipped, error, and landed state", () => {
    expect(buildFalsificationViewModel(undefined)).toBeNull();

    const completedPositive = buildFalsificationViewModel({
      outcome: "completed",
      counts: { falsified: 2, unfalsified: 0, error: 0, missing: 0 },
      finishedAt: "2026-12-03T10:00:00.000Z",
      cases: [
        {
          file: "test/links.test.ts",
          name: "formats stable record permalinks",
          verdict: "falsified",
        },
        {
          file: "test/lookup.test.ts",
          name: "matches exact record ID",
          caseName: "exact match",
          verdict: "falsified",
        },
      ],
    });
    expect(completedPositive).not.toBeNull();
    expect(completedPositive!.tone).toBe("positive");
    expect(completedPositive!.isProvisional).toBe(true);
    expect(completedPositive!.provisionalLabel).toBe("Candidate result");
    expect(completedPositive!.countsSummary).toBe(
      "2 falsified · 0 still passing · 0 errored · 0 missing",
    );
    expect(completedPositive!.casesSummary).toBe("2 cases");
    expect(completedPositive!.cases).toHaveLength(2);

    const completedMixed = buildFalsificationViewModel({
      outcome: "completed",
      counts: { falsified: 1, unfalsified: 1, error: 1, missing: 1 },
      finishedAt: "2026-12-03T10:05:00.000Z",
      cases: [
        {
          file: "test/export.test.ts",
          name: "includes export header metadata",
          verdict: "unfalsified",
        },
      ],
    });
    expect(completedMixed!.tone).toBe("warning");
    expect(completedMixed!.casesSummary).toBe("1 case");
    expect(completedMixed!.countsSummary).toBe(
      formatFalsificationCounts({ falsified: 1, unfalsified: 1, error: 1, missing: 1 }),
    );

    const declined = buildFalsificationViewModel({
      outcome: "declined",
      reason: "Working tree has multiple candidate base commits",
      counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
      finishedAt: "2026-12-03T10:06:00.000Z",
      cases: [],
    });
    expect(declined!.tone).toBe("warning");
    expect(declined!.reason).toBe("Working tree has multiple candidate base commits");
    expect(declined!.casesSummary).toBeNull();

    const skipped = buildFalsificationViewModel({
      outcome: "skipped",
      reason: "autoFalsify disabled in project settings",
      counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
      finishedAt: "2026-12-03T10:07:00.000Z",
      cases: [],
    });
    expect(skipped!.tone).toBe("neutral");

    const errored = buildFalsificationViewModel(
      {
        outcome: "error",
        reason: "Confined base worktree failed to boot",
        counts: { falsified: 0, unfalsified: 0, error: 2, missing: 0 },
        finishedAt: "2026-12-03T10:08:00.000Z",
        cases: [],
      },
      { isLanded: true },
    );
    expect(errored!.tone).toBe("danger");
    expect(errored!.isProvisional).toBe(false);
    expect(errored!.provisionalLabel).toBeNull();
  });

  it("autoFalsify settings default to false when absent and round-trip through PATCH and rollback", async () => {
    expect(DEFAULT_AUTO_FALSIFY).toBe(false);
    expect(resolveAutoFalsify(undefined)).toBe(false);
    expect(resolveAutoFalsify({})).toBe(false);
    expect(resolveAutoFalsify({ autoFalsify: true })).toBe(true);
    expect(resolveAutoFalsify({ autoFalsify: false })).toBe(false);

    const stub = createM8StubRuntime();
    const emptyProjRes = await stub.m8.getProjectSettings("empty-repo");
    expect(emptyProjRes.settings.autoFalsify).toBeUndefined();

    const emptyForm = createProjectSettingsFormState(emptyProjRes.settings);
    expect(emptyForm.autoFalsify).toBe(false);
    expect(
      buildProjectSettingsPatch(emptyProjRes.settings, { ...emptyForm, autoFalsify: true }),
    ).toEqual({ ok: true, patch: { autoFalsify: true } });

    const recordsRes = await stub.m8.getProjectSettings("records");
    expect(recordsRes.settings.autoFalsify).toBe(true);

    const recordsForm = createProjectSettingsFormState(recordsRes.settings);
    const patchOff = buildProjectSettingsPatch(recordsRes.settings, {
      ...recordsForm,
      autoFalsify: false,
    });
    expect(patchOff).toEqual({ ok: true, patch: { autoFalsify: false } });

    const events: string[] = [];
    const sentPayloads: Record<string, unknown>[] = [];
    const disconnect = stub.connect(
      event => {
        if (event.type === "m8_project_settings") {
          events.push(`${event.settings.projectId}:${String(event.settings.autoFalsify)}`);
        }
      },
      () => {},
    );
    try {
      const savedOff = await executeProjectSettingsSave({
        current: recordsRes.settings,
        draft: { ...recordsForm, autoFalsify: false },
        onUpdateSettings: async payload => {
          sentPayloads.push(payload);
          await stub.m8.updateProjectSettings("records", payload);
        },
      });
      expect(savedOff.ok).toBe(true);
      expect(sentPayloads[0]).toEqual({ autoFalsify: false });
      expect(events).toContain("records:false");

      const afterSave = await stub.m8.getProjectSettings("records");
      expect(afterSave.settings.autoFalsify).toBe(false);

      const savedOn = await executeProjectSettingsSave({
        current: afterSave.settings,
        draft: { ...createProjectSettingsFormState(afterSave.settings), autoFalsify: true },
        onUpdateSettings: async payload => {
          sentPayloads.push(payload);
          await stub.m8.updateProjectSettings("records", payload);
        },
      });
      expect(savedOn.ok).toBe(true);
      expect(sentPayloads[1]).toEqual({ autoFalsify: true });
      expect(events).toContain("records:true");

      const afterRestore = await stub.m8.getProjectSettings("records");
      expect(afterRestore.settings.autoFalsify).toBe(true);
    } finally {
      disconnect();
    }

    const rollbackResult = applyProjectSettingsSaveResult(
      { ...recordsForm, autoFalsify: false },
      {
        ok: false,
        error: "Conflict",
        previousWorkerAutonomy: "ask",
        previousAutoFalsify: true,
      },
    );
    expect(rollbackResult.autoFalsify).toBe(true);
    expect(rollbackResult.error).toBe("Conflict");
  });

  it("demo stub exposes M9.2 Board verification states, scene runningVerify, verifyIntent, falsified/declined tasks, and verifyBoardSample", async () => {
    const stub = createM8StubRuntime();

    const sceneRes = await stub.api.getBoardScene("records");
    expect(sceneRes.status).toBe("ok");
    if (sceneRes.status !== "ok") return;
    expect(sceneRes.scene.hud.running).toBe(true);
    expect(sceneRes.scene.hud.runningVerify).toEqual({
      id: "verify-demo-1",
      startedAt: "2026-12-03T09:10:00.000Z",
      featureId: "edit",
      sampleId: "save-title",
      head: expect.any(String),
      baseSha: expect.any(String),
    });
    const recordsBranch = sceneRes.scene.map.branches.find(b => b.branchId === "records");
    // Branch lines count features, so "verified" shows on the branch whose audit log is verified.
    expect(recordsBranch?.statusLine).not.toContain("unfalsified");
    expect(sceneRes.scene.map.branches.find(b => b.branchId === "export")?.statusLine).toContain("verified");

    const [
      exactMatchRes,
      prefixMissRes,
      permalinkRes,
      headerFieldsRes,
      emptyExportRes,
      runningSaveTitleRes,
    ] = await Promise.all([
      stub.api.getBoardSampleScene("records", "lookup", "exact-match"),
      stub.api.getBoardSampleScene("records", "lookup", "prefix-miss"),
      stub.api.getBoardSampleScene("records", "links", "format-permalink"),
      stub.api.getBoardSampleScene("records", "summary", "header-fields"),
      stub.api.getBoardSampleScene("records", "summary", "empty-export"),
      stub.api.getBoardSampleScene("records", "edit", "save-title"),
    ]);
    expect(exactMatchRes.status).toBe("ok");
    expect(prefixMissRes.status).toBe("ok");
    expect(permalinkRes.status).toBe("ok");
    expect(headerFieldsRes.status).toBe("ok");
    expect(emptyExportRes.status).toBe("ok");
    expect(runningSaveTitleRes.status).toBe("ok");
    if (
      exactMatchRes.status !== "ok" ||
      prefixMissRes.status !== "ok" ||
      permalinkRes.status !== "ok" ||
      headerFieldsRes.status !== "ok" ||
      emptyExportRes.status !== "ok" ||
      runningSaveTitleRes.status !== "ok"
    ) {
      return;
    }

    expect(exactMatchRes.sample.verification?.state).toBe("verified");
    expect(prefixMissRes.sample.verification?.state).toBe("changed_since");
    expect(permalinkRes.sample.status.code).toBe("passed_unfalsified");
    expect(headerFieldsRes.sample.verification?.state).toBe("unfalsified");
    expect(emptyExportRes.sample.verification?.state).toBe("error");
    expect(runningSaveTitleRes.sample.runningVerify).toEqual(sceneRes.scene.hud.runningVerify);
    expect(runningSaveTitleRes.sample.verifyIntent).toEqual({
      code: "verify_sample",
      params: { featureId: "edit", sampleId: "save-title" },
      enabled: false,
      disabledReason: "Board verification is already running",
    });

    const conflictVerify = await stub.api.verifyBoardSample("records", {
      featureId: "summary",
      sampleId: "header-fields",
    });
    expect(conflictVerify.status).toBe("conflict");
    if (conflictVerify.status === "conflict") {
      expect(conflictVerify.kind).toBe("verify");
      expect(conflictVerify.verifyId).toBe("verify-demo-1");
    }

    const detail22 = await stub.m8.getWorkItemDetail("records", "task-22");
    expect(detail22.workItem.falsification?.outcome).toBe("completed");
    expect(detail22.workItem.falsification?.cases.length).toBeGreaterThanOrEqual(2);

    const detail23 = await stub.m8.getWorkItemDetail("records", "task-23");
    expect(detail23.workItem.falsification?.outcome).toBe("declined");
    expect(detail23.workItem.falsification?.reason).toBeTruthy();
  });
});

describe("M10 review verdict, rework count, and Land during reviewing (16.3)", () => {
  it("builds review verdict view models with quiet/warning/muted tones and formats rework rounds", () => {
    expect(buildReviewVerdictViewModel(undefined)).toBeNull();
    expect(
      buildReviewVerdictViewModel({ outcome: "approved", summary: "   " }),
    ).toBeNull();

    expect(
      buildReviewVerdictViewModel({
        outcome: "approved",
        summary: "Matches the brief and adds targeted tests.",
      }),
    ).toEqual({
      outcome: "approved",
      label: "Approved",
      summary: "Matches the brief and adds targeted tests.",
      tone: "quiet",
    });

    expect(
      buildReviewVerdictViewModel({
        outcome: "concern",
        summary: "Missing edge-case test after rework.",
      }),
    ).toEqual({
      outcome: "concern",
      label: "Concern",
      summary: "Missing edge-case test after rework.",
      tone: "warning",
    });

    expect(
      buildReviewVerdictViewModel({
        outcome: "not_reviewed",
        summary: "Coordinator session ended before returning a verdict.",
      }),
    ).toEqual({
      outcome: "not_reviewed",
      label: "Not reviewed",
      summary: "Coordinator session ended before returning a verdict.",
      tone: "muted",
    });

    expect(formatReworkCount(undefined)).toBeNull();
    expect(formatReworkCount(0)).toBeNull();
    expect(formatReworkCount(-1)).toBeNull();
    expect(formatReworkCount(1)).toBe("1 review round");
    expect(formatReworkCount(2)).toBe("2 review rounds");
  });

  it("classifies reviewing in Working with 'Reviewing' label and allows Land with unreviewed confirmation", () => {
    const candidateSha = makeSha("d");
    const reviewingItem = workItemSchema.parse({
      ...makeWorkItem({
        id: "t-rev",
        number: 40,
        state: "reviewing",
        candidateSha,
      }),
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
    });

    expect(classifyWorkItemGroup(reviewingItem)).toBe("working");
    expect(getWorkItemStatusMeta(reviewingItem)).toEqual({
      label: "Reviewing",
      tone: "active",
    });
    expect(getWorkItemDiffFlags(reviewingItem)?.testsChanged).toBe(true);

    const actions = getWorkItemActions(reviewingItem);
    expect(actions.canLand).toBe(true);
    expect(actions.landCandidateSha).toBe(candidateSha);
    expect(actions.needsUnreviewedConfirm).toBe(true);
    expect(actions.canMessage).toBe(true);
    expect(actions.clearsCandidateOnMessage).toBe(true);
    expect(actions.canCancel).toBe(true);
    expect(actions.canDiscard).toBe(false);
    expect(actions.canRebaseRetest).toBe(false);
    expect(actions.canRunHostCheck).toBe(false);
  });

  it("asks for confirmation before Landing a reviewing Task, sends confirmUnreviewed on confirm, and handles 409 unreviewed_confirmation_required", async () => {
    const candidateSha = makeSha("e");
    const reviewingItem = makeWorkItem({
      id: "t-rev-land",
      number: 41,
      state: "reviewing",
      candidateSha,
    });

    const landCalls: { taskId: string; candidateSha: string; confirm?: LandConfirmOptions }[] = [];
    const onLand: LandTaskFn = async (taskId, sha, confirm) => {
      landCalls.push({ taskId, candidateSha: sha, confirm });
      return { status: "accepted" };
    };

    // 1. First click on a reviewing Task opens local unreviewed confirmation without hitting server
    const attempt = await executeLandAttempt({
      workItemId: reviewingItem.id,
      candidateSha,
      checks: reviewingItem.checks,
      liveWorkItem: reviewingItem,
      onLand,
    });
    expect(landCalls).toHaveLength(0);
    expect(attempt.pendingConfirmation).toEqual({
      kind: "unreviewed",
      candidateSha,
      source: "local",
      originCandidateSha: candidateSha,
    });

    // Visible while still reviewing on same SHA; dismissed if review completes or SHA changes
    expect(resolveVisibleLandConfirmation(attempt.pendingConfirmation, reviewingItem)).toEqual(
      attempt.pendingConfirmation,
    );
    const nowReady = makeWorkItem({
      id: "t-rev-land",
      number: 41,
      state: "ready",
      candidateSha,
    });
    expect(resolveVisibleLandConfirmation(attempt.pendingConfirmation, nowReady)).toBeNull();
    const shaMoved = makeWorkItem({
      id: "t-rev-land",
      number: 41,
      state: "reviewing",
      candidateSha: makeSha("f"),
    });
    expect(resolveVisibleLandConfirmation(attempt.pendingConfirmation, shaMoved)).toBeNull();

    // 2. Confirming sends confirmUnreviewed: true with the exact candidateSha
    const confirmed = await executeLandConfirmation({
      workItemId: reviewingItem.id,
      pending: attempt.pendingConfirmation!,
      liveWorkItem: reviewingItem,
      onLand,
    });
    expect(confirmed.pendingConfirmation).toBeNull();
    expect(landCalls).toEqual([
      {
        taskId: reviewingItem.id,
        candidateSha,
        confirm: { confirmUnreviewed: true },
      },
    ]);

    // 3. Server 409 unreviewed_confirmation_required also triggers confirmation and resends with confirmUnreviewed: true
    const serverSha = makeSha("9");
    const serverCalls: { taskId: string; candidateSha: string; confirm?: LandConfirmOptions }[] = [];
    const server409Land: LandTaskFn = async (taskId, sha, confirm) => {
      serverCalls.push({ taskId, candidateSha: sha, confirm });
      if (!confirm?.confirmUnreviewed) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm landing before coordinator review",
            code: "unreviewed_confirmation_required",
            candidateSha: serverSha,
          },
        };
      }
      return { status: "accepted" };
    };

    const staleLocalReady = makeWorkItem({
      id: "t-rev-409",
      number: 42,
      state: "ready",
      candidateSha: serverSha,
    });
    const attempt409 = await executeLandAttempt({
      workItemId: staleLocalReady.id,
      candidateSha: serverSha,
      checks: staleLocalReady.checks,
      liveWorkItem: staleLocalReady,
      onLand: server409Land,
    });
    expect(serverCalls).toHaveLength(1);
    expect(attempt409.pendingConfirmation).toEqual({
      kind: "unreviewed",
      candidateSha: serverSha,
      source: "server",
      originCandidateSha: serverSha,
    });
    expect(resolveVisibleLandConfirmation(attempt409.pendingConfirmation, staleLocalReady)).toEqual(
      attempt409.pendingConfirmation,
    );

    const confirmed409 = await executeLandConfirmation({
      workItemId: staleLocalReady.id,
      pending: attempt409.pendingConfirmation!,
      liveWorkItem: staleLocalReady,
      onLand: server409Land,
    });
    expect(confirmed409.pendingConfirmation).toBeNull();
    expect(serverCalls[1]).toEqual({
      taskId: staleLocalReady.id,
      candidateSha: serverSha,
      confirm: { confirmUnreviewed: true },
    });
  });

  it("parses 409 unreviewed_confirmation_required in createHttpM8Client and supports reviewing/verdict demo tasks in m8-stub", async () => {
    const sha = makeSha("8");
    const originalFetch = globalThis.fetch;
    const requests: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, body });
      if (body && !body.confirmUnreviewed) {
        return new Response(
          JSON.stringify({
            error: "Confirm landing before coordinator review",
            code: "unreviewed_confirmation_required",
            candidateSha: sha,
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify(
          makeWorkItem({
            id: "task-24",
            number: 24,
            state: "landing",
            candidateSha: sha,
          }),
        ),
        { status: 202, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const client = createHttpM8Client("test-token");
      const first = await client.landWorkItem("records", "task-24", { candidateSha: sha });
      expect(first).toEqual({
        status: "confirmation_required",
        confirmation: {
          error: "Confirm landing before coordinator review",
          code: "unreviewed_confirmation_required",
          candidateSha: sha,
        },
      });
      const pending = getLandConfirmationFromResponse(
        first.status === "confirmation_required" ? first.confirmation : ({} as never),
        sha,
      );
      expect(pending.kind).toBe("unreviewed");

      const second = await client.landWorkItem("records", "task-24", {
        candidateSha: sha,
        confirmUnreviewed: true,
      });
      expect(second.status).toBe("accepted");
      expect(requests[1]?.body).toEqual({ candidateSha: sha, confirmUnreviewed: true });
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Demo stub exposes all 4 review cases: reviewing (24), approved (25), concern (26), not_reviewed (27)
    const stub = createM8StubRuntime();
    const [listRes, convRes] = await Promise.all([
      stub.m8.listWorkItems("records"),
      stub.m8.getConversation("records"),
    ]);
    const byId = new Map(listRes.workItems.map(item => [item.id, item]));
    const t24 = byId.get("task-24");
    const t25 = byId.get("task-25");
    const t26 = byId.get("task-26");
    const t27 = byId.get("task-27");

    expect(t24?.state).toBe("reviewing");
    expect(t24?.reviewVerdict).toBeUndefined();
    expect(t25?.state).toBe("ready");
    expect(t25?.reviewVerdict?.outcome).toBe("approved");
    expect(t25?.reworkCount).toBe(0);
    expect(t26?.state).toBe("ready");
    expect(t26?.reviewVerdict?.outcome).toBe("concern");
    expect(t26?.reworkCount).toBe(2);
    expect(t27?.state).toBe("ready");
    expect(t27?.reviewVerdict?.outcome).toBe("not_reviewed");

    // No Ready card yet for reviewing task-24; Ready cards exist for 25, 26, 27
    const readyCards = convRes.entries.filter(
      (entry): entry is ConversationCardEntry =>
        entry.kind === "card" && entry.card.kind === "task_ready",
    );
    expect(readyCards.some(entry => entry.card.kind === "task_ready" && entry.card.workItemId === "task-24")).toBe(false);
    expect(readyCards.some(entry => entry.card.kind === "task_ready" && entry.card.workItemId === "task-25")).toBe(true);
    expect(readyCards.some(entry => entry.card.kind === "task_ready" && entry.card.workItemId === "task-26")).toBe(true);
    expect(readyCards.some(entry => entry.card.kind === "task_ready" && entry.card.workItemId === "task-27")).toBe(true);

    // Landing reviewing task-24 in stub requires confirmUnreviewed, then succeeds
    if (t24?.state === "reviewing") {
      const unconfirmed = await stub.m8.landWorkItem("records", "task-24", {
        candidateSha: t24.candidateSha,
      });
      expect(unconfirmed.status).toBe("confirmation_required");
      if (unconfirmed.status === "confirmation_required") {
        expect(unconfirmed.confirmation.code).toBe("unreviewed_confirmation_required");
        expect(unconfirmed.confirmation.candidateSha).toBe(t24.candidateSha);
      }

      const landed = await stub.m8.landWorkItem("records", "task-24", {
        candidateSha: t24.candidateSha,
        confirmUnreviewed: true,
      });
      expect(landed.status).toBe("accepted");
      if (landed.status === "accepted") {
        expect(landed.workItem.state).toBe("landed");
      }
    }
  });

  it("resolves failed-card check snapshots (live and settled) and host-check detail helpers (16.6)", () => {
    const oldSha = makeSha("1");
    const liveSha = makeSha("2");
    const cardChecks: WorkItemCheck = {
      outcome: "failed",
      candidateSha: oldSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 1,
      finishedAt: "2026-12-04T09:00:00.000Z",
      failureKind: "tests",
      counts: { passed: 12, failed: 3, skipped: 1 },
    };
    const liveChecks: WorkItemCheck = {
      outcome: "timed_out",
      candidateSha: liveSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: null,
      finishedAt: "2026-12-04T09:05:00.000Z",
      failureKind: "runner",
      counts: { passed: 4, failed: 0, skipped: 0 },
    };

    // 1. Card carries checks: always prefers card snapshot (live and settled) with candidateSha
    expect(resolveFailedCheckEvidence(cardChecks, liveChecks, { isSettled: false })).toEqual({
      source: "card",
      outcome: "failed",
      candidateSha: oldSha,
      failureKind: "tests",
      counts: { passed: 12, failed: 3, skipped: 1 },
    });
    expect(resolveFailedCheckEvidence(cardChecks, liveChecks, { isSettled: true })).toEqual({
      source: "card",
      outcome: "failed",
      candidateSha: oldSha,
      failureKind: "tests",
      counts: { passed: 12, failed: 3, skipped: 1 },
    });

    // 2. Card carries checks without failureKind or counts: still preserves short-SHA snapshot
    const minimalCardChecks: WorkItemCheck = {
      outcome: "error",
      candidateSha: oldSha,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: null,
      finishedAt: "2026-12-04T09:00:00.000Z",
    };
    expect(resolveFailedCheckEvidence(minimalCardChecks, undefined, { isSettled: true })).toEqual({
      source: "card",
      outcome: "error",
      candidateSha: oldSha,
    });

    // 3. Card omits checks: live falls back to live WorkItem checks (no candidateSha); settled returns null
    expect(resolveFailedCheckEvidence(undefined, liveChecks, { isSettled: false })).toEqual({
      source: "live",
      outcome: "timed_out",
      failureKind: "runner",
      counts: { passed: 4, failed: 0, skipped: 0 },
    });
    expect(resolveFailedCheckEvidence(undefined, liveChecks, { isSettled: true })).toBeNull();
    expect(
      resolveFailedCheckEvidence(
        undefined,
        {
          outcome: "failed",
          candidateSha: liveSha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 1,
          finishedAt: "2026-12-04T09:05:00.000Z",
        },
        { isSettled: false },
      ),
    ).toBeNull();

    // 4. getHostCheckDetail trims non-empty strings across all outcomes (including unavailable) and returns null when absent/blank
    expect(getHostCheckDetail(undefined)).toBeNull();
    expect(
      getHostCheckDetail({
        boundary: "host",
        outcome: "passed",
        candidateSha: liveSha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:05:00.000Z",
      }),
    ).toBeNull();
    expect(
      getHostCheckDetail({
        boundary: "host",
        outcome: "failed",
        candidateSha: liveSha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: "2026-12-04T09:05:00.000Z",
        detail: "   ",
      }),
    ).toBeNull();
    expect(
      getHostCheckDetail({
        boundary: "host",
        outcome: "unavailable",
        candidateSha: liveSha,
        detail: "  This candidate has no Board test command, so the host check did not run.  ",
      }),
    ).toBe("This candidate has no Board test command, so the host check did not run.");
  });
});

describe("Task-scoped falsification summary and verdict explanations (16.9)", () => {
  it("extracts changed files and test files from unified diff, diffStat, and diffFlags", () => {
    const unifiedDiff = [
      "diff --git a/src/format-bytes.ts b/src/format-bytes.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/format-bytes.ts",
      "@@ -0,0 +1,3 @@",
      "+export function formatBytes(n: number) { return `${n} B`; }",
      "diff --git a/test/format-bytes.test.ts b/test/format-bytes.test.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/test/format-bytes.test.ts",
      "@@ -0,0 +1,2 @@",
      "+test('formats zero bytes', () => {});",
      'diff --git "a/apps/web/src/my dir/foo.spec.ts" "b/apps/web/src/my dir/foo.spec.ts"',
      '--- "a/apps/web/src/my dir/foo.spec.ts"',
      '+++ "b/apps/web/src/my dir/foo.spec.ts"',
      "@@ -1 +1 @@",
      "-a",
      "+b",
    ].join("\n");

    expect(extractChangedFilesFromDiff(unifiedDiff)).toEqual([
      "src/format-bytes.ts",
      "test/format-bytes.test.ts",
      "apps/web/src/my dir/foo.spec.ts",
    ]);

    expect(
      extractChangedFilesFromDiffStat(
        " src/format-bytes.ts | 18 ++++++++++++++++++\n test/format-bytes.test.ts | 24 ++++++++++++++++++++++++\n 2 files changed, 42 insertions(+)",
      ),
    ).toEqual(["src/format-bytes.ts", "test/format-bytes.test.ts"]);

    // Real server --shortstat contains no filenames
    expect(extractChangedFilesFromDiffStat("2 files changed, 42 insertions(+)")).toEqual([]);

    expect(isTestFilePath("test/format-bytes.test.ts")).toBe(true);
    expect(isTestFilePath("apps/web/src/state/m8.test.ts")).toBe(true);
    expect(isTestFilePath("src/format-bytes.ts")).toBe(false);

    // diffFlags.testsChanged === false short-circuits to empty
    expect(
      extractChangedTestFiles({
        diff: unifiedDiff,
        diffFlags: {
          testsChanged: false,
          testEntryPointsChanged: false,
          dependencyFilesChanged: false,
        },
      }),
    ).toEqual([]);

    // Prefers diff over diffStat when diff has paths
    expect(
      extractChangedTestFiles({
        diff: "diff --git a/src/only-prod.ts b/src/only-prod.ts\n--- a/src/only-prod.ts\n+++ b/src/only-prod.ts\n",
        diffStat: " test/stale.test.ts | 2 ++\n",
      }),
    ).toEqual([]);

    expect(extractChangedTestFiles({ diff: unifiedDiff })).toEqual([
      "test/format-bytes.test.ts",
      "apps/web/src/my dir/foo.spec.ts",
    ]);
  });

  it("scopes falsification to the Task's changed test files and summarizes other suite tests as one line", () => {
    const m10Falsification = {
      outcome: "completed" as const,
      counts: { falsified: 0, unfalsified: 404, error: 0, missing: 4 },
      finishedAt: "2026-12-04T09:07:00.000Z",
      cases: [
        { file: "test/format-bytes.test.ts", name: "formats zero bytes", verdict: "missing" as const },
        { file: "test/format-bytes.test.ts", name: "formats kilobytes", verdict: "missing" as const },
        { file: "test/format-bytes.test.ts", name: "formats megabytes", verdict: "missing" as const },
        {
          file: "test/format-bytes.test.ts",
          name: "rejects negative byte sizes",
          verdict: "missing" as const,
        },
        ...Array.from({ length: 196 }, (_, idx) => ({
          file: `test/unrelated-${idx % 10}.test.ts`,
          name: `unrelated suite case ${idx}`,
          verdict: "unfalsified" as const,
        })),
      ],
    };

    const vm = buildFalsificationViewModel(m10Falsification, {
      diff: [
        "diff --git a/src/format-bytes.ts b/src/format-bytes.ts",
        "--- /dev/null",
        "+++ b/src/format-bytes.ts",
        "diff --git a/test/format-bytes.test.ts b/test/format-bytes.test.ts",
        "--- /dev/null",
        "+++ b/test/format-bytes.test.ts",
      ].join("\n"),
    });

    expect(vm).not.toBeNull();
    expect(vm!.scopedToTask).toBe(true);
    expect(vm!.tone).toBe("warning");
    expect(vm!.taskHeadline).toBe(
      "Your 4 tests: 4 missing on the control — their module does not exist without the change",
    );
    expect(vm!.taskCases).toHaveLength(4);
    expect(vm!.taskCases.every(c => c.file === "test/format-bytes.test.ts")).toBe(true);
    expect(vm!.visibleTaskCases).toHaveLength(4);
    expect(vm!.otherCounts).toEqual({ falsified: 0, unfalsified: 404, error: 0, missing: 0 });
    expect(vm!.otherSummary).toBe("404 other tests unaffected");
    expect(vm!.cases).toHaveLength(200);
    expect(vm!.casesSummary).toBe("All 200 cases");
    expect(vm!.taskVerdictNotes).toEqual([
      { verdict: "missing", label: "Missing", explanation: "could not run on the control" },
    ]);

    // When all Task tests are falsified, tone becomes positive even if 404 other tests are unfalsified
    const allFalsified = buildFalsificationViewModel(
      {
        outcome: "completed",
        counts: { falsified: 3, unfalsified: 404, error: 0, missing: 0 },
        finishedAt: "2026-12-04T09:10:00.000Z",
        cases: [
          { file: "test/slug.test.ts", name: "trims spaces", verdict: "falsified" },
          { file: "test/slug.test.ts", name: "lowercases ASCII", verdict: "falsified" },
          { file: "test/slug.test.ts", name: "encodes slashes", verdict: "falsified" },
          { file: "test/other.test.ts", name: "unrelated test", verdict: "unfalsified" },
        ],
      },
      { changedFiles: ["src/slug.ts", "test/slug.test.ts"] },
    );
    expect(allFalsified!.scopedToTask).toBe(true);
    expect(allFalsified!.tone).toBe("positive");
    expect(allFalsified!.taskHeadline).toBe("Your 3 tests: 3 falsified");
    expect(allFalsified!.otherSummary).toBe("404 other tests unaffected");
    expect(allFalsified!.taskVerdictNotes).toEqual([
      { verdict: "falsified", label: "Falsified", explanation: "failed by assertion without the change" },
    ]);

    // All unfalsified Task tests
    const allUnfalsified = buildFalsificationViewModel(
      {
        outcome: "completed",
        counts: { falsified: 0, unfalsified: 12, error: 0, missing: 0 },
        finishedAt: "2026-12-04T09:11:00.000Z",
        cases: [
          { file: "test/slug.test.ts", name: "case A", verdict: "unfalsified" },
          { file: "test/slug.test.ts", name: "case B", verdict: "unfalsified" },
          { file: "test/other.test.ts", name: "unrelated", verdict: "unfalsified" },
        ],
      },
      { changedFiles: ["test/slug.test.ts"] },
    );
    expect(allUnfalsified!.taskHeadline).toBe("Your 2 tests: 2 still pass without the change");
    expect(allUnfalsified!.otherSummary).toBe("10 other tests unaffected");

    // Mixed verdicts including all four verdict explanations
    const allFour = buildFalsificationViewModel(
      {
        outcome: "completed",
        counts: { falsified: 2, unfalsified: 10, error: 1, missing: 1 },
        finishedAt: "2026-12-04T09:12:00.000Z",
        cases: [
          { file: "test/a.test.ts", name: "detects bug", verdict: "falsified" },
          { file: "test/a.test.ts", name: "still green", verdict: "unfalsified" },
          { file: "test/b.test.ts", name: "new module test", verdict: "missing" },
          { file: "test/b.test.ts", name: "throws syntax error", verdict: "error" },
          { file: "test/other.test.ts", name: "other falsified", verdict: "falsified" },
        ],
      },
      { changedFiles: ["test/a.test.ts", "test/b.test.ts"] },
    );
    expect(allFour!.scopedToTask).toBe(true);
    expect(allFour!.taskCasesShowFile).toBe(true);
    expect(allFour!.taskVerdictNotes).toEqual([
      { verdict: "falsified", label: "Falsified", explanation: "failed by assertion without the change" },
      { verdict: "unfalsified", label: "Still passing", explanation: "still passes without the change" },
      { verdict: "missing", label: "Missing", explanation: "could not run on the control" },
      { verdict: "error", label: "Errored", explanation: "errored, not evidence" },
    ]);
    expect(allFour!.otherSummary).toBe("10 other tests: 1 falsified · 9 unaffected");
  });

  it("keeps existing rendering when no test files changed", () => {
    const summary = {
      outcome: "completed" as const,
      counts: { falsified: 1, unfalsified: 10, error: 0, missing: 0 },
      finishedAt: "2026-12-04T09:15:00.000Z",
      cases: [
        { file: "test/records.test.ts", name: "matches exact record ID", verdict: "falsified" as const },
        { file: "test/export.test.ts", name: "writes header", verdict: "unfalsified" as const },
      ],
    };

    const prodOnlyDiff = buildFalsificationViewModel(summary, {
      diff: "diff --git a/src/records.ts b/src/records.ts\n--- a/src/records.ts\n+++ b/src/records.ts\n",
      diffFlags: {
        testsChanged: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
    });
    expect(prodOnlyDiff!.scopedToTask).toBe(false);
    expect(prodOnlyDiff!.taskHeadline).toBeNull();
    expect(prodOnlyDiff!.taskCases).toEqual([]);
    expect(prodOnlyDiff!.otherSummary).toBeNull();
    expect(prodOnlyDiff!.countsSummary).toBe("1 falsified · 10 still passing · 0 errored · 0 missing");
    expect(prodOnlyDiff!.casesSummary).toBe("2 cases");
  });

  it("identifies Ready cards needing background Task detail prefetch when diffStat is --shortstat", () => {
    const shaA = "a".repeat(40);
    const shaB = "b".repeat(40);
    const baseItem = makeWorkItem({
      id: "task-short",
      number: 50,
      state: "ready",
      candidateSha: shaA,
      diffStat: "2 files changed, 40 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      falsification: {
        outcome: "completed",
        counts: { falsified: 0, unfalsified: 10, error: 0, missing: 2 },
        finishedAt: "2026-12-04T09:00:00.000Z",
        cases: [{ file: "test/x.test.ts", name: "case 1", verdict: "missing" }],
      },
    });
    const statItem = makeWorkItem({
      id: "task-stat",
      number: 51,
      state: "ready",
      candidateSha: shaB,
      diffStat: " test/y.test.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      falsification: baseItem.falsification,
    });
    const makeReadyEntry = (id: string, item: WorkItem): ConversationEntry => ({
      id,
      projectId: "proj-1",
      seq: 1,
      createdAt: "2026-12-04T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: item.id,
        taskNumber: item.number,
        candidate: {
          baseSha: item.baseSha!,
          tipSha: item.tipSha!,
          targetSha: item.targetSha!,
          candidateSha: item.candidateSha!,
          diffStat: item.diffStat!,
          diffFlags: item.state === "ready" ? item.diffFlags : undefined,
          checks: item.state === "ready" ? item.checks : { outcome: "unavailable", candidateSha: shaA },
          falsification: item.falsification,
        },
      },
    });

    const entries: ConversationEntry[] = [
      makeReadyEntry("card-short", baseItem),
      makeReadyEntry("card-stat", statItem),
    ];

    expect(
      findWorkItemIdsNeedingFalsificationDiff({
        projectId: "proj-1",
        entries,
        workItems: [baseItem, statItem],
        detailsByTaskKey: new Map(),
      }),
    ).toEqual([{ workItemId: "task-short", candidateSha: shaA }]);

    // Skips when already open in TaskPanel or cached for matching candidateSha
    expect(
      findWorkItemIdsNeedingFalsificationDiff({
        projectId: "proj-1",
        entries,
        workItems: [baseItem, statItem],
        detailsByTaskKey: new Map(),
        openTaskId: "task-short",
      }),
    ).toEqual([]);
  });

  it("exposes demo task-28 in ?demo=m8 stub with all 4 new tests missing and 404 other tests unaffected", async () => {
    const stub = createM8StubRuntime();
    const [detail28, convRes] = await Promise.all([
      stub.m8.getWorkItemDetail("records", "task-28"),
      stub.m8.getConversation("records"),
    ]);

    expect(detail28.workItem.state).toBe("ready");
    expect(detail28.workItem.falsification?.outcome).toBe("completed");
    expect(detail28.diff).toContain("diff --git a/test/format-bytes.test.ts b/test/format-bytes.test.ts");

    const readyCard = convRes.entries.find(
      entry =>
        entry.kind === "card" &&
        entry.card.kind === "task_ready" &&
        entry.card.workItemId === "task-28",
    );
    expect(readyCard).toBeDefined();

    const vm = buildFalsificationViewModel(detail28.workItem.falsification, {
      diff: detail28.diff,
      diffStat: detail28.workItem.diffStat,
      diffFlags: detail28.workItem.state === "ready" ? detail28.workItem.diffFlags : undefined,
    });
    expect(vm?.scopedToTask).toBe(true);
    expect(vm?.taskCases).toHaveLength(4);
    expect(vm?.taskCases.every(c => c.verdict === "missing")).toBe(true);
    expect(vm?.otherSummary).toBe("404 other tests unaffected");
  });
});
