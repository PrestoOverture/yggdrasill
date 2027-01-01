import type {
  AgentChoice,
  AgentQuotaError,
  Profile,
  ProfileCheckResult,
  PublicProfile,
  SessionStatus,
} from "@ygg/protocol";
import type { DraftBoardFailure, DraftBoardStarted } from "../api/client.js";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import {
  formatProfileShortName,
  resolveModelDisplayName,
  type ModelNameCache,
} from "./agent-settings.js";
import type { AgentCatalogEntry } from "./catalog.js";
import { formatLimitTime, formatQuotaHint } from "./m8-coordinator.js";
import type { SessionViewModel } from "./viewModels.js";

const PROMPT_ERROR_PREFIX = "Agent prompt failed";
const NO_OUTPUT_LOGIN_PREFIX = "Agent returned nothing — it may need login";

export type BoardDraftProjectState =
  | {
      kind: "starting";
      profileId?: string;
      agentId?: string;
      model?: string;
    }
  | {
      kind: "active";
      sessionId: string;
      profileId?: string;
      agentId?: string;
      model?: string;
    }
  | {
      kind: "failed";
      message: string;
      code?: string;
      profileId?: string;
      agentId?: string;
      model?: string;
      sessionId?: string;
      httpStatus?: number;
    };

export type DraftAgentModelLabel = {
  agentLabel: string;
  modelLabel: string;
  modelId: string | null;
  combined: string;
};

export type BoardDraftQuotaDetails = {
  headline: string;
  modelLabel: string;
  hint: string;
  resetsLabel: string | null;
  resetsAt?: string;
};

export type BoardDraftViewModel =
  | {
      kind: "running";
      status: SessionStatus;
      statusLabel: string;
      statusTone: "neutral" | "active" | "warning" | "danger" | "muted";
      agentModel: DraftAgentModelLabel | null;
      activity: string;
      sessionId: string | null;
      canDismiss: boolean;
      inFlight: boolean;
    }
  | {
      kind: "failed";
      title: string;
      agentModel: DraftAgentModelLabel | null;
      reason: string;
      quota: BoardDraftQuotaDetails | null;
      needsAgentSettings: boolean;
      sessionId: string | null;
      canDismiss: boolean;
    };

export function startedDraftState(draft: DraftBoardStarted): BoardDraftProjectState {
  return {
    kind: "active",
    sessionId: draft.sessionId,
    ...(draft.profileId ? { profileId: draft.profileId } : {}),
    ...(draft.agentId ? { agentId: draft.agentId } : {}),
    ...(draft.model ? { model: draft.model } : {}),
  };
}

export function failedDraftState(failure: DraftBoardFailure): BoardDraftProjectState {
  return {
    kind: "failed",
    message: failure.message,
    ...(failure.code ? { code: failure.code } : {}),
    ...(failure.profileId ? { profileId: failure.profileId } : {}),
    ...(failure.agentId ? { agentId: failure.agentId } : {}),
    ...(failure.model ? { model: failure.model } : {}),
    ...(failure.sessionId ? { sessionId: failure.sessionId } : {}),
    ...(failure.httpStatus !== undefined ? { httpStatus: failure.httpStatus } : {}),
  };
}

