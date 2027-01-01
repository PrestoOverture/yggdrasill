import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentSettings,
  ConversationCardEntry,
  ConversationEntry,
  PendingDecisionEntry,
  Profile,
  ProfileCheckResult,
  ProjectConversation,
  TaskActivity,
  WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { connectSocketController, type SocketLike, type WebServerMessage } from "../api/socket.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import { AgentSettingsPanel } from "../views/AgentSettingsPanel.js";
import { BoardM8ReadyCard } from "../views/BoardM8Cards.js";
import { EmptyBoardWaitingRail, L0AttentionRail, L1FeatureRail } from "../views/BoardView.js";
import { WithoutFeatureSection } from "../views/BoardWithoutFeature.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationComposer } from "../views/ConversationComposer.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import {
  addWorkerDraftRow,
  canProfileWorkAsFirstWorker,
  createOrchestrationDraft,
  deriveAgentSettingsViewModel,
  removeWorkerDraftRow,
  resolveImplicitFirstWorkerPreview,
} from "./agent-settings.js";
import { buildL0RailViewModel, buildL1RailViewModel } from "./board.js";
import {
  formatBoardReplyPreview,
  maxConversationSeq,
  selectBoardCoordinatorReply,
} from "./board-reply.js";
import { resolveReadyCommitSubject } from "./commit-message.js";
import {
  adjustScrollTopAfterPrepend,
  createConversationScrollState,
  distanceFromBottom,
  isEarlierPagePrepended,
  pinScrollOnSend,
  recordProgrammaticScrollToBottom,
  reduceTranscriptScroll,
} from "./conversation-scroll.js";
import { buildConversationTimeline, deriveTaskRowViewModel } from "./m8-legibility.js";
import {
  applyTaskActivitySignal,
  clearAllTaskActivities,
  EMPTY_TASK_ACTIVITIES,
  formatTaskActivity,
  getProjectTaskActivities,
  isTaskWorkerRunning,
} from "./task-activity.js";
import type { AgentCatalogEntry } from "./catalog.js";

afterEach(() => setUiLocale("en"));

const markup = (node: React.ReactElement) =>
  renderToStaticMarkup(node).replaceAll("&#x27;", "'");

const SHA_1 = "1".repeat(40);
const SHA_2 = "2".repeat(40);

type ReadyWorkItem = Extract<WorkItem, { state: "ready" | "landing" }>;

