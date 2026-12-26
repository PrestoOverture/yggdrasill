import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentSettings,
  Profile,
  ProfileCheckResult,
  Project,
  ProjectConversation,
  ProjectSettings,
  ProviderChangeConfirmationRequired,
} from "@ygg/protocol";
import { ApiClientError, createApiClient } from "../api/client.js";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { STRINGS, STRINGS_EN, STRINGS_ZH, setUiLocale } from "../i18n/strings.js";
import { AgentSettingsPanel } from "../views/AgentSettingsPanel.js";
import { ConversationView } from "../views/ConversationView.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { MiddleHeader } from "../views/MiddleHeader.js";
import { ModelCombobox } from "../views/ModelCombobox.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { SidebarContent } from "../views/Sidebar.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  PROFILE_CHECK_FRESH_MS,
  addWorkerDraftRow,
  completeConfirmedProjectCoordinatorSwitch,
  createOrchestrationDraft,
  createProfileChecksController,
  deriveAgentSettingsViewModel,
  deriveModelComboboxOptions,
  evaluateSettingsCloseAttempt,
  executeAppAgentSettingsSave,
  executeProjectAgentSettingsSave,
  filterModelComboboxOptions,
  formatCoordinatorHeaderLabel,
  getAgentProfileStatusLabel,
  isAppAgentDraftDirty,
  isModelIdPendingDisplayName,
  isProjectAgentDraftDirty,
  normalizeWorkerChoices,
  readCachedModelDisplayNames,
  refreshProjectAfterAppDefaultsSave,
  removeWorkerDraftRow,
  resolveCoordinatorHeaderModelId,
  resolveEffectiveCoordinatorChoice,
  resolveModelComboboxDisplay,
  resolveModelDisplayName,
  resolveUnverifiedReason,
  updateWorkerDraftRow,
  writeCachedModelDisplayNames,
} from "./agent-settings.js";
import type { AgentCatalogEntry } from "./catalog.js";
import { applyComposerSubmitResult, executeComposerSubmit } from "./m8-cards.js";
import { isProjectSettingsDraftDirty } from "./m8-settings.js";
import {
  applyConversationSnapshot,
  applyM8Frame,
  applySettingsSnapshot,
  createInitialM8ProjectState,
} from "./m8-store.js";
import {
  classifyWorkItemGroup,
  createDiscardConfirmation,
  executeConfirmedTaskDiscard,
  groupWorkItemsForSidebar,
  resolveVisibleDiscardConfirmation,
} from "./m8-tasks.js";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");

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