export function localizeDraftServerMessage(
  message: string,
  locale: UiLocale = getUiLocale(),
): string {
  const trimmed = message.trim();
  if (!trimmed) return "";

  const cleaned =
    trimmed.startsWith(`${PROMPT_ERROR_PREFIX}: `) &&
    trimmed.slice(PROMPT_ERROR_PREFIX.length + 2).trim().length > 0
      ? trimmed.slice(PROMPT_ERROR_PREFIX.length + 2).trim()
      : trimmed;

  if (locale === "en") {
    return cleaned === PROMPT_ERROR_PREFIX ? getStrings("en").serverMessages.promptFailed : cleaned;
  }

  const s = getStrings(locale).serverMessages;
  if (cleaned.startsWith(`${NO_OUTPUT_LOGIN_PREFIX}\n`)) {
    return `${s.noOutputLogin}${cleaned.slice(NO_OUTPUT_LOGIN_PREFIX.length)}`;
  }

  switch (cleaned) {
    case "Select a coordinator in agent settings first":
      return s.coordinatorRequired;
    case "Session service is unavailable":
      return s.sessionServiceUnavailable;
    case "Project not found":
      return s.projectNotFound;
    case "Server is stopping":
      return s.serverStopping;
    case "Coordinator profile changed before startup":
      return s.coordinatorProfileChanged;
    case "Agent is unavailable":
      return s.agentUnavailable;
    case "Invalid model ID":
      return s.invalidModelId;
    case "Draft agent requires HTTP or stdio MCP support":
      return s.draftNeedsMcp;
    case "Coordinator requires HTTP or stdio MCP support":
      return s.coordinatorNeedsMcp;
    case "Could not apply and verify the requested model. Check the profile and model selection.":
      return s.modelRejected;
    case "Session was closed":
      return s.sessionClosed;
    case "Agent reached its turn request limit":
      return s.turnRequestLimit;
    case NO_OUTPUT_LOGIN_PREFIX:
      return s.noOutputLogin;
    case PROMPT_ERROR_PREFIX:
      return s.promptFailed;
    case "Could not start the coordinator: the agent refused the selected model.":
      return s.refusedSelectedModel;
    case "Coordinator is busy":
    case "Coordinator is busy.":
      return s.coordinatorBusy;
    case "Worker turn interrupted by a server restart":
    case "Worker turn interrupted by a server restart.":
      return s.workerTurnInterruptedRestart;
    case "Context could not be restored.":
    case "Context could not be restored":
    case "context not restored":
      return s.contextNotRestored;
    case "Send a message to continue the interrupted worker turn":
    case "Send a message to continue the interrupted worker turn.":
      return s.sendMessageToContinue;
    case "Task worktree verified. Resume or send a message to continue":
    case "Task worktree verified. Resume or send a message to continue.":
      return s.worktreeVerifiedContinue;
    case "Task worktree or Git evidence could not be verified after restart":
    case "Task worktree or Git evidence could not be verified after restart.":
      return s.worktreeVerifyFailedRestart;
    case "The server restarted before saving a host check result. The Task is still ready. Review the candidate and run the host check again.":
      return s.hostCheckRestartedReady;
    case "Antigravity stopped when switched to Ask. Continue to start it with approvals.":
      return s.antigravitySwitchedToAsk;
    case "Antigravity quota exhausted. Choose another model in the profile.":
      return s.antigravityQuotaExhausted;
    case "Sign in with agy in a terminal, then check this profile again.":
      return s.antigravityLoginRequired;
    case "Unknown Antigravity model. Check the profile and choose an available model.":
      return s.antigravityUnknownModel;
    case "Antigravity could not start. Check the profile and agy installation.":
      return s.antigravityStartFailed;
    case "Antigravity could not complete the prompt.":
      return s.antigravityPromptFailed;
    default:
      return cleaned;
  }
}

export const localizeServerMessage = localizeDraftServerMessage;

export function formatDraftAgentAndModel(params: {
  profileId?: string | null;
  agentId?: string | null;
  model?: string | null;
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  locale?: UiLocale;
}): DraftAgentModelLabel | null {
  const locale = params.locale ?? getUiLocale();
  const strings = getStrings(locale);
  const profile = params.profileId
    ? params.profiles?.find(item => item.id === params.profileId)
    : undefined;
  const resolvedAgentId = params.agentId ?? profile?.agentId ?? null;
  const agent = resolvedAgentId
    ? params.agents?.find(item => item.id === resolvedAgentId)
    : undefined;

  const agentLabel = profile
    ? formatProfileShortName(profile, agent)
    : agent?.name ?? resolvedAgentId ?? params.profileId ?? null;
  if (!agentLabel) return null;

  const check = params.profileId ? params.checksByProfileId?.get(params.profileId) : undefined;
  const cachedForProfile = params.profileId ? params.cachedModelNames?.[params.profileId] : undefined;
  const rawModel = (params.model ?? profile?.model)?.trim() || null;

  let modelLabel: string;
  let modelId: string | null = null;
  if (rawModel && rawModel.toLowerCase() !== "agent default") {
    const display = resolveModelDisplayName(rawModel, check, cachedForProfile);
    modelLabel = display?.name ?? rawModel;
    modelId = display?.id ?? rawModel;
  } else {
    const defaultModel = check?.currentModel?.trim();
    if (defaultModel) {
      const display = resolveModelDisplayName(defaultModel, check, cachedForProfile);
      modelLabel = strings.agents.agentDefaultModelWithProfile(display?.name ?? defaultModel);
    } else {
      modelLabel = strings.agents.agentDefaultModel;
    }
  }

  return {
    agentLabel,
    modelLabel,
    modelId,
    combined: `${agentLabel} · ${modelLabel}`,
  };
}

