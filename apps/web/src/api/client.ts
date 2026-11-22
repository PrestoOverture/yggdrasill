import {
  apiErrorSchema,
  boardViewSchema,
  eventEnvelopeSchema,
  projectSchema,
  sessionInfoSchema,
  type BoardView,
  type CreateSessionRequest,
  type EventEnvelope,
  type MarkBoardSeenRequest,
  type Profile,
  type Project,
  type PublicProfile,
  type ResolveApprovalRequest,
  type SessionInfo,
} from "@ygg/protocol";
import {
  normalizeAgentsResponse,
  normalizeProfilesResponse,
  type AgentCatalogEntry,
} from "../state/catalog.js";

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
  error?: string;
};

export type BoardFetchResult =
  | { status: "ok"; board: BoardView }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

async function readErrorMessage(response: Response): Promise<string> {
  const fallback = response.status === 404
    ? "Endpoint not available on server yet (404)"
    : `Request failed (${response.status})`;
  try {
    const json: unknown = await response.json();
    const parsed = apiErrorSchema.safeParse(json);
    if (parsed.success) return parsed.data.error;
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
      if (response.status === 404) {
        return { data: [], notImplemented: true };
      }
      if (!response.ok) {
        return {
          data: [],
          notImplemented: false,
          error: await readErrorMessage(response),
        };
      }
      const raw: unknown = await response.json();
      return { data: parse(raw), notImplemented: false };
    } catch (error) {
      return {
        data: [],
        notImplemented: false,
        error: error instanceof Error ? error.message : "Network error",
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

    listSessions(projectId?: string): Promise<ListResult<SessionInfo>> {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      return requestList(`/api/sessions${query}`, raw => {
        const list = Array.isArray(raw)
          ? raw
          : typeof raw === "object" && raw !== null && Array.isArray((raw as { sessions?: unknown }).sessions)
            ? (raw as { sessions: unknown[] }).sessions
            : [];
        return list.flatMap(item => {
          const parsed = sessionInfoSchema.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        });
      });
    },

    async createSession(payload: CreateSessionRequest): Promise<SessionInfo> {
      const raw = await requestJson("/api/sessions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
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

    async resolveApproval(sessionId: string, payload: ResolveApprovalRequest): Promise<void> {
      await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/approval`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    async resumeSession(sessionId: string): Promise<SessionInfo | undefined> {
      const raw = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/resume`, {
        method: "POST",
      });
      const parsed = sessionInfoSchema.safeParse(raw);
      return parsed.success ? parsed.data : undefined;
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

    async getBoard(projectId: string): Promise<BoardFetchResult> {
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
          return { status: "error", message: "Invalid board payload returned by server" };
        }
        return { status: "ok", board: parsed.data };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Network error",
        };
      }
    },

    async runBoardTests(projectId: string): Promise<BoardView | null> {
      const raw = await requestJson(`/api/projects/${encodeURIComponent(projectId)}/board/test-run`, {
        method: "POST",
      });
      const parsed = boardViewSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },

    async markBoardSeen(
      projectId: string,
      payload: MarkBoardSeenRequest,
    ): Promise<BoardView | null> {
      const raw = await requestJson(`/api/projects/${encodeURIComponent(projectId)}/board/seen`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const parsed = boardViewSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