function makeTestCatalog(): {
  agents: AgentCatalogEntry[];
  profiles: Profile[];
  checks: ProfileCheckResult[];
} {
  const checkedAt = "2026-12-13T05:00:00.000Z";
  const agents: AgentCatalogEntry[] = [
    {
      id: "claude",
      name: "Claude Code",
      command: "npx",
      modelEnv: "ANTHROPIC_MODEL",
      available: true,
      mcpSupported: true,
      autonomousWorkerEligible: true,
    },
    {
      id: "codex",
      name: "Codex",
      command: "npx",
      available: true,
      mcpSupported: true,
      autonomousWorkerEligible: true,
    },
    {
      id: "qwen",
      name: "Qwen Code",
      command: "qwen",
      modelArg: "--model",
      available: true,
      mcpSupported: true,
      autonomousWorkerEligible: false,
    },
    {
      id: "kimi",
      name: "Kimi Code",
      command: "kimi",
      available: true,
      mcpSupported: true,
    },
    {
      id: "opencode",
      name: "OpenCode",
      command: "opencode",
      available: true,
      mcpSupported: false,
      autonomousWorkerEligible: false,
    },
    {
      id: "cursor",
      name: "Cursor CLI",
      command: "agent",
      available: false,
      reason: "CLI 'agent' not found on PATH",
      mcpSupported: true,
      autonomousWorkerEligible: false,
    },
  ];
  const profiles: Profile[] = [
    { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
    { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
    { id: "prof:deepseek", name: "Claude Code · DeepSeek", agentId: "claude", model: "deepseek-chat", env: [] },
    { id: "default:qwen", name: "Qwen Code · default", agentId: "qwen", env: [] },
    { id: "default:kimi", name: "Kimi Code · default", agentId: "kimi", env: [] },
    { id: "default:opencode", name: "OpenCode · default", agentId: "opencode", env: [] },
    { id: "default:cursor", name: "Cursor CLI · default", agentId: "cursor", env: [] },
  ];
  const checks: ProfileCheckResult[] = [
    {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      models: [
        { id: "claude-opus-4-6", name: "Claude Opus 4.6" },
        { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      ],
      currentModel: "claude-sonnet-4-6",
      checkedAt,
    },
    {
      profileId: "default:codex",
      auth: "authenticated",
      mcp: true,
      models: [{ id: "gpt-5.4", name: "GPT-5.4" }],
      currentModel: "gpt-5.4",
      checkedAt,
    },
    {
      profileId: "prof:deepseek",
      auth: "not_required",
      mcp: true,
      models: [{ id: "deepseek-chat", name: "DeepSeek Chat" }],
      currentModel: "deepseek-chat",
      checkedAt,
    },
    {
      profileId: "default:qwen",
      auth: "unauthenticated",
      loginHint: "qwen auth login",
      mcp: true,
      checkedAt,
    },
    {
      profileId: "default:kimi",
      auth: "unknown",
      mcp: true,
      checkedAt,
    },
    {
      profileId: "default:opencode",
      auth: "authenticated",
      mcp: false,
      checkedAt,
    },
  ];
  return { agents, profiles, checks };
}

const SAMPLE_PROJECT: Project = {
  id: "proj-1",
  name: "Records App",
  path: "/workspace/records",
  addedAt: "2026-12-03T08:50:00.000Z",
};

describe("Settings -> Agents and no-picker project open (23.3)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  it("renders empty state + Open agent settings button and disabled composer when project has no coordinator (never old picker), in EN and ZH", () => {
    const emptyConv: ProjectConversation = { projectId: "empty-repo", coordinator: null };

    const enHtml = renderToStaticMarkup(
      <ConversationView
        conversation={emptyConv}
        effectiveCoordinator={null}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(enHtml).toContain('data-no-coordinator="true"');
    expect(enHtml).toContain(STRINGS_EN.agents.noCoordinatorSentence);
    expect(enHtml).toContain(STRINGS_EN.agents.openAgentSettings);
    expect(enHtml).toContain(STRINGS_EN.agents.composerDisabledReason);
    expect(enHtml).toContain("<textarea");
    expect(enHtml).toContain("disabled");
    expect(enHtml).not.toContain("m8-coordinator-picker");
    expect(enHtml).not.toContain('role="radiogroup"');

    const enHeaderHtml = renderToStaticMarkup(
      <MiddleHeader
        project={SAMPLE_PROJECT}
        coordinator={null}
        coordinatorChoice={null}
        coordinatorLabel={null}
        mode="chat"
        onChangeMode={() => {}}
        onOpenCoordinatorSettings={() => {}}
        isDemoMode={false}
        rightPanelOpen={false}
        onToggleRightPanel={() => {}}
        canToggleRightPanel={false}
      />,
    );
    expect(enHeaderHtml).toContain(STRINGS_EN.coordinator.noCoordinatorBadge);

    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <ConversationView
        conversation={emptyConv}
        effectiveCoordinator={null}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(zhHtml).toContain(STRINGS_ZH.agents.noCoordinatorSentence);
    expect(zhHtml).toContain(STRINGS_ZH.agents.openAgentSettings);
    expect(zhHtml).toContain(STRINGS_ZH.agents.composerDisabledReason);
  });

  it("handles 409 coordinator_required across HTTP client, composer state, stub, and ConversationView", async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: "Project has no coordinator configured",
            code: "coordinator_required",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        )) as unknown as typeof fetch;

      const client = createHttpM8Client("tok");
      let caught: unknown;
      try {
        await client.sendConversationMessage("proj-1", { text: "Hello #1" });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiClientError);
      expect((caught as ApiClientError).status).toBe(409);
      expect((caught as ApiClientError).code).toBe("coordinator_required");

      const submitResult = await executeComposerSubmit({
        text: "Hello #1",
        entries: [],
        workItems: [],
        anchors: [],
        onSendMessage: async () => {
          throw caught;
        },
      });
      expect(submitResult).toEqual({ status: "coordinator_required" });

      const nextState = applyComposerSubmitResult(
        {
          draft: "Hello #1",
          sendError: null,
          pendingYesNudge: null,
          pendingClosedTaskOffer: null,
        },
        submitResult,
      );
      expect(nextState.coordinatorRequired).toBe(true);
      expect(nextState.sendError).toBeNull();
      expect(nextState.draft).toBe("Hello #1");
    } finally {
      globalThis.fetch = originalFetch;
    }

    const bannerHtml = renderToStaticMarkup(
      <ConversationView
        conversation={{ projectId: "proj-1", coordinator: null }}
        effectiveCoordinator={{ profileId: "default:claude" }}
        initialCoordinatorRequired={true}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(bannerHtml).toContain('data-coordinator-required="true"');
    expect(bannerHtml).toContain(STRINGS_EN.agents.openAgentSettings);
    expect(bannerHtml).toContain(STRINGS_EN.agents.composerDisabledReason);

    const stub = createM8StubRuntime();
    await expect(
      stub.m8.sendConversationMessage("empty-repo", { text: "Start work" }),
    ).rejects.toMatchObject({ status: 409, code: "coordinator_required" });
  });

  it("shows quiet coordinator label in header and opens normal conversation when effective coordinator exists", () => {
    const { agents, profiles } = makeTestCatalog();
    const settings: ProjectSettings = {
      projectId: "proj-1",
      coordinatorProfileId: "default:claude",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:claude", model: "opus" },
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };
    const conversation: ProjectConversation = {
      projectId: "proj-1",
      coordinator: null,
    };

    const effective = resolveEffectiveCoordinatorChoice(settings, conversation);
    expect(effective).toEqual({ profileId: "default:claude", model: "opus" });

    const label = formatCoordinatorHeaderLabel({
      choice: effective,
      profiles,
      agents,
    });
    expect(label).toBe("Claude Code · opus");

    const labelNoModel = formatCoordinatorHeaderLabel({
      choice: { profileId: "default:codex" },
      profiles,
      agents,
    });
    expect(labelNoModel).toBe("Codex");

    const headerHtml = renderToStaticMarkup(
      <MiddleHeader
        project={SAMPLE_PROJECT}
        coordinator={null}
        coordinatorChoice={effective}
        coordinatorLabel={label}
        mode="chat"
        onChangeMode={() => {}}
        onOpenCoordinatorSettings={() => {}}
        isDemoMode={false}
        rightPanelOpen={false}
        onToggleRightPanel={() => {}}
        canToggleRightPanel={false}
      />,
    );
    expect(headerHtml).toContain("Claude Code · opus");
    expect(headerHtml).not.toContain(STRINGS_EN.coordinator.coordinatorPrefix);
    expect(headerHtml).not.toContain(STRINGS_EN.coordinator.noCoordinatorBadge);

    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={conversation}
        effectiveCoordinator={effective}
        entries={[]}
        nextBeforeSeq={null}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convHtml).toContain(STRINGS_EN.conversation.emptyTitle);
    expect(convHtml).not.toContain('data-no-coordinator="true"');
  });

  it("filters eligible coordinators (excludes unauthenticated & mcp=false, includes unknown with Unverified) and collapses Needs login / Unavailable", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const checksMap = new Map(checks.map(c => [c.profileId, c]));

    const vm = deriveAgentSettingsViewModel({
      profiles,
      agents,
      checksByProfileId: checksMap,
    });

    expect(vm.eligibleCoordinators.map(e => e.profile.id)).toEqual([
      "default:claude",
      "default:codex",
      "prof:deepseek",
      "default:kimi",
    ]);
    expect(vm.eligibleWorkers.map(e => e.profile.id)).toEqual([
      "default:claude",
      "default:codex",
      "prof:deepseek",
      "default:kimi",
      "default:opencode",
    ]);
    expect(vm.needsLogin.map(e => e.profile.id)).toEqual(["default:qwen"]);
    expect(vm.unavailable.map(e => e.key)).toEqual(["profile:default:cursor"]);
    expect(vm.entriesByProfileId.get("default:kimi")?.unverified).toBe(true);

    const panelHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:kimi",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:kimi" },
              workers: [{ profileId: "default:claude", model: "claude-opus-4-6" }],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
          workerAutonomy: "ask",
        }}
        conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );

    expect(panelHtml).toContain('data-agent-mode="orchestration"');
    expect(panelHtml).not.toContain("Roundtable");
    expect(panelHtml).toContain("Unverified");

    const coordSelectMatch = panelHtml.match(
      /<select id="m8-agents-coordinator-profile"[^>]*>([\s\S]*?)<\/select>/,
    );
    expect(coordSelectMatch?.[1]).toContain('value="default:claude"');
    expect(coordSelectMatch?.[1]).toContain('value="default:kimi"');
    expect(coordSelectMatch?.[1]).not.toContain('value="default:qwen"');
    expect(coordSelectMatch?.[1]).not.toContain('value="default:opencode"');
    expect(coordSelectMatch?.[1]).not.toContain('value="default:cursor"');

    // Needs login and Unavailable disclosures start collapsed (no open attribute)
    expect(panelHtml).toContain('<details class="m8-agents-disclosure" data-agent-group="needs-login">');
    expect(panelHtml).toContain(STRINGS_EN.agents.needsLoginSummary(1));
    expect(panelHtml).toContain("qwen auth login");
    expect(panelHtml).toContain('<details class="m8-agents-disclosure" data-agent-group="unavailable">');
    expect(panelHtml).toContain(STRINGS_EN.agents.unavailableSummary(1));
    expect(panelHtml).toContain(STRINGS_EN.agents.advancedProfiles);
  });

  it("ModelCombobox offers Agent default, discovered models, and free text", () => {
    const { checks, profiles } = makeTestCatalog();
    const claudeCheck = checks.find(c => c.profileId === "default:claude")!;
    const deepseekProfile = profiles.find(p => p.id === "prof:deepseek")!;
    const deepseekCheck = checks.find(c => c.profileId === "prof:deepseek")!;

    const claudeOpts = deriveModelComboboxOptions({ check: claudeCheck });
    expect(claudeOpts.map(o => o.id)).toEqual(["", "claude-opus-4-6", "claude-sonnet-4-6"]);
    expect(claudeOpts[0]?.label).toBe(STRINGS_EN.agents.agentDefaultModel);

    const deepseekOpts = deriveModelComboboxOptions({
      check: deepseekCheck,
      profile: deepseekProfile,
    });
    expect(deepseekOpts[0]?.label).toBe(STRINGS_EN.agents.agentDefaultModel);
    expect(deepseekOpts[0]?.detail).toBeUndefined();
    expect(deepseekOpts[0]?.mutedHint).toBe("DeepSeek Chat");

    const noCheckOpts = deriveModelComboboxOptions({ check: null });
    expect(noCheckOpts).toEqual([{ id: "", isDefault: true, label: STRINGS_EN.agents.agentDefaultModel }]);

    // Opening with an existing value does not hide other options; typing filters them
    expect(filterModelComboboxOptions(claudeOpts, "claude-opus-4-6", false)).toHaveLength(3);
    expect(filterModelComboboxOptions(claudeOpts, "sonnet", true).map(o => o.id)).toEqual([
      "",
      "claude-sonnet-4-6",
    ]);

    const comboHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="Coordinator model"
        value="custom-free-text-model"
        options={claudeOpts}
        defaultOpen={true}
        onChange={() => {}}
      />,
    );
    expect(comboHtml).toContain('role="combobox"');
    expect(comboHtml).toContain('value="custom-free-text-model"');
    expect(comboHtml).toContain('role="listbox"');
    expect(comboHtml).toContain(STRINGS_EN.agents.agentDefaultModel);
    expect(comboHtml).toContain("Claude Opus 4.6");
    expect(comboHtml).toContain("claude-opus-4-6");
    expect(comboHtml).toContain("Claude Sonnet 4.6");
  });

  it("supports worker pool add/remove with multiple models of one profile and Coordinator only empty-pool note", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const vm = deriveAgentSettingsViewModel({
      profiles,
      agents,
      checksByProfileId: new Map(checks.map(c => [c.profileId, c])),
    });
    let seq = 0;
    const nextRowId = () => `r-${++seq}`;

    let draft = createOrchestrationDraft({ coordinator: { profileId: "default:claude" }, workers: [] }, nextRowId);
    draft = addWorkerDraftRow(draft, vm.eligibleWorkers, nextRowId);
    draft = updateWorkerDraftRow(draft, draft.workers[0]!.rowId, {
      profileId: "default:claude",
      model: "claude-opus-4-6",
    });
    draft = addWorkerDraftRow(draft, vm.eligibleWorkers, nextRowId);
    draft = updateWorkerDraftRow(draft, draft.workers[1]!.rowId, {
      profileId: "default:claude",
      model: "claude-sonnet-4-6",
    });

    expect(normalizeWorkerChoices(draft.workers)).toEqual([
      { profileId: "default:claude", model: "claude-opus-4-6" },
      { profileId: "default:claude", model: "claude-sonnet-4-6" },
    ]);

    // Removing both yields empty pool
    draft = removeWorkerDraftRow(draft, draft.workers[0]!.rowId);
    draft = removeWorkerDraftRow(draft, draft.workers[0]!.rowId);
    expect(draft.workers).toHaveLength(0);
    expect(normalizeWorkerChoices(draft.workers)).toEqual([]);

    const emptyPoolHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: { orchestration: { coordinator: { profileId: "default:claude" }, workers: [] } },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(emptyPoolHtml).toContain('data-coordinator-only="true"');
    expect(emptyPoolHtml).toContain(STRINGS_EN.agents.coordinatorOnly);
  });

  it("shows Requires Ask mode pill only in autonomous mode for ineligible worker agents", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const baseSettings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "default:claude",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:claude" },
          workers: [
            { profileId: "default:claude", model: "claude-opus-4-6" },
            { profileId: "default:kimi" },
          ],
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
      workerAutonomy: "autonomous",
    };

    const autonomousHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={baseSettings}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    const pillMatches = autonomousHtml.match(/data-asks-before-acting="true"/g) ?? [];
    expect(pillMatches).toHaveLength(1);
    expect(autonomousHtml).toContain(STRINGS_EN.agents.asksBeforeActing);

    const askHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{ ...baseSettings, workerAutonomy: "ask" }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(askHtml).not.toContain('data-asks-before-acting="true"');
    expect(askHtml).not.toContain(STRINGS_EN.agents.asksBeforeActing);

    const appDefaultsHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={baseSettings}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="app"
        initialAppSettings={baseSettings.agents}
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(appDefaultsHtml).not.toContain('data-asks-before-acting="true"');
  });

  it("fires login checks on opening Settings -> Agents (only stale/missing, <=4 concurrent) and on Recheck, never on app start", async () => {
    const nowMs = Date.parse("2026-12-13T05:20:00.000Z");
    const freshCheckedAt = new Date(nowMs - 2 * 60 * 1000).toISOString();
    const staleCheckedAt = new Date(nowMs - PROFILE_CHECK_FRESH_MS - 1000).toISOString();

    const agents: AgentCatalogEntry[] = [
      { id: "a1", name: "Agent 1", available: true },
      { id: "a2", name: "Agent 2", available: true },
      { id: "a3", name: "Agent 3", available: true },
      { id: "a4", name: "Agent 4", available: true },
      { id: "a5", name: "Agent 5", available: true },
      { id: "a6", name: "Agent 6", available: true },
      { id: "a7", name: "Agent 7", available: true },
      { id: "a8", name: "Agent 8", available: false, reason: "Missing" },
    ];
    const profiles: Profile[] = agents.map(agent => ({
      id: `default:${agent.id}`,
      name: `${agent.name} · default`,
      agentId: agent.id,
      env: [],
    }));

    let inFlight = 0;
    let maxInFlight = 0;
    const checkedIds: string[] = [];
    const seenCheckingSnapshots: number[] = [];

    const controller = createProfileChecksController({
      now: () => nowMs,
      listProfileChecks: async () => [
        // p1 is fresh -> must NOT be checked on open
        { profileId: "default:a1", auth: "authenticated", mcp: true, checkedAt: freshCheckedAt },
        // p2 is stale -> MUST be checked on open
        { profileId: "default:a2", auth: "unknown", mcp: true, checkedAt: staleCheckedAt },
      ],
      checkProfile: async (profileId, payload) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        checkedIds.push(`${profileId}:${payload?.model ?? ""}`);
        await new Promise(resolveDelay => setTimeout(resolveDelay, 12));
        inFlight -= 1;
        return {
          profileId,
          auth: "authenticated",
          mcp: true,
          checkedAt: new Date(nowMs).toISOString(),
        };
      },
      onStateChange: next => {
        seenCheckingSnapshots.push(next.checkingProfileIds.size);
      },
    });

    await controller.openPage(profiles, agents);

    expect(checkedIds).not.toContain("default:a1:");
    expect(checkedIds).not.toContain("default:a8:");
    expect(checkedIds.sort()).toEqual([
      "default:a2:",
      "default:a3:",
      "default:a4:",
      "default:a5:",
      "default:a6:",
      "default:a7:",
    ]);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(maxInFlight).toBe(4);
    expect(Math.max(...seenCheckingSnapshots)).toBeGreaterThan(0);
    expect(controller.getState().checkingProfileIds.size).toBe(0);

    // Per-row Recheck checks that single profile with optional model
    checkedIds.length = 0;
    await controller.recheckProfile("default:a1", "custom-model");
    expect(checkedIds).toEqual(["default:a1:custom-model"]);

    // Recheck all checks all installed profiles (including fresh a1, excluding uninstalled a8) with <= 4 concurrent
    checkedIds.length = 0;
    maxInFlight = 0;
    await controller.recheckAll(profiles, agents);
    expect(checkedIds).toHaveLength(7);
    expect(checkedIds).not.toContain("default:a8:");
    expect(maxInFlight).toBeLessThanOrEqual(4);

    // App.tsx never invokes listProfileChecks or checkProfile outside ProjectSettingsDialog
    const appSource = readFileSync(resolve(REPO_ROOT, "apps/web/src/App.tsx"), "utf8");
    const checkListRefs = appSource.match(/listProfileChecks/g) ?? [];
    const checkProfileRefs = appSource.match(/checkProfile/g) ?? [];
    expect(checkListRefs).toHaveLength(1);
    expect(checkProfileRefs).toHaveLength(1);
  });

  it("routes App defaults vs This project saves to the right endpoints and completes provider-change confirmation", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ url, method, body });

        if (url === "/api/settings/agents" && method === "PATCH") {
          const parsedBody = JSON.parse(body ?? "{}");
          return new Response(JSON.stringify({ revision: 2, settings: parsedBody }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === "/api/settings/agents" && method === "GET") {
          return new Response(
            JSON.stringify({
              revision: 1,
              settings: { orchestration: { coordinator: { profileId: "default:claude" }, workers: [] } },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/profiles/checks") {
          return new Response(JSON.stringify({ checks: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === "/api/profiles/default%3Aclaude/check") {
          return new Response(
            JSON.stringify({
              profileId: "default:claude",
              auth: "authenticated",
              mcp: true,
              checkedAt: "2026-12-13T05:00:00.000Z",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/projects/proj-1/conversation/coordinator") {
          const parsedBody = JSON.parse(body ?? "{}");
          if (!parsedBody.providerChangeConfirmation) {
            return new Response(
              JSON.stringify({
                error: "Confirm provider change",
                code: "provider_change_confirmation_required",
                confirmationToken: "tok-switch-1",
                fromProfileId: "default:claude",
                toProfileId: "default:codex",
              }),
              { status: 409, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              revision: 5,
              conversation: {
                projectId: "proj-1",
                coordinator: {
                  profileId: parsedBody.profileId,
                  ...(parsedBody.model ? { model: parsedBody.model } : {}),
                  sessionId: "sess-2",
                  status: "idle",
                },
              },
              settings: {
                projectId: "proj-1",
                coordinatorProfileId: parsedBody.profileId,
                agents: {
                  orchestration: {
                    coordinator: {
                      profileId: parsedBody.profileId,
                      ...(parsedBody.model ? { model: parsedBody.model } : {}),
                    },
                  },
                },
                instructions: "",
                decisions: "",
                maxConcurrentTasks: 2,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/projects/proj-1/settings" && method === "PATCH") {
          const parsedBody = JSON.parse(body ?? "{}");
          return new Response(
            JSON.stringify({
              revision: 6,
              settings: {
                projectId: "proj-1",
                coordinatorProfileId: "default:codex",
                agents: parsedBody.agents,
                instructions: "",
                decisions: "",
                maxConcurrentTasks: 2,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
      }) as unknown as typeof fetch;

      const api = createApiClient("tok");
      const m8 = createHttpM8Client("tok");

      await api.getAgentSettings();
      await api.listProfileChecks();
      await api.checkProfile("default:claude", { model: "claude-opus-4-6" });

      const appRes = await executeAppAgentSettingsSave({
        draft: {
          coordinatorProfileId: "default:claude",
          coordinatorModel: "claude-opus-4-6",
          workers: [{ rowId: "w1", profileId: "default:codex", model: "gpt-5.4" }],
          workersTouched: true,
        },
        updateAgentSettings: payload => api.updateAgentSettings(payload),
      });
      expect(appRes.ok).toBe(true);

      const currentSettings: ProjectSettings = {
        projectId: "proj-1",
        coordinatorProfileId: "default:claude",
        agents: { orchestration: { coordinator: { profileId: "default:claude" }, workers: [] } },
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
      };
      const selectCoordinator = async (
        choice: { profileId: string; model?: string },
        confirmationToken?: string,
      ) => {
        const res = await m8.selectCoordinator("proj-1", {
          profileId: choice.profileId,
          ...(choice.model ? { model: choice.model } : {}),
          ...(confirmationToken ? { providerChangeConfirmation: confirmationToken } : {}),
        });
        return res.status === "confirmation_required" ? "confirmation_required" : "updated";
      };

      const projectSaveRes = await executeProjectAgentSettingsSave({
        currentSettings,
        currentConversation: {
          projectId: "proj-1",
          coordinator: { profileId: "default:claude", sessionId: "sess-1", status: "idle" },
        },
        draft: {
          coordinatorProfileId: "default:codex",
          coordinatorModel: "gpt-5.4",
          workers: [{ rowId: "w1", profileId: "default:claude", model: "claude-sonnet-4-6" }],
          workersTouched: true,
        },
        onSelectCoordinator: selectCoordinator,
        onUpdateProjectSettings: async payload => {
          await m8.updateProjectSettings("proj-1", payload);
        },
      });
      expect(projectSaveRes.status).toBe("confirmation_required");

      if (projectSaveRes.status === "confirmation_required") {
        const confirmed = await completeConfirmedProjectCoordinatorSwitch({
          pendingCoordinator: projectSaveRes.pendingCoordinator,
          pendingWorkersToSave: projectSaveRes.pendingWorkersToSave,
          confirmationToken: "tok-switch-1",
          onSelectCoordinator: selectCoordinator,
          onUpdateProjectSettings: async payload => {
            await m8.updateProjectSettings("proj-1", payload);
          },
        });
        expect(confirmed.status).toBe("saved");
      }

      expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
        "GET /api/settings/agents",
        "GET /api/profiles/checks",
        "POST /api/profiles/default%3Aclaude/check",
        "PATCH /api/settings/agents",
        "PUT /api/projects/proj-1/conversation/coordinator",
        "PUT /api/projects/proj-1/conversation/coordinator",
        "PATCH /api/projects/proj-1/settings",
      ]);

      // Verify exact payloads for PATCH /api/settings/agents, PUT .../coordinator, and PATCH .../settings
      expect(JSON.parse(calls[3]!.body!)).toEqual({
        orchestration: {
          coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
          workers: [{ profileId: "default:codex", model: "gpt-5.4" }],
        },
      });
      expect(JSON.parse(calls[5]!.body!)).toEqual({
        profileId: "default:codex",
        model: "gpt-5.4",
        providerChangeConfirmation: "tok-switch-1",
      });
      expect(JSON.parse(calls[6]!.body!)).toEqual({
        agents: {
          orchestration: {
            coordinator: { profileId: "default:codex", model: "gpt-5.4" },
            workers: [{ profileId: "default:claude", model: "claude-sonnet-4-6" }],
          },
        },
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    const pendingChange: ProviderChangeConfirmationRequired = {
      error: "Confirm",
      code: "provider_change_confirmation_required",
      confirmationToken: "tok-switch-1",
      fromProfileId: "default:claude",
      toProfileId: "default:codex",
    };
    const { agents, profiles, checks } = makeTestCatalog();
    const confirmHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={pendingChange}
        pendingProviderChangeModel="gpt-5.4"
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(confirmHtml).toContain(STRINGS_EN.coordinator.providerChangeTitle);
    expect(confirmHtml).toContain(STRINGS_EN.coordinator.confirmSwitch);
    expect(confirmHtml).toContain("gpt-5.4");
  });

  it("renders EN and ZH strings for Settings -> Agents and runs demo/stub mode cleanly", async () => {
    const stub = createM8StubRuntime();
    const [projectsRes, agentsRes, profilesRes, checks, appSettingsRes, recordsSettings, recordsConv] =
      await Promise.all([
        stub.api.listProjects(),
        stub.api.listAgents(),
        stub.api.listProfiles(),
        stub.api.listProfileChecks(),
        stub.api.getAgentSettings(),
        stub.m8.getProjectSettings("records"),
        stub.m8.getConversation("records"),
      ]);

    const recordsProject = projectsRes.data.find(p => p.id === "records") ?? null;
    expect(recordsProject).not.toBeNull();
    expect(checks.some(c => c.auth === "authenticated" && (c.models?.length ?? 0) > 0)).toBe(true);
    expect(checks.some(c => c.auth === "unauthenticated" && Boolean(c.loginHint))).toBe(true);
    expect(checks.some(c => c.auth === "unknown")).toBe(true);
    expect(agentsRes.data.some(a => !a.available)).toBe(true);

    // Recheck works on stub
    const rechecked = await stub.api.checkProfile("default:claude", { model: "claude-opus-4-6" });
    expect(rechecked.currentModel).toBe("claude-sonnet-4-6");

    // Demo addProject copies app defaults once without starting a live session
    const added = await stub.api.addProject("/workspace/new-app");
    const addedSettings = await stub.m8.getProjectSettings(added.id);
    const addedConv = await stub.m8.getConversation(added.id);
    expect(addedSettings.settings.agents).toEqual(appSettingsRes.settings);
    expect(addedConv.conversation.coordinator).toBeNull();

    // Changing app defaults afterwards does NOT change existing project's settings
    await stub.api.updateAgentSettings({
      orchestration: { coordinator: { profileId: "default:codex" }, workers: [] },
    });
    const addedSettingsAfter = await stub.m8.getProjectSettings(added.id);
    expect(addedSettingsAfter.settings.agents).toEqual(appSettingsRes.settings);

    const dialogEnHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="agents"
        initialAgentsScope="app"
        project={recordsProject}
        settings={recordsSettings.settings}
        conversation={recordsConv.conversation}
        appAgentSettings={appSettingsRes.settings}
        initialProfileChecks={checks}
        profiles={profilesRes.data}
        agents={agentsRes.data}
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
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "Updated", agentId: "claude", env: [] })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(dialogEnHtml).toContain(STRINGS_EN.settings.tabs.agents);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.scopeAppDefaults);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.scopeThisProject);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.appDefaultsCaption);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.modeOrchestration);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.recheckAll);
    expect(dialogEnHtml).toContain(STRINGS_EN.agents.advancedProfiles);

    setUiLocale("zh");
    const dialogZhHtml = renderToStaticMarkup(
      <ProjectSettingsDialog
        initialTab="agents"
        initialAgentsScope="app"
        project={recordsProject}
        settings={{ ...recordsSettings.settings, workerAutonomy: "autonomous" }}
        conversation={recordsConv.conversation}
        appAgentSettings={appSettingsRes.settings}
        initialProfileChecks={checks}
        profiles={profilesRes.data}
        agents={agentsRes.data}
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
        onCreateProfile={async p => ({ ...p, id: "new-prof" })}
        onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "Updated", agentId: "claude", env: [] })}
        onDeleteProfile={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(dialogZhHtml).toContain(STRINGS_ZH.settings.tabs.agents);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.scopeAppDefaults);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.scopeThisProject);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.appDefaultsCaption);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.modeOrchestration);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.needsLoginSummary(1));
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.unavailableSummary(1));
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.recheckAll);
    expect(dialogZhHtml).toContain(STRINGS_ZH.agents.advancedProfiles);
  });

  it("refreshes the open project settings and conversation after saving App defaults (24.2 fix 1)", async () => {
    const projectId = "proj-no-coord";
    let state = createInitialM8ProjectState(projectId);
    state = applySettingsSnapshot(state, {
      revision: 3,
      settings: {
        projectId,
        coordinatorProfileId: null,
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
      },
    });
    state = applyConversationSnapshot(state, {
      revision: 3,
      conversation: { projectId, coordinator: null },
      entries: [],
      nextBeforeSeq: null,
    });

    expect(resolveEffectiveCoordinatorChoice(state.settings, state.conversation)).toBeNull();

    let serverAppDefaults: AgentSettings = { orchestration: {} };
    const calls: string[] = [];

    const saveRes = await executeAppAgentSettingsSave({
      draft: {
        coordinatorProfileId: "default:claude",
        coordinatorModel: "opus",
        workers: [{ rowId: "w1", profileId: "default:codex", model: "gpt-5.4" }],
        workersTouched: true,
      },
      updateAgentSettings: async payload => {
        calls.push("PATCH /api/settings/agents");
        serverAppDefaults = {
          orchestration: payload.orchestration ?? {},
        };
        return { revision: 1, settings: serverAppDefaults };
      },
      refreshActiveProject: async () => {
        await refreshProjectAfterAppDefaultsSave({
          projectId,
          getProjectSettings: async id => {
            calls.push(`GET /api/projects/${id}/settings`);
            // Server projects App defaults at the SAME project revision (3) without bumping it.
            return {
              revision: 3,
              settings: {
                projectId: id,
                coordinatorProfileId: serverAppDefaults.orchestration.coordinator?.profileId ?? null,
                agents: serverAppDefaults,
                instructions: "",
                decisions: "",
                maxConcurrentTasks: 2,
              },
            };
          },
          getConversation: async id => {
            calls.push(`GET /api/projects/${id}/conversation`);
            return {
              revision: 3,
              conversation: {
                projectId: id,
                coordinator: null,
              },
              entries: [],
              nextBeforeSeq: null,
            };
          },
          updateProjectState: (_id, updater) => {
            state = updater(state);
          },
        });
      },
    });

    expect(saveRes.ok).toBe(true);
    expect(calls).toEqual([
      "PATCH /api/settings/agents",
      `GET /api/projects/${projectId}/settings`,
      `GET /api/projects/${projectId}/conversation`,
    ]);

    const effective = resolveEffectiveCoordinatorChoice(state.settings, state.conversation);
    expect(effective).toEqual({ profileId: "default:claude", model: "opus" });
    expect(state.settings?.agents?.orchestration.workers).toEqual([
      { profileId: "default:codex", model: "gpt-5.4" },
    ]);

    // Open conversation composer is now enabled (no longer disabled / no-coordinator)
    const convHtml = renderToStaticMarkup(
      <ConversationView
        conversation={state.conversation}
        effectiveCoordinator={effective}
        entries={state.entries}
        nextBeforeSeq={state.nextBeforeSeq}
        loadingHistory={false}
        workItems={[]}
        boardScene={null}
        composerAnchors={[]}
        onOpenAgentSettings={() => {}}
        onLoadEarlier={async () => {}}
        onSendMessage={async () => {}}
        onRemoveAnchor={() => {}}
        onOpenBoardAnchor={() => {}}
        cardCallbacks={noopCallbacks}
      />,
    );
    expect(convHtml).not.toContain('data-no-coordinator="true"');
    expect(convHtml).toContain(STRINGS_EN.conversation.emptyTitle);

    // WS m8_project_settings frame with a newer revision also updates project state cleanly
    state = applyM8Frame(state, {
      type: "m8_project_settings",
      revision: 4,
      settings: {
        projectId,
        coordinatorProfileId: "default:codex",
        agents: { orchestration: { coordinator: { profileId: "default:codex" }, workers: [] } },
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
      },
    });
    expect(resolveEffectiveCoordinatorChoice(state.settings, state.conversation)).toEqual({
      profileId: "default:codex",
    });

    // Demo stub also projects updated App defaults into an unconfigured project (empty-repo)
    const stub = createM8StubRuntime();
    await stub.api.updateAgentSettings({
      orchestration: {
        coordinator: { profileId: "default:codex", model: "gpt-5.4" },
        workers: [],
      },
    });
    const emptyAfter = await stub.m8.getProjectSettings("empty-repo");
    expect(emptyAfter.settings.coordinatorProfileId).toBe("default:codex");
    expect(emptyAfter.settings.agents?.orchestration.coordinator).toEqual({
      profileId: "default:codex",
      model: "gpt-5.4",
    });
  });

  it("treats unchecked and in-flight profiles as Checking... and not selectable, while keeping saved selections displayed (24.2 fix 2)", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const geminiAgent: AgentCatalogEntry = {
      id: "gemini",
      name: "Gemini CLI",
      command: "gemini",
      available: true,
      mcpSupported: true,
    };
    const geminiProfile: Profile = {
      id: "default:gemini",
      name: "Gemini CLI · default",
      agentId: "gemini",
      env: [],
    };
    const allAgents = [...agents, geminiAgent];
    const allProfiles = [...profiles, geminiProfile];

    // Right after server restart: zero cached checks
    const restartVm = deriveAgentSettingsViewModel({
      profiles: allProfiles,
      agents: allAgents,
      checksByProfileId: new Map(),
      checkingProfileIds: new Set(["default:claude", "default:codex"]),
      queuedProfileIds: new Set(["default:gemini"]),
    });

    expect(restartVm.eligibleCoordinators).toEqual([]);
    expect(restartVm.eligibleWorkers).toEqual([]);
    expect(restartVm.entriesByProfileId.get("default:claude")?.status).toBe("checking");
    expect(restartVm.entriesByProfileId.get("default:claude")?.unverified).toBe(false);
    expect(restartVm.entriesByProfileId.get("default:gemini")?.status).toBe("checking");
    expect(restartVm.entriesByProfileId.get("default:gemini")?.coordinatorEligible).toBe(false);
    expect(restartVm.entriesByProfileId.get("default:kimi")?.status).toBe("checking");
    expect(restartVm.entriesByProfileId.get("default:kimi")?.unverified).toBe(false);
    expect(restartVm.entriesByProfileId.get("default:cursor")?.status).toBe("unavailable");

    // In-flight recheck on a previously authenticated profile also marks it Checking... and unselectable
    const partialMap = new Map(checks.map(c => [c.profileId, c]));
    const recheckingVm = deriveAgentSettingsViewModel({
      profiles: allProfiles,
      agents: allAgents,
      checksByProfileId: partialMap,
      checkingProfileIds: new Set(["default:claude"]),
      queuedProfileIds: new Set(["default:codex"]),
    });
    expect(recheckingVm.entriesByProfileId.get("default:claude")?.status).toBe("checking");
    expect(recheckingVm.entriesByProfileId.get("default:claude")?.coordinatorEligible).toBe(false);
    expect(recheckingVm.entriesByProfileId.get("default:codex")?.status).toBe("checking");
    expect(recheckingVm.entriesByProfileId.get("default:codex")?.workerEligible).toBe(false);
    // Gemini has no check result yet -> NOT offered as coordinator
    expect(recheckingVm.eligibleCoordinators.map(e => e.profile.id)).not.toContain("default:gemini");
    expect(recheckingVm.eligibleCoordinators.map(e => e.profile.id)).toEqual([
      "prof:deepseek",
      "default:kimi",
    ]);

    // Existing saved selections stay displayed while checking, with Checking... badge and no false ineligible warning
    const checkingHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude", model: "opus" },
              workers: [{ profileId: "default:codex", model: "gpt-5.4" }],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
        profiles={allProfiles}
        agents={allAgents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={[]}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );

    const coordSelectMatch = checkingHtml.match(
      /<select id="m8-agents-coordinator-profile"[^>]*>([\s\S]*?)<\/select>/,
    );
    expect(coordSelectMatch?.[1]).toContain('value="default:claude"');
    expect(coordSelectMatch?.[1]).toContain(
      '<option value="default:gemini" disabled="" data-checking="true">Gemini CLI — Checking…</option>',
    );
    expect(checkingHtml).toContain('data-agent-status="checking"');
    expect(checkingHtml).toContain("m8-agent-spinner");
    expect(checkingHtml).not.toContain(STRINGS_EN.agents.statusUnverified);
    expect(checkingHtml).not.toContain(STRINGS_EN.agents.currentCoordinatorIneligibleNote);
    expect(checkingHtml).not.toContain(STRINGS_EN.agents.noEligibleCoordinators);
  });

  it("shows visible per-row status labels (Logged in, Unverified once, Checking, Needs login, Unavailable) in EN and ZH (24.2 fix 3)", () => {
    expect(getAgentProfileStatusLabel("logged_in", "en")).toBe("Logged in");
    expect(getAgentProfileStatusLabel("unverified", "en")).toBe("Unverified");
    expect(getAgentProfileStatusLabel("checking", "en")).toBe("Checking…");
    expect(getAgentProfileStatusLabel("needs_login", "en")).toBe("Needs login");
    expect(getAgentProfileStatusLabel("unavailable", "en")).toBe("Unavailable");

    expect(getAgentProfileStatusLabel("logged_in", "zh")).toBe("已登录");
    expect(getAgentProfileStatusLabel("unverified", "zh")).toBe("未验证");
    expect(getAgentProfileStatusLabel("checking", "zh")).toBe("检查中…");
    expect(getAgentProfileStatusLabel("needs_login", "zh")).toBe("需要登录");
    expect(getAgentProfileStatusLabel("unavailable", "zh")).toBe("不可用");

    const { agents, profiles, checks } = makeTestCatalog();
    // Add an unchecked profile so Checking... also renders alongside the other 4 statuses
    const pendingAgent: AgentCatalogEntry = {
      id: "mimo",
      name: "MiMo Code",
      command: "mimo",
      available: true,
      mcpSupported: true,
    };
    const pendingProfile: Profile = {
      id: "default:mimo",
      name: "MiMo Code · default",
      agentId: "mimo",
      env: [],
    };
    const allAgents = [...agents, pendingAgent];
    const allProfiles = [...profiles, pendingProfile];

    const settings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "default:claude",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
          workers: [
            { profileId: "default:kimi" },
            { profileId: "default:mimo" },
          ],
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };

    const enHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={settings}
        conversation={null}
        profiles={allProfiles}
        agents={allAgents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );

    // Every status label renders
    expect(enHtml).toContain('data-agent-status="logged_in"');
    expect(enHtml).toContain(STRINGS_EN.agents.statusLoggedIn);
    expect(enHtml).toContain('data-agent-status="unverified"');
    expect(enHtml).toContain('data-agent-status="checking"');
    expect(enHtml).toContain('data-agent-status="needs_login"');
    expect(enHtml).toContain(STRINGS_EN.agents.statusNeedsLogin);
    expect(enHtml).toContain('data-agent-status="unavailable"');
    expect(enHtml).toContain(STRINGS_EN.agents.statusUnavailable);

    // "Unverified" appears ONCE on the unverified worker row, never duplicated in <option> text
    expect(enHtml).not.toContain(`(${STRINGS_EN.agents.unverified})`);
    const unverifiedCountEn = enHtml.match(new RegExp(STRINGS_EN.agents.statusUnverified, "g")) ?? [];
    expect(unverifiedCountEn).toHaveLength(1);

    // Same in ZH
    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={settings}
        conversation={null}
        profiles={allProfiles}
        agents={allAgents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusLoggedIn);
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusUnverified);
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusChecking);
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusNeedsLogin);
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusUnavailable);
    expect(zhHtml).not.toContain(`(${STRINGS_ZH.agents.unverified})`);
    const unverifiedCountZh = zhHtml.match(new RegExp(STRINGS_ZH.agents.statusUnverified, "g")) ?? [];
    expect(unverifiedCountZh).toHaveLength(1);
  });

  it("displays model display names with ID tooltip/secondary text and falls back to ID (24.2 fix 4)", () => {
    const { agents, profiles } = makeTestCatalog();
    const claudeCheck: ProfileCheckResult = {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      models: [
        { id: "opus", name: "Opus 5.5" },
        { id: "sonnet", name: "Sonnet 5.5" },
      ],
      currentModel: "default",
      checkedAt: "2026-12-13T06:00:00.000Z",
    };
    const codexCheck: ProfileCheckResult = {
      profileId: "default:codex",
      auth: "unknown",
      mcp: true,
      models: [{ id: "gpt-6.3-astra" }],
      currentModel: "gpt-6.3-astra",
      checkedAt: "2026-12-13T06:00:00.000Z",
    };
    const checksMap = new Map<string, ProfileCheckResult>([
      ["default:claude", claudeCheck],
      ["default:codex", codexCheck],
    ]);

    expect(resolveModelDisplayName("opus", claudeCheck)).toEqual({
      id: "opus",
      name: "Opus 5.5",
      hasDistinctName: true,
    });
    expect(resolveModelDisplayName("gpt-6.3-astra", codexCheck)).toEqual({
      id: "gpt-6.3-astra",
      name: "gpt-6.3-astra",
      hasDistinctName: false,
    });
    expect(resolveModelDisplayName("custom-id", null)).toEqual({
      id: "custom-id",
      name: "custom-id",
      hasDistinctName: false,
    });

    // Header label uses display name when check is known, falls back to ID when absent
    const headerLabel = formatCoordinatorHeaderLabel({
      choice: { profileId: "default:claude", model: "opus" },
      profiles,
      agents,
      checksByProfileId: checksMap,
    });
    expect(headerLabel).toBe("Claude Code · Opus 5.5");

    const fallbackHeaderLabel = formatCoordinatorHeaderLabel({
      choice: { profileId: "default:claude", model: "opus" },
      profiles,
      agents,
    });
    expect(fallbackHeaderLabel).toBe("Claude Code · opus");

    const modelId = resolveCoordinatorHeaderModelId({
      choice: { profileId: "default:claude", model: "opus" },
      profiles,
    });
    expect(modelId).toBe("opus");

    const headerHtml = renderToStaticMarkup(
      <MiddleHeader
        project={SAMPLE_PROJECT}
        coordinator={{
          profileId: "default:claude",
          model: "opus",
          sessionId: null,
          status: "closed",
        }}
        coordinatorChoice={{ profileId: "default:claude", model: "opus" }}
        coordinatorLabel={headerLabel}
        coordinatorModelId={modelId}
        mode="chat"
        onChangeMode={() => {}}
        onOpenCoordinatorSettings={() => {}}
        isDemoMode={false}
        rightPanelOpen={false}
        onToggleRightPanel={() => {}}
        canToggleRightPanel={false}
      />,
    );
    expect(headerHtml).toContain("Claude Code · Opus 5.5");
    expect(headerHtml).toContain('data-coordinator-model-id="opus"');
    expect(headerHtml).toContain("opus");

    // ModelCombobox field shows display name and preserves ID in tooltip & data attribute
    const claudeOpts = deriveModelComboboxOptions({ check: claudeCheck });
    expect(resolveModelComboboxDisplay("opus", claudeOpts)).toEqual({
      displayText: "Opus 5.5",
      modelId: "opus",
      hasDistinctName: true,
    });
    expect(resolveModelComboboxDisplay("unknown-id", claudeOpts)).toEqual({
      displayText: "unknown-id",
      modelId: "unknown-id",
      hasDistinctName: false,
    });

    const fieldHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="Coordinator model"
        value="opus"
        options={claudeOpts}
        onChange={() => {}}
      />,
    );
    expect(fieldHtml).toContain('value="Opus 5.5"');
    expect(fieldHtml).toContain('data-model-id="opus"');
    expect(fieldHtml).toContain('title="Opus 5.5 (opus)"');

    // Settings panel shows display name for Opus and falls back to ID for Codex
    const panelHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude", model: "opus" },
              workers: [{ profileId: "default:codex", model: "gpt-6.3-astra" }],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={[claudeCheck, codexCheck]}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(panelHtml).toContain('value="Opus 5.5"');
    expect(panelHtml).toContain('value="gpt-6.3-astra"');
  });

  it("keeps Agent default free of duplicate model IDs and de-duplicates adapter model lists (24.2 fix 5)", () => {
    // Claude live-check shape: currentModel="default" + duplicate "default" & repeated ID/name entries
    const claudeCheck: ProfileCheckResult = {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      currentModel: "default",
      models: [
        { id: "default", name: "Default (recommended)" },
        { id: "opus", name: "Opus 5.5" },
        { id: "opus", name: "Opus 5.5" },
        { id: "opus-alias", name: "Opus 5.5" },
        { id: "sonnet", name: "Sonnet 5.5" },
      ],
      checkedAt: "2026-12-13T06:00:00.000Z",
    };

    const claudeOpts = deriveModelComboboxOptions({ check: claudeCheck });
    expect(claudeOpts).toEqual([
      { id: "", isDefault: true, label: STRINGS_EN.agents.agentDefaultModel },
      { id: "opus", label: "Opus 5.5", detail: "opus" },
      { id: "sonnet", label: "Sonnet 5.5", detail: "sonnet" },
    ]);

    const claudeDropdownHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="Coordinator model"
        value=""
        options={claudeOpts}
        defaultOpen={true}
        onChange={() => {}}
      />,
    );
    expect(claudeDropdownHtml).not.toContain(">default<");
    expect(claudeDropdownHtml).not.toContain("Default (recommended)");

    // Named currentModel: Agent default shows resolved display name in muted text, never raw model ID
    const namedDefaultCheck: ProfileCheckResult = {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      currentModel: "claude-sonnet-4-6",
      models: [
        { id: "claude-opus-4-6", name: "Claude Opus 4.6" },
        { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      ],
      checkedAt: "2026-12-13T06:00:00.000Z",
    };
    const namedOpts = deriveModelComboboxOptions({ check: namedDefaultCheck });
    expect(namedOpts[0]).toEqual({
      id: "",
      isDefault: true,
      label: STRINGS_EN.agents.agentDefaultModel,
      mutedHint: "Claude Sonnet 4.6",
    });
    expect(namedOpts[0]?.detail).toBeUndefined();

    const namedDropdownHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="Coordinator model"
        value=""
        options={namedOpts}
        defaultOpen={true}
        onChange={() => {}}
      />,
    );
    expect(namedDropdownHtml).toContain('class="m8-model-option-label">Agent default (Claude Sonnet 4.6)</span>');
    // Raw ID claude-sonnet-4-6 appears only once (on the real model option), never on Agent default
    const sonnetIdMatches = namedDropdownHtml.match(/>claude-sonnet-4-6</g) ?? [];
    expect(sonnetIdMatches).toHaveLength(1);

    // Raw-ID-only currentModel that also appears below: Agent default shows nothing (no duplicate ID)
    const rawIdOnlyCheck: ProfileCheckResult = {
      profileId: "default:codex",
      auth: "unknown",
      mcp: true,
      currentModel: "gpt-6.3-astra",
      models: [{ id: "gpt-6.3-astra" }, { id: "gpt-6.2-sol" }],
      checkedAt: "2026-12-13T06:00:00.000Z",
    };
    const rawOpts = deriveModelComboboxOptions({ check: rawIdOnlyCheck });
    expect(rawOpts[0]).toEqual({
      id: "",
      isDefault: true,
      label: STRINGS_EN.agents.agentDefaultModel,
    });
  });

  it("aligns Coordinator and Worker rows on identical CSS grid columns (24.2 fix 6)", () => {
    const css = readFileSync(resolve(REPO_ROOT, "apps/web/src/views/M8Shell.css"), "utf8");
    expect(css).toMatch(
      /\.m8-agent-choice-row,\s*\.m8-worker-row\s*\{[^}]*grid-template-columns:\s*\d+px\s+minmax\([^)]+\)\s+\d+px\s+\d+px;/,
    );
    expect(css).toMatch(/\.m8-agent-profile-select\s*\{[^}]*max-width:\s*none;/);

    const { agents, profiles, checks } = makeTestCatalog();
    const html = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
              workers: [{ profileId: "default:kimi" }],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
          workerAutonomy: "autonomous",
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(html).toContain("m8-agent-row-status");
    expect(html).toContain("m8-agent-row-actions");
    expect(html).toContain("m8-agent-remove-spacer");
    expect(html).toContain("m8-agent-row-sub");
  });

  it("lists Discarded Tasks in their own quiet sidebar group, never under Done (24.2 fix 7)", () => {
    const discardedTask = {
      id: "task-disc-1",
      projectId: SAMPLE_PROJECT.id,
      number: 1,
      title: "Abandoned experiment",
      brief: "Try an approach and discard it",
      profileId: "default:codex",
      branch: "ygg/task-1",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T06:00:00.000Z",
      updatedAt: "2026-12-13T06:10:00.000Z",
      state: "discarded" as const,
      discardedAt: "2026-12-13T06:10:00.000Z",
    };
    const sha = "a".repeat(40);
    const landedTask: import("@ygg/protocol").WorkItem = {
      id: "task-land-2",
      projectId: SAMPLE_PROJECT.id,
      number: 2,
      title: "Merged fix",
      brief: "Land a verified fix",
      profileId: "default:codex",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T06:00:00.000Z",
      updatedAt: "2026-12-13T06:12:00.000Z",
      state: "landed",
      baseSha: sha,
      tipSha: sha,
      targetSha: sha,
      candidateSha: sha,
      diffStat: " 1 file changed, 1 insertion(+)",
      checks: {
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-13T06:11:00.000Z",
      },
      landedAt: "2026-12-13T06:12:00.000Z",
    };

    expect(classifyWorkItemGroup(discardedTask)).toBe("discarded");
    expect(classifyWorkItemGroup(landedTask)).toBe("done");

    // Project with ONLY a discarded task must NOT show a "Done" group
    const onlyDiscardedGroups = groupWorkItemsForSidebar([discardedTask]);
    expect(onlyDiscardedGroups.done).toHaveLength(0);
    expect(onlyDiscardedGroups.discarded.map(t => t.id)).toEqual(["task-disc-1"]);

    const onlyDiscardedHtml = renderToStaticMarkup(
      <SidebarContent
        projects={[SAMPLE_PROJECT]}
        selectedProjectId={SAMPLE_PROJECT.id}
        taskGroups={onlyDiscardedGroups}
        selectedTaskId={null}
        selectedFilePath={null}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        onCollapse={() => {}}
        connectionStatus="Connected"
        isDemoMode={false}
        files={[]}
      />,
    );
    expect(onlyDiscardedHtml).not.toContain('data-sidebar-group="done"');
    expect(onlyDiscardedHtml).toContain('data-sidebar-group="discarded"');
    expect(onlyDiscardedHtml).toContain(STRINGS_EN.sidebar.groups.discarded);
    expect(onlyDiscardedHtml).toContain("Abandoned experiment");

    // Project with both landed and discarded separates them cleanly
    const mixedGroups = groupWorkItemsForSidebar([discardedTask, landedTask]);
    const mixedHtml = renderToStaticMarkup(
      <SidebarContent
        projects={[SAMPLE_PROJECT]}
        selectedProjectId={SAMPLE_PROJECT.id}
        taskGroups={mixedGroups}
        selectedTaskId={null}
        selectedFilePath={null}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        onCollapse={() => {}}
        connectionStatus="Connected"
        isDemoMode={false}
        files={[]}
      />,
    );
    const doneSection = mixedHtml.match(/data-sidebar-group="done"[\s\S]*?<\/details>/)?.[0] ?? "";
    const discardedSection =
      mixedHtml.match(/data-sidebar-group="discarded"[\s\S]*?<\/details>/)?.[0] ?? "";
    expect(doneSection).toContain("Merged fix");
    expect(doneSection).not.toContain("Abandoned experiment");
    expect(discardedSection).toContain("Abandoned experiment");
    expect(discardedSection).not.toContain("Merged fix");

    // ZH localization
    setUiLocale("zh");
    const zhHtml = renderToStaticMarkup(
      <SidebarContent
        projects={[SAMPLE_PROJECT]}
        selectedProjectId={SAMPLE_PROJECT.id}
        taskGroups={onlyDiscardedGroups}
        selectedTaskId={null}
        selectedFilePath={null}
        onSelectProject={() => {}}
        onOpenAddProject={() => {}}
        onSelectTask={() => {}}
        onSelectFile={() => {}}
        onOpenSettings={() => {}}
        onCollapse={() => {}}
        connectionStatus="Connected"
        isDemoMode={false}
        files={[]}
      />,
    );
    expect(zhHtml).not.toContain('data-sidebar-group="done"');
    expect(zhHtml).toContain(STRINGS_ZH.sidebar.groups.discarded);
  });
});