export function extractSessionDraftFailure(
  session: SessionViewModel | null,
  locale: UiLocale = getUiLocale(),
): { reason: string; quota: AgentQuotaError | null } | null {
  if (!session) return null;

  for (let i = session.items.length - 1; i >= 0; i -= 1) {
    const item = session.items[i];
    if (item?.kind === "error") {
      return {
        reason: localizeDraftServerMessage(item.message, locale) || getStrings(locale).board.empty.draftStatusError,
        quota: item.quota ?? null,
      };
    }
  }

  if (session.status !== "error") return null;

  if (session.statusDetail === "no_output") {
    for (let i = session.items.length - 1; i >= 0; i -= 1) {
      const item = session.items[i];
      if (item?.kind === "status_notice" && item.detail.includes(NO_OUTPUT_LOGIN_PREFIX)) {
        return {
          reason: localizeDraftServerMessage(item.detail, locale),
          quota: null,
        };
      }
    }
    return {
      reason: getStrings(locale).serverMessages.noOutputLogin,
      quota: null,
    };
  }

  if (
    session.statusDetail &&
    session.statusDetail !== "quota" &&
    session.statusDetail !== "background"
  ) {
    return {
      reason: localizeDraftServerMessage(session.statusDetail, locale),
      quota: null,
    };
  }

  return {
    reason: getStrings(locale).board.empty.draftStatusError,
    quota: null,
  };
}

const INFRA_ONLY_MESSAGES = new Set([
  "Session service is unavailable",
  "Project not found",
  "Server is stopping",
  "Session was closed",
  "Network error",
  "Failed to fetch",
]);

export function draftFailureNeedsAgentSettings(failure: {
  message?: string;
  code?: string;
  httpStatus?: number;
  quota?: AgentQuotaError | null;
}): boolean {
  if (failure.quota) return true;
  if (failure.httpStatus === 503 || failure.httpStatus === 404) return false;
  const trimmed = failure.message?.trim() ?? "";
  if (INFRA_ONLY_MESSAGES.has(trimmed)) return false;
  return true;
}

function getDraftStatusLabel(
  status: SessionStatus,
  detail: string | undefined,
  locale: UiLocale,
): { label: string; tone: "neutral" | "active" | "warning" | "danger" | "muted" } {
  const labels = getStrings(locale).board.empty.draftStatusLabels;
  if (status === "error" && detail === "quota") {
    return { label: labels.quota, tone: "danger" };
  }
  switch (status) {
    case "starting":
      return { label: labels.starting, tone: "active" };
    case "running":
      return { label: labels.running, tone: "active" };
    case "awaiting_approval":
      return { label: labels.awaiting_approval, tone: "warning" };
    case "idle":
      return { label: labels.idle, tone: "neutral" };
    case "error":
      return { label: labels.error, tone: "danger" };
    case "closed":
      return { label: labels.closed, tone: "muted" };
    case "interrupted":
      return { label: labels.interrupted, tone: "warning" };
  }
}

function getLatestDraftActivity(session: SessionViewModel | null, locale: UiLocale): string {
  const strings = getStrings(locale);
  if (!session) return strings.board.empty.draftStatusStarting;
  for (let i = session.items.length - 1; i >= 0; i -= 1) {
    const item = session.items[i];
    if (item?.kind === "tool_call" && item.status === "in_progress") {
      return item.title;
    }
  }
  if (
    session.statusDetail &&
    session.statusDetail !== "background" &&
    session.statusDetail !== "quota" &&
    session.statusDetail !== "no_output"
  ) {
    return session.statusDetail;
  }
  if (session.status === "idle") return strings.board.empty.draftStatusFinished;
  if (session.status === "awaiting_approval") return strings.board.empty.draftStatusWaitingApproval;
  return strings.board.empty.draftStatusInspecting;
}

