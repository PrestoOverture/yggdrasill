import {
  BOARD_SCENE_BASE_SEQ_HEADER,
  addProjectRequestSchema,
  agentSettingsResponseSchema,
  answerProfileSignInRequestSchema,
  apiErrorSchema,
  boardSampleSceneSchema,
  boardSceneM8RefreshResponseSchema,
  boardSceneSchema,
  boardTestRunResponseSchema,
  boardVerifyRequestSchema,
  boardVerifyResponseSchema,
  boardViewSchema,
  boardSyncSchema,
  draftBoardErrorSchema,
  draftBoardResponseSchema,
  landRefusalDetailsSchema,
  type BoardSyncIntent,
  browserSessionResponseSchema,
  browserSessionsResponseSchema,
  checkProfileRequestSchema,
  eventEnvelopeSchema,
  m8InvalidRequestBodySchema,
  pairingFailureResponseSchema,
  pairingLinkResponseSchema,
  pickDirectoryResponseSchema,
  presetSchema,
  profileCheckResultSchema,
  profileChecksResponseSchema,
  profileSchema,
  profileSignInSchema,
  projectGitRequiredSchema,
  projectSchema,
  publicProfileSchema,
  runSchema,
  sessionInfoSchema,
  updateAgentSettingsRequestSchema,
  type AgentSettingsResponse,
  type AnswerProfileSignInRequest,
  type BoardSampleScene,
  type BoardScene,
  type BoardSceneM8RefreshResponse,
  type BoardVerifyRequest,
  type BoardView,
  type BrowserSession,
  type CheckProfileRequest,
  type CoordinatorConfigurationChange,
  type CreatePresetRequest,
  type CreateProfileRequest,
  type CreateSessionRequest,
  type EventEnvelope,
  type MarkBoardSeenRequest,
  type PairingLinkResponse,
  type Preset,
  type Profile,
  type ProfileCheckResult,
  type ProfileSignIn,
  type Project,
  type PublicProfile,
  type ResolveApprovalRequest,
  type Run,
  type UpdateAgentSettingsRequest,
  type UpdateProfileRequest,
} from "@ygg/protocol";
import type {
  BrowserSessionCheckResult,
  PairingExchangeResponse,
} from "../state/browser-auth.js";
import {
  BOARD_CONFLICT_NOTICE,
  parseBoardTestRunResponse,
  parseDraftBoardResponse,
  type BoardSlot,
} from "../state/board.js";
import { formatBoardSyncRefusal, type BoardSyncActionResult } from "../state/board-truth.js";
import {
  normalizeAgentsResponse,
  normalizeProfilesResponse,
  type AgentCatalogEntry,
} from "../state/catalog.js";
import {
  normalizePresetsResponse,
  normalizeRunsResponse,
  normalizeWorktreeResult,
  type CreateRunPayload,
  type WebSessionInfo,
  type WorktreeActionResult,
} from "../state/orchestration.js";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  /** What changed in the coordinator's configuration, when that is why the server refused. */
  readonly changes?: readonly CoordinatorConfigurationChange[];

  constructor(status: number, message: string, code?: string, changes?: readonly CoordinatorConfigurationChange[]) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.changes = changes;
  }
}

export type ListResult<T> = {
  data: T[];
  notImplemented: boolean;
  status?: number;
  error?: string;
};

export type BoardSceneFetchResult =
  | { status: "ok"; scene: BoardScene; baseSeq: number | null }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

export type BoardSceneM8RefreshResult =
  | { status: "ok"; data: BoardSceneM8RefreshResponse }
  | { status: "not_found"; message: string }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string };

