import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  conversationEntrySchema,
  pendingDecisionEntrySchema,
  projectConversationSchema,
  projectSettingsSchema,
  workItemSchema,
  type ConversationCardEntry,
  type ConversationEntry,
  type PendingDecisionEntry,
  type Profile,
  type ProjectSettings,
  type WorkItem,
} from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import {
  completeConfirmedProjectCoordinatorSwitch,
  createOrchestrationDraft,
  executeProjectAgentSettingsSave,
  filterModelComboboxOptions,
  projectOrchestrationSignature,
  resolveConfirmedProjectSwitchInputs,
  resolveHighlightedModelOptionIndex,
  type ModelComboboxOption,
} from "./agent-settings.js";
import { localizeDraftServerMessage } from "./board-draft.js";
import { buildBoardInterruptedTasks } from "./board-m8.js";
import { deriveCardSupersedingMaps } from "./m8-cards.js";
import { buildConversationTimeline, buildDecisionsTrayViewModel } from "./m8-legibility.js";
import {
  executeTaskContinue,
  getTaskContinueMessage,
  getWorkItemActions,
  getWorkItemEffectiveMode,
} from "./m8-tasks.js";
import { formatProfileListName, validateProfileDraft } from "./profiles.js";
import { formatSendError } from "./reconnect.js";
import { formatModeNote, formatStatusDetailWithModeNote } from "./viewModels.js";
import { BoardM8DecisionCard, BoardM8InterruptedCard } from "../views/BoardM8Cards.js";
import { CheckDetailsCard } from "../views/CheckEvidence.js";
import { ConversationCardView, type CardActionCallbacks } from "../views/ConversationCardView.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import { ConversationView } from "../views/ConversationView.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { ProfilesManager } from "../views/ProfilesManager.js";
import { TaskPanel } from "../views/TaskPanel.js";

const SHA_FULL = "4444444444444444444444444444444444444444";

const noopCardCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onDiscardTask: async () => {},
  onReassignRoute: async () => {},
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
};