export function resolveBoardDraftViewModel(params: {
  tracked: BoardDraftProjectState | null;
  session: SessionViewModel | null;
  effectiveCoordinator?: AgentChoice | null;
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  locale?: UiLocale;
  nowMs?: number;
}): BoardDraftViewModel | null {
  const locale = params.locale ?? getUiLocale();
  const strings = getStrings(locale);
  const { tracked, session } = params;

  if (!tracked && !session) return null;

  const profileId =
    session?.session.profileId ??
    tracked?.profileId ??
    params.effectiveCoordinator?.profileId ??
    null;
  const agentId = session?.session.agentId ?? tracked?.agentId ?? null;
  const model =
    session?.session.model ??
    tracked?.model ??
    (tracked?.kind === "starting" ? params.effectiveCoordinator?.model : undefined) ??
    null;

  const agentModel = formatDraftAgentAndModel({
    profileId,
    agentId,
    model,
    profiles: params.profiles,
    agents: params.agents,
    checksByProfileId: params.checksByProfileId,
    cachedModelNames: params.cachedModelNames,
    locale,
  });

  if (tracked?.kind === "starting") {
    const statusInfo = getDraftStatusLabel("starting", undefined, locale);
    return {
      kind: "running",
      status: "starting",
      statusLabel: statusInfo.label,
      statusTone: statusInfo.tone,
      agentModel,
      activity: strings.board.empty.draftStatusStarting,
      sessionId: null,
      canDismiss: false,
      inFlight: true,
    };
  }

  if (tracked?.kind === "failed") {
    const sessionFailure = extractSessionDraftFailure(session, locale);
    const reason =
      sessionFailure?.reason ??
      (localizeDraftServerMessage(tracked.message, locale) || strings.board.empty.draftStatusError);
    const quota = sessionFailure?.quota ?? null;
    const quotaDetails = quota
      ? buildQuotaDetails({
          quota,
          agentModel,
          profileId,
          checksByProfileId: params.checksByProfileId,
          cachedModelNames: params.cachedModelNames,
          locale,
          nowMs: params.nowMs,
        })
      : null;

    return {
      kind: "failed",
      title: quotaDetails ? strings.board.empty.draftQuotaTitle : strings.board.empty.draftFailedTitle,
      agentModel,
      reason,
      quota: quotaDetails,
      needsAgentSettings: draftFailureNeedsAgentSettings({
        message: tracked.message,
        code: tracked.code,
        httpStatus: tracked.httpStatus,
        quota,
      }),
      sessionId: tracked.sessionId ?? session?.session.id ?? null,
      canDismiss: true,
    };
  }

  const sessionFailure = extractSessionDraftFailure(session, locale);
  if (sessionFailure) {
    const quota = sessionFailure.quota;
    const quotaDetails = quota
      ? buildQuotaDetails({
          quota,
          agentModel,
          profileId,
          checksByProfileId: params.checksByProfileId,
          cachedModelNames: params.cachedModelNames,
          locale,
          nowMs: params.nowMs,
        })
      : null;
    return {
      kind: "failed",
      title: quotaDetails ? strings.board.empty.draftQuotaTitle : strings.board.empty.draftFailedTitle,
      agentModel,
      reason: sessionFailure.reason,
      quota: quotaDetails,
      needsAgentSettings: draftFailureNeedsAgentSettings({
        message: sessionFailure.reason,
        quota,
      }),
      sessionId: session?.session.id ?? (tracked?.kind === "active" ? tracked.sessionId : null),
      canDismiss: true,
    };
  }

  const status: SessionStatus = session?.status ?? "starting";
  const statusInfo = getDraftStatusLabel(status, session?.statusDetail, locale);
  const inFlight =
    status === "starting" || status === "running" || status === "awaiting_approval";
  return {
    kind: "running",
    status,
    statusLabel: statusInfo.label,
    statusTone: statusInfo.tone,
    agentModel,
    activity: getLatestDraftActivity(session, locale),
    sessionId: session?.session.id ?? (tracked?.kind === "active" ? tracked.sessionId : null),
    canDismiss: !inFlight,
    inFlight,
  };
}

function buildQuotaDetails(params: {
  quota: AgentQuotaError;
  agentModel: DraftAgentModelLabel | null;
  profileId: string | null;
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  locale: UiLocale;
  nowMs?: number;
}): BoardDraftQuotaDetails {
  const { quota, agentModel, profileId, checksByProfileId, cachedModelNames, locale, nowMs } = params;
  const strings = getStrings(locale);
  const check = profileId ? checksByProfileId?.get(profileId) : undefined;
  const cachedForProfile = profileId ? cachedModelNames?.[profileId] : undefined;

  let modelLabel: string;
  if (!quota.model || quota.model.toLowerCase() === "agent default") {
    modelLabel = agentModel?.modelLabel ?? strings.agents.agentDefaultModel;
  } else {
    const display = resolveModelDisplayName(quota.model, check, cachedForProfile);
    modelLabel = display?.name ?? quota.model;
  }

  const subject = agentModel ? `${agentModel.agentLabel} · ${modelLabel}` : modelLabel;
  const resetsLabel = quota.resetsAt
    ? formatLimitTime(quota.resetsAt, { reset: true, locale, nowMs })
    : null;

  return {
    headline: strings.board.empty.draftQuotaReached(subject),
    modelLabel,
    hint: formatQuotaHint({ hint: quota.hint, code: quota.code }, locale),
    resetsLabel,
    ...(quota.resetsAt ? { resetsAt: quota.resetsAt } : {}),
  };
}
