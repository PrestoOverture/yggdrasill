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
  ProjectConversationResponse,
  ProjectSettings,
  ProjectSettingsResponse,
  ProviderChangeConfirmationRequired,
  PublicProfile,
  UpdateAgentSettingsRequest,
  UpdateProjectSettingsRequest,
} from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import { ApiClientError } from "../api/client.js";
import { extractSignInErrorCode, localizeSignInError } from "./antigravity-accounts.js";
import { localizeDraftServerMessage } from "./board-draft.js";
import {
  deriveUnavailableAgentsWithoutProfile,
  type AgentCatalogEntry,
} from "./catalog.js";
import type { SelectCoordinatorOutcome } from "./m8-coordinator.js";
import {
  applyConversationRefresh,
  applySettingsSnapshot,
  type M8ProjectState,
} from "./m8-store.js";

export const PROFILE_CHECK_FRESH_MS = 10 * 60 * 1000;
export const MAX_CONCURRENT_PROFILE_CHECKS = 4;

export type AgentsSettingsScope = "app" | "project";
export type AgentModeKey = "orchestration";

export type AgentProfileStatus =
  | "checking"
  | "logged_in"
  | "unverified"
  | "needs_login"
  | "signed_out"
  | "unavailable";

export type AgentRowStatus = AgentProfileStatus | "not_set";

export type UnverifiedReasonKind = "timeout" | "incomplete" | "no_login_status";

export type UnverifiedReason = {
  kind: UnverifiedReasonKind;
  text: string;
};

export type ModelNameCache = Readonly<Record<string, Readonly<Record<string, string>>>>;

export type AgentSelectOption = {
  entry: AgentProfileEntry;
  selectable: boolean;
  checking: boolean;
  signedOut?: boolean;
};

export type SettingsCloseTrigger = "escape" | "backdrop" | "close_button";

export type SettingsCloseDecision =
  | { action: "close"; confirmDiscardOpen: false }
  | { action: "ask_discard"; confirmDiscardOpen: true }
  | { action: "dismiss_confirm"; confirmDiscardOpen: false }
  | { action: "keep_confirm"; confirmDiscardOpen: true };

export type ResolvedModelDisplay = {
  id: string;
  name: string;
  hasDistinctName: boolean;
};