export function parseBoardSceneBaseSeqHeader(headers: Headers): number | null {
  const raw = headers.get(BOARD_SCENE_BASE_SEQ_HEADER);
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export type BoardSampleSceneFetchResult =
  | { status: "ok"; sample: BoardSampleScene }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

export type BoardVerifyActionResult =
  | { status: "started"; verifyId: string }
  | { status: "conflict"; kind?: "run" | "verify"; runId?: string; verifyId?: string; message: string }
  | { status: "error"; httpStatus?: number; message: string };

export type BoardMutationResult =
  | { status: "ok"; boardRev: number | null; boardView?: BoardView }
  | { status: "conflict"; message: string; boardView?: BoardView }
  | { status: "error"; message: string };

export type BoardTestRunStartResult =
  | { status: "started"; runId: string }
  | { status: "already_running"; runId: string };

export type DraftBoardStarted = {
  status: "started";
  sessionId: string;
  profileId?: string;
  agentId?: string;
  model?: string;
};

export type DraftBoardFailure = {
  status: "error";
  message: string;
  code?: string;
  profileId?: string;
  agentId?: string;
  model?: string;
  sessionId?: string;
  httpStatus?: number;
};

export type DraftBoardResult =
  | DraftBoardStarted
  | { status: "coordinator_required"; message: string }
  | DraftBoardFailure;

export type PickDirectoryResult =
  | { status: "picked"; path: string }
  | { status: "cancelled" }
  | { status: "already_open"; message?: string }
  | { status: "unsupported"; message?: string }
  | { status: "error"; httpStatus?: number; message?: string };

function parseWebSessionInfo(raw: unknown): WebSessionInfo | null {
  const parsed = sessionInfoSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (
    typeof raw === "object" &&
    raw !== null &&
    typeof (raw as Record<string, unknown>).worktreeId === "string"
  ) {
    return {
      ...parsed.data,
      worktreeId: (raw as Record<string, unknown>).worktreeId as string,
    };
  }
  return parsed.data;
}

function parseProfileResponse(raw: unknown): Profile | PublicProfile {
  const pub = publicProfileSchema.safeParse(raw);
  if (pub.success) return pub.data;
  return profileSchema.parse(raw);
}

function parseBoardRev(raw: unknown): number | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rev = (raw as Record<string, unknown>).boardRev;
  return typeof rev === "number" && Number.isFinite(rev) ? rev : null;
}

function extractServerErrorMessage(raw: unknown): string | undefined {
  const parsedError = apiErrorSchema.safeParse(raw);
  if (parsedError.success) return parsedError.data.error;
  if (
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    typeof (raw as Record<string, unknown>).message === "string" &&
    ((raw as Record<string, unknown>).message as string).trim().length > 0
  ) {
    return (raw as Record<string, unknown>).message as string;
  }
  return undefined;
}

async function readErrorDetails(response: Response): Promise<{ message: string; code?: string }> {
  const fallback = response.status === 501
    ? "Run engine not available yet (501)"
    : response.status === 404
      ? "Endpoint not available on server yet (404)"
      : `Request failed (${response.status})`;
  try {
    const json: unknown = await response.json();
    const code =
      typeof json === "object" &&
      json !== null &&
      !Array.isArray(json) &&
      typeof (json as Record<string, unknown>).code === "string" &&
      ((json as Record<string, unknown>).code as string).length > 0
        ? ((json as Record<string, unknown>).code as string)
        : undefined;
    const parsed = apiErrorSchema.safeParse(json);
    if (parsed.success) {
      if (response.status === 501) {
        return { message: `Engine not available yet (${parsed.data.error})`, ...(code ? { code } : {}) };
      }
      return { message: parsed.data.error, ...(code ? { code } : {}) };
    }
    return { message: fallback, ...(code ? { code } : {}) };
  } catch {
    // Response was not JSON.
  }
  return { message: fallback };
}

async function readErrorMessage(response: Response): Promise<string> {
  return (await readErrorDetails(response)).message;
}

export async function fetchBrowserSession(): Promise<BrowserSessionCheckResult> {
  try {
    const response = await fetch("/api/auth/session", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    });
    if (response.status === 401) {
      return { status: "unauthorized" };
    }
    if (response.status >= 500 || !response.ok) {
      return {
        status: "unreachable",
        message: await readErrorMessage(response),
      };
    }
    const raw: unknown = await response.json();
    const parsed = browserSessionResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        status: "unreachable",
        message: "Invalid browser session response from server",
      };
    }
    return { status: "ok", session: parsed.data.session };
  } catch (error) {
    return {
      status: "unreachable",
      message: error instanceof Error ? error.message : "Network error",
    };
  }
}