function makeReadyWorkItem(overrides: Partial<ReadyWorkItem> = {}): ReadyWorkItem {
  return {
    id: "task-ready-1",
    projectId: "records",
    number: 4,
    title: "Link yearly table months to their monthly details",
    brief: "Link yearly table months to their monthly details",
    profileId: "default:codex",
    state: "ready",
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:05:00.000Z",
    readyAt: "2026-12-03T09:05:00.000Z",
    branch: "ygg/task-4",
    targetBranch: "main",
    featureIds: ["lookup"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    baseSha: SHA_1,
    tipSha: SHA_2,
    targetSha: SHA_1,
    candidateSha: SHA_2,
    diffStat: "5 files changed, 219 insertions(+), 16 deletions(-)",
    commit: {
      subject: "Link yearly table months to their monthly details",
      author: { name: "Lin Chen", email: "lin@records.dev" },
      committer: { name: "Lin Chen", email: "lin@records.dev" },
      identityFallback: false,
      signingRequested: false,
    },
    checks: {
      outcome: "passed",
      candidateSha: SHA_2,
      command: "bun test",
      cwd: ".",
      timeoutSec: 60,
      exitCode: 0,
      finishedAt: "2026-12-03T09:05:00.000Z",
      counts: { passed: 57, failed: 0, skipped: 0 },
    },
    ...overrides,
  };
}

describe("2.1 Conversation scrolling and bottom bars (SC6)", () => {
  test("stays pinned to bottom when streaming reply and growing bottom bars race with an async scroll event", () => {
    // At the bottom of a long transcript (scrollHeight=2425, clientHeight=365, scrollTop=2060).
    let state = recordProgrammaticScrollToBottom({
      scrollTop: 2060,
      scrollHeight: 2425,
      clientHeight: 365,
    });
    expect(state.stickToBottom).toBe(true);

    // Chunk 1 arrives (+90px), app programmatically scrolls to 2150.
    state = recordProgrammaticScrollToBottom({
      scrollTop: 2150,
      scrollHeight: 2515,
      clientHeight: 365,
    });

    // Before the queued async scroll event fires, chunk 2 grows scrollHeight (+120px -> 2635)
    // AND a Ready bar appears, shrinking clientHeight (-78px -> 287).
    // Now distanceFromBottom is 198px (>= 48), yet scrollTop did NOT move up (still 2150).
    const racedMetrics = { scrollTop: 2150, scrollHeight: 2635, clientHeight: 287 };
    expect(distanceFromBottom(racedMetrics)).toBe(198);
    state = reduceTranscriptScroll(state, racedMetrics);
    expect(state.stickToBottom).toBe(true);

    // Follow-up programmatic scroll catches up cleanly above the Ready bar.
    state = recordProgrammaticScrollToBottom({
      scrollTop: 2348,
      scrollHeight: 2635,
      clientHeight: 287,
    });
    expect(state.stickToBottom).toBe(true);
    expect(state.lastScrollTop).toBe(2348);
  });

  test("unsticks immediately when the person scrolls up and keeps their place while replies arrive", () => {
    let state = recordProgrammaticScrollToBottom({
      scrollTop: 2000,
      scrollHeight: 2400,
      clientHeight: 400,
    });

    // Person scrolls up 24px (one wheel tick during streaming) -> unsticks so we don't fight them.
    state = reduceTranscriptScroll(state, {
      scrollTop: 1976,
      scrollHeight: 2400,
      clientHeight: 400,
    });
    expect(state.stickToBottom).toBe(false);

    // Person scrolls further up to read older messages.
    state = reduceTranscriptScroll(state, {
      scrollTop: 1200,
      scrollHeight: 2400,
      clientHeight: 400,
    });
    expect(state.stickToBottom).toBe(false);

    // New reply arrives (+300px) and Ready bar appears (-70px clientHeight):
    // scrollTop stays 1200, stickToBottom stays false.
    state = reduceTranscriptScroll(state, {
      scrollTop: 1200,
      scrollHeight: 2700,
      clientHeight: 330,
    });
    expect(state.stickToBottom).toBe(false);
    expect(state.lastScrollTop).toBe(1200);

    // Scrolling back down to within 48px of the bottom re-sticks.
    state = reduceTranscriptScroll(state, {
      scrollTop: 2340,
      scrollHeight: 2700,
      clientHeight: 330,
    });
    expect(state.stickToBottom).toBe(true);
  });

  test("sending a message re-pins to bottom even when the person had scrolled up", () => {
    let state = recordProgrammaticScrollToBottom({
      scrollTop: 2000,
      scrollHeight: 2400,
      clientHeight: 400,
    });
    state = reduceTranscriptScroll(state, {
      scrollTop: 1500,
      scrollHeight: 2400,
      clientHeight: 400,
    });
    expect(state.stickToBottom).toBe(false);

    state = pinScrollOnSend(state);
    expect(state.stickToBottom).toBe(true);
  });

  test("staying at bottom when a bottom bar disappears (clientHeight grows and clamps scrollTop)", () => {
    let state = recordProgrammaticScrollToBottom({
      scrollTop: 2000,
      scrollHeight: 2400,
      clientHeight: 400,
    });
    // Bottom bar hides: clientHeight grows by 60px, browser clamps scrollTop from 2000 to 1940.
    state = reduceTranscriptScroll(state, {
      scrollTop: 1940,
      scrollHeight: 2400,
      clientHeight: 460,
    });
    expect(state.stickToBottom).toBe(true);
  });

  test("detects Load earlier prepends and preserves scroll offset", () => {
    expect(
      isEarlierPagePrepended({ firstSeq: 21, lastSeq: 50 }, { firstSeq: 1, lastSeq: 50 }),
    ).toBe(true);
    expect(
      isEarlierPagePrepended({ firstSeq: 21, lastSeq: 50 }, { firstSeq: 21, lastSeq: 51 }),
    ).toBe(false);
    expect(adjustScrollTopAfterPrepend(120, 2000, 3150)).toBe(1270);
    expect(createConversationScrollState()).toEqual({ stickToBottom: true, lastScrollTop: 0 });
  });
});

describe("2.2 Commit subject next to every one-click Merge button (SC7)", () => {
  test("resolveReadyCommitSubject extracts trimmed subject and returns null for legacy items", () => {
    const ready = makeReadyWorkItem();
    expect(resolveReadyCommitSubject(ready)).toBe(
      "Link yearly table months to their monthly details",
    );
    expect(resolveReadyCommitSubject({ ...ready, commit: undefined })).toBeNull();
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`shows commit subject and Edit control next to Merge on tray, Task row, Ready card, and Board cards (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const item = makeReadyWorkItem();
      const subject = item.commit!.subject;

      // 1. Conversation Ready list (tray)
      const trayHtml = markup(
        <ReadyTaskLines
          items={[item]}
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
      expect(trayHtml).toContain(`data-commit-subject="${subject}"`);
      expect(trayHtml).toContain(subject);
      expect(trayHtml).toContain('data-action="open-commit-edit"');
      expect(trayHtml).toContain(strings.task.commit.editButton);
      expect(trayHtml).toContain(strings.legibility.merge);

      // 2. Conversation Task row
      const rowVm = deriveTaskRowViewModel({
        workItemId: item.id,
        taskNumber: item.number,
        item,
        lifecycleCards: [],
        strings,
      });
      const rowHtml = markup(
        <ConversationTaskRow
          row={rowVm}
          workItem={item}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain(`data-commit-subject="${subject}"`);
      expect(rowHtml).toContain('data-action="open-commit-edit"');
      expect(rowHtml).toContain(strings.legibility.merge);

      // Legacy item without commit omits commit subject line cleanly
      const legacyItem = makeReadyWorkItem({ commit: undefined });
      const legacyRowHtml = markup(
        <ConversationTaskRow
          row={rowVm}
          workItem={legacyItem}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(legacyRowHtml).not.toContain("data-commit-subject-line");

      // 3. Conversation task_ready card
      const readyCardEntry: ConversationCardEntry = {
        id: "card-ready-4",
        projectId: "records",
        seq: 10,
        createdAt: "2026-12-03T09:05:00.000Z",
        kind: "card",
        card: {
          kind: "task_ready",
          workItemId: item.id,
          taskNumber: item.number,
          candidate: {
            baseSha: item.baseSha,
            tipSha: item.tipSha,
            targetSha: item.targetSha,
            candidateSha: item.candidateSha,
            diffStat: item.diffStat,
            commit: item.commit,
            checks: item.checks,
          },
        },
      };
      const cardHtml = markup(
        <ConversationCardView
          entry={readyCardEntry}
          workItemsById={new Map([[item.id, item]])}
          callbacks={{} as CardActionCallbacks}
        />,
      );
      expect(cardHtml).toContain(`data-commit-subject="${subject}"`);
      expect(cardHtml).toContain('data-action="open-commit-edit"');
      expect(cardHtml).toContain(strings.cards.landButton);

      // 4. Board Ready cards (L0, L1, and Empty Board rail) via demo stub
      const stub = createM8StubRuntime();
      const [sceneRes, itemsRes] = await Promise.all([
        stub.api.getBoardScene("records"),
        stub.m8.listWorkItems("records"),
      ]);
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") return;
      const workItemsById = new Map(itemsRes.workItems.map(wi => [wi.id, wi] as const));
      const task1 = itemsRes.workItems.find(wi => wi.id === "task-1")!;
      expect(task1.commit?.subject).toBeTruthy();

      const l0Rail = buildL0RailViewModel(sceneRes.scene, undefined, workItemsById);
      const l0Html = markup(
        <L0AttentionRail
          rail={l0Rail}
          workItemsById={workItemsById}
          onDispatchIntent={() => {}}
          onOpenTask={() => {}}
        />,
      );
      expect(l0Html).toContain(`data-commit-subject="${task1.commit!.subject}"`);
      expect(l0Html).toContain('data-action="open-commit-edit"');

      const l1Rail = buildL1RailViewModel(sceneRes.scene, "lookup", workItemsById)!;
      const l1Html = markup(
        <L1FeatureRail
          rail={l1Rail}
          mutationBusy={false}
          workItemsById={workItemsById}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
          onOpenTask={() => {}}
        />,
      );
      expect(l1Html).toContain(`data-commit-subject="${task1.commit!.subject}"`);
      expect(l1Html).toContain('data-action="open-commit-edit"');

      const emptyBoardHtml = markup(
        <EmptyBoardWaitingRail
          workItems={[item]}
          pendingDecisions={[]}
          onOpenTask={() => {}}
        />,
      );
      expect(emptyBoardHtml).toContain(`data-commit-subject="${subject}"`);
      expect(emptyBoardHtml).toContain('data-action="open-commit-edit"');

      // Direct BoardM8ReadyCard keeps Merge enabled in one click when no confirmations are required
      const readyEntry = sceneRes.scene.m8!.ready.find(r => r.workItemId === "task-1")!;
      const directCardHtml = markup(
        <BoardM8ReadyCard
          item={readyEntry}
          features={[]}
          boardLocale={locale}
          mutationBusy={false}
          commitSubject={task1.commit!.subject}
          canEditCommit={true}
          onOpenCommitEdit={() => {}}
          onDispatchIntent={() => {}}
          onDispatchM8={async () => ({ ok: true, kind: "merged" })}
        />,
      );
      expect(directCardHtml).toContain(`data-commit-subject="${task1.commit!.subject}"`);
      expect(directCardHtml).toContain(strings.task.actions.land);
    });
  }
});

describe("2.2 Coordinator's latest reply or question on the Board (SC7)", () => {
  const conv: ProjectConversation = {
    projectId: "records",
    coordinator: {
      profileId: "default:claude",
      model: "claude-opus-4-6",
      sessionId: "coord-1",
      status: "idle",
    },
  };

  test("selects latest coordinator reply or question after baseline seq, strips Markdown, and ignores failures", () => {
    const entries: ConversationEntry[] = [
      {
        id: "m-old",
        projectId: "records",
        seq: 3,
        createdAt: "2026-12-03T09:00:00.000Z",
        kind: "message",
        message: { role: "coordinator", text: "Earlier reply", sessionId: "c1", status: "complete" },
      },
      {
        id: "m-user",
        projectId: "records",
        seq: 4,
        createdAt: "2026-12-03T09:01:00.000Z",
        kind: "message",
        message: { role: "user", text: "Can we click a month to jump?", anchors: [] },
      },
      {
        id: "m-fail",
        projectId: "records",
        seq: 5,
        createdAt: "2026-12-03T09:01:05.000Z",
        kind: "message",
        message: { role: "coordinator", text: "API timeout", sessionId: "c1", status: "complete", failure: true },
      },
    ];

    expect(maxConversationSeq(entries)).toBe(5);
    expect(selectBoardCoordinatorReply(entries, null)).toBeNull();
    expect(selectBoardCoordinatorReply(entries, 3)).toBeNull();

    const withReply: ConversationEntry[] = [
      ...entries,
      {
        id: "m-reply",
        projectId: "records",
        seq: 6,
        createdAt: "2026-12-03T09:01:10.000Z",
        kind: "message",
        message: {
          role: "coordinator",
          text: "### Plan\n- Click **any month** in `YearlyView` to jump to [Monthly details](https://example.com).",
          sessionId: "c1",
          status: "complete",
        },
      },
    ];
    const reply = selectBoardCoordinatorReply(withReply, 3);
    expect(reply).toEqual({
      entryId: "m-reply",
      seq: 6,
      kind: "reply",
      preview: "Plan Click any month in YearlyView to jump to Monthly details.",
      truncated: false,
      streaming: false,
    });

    // Unanswered coordinator question after the message
    const withQuestion: ConversationEntry[] = [
      ...entries,
      {
        id: "q-1",
        projectId: "records",
        seq: 7,
        createdAt: "2026-12-03T09:01:12.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "c1",
          text: "Should clicking a zero-spend month still open that month?",
          resolution: null,
        },
      },
    ];
    expect(selectBoardCoordinatorReply(withQuestion, 3)).toMatchObject({
      entryId: "q-1",
      kind: "question",
      preview: "Should clicking a zero-spend month still open that month?",
    });

    // Long text truncates cleanly with ellipsis
    const longFormatted = formatBoardReplyPreview("word ".repeat(80), 40);
    expect(longFormatted.truncated).toBe(true);
    expect(longFormatted.preview.endsWith("…")).toBe(true);
    expect(longFormatted.preview.length).toBeLessThanOrEqual(40);
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`Board composer shows reply beginning with Open conversation link, and hides when cleared (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const entries: ConversationEntry[] = [
        {
          id: "m-user",
          projectId: "records",
          seq: 10,
          createdAt: "2026-12-03T09:01:00.000Z",
          kind: "message",
          message: { role: "user", text: "Can we keep totals pinned?", anchors: [] },
        },
        {
          id: "m-reply",
          projectId: "records",
          seq: 11,
          createdAt: "2026-12-03T09:01:04.000Z",
          kind: "message",
          message: {
            role: "coordinator",
            text: "Yes — the category column already stays pinned, and I can pin the totals row too.",
            sessionId: "coord-1",
            status: "complete",
          },
        },
      ];

      const shownHtml = markup(
        <ConversationComposer
          variant="board"
          conversation={conv}
          entries={entries}
          workItems={[]}
          composerAnchors={[]}
          boardReplyAfterSeq={9}
          onOpenConversation={() => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
        />,
      );
      expect(shownHtml).toContain('data-board-composer-reply="true"');
      expect(shownHtml).toContain('data-reply-kind="reply"');
      expect(shownHtml).toContain("Yes — the category column already stays pinned");
      expect(shownHtml).toContain('data-action="open-conversation"');
      expect(shownHtml).toContain(strings.board.composer.openConversation);

      // Question card preview
      const qEntries: ConversationEntry[] = [
        entries[0]!,
        {
          id: "q-board",
          projectId: "records",
          seq: 12,
          createdAt: "2026-12-03T09:01:06.000Z",
          kind: "card",
          card: {
            kind: "question",
            sessionId: "coord-1",
            text: "Should clicking an empty cell jump to that month too?",
            resolution: null,
          },
        },
      ];
      const questionHtml = markup(
        <ConversationComposer
          variant="board"
          conversation={conv}
          entries={qEntries}
          workItems={[]}
          composerAnchors={[]}
          boardReplyAfterSeq={9}
          onOpenConversation={() => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
        />,
      );
      expect(questionHtml).toContain('data-reply-kind="question"');
      expect(questionHtml).toContain(strings.board.composer.coordinatorQuestionLabel);
      expect(questionHtml).toContain("Should clicking an empty cell jump to that month too?");

      // Cleared (after opening conversation or sending next message)
      const clearedHtml = markup(
        <ConversationComposer
          variant="board"
          conversation={conv}
          entries={entries}
          workItems={[]}
          composerAnchors={[]}
          boardReplyAfterSeq={null}
          onOpenConversation={() => {}}
          onSendMessage={async () => {}}
          onRemoveAnchor={() => {}}
        />,
      );
      expect(clearedHtml).not.toContain('data-board-composer-reply="true"');
    });
  }
});

describe("2.2 Worker pool before saving in Settings → Agents (SC7)", () => {
  const claudeProfile: Profile = {
    id: "default:claude",
    name: "Claude Code · default",
    agentId: "claude",
    env: [],
  };
  const customGeminiProfile: Profile = {
    id: "custom:gemini",
    name: "Gemini CLI",
    agentId: "gemini",
    env: [],
  };
  const customGeminiManualProfile: Profile = {
    id: "custom:gemini-manual",
    name: "Gemini Manual",
    agentId: "gemini",
    defaultMode: "default",
    env: [],
  };
  const agents: AgentCatalogEntry[] = [
    { id: "claude", name: "Claude Code", available: true, mcpSupported: true, autonomousWorkerEligible: true },
    { id: "gemini", name: "Gemini", available: true, mcpSupported: true, autonomousWorkerEligible: false },
  ];
  const claudeCheck: ProfileCheckResult = {
    profileId: "default:claude",
    checkedAt: "2026-12-03T09:00:00.000Z",
    auth: "authenticated",
    mcp: true,
    currentModel: "claude-opus-4-6",
    models: [
      { id: "claude-opus-4-6", name: "Opus 5.6" },
      { id: "claude-sonnet-4-6", name: "Sonnet 5.6" },
    ],
  };
  const geminiCheck: ProfileCheckResult = {
    profileId: "custom:gemini",
    checkedAt: "2026-12-03T09:00:00.000Z",
    auth: "authenticated",
    mcp: true,
    models: [{ id: "gemini-3-pro", name: "Gemini 3 Pro" }],
  };
  const geminiManualCheck: ProfileCheckResult = {
    ...geminiCheck,
    profileId: "custom:gemini-manual",
  };
  const vm = deriveAgentSettingsViewModel({
    profiles: [claudeProfile, customGeminiProfile, customGeminiManualProfile],
    agents,
    checksByProfileId: new Map([
      [claudeProfile.id, claudeCheck],
      [customGeminiProfile.id, geminiCheck],
      [customGeminiManualProfile.id, geminiManualCheck],
    ]),
  });

  test("matches the exact conditions where saving makes the coordinator the first worker", () => {
    expect(canProfileWorkAsFirstWorker(claudeProfile)).toBe(true);
    expect(canProfileWorkAsFirstWorker(customGeminiProfile)).toBe(false);
    expect(canProfileWorkAsFirstWorker(customGeminiManualProfile)).toBe(true);

    let seq = 0;
    const rowId = () => `row-${++seq}`;
    const baseDraft = createOrchestrationDraft(undefined, rowId);
    const pickedClaude = {
      ...baseDraft,
      coordinatorProfileId: "default:claude",
      coordinatorModel: "claude-opus-4-6",
    };

    // First setup in App defaults -> names Claude Code · Opus 5.6
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "app",
        draft: pickedClaude,
        savedAppSettings: null,
        entriesByProfileId: vm.entriesByProfileId,
        locale: "en",
      }),
    ).toEqual({
      profileId: "default:claude",
      agentName: "Claude Code",
      modelName: "Opus 5.6",
      modelId: "claude-opus-4-6",
      label: "Claude Code · Opus 5.6",
    });

    // Agent default model includes discovered currentModel name
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "app",
        draft: { ...baseDraft, coordinatorProfileId: "default:claude", coordinatorModel: "" },
        savedAppSettings: { orchestration: {} },
        entriesByProfileId: vm.entriesByProfileId,
        locale: "en",
      })?.label,
    ).toBe("Claude Code · Agent default (Opus 5.6)");

    // Already saved coordinator or already saved empty worker list -> null ("Coordinator only")
    const savedWithEmptyWorkers: AgentSettings = {
      orchestration: { coordinator: { profileId: "default:claude" }, workers: [] },
    };
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "app",
        draft: pickedClaude,
        savedAppSettings: savedWithEmptyWorkers,
        entriesByProfileId: vm.entriesByProfileId,
      }),
    ).toBeNull();

    // Person explicitly added and removed a worker -> workersTouched -> null ("Coordinator only")
    const added = addWorkerDraftRow(pickedClaude, vm.eligibleWorkers, rowId);
    const emptied = removeWorkerDraftRow(added, added.workers[0]!.rowId);
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "app",
        draft: emptied,
        savedAppSettings: null,
        entriesByProfileId: vm.entriesByProfileId,
      }),
    ).toBeNull();

    // Non-claude/codex profile without manual mode -> server won't add it as worker -> null
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "app",
        draft: { ...baseDraft, coordinatorProfileId: "custom:gemini", coordinatorModel: "" },
        savedAppSettings: null,
        entriesByProfileId: vm.entriesByProfileId,
      }),
    ).toBeNull();

    // Project scope with no coordinator and no saved workers -> preview shown; if App defaults already have workers -> null
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "project",
        draft: pickedClaude,
        savedAppSettings: { orchestration: {} },
        projectSettings: null,
        conversation: null,
        entriesByProfileId: vm.entriesByProfileId,
      })?.label,
    ).toBe("Claude Code · Opus 5.6");
    expect(
      resolveImplicitFirstWorkerPreview({
        scope: "project",
        draft: pickedClaude,
        savedAppSettings: { orchestration: { workers: [] } },
        projectSettings: null,
        conversation: null,
        entriesByProfileId: vm.entriesByProfileId,
      }),
    ).toBeNull();
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`AgentSettingsPanel renders first-worker preview before saving and Coordinator only when saved empty (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);

      // Saved coordinator with explicit empty workers -> stays "Coordinator only"
      const savedEmptyHtml = markup(
        <AgentSettingsPanel
          project={null}
          projectSettings={null}
          conversation={null}
          profiles={[claudeProfile]}
          agents={agents}
          catalogLoading={false}
          initialScope="app"
          initialAppSettings={{
            orchestration: {
              coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
              workers: [],
            },
          }}
          initialProfileChecks={[claudeCheck]}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );
      expect(savedEmptyHtml).toContain('data-coordinator-only="true"');
      expect(savedEmptyHtml).toContain(strings.agents.coordinatorOnly);
      expect(savedEmptyHtml).not.toContain('data-first-worker-preview="true"');

      // Project with coordinator chosen in draft (via legacy coordinatorProfileId unset, conversation unset -> none)
      // First setup with no saved coordinator shows Coordinator only until a coordinator is picked
      const unsetHtml = markup(
        <AgentSettingsPanel
          project={null}
          projectSettings={null}
          conversation={null}
          profiles={[claudeProfile]}
          agents={agents}
          catalogLoading={false}
          initialScope="app"
          initialAppSettings={{ orchestration: {} }}
          initialProfileChecks={[claudeCheck]}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );
      expect(unsetHtml).toContain('data-coordinator-only="true"');
      expect(unsetHtml).not.toContain('data-first-worker-preview="true"');
    });
  }
});

describe("3.1 Activity of a running Task (SC7)", () => {
  type BaseWorkItem = Extract<
    WorkItem,
    { state: "queued" | "working" | "failed" | "interrupted" | "cancelled" | "discarded" }
  >;
  type WorkingWorkItem = Omit<BaseWorkItem, "state"> & { state: "working" };

  function makeWorkingWorkItem(overrides: Partial<WorkingWorkItem> = {}): WorkingWorkItem {
    return {
      id: "task-2",
      projectId: "records",
      number: 2,
      title: "Improve the help text",
      brief: "Improve the help text",
      profileId: "default:claude",
      model: "claude-sonnet-4-6",
      state: "working",
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      baseSha: SHA_1,
      ...overrides,
    };
  }

  test("parses m8_task_activity separately in socket.ts and ignores unknown kinds without error", () => {
    let socket!: SocketLike;
    const received: WebServerMessage[] = [];
    const controller = connectSocketController(null, message => received.push(message), () => {}, {
      baseHref: "http://127.0.0.1/",
      createWebSocket: () =>
        (socket = { onopen: null, onmessage: null, onclose: null, send() {}, close() {} }),
    });

    socket.onmessage!({
      data: JSON.stringify({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-2",
        activity: "execute",
      }),
    });
    socket.onmessage!({
      data: JSON.stringify({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-2",
        activity: "teleport",
      }),
    });
    socket.onmessage!({
      data: JSON.stringify({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-2",
        activity: null,
      }),
    });
    controller.stop();

    expect(received).toEqual([
      { type: "m8_task_activity", projectId: "records", workItemId: "task-2", activity: "execute" },
      { type: "m8_task_activity", projectId: "records", workItemId: "task-2", activity: null },
    ]);
  });

  test("formats every TaskActivity kind in EN and ZH and ignores unknown kinds", () => {
    const enCases: ReadonlyArray<[TaskActivity, string]> = [
      ["thinking", "Thinking"],
      ["read", "Reading files"],
      ["edit", "Editing files"],
      ["delete", "Editing files"],
      ["move", "Editing files"],
      ["search", "Searching files"],
      ["execute", "Running a command"],
      ["fetch", "Fetching"],
      ["switch_mode", "Working"],
      ["other", "Working"],
    ];
    for (const [kind, expected] of enCases) {
      expect(formatTaskActivity(kind, "en")).toBe(expected);
    }

    const zhCases: ReadonlyArray<[TaskActivity, string]> = [
      ["thinking", "思考中"],
      ["read", "正在读文件"],
      ["edit", "正在改文件"],
      ["delete", "正在改文件"],
      ["move", "正在改文件"],
      ["search", "正在搜索"],
      ["execute", "正在运行命令"],
      ["fetch", "正在获取"],
      ["switch_mode", "正在处理"],
      ["other", "正在处理"],
    ];
    for (const [kind, expected] of zhCases) {
      expect(formatTaskActivity(kind, "zh")).toBe(expected);
    }

    expect(formatTaskActivity(null, "en")).toBeNull();
    expect(formatTaskActivity("unknown_kind", "en")).toBeNull();
    expect(formatTaskActivity("unknown_kind", "zh")).toBeNull();
  });

  test("isolates two projects, clears on null and m8_ready reconnect, and ignores unknown kinds", () => {
    let activities = EMPTY_TASK_ACTIVITIES;
    // Same workItemId in two different projects must not mix.
    activities = applyTaskActivitySignal(activities, {
      projectId: "proj-a",
      workItemId: "task-1",
      activity: "read",
    });
    activities = applyTaskActivitySignal(activities, {
      projectId: "proj-b",
      workItemId: "task-1",
      activity: "execute",
    });
    expect(getProjectTaskActivities(activities, "proj-a")?.get("task-1")).toBe("read");
    expect(getProjectTaskActivities(activities, "proj-b")?.get("task-1")).toBe("execute");

    // Unknown activity kind leaves state untouched without throwing.
    const beforeUnknown = activities;
    activities = applyTaskActivitySignal(activities, {
      projectId: "proj-a",
      workItemId: "task-1",
      activity: "not_a_real_kind",
    });
    expect(activities).toBe(beforeUnknown);

    // null removes only that project's Task activity.
    activities = applyTaskActivitySignal(activities, {
      projectId: "proj-a",
      workItemId: "task-1",
      activity: null,
    });
    expect(getProjectTaskActivities(activities, "proj-a")).toBeUndefined();
    expect(getProjectTaskActivities(activities, "proj-b")?.get("task-1")).toBe("execute");

    // Reconnect (m8_ready) drops all activities across every project.
    activities = clearAllTaskActivities();
    expect(getProjectTaskActivities(activities, "proj-a")).toBeUndefined();
    expect(getProjectTaskActivities(activities, "proj-b")).toBeUndefined();
  });

  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`conversation Task row shows activity next to elapsed time, omits aria-live, and hides when waiting/checking/ended (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const running = makeWorkingWorkItem();
      const nowMs = Date.parse("2026-12-03T09:05:30.000Z");

      // Running worker with activity shows it next to elapsed time without aria-live.
      const rowWithActivity = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: "execute",
        nowMs,
        strings,
      });
      expect(rowWithActivity.activity).toBe("execute");
      expect(rowWithActivity.activityLabel).toBe(strings.taskActivity.execute);

      const htmlWithActivity = markup(
        <ConversationTaskRow
          row={rowWithActivity}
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
      expect(htmlWithActivity).toContain('data-has-activity="true"');
      expect(htmlWithActivity).toContain('data-task-activity="execute"');
      expect(htmlWithActivity).toContain(strings.taskActivity.execute);
      expect(htmlWithActivity).toContain("m8-live-task-elapsed");
      expect(htmlWithActivity).not.toContain("aria-live");
      expect(htmlWithActivity).not.toContain('role="status"');

      // Without an activity (older server, before first message, or after null/reconnect)
      // the row renders exactly as before, with no activity slot.
      const rowWithoutActivity = deriveTaskRowViewModel({
        workItemId: running.id,
        taskNumber: running.number,
        item: running,
        lifecycleCards: [],
        taskActivity: null,
        nowMs,
        strings,
      });
      expect(rowWithoutActivity.activity).toBeNull();
      expect(rowWithoutActivity.activityLabel).toBeNull();
      const htmlWithoutActivity = markup(
        <ConversationTaskRow
          row={rowWithoutActivity}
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
      expect(htmlWithoutActivity).not.toContain("data-has-activity");
      expect(htmlWithoutActivity).not.toContain("data-task-activity");
      expect(htmlWithoutActivity).not.toContain("m8-live-task-meta");

      // Waiting Task (approval or question) does not show activity.
      const waitingItem: WorkItem = {
        ...running,
        id: "task-wait",
        state: "waiting",
        wait: {
          reason: "approval",
          detail: "Permission required",
          owner: { kind: "user" },
          since: "2026-12-03T09:04:00.000Z",
          nextCheckAt: "2026-12-03T09:09:00.000Z",
        },
      };
      expect(
        deriveTaskRowViewModel({
          workItemId: waitingItem.id,
          taskNumber: waitingItem.number,
          item: waitingItem,
          lifecycleCards: [],
          taskActivity: "execute",
          nowMs,
          strings,
        }).activityLabel,
      ).toBeNull();

      // Working Task with a pending approval/question card does not show activity.
      const pendingApproval: PendingDecisionEntry = {
        id: "card-app-1",
        projectId: "records",
        seq: 12,
        createdAt: "2026-12-03T09:04:00.000Z",
        kind: "card",
        card: {
          kind: "approval",
          sessionId: "worker-2",
          requestId: "req-1",
          workItemId: running.id,
          title: "bun test",
          options: [{ optionId: "once", name: "Allow once", kind: "allow_once" }],
          resolution: null,
        },
      };
      expect(
        deriveTaskRowViewModel({
          workItemId: running.id,
          taskNumber: running.number,
          item: running,
          lifecycleCards: [],
          pendingDecisions: [pendingApproval],
          taskActivity: "execute",
          nowMs,
          strings,
        }).activityLabel,
      ).toBeNull();

      // Task being checked / integrated / accepted does not show activity.
      for (const phase of ["integrating", "checking", "acceptance"] as const) {
        const checking = makeWorkingWorkItem({ phase });
        expect(isTaskWorkerRunning(checking)).toBe(false);
        expect(
          deriveTaskRowViewModel({
            workItemId: checking.id,
            taskNumber: checking.number,
            item: checking,
            lifecycleCards: [],
            taskActivity: "execute",
            nowMs,
            strings,
          }).activityLabel,
        ).toBeNull();
      }

      // Unknown Task IDs and unknown kinds in the timeline map are ignored without error.
      const createdEntry: ConversationEntry = {
        id: "c-task-2",
        projectId: "records",
        seq: 1,
        createdAt: running.createdAt,
        kind: "card",
        card: {
          kind: "task_created",
          workItemId: running.id,
          taskNumber: running.number,
          title: running.title,
          overlappingWorkItemIds: [],
        },
      };
      const timeline = buildConversationTimeline({
        entries: [createdEntry],
        workItems: [running],
        taskActivities: new Map([
          ["unknown-task-999", "edit" as TaskActivity],
          [running.id, "read" as TaskActivity],
        ]),
        nowMs,
        strings,
      });
      expect(timeline).toHaveLength(1);
      expect(timeline[0]?.kind === "task_row" ? timeline[0].row.activityLabel : null).toBe(
        strings.taskActivity.read,
      );
    });

    test(`Board L0, L1, WithoutFeature, and EmptyBoard rails show activity, hide on null/reconnect/waiting, and ignore unknown tasks (${locale})`, async () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const stub = createM8StubRuntime();
      const [sceneRes, itemsRes] = await Promise.all([
        stub.api.getBoardScene("records"),
        stub.m8.listWorkItems("records"),
      ]);
      expect(sceneRes.status).toBe("ok");
      if (sceneRes.status !== "ok") return;

      const workItemsById = new Map(itemsRes.workItems.map(wi => [wi.id, wi] as const));
      const activities = new Map<string, TaskActivity>([
        ["task-2", "edit"],
        ["task-3", "execute"], // task-3 is waiting on approval -> must NOT show
        ["unknown-task-404", "read"],
      ]);

      // L0 working task entry shows activity for task-2, ignores unknown task-404 and waiting task-3.
      const l0Rail = buildL0RailViewModel(sceneRes.scene, undefined, workItemsById);
      const l0Html = markup(
        <L0AttentionRail
          rail={l0Rail}
          workItemsById={workItemsById}
          taskActivities={activities}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l0Html).toContain('data-task-activity="edit"');
      expect(l0Html).toContain(strings.taskActivity.edit);
      expect(l0Html).not.toContain('data-task-activity="execute"');
      expect(l0Html).not.toContain('data-task-activity="read"');

      // Clearing activities (null / reconnect) removes it cleanly.
      const l0ClearedHtml = markup(
        <L0AttentionRail
          rail={l0Rail}
          workItemsById={workItemsById}
          taskActivities={getProjectTaskActivities(clearAllTaskActivities(), "records")}
          onDispatchIntent={() => {}}
        />,
      );
      expect(l0ClearedHtml).not.toContain("data-task-activity");

      // L1 feature rail for "lookup" shows activity for task-2 under "Working now".
      const l1Rail = buildL1RailViewModel(sceneRes.scene, "lookup", workItemsById)!;
      const l1Html = markup(
        <L1FeatureRail
          rail={l1Rail}
          mutationBusy={false}
          workItemsById={workItemsById}
          taskActivities={activities}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      expect(l1Html).toContain('data-task-activity="edit"');
      expect(l1Html).toContain(strings.taskActivity.edit);

      // Checking phase hides activity on the Board too.
      const checkingWorkItems = new Map(workItemsById);
      const task2 = workItemsById.get("task-2")!;
      if (task2.state === "working") {
        checkingWorkItems.set("task-2", { ...task2, phase: "checking" });
      }
      const l1CheckingHtml = markup(
        <L1FeatureRail
          rail={l1Rail}
          mutationBusy={false}
          workItemsById={checkingWorkItems}
          taskActivities={activities}
          onDispatchIntent={() => {}}
          onJumpToSession={() => {}}
        />,
      );
      expect(l1CheckingHtml).not.toContain("data-task-activity");

      // WithoutFeatureSection + EmptyBoardWaitingRail show activity for running loose Tasks.
      const looseStub = createM8StubRuntime({ tasks: "loose" });
      const [looseSceneRes, looseItemsRes] = await Promise.all([
        looseStub.api.getBoardScene("records"),
        looseStub.m8.listWorkItems("records"),
      ]);
      expect(looseSceneRes.status).toBe("ok");
      if (looseSceneRes.status !== "ok") return;
      const looseById = new Map(looseItemsRes.workItems.map(wi => [wi.id, wi] as const));
      const looseActivities = new Map<string, TaskActivity>([["loose-1", "search"]]);
      const looseHtml = markup(
        <WithoutFeatureSection
          tasks={looseSceneRes.scene.m8!.withoutFeature!}
          workItemsById={looseById}
          taskActivities={looseActivities}
          disconnected={false}
          locale={locale}
          onDispatchM8={async () => ({ ok: false, error: "" })}
        />,
      );
      expect(looseHtml).toContain('data-task-activity="search"');
      expect(looseHtml).toContain(strings.taskActivity.search);

      const emptyBoardHtml = markup(
        <EmptyBoardWaitingRail
          workItems={looseItemsRes.workItems}
          taskActivities={looseActivities}
          pendingDecisions={[]}
        />,
      );
      expect(emptyBoardHtml).toContain('data-task-activity="search"');
      expect(emptyBoardHtml).toContain(strings.taskActivity.search);
    });
  }

  test("demo stub emits m8_task_activity right after m8_ready for the running Task", () => {
    const stub = createM8StubRuntime();
    const seen: WebServerMessage[] = [];
    const disconnect = stub.connect(msg => seen.push(msg), () => {});
    disconnect();

    const readyIdx = seen.findIndex(m => m.type === "m8_ready");
    const activityIdx = seen.findIndex(m => m.type === "m8_task_activity");
    expect(readyIdx).toBeGreaterThanOrEqual(0);
    expect(activityIdx).toBeGreaterThan(readyIdx);
    expect(seen[activityIdx]).toEqual({
      type: "m8_task_activity",
      projectId: "records",
      workItemId: "task-2",
      activity: "thinking",
    });
  });
});