export type ModelComboboxOption = {
  id: string;
  label: string;
  isDefault?: boolean;
  detail?: string;
  mutedHint?: string;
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
  hasFinishedCheck: boolean;
  checkError?: string;
  auth: ProfileAuth | null;
  status: AgentProfileStatus;
  mcp: boolean;
  autonomousEligible: boolean;
  needsLogin: boolean;
  unverified: boolean;
  unverifiedReason?: UnverifiedReason;
  workerEligible: boolean;
  coordinatorEligible: boolean;
  /** The last check failed and the agent can't be the coordinator without one. Stays set during a recheck. */
  couldNotCheck?: UnverifiedReason;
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
  coordinatorOptions: readonly AgentSelectOption[];
  workerOptions: readonly AgentSelectOption[];
  checking: readonly AgentProfileEntry[];
  needsLogin: readonly AgentProfileEntry[];
  /** Installed agents whose check failed. Claude Code and Codex aren't among them: they stay selectable. */
  couldNotCheck: readonly AgentProfileEntry[];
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
  queuedProfileIds: ReadonlySet<string>;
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

/** The server presumes that these can be the coordinator while their check is missing or failed. */
const PRESUMED_COORDINATOR_AGENTS = new Set(["claude", "codex"]);

const AUTONOMOUS_ELIGIBLE_FALLBACK_AGENTS = new Set(["claude", "codex", "antigravity"]);
const MANUAL_WORKER_MODES = new Set(["default", "plan", "read-only"]);

export type ImplicitFirstWorkerPreview = {
  profileId: string;
  agentName: string;
  modelName: string;
  modelId: string | null;
  label: string;
};

/**
 * Mirrors the server's `canWork` rule (`manualWorkerMode(agentId, defaultMode) !== undefined`):
 * Claude Code, Codex, and Antigravity can always start as a worker; other adapters need a manual mode.
 */
export function canProfileWorkAsFirstWorker(
  profile: Pick<Profile | PublicProfile, "agentId" | "defaultMode"> | null | undefined,
): boolean {
  if (!profile) return false;
  if (
    profile.agentId === "claude" ||
    profile.agentId === "codex" ||
    profile.agentId === "antigravity"
  ) {
    return true;
  }
  return Boolean(profile.defaultMode && MANUAL_WORKER_MODES.has(profile.defaultMode));
}

/**
 * Returns the first worker that saving will automatically add when the person picks
 * their first coordinator and leaves the worker pool untouched-empty, or `null`
 * whenever saving will keep the pool empty ("Coordinator only").
 */
export function resolveImplicitFirstWorkerPreview(params: {
  scope: AgentsSettingsScope;
  draft: OrchestrationDraft;
  savedAppSettings?: AgentSettings | null;
  projectSettings?: Pick<ProjectSettings, "agents" | "coordinatorProfileId"> | null;
  conversation?: Pick<ProjectConversation, "coordinator"> | null;
  entriesByProfileId: ReadonlyMap<string, AgentProfileEntry>;
  cachedModelNames?: ModelNameCache | null;
  locale?: UiLocale;
}): ImplicitFirstWorkerPreview | null {
  const {
    scope,
    draft,
    savedAppSettings,
    projectSettings,
    conversation,
    entriesByProfileId,
    cachedModelNames,
    locale,
  } = params;

  if (draft.workers.length > 0 || draft.workersTouched) return null;

  const coord = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  if (!coord) return null;

  if (scope === "app") {
    if (savedAppSettings?.orchestration?.coordinator) return null;
    if (savedAppSettings?.orchestration?.workers !== undefined) return null;
  } else {
    if (resolveEffectiveCoordinatorChoice(projectSettings, conversation)) return null;
    if (projectSettings?.agents?.orchestration?.workers !== undefined) return null;
    if (savedAppSettings?.orchestration?.workers !== undefined) return null;
  }

  const entry = entriesByProfileId.get(coord.profileId);
  if (!entry || !entry.workerEligible || !canProfileWorkAsFirstWorker(entry.profile)) {
    return null;
  }

  const s = getStrings(locale);
  const agentName = entry.displayName;
  const profileCache = cachedModelNames?.[coord.profileId] ?? null;

  let modelName: string;
  let modelId: string | null = null;
  if (coord.model) {
    const resolved = resolveModelDisplayName(coord.model, entry.check, profileCache);
    modelName = resolved?.name ?? coord.model;
    modelId = resolved?.id ?? coord.model;
  } else {
    const defaultOpt = deriveModelComboboxOptions({
      check: entry.check,
      profile: entry.profile,
      locale,
    })[0];
    modelName = defaultOpt?.mutedHint
      ? s.agents.agentDefaultModelWithProfile(defaultOpt.mutedHint)
      : s.agents.agentDefaultModel;
  }

  return {
    profileId: coord.profileId,
    agentName,
    modelName,
    modelId,
    label: `${agentName} · ${modelName}`,
  };
}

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
 * Returns the localized label for an agent row's status pill.
 */
export function getAgentProfileStatusLabel(
  status: AgentRowStatus,
  locale?: UiLocale,
): string {
  const s = getStrings(locale);
  switch (status) {
    case "not_set":
      return s.agents.statusNotSet;
    case "logged_in":
      return s.agents.statusLoggedIn;
    case "unverified":
      return s.agents.statusUnverified;
    case "checking":
      return s.agents.statusChecking;
    case "needs_login":
      return s.agents.statusNeedsLogin;
    case "signed_out":
      return s.agents.antigravityAccounts.signedOutStatus;
    case "unavailable":
      return s.agents.statusUnavailable;
  }
}

/**
 * Resolves a concise, localized explanation when a finished profile check returns `auth: "unknown"`.
 */
export function resolveUnverifiedReason(
  check: Pick<ProfileCheckResult, "auth" | "error"> | null | undefined,
  locale?: UiLocale,
): UnverifiedReason | null {
  if (!check || check.auth !== "unknown") return null;
  const s = getStrings(locale);
  const err = check.error?.trim();
  if (err) {
    if (/timed?\s*out|timeout/i.test(err)) {
      return { kind: "timeout", text: s.agents.unverifiedReasons.timeout };
    }
    return { kind: "incomplete", text: s.agents.unverifiedReasons.incomplete };
  }
  return { kind: "no_login_status", text: s.agents.unverifiedReasons.noLoginStatus };
}

/** Why a check failed: the reason in its result, or else the error of a request that brought no result. */
function resolveCheckFailure(
  check: ProfileCheckResult | undefined,
  requestError: string | undefined,
  locale?: UiLocale,
): UnverifiedReason | null {
  if (check?.error) return resolveUnverifiedReason({ auth: "unknown", error: check.error }, locale);
  if (!requestError) return null;
  const reasons = getStrings(locale).agents.unverifiedReasons;
  return { kind: "incomplete", text: reasons.failed(requestError) };
}

const MODEL_NAME_CACHE_KEY = "ygg.agentModelDisplayNames.v1";

function getDefaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads previously observed `{ profileId -> { modelId -> displayName } }` labels from browser storage
 * so model fields can show the last known display name across restarts while checks run.
 */
export function readCachedModelDisplayNames(
  storage: Pick<Storage, "getItem"> | null = getDefaultStorage(),
): ModelNameCache {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MODEL_NAME_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, Record<string, string>> = {};
    for (const [profileId, entries] of Object.entries(parsed as Record<string, unknown>)) {
      if (!profileId || !entries || typeof entries !== "object" || Array.isArray(entries)) continue;
      const models: Record<string, string> = {};
      for (const [modelId, name] of Object.entries(entries as Record<string, unknown>)) {
        if (typeof modelId === "string" && typeof name === "string" && modelId.trim() && name.trim()) {
          models[modelId.trim()] = name.trim();
        }
      }
      if (Object.keys(models).length > 0) {
        result[profileId] = models;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Merges discovered `{ id, name }` model display labels from finished check results into browser storage.
 */
export function writeCachedModelDisplayNames(
  checks: Iterable<ProfileCheckResult>,
  storage: Pick<Storage, "getItem" | "setItem"> | null = getDefaultStorage(),
): ModelNameCache {
  const existing = readCachedModelDisplayNames(storage);
  const next: Record<string, Record<string, string>> = {};
  for (const [profileId, models] of Object.entries(existing)) {
    next[profileId] = { ...models };
  }
  let changed = false;
  for (const check of checks) {
    if (!check.models || check.models.length === 0) continue;
    const models: Record<string, string> = {};
    for (const item of check.models) {
      const id = item.id.trim();
      const name = item.name?.trim();
      if (!id || !name) continue;
      models[id] = name;
    }
    if (Object.keys(models).length > 0) {
      // A check can list other models than an earlier one, such as after an update of the agent.
      next[check.profileId] = { ...next[check.profileId], ...models };
      changed = true;
    }
  }
  if (changed && storage) {
    try {
      storage.setItem(MODEL_NAME_CACHE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota / private-browsing storage errors.
    }
  }
  return next;
}

/**
 * Resolves a model ID to its human-readable display name from `check.models` (or last known cached names)
 * when known, falling back to the raw ID.
 */
export function resolveModelDisplayName(
  modelId: string | null | undefined,
  check?: Pick<ProfileCheckResult, "models"> | null,
  cachedModelNames?: Readonly<Record<string, string>> | null,
): ResolvedModelDisplay | null {
  const trimmedId = modelId?.trim();
  if (!trimmedId) return null;
  const match = check?.models?.find(item => item.id.trim() === trimmedId);
  const trimmedName = match?.name?.trim() || cachedModelNames?.[trimmedId]?.trim();
  const hasDistinctName = Boolean(trimmedName && trimmedName !== trimmedId);
  return {
    id: trimmedId,
    name: hasDistinctName ? trimmedName! : trimmedId,
    hasDistinctName,
  };
}

/**
 * Resolves the effective raw model ID for a coordinator choice (explicit choice model -> profile model).
 */
export function resolveCoordinatorHeaderModelId(params: {
  choice: AgentChoice | null | undefined;
  profiles: readonly (Profile | PublicProfile)[];
}): string | null {
  const { choice, profiles } = params;
  if (!choice) return null;
  const profile = profiles.find(item => item.id === choice.profileId);
  const effectiveModel = (choice.model ?? profile?.model)?.trim();
  return effectiveModel || null;
}

/**
 * Formats the quiet header pill label for the project's effective coordinator
 * (e.g. `"Claude Code · Opus 5.5"` when known, falling back to `"Claude Code · opus"` or `"Claude Code"`).
 * Returns null when unset.
 */
export function formatCoordinatorHeaderLabel(params: {
  choice: AgentChoice | null | undefined;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  /** Names from earlier checks, for the time before this page has a result. */
  cachedModelNames?: ModelNameCache | null;
  fallbackProfileName?: string | null;
}): string | null {
  const { choice, profiles, agents, checksByProfileId, cachedModelNames, fallbackProfileName } = params;
  if (!choice) return null;
  const profile = profiles.find(item => item.id === choice.profileId);
  const agent = profile ? agents.find(item => item.id === profile.agentId) : undefined;
  const baseName = profile
    ? formatProfileShortName(profile, agent)
    : (fallbackProfileName ?? choice.profileId);
  const effectiveModel = choice.model ?? profile?.model;
  const check = checksByProfileId?.get(choice.profileId);
  const modelDisplay = resolveModelDisplayName(effectiveModel, check, cachedModelNames?.[choice.profileId]);
  return modelDisplay ? `${baseName} · ${modelDisplay.name}` : baseName;
}

/**
 * Derives grouped eligibility lists for Settings → Agents from profiles, agents,
 * and cached/in-flight login checks.
 *
 * Checking ≠ unknown:
 * - Installed profiles with no check result yet or with a check in flight / queued
 *   are marked `"checking"` and are NOT selectable as coordinators or new workers.
 * - Only finished checks with `auth` in `authenticated | not_required | unknown`
 *   are selectable (and coordinators additionally require `check.mcp === true`).
 * - A failed check leaves Claude Code and Codex selectable as `"unverified"`, as on the server.
 *   Other agents that can't be the coordinator without a check are listed in `couldNotCheck`.
 */
export function deriveAgentSettingsViewModel(params: {
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  checksByProfileId: ReadonlyMap<string, ProfileCheckResult>;
  checkingProfileIds?: ReadonlySet<string>;
  queuedProfileIds?: ReadonlySet<string>;
  errorsByProfileId?: ReadonlyMap<string, string>;
  locale?: UiLocale;
}): AgentSettingsViewModel {
  const {
    profiles,
    agents,
    checksByProfileId,
    checkingProfileIds = new Set<string>(),
    queuedProfileIds = new Set<string>(),
    errorsByProfileId = new Map<string, string>(),
    locale,
  } = params;
  const s = getStrings(locale);
  const agentById = new Map(agents.map(agent => [agent.id, agent]));
  const hasRegistry = agents.length > 0;

  const eligibleCoordinators: AgentProfileEntry[] = [];
  const eligibleWorkers: AgentProfileEntry[] = [];
  const coordinatorOptions: AgentSelectOption[] = [];
  const workerOptions: AgentSelectOption[] = [];
  const checkingList: AgentProfileEntry[] = [];
  const needsLogin: AgentProfileEntry[] = [];
  const couldNotCheck: AgentProfileEntry[] = [];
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
    const inFlight = checkingProfileIds.has(profile.id) || queuedProfileIds.has(profile.id);
    const checkError = errorsByProfileId.get(profile.id);
    const autonomousEligible = isAgentAutonomousEligible(profile.agentId, agent);
    const ownSignInSignedOut = Boolean(
      profile.ownSignIn && (profile.signedIn !== true || check?.auth === "unauthenticated"),
    );

    const isChecking = installed && !ownSignInSignedOut && (inFlight || (!check && !checkError));
    const hasFinishedCheck = installed && !inFlight && check !== undefined;
    // An error of a later request is newer than the result it couldn't replace.
    const requestError = checkError !== check?.error ? checkError : undefined;
    const failure = installed && !ownSignInSignedOut && check?.auth !== "unauthenticated"
      ? resolveCheckFailure(requestError ? undefined : check, requestError, locale) : null;
    const presumed = PRESUMED_COORDINATOR_AGENTS.has(profile.agentId);

    let status: AgentProfileStatus;
    let auth: ProfileAuth | null;
    let mcp: boolean;
    let isNeedsLogin = false;
    let unverified = false;
    let unverifiedReason: UnverifiedReason | undefined;
    let workerEligible = false;
    let coordinatorEligible = false;

    if (!installed) {
      status = "unavailable";
      auth = null;
      mcp = false;
    } else if (ownSignInSignedOut) {
      // Accounts with their own sign-in stay out of the collapsed "Needs login" group
      // and cannot be chosen until signed in.
      status = "signed_out";
      auth = "unauthenticated";
      mcp = false;
    } else if (isChecking) {
      status = "checking";
      auth = null;
      mcp = false;
      // Preserve existing Needs login row in its section while Recheck is in flight.
      isNeedsLogin = check?.auth === "unauthenticated";
    } else if (failure && presumed) {
      status = "unverified";
      auth = check?.auth ?? null;
      mcp = true;
      unverified = true;
      unverifiedReason = failure;
      workerEligible = true;
      coordinatorEligible = true;
    } else if (!hasFinishedCheck) {
      // Check failed without returning a ProfileCheckResult; keep unselectable.
      status = "unavailable";
      auth = null;
      mcp = false;
    } else {
      auth = check.auth;
      mcp = check.mcp === true;
      if (check.auth === "unauthenticated") {
        status = "needs_login";
        isNeedsLogin = true;
      } else if (check.auth === "unknown") {
        status = "unverified";
        unverified = true;
        unverifiedReason = resolveUnverifiedReason(check, locale) ?? undefined;
        workerEligible = true;
        coordinatorEligible = mcp;
      } else {
        status = "logged_in";
        workerEligible = true;
        coordinatorEligible = mcp;
      }
    }

    // A result with MCP support still allows any choice, and its badge gives the reason.
    const listFailure = failure && !presumed && check?.mcp !== true ? failure : null;

    const entry: AgentProfileEntry = {
      profile,
      ...(agent ? { agent } : {}),
      agentName,
      displayName,
      installed,
      ...(unavailableReason !== undefined ? { unavailableReason } : {}),
      ...(check ? { check } : {}),
      checking: isChecking,
      hasFinishedCheck,
      ...(checkError !== undefined && !isChecking ? { checkError } : {}),
      auth,
      status,
      mcp,
      autonomousEligible,
      needsLogin: isNeedsLogin,
      unverified,
      ...(unverifiedReason ? { unverifiedReason } : {}),
      workerEligible,
      coordinatorEligible,
      ...(listFailure ? { couldNotCheck: listFailure } : {}),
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

    if (!ownSignInSignedOut) {
      installedProfileIds.push(profile.id);
    }

    if (ownSignInSignedOut) {
      coordinatorOptions.push({ entry, selectable: false, checking: false, signedOut: true });
      workerOptions.push({ entry, selectable: false, checking: false, signedOut: true });
      continue;
    }

    if (isChecking) {
      checkingList.push(entry);
    }

    if (isNeedsLogin) {
      needsLogin.push(entry);
      continue;
    }
    if (listFailure) couldNotCheck.push(entry);

    if (coordinatorEligible) {
      eligibleCoordinators.push(entry);
      coordinatorOptions.push({ entry, selectable: true, checking: false });
    } else if (
      isChecking &&
      agent?.mcpSupported !== false &&
      !(check && (check.auth === "unauthenticated" || check.mcp === false))
    ) {
      coordinatorOptions.push({ entry, selectable: false, checking: true });
    }

    if (workerEligible) {
      eligibleWorkers.push(entry);
      workerOptions.push({ entry, selectable: true, checking: false });
    } else if (isChecking && !(check && check.auth === "unauthenticated")) {
      workerOptions.push({ entry, selectable: false, checking: true });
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
    coordinatorOptions,
    workerOptions,
    checking: checkingList,
    needsLogin,
    couldNotCheck,
    unavailable,
    entriesByProfileId,
    installedProfileIds,
  };
}

function isDefaultModelSentinel(id: string): boolean {
  return id.trim().toLowerCase() === "default";
}

/**
 * Builds model combobox options: always starts with `"Agent default"`,
 * followed by de-duplicated concrete models discovered in `ProfileCheckResult.models`
 * (never a hardcoded list).
 *
 * - `"Agent default"` never displays a raw model ID that also appears as a real model below.
 *   It shows a muted resolved-default display name only when known (or nothing).
 * - Sentinel `"default"` rows and duplicate IDs/names from the adapter are de-duplicated.
 */
export function deriveModelComboboxOptions(params: {
  check?: ProfileCheckResult | null;
  profile?: Pick<Profile | PublicProfile, "model"> | null;
  locale?: UiLocale;
}): ModelComboboxOption[] {
  const { check, profile, locale } = params;
  const s = getStrings(locale);
  const defaultLabelLower = s.agents.agentDefaultModel.toLowerCase();

  const discoveredOptions: ModelComboboxOption[] = [];
  const seenIdsLower = new Set<string>([""]);
  const seenLabelsLower = new Set<string>([defaultLabelLower]);

  for (const model of check?.models ?? []) {
    const id = model.id.trim();
    if (!id || isDefaultModelSentinel(id)) continue;
    const idLower = id.toLowerCase();
    if (seenIdsLower.has(idLower)) continue;

    const trimmedName = model.name?.trim();
    const hasDistinctName = Boolean(trimmedName && trimmedName !== id);
    const label = hasDistinctName ? trimmedName! : id;
    const labelLower = label.toLowerCase();
    if (seenLabelsLower.has(labelLower)) continue;

    seenIdsLower.add(idLower);
    seenLabelsLower.add(labelLower);
    discoveredOptions.push({
      id,
      label,
      ...(hasDistinctName ? { detail: id } : {}),
    });
  }

  const candidateDefaultId = profile?.model?.trim() || check?.currentModel?.trim() || "";
  let mutedHint: string | undefined;
  if (candidateDefaultId && !isDefaultModelSentinel(candidateDefaultId)) {
    const resolved = resolveModelDisplayName(candidateDefaultId, check);
    if (resolved?.hasDistinctName) {
      mutedHint = resolved.name;
    } else if (!seenIdsLower.has(candidateDefaultId.toLowerCase())) {
      mutedHint = candidateDefaultId;
    }
  }

  return [
    {
      id: "",
      isDefault: true,
      label: s.agents.agentDefaultModel,
      ...(mutedHint ? { mutedHint } : {}),
    },
    ...discoveredOptions,
  ];
}

/**
 * Resolves what the closed/untyped ModelCombobox input should display for a saved model ID:
 * the discovered display name when known (from current options or last-known cached names,
 * with ID retained for tooltip), falling back to the raw ID.
 */
export function resolveModelComboboxDisplay(
  value: string,
  options: readonly ModelComboboxOption[],
  cachedModelNames?: Readonly<Record<string, string>> | null,
): { displayText: string; modelId: string | null; hasDistinctName: boolean } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { displayText: "", modelId: null, hasDistinctName: false };
  }
  const matched = options.find(option => !option.isDefault && option.id === trimmed);
  if (matched) {
    return {
      displayText: matched.label,
      modelId: matched.id,
      hasDistinctName: matched.label !== matched.id,
    };
  }
  const cachedName = cachedModelNames?.[trimmed]?.trim();
  if (cachedName && cachedName !== trimmed) {
    return {
      displayText: cachedName,
      modelId: trimmed,
      hasDistinctName: true,
    };
  }
  return { displayText: value, modelId: trimmed, hasDistinctName: false };
}

/**
 * Returns true when a saved raw model ID should render muted with a small "checking" hint
 * because the profile is currently being checked and no cached check result or display name exists yet.
 */
export function isModelIdPendingDisplayName(params: {
  value: string;
  options: readonly ModelComboboxOption[];
  checking: boolean;
  hasCachedCheck: boolean;
  cachedModelNames?: Readonly<Record<string, string>> | null;
}): boolean {
  if (!params.checking) return false;
  const trimmed = params.value.trim();
  if (!trimmed) return false;
  if (params.hasCachedCheck) return false;
  if (params.options.some(option => !option.isDefault && option.id === trimmed)) return false;
  if (params.cachedModelNames?.[trimmed]?.trim()) return false;
  return true;
}

/**
 * Compares an App defaults draft against the saved App defaults using normalized settings.
 */
export function isAppAgentDraftDirty(
  saved: AgentSettings | null | undefined,
  draft: OrchestrationDraft,
): boolean {
  const savedCoord = saved?.orchestration?.coordinator
    ? normalizeAgentChoice(saved.orchestration.coordinator)
    : null;
  const draftCoord = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  const savedWorkers = normalizeWorkerChoices(saved?.orchestration?.workers ?? []);
  const draftWorkers = normalizeWorkerChoices(draft.workers);
  return (
    !agentChoicesEqual(savedCoord, draftCoord) ||
    !workerPoolsEqual(savedWorkers, draftWorkers)
  );
}

/**
 * Compares a This project draft against the saved project settings + conversation
 * using normalized settings.
 */
export function isProjectAgentDraftDirty(
  currentSettings: Pick<ProjectSettings, "agents" | "coordinatorProfileId"> | null | undefined,
  currentConversation: Pick<ProjectConversation, "coordinator"> | null | undefined,
  draft: OrchestrationDraft,
): boolean {
  const savedCoordRaw = resolveEffectiveCoordinatorChoice(currentSettings, currentConversation);
  const savedCoord = savedCoordRaw ? normalizeAgentChoice(savedCoordRaw) : null;
  const draftCoord = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  const savedWorkers = normalizeWorkerChoices(
    currentSettings?.agents?.orchestration?.workers ?? [],
  );
  const draftWorkers = normalizeWorkerChoices(draft.workers);
  return (
    !agentChoicesEqual(savedCoord, draftCoord) ||
    !workerPoolsEqual(savedWorkers, draftWorkers)
  );
}

/**
 * Evaluates a Settings dialog close attempt (Escape, backdrop click, or × button).
 * Closes immediately when there are no unsaved changes; asks before discarding when dirty.
 */
export function evaluateSettingsCloseAttempt(params: {
  trigger: SettingsCloseTrigger;
  hasUnsavedChanges: boolean;
  confirmDiscardOpen: boolean;
  eventDefaultPrevented?: boolean;
}): SettingsCloseDecision {
  if (params.trigger === "escape" && params.eventDefaultPrevented) {
    return params.confirmDiscardOpen
      ? { action: "keep_confirm", confirmDiscardOpen: true }
      : { action: "dismiss_confirm", confirmDiscardOpen: false };
  }
  if (params.confirmDiscardOpen) {
    if (params.trigger === "escape") {
      return { action: "dismiss_confirm", confirmDiscardOpen: false };
    }
    return { action: "keep_confirm", confirmDiscardOpen: true };
  }
  if (params.hasUnsavedChanges) {
    return { action: "ask_discard", confirmDiscardOpen: true };
  }
  return { action: "close", confirmDiscardOpen: false };
}

export type EscapeKeyEventLike = {
  key: string;
  isComposing?: boolean;
  defaultPrevented: boolean;
  preventDefault: () => void;
};

export type EscapeKeyEventTargetLike = {
  addEventListener: (type: "keydown", listener: (event: EscapeKeyEventLike) => void) => void;
  removeEventListener: (type: "keydown", listener: (event: EscapeKeyEventLike) => void) => void;
};

/**
 * Attaches a global Escape listener on both `document` and `window` so Escape closes Settings
 * even when nothing inside the dialog has focus (or an event is dispatched on `document` alone),
 * while deduplicating events that bubble from `document` to `window` and ignoring IME composition.
 */
export function attachSettingsEscapeListener(params: {
  doc?: EscapeKeyEventTargetLike | null;
  win?: EscapeKeyEventTargetLike | null;
  onEscape: (eventDefaultPrevented: boolean) => boolean;
}): () => void {
  const handledEvents = new WeakSet<object>();
  const handleKeyDown = (event: EscapeKeyEventLike) => {
    if (event.key !== "Escape" || event.isComposing || handledEvents.has(event)) return;
    handledEvents.add(event);
    if (params.onEscape(event.defaultPrevented)) {
      event.preventDefault();
    }
  };
  params.doc?.addEventListener("keydown", handleKeyDown);
  params.win?.addEventListener("keydown", handleKeyDown);
  return () => {
    params.doc?.removeEventListener("keydown", handleKeyDown);
    params.win?.removeEventListener("keydown", handleKeyDown);
  };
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
      (option.detail?.toLowerCase().includes(trimmed) ?? false) ||
      (option.mutedHint?.toLowerCase().includes(trimmed) ?? false)
    );
  });
}

/**
 * Picks which option should be highlighted in `ModelCombobox`:
 * when the person typed a non-empty query, prefer the first matching concrete model
 * instead of `"Agent default"` at index 0 so pressing Enter selects the typed model
 * rather than silently reverting to `"Agent default"`.
 */
export function resolveHighlightedModelOptionIndex(
  visibleOptions: readonly ModelComboboxOption[],
  query: string,
  hasTyped: boolean,
): number {
  if (visibleOptions.length === 0) return 0;
  if (!hasTyped || !query.trim()) return 0;
  const firstConcrete = visibleOptions.findIndex(option => !option.isDefault);
  return firstConcrete >= 0 ? firstConcrete : 0;
}

/**
 * Builds a stable string signature of the saved project orchestration so unrelated
 * `conversation` status updates do not wipe unsaved edits in `AgentSettingsPanel`.
 */
export function projectOrchestrationSignature(
  settings: Pick<ProjectSettings, "projectId" | "agents" | "coordinatorProfileId"> | null | undefined,
  conversation: Pick<ProjectConversation, "coordinator"> | null | undefined,
): string {
  const coordinator = resolveEffectiveCoordinatorChoice(settings, conversation);
  const workers = settings?.agents?.orchestration?.workers;
  return JSON.stringify({
    projectId: settings?.projectId ?? null,
    coordinator: coordinator ?? null,
    workers: workers ?? null,
  });
}

/**
 * Resolves the coordinator and worker pool to persist when confirming a provider switch.
 * Prefers live edits in `draft` when the draft still targets the confirmed coordinator
 * profile so model/worker edits made before or during confirmation are never dropped.
 */
export function resolveConfirmedProjectSwitchInputs(params: {
  draft: OrchestrationDraft;
  pendingSwitch: { coordinator: AgentChoice; workersToSave: AgentChoice[] | null } | null;
  pendingProviderChange: Pick<ProviderChangeConfirmationRequired, "toProfileId">;
  pendingProviderChangeModel?: string | null;
  currentSettings: ProjectSettings | null;
}): {
  coordinator: AgentChoice;
  workersToSave: AgentChoice[] | null;
} {
  const { draft, pendingSwitch, pendingProviderChange, pendingProviderChangeModel, currentSettings } =
    params;
  const draftCoord = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  const currentWorkers = currentSettings?.agents?.orchestration?.workers;
  const draftWorkers = normalizeWorkerChoices(draft.workers);
  const draftWorkersChanged =
    currentWorkers !== undefined
      ? !workerPoolsEqual(currentWorkers, draftWorkers)
      : draft.workersTouched || draftWorkers.length > 0;

  if (draftCoord && draftCoord.profileId === pendingProviderChange.toProfileId) {
    return {
      coordinator: draftCoord,
      workersToSave: draftWorkersChanged ? draftWorkers : (pendingSwitch?.workersToSave ?? null),
    };
  }

  return {
    coordinator: pendingSwitch?.coordinator ?? {
      profileId: pendingProviderChange.toProfileId,
      ...(pendingProviderChangeModel ? { model: pendingProviderChangeModel } : {}),
    },
    workersToSave: pendingSwitch?.workersToSave ?? (draftWorkersChanged ? draftWorkers : null),
  };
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
    .filter(
      profile =>
        availableByAgentId.get(profile.agentId) === true &&
        !(profile.ownSignIn && profile.signedIn !== true),
    )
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
    queuedProfileIds: new Set<string>(),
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
      if (
        !id ||
        seen.has(id) ||
        state.checkingProfileIds.has(id) ||
        state.queuedProfileIds.has(id)
      ) {
        continue;
      }
      seen.add(id);
      queue.push(id);
    }
    if (queue.length === 0) return;

    const initialQueued = new Set(state.queuedProfileIds);
    for (const id of queue) {
      initialQueued.add(id);
    }
    state = {
      ...state,
      queuedProfileIds: initialQueued,
    };
    emit();

    const runOne = async (profileId: string) => {
      if (disposed) return;
      const nextQueued = new Set(state.queuedProfileIds);
      nextQueued.delete(profileId);
      const nextChecking = new Set(state.checkingProfileIds);
      nextChecking.add(profileId);
      // The last error stays until this check has its own result.
      state = {
        ...state,
        queuedProfileIds: nextQueued,
        checkingProfileIds: nextChecking,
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
        const queued = new Set(state.queuedProfileIds);
        queued.delete(profileId);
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
          queuedProfileIds: queued,
          errorsByProfileId: errors,
        };
        emit();
      } catch (err) {
        if (disposed) return;
        const checking = new Set(state.checkingProfileIds);
        checking.delete(profileId);
        const queued = new Set(state.queuedProfileIds);
        queued.delete(profileId);
        const errors = new Map(state.errorsByProfileId);
        errors.set(
          profileId,
          err instanceof Error ? err.message : getStrings().agents.checkFailedFallback,
        );
        state = {
          ...state,
          checkingProfileIds: checking,
          queuedProfileIds: queued,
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

    async refreshChecks(): Promise<void> {
      if (disposed) return;
      try {
        const checks = await params.listProfileChecks();
        if (disposed) return;
        const next = new Map<string, ProfileCheckResult>();
        for (const check of checks) {
          next.set(check.profileId, check);
        }
        state = {
          ...state,
          checksByProfileId: next,
        };
        emit();
      } catch {
        // Keep existing cached checks on transient failure.
      }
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
  saved?: AgentSettings | null,
): UpdateAgentSettingsRequest {
  const coordinator = normalizeAgentChoice({
    profileId: draft.coordinatorProfileId,
    model: draft.coordinatorModel,
  });
  // A list sent empty means "Coordinator only" on purpose. One the person didn't touch is sent only
  // if it was saved before: the save replaces the whole orchestration.
  const workers = draft.workersTouched || draft.workers.length > 0
    ? normalizeWorkerChoices(draft.workers)
    : saved?.orchestration.workers;
  return {
    orchestration: {
      ...(coordinator ? { coordinator } : {}),
      ...(workers ? { workers } : {}),
    },
  };
}

/**
 * Refreshes an open project's settings and conversation after saving App defaults,
 * because the server projects App defaults into projects that do not have a coordinator yet
 * without bumping the project's revision.
 */
export async function refreshProjectAfterAppDefaultsSave(params: {
  projectId: string;
  getProjectSettings: (projectId: string) => Promise<ProjectSettingsResponse>;
  getConversation: (projectId: string) => Promise<ProjectConversationResponse>;
  updateProjectState: (
    projectId: string,
    updater: (prev: M8ProjectState) => M8ProjectState,
  ) => void;
}): Promise<boolean> {
  const { projectId, getProjectSettings, getConversation, updateProjectState } = params;
  try {
    const [settingsRes, convRes] = await Promise.all([
      getProjectSettings(projectId),
      getConversation(projectId),
    ]);
    updateProjectState(projectId, state => {
      let next = applySettingsSnapshot(state, settingsRes, { onlyWhenNotSyncing: true });
      next = applyConversationRefresh(next, convRes);
      return next;
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves App defaults via `PATCH /api/settings/agents`, then optionally refreshes
 * the currently open project so projects without a coordinator stay in sync.
 */
export async function executeAppAgentSettingsSave(params: {
  draft: OrchestrationDraft;
  /** The App defaults as last loaded. */
  savedSettings?: AgentSettings | null;
  updateAgentSettings: (payload: UpdateAgentSettingsRequest) => Promise<AgentSettingsResponse>;
  refreshActiveProject?: () => Promise<void>;
  locale?: UiLocale;
}): Promise<AppAgentSaveResult> {
  const s = getStrings(params.locale);
  try {
    const response = await params.updateAgentSettings(buildAppAgentSettingsPatch(params.draft, params.savedSettings));
    await params.refreshActiveProject?.();
    return {
      ok: true,
      notice: s.agents.savedAppDefaultsNotice,
      response,
    };
  } catch (err) {
    if (extractSignInErrorCode(err)) {
      return {
        ok: false,
        error: localizeSignInError(err, params.locale),
      };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? localizeDraftServerMessage(err.message, params.locale)
          : s.agents.saveFailedFallback,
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
          // Never saved and not touched: leave it out, so the server can still choose the first worker.
          ...(workersChanged || currentWorkers !== undefined ? { workers: nextWorkers } : {}),
        },
      };
      await params.onUpdateProjectSettings({ agents: nextAgents });
    }

    return {
      status: "saved",
      notice: s.agents.savedProjectAgentsNotice,
    };
  } catch (err) {
    if (extractSignInErrorCode(err)) {
      return {
        status: "error",
        error: localizeSignInError(err, params.locale),
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error
          ? localizeDraftServerMessage(err.message, params.locale)
          : s.agents.saveFailedFallback,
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
    if (extractSignInErrorCode(err)) {
      return {
        status: "error",
        error: localizeSignInError(err, params.locale),
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error
          ? localizeDraftServerMessage(err.message, params.locale)
          : s.agents.saveFailedFallback,
    };
  }
}

/**
 * Collects profile IDs configured as coordinator or worker in either App defaults
 * or the active project.
 */
export function collectConfiguredProfileIds(params: {
  appSettings?: AgentSettings | null;
  projectSettings?: Pick<ProjectSettings, "agents" | "coordinatorProfileId"> | null;
  conversation?: Pick<ProjectConversation, "coordinator"> | null;
}): Set<string> {
  const ids = new Set<string>();
  const add = (profileId: string | null | undefined) => {
    const trimmed = profileId?.trim();
    if (trimmed) ids.add(trimmed);
  };
  add(params.appSettings?.orchestration?.coordinator?.profileId);
  for (const worker of params.appSettings?.orchestration?.workers ?? []) {
    add(worker.profileId);
  }
  const projectCoord = resolveEffectiveCoordinatorChoice(
    params.projectSettings,
    params.conversation,
  );
  add(projectCoord?.profileId);
  for (const worker of params.projectSettings?.agents?.orchestration?.workers ?? []) {
    add(worker.profileId);
  }
  return ids;
}

/**
 * "Couldn't be checked (N)" starts collapsed unless the project or App defaults use
 * at least one profile in that section.
 */
export function shouldCouldNotCheckStartOpen(params: {
  couldNotCheck: readonly Pick<AgentProfileEntry, "profile">[];
  appSettings?: AgentSettings | null;
  projectSettings?: Pick<ProjectSettings, "agents" | "coordinatorProfileId"> | null;
  conversation?: Pick<ProjectConversation, "coordinator"> | null;
}): boolean {
  if (params.couldNotCheck.length === 0) return false;
  const used = collectConfiguredProfileIds(params);
  return params.couldNotCheck.some(entry => used.has(entry.profile.id));
}
