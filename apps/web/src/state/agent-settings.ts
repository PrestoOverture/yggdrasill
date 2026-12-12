import type {
  AgentChoice,
  AgentSettings,
  AgentSettingsResponse,
  CheckProfileRequest,
  OrchestrationAgentSettings,
  Profile,
  ProfileAuth,
  ProfileCheckResult,
  ProjectConversation,
  ProjectSettings,
  PublicProfile,
  UpdateAgentSettingsRequest,
  UpdateProjectSettingsRequest,
} from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import { ApiClientError } from "../api/client.js";
import {
  deriveUnavailableAgentsWithoutProfile,
  type AgentCatalogEntry,
} from "./catalog.js";
import type { SelectCoordinatorOutcome } from "./m8-coordinator.js";

export const PROFILE_CHECK_FRESH_MS = 10 * 60 * 1000;
export const MAX_CONCURRENT_PROFILE_CHECKS = 4;

export type AgentsSettingsScope = "app" | "project";
export type AgentModeKey = "orchestration";

export type ModelComboboxOption = {
  id: string;
  label: string;
  isDefault?: boolean;
  detail?: string;
};

export type AgentProfileEntry = {
  profile: Profile | PublicProfile;
  agent?: AgentCatalogEntry;
  agentName: string;
  displayName: string;
  installed: boolean;
  unavailableReason?: string;
  check?: ProfileCheckResult;
  checking: boolean;
  checkError?: string;
  auth: ProfileAuth;
  mcp: boolean;
  autonomousEligible: boolean;
  needsLogin: boolean;
  unverified: boolean;
  workerEligible: boolean;
  coordinatorEligible: boolean;
};

export type UnavailableAgentEntry = {
  key: string;
  displayName: string;
  agentName: string;
  reason: string;
  profile?: Profile | PublicProfile;
  agent?: AgentCatalogEntry;
};

export type AgentSettingsViewModel = {
  eligibleCoordinators: readonly AgentProfileEntry[];
  eligibleWorkers: readonly AgentProfileEntry[];
  needsLogin: readonly AgentProfileEntry[];
  unavailable: readonly UnavailableAgentEntry[];
  entriesByProfileId: ReadonlyMap<string, AgentProfileEntry>;
  installedProfileIds: readonly string[];
};

export type WorkerRowDraft = {
  rowId: string;
  profileId: string;
  model: string;
};

export type OrchestrationDraft = {
  coordinatorProfileId: string;
  coordinatorModel: string;
  workers: WorkerRowDraft[];
  workersTouched: boolean;
};

export type ProfileChecksState = {
  checksByProfileId: ReadonlyMap<string, ProfileCheckResult>;
  checkingProfileIds: ReadonlySet<string>;
  errorsByProfileId: ReadonlyMap<string, string>;
  loadingList: boolean;
  listError: string | null;
};

export type ProjectAgentSaveResult =
  | { status: "saved"; notice: string }
  | {
      status: "confirmation_required";
      pendingCoordinator: AgentChoice;
      pendingWorkersToSave: AgentChoice[] | null;
    }
  | { status: "error"; error: string };

export type AppAgentSaveResult =
  | { ok: true; notice: string; response: AgentSettingsResponse }
  | { ok: false; error: string };

const AUTONOMOUS_ELIGIBLE_FALLBACK_AGENTS = new Set(["claude", "codex"]);

/**
 * Returns whether an agent supports autonomous worker mode.
 * Uses `agent.autonomousWorkerEligible` when supplied by the server, falling back
 * to `claude` and `codex` when absent.
 */
export function isAgentAutonomousEligible(
  agentId: string,
  agent?: Pick<AgentCatalogEntry, "autonomousWorkerEligible"> | null,
): boolean {
  if (typeof agent?.autonomousWorkerEligible === "boolean") {
    return agent.autonomousWorkerEligible;
  }
  return AUTONOMOUS_ELIGIBLE_FALLBACK_AGENTS.has(agentId);
}

/**
 * Normalizes a draft `{ profileId, model? }` selection for the protocol schema,
 * trimming whitespace and omitting `model` when empty.
 */