describe("Settings polish, Esc guard, and Task discard confirmation (25.2)", () => {
  afterEach(() => {
    setUiLocale("en");
  });

  it("guards Escape, backdrop click, and × when Settings has unsaved changes, and closes immediately when clean (25.2 fix 1)", () => {
    // Clean dialog closes immediately on all three triggers
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "escape",
        hasUnsavedChanges: false,
        confirmDiscardOpen: false,
      }),
    ).toEqual({ action: "close", confirmDiscardOpen: false });
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "backdrop",
        hasUnsavedChanges: false,
        confirmDiscardOpen: false,
      }),
    ).toEqual({ action: "close", confirmDiscardOpen: false });
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "close_button",
        hasUnsavedChanges: false,
        confirmDiscardOpen: false,
      }),
    ).toEqual({ action: "close", confirmDiscardOpen: false });

    // Dirty dialog asks before discarding on Escape, backdrop, and ×
    for (const trigger of ["escape", "backdrop", "close_button"] as const) {
      expect(
        evaluateSettingsCloseAttempt({
          trigger,
          hasUnsavedChanges: true,
          confirmDiscardOpen: false,
        }),
      ).toEqual({ action: "ask_discard", confirmDiscardOpen: true });
    }

    // Escape handled by an open dropdown (defaultPrevented) must NOT close or ask
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "escape",
        hasUnsavedChanges: true,
        confirmDiscardOpen: false,
        eventDefaultPrevented: true,
      }),
    ).toEqual({ action: "dismiss_confirm", confirmDiscardOpen: false });
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "escape",
        hasUnsavedChanges: false,
        confirmDiscardOpen: false,
        eventDefaultPrevented: true,
      }),
    ).toEqual({ action: "dismiss_confirm", confirmDiscardOpen: false });

    // When confirmation is open: second Escape returns to editing; backdrop/× keep confirmation open
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "escape",
        hasUnsavedChanges: true,
        confirmDiscardOpen: true,
      }),
    ).toEqual({ action: "dismiss_confirm", confirmDiscardOpen: false });
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "backdrop",
        hasUnsavedChanges: true,
        confirmDiscardOpen: true,
      }),
    ).toEqual({ action: "keep_confirm", confirmDiscardOpen: true });
    expect(
      evaluateSettingsCloseAttempt({
        trigger: "close_button",
        hasUnsavedChanges: true,
        confirmDiscardOpen: true,
      }),
    ).toEqual({ action: "keep_confirm", confirmDiscardOpen: true });

    // Project tab dirty detection also recognizes edits and clean state
    const baseSettings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "default:claude",
      instructions: "Keep links stable",
      decisions: "Use SQLite",
      maxConcurrentTasks: 2,
      workerAutonomy: "ask",
      autoFalsify: false,
    };
    expect(
      isProjectSettingsDraftDirty(baseSettings, {
        instructions: "Keep links stable",
        decisions: "Use SQLite",
        maxConcurrentTasks: "2",
        workerAutonomy: "ask",
        autoFalsify: false,
      }),
    ).toBe(false);
    expect(
      isProjectSettingsDraftDirty(baseSettings, {
        instructions: "Updated instructions",
        decisions: "Use SQLite",
        maxConcurrentTasks: "2",
        workerAutonomy: "ask",
        autoFalsify: false,
      }),
    ).toBe(true);

    // Discard confirmation UI renders in EN and ZH with Discard and Keep editing actions
    const { agents, profiles, checks } = makeTestCatalog();
    const renderDialog = (confirmOpen: boolean) =>
      renderToStaticMarkup(
        <ProjectSettingsDialog
          initialTab="agents"
          initialConfirmDiscard={confirmOpen}
          project={SAMPLE_PROJECT}
          settings={baseSettings}
          conversation={null}
          initialProfileChecks={checks}
          profiles={profiles}
          agents={agents}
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
          onCreateProfile={async p => ({ ...p, id: "p-new" })}
          onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "p", agentId: "claude", env: [] })}
          onDeleteProfile={async () => {}}
          onClose={() => {}}
        />,
      );

    expect(renderDialog(false)).not.toContain('data-settings-discard-confirm="true"');

    const enConfirmHtml = renderDialog(true);
    expect(enConfirmHtml).toContain('data-settings-discard-confirm="true"');
    expect(enConfirmHtml).toContain(STRINGS_EN.settings.discardChangesTitle);
    expect(enConfirmHtml).toContain(STRINGS_EN.settings.discardChangesConfirm);
    expect(enConfirmHtml).toContain(STRINGS_EN.settings.keepEditing);

    setUiLocale("zh");
    const zhConfirmHtml = renderDialog(true);
    expect(zhConfirmHtml).toContain('data-settings-discard-confirm="true"');
    expect(zhConfirmHtml).toContain(STRINGS_ZH.settings.discardChangesTitle);
    expect(zhConfirmHtml).toContain(STRINGS_ZH.settings.discardChangesConfirm);
    expect(zhConfirmHtml).toContain(STRINGS_ZH.settings.keepEditing);
  });

  it("asks before discarding a Ready Task, states changes/worktree are lost, separates Discard from tabs, and only discards on confirm (25.2 fix 2)", async () => {
    const sha = "a".repeat(40);
    const readyTask: import("@ygg/protocol").WorkItem = {
      id: "task-ready-1",
      projectId: SAMPLE_PROJECT.id,
      number: 7,
      title: "Add export filter",
      brief: "Support filtering exported records.",
      profileId: "default:codex",
      branch: "ygg/task-7",
      targetBranch: "main",
      featureIds: [],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-13T06:00:00.000Z",
      updatedAt: "2026-12-13T06:10:00.000Z",
      state: "ready",
      baseSha: sha,
      tipSha: sha,
      targetSha: sha,
      candidateSha: sha,
      diffStat: " 1 file changed, 12 insertions(+)",
      checks: {
        outcome: "passed",
        candidateSha: sha,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-13T06:09:00.000Z",
      },
    };

    const confirm = createDiscardConfirmation(readyTask);
    expect(confirm).toEqual({
      workItemId: "task-ready-1",
      taskNumber: 7,
      taskTitle: "Add export filter",
      branch: "ygg/task-7",
    });

    // Confirmation hides automatically if Task changes or becomes non-discardable (e.g. landed)
    expect(resolveVisibleDiscardConfirmation(confirm, readyTask)).toEqual(confirm);
    expect(
      resolveVisibleDiscardConfirmation(confirm, { ...readyTask, state: "landed", landedAt: "2026-12-13T06:12:00.000Z" }),
    ).toBeNull();
    expect(resolveVisibleDiscardConfirmation(confirm, { ...readyTask, id: "other-task" })).toBeNull();

    // Cancelling confirmation does NOT call onDiscard; confirming DOES call onDiscard
    const discardedIds: string[] = [];
    const onDiscard = async (taskId: string) => {
      discardedIds.push(taskId);
    };
    expect(
      await executeConfirmedTaskDiscard({
        confirmation: confirm,
        workItem: readyTask,
        confirmed: false,
        onDiscard,
      }),
    ).toBe("cancelled");
    expect(discardedIds).toEqual([]);

    expect(
      await executeConfirmedTaskDiscard({
        confirmation: confirm,
        workItem: readyTask,
        confirmed: true,
        onDiscard,
      }),
    ).toBe("discarded");
    expect(discardedIds).toEqual(["task-ready-1"]);

    // Rendered TaskPanel separates destructive actions from tabs and renders confirmation in EN + ZH
    const renderTaskPanel = (confirmDiscard: boolean) =>
      renderToStaticMarkup(
        <TaskPanel
          workItem={readyTask}
          detail={null}
          detailLoading={false}
          detailError={null}
          workerEvents={[]}
          workItems={[readyTask]}
          activeTab="thread"
          onChangeTab={() => {}}
          onBoardMode={false}
          onClose={() => {}}
          onSendMessage={async () => {}}
          onCancel={async () => {}}
          onDiscard={onDiscard}
          onRebaseRetest={async () => {}}
          onLand={async () => ({ status: "accepted" })}
          cardCallbacks={noopCallbacks}
          initialConfirmDiscard={confirmDiscard}
        />,
      );

    const idleHtml = renderTaskPanel(false);
    expect(idleHtml).toContain('data-task-actions-bar="true"');
    expect(idleHtml).toContain('data-destructive-actions="true"');
    expect(idleHtml).not.toContain('data-discard-confirm="true"');

    const enConfirmHtml = renderTaskPanel(true);
    expect(enConfirmHtml).toContain('data-discard-confirm="true"');
    expect(enConfirmHtml).toContain(STRINGS_EN.task.discardConfirmTitle(7));
    expect(enConfirmHtml).toContain("changes");
    expect(enConfirmHtml).toContain("worktree");
    expect(enConfirmHtml).toContain("ygg/task-7");
    expect(enConfirmHtml).toContain(STRINGS_EN.task.discardConfirmProceed);
    expect(enConfirmHtml).toContain(STRINGS_EN.task.discardConfirmCancel);

    setUiLocale("zh");
    const zhConfirmHtml = renderTaskPanel(true);
    expect(zhConfirmHtml).toContain('data-discard-confirm="true"');
    expect(zhConfirmHtml).toContain(STRINGS_ZH.task.discardConfirmTitle(7));
    expect(zhConfirmHtml).toContain("改动");
    expect(zhConfirmHtml).toContain("工作树");
    expect(zhConfirmHtml).toContain(STRINGS_ZH.task.discardConfirmProceed);
    expect(zhConfirmHtml).toContain(STRINGS_ZH.task.discardConfirmCancel);

    const css = readFileSync(resolve(REPO_ROOT, "apps/web/src/views/M8Shell.css"), "utf8");
    expect(css).toMatch(/\.m8-task-panel-destructive-actions\s*\{[^}]*margin-left:\s*auto;/);
    expect(css).toMatch(/\.m8-task-panel-actions\s*\{[^}]*border-bottom:\s*1px solid var\(--border\);/);
  });

  it("keeps checking rows listed and disabled in coordinator/worker lists without changing list length or jumping layout (25.2 fix 3)", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const checksMap = new Map(checks.map(c => [c.profileId, c]));

    // Before Recheck all: 4 eligible coordinators (claude, codex, deepseek, kimi)
    const beforeVm = deriveAgentSettingsViewModel({
      profiles,
      agents,
      checksByProfileId: checksMap,
    });
    expect(beforeVm.coordinatorOptions.map(o => o.entry.profile.id)).toEqual([
      "default:claude",
      "default:codex",
      "prof:deepseek",
      "default:kimi",
    ]);
    expect(beforeVm.coordinatorOptions.every(o => o.selectable && !o.checking)).toBe(true);

    // Mid Recheck all: claude & codex checking, deepseek queued -> SAME 4 rows in exact order, checking ones disabled!
    const midVm = deriveAgentSettingsViewModel({
      profiles,
      agents,
      checksByProfileId: checksMap,
      checkingProfileIds: new Set(["default:claude", "default:codex"]),
      queuedProfileIds: new Set(["prof:deepseek"]),
    });
    expect(midVm.coordinatorOptions.map(o => o.entry.profile.id)).toEqual([
      "default:claude",
      "default:codex",
      "prof:deepseek",
      "default:kimi",
    ]);
    expect(
      midVm.coordinatorOptions.map(o => ({
        id: o.entry.profile.id,
        selectable: o.selectable,
        checking: o.checking,
      })),
    ).toEqual([
      { id: "default:claude", selectable: false, checking: true },
      { id: "default:codex", selectable: false, checking: true },
      { id: "prof:deepseek", selectable: false, checking: true },
      { id: "default:kimi", selectable: true, checking: false },
    ]);
    // Checking entries remain excluded from eligibleCoordinators (cannot be selected)
    expect(midVm.eligibleCoordinators.map(e => e.profile.id)).toEqual(["default:kimi"]);
    // Needs-login (qwen) and non-MCP (opencode) do NOT creep into coordinatorOptions while rechecking
    expect(midVm.coordinatorOptions.map(o => o.entry.profile.id)).not.toContain("default:qwen");
    expect(midVm.coordinatorOptions.map(o => o.entry.profile.id)).not.toContain("default:opencode");

    // Rendered select shows disabled checking options with "Checking..." and NO jumping line under coordinator
    const midHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: null,
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        initialCheckingProfileIds={["default:claude", "default:codex"]}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    const coordSelect = midHtml.match(
      /<select id="m8-agents-coordinator-profile"[^>]*>([\s\S]*?)<\/select>/,
    )?.[1];
    expect(coordSelect).toContain(
      '<option value="default:claude" disabled="" data-checking="true">Claude Code — Checking…</option>',
    );
    expect(coordSelect).toContain(
      '<option value="default:codex" disabled="" data-checking="true">Codex — Checking…</option>',
    );
    expect(coordSelect).toContain('<option value="default:kimi">Kimi Code</option>');
    // Progress is in the fixed topbar slot, never as a jumping line under coordinator
    expect(midHtml).toContain("m8-agents-topbar-progress is-visible");
    expect(midHtml).not.toContain(STRINGS_EN.agents.checkingCoordinatorsHint);

    // ZH checking option label
    setUiLocale("zh");
    const zhMidHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: null,
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        initialCheckingProfileIds={["default:claude"]}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(zhMidHtml).toContain(STRINGS_ZH.agents.optionChecking("Claude Code"));
  });

  it("shows last known model display name when cached while checking, else muted ID with checking hint (25.2 fix 4)", () => {
    const { agents, profiles, checks } = makeTestCatalog();
    const claudeCheck = checks.find(c => c.profileId === "default:claude")!;
    const claudeOpts = deriveModelComboboxOptions({ check: claudeCheck });

    // 1. Cached check exists while checking -> show display name, NOT muted/checking
    expect(
      isModelIdPendingDisplayName({
        value: "claude-opus-4-6",
        options: claudeOpts,
        checking: true,
        hasCachedCheck: true,
      }),
    ).toBe(false);

    // 2. No cached check, but last-known cached display name exists -> show display name, NOT muted/checking
    const store = new Map<string, string>();
    const mockStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: key => store.get(key) ?? null,
      setItem: (key, val) => {
        store.set(key, val);
      },
    };
    const written = writeCachedModelDisplayNames([claudeCheck], mockStorage);
    expect(written["default:claude"]?.["claude-opus-4-6"]).toBe("Claude Opus 4.6");
    expect(readCachedModelDisplayNames(mockStorage)).toEqual(written);

    const emptyOpts = deriveModelComboboxOptions({ check: null });
    expect(
      resolveModelComboboxDisplay("claude-opus-4-6", emptyOpts, written["default:claude"]),
    ).toEqual({
      displayText: "Claude Opus 4.6",
      modelId: "claude-opus-4-6",
      hasDistinctName: true,
    });
    expect(
      isModelIdPendingDisplayName({
        value: "claude-opus-4-6",
        options: emptyOpts,
        checking: true,
        hasCachedCheck: false,
        cachedModelNames: written["default:claude"],
      }),
    ).toBe(false);

    // 3. No cached check AND no cached display name while checking -> muted ID with "checking" hint
    expect(
      isModelIdPendingDisplayName({
        value: "opus",
        options: emptyOpts,
        checking: true,
        hasCachedCheck: false,
      }),
    ).toBe(true);
    // Empty value (Agent default) is never muted-pending
    expect(
      isModelIdPendingDisplayName({
        value: "",
        options: emptyOpts,
        checking: true,
        hasCachedCheck: false,
      }),
    ).toBe(false);

    const uncachedCheckingHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude", model: "opus" },
              workers: [{ profileId: "default:codex", model: "gpt-6.3-astra" }],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={[]}
        initialCachedModelNames={{}}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(uncachedCheckingHtml).toContain('data-model-resolving="true"');
    expect(uncachedCheckingHtml).toContain("is-muted-id");
    expect(uncachedCheckingHtml).toContain(`data-model-checking="true">${STRINGS_EN.agents.modelCheckingHint}</span>`);

    // With cached check while rechecking: shows display name, NOT muted/checking hint
    const cachedRecheckingHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={{
          projectId: SAMPLE_PROJECT.id,
          coordinatorProfileId: "default:claude",
          agents: {
            orchestration: {
              coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
              workers: [],
            },
          },
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        }}
        conversation={null}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={checks}
        initialCheckingProfileIds={["default:claude"]}
        initialCachedModelNames={{}}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(cachedRecheckingHtml).toContain('value="Claude Opus 4.6"');
    expect(cachedRecheckingHtml).not.toContain('data-model-resolving="true"');
    expect(cachedRecheckingHtml).not.toContain('data-model-checking="true"');

    // ZH model checking hint
    setUiLocale("zh");
    const zhComboHtml = renderToStaticMarkup(
      <ModelCombobox
        ariaLabel="主 Agent 模型"
        value="opus"
        options={emptyOpts}
        resolvingName={true}
        onChange={() => {}}
      />,
    );
    expect(zhComboHtml).toContain(`data-model-checking="true">${STRINGS_ZH.agents.modelCheckingHint}</span>`);
  });

  it("shows Not set / 未设置 status and shortened coordinator placeholder before a choice, with tighter row gaps (25.2 fixes 5 & 6)", () => {
    expect(getAgentProfileStatusLabel("not_set", "en")).toBe("Not set");
    expect(getAgentProfileStatusLabel("not_set", "zh")).toBe("未设置");
    expect(STRINGS_EN.agents.selectCoordinatorPlaceholder).toBe("Choose coordinator");
    expect(STRINGS_ZH.agents.selectCoordinatorPlaceholder).toBe("选择主 Agent");

    const { agents, profiles, checks } = makeTestCatalog();
    const renderUnset = () =>
      renderToStaticMarkup(
        <AgentSettingsPanel
          project={SAMPLE_PROJECT}
          projectSettings={{
            projectId: SAMPLE_PROJECT.id,
            coordinatorProfileId: null,
            instructions: "",
            decisions: "",
            maxConcurrentTasks: 2,
          }}
          conversation={{ projectId: SAMPLE_PROJECT.id, coordinator: null }}
          profiles={profiles}
          agents={agents}
          catalogLoading={false}
          initialScope="project"
          initialProfileChecks={checks}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );

    const enHtml = renderUnset();
    expect(enHtml).toContain('data-agent-status="not_set"');
    expect(enHtml).toContain(STRINGS_EN.agents.statusNotSet);
    expect(enHtml).toContain(
      `<option value="" selected="">${STRINGS_EN.agents.selectCoordinatorPlaceholder}</option>`,
    );

    setUiLocale("zh");
    const zhHtml = renderUnset();
    expect(zhHtml).toContain('data-agent-status="not_set"');
    expect(zhHtml).toContain(STRINGS_ZH.agents.statusNotSet);
    expect(zhHtml).toContain(
      `<option value="" selected="">${STRINGS_ZH.agents.selectCoordinatorPlaceholder}</option>`,
    );

    // Tighter status and actions columns remove the wide gap between status chip and Recheck
    const css = readFileSync(resolve(REPO_ROOT, "apps/web/src/views/M8Shell.css"), "utf8");
    expect(css).toMatch(/\.m8-agent-row-status\s*\{[^}]*justify-content:\s*flex-end;/);
    expect(css).toMatch(
      /\.m8-agent-choice-row,\s*\.m8-worker-row\s*\{[^}]*grid-template-columns:\s*204px\s+minmax\(180px,\s*1fr\)\s+90px\s+96px;/,
    );
  });

  it("disables Save when unchanged in both App defaults and This project (including right after restart) and enables after an edit (25.2 fix 7)", () => {
    let seq = 0;
    const nextRowId = () => `r-${++seq}`;

    // App defaults scope: normalized comparison
    const savedApp: AgentSettings = {
      orchestration: {
        coordinator: { profileId: "default:claude", model: "opus" },
        workers: [{ profileId: "default:codex", model: "gpt-6.3-astra" }],
      },
    };
    const unchangedAppDraft = createOrchestrationDraft(savedApp.orchestration, nextRowId);
    expect(isAppAgentDraftDirty(savedApp, unchangedAppDraft)).toBe(false);

    // Whitespace-only model difference normalizes to unchanged
    expect(
      isAppAgentDraftDirty(savedApp, { ...unchangedAppDraft, coordinatorModel: "  opus  " }),
    ).toBe(false);

    // Real model edit makes it dirty
    expect(
      isAppAgentDraftDirty(savedApp, { ...unchangedAppDraft, coordinatorModel: "sonnet" }),
    ).toBe(true);

    // Reverting back makes it clean again
    expect(
      isAppAgentDraftDirty(savedApp, { ...unchangedAppDraft, coordinatorModel: "opus" }),
    ).toBe(false);

    // Worker addition/removal makes it dirty; empty saved vs empty draft is clean
    expect(isAppAgentDraftDirty(null, createOrchestrationDraft(undefined, nextRowId))).toBe(false);
    expect(
      isAppAgentDraftDirty(savedApp, { ...unchangedAppDraft, workers: [], workersTouched: true }),
    ).toBe(true);

    // This project scope (including right after restart with saved coordinator & workers, before checks finish)
    const savedProject: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "default:claude",
      agents: savedApp,
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };
    const restartConv: ProjectConversation = {
      projectId: SAMPLE_PROJECT.id,
      coordinator: {
        profileId: "default:claude",
        model: "opus",
        sessionId: null,
        status: "closed",
      },
    };
    const unchangedProjDraft = createOrchestrationDraft(
      savedProject.agents?.orchestration,
      nextRowId,
      resolveEffectiveCoordinatorChoice(savedProject, restartConv),
    );
    expect(isProjectAgentDraftDirty(savedProject, restartConv, unchangedProjDraft)).toBe(false);
    expect(
      isProjectAgentDraftDirty(savedProject, restartConv, {
        ...unchangedProjDraft,
        coordinatorModel: "sonnet",
      }),
    ).toBe(true);

    // Unconfigured project with no edits is clean
    const emptyProjSettings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: null,
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };
    const emptyProjDraft = createOrchestrationDraft(undefined, nextRowId, null);
    expect(isProjectAgentDraftDirty(emptyProjSettings, null, emptyProjDraft)).toBe(false);
    expect(
      isProjectAgentDraftDirty(emptyProjSettings, null, {
        ...emptyProjDraft,
        coordinatorProfileId: "default:claude",
      }),
    ).toBe(true);

    // Rendered Save button is disabled in both App defaults and This project when unchanged
    const { agents, profiles, checks } = makeTestCatalog();
    const appHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={savedProject}
        conversation={restartConv}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="app"
        initialAppSettings={savedApp}
        initialProfileChecks={checks}
        pendingProviderChange={null}
        onUpdateAgentSettings={async () => ({ revision: 2, settings: savedApp })}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(appHtml).toContain(
      `<button type="submit" class="btn btn-primary" disabled="">${STRINGS_EN.agents.saveAppDefaults}</button>`,
    );

    const projectRestartHtml = renderToStaticMarkup(
      <AgentSettingsPanel
        project={SAMPLE_PROJECT}
        projectSettings={savedProject}
        conversation={restartConv}
        profiles={profiles}
        agents={agents}
        catalogLoading={false}
        initialScope="project"
        initialProfileChecks={[]}
        pendingProviderChange={null}
        onSelectCoordinator={async () => {}}
        onCancelProviderChange={() => {}}
        onUpdateProjectSettings={async () => {}}
        onOpenProfilesTab={() => {}}
      />,
    );
    expect(projectRestartHtml).toContain(
      `<button type="submit" class="btn btn-primary" disabled="">${STRINGS_EN.agents.saveProjectAgents}</button>`,
    );
  });

  it("shows localized Unverified reasons (timeout, could not complete, no login status) on hover and as secondary text in EN + ZH (25.2 fix 8)", () => {
    const checkedAt = "2026-12-13T07:00:00.000Z";
    const timeoutCheck: ProfileCheckResult = {
      profileId: "default:gemini",
      auth: "unknown",
      mcp: true,
      error: "Profile check timed out",
      checkedAt,
    };
    const incompleteCheck: ProfileCheckResult = {
      profileId: "default:qwen",
      auth: "unknown",
      mcp: true,
      error: "Could not complete the isolated profile check",
      checkedAt,
    };
    const noStatusCheck: ProfileCheckResult = {
      profileId: "default:kimi",
      auth: "unknown",
      mcp: true,
      checkedAt,
    };
    const loggedInCheck: ProfileCheckResult = {
      profileId: "default:claude",
      auth: "authenticated",
      mcp: true,
      checkedAt,
    };

    // EN reasons
    expect(resolveUnverifiedReason(timeoutCheck, "en")).toEqual({
      kind: "timeout",
      text: "Check timed out",
    });
    expect(resolveUnverifiedReason(incompleteCheck, "en")).toEqual({
      kind: "incomplete",
      text: "Check could not complete",
    });
    expect(resolveUnverifiedReason(noStatusCheck, "en")).toEqual({
      kind: "no_login_status",
      text: "This agent does not report login status",
    });
    expect(resolveUnverifiedReason(loggedInCheck, "en")).toBeNull();

    // ZH reasons
    expect(resolveUnverifiedReason(timeoutCheck, "zh")).toEqual({
      kind: "timeout",
      text: "检查超时",
    });
    expect(resolveUnverifiedReason(incompleteCheck, "zh")).toEqual({
      kind: "incomplete",
      text: "检查未能完成",
    });
    expect(resolveUnverifiedReason(noStatusCheck, "zh")).toEqual({
      kind: "no_login_status",
      text: "该 Agent 未报告登录状态",
    });

    // Rendered on Coordinator and Worker rows in EN and ZH (both badge hover title and secondary text)
    const { agents, profiles } = makeTestCatalog();
    const geminiAgent: AgentCatalogEntry = {
      id: "gemini",
      name: "Gemini CLI",
      command: "gemini",
      available: true,
      mcpSupported: true,
    };
    const geminiProfile: Profile = {
      id: "default:gemini",
      name: "Gemini CLI · default",
      agentId: "gemini",
      env: [],
    };
    const allAgents = [...agents, geminiAgent];
    const allProfiles = [...profiles, geminiProfile];
    const allChecks = [loggedInCheck, timeoutCheck, incompleteCheck, noStatusCheck];

    const settings: ProjectSettings = {
      projectId: SAMPLE_PROJECT.id,
      coordinatorProfileId: "default:gemini",
      agents: {
        orchestration: {
          coordinator: { profileId: "default:gemini" },
          workers: [{ profileId: "default:qwen" }, { profileId: "default:kimi" }],
        },
      },
      instructions: "",
      decisions: "",
      maxConcurrentTasks: 2,
    };

    const renderPanel = () =>
      renderToStaticMarkup(
        <AgentSettingsPanel
          project={SAMPLE_PROJECT}
          projectSettings={settings}
          conversation={null}
          profiles={allProfiles}
          agents={allAgents}
          catalogLoading={false}
          initialScope="project"
          initialProfileChecks={allChecks}
          pendingProviderChange={null}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateProjectSettings={async () => {}}
          onOpenProfilesTab={() => {}}
        />,
      );

    const enHtml = renderPanel();
    expect(enHtml).toContain(`title="${STRINGS_EN.agents.unverifiedReasons.timeout}"`);
    expect(enHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="timeout">${STRINGS_EN.agents.unverifiedReasons.timeout}</span>`,
    );
    expect(enHtml).toContain(`title="${STRINGS_EN.agents.unverifiedReasons.incomplete}"`);
    expect(enHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="incomplete">${STRINGS_EN.agents.unverifiedReasons.incomplete}</span>`,
    );
    expect(enHtml).toContain(`title="${STRINGS_EN.agents.unverifiedReasons.noLoginStatus}"`);
    expect(enHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="no_login_status">${STRINGS_EN.agents.unverifiedReasons.noLoginStatus}</span>`,
    );

    setUiLocale("zh");
    const zhHtml = renderPanel();
    expect(zhHtml).toContain(`title="${STRINGS_ZH.agents.unverifiedReasons.timeout}"`);
    expect(zhHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="timeout">${STRINGS_ZH.agents.unverifiedReasons.timeout}</span>`,
    );
    expect(zhHtml).toContain(`title="${STRINGS_ZH.agents.unverifiedReasons.incomplete}"`);
    expect(zhHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="incomplete">${STRINGS_ZH.agents.unverifiedReasons.incomplete}</span>`,
    );
    expect(zhHtml).toContain(`title="${STRINGS_ZH.agents.unverifiedReasons.noLoginStatus}"`);
    expect(zhHtml).toContain(
      `class="m8-agent-unverified-reason" data-unverified-reason="no_login_status">${STRINGS_ZH.agents.unverifiedReasons.noLoginStatus}</span>`,
    );
  });
});