export async function exchangePairingCredential(
  credential: string,
): Promise<PairingExchangeResponse> {
  try {
    const response = await fetch("/api/auth/browser-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential }),
      cache: "no-store",
      credentials: "same-origin",
    });

    const text = await response.text();
    let raw: unknown = undefined;
    try {
      raw = text ? JSON.parse(text) : undefined;
    } catch {
      raw = undefined;
    }

    if (response.ok) {
      const parsed = browserSessionResponseSchema.safeParse(raw);
      if (parsed.success) {
        return { status: "ok", session: parsed.data.session };
      }
      return {
        status: "error",
        reason: "unknown",
        message: "Invalid session response returned by server",
      };
    }

    const retryAfterHeader = response.headers.get("Retry-After");
    const parsedRetryAfter = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const retryAfterSeconds =
      Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0 ? parsedRetryAfter : undefined;

    const failure = pairingFailureResponseSchema.safeParse(raw);
    if (failure.success) {
      return {
        status: "error",
        reason: failure.data.reason,
        message: failure.data.error,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      };
    }

    if (response.status === 429) {
      return {
        status: "error",
        reason: "rate_limited",
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      };
    }

    if (response.status === 400 || response.status === 401) {
      return {
        status: "error",
        reason: "invalid",
        message: extractServerErrorMessage(raw),
      };
    }

    if (response.status >= 500) {
      return {
        status: "error",
        reason: "network",
        message: extractServerErrorMessage(raw),
      };
    }

    return {
      status: "error",
      reason: "unknown",
      message: extractServerErrorMessage(raw) ?? `Request failed (${response.status})`,
    };
  } catch (error) {
    return {
      status: "error",
      reason: "network",
      message: error instanceof Error ? error.message : "Network error",
    };
  }
}

export type ApiClientOptions = {
  onUnauthorized?: () => void;
};

