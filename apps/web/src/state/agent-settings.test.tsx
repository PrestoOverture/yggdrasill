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
import {
  PROFILE_CHECK_FRESH_MS,
  addWorkerDraftRow,
  completeConfirmedProjectCoordinatorSwitch,
  createOrchestrationDraft,
  createProfileChecksController,
  deriveAgentSettingsViewModel,
  deriveModelComboboxOptions,
  executeAppAgentSettingsSave,
  executeProjectAgentSettingsSave,
  filterModelComboboxOptions,
  formatCoordinatorHeaderLabel,
  normalizeWorkerChoices,
  removeWorkerDraftRow,
  resolveEffectiveCoordinatorChoice,
  updateWorkerDraftRow,
} from "./agent-settings.js";
import type { AgentCatalogEntry } from "./catalog.js";
import { applyComposerSubmitResult, executeComposerSubmit } from "./m8-cards.js";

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
    expect(deepseekOpts[0]?.label).toBe(
      STRINGS_EN.agents.agentDefaultModelWithProfile("deepseek-chat"),
    );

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
    const pillMatches = autonomousHtml.match(/data-requires-ask-mode="true"/g) ?? [];
    expect(pillMatches).toHaveLength(1);
    expect(autonomousHtml).toContain(STRINGS_EN.agents.requiresAskMode);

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
    expect(askHtml).not.toContain('data-requires-ask-mode="true"');
    expect(askHtml).not.toContain(STRINGS_EN.agents.requiresAskMode);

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
    expect(appDefaultsHtml).not.toContain('data-requires-ask-mode="true"');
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
    expect(rechecked.currentModel).toBe("claude-opus-4-6");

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
});