export function normalizeAgentChoice(choice: {
  profileId: string;
  model?: string;
}): AgentChoice | null {
  const profileId = choice.profileId.trim();
  if (!profileId) return null;
  const model = choice.model?.trim();
  return model ? { profileId, model } : { profileId };
}

/**
 * Normalizes worker pool rows into unique `{ profileId, model? }` entries.
 * Allows multiple distinct models of the same profile while dropping exact duplicates.
 */
export function normalizeWorkerChoices(
  rows: readonly { profileId: string; model?: string }[],
): AgentChoice[] {
  const seen = new Set<string>();
  const result: AgentChoice[] = [];
  for (const row of rows) {
    const normalized = normalizeAgentChoice(row);
    if (!normalized) continue;
    const key = `${normalized.profileId}\0${normalized.model ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

/**
 * Compares two optional AgentChoice values by both `profileId` and `model`.
 */
export function agentChoicesEqual(
  a: AgentChoice | null | undefined,
  b: AgentChoice | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.profileId === b.profileId && (a.model ?? "") === (b.model ?? "");
}

/**
 * Compares two worker pool arrays pairwise by `(profileId, model)`.
 */
export function workerPoolsEqual(
  a: readonly AgentChoice[] | undefined,
  b: readonly AgentChoice[] | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  return a.every((item, index) => agentChoicesEqual(item, b[index]));
}

/**
 * Resolves the effective coordinator `{ profileId, model? }` for a project from
 * `settings.agents.orchestration.coordinator`, `conversation.coordinator`, or
 * legacy `settings.coordinatorProfileId`.
 */
export function resolveEffectiveCoordinatorChoice(
  settings: Pick<ProjectSettings, "agents" | "coordinatorProfileId"> | null | undefined,
  conversation: Pick<ProjectConversation, "coordinator"> | null | undefined,
): AgentChoice | null {
  const fromAgentSettings = settings?.agents?.orchestration?.coordinator;
  if (fromAgentSettings) {
    return fromAgentSettings.model
      ? { profileId: fromAgentSettings.profileId, model: fromAgentSettings.model }
      : { profileId: fromAgentSettings.profileId };
  }
  const fromConversation = conversation?.coordinator;
  if (fromConversation) {
    return fromConversation.model
      ? { profileId: fromConversation.profileId, model: fromConversation.model }
      : { profileId: fromConversation.profileId };
  }
  if (settings?.coordinatorProfileId) {
    return { profileId: settings.coordinatorProfileId };
  }
  return null;
}

/**
 * Formats a concise display name for a profile (e.g. `"Claude Code"` for `default:claude`,
 * or the custom profile name such as `"Claude Code · DeepSeek"`).
 */
export function formatProfileShortName(
  profile: Pick<Profile | PublicProfile, "id" | "name" | "agentId">,
  agent?: Pick<AgentCatalogEntry, "name"> | null,
): string {
  if (profile.id.startsWith("default:")) {
    if (agent?.name) return agent.name;
    return profile.name.replace(/\s*·\s*default$/i, "").trim() || profile.name;
  }
  return profile.name;
}

/**
 * Formats the quiet header pill label for the project's effective coordinator
 * (e.g. `"Claude Code · opus"` or `"Claude Code"`). Returns null when unset.
 */
export function formatCoordinatorHeaderLabel(params: {
  choice: AgentChoice | null | undefined;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  fallbackProfileName?: string | null;
}): string | null {
  const { choice, profiles, agents, fallbackProfileName } = params;
  if (!choice) return null;
  const profile = profiles.find(item => item.id === choice.profileId);
  const agent = profile ? agents.find(item => item.id === profile.agentId) : undefined;
  const baseName = profile
    ? formatProfileShortName(profile, agent)
    : (fallbackProfileName ?? choice.profileId);
  const effectiveModel = choice.model ?? profile?.model;
  return effectiveModel ? `${baseName} · ${effectiveModel}` : baseName;
}

/**
 * Derives grouped eligibility lists for Settings → Agents from profiles, agents,
 * and cached/in-flight login checks.
 */
export function deriveAgentSettingsViewModel(params: {
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  checksByProfileId: ReadonlyMap<string, ProfileCheckResult>;
  checkingProfileIds?: ReadonlySet<string>;
  errorsByProfileId?: ReadonlyMap<string, string>;
  locale?: UiLocale;
}): AgentSettingsViewModel {
  const {
    profiles,
    agents,
    checksByProfileId,
    checkingProfileIds = new Set<string>(),
    errorsByProfileId = new Map<string, string>(),
    locale,
  } = params;
  const s = getStrings(locale);
  const agentById = new Map(agents.map(agent => [agent.id, agent]));
  const hasRegistry = agents.length > 0;

  const eligibleCoordinators: AgentProfileEntry[] = [];
  const eligibleWorkers: AgentProfileEntry[] = [];
  const needsLogin: AgentProfileEntry[] = [];
  const unavailable: UnavailableAgentEntry[] = [];
  const entriesByProfileId = new Map<string, AgentProfileEntry>();
  const installedProfileIds: string[] = [];

  for (const profile of profiles) {
    const agent = agentById.get(profile.agentId);
    const installed = agent ? agent.available : !hasRegistry;
    const agentName = agent?.name ?? profile.agentId;
    const displayName = formatProfileShortName(profile, agent);
    const unavailableReason = installed
      ? undefined
      : (agent?.reason ?? s.agents.notInstalledReason);

    const check = checksByProfileId.get(profile.id);
    const checking = checkingProfileIds.has(profile.id);
    const checkError = errorsByProfileId.get(profile.id);
    const auth: ProfileAuth = check?.auth ?? "unknown";
    const mcp = check ? check.mcp : agent?.mcpSupported !== false;
    const autonomousEligible = isAgentAutonomousEligible(profile.agentId, agent);
    const isNeedsLogin = installed && auth === "unauthenticated";
    const unverified = installed && auth === "unknown";
    const workerEligible = installed && auth !== "unauthenticated";
    const coordinatorEligible = workerEligible && mcp;

    const entry: AgentProfileEntry = {
      profile,
      ...(agent ? { agent } : {}),
      agentName,
      displayName,
      installed,
      ...(unavailableReason !== undefined ? { unavailableReason } : {}),
      ...(check ? { check } : {}),
      checking,
      ...(checkError !== undefined ? { checkError } : {}),
      auth,
      mcp,
      autonomousEligible,
      needsLogin: isNeedsLogin,
      unverified,
      workerEligible,
      coordinatorEligible,
    };
    entriesByProfileId.set(profile.id, entry);

    if (!installed) {
      unavailable.push({
        key: `profile:${profile.id}`,
        displayName: profile.id.startsWith("default:") ? displayName : profile.name,
        agentName,
        reason: unavailableReason ?? s.agents.notInstalledReason,
        profile,
        ...(agent ? { agent } : {}),
      });
      continue;
    }

    installedProfileIds.push(profile.id);

    if (isNeedsLogin) {
      needsLogin.push(entry);
      continue;
    }

    if (coordinatorEligible) {
      eligibleCoordinators.push(entry);
    }
    if (workerEligible) {
      eligibleWorkers.push(entry);
    }
  }

  for (const agent of deriveUnavailableAgentsWithoutProfile(profiles, agents)) {
    unavailable.push({
      key: `agent:${agent.id}`,
      displayName: agent.name,
      agentName: agent.name,
      reason: agent.reason ?? s.agents.notInstalledReason,
      agent,
    });
  }

  return {
    eligibleCoordinators,
    eligibleWorkers,
    needsLogin,
    unavailable,
    entriesByProfileId,
    installedProfileIds,
  };
}

/**
 * Builds model combobox options: always starts with `"Agent default"`,
 * followed by models discovered in `ProfileCheckResult.models` (never a hardcoded list).
 */
export function deriveModelComboboxOptions(params: {
  check?: ProfileCheckResult | null;
  profile?: Pick<Profile | PublicProfile, "model"> | null;
  locale?: UiLocale;
}): ModelComboboxOption[] {
  const { check, profile, locale } = params;
  const s = getStrings(locale);
  const options: ModelComboboxOption[] = [
    {
      id: "",
      isDefault: true,
      label: profile?.model
        ? s.agents.agentDefaultModelWithProfile(profile.model)
        : s.agents.agentDefaultModel,
      ...(!profile?.model && check?.currentModel ? { detail: check.currentModel } : {}),
    },
  ];
  const seen = new Set<string>([""]);
  for (const model of check?.models ?? []) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const hasDistinctName = Boolean(model.name && model.name.trim() && model.name.trim() !== id);
    options.push({
      id,
      label: hasDistinctName ? model.name!.trim() : id,
      ...(hasDistinctName ? { detail: id } : {}),
    });
  }
  return options;
}

/**
 * Filters combobox options when the user has typed into the input; shows all options
 * when opened without typing so an existing selection does not hide alternatives.
 */
export function filterModelComboboxOptions(
  options: readonly ModelComboboxOption[],
  query: string,
  hasTyped: boolean,
): readonly ModelComboboxOption[] {
  if (!hasTyped) return options;
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return options;
  return options.filter(option => {
    if (option.isDefault) return true;
    return (
      option.id.toLowerCase().includes(trimmed) ||
      option.label.toLowerCase().includes(trimmed) ||
      (option.detail?.toLowerCase().includes(trimmed) ?? false)
    );
  });
}

/**
 * Creates a mutable form draft for an Orchestration agent configuration.
 */
export function createOrchestrationDraft(
  orchestration: OrchestrationAgentSettings | null | undefined,
  nextRowId: () => string,
  fallbackCoordinator?: AgentChoice | null,
): OrchestrationDraft {
  const coordinator = orchestration?.coordinator ?? fallbackCoordinator ?? null;
  return {
    coordinatorProfileId: coordinator?.profileId ?? "",
    coordinatorModel: coordinator?.model ?? "",
    workers: (orchestration?.workers ?? []).map(worker => ({
      rowId: nextRowId(),
      profileId: worker.profileId,
      model: worker.model ?? "",
    })),
    workersTouched: false,
  };
}

/**
 * Adds a worker row to the draft pool, preferring an eligible worker profile not yet
 * listed without an explicit model, or falling back to the first eligible profile so
 * multiple models of one profile can be added directly.
 */
export function addWorkerDraftRow(
  draft: OrchestrationDraft,
  eligibleWorkers: readonly AgentProfileEntry[],
  nextRowId: () => string,
): OrchestrationDraft {
  if (eligibleWorkers.length === 0) return draft;
  const usedDefaultProfiles = new Set(
    draft.workers.filter(row => row.model.trim() === "").map(row => row.profileId),
  );
  const preferred =
    eligibleWorkers.find(entry => !usedDefaultProfiles.has(entry.profile.id)) ?? eligibleWorkers[0]!;
  return {
    ...draft,
    workersTouched: true,
    workers: [
      ...draft.workers,
      {
        rowId: nextRowId(),
        profileId: preferred.profile.id,
        model: "",
      },
    ],
  };
}

/**
 * Removes one worker row by `rowId` from the draft pool.
 */
export function removeWorkerDraftRow(draft: OrchestrationDraft, rowId: string): OrchestrationDraft {
  return {
    ...draft,
    workersTouched: true,
    workers: draft.workers.filter(row => row.rowId !== rowId),
  };
}

/**
 * Updates one worker row's `profileId` or `model`. Changing `profileId` resets `model`
 * to empty (`Agent default`) unless a new model was explicitly provided in `patch`.
 */
export function updateWorkerDraftRow(
  draft: OrchestrationDraft,
  rowId: string,
  patch: { profileId?: string; model?: string },
): OrchestrationDraft {
  return {
    ...draft,
    workersTouched: true,
    workers: draft.workers.map(row => {
      if (row.rowId !== rowId) return row;
      const profileChanged = patch.profileId !== undefined && patch.profileId !== row.profileId;
      return {
        ...row,
        ...(patch.profileId !== undefined ? { profileId: patch.profileId } : {}),
        ...(patch.model !== undefined
          ? { model: patch.model }
          : profileChanged
            ? { model: "" }
            : {}),
      };
    }),
  };
}

/**
 * Returns true if a cached `ProfileCheckResult` is strictly younger than `maxAgeMs`
 * (default 10 minutes).
 */
export function isProfileCheckFresh(
  check: ProfileCheckResult | undefined,
  nowMs = Date.now(),
  maxAgeMs = PROFILE_CHECK_FRESH_MS,
): boolean {
  if (!check) return false;
  const checkedAtMs = Date.parse(check.checkedAt);
  if (!Number.isFinite(checkedAtMs)) return false;
  return nowMs - checkedAtMs < maxAgeMs;
}

/**
 * Returns IDs of profiles whose backing agent is installed (`available: true`).
 * Returns empty when the agent catalog is not yet loaded.
 */
export function findInstalledProfileIds(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly AgentCatalogEntry[],
): string[] {
  if (agents.length === 0) return [];
  const availableByAgentId = new Map(agents.map(agent => [agent.id, agent.available]));
  return profiles
    .filter(profile => availableByAgentId.get(profile.agentId) === true)
    .map(profile => profile.id);
}

/**
 * Returns installed profile IDs that have no cached check or whose check is older
 * than `maxAgeMs` (default 10 minutes).
 */
export function findProfilesNeedingCheck(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly AgentCatalogEntry[],
  checksByProfileId: ReadonlyMap<string, ProfileCheckResult>,
  nowMs = Date.now(),
  maxAgeMs = PROFILE_CHECK_FRESH_MS,
): string[] {
  const installedIds = findInstalledProfileIds(profiles, agents);
  return installedIds.filter(
    profileId => !isProfileCheckFresh(checksByProfileId.get(profileId), nowMs, maxAgeMs),
  );
}

export function createInitialProfileChecksState(
  initialChecks: readonly ProfileCheckResult[] = [],
): ProfileChecksState {
  return {
    checksByProfileId: new Map(initialChecks.map(check => [check.profileId, check])),
    checkingProfileIds: new Set<string>(),
    errorsByProfileId: new Map<string, string>(),
    loadingList: false,
    listError: null,
  };
}

/**
 * Coordinates loading cached profile checks (`GET /api/profiles/checks`) and running
 * bounded concurrent profile checks (`POST /api/profiles/:id/check`, <= 4 in flight)
 * when Settings → Agents opens or Recheck is clicked.
 */
export function createProfileChecksController(params: {
  listProfileChecks: () => Promise<ProfileCheckResult[]>;
  checkProfile: (profileId: string, payload?: CheckProfileRequest) => Promise<ProfileCheckResult>;
  initialChecks?: readonly ProfileCheckResult[];
  now?: () => number;
  maxConcurrency?: number;
  onStateChange: (state: ProfileChecksState) => void;
}) {
  const maxConcurrency = Math.max(1, params.maxConcurrency ?? MAX_CONCURRENT_PROFILE_CHECKS);
  const getNow = params.now ?? (() => Date.now());
  let state = createInitialProfileChecksState(params.initialChecks);
  let disposed = false;

  const emit = () => {
    if (!disposed) params.onStateChange(state);
  };

  async function runChecks(
    profileIds: readonly string[],
    modelsByProfileId?: ReadonlyMap<string, string | undefined>,
  ): Promise<void> {
    const queue: string[] = [];
    const seen = new Set<string>();
    for (const id of profileIds) {
      if (!id || seen.has(id) || state.checkingProfileIds.has(id)) continue;
      seen.add(id);
      queue.push(id);
    }
    if (queue.length === 0) return;

    const runOne = async (profileId: string) => {
      if (disposed) return;
      const nextChecking = new Set(state.checkingProfileIds);
      nextChecking.add(profileId);
      const nextErrors = new Map(state.errorsByProfileId);
      nextErrors.delete(profileId);
      state = {
        ...state,
        checkingProfileIds: nextChecking,
        errorsByProfileId: nextErrors,
      };
      emit();

      try {
        const model = modelsByProfileId?.get(profileId)?.trim();
        const result = await params.checkProfile(
          profileId,
          model ? { model } : undefined,
        );
        if (disposed) return;
        const checks = new Map(state.checksByProfileId);
        checks.set(result.profileId, result);
        const checking = new Set(state.checkingProfileIds);
        checking.delete(profileId);
        const errors = new Map(state.errorsByProfileId);
        if (result.error) {
          errors.set(profileId, result.error);
        } else {
          errors.delete(profileId);
        }
        state = {
          ...state,
          checksByProfileId: checks,
          checkingProfileIds: checking,
          errorsByProfileId: errors,
        };
        emit();
      } catch (err) {
        if (disposed) return;
        const checking = new Set(state.checkingProfileIds);
        checking.delete(profileId);
        const errors = new Map(state.errorsByProfileId);
        errors.set(
          profileId,
          err instanceof Error ? err.message : getStrings().agents.checkFailedFallback,
        );
        state = {
          ...state,
          checkingProfileIds: checking,
          errorsByProfileId: errors,
        };
        emit();
      }
    };

    const workerCount = Math.min(maxConcurrency, queue.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!disposed) {
        const nextId = queue.shift();
        if (!nextId) return;
        await runOne(nextId);
      }
    });
    await Promise.all(workers);
  }

  return {
    getState: () => state,

    async openPage(
      profiles: readonly (Profile | PublicProfile)[],
      agents: readonly AgentCatalogEntry[],
      modelsByProfileId?: ReadonlyMap<string, string | undefined>,
    ): Promise<void> {
      if (disposed) return;
      state = { ...state, loadingList: true, listError: null };
      emit();

      try {
        const checks = await params.listProfileChecks();
        if (disposed) return;
        const merged = new Map(state.checksByProfileId);
        for (const check of checks) {
          merged.set(check.profileId, check);
        }
        state = {
          ...state,
          checksByProfileId: merged,
          loadingList: false,
          listError: null,
        };
        emit();
      } catch (err) {
        if (disposed) return;
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
          state = { ...state, loadingList: false, listError: null };
          emit();
        } else {
          state = {
            ...state,
            loadingList: false,
            listError: err instanceof Error ? err.message : getStrings().agents.loadFailedFallback,
          };
          emit();
          return;
        }
      }

      const staleIds = findProfilesNeedingCheck(
        profiles,
        agents,
        state.checksByProfileId,
        getNow(),
      );
      await runChecks(staleIds, modelsByProfileId);
    },

    async recheckProfile(profileId: string, model?: string): Promise<void> {
      const models = model?.trim() ? new Map([[profileId, model.trim()]]) : undefined;
      await runChecks([profileId], models);
    },

    async recheckAll(
      profiles: readonly (Profile | PublicProfile)[],
      agents: readonly AgentCatalogEntry[],
      modelsByProfileId?: ReadonlyMap<string, string | undefined>,
    ): Promise<void> {
      const installedIds = findInstalledProfileIds(profiles, agents);
      await runChecks(installedIds, modelsByProfileId);
    },

    invalidateProfile(profileId: string): void {
      if (!state.checksByProfileId.has(profileId)) return;
      const next = new Map(state.checksByProfileId);
      next.delete(profileId);
      state = { ...state, checksByProfileId: next };
      emit();
    },

    dispose(): void {
      disposed = true;
    },
  };
}

export type ProfileChecksController = ReturnType<typeof createProfileChecksController>;

/**
 * Builds the `PATCH /api/settings/agents` request payload from an Orchestration draft.
 */
export function buildAppAgentSettingsPatch(
  draft: OrchestrationDraft,
): UpdateAgentSettingsRequest {
  const coordinator = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  const workers = normalizeWorkerChoices(draft.workers);
  return {
    orchestration: {
      ...(coordinator ? { coordinator } : {}),
      workers,
    },
  };
}

/**
 * Saves App defaults via `PATCH /api/settings/agents`.
 */
export async function executeAppAgentSettingsSave(params: {
  draft: OrchestrationDraft;
  updateAgentSettings: (payload: UpdateAgentSettingsRequest) => Promise<AgentSettingsResponse>;
  locale?: UiLocale;
}): Promise<AppAgentSaveResult> {
  const s = getStrings(params.locale);
  try {
    const response = await params.updateAgentSettings(buildAppAgentSettingsPatch(params.draft));
    return {
      ok: true,
      notice: s.agents.savedAppDefaultsNotice,
      response,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : s.agents.saveFailedFallback,
    };
  }
}

/**
 * Saves project-level agent settings:
 * - Coordinator changes go through `PUT /api/projects/:id/conversation/coordinator`
 *   (including optional `model` and preserving provider-change confirmation).
 * - Worker pool changes go through `PATCH /api/projects/:id/settings` (`agents`).
 */
export async function executeProjectAgentSettingsSave(params: {
  currentSettings: ProjectSettings | null;
  currentConversation: ProjectConversation | null;
  draft: OrchestrationDraft;
  onSelectCoordinator: (
    choice: AgentChoice,
    confirmationToken?: string,
  ) => Promise<SelectCoordinatorOutcome | void>;
  onUpdateProjectSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
  locale?: UiLocale;
}): Promise<ProjectAgentSaveResult> {
  const s = getStrings(params.locale);
  const currentCoordinator = resolveEffectiveCoordinatorChoice(
    params.currentSettings,
    params.currentConversation,
  );
  const nextCoordinator = normalizeAgentChoice({
    profileId: params.draft.coordinatorProfileId,
    model: params.draft.coordinatorModel,
  });
  const currentWorkers = params.currentSettings?.agents?.orchestration?.workers;
  const nextWorkers = normalizeWorkerChoices(params.draft.workers);

  const coordinatorChanged = !agentChoicesEqual(currentCoordinator, nextCoordinator);
  const workersChanged =
    currentWorkers !== undefined
      ? !workerPoolsEqual(currentWorkers, nextWorkers)
      : params.draft.workersTouched || nextWorkers.length > 0;

  try {
    if (coordinatorChanged && nextCoordinator) {
      const outcome = await params.onSelectCoordinator(nextCoordinator);
      if (outcome === "confirmation_required") {
        return {
          status: "confirmation_required",
          pendingCoordinator: nextCoordinator,
          pendingWorkersToSave: workersChanged ? nextWorkers : null,
        };
      }
    }

    const effectiveCoordinator = nextCoordinator ?? currentCoordinator;
    if (workersChanged || !coordinatorChanged) {
      const nextAgents: AgentSettings = {
        orchestration: {
          ...(effectiveCoordinator ? { coordinator: effectiveCoordinator } : {}),
          workers: nextWorkers,
        },
      };
      await params.onUpdateProjectSettings({ agents: nextAgents });
    }

    return {
      status: "saved",
      notice: s.agents.savedProjectAgentsNotice,
    };
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error ? err.message : s.agents.saveFailedFallback,
    };
  }
}

/**
 * Completes a pending provider-change confirmation and persists any queued worker pool
 * changes in the same user confirmation action.
 */
export async function completeConfirmedProjectCoordinatorSwitch(params: {
  pendingCoordinator: AgentChoice;
  pendingWorkersToSave: AgentChoice[] | null;
  confirmationToken: string;
  onSelectCoordinator: (
    choice: AgentChoice,
    confirmationToken?: string,
  ) => Promise<SelectCoordinatorOutcome | void>;
  onUpdateProjectSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
  locale?: UiLocale;
}): Promise<ProjectAgentSaveResult> {
  const s = getStrings(params.locale);
  try {
    const outcome = await params.onSelectCoordinator(
      params.pendingCoordinator,
      params.confirmationToken,
    );
    if (outcome === "confirmation_required") {
      return {
        status: "confirmation_required",
        pendingCoordinator: params.pendingCoordinator,
        pendingWorkersToSave: params.pendingWorkersToSave,
      };
    }
    if (params.pendingWorkersToSave !== null) {
      await params.onUpdateProjectSettings({
        agents: {
          orchestration: {
            coordinator: params.pendingCoordinator,
            workers: params.pendingWorkersToSave,
          },
        },
      });
    }
    return {
      status: "saved",
      notice: s.agents.savedProjectAgentsNotice,
    };
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error ? err.message : s.agents.saveFailedFallback,
    };
  }
}