export function createApiClient(token: string | null, options: ApiClientOptions = {}) {
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(path, {
      ...init,
      headers,
      credentials: "same-origin",
    });
    if (response.status === 401) {
      options.onUnauthorized?.();
    }
    return response;
  }

  async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await request(path, init);
    if (!response.ok) {
      const details = await readErrorDetails(response);
      throw new ApiClientError(response.status, details.message, details.code);
    }
    if (response.status === 204) return undefined;
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }

  async function requestList<T>(
    path: string,
    parse: (raw: unknown) => T[],
  ): Promise<ListResult<T>> {
    try {
      const response = await request(path);
      if (response.status === 404 || response.status === 501) {
        return { data: [], notImplemented: true, status: response.status };
      }
      if (!response.ok) {
        return {
          data: [],
          notImplemented: false,
          status: response.status,
          error: await readErrorMessage(response),
        };
      }
      const raw: unknown = await response.json();
      return { data: parse(raw), notImplemented: false, status: response.status };
    } catch (error) {
      return {
        data: [],
        notImplemented: false,
        error: error instanceof Error ? error.message : "Network error",
      };
    }
  }

  async function mutateBoard(path: string, init: RequestInit): Promise<BoardMutationResult> {
    try {
      const response = await request(path, init);
      const text = await response.text();
      let raw: unknown = undefined;
      try {
        raw = text ? JSON.parse(text) : undefined;
      } catch {
        raw = undefined;
      }

      if (response.status === 409) {
        const parsedView = boardViewSchema.safeParse(raw);
        return {
          status: "conflict",
          message: BOARD_CONFLICT_NOTICE,
          ...(parsedView.success ? { boardView: parsedView.data } : {}),
        };
      }

      if (!response.ok) {
        const parsedError = apiErrorSchema.safeParse(raw);
        return {
          status: "error",
          message: parsedError.success
            ? parsedError.data.error
            : `Request failed (${response.status})`,
        };
      }

      const parsedView = boardViewSchema.safeParse(raw);
      return {
        status: "ok",
        boardRev: parseBoardRev(raw),
        ...(parsedView.success ? { boardView: parsedView.data } : {}),
      };
    } catch (error) {
      return {
        status: "error",
        message: error instanceof Error ? error.message : "Network error",
      };
    }
  }

  return {
    listProjects(): Promise<ListResult<Project>> {
      return requestList("/api/projects", raw => {
        if (!Array.isArray(raw)) return [];
        return raw.flatMap(item => {
          const parsed = projectSchema.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        });
      });
    },

    async addProject(
      path: string,
      options?: { initializeGit?: boolean; createFolder?: boolean },
    ): Promise<Project> {
      const payload = addProjectRequestSchema.parse({
        path,
        ...(options?.initializeGit ? { initializeGit: true } : {}),
        ...(options?.createFolder ? { createFolder: true } : {}),
      });
      const response = await request("/api/projects", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      let raw: unknown = undefined;
      try {
        raw = text ? JSON.parse(text) : undefined;
      } catch {
        raw = undefined;
      }
      if (!response.ok) {
        if (response.status === 400) {
          const gitRequired = projectGitRequiredSchema.safeParse(raw);
          if (gitRequired.success) {
            throw new ApiClientError(400, gitRequired.data.error, gitRequired.data.code);
          }
        }
        const message = extractServerErrorMessage(raw) ?? `Request failed (${response.status})`;
        throw new ApiClientError(response.status, message);
      }
      return projectSchema.parse(raw);
    },

    async pickDirectory(): Promise<PickDirectoryResult> {
      try {
        const response = await request("/api/system/pick-directory", {
          method: "POST",
        });
        const text = await response.text();
        let raw: unknown = undefined;
        try {
          raw = text ? JSON.parse(text) : undefined;
        } catch {
          raw = undefined;
        }
        const serverError = extractServerErrorMessage(raw);

        if (response.status === 501) {
          return {
            status: "unsupported",
            ...(serverError ? { message: serverError } : {}),
          };
        }
        if (response.status === 409) {
          return {
            status: "already_open",
            ...(serverError ? { message: serverError } : {}),
          };
        }
        if (!response.ok) {
          return {
            status: "error",
            httpStatus: response.status,
            message: serverError ?? `Request failed (${response.status})`,
          };
        }

        const parsed = pickDirectoryResponseSchema.safeParse(raw);
        if (!parsed.success) {
          return {
            status: "error",
            httpStatus: response.status,
            message: "Invalid folder picker response returned by server",
          };
        }
        return parsed.data;
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    listAgents(): Promise<ListResult<AgentCatalogEntry>> {
      return requestList("/api/agents", normalizeAgentsResponse);
    },

    listProfiles(): Promise<ListResult<Profile | PublicProfile>> {
      return requestList("/api/profiles", normalizeProfilesResponse);
    },

    async createProfile(payload: CreateProfileRequest): Promise<Profile | PublicProfile> {
      const raw = await requestJson("/api/profiles", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return parseProfileResponse(raw);
    },

    async updateProfile(id: string, payload: UpdateProfileRequest): Promise<Profile | PublicProfile> {
      const raw = await requestJson(`/api/profiles/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      return parseProfileResponse(raw);
    },

    async deleteProfile(id: string): Promise<void> {
      await requestJson(`/api/profiles/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },

    async getProfileSignIn(id: string): Promise<ProfileSignIn> {
      const raw = await requestJson(`/api/profiles/${encodeURIComponent(id)}/sign-in`, {
        method: "GET",
        cache: "no-store",
      });
      return profileSignInSchema.parse(raw);
    },

    async startProfileSignIn(id: string): Promise<ProfileSignIn> {
      const raw = await requestJson(`/api/profiles/${encodeURIComponent(id)}/sign-in`, {
        method: "POST",
        cache: "no-store",
      });
      return profileSignInSchema.parse(raw);
    },

    async answerProfileSignIn(
      id: string,
      payload: AnswerProfileSignInRequest,
    ): Promise<ProfileSignIn> {
      const body = answerProfileSignInRequestSchema.parse(payload);
      const raw = await requestJson(`/api/profiles/${encodeURIComponent(id)}/sign-in/code`, {
        method: "POST",
        cache: "no-store",
        body: JSON.stringify(body),
      });
      return profileSignInSchema.parse(raw);
    },

    async cancelProfileSignIn(id: string): Promise<void> {
      await requestJson(`/api/profiles/${encodeURIComponent(id)}/sign-in`, {
        method: "DELETE",
        cache: "no-store",
      });
    },

    async signOutProfile(id: string): Promise<void> {
      await requestJson(`/api/profiles/${encodeURIComponent(id)}/sign-out`, {
        method: "POST",
        cache: "no-store",
      });
    },

    async getAgentSettings(): Promise<AgentSettingsResponse> {
      const raw = await requestJson("/api/settings/agents");
      return agentSettingsResponseSchema.parse(raw);
    },

    async updateAgentSettings(payload: UpdateAgentSettingsRequest): Promise<AgentSettingsResponse> {
      const body = updateAgentSettingsRequestSchema.parse(payload);
      const raw = await requestJson("/api/settings/agents", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      return agentSettingsResponseSchema.parse(raw);
    },

    async listProfileChecks(): Promise<ProfileCheckResult[]> {
      const raw = await requestJson("/api/profiles/checks");
      return profileChecksResponseSchema.parse(raw).checks;
    },

    async checkProfile(
      profileId: string,
      payload?: CheckProfileRequest,
    ): Promise<ProfileCheckResult> {
      const trimmedModel = payload?.model?.trim();
      const body = trimmedModel
        ? checkProfileRequestSchema.parse({ model: trimmedModel })
        : {};
      const raw = await requestJson(`/api/profiles/${encodeURIComponent(profileId)}/check`, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      });
      return profileCheckResultSchema.parse(raw);
    },

    listPresets(): Promise<ListResult<Preset>> {
      return requestList("/api/presets", normalizePresetsResponse);
    },

    async createPreset(payload: CreatePresetRequest): Promise<Preset> {
      const raw = await requestJson("/api/presets", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return presetSchema.parse(raw);
    },

    async updatePreset(id: string, payload: Partial<CreatePresetRequest>): Promise<Preset> {
      const raw = await requestJson(`/api/presets/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      return presetSchema.parse(raw);
    },

    async deletePreset(id: string): Promise<void> {
      await requestJson(`/api/presets/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },

    listRuns(projectId?: string): Promise<ListResult<Run>> {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      return requestList(`/api/runs${query}`, normalizeRunsResponse);
    },

    async createRun(payload: CreateRunPayload): Promise<Run> {
      const raw = await requestJson("/api/runs", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return runSchema.parse(raw);
    },

    async cancelRun(runId: string): Promise<Run | undefined> {
      const raw = await requestJson(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
        method: "POST",
      });
      const parsed = runSchema.safeParse(raw);
      return parsed.success ? parsed.data : undefined;
    },

    async mergeWorktree(worktreeId: string): Promise<WorktreeActionResult> {
      try {
        const response = await request(
          `/api/worktrees/${encodeURIComponent(worktreeId)}/merge`,
          { method: "POST" },
        );
        const text = await response.text();
        let raw: unknown = undefined;
        try {
          raw = text ? JSON.parse(text) : undefined;
        } catch {
          raw = undefined;
        }
        return normalizeWorktreeResult(raw, response.status, "merge");
      } catch (error) {
        return {
          ok: false,
          conflicts: [],
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async discardWorktree(worktreeId: string): Promise<WorktreeActionResult> {
      try {
        const response = await request(
          `/api/worktrees/${encodeURIComponent(worktreeId)}/discard`,
          { method: "POST" },
        );
        const text = await response.text();
        let raw: unknown = undefined;
        try {
          raw = text ? JSON.parse(text) : undefined;
        } catch {
          raw = undefined;
        }
        return normalizeWorktreeResult(raw, response.status, "discard");
      } catch (error) {
        return {
          ok: false,
          conflicts: [],
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    listSessions(projectId?: string): Promise<ListResult<WebSessionInfo>> {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      return requestList(`/api/sessions${query}`, raw => {
        const list = Array.isArray(raw)
          ? raw
          : typeof raw === "object" && raw !== null && Array.isArray((raw as { sessions?: unknown }).sessions)
            ? (raw as { sessions: unknown[] }).sessions
            : [];
        return list.flatMap(item => {
          const parsed = parseWebSessionInfo(item);
          return parsed ? [parsed] : [];
        });
      });
    },

    async createSession(payload: CreateSessionRequest): Promise<WebSessionInfo> {
      const raw = await requestJson("/api/sessions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const parsed = parseWebSessionInfo(raw);
      if (parsed) return parsed;
      return sessionInfoSchema.parse(raw);
    },

    async sendPrompt(sessionId: string, text: string): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/prompt`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
    },

    async cancelSession(sessionId: string): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/cancel`, {
        method: "POST",
      });
    },

    async setSessionMode(sessionId: string, modeId: string): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/mode`, {
        method: "POST",
        body: JSON.stringify({ modeId }),
      });
    },

    async resolveApproval(sessionId: string, payload: ResolveApprovalRequest): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/approval`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    async resumeSession(sessionId: string): Promise<WebSessionInfo | undefined> {
      const raw = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/resume`, {
        method: "POST",
      });
      return parseWebSessionInfo(raw) ?? undefined;
    },

    async closeSession(sessionId: string): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
    },

    async getSessionEvents(sessionId: string, after?: number): Promise<EventEnvelope[]> {
      const query = after !== undefined ? `?after=${encodeURIComponent(String(after))}` : "";
      const raw = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/events${query}`);
      if (!Array.isArray(raw)) return [];
      return raw.flatMap(item => {
        const parsed = eventEnvelopeSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      });
    },

    async syncBoard(projectId: string, intent: BoardSyncIntent): Promise<BoardSyncActionResult> {
      const route = intent.code === "commit_board" ? "commit" : "resolve";
      try {
        const response = await request(`/api/projects/${encodeURIComponent(projectId)}/board/${route}`, {
          method: "POST",
          body: JSON.stringify(intent.params),
        });
        if (!response.ok) {
          const refusal = landRefusalDetailsSchema.safeParse(await response.clone().json().catch(() => null));
          return { status: "refused", message: formatBoardSyncRefusal(await readErrorMessage(response), refusal.data) };
        }
        return boardSyncSchema.safeParse(await response.json()).success
          ? { status: "ok" }
          : { status: "refused", message: "Invalid board publication payload returned by server" };
      } catch (error) {
        return { status: "refused", message: error instanceof Error ? error.message : "Network error" };
      }
    },

    async getBoardScene(projectId: string): Promise<BoardSceneFetchResult> {
      try {
        const response = await request(`/api/projects/${encodeURIComponent(projectId)}/board/scene`);
        if (response.status === 404) {
          return { status: "not_found", message: await readErrorMessage(response) };
        }
        if (!response.ok) {
          return { status: "error", message: await readErrorMessage(response) };
        }
        const baseSeq = parseBoardSceneBaseSeqHeader(response.headers);
        const raw: unknown = await response.json();
        const parsed = boardSceneSchema.safeParse(raw);
        if (!parsed.success) {
          return { status: "error", message: "Invalid board scene payload returned by server" };
        }
        return { status: "ok", scene: parsed.data, baseSeq };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async getBoardSceneM8(
      projectId: string,
      options?: { fresh?: boolean },
    ): Promise<BoardSceneM8RefreshResult> {
      try {
        const suffix = options?.fresh ? "?fresh=1" : "";
        const response = await request(
          `/api/projects/${encodeURIComponent(projectId)}/board/scene/m8${suffix}`,
        );
        if (response.status === 404) {
          return { status: "not_found", message: await readErrorMessage(response) };
        }
        if (response.status === 503) {
          return { status: "unavailable", message: await readErrorMessage(response) };
        }
        if (!response.ok) {
          return { status: "error", message: await readErrorMessage(response) };
        }
        const raw: unknown = await response.json();
        const parsed = boardSceneM8RefreshResponseSchema.safeParse(raw);
        if (!parsed.success) {
          return {
            status: "error",
            message: "Invalid board M8 refresh payload returned by server",
          };
        }
        return { status: "ok", data: parsed.data };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async getBoardSampleScene(
      projectId: string,
      featureId: string,
      sampleId: string,
    ): Promise<BoardSampleSceneFetchResult> {
      try {
        const response = await request(
          `/api/projects/${encodeURIComponent(projectId)}/board/scene/samples/${encodeURIComponent(featureId)}/${encodeURIComponent(sampleId)}`,
        );
        if (response.status === 404) {
          return { status: "not_found", message: await readErrorMessage(response) };
        }
        if (!response.ok) {
          return { status: "error", message: await readErrorMessage(response) };
        }
        const raw: unknown = await response.json();
        const parsed = boardSampleSceneSchema.safeParse(raw);
        if (!parsed.success) {
          return { status: "error", message: "Invalid sample scene payload returned by server" };
        }
        return { status: "ok", sample: parsed.data };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async verifyBoardSample(
      projectId: string,
      payload: BoardVerifyRequest,
    ): Promise<BoardVerifyActionResult> {
      const body = boardVerifyRequestSchema.parse(payload);
      try {
        const response = await request(`/api/projects/${encodeURIComponent(projectId)}/board/verify`, {
          method: "POST",
          body: JSON.stringify(body),
        });
        const text = await response.text();
        let raw: unknown = undefined;
        try {
          raw = text ? JSON.parse(text) : undefined;
        } catch {
          raw = undefined;
        }

        if (response.status === 409) {
          const serverError = extractServerErrorMessage(raw);
          const verifyParsed = boardVerifyResponseSchema.safeParse(raw);
          if (verifyParsed.success) {
            return {
              status: "conflict",
              kind: "verify",
              verifyId: verifyParsed.data.verifyId,
              message: serverError ?? "Board verification is already running.",
            };
          }
          const runParsed = boardTestRunResponseSchema.safeParse(raw);
          if (runParsed.success) {
            return {
              status: "conflict",
              kind: "run",
              runId: runParsed.data.runId,
              message: serverError ?? "Board tests are already running.",
            };
          }
          return {
            status: "conflict",
            message: serverError ?? "Board tests or verification are already running.",
          };
        }

        if (!response.ok) {
          const invalid = m8InvalidRequestBodySchema.safeParse(raw);
          if (invalid.success) {
            const details = invalid.data.issues
              .map(issue => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
              .join("; ");
            return {
              status: "error",
              httpStatus: response.status,
              message: details ? `${invalid.data.error} (${details})` : invalid.data.error,
            };
          }
          const serverError = extractServerErrorMessage(raw);
          return {
            status: "error",
            httpStatus: response.status,
            message: serverError ?? `Request failed (${response.status})`,
          };
        }

        const parsed = boardVerifyResponseSchema.safeParse(raw);
        if (!parsed.success) {
          return {
            status: "error",
            httpStatus: response.status,
            message: "Invalid verify response returned by server",
          };
        }
        return { status: "started", verifyId: parsed.data.verifyId };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async runBoardTests(projectId: string): Promise<BoardTestRunStartResult> {
      const response = await request(`/api/projects/${encodeURIComponent(projectId)}/board/test-run`, {
        method: "POST",
      });
      const text = await response.text();
      let raw: unknown = undefined;
      try {
        raw = text ? JSON.parse(text) : undefined;
      } catch {
        raw = undefined;
      }
      if (response.status === 202) {
        const parsed = parseBoardTestRunResponse(raw);
        if (!parsed) throw new ApiClientError(response.status, "Invalid test-run response returned by server");
        return { status: "started", runId: parsed.runId };
      }
      if (response.status === 409) {
        const parsed = parseBoardTestRunResponse(raw);
        if (parsed) {
          return { status: "already_running", runId: parsed.runId };
        }
      }
      if (!response.ok) {
        const parsedError = apiErrorSchema.safeParse(raw);
        throw new ApiClientError(
          response.status,
          parsedError.success ? parsedError.data.error : `Request failed (${response.status})`,
        );
      }
      const parsed = parseBoardTestRunResponse(raw);
      if (!parsed) throw new ApiClientError(response.status, "Invalid test-run response returned by server");
      return { status: "started", runId: parsed.runId };
    },

    async markBoardSeen(projectId: string, payload: MarkBoardSeenRequest): Promise<void> {
      await requestJson(`/api/projects/${encodeURIComponent(projectId)}/board/seen`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    async draftBoard(projectId: string, profileId?: string): Promise<DraftBoardResult> {
      try {
        const response = await request(
          `/api/projects/${encodeURIComponent(projectId)}/board/draft`,
          {
            method: "POST",
            body: JSON.stringify(profileId ? { profileId } : {}),
          },
        );
        const text = await response.text();
        let raw: unknown = undefined;
        try {
          raw = text ? JSON.parse(text) : undefined;
        } catch {
          raw = undefined;
        }

        if (response.ok) {
          const full = draftBoardResponseSchema.safeParse(raw);
          if (full.success) {
            return { status: "started", ...full.data };
          }
          const legacy = parseDraftBoardResponse(raw);
          if (legacy) {
            return { status: "started", ...legacy };
          }
          return {
            status: "error",
            message: "Server did not return a drafting sessionId",
            httpStatus: response.status,
          };
        }

        const parsedError = draftBoardErrorSchema.safeParse(raw);
        if (
          response.status === 409 &&
          parsedError.success &&
          parsedError.data.code === "coordinator_required"
        ) {
          return {
            status: "coordinator_required",
            message: parsedError.data.error,
          };
        }
        if (parsedError.success) {
          return {
            status: "error",
            message: parsedError.data.error,
            ...(parsedError.data.code ? { code: parsedError.data.code } : {}),
            ...(parsedError.data.profileId ? { profileId: parsedError.data.profileId } : {}),
            ...(parsedError.data.agentId ? { agentId: parsedError.data.agentId } : {}),
            ...(parsedError.data.model ? { model: parsedError.data.model } : {}),
            ...(parsedError.data.sessionId ? { sessionId: parsedError.data.sessionId } : {}),
            httpStatus: response.status,
          };
        }
        return {
          status: "error",
          message: extractServerErrorMessage(raw) ?? `Request failed (${response.status})`,
          httpStatus: response.status,
        };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async rearrangeBoardGraph(projectId: string, expectedRev: number): Promise<BoardMutationResult> {
      return mutateBoard(`/api/projects/${encodeURIComponent(projectId)}/board/graph/rearrange`, {
        method: "POST",
        body: JSON.stringify({ expectedRev }),
      });
    },

    async moveBoardFeature(
      projectId: string,
      featureId: string,
      slot: BoardSlot,
      expectedRev: number,
    ): Promise<BoardMutationResult> {
      return mutateBoard(
        `/api/projects/${encodeURIComponent(projectId)}/board/features/${encodeURIComponent(featureId)}/move`,
        {
          method: "POST",
          body: JSON.stringify({ ...slot, expectedRev }),
        },
      );
    },

    async listBrowserSessions(): Promise<BrowserSession[]> {
      const raw = await requestJson("/api/auth/sessions", {
        method: "GET",
        cache: "no-store",
      });
      return browserSessionsResponseSchema.parse(raw).sessions;
    },

    async createPairingLink(): Promise<PairingLinkResponse> {
      const raw = await requestJson("/api/auth/pairing-links", {
        method: "POST",
        cache: "no-store",
      });
      return pairingLinkResponseSchema.parse(raw);
    },

    async revokeBrowserSession(id: string): Promise<void> {
      await requestJson(`/api/auth/sessions/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        cache: "no-store",
      });
    },

    async logoutBrowserSession(): Promise<void> {
      await requestJson("/api/auth/logout", {
        method: "POST",
        cache: "no-store",
      });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