function makeInterruptedWorkItem(overrides: Partial<WorkItem> = {}): WorkItem {
  return workItemSchema.parse({
    id: "task-int-1",
    projectId: "records",
    number: 10,
    title: "Add a sort option",
    brief: "Support ascending and descending sort flags in record lookup.",
    profileId: "default:antigravity",
    model: "gemini-4-neon-high",
    branch: "ygg/task-10",
    targetBranch: "main",
    featureIds: ["lookup"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2026-12-03T09:00:00.000Z",
    updatedAt: "2026-12-03T09:05:00.000Z",
    state: "interrupted",
    sessionId: "worker-10",
    effectiveMode: {
      id: "--dangerously-skip-permissions",
      name: "Autonomous (Antigravity)",
    },
    worktreeId: "tree-10",
    baseSha: "1".repeat(40),
    candidateSha: SHA_FULL,
    lastActivityAt: "2026-12-03T09:00:00.000Z",
    detail: "Worker turn interrupted by a server restart",
    checks: {
      outcome: "unavailable",
      candidateSha: SHA_FULL,
    },
    ...overrides,
  });
}

afterEach(() => {
  setUiLocale("en");
});

describe("3a.1: Continue button on interrupted Tasks", () => {
  it("enables canContinue on interrupted Tasks and sends Continue / 继续 via onSendMessage with double-click and disconnect guards", async () => {
    const item = makeInterruptedWorkItem();
    expect(getWorkItemActions(item).canContinue).toBe(true);
    expect(getWorkItemActions({ ...item, state: "working" }).canContinue).toBe(false);
    expect(getWorkItemActions({ ...item, hostCheckRunning: true }).canContinue).toBe(false);

    expect(getTaskContinueMessage("en")).toBe("Continue");
    expect(getTaskContinueMessage("zh")).toBe("继续");

    const sent: Array<{ taskId: string; text: string }> = [];
    let release!: () => void;
    const gate = new Promise<void>(resolvePromise => {
      release = resolvePromise;
    });
    const inFlight = { current: false };

    const first = executeTaskContinue({
      taskId: item.id,
      disconnected: false,
      inFlight,
      locale: "zh",
      onSendMessage: async (taskId, text) => {
        sent.push({ taskId, text });
        await gate;
      },
    });
    const second = executeTaskContinue({
      taskId: item.id,
      disconnected: false,
      inFlight,
      locale: "zh",
      onSendMessage: async (taskId, text) => {
        sent.push({ taskId, text });
      },
    });

    expect(await second).toEqual({ ok: false, skipped: true });
    release();
    expect(await first).toEqual({ ok: true });
    expect(sent).toEqual([{ taskId: item.id, text: "继续" }]);
    expect(inFlight.current).toBe(false);

    const offline = await executeTaskContinue({
      taskId: item.id,
      disconnected: true,
      inFlight,
      locale: "en",
      onSendMessage: async () => {
        throw new Error("should not run while disconnected");
      },
    });
    expect(offline).toEqual({ ok: false, skipped: true });

    const failed = await executeTaskContinue({
      taskId: item.id,
      disconnected: false,
      inFlight,
      locale: "zh",
      onSendMessage: async () => {
        throw new Error("Coordinator is busy");
      },
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok && !failed.skipped) {
      expect(failed.error).toBe(STRINGS_ZH.serverMessages.coordinatorBusy);
    }
  });

  it("renders primary Continue / 继续 button alongside Cancel and Discard in TaskPanel, ConversationTaskRow, and BoardM8InterruptedCard, and disables it while disconnected", () => {
    const item = makeInterruptedWorkItem();

    for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
      setUiLocale(locale);
      const continueLabel = getStrings(locale).task.actions.continue;

      const panelHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={item}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[item]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          connectionStatus="Connected"
          onClose={() => {}}
          onSendMessage={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(panelHtml).toContain('data-action="continue-task"');
      expect(panelHtml).toContain(`btn-primary`);
      expect(panelHtml).toContain(`>${continueLabel}</button>`);
      expect(panelHtml).toContain(getStrings(locale).task.actions.cancel);
      expect(panelHtml).toContain(getStrings(locale).task.actions.discard);

      const panelOfflineHtml = renderToStaticMarkup(
        <TaskPanel
          workItem={item}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[item]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          connectionStatus="Reconnecting"
          onClose={() => {}}
          onSendMessage={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          onCancel={async () => {}}
          onDiscard={async () => {}}
          onRebaseRetest={async () => {}}
          cardCallbacks={noopCardCallbacks}
        />,
      );
      expect(panelOfflineHtml).toMatch(/data-action="continue-task"[^>]*disabled=""/);

      const taskCreatedEntry = conversationEntrySchema.parse({
        id: `created-${item.id}`,
        projectId: "records",
        seq: 1,
        createdAt: item.createdAt,
        kind: "card",
        card: {
          kind: "task_created",
          workItemId: item.id,
          taskNumber: item.number,
          title: item.title,
          brief: item.brief,
          profileId: item.profileId,
          featureIds: ["lookup"],
          dependsOn: [],
          overlappingWorkItemIds: [],
        },
      });
      const timeline = buildConversationTimeline({
        entries: [taskCreatedEntry],
        workItems: [item],
      });
      const taskRowItem = timeline.find(t => t.kind === "task_row");
      expect(taskRowItem && taskRowItem.kind === "task_row" ? taskRowItem.row.canContinue : false).toBe(true);
      if (!taskRowItem || taskRowItem.kind !== "task_row") throw new Error("missing task row");

      const rowHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={taskRowItem.row}
          workItem={item}
          disconnected={false}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onContinueTask={async () => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowHtml).toContain('data-action="continue-task"');
      expect(rowHtml).toContain(`>${continueLabel}</button>`);

      const rowOfflineHtml = renderToStaticMarkup(
        <ConversationTaskRow
          row={taskRowItem.row}
          workItem={item}
          disconnected={true}
          landBusy={false}
          landConfirmation={null}
          onOpenTask={() => {}}
          onContinueTask={async () => {}}
          onLandClick={() => {}}
          onConfirmLand={() => {}}
          onCancelLand={() => {}}
        />,
      );
      expect(rowOfflineHtml).toMatch(/data-action="continue-task"[^>]*disabled=""/);

      const boardHtml = renderToStaticMarkup(
        <BoardM8InterruptedCard
          task={{
            workItemId: item.id,
            number: item.number,
            label: `#${item.number}`,
            title: item.title,
            detail: localizeDraftServerMessage(item.detail!, locale),
            features: [],
            openIntent: {
              code: "open_task",
              params: { workItemId: item.id },
              enabled: true,
              disabledReason: null,
            },
          }}
          boardLocale={locale}
          disconnected={false}
          mutationBusy={false}
          onDispatchIntent={() => {}}
          onDispatchM8={async () => ({ ok: true, kind: "opened" })}
          onContinueTask={async () => {}}
        />,
      );
      expect(boardHtml).toContain('data-board-m8-card="interrupted"');
      expect(boardHtml).toContain('data-action="continue-task"');
      expect(boardHtml).toContain(`>${continueLabel}</button>`);

      const boardOfflineHtml = renderToStaticMarkup(
        <BoardM8InterruptedCard
          task={{
            workItemId: item.id,
            number: item.number,
            label: `#${item.number}`,
            title: item.title,
            detail: null,
            features: [],
            openIntent: {
              code: "open_task",
              params: { workItemId: item.id },
              enabled: true,
              disabledReason: null,
            },
          }}
          boardLocale={locale}
          disconnected={true}
          mutationBusy={false}
          onDispatchIntent={() => {}}
          onDispatchM8={async () => ({ ok: true, kind: "opened" })}
          onContinueTask={async () => {}}
        />,
      );
      expect(boardOfflineHtml).toMatch(/data-action="continue-task"[^>]*disabled=""/);
    }
  });

  it("surfaces interrupted demo task-10 on the Board and resumes it to working on Continue", async () => {
    const stub = createM8StubRuntime();
    const { workItems } = await stub.m8.listWorkItems("records");
    const task10 = workItems.find(item => item.id === "task-10");
    expect(task10?.state).toBe("interrupted");
    expect(task10?.detail).toBe("Worker turn interrupted by a server restart");

    const sceneRes = await stub.api.getBoardScene("records");
    expect(sceneRes.status).toBe("ok");
    if (sceneRes.status !== "ok") throw new Error("expected ok board scene");
    const workItemsById = new Map(workItems.map(item => [item.id, item] as const));
    const boardInterrupted = buildBoardInterruptedTasks({
      scene: sceneRes.scene,
      workItemsById,
      locale: "zh",
    });
    expect(boardInterrupted.some(t => t.workItemId === "task-10")).toBe(true);
    expect(boardInterrupted.find(t => t.workItemId === "task-10")?.detail).toBe(
      STRINGS_ZH.serverMessages.workerTurnInterruptedRestart,
    );

    await stub.m8.messageWorkItem("records", "task-10", { text: "Continue" });
    const after = (await stub.m8.listWorkItems("records")).workItems.find(
      item => item.id === "task-10",
    );
    expect(after?.state).toBe("working");
    expect(after?.detail).toBeUndefined();
  });
});

describe("3a.2: Simultaneous coordinator + worker switch preserves worker model", () => {
  it("highlights the first matching model instead of Agent default when filtering in ModelCombobox", () => {
    const options: ModelComboboxOption[] = [
      { id: "", label: "Agent default", isDefault: true },
      { id: "claude-opus-4-6", label: "Claude Opus 4.6", detail: "claude-opus-4-6", isDefault: false },
      { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6", detail: "claude-sonnet-4-6", isDefault: false },
      { id: "claude-sonnet-5-6", label: "Sonnet 5.6", detail: "claude-sonnet-5-6", isDefault: false },
    ];
    const filtered = filterModelComboboxOptions(options, "sonnet 5.6", true);
    // Index 0 is always Agent default (""), index 1 is Sonnet 5.6.
    expect(filtered[0]?.id).toBe("");
    expect(filtered[1]?.id).toBe("claude-sonnet-5-6");
    // Regression: previously onChange always highlighted index 0, so pressing Enter reset to Agent default.
    expect(resolveHighlightedModelOptionIndex(filtered, "sonnet 5.6", true)).toBe(1);
    expect(resolveHighlightedModelOptionIndex(filtered, "", false)).toBe(0);
    const noMatch = filterModelComboboxOptions(options, "nonexistent-model", true);
    expect(resolveHighlightedModelOptionIndex(noMatch, "nonexistent-model", true)).toBe(0);
  });

  it("keeps worker 1's selected model when switching coordinator Claude -> Antigravity and worker 1 Antigravity -> Claude + Sonnet 5.6 in one save + confirm", async () => {
    let savedSettings: ProjectSettings = projectSettingsSchema.parse({
      projectId: "records",
      coordinatorProfileId: "default:claude",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
          workers: [{ profileId: "default:antigravity", model: "gemini-4-neon-high" }],
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
      workerAutonomy: "ask",
    });

    const conversation = projectConversationSchema.parse({
      projectId: "records",
      coordinator: {
        profileId: "default:claude",
        model: "claude-opus-4-6",
        sessionId: "coord-1",
        status: "idle",
      },
    });

    // Unrelated coordinator status / activity updates do not change the saved orchestration signature.
    const sigIdle = projectOrchestrationSignature(savedSettings, conversation);
    const sigRunning = projectOrchestrationSignature(savedSettings, {
      ...conversation,
      coordinator: {
        ...conversation.coordinator!,
        status: "running",
        activeTurnId: "turn-9",
        activity: { kind: "thinking" },
      },
    });
    expect(sigRunning).toBe(sigIdle);

    // User switches coordinator Claude -> Antigravity and worker 1 Antigravity -> Claude + Sonnet 5.6.
    const draft = createOrchestrationDraft(savedSettings.agents?.orchestration, () => "w-1");
    draft.coordinatorProfileId = "default:antigravity";
    draft.coordinatorModel = "";
    draft.workers[0] = {
      rowId: "w-1",
      profileId: "default:claude",
      model: "claude-sonnet-5-6",
    };

    const coordinatorCalls: Array<{ profileId: string; model?: string; confirm?: string }> = [];
    const settingsPatches: Array<unknown> = [];

    const firstStep = await executeProjectAgentSettingsSave({
      currentSettings: savedSettings,
      currentConversation: conversation,
      draft,
      onSelectCoordinator: async (choice, confirmationToken) => {
        coordinatorCalls.push({
          profileId: choice.profileId,
          model: choice.model,
          confirm: confirmationToken,
        });
        return "confirmation_required";
      },
      onUpdateProjectSettings: async patch => {
        settingsPatches.push(patch);
      },
    });

    expect(firstStep.status).toBe("confirmation_required");
    if (firstStep.status !== "confirmation_required") return;
    expect(firstStep.pendingWorkersToSave).toEqual([
      { profileId: "default:claude", model: "claude-sonnet-5-6" },
    ]);
    expect(settingsPatches).toHaveLength(0);

    // Resolve live draft inputs when confirming (also preserves edits made while confirmation box is visible).
    const resolved = resolveConfirmedProjectSwitchInputs({
      draft,
      pendingSwitch: {
        coordinator: firstStep.pendingCoordinator,
        workersToSave: firstStep.pendingWorkersToSave,
      },
      pendingProviderChange: {
        toProfileId: "default:antigravity",
      },
      pendingProviderChangeModel: undefined,
      currentSettings: savedSettings,
    });
    expect(resolved.workersToSave).toEqual([
      { profileId: "default:claude", model: "claude-sonnet-5-6" },
    ]);

    const secondStep = await completeConfirmedProjectCoordinatorSwitch({
      pendingCoordinator: resolved.coordinator,
      pendingWorkersToSave: resolved.workersToSave,
      confirmationToken: "tok-123",
      onSelectCoordinator: async (choice, confirmationToken) => {
        coordinatorCalls.push({
          profileId: choice.profileId,
          model: choice.model,
          confirm: confirmationToken,
        });
        return "updated";
      },
      onUpdateProjectSettings: async patch => {
        settingsPatches.push(patch);
        savedSettings = projectSettingsSchema.parse({
          ...savedSettings,
          coordinatorProfileId: resolved.coordinator.profileId,
          agents: {
            orchestration: {
              coordinator: resolved.coordinator,
              workers: patch.agents?.orchestration?.workers ?? [],
            },
          },
        });
      },
    });

    expect(secondStep.status).toBe("saved");
    expect(coordinatorCalls).toEqual([
      { profileId: "default:antigravity", model: undefined, confirm: undefined },
      { profileId: "default:antigravity", model: undefined, confirm: "tok-123" },
    ]);
    expect(settingsPatches).toEqual([
      {
        agents: {
          orchestration: {
            coordinator: { profileId: "default:antigravity" },
            workers: [{ profileId: "default:claude", model: "claude-sonnet-5-6" }],
          },
        },
      },
    ]);
    expect(savedSettings.agents?.orchestration?.workers).toEqual([
      { profileId: "default:claude", model: "claude-sonnet-5-6" },
    ]);
  });
});

describe("3a.3: Chinese localization, Antigravity mode, model dropdown priority, and Checks SHA", () => {
  it("translates all Profiles tab UI copy, default profile suffix, and validation messages in ZH", () => {
    setUiLocale("zh");
    const profiles: Profile[] = [
      { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
      { id: "default:antigravity", name: "Antigravity · default", agentId: "antigravity", env: [] },
    ];
    expect(formatProfileListName(profiles[0]!, "zh")).toBe("Claude Code · 默认");
    expect(formatProfileListName(profiles[0]!, "en")).toBe("Claude Code · default");

    const html = renderToStaticMarkup(
      <ProfilesManager
        profiles={profiles}
        agents={[
          { id: "claude", name: "Claude Code", command: "npx", available: true },
          { id: "antigravity", name: "Antigravity", command: "agy", available: true },
        ]}
        loading={false}
        profilesUnavailable={false}
        agentsUnavailable={false}
        loadError={null}
        onRefresh={() => {}}
        onCreate={async () => profiles[0]!}
        onUpdate={async () => profiles[0]!}
        onDelete={async () => {}}
      />,
    );

    expect(html).toContain("已保存的配置");
    expect(html).toContain("新建配置");
    expect(html).toContain("Claude Code · 默认");
    expect(html).toContain("Antigravity · 默认");
    expect(html).toContain("环境变量");
    expect(html).toContain("创建配置");
    expect(html).not.toContain("· default");
    expect(html).not.toContain("New profile");
    expect(html).not.toContain("Save profile");
    expect(html).not.toContain("Environment variables");

    const validationErrors = validateProfileDraft(
      { name: "", agentId: "claude", model: "", defaultMode: "", env: [] },
      [{ id: "claude", name: "Claude Code", command: "npx", available: true }],
      "zh",
    );
    expect(validationErrors).toEqual([STRINGS_ZH.profiles.validation.nameRequired]);
  });

  it("translates server errors and context-loss notices in ZH and renders Antigravity autonomous mode as 自主 / Autonomous", () => {
    setUiLocale("zh");
    expect(localizeDraftServerMessage("Coordinator is busy", "zh")).toBe(
      STRINGS_ZH.serverMessages.coordinatorBusy,
    );
    expect(localizeDraftServerMessage("Worker turn interrupted by a server restart", "zh")).toBe(
      STRINGS_ZH.serverMessages.workerTurnInterruptedRestart,
    );
    expect(localizeDraftServerMessage("Context could not be restored.", "zh")).toBe(
      STRINGS_ZH.serverMessages.contextNotRestored,
    );
    expect(formatSendError(new Error("Coordinator is busy")).message).toBe(
      STRINGS_ZH.serverMessages.coordinatorBusy,
    );
    expect(
      formatStatusDetailWithModeNote(
        'Context could not be restored. Effective agent mode is "--dangerously-skip-permissions".',
        { code: "effective_mode", mode: "--dangerously-skip-permissions" },
        STRINGS_ZH,
      ),
    ).toBe("未能恢复上下文。 有效模式：自主");
    expect(
      formatModeNote({ code: "effective_mode", mode: "--dangerously-skip-permissions" }, STRINGS_ZH),
    ).toBe("有效模式：自主");

    const item = makeInterruptedWorkItem();
    setUiLocale("zh");
    expect(getWorkItemEffectiveMode(item)).toMatchObject({
      label: "自主",
      autonomy: "autonomous",
    });
    // Defensive fallback if mode id is unrecognized but label is "Autonomous (Antigravity)".
    const fallbackItem = makeInterruptedWorkItem({
      effectiveMode: { id: "unknown-id", name: "Autonomous (Antigravity)" },
    });
    expect(getWorkItemEffectiveMode(fallbackItem)).toMatchObject({
      label: "自主",
      autonomy: "autonomous",
    });
    setUiLocale("en");
    expect(getWorkItemEffectiveMode(item)).toMatchObject({
      label: "Autonomous",
      autonomy: "autonomous",
    });
  });

  it("gives model display names priority over IDs in M8Shell.css and keeps candidate SHA short inside Checks cards with full SHA on hover", () => {
    const css = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(css).toMatch(/\.m8-model-option\s*\{[^}]*flex-direction:\s*column;/su);
    expect(css).toMatch(/\.m8-model-option-label\s*\{[^}]*white-space:\s*normal;/su);
    expect(css).toMatch(/\.m8-model-option-detail\s*\{[^}]*text-overflow:\s*ellipsis;/su);

    const html = renderToStaticMarkup(
      <CheckDetailsCard
        boundary="confined"
        check={{
          outcome: "unavailable",
          candidateSha: SHA_FULL,
        }}
      />,
    );
    expect(html).toContain(`title="${SHA_FULL}"`);
    expect(html).toContain(">4444444</code>");
    expect(html).not.toContain(`>${SHA_FULL}</code>`);
  });

  it("avoids the character 说 in newly added ZH copy", () => {
    const toCheck: string[] = [
      STRINGS_ZH.task.actions.continue,
      STRINGS_ZH.task.actions.continuing,
      STRINGS_ZH.task.actions.continueMessage,
      STRINGS_ZH.legibility.decisionsTray.qaQuestionPrefix,
      STRINGS_ZH.legibility.decisionsTray.qaAnswerSeparator,
      ...Object.values(STRINGS_ZH.serverMessages).filter(
        (value): value is string => typeof value === "string",
      ),
      ...Object.values(STRINGS_ZH.profiles).filter(
        (value): value is string => typeof value === "string",
      ),
      ...Object.values(STRINGS_ZH.profiles.validation).filter(
        (value): value is string => typeof value === "string",
      ),
    ];
    for (const text of toCheck) {
      expect(text).not.toContain("说");
    }
  });
});

describe("3a.4: Safe Markdown in question cards, tray, Board, and collapsed Q&A line", () => {
  it("renders bold and inline code cleanly and escapes raw HTML across all four question surfaces", () => {
    const questionText =
      "Use **strict mode** for `config.json`? <img src=x onerror=alert(1)>";
    const answerText = "Yes, enable **strict** in `config.json` <script>bad()</script>";

    const pendingCard = conversationEntrySchema.parse({
      id: "q-pending-md",
      projectId: "records",
      seq: 20,
      createdAt: "2026-12-07T10:00:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coord-1",
        text: questionText,
        resolution: null,
      },
    }) as ConversationCardEntry;
    const pendingDecision: PendingDecisionEntry = pendingDecisionEntrySchema.parse(pendingCard);

    // 1. Conversation question card
    const cardHtml = renderToStaticMarkup(
      <ConversationCardView
        entry={pendingCard}
        workItemsById={new Map()}
        cardSuperseding={deriveCardSupersedingMaps([pendingCard])}
        callbacks={noopCardCallbacks}
      />,
    );
    expect(cardHtml).toContain("<strong>strict mode</strong>");
    expect(cardHtml).toContain('<code class="md-codespan">config.json</code>');
    expect(cardHtml).not.toContain("**strict mode**");
    expect(cardHtml).not.toMatch(/<img\b/i);
    expect(cardHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");

    // 2. Pending decisions tray
    const tray = buildDecisionsTrayViewModel({
      pendingDecisions: [pendingDecision],
      workItems: [],
    });
    const trayHtml = renderToStaticMarkup(
      <PendingDecisionsTray
        tray={tray}
        disconnected={false}
        onResolveApproval={async () => {}}
        onAnswerQuestion={async () => {}}
      />,
    );
    expect(trayHtml).toContain("<strong>strict mode</strong>");
    expect(trayHtml).toContain('<code class="md-codespan">config.json</code>');
    expect(trayHtml).not.toContain("**strict mode**");
    expect(trayHtml).not.toMatch(/<img\b/i);

    // 3. Board decision card
    const boardCardHtml = renderToStaticMarkup(
      <BoardM8DecisionCard
        decision={{
          cardId: pendingCard.id,
          kind: "question",
          text: questionText,
          question: questionText,
          since: pendingCard.createdAt,
          featureIds: [],
          intent: {
            code: "answer_question",
            params: { cardId: pendingCard.id },
            enabled: true,
            disabledReason: null,
          },
        }}
        features={[]}
        boardLocale="en"
        mutationBusy={false}
        onDispatchIntent={() => {}}
        onDispatchM8={async () => ({ ok: true, kind: "opened" })}
      />,
    );
    expect(boardCardHtml).toContain("<strong>strict mode</strong>");
    expect(boardCardHtml).toContain('<code class="md-codespan">config.json</code>');
    expect(boardCardHtml).not.toContain("**strict mode**");
    expect(boardCardHtml).not.toMatch(/<img\b/i);

    // 4. Collapsed Q&A line in ConversationView
    const resolvedEntries: ConversationEntry[] = [
      conversationEntrySchema.parse({
        id: "q-resolved-md",
        projectId: "records",
        seq: 21,
        createdAt: "2026-12-07T10:01:00.000Z",
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coord-1",
          text: questionText,
          resolution: {
            status: "answered",
            messageId: "msg-answer-md",
            resolvedAt: "2026-12-07T10:02:00.000Z",
          },
        },
      }),
      conversationEntrySchema.parse({
        id: "msg-answer-md",
        projectId: "records",
        seq: 22,
        createdAt: "2026-12-07T10:02:00.000Z",
        kind: "message",
        message: {
          role: "user",
          text: answerText,
          anchors: [],
        },
      }),
    ];
    const timeline = buildConversationTimeline({
      entries: resolvedEntries,
      workItems: [],
    });
    expect(timeline.some(item => item.kind === "qa_line")).toBe(true);

    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={projectConversationSchema.parse({
          projectId: "records",
          coordinator: {
            profileId: "default:claude",
            sessionId: "coord-1",
            status: "idle",
          },
        })}
        entries={resolvedEntries}
        nextBeforeSeq={null}
        loadingHistory={false}
        boardScene={null}
        workItems={[]}
        composerAnchors={[]}
        onLoadEarlier={async () => {}}
        onOpenBoardAnchor={() => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        cardCallbacks={noopCardCallbacks}
      />,
    );
    expect(convHtml).toContain("<strong>strict mode</strong>");
    expect(convHtml).toContain("<strong>strict</strong>");
    expect(convHtml).toContain('<code class="md-codespan">config.json</code>');
    expect(convHtml).not.toContain("**strict mode**");
    expect(convHtml).not.toMatch(/<script\b/i);
    expect(convHtml).not.toMatch(/<img\b/i);
  });
});
