import {
  apiErrorSchema,
  boardSampleSceneSchema,
  boardSceneSchema,
  boardTestRunResponseSchema,
  boardVerifyRequestSchema,
  boardVerifyResponseSchema,
  boardViewSchema,
  eventEnvelopeSchema,
  m8InvalidRequestBodySchema,
  presetSchema,
  profileSchema,
  projectSchema,
  publicProfileSchema,
  runSchema,
  sessionInfoSchema,
  type BoardSampleScene,
  type BoardScene,
  type BoardVerifyRequest,
  type BoardView,
  type CreatePresetRequest,
  type CreateProfileRequest,
  type CreateSessionRequest,
  type EventEnvelope,
  type MarkBoardSeenRequest,
  type Preset,
  type Profile,
  type Project,
  type PublicProfile,
  type ResolveApprovalRequest,
  type Run,
  type UpdateProfileRequest,
} from "@ygg/protocol";
import {
  BOARD_CONFLICT_NOTICE,
  parseBoardTestRunResponse,
  parseDraftBoardResponse,
  type BoardSlot,
} from "../state/board.js";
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

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

export type ListResult<T> = {
  data: T[];
  notImplemented: boolean;
  status?: number;
  error?: string;
};

export type BoardSceneFetchResult =
  | { status: "ok"; scene: BoardScene }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

export type BoardViewFetchResult =
  | { status: "ok"; view: BoardView }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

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

async function readErrorMessage(response: Response): Promise<string> {
  const fallback = response.status === 501
    ? "Run engine not available yet (501)"
    : response.status === 404
      ? "Endpoint not available on server yet (404)"
      : `Request failed (${response.status})`;
  try {
    const json: unknown = await response.json();
    const parsed = apiErrorSchema.safeParse(json);
    if (parsed.success) {
      if (response.status === 501) {
        return `Engine not available yet (${parsed.data.error})`;
      }
      return parsed.data.error;
    }
  } catch {
    // Response was not JSON.
  }
  return fallback;
}

export function createApiClient(token: string) {
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(path, { ...init, headers });
  }

  async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await request(path, init);
    if (!response.ok) {
      throw new ApiClientError(response.status, await readErrorMessage(response));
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

    async addProject(path: string): Promise<Project> {
      const raw = await requestJson("/api/projects", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      return projectSchema.parse(raw);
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

    async getBoardView(projectId: string): Promise<BoardViewFetchResult> {
      try {
        const response = await request(`/api/projects/${encodeURIComponent(projectId)}/board`);
        if (response.status === 404) {
          return { status: "not_found", message: await readErrorMessage(response) };
        }
        if (!response.ok) {
          return { status: "error", message: await readErrorMessage(response) };
        }
        const raw: unknown = await response.json();
        const parsed = boardViewSchema.safeParse(raw);
        if (!parsed.success) {
          return { status: "error", message: "Invalid board view payload returned by server" };
        }
        return { status: "ok", view: parsed.data };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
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
        const raw: unknown = await response.json();
        const parsed = boardSceneSchema.safeParse(raw);
        if (!parsed.success) {
          return { status: "error", message: "Invalid board scene payload returned by server" };
        }
        return { status: "ok", scene: parsed.data };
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
          const parsedError = apiErrorSchema.safeParse(raw);
          const serverError = parsedError.success ? parsedError.data.error : undefined;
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
          const parsedError = apiErrorSchema.safeParse(raw);
          return {
            status: "error",
            httpStatus: response.status,
            message: parsedError.success ? parsedError.data.error : `Request failed (${response.status})`,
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

    async draftBoard(projectId: string, profileId: string): Promise<{ sessionId: string }> {
      const raw = await requestJson(
        `/api/projects/${encodeURIComponent(projectId)}/board/draft`,
        {
          method: "POST",
          body: JSON.stringify({ profileId }),
        },
      );
      const parsed = parseDraftBoardResponse(raw);
      if (!parsed) {
        throw new Error("Server did not return a drafting sessionId");
      }
      return parsed;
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
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
