import { randomUUID } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type {
  AgentEvent, CreateSessionRequest, PermissionRequest, ResolveApprovalRequest, SessionInfo, SessionStatus,
} from "@ygg/protocol";
import { isQuotaFailure, PROMPT_ERROR_PREFIX, spawnAcp } from "../agents/acp/adapter.js";
import { createRedactor } from "../agents/acp/updates.js";
import type { AgentRegistry } from "../agents/registry.js";
import { ApiError } from "../http/errors.js";
import type { McpService } from "../mcp/server.js";
import type { Profiles } from "../profiles/store.js";
import type { Store } from "../store/index.js";
import { createWebSocketHub } from "../ws/hub.js";

type InboxItem = PermissionRequest & { sessionId: string };
type RunSession = Pick<SessionInfo, "worktreeId" | "access"> & {
  runId: string;
  role: string;
  signal: AbortSignal;
  onCreated: (session: SessionInfo) => void;
};
type TurnResult = { stopReason: TurnEnd["stopReason"]; finalMessage: string; error?: string };

export interface SessionManager {
  create(request: CreateSessionRequest, run?: RunSession): Promise<SessionInfo>;
  createWithMcp(request: CreateSessionRequest): Promise<SessionInfo>;
  prompt(sessionId: string, text: string): Promise<void>;
  promptAndWait(sessionId: string, text: string): Promise<TurnResult>;
  cancel(sessionId: string): Promise<void>;
  setMode(sessionId: string, modeId: string): Promise<void>;
  resolveApproval(sessionId: string, request: ResolveApprovalRequest): Promise<void>;
  resume(sessionId: string): Promise<SessionInfo>;
  close(sessionId: string): Promise<void>;
  list(projectId?: string): SessionInfo[];
  listPendingApprovals(): InboxItem[];
}

type PendingApproval = {
  request: PermissionRequest;
  resolve: (optionId: string | null) => void;
};
type Turn = {
  cancelled: boolean;
  hasOutput: boolean;
  messageId?: string;
  finalMessage: string;
  complete: (result: TurnResult) => void;
};
type LiveSession = {
  connection: ReturnType<typeof spawnAcp>;
  approvals: Map<string, PendingApproval>;
  mcpAccess?: ReturnType<McpService["issue"]>;
  turn?: Turn;
  backgroundTimer?: ReturnType<typeof setTimeout>;
  settingMode?: boolean;
};
type TurnEnd = Extract<AgentEvent, { kind: "turn_end" }>;
const readOnlyKinds = new Set(["read", "search", "think", "fetch"]);
const BACKGROUND_QUIET_MS = 3_000;
const credentialKey = /(?:^|_)(?:API_KEY|ACCESS_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|PRIVATE_KEY)(?:_|$)/i;

async function checkedCwd(path: string): Promise<string> {
  if (isAbsolute(path)) {
    try {
      const resolved = await realpath(path);
      if ((await stat(resolved)).isDirectory()) return resolved;
    } catch {
      // All invalid paths use the same response.
    }
  }
  throw new ApiError(400, "cwd must be an absolute, existing directory");
}

export function createSessionManager({
  store, registry, profiles, hub = createWebSocketHub(store), mcp,
}: {
  store: Store;
  registry: AgentRegistry;
  profiles: Profiles;
  hub?: ReturnType<typeof createWebSocketHub>;
  mcp?: McpService;
}): SessionManager {
  const live = new Map<string, LiveSession>();
  const resumingForPrompt = new Set<string>();

  function get(id: string): SessionInfo {
    const session = store.getSession(id);
    if (!session) throw new ApiError(404, "Session not found");
    return session;
  }

  function emit(id: string, event: AgentEvent): void {
    hub.appendEvent(id, event);
  }

  function transition(session: SessionInfo, status: SessionStatus, detail?: string): SessionInfo {
    const next = { ...session, status };
    const authDescriptions = detail === "no_output" ? live.get(session.id)?.connection.authDescriptions : undefined;
    const event: AgentEvent = {
      kind: "status", status, detail,
      ...(authDescriptions?.length && { authDescriptions: [...authDescriptions] }),
    };
    const envelope = store.transaction(() => {
      store.saveSession(next);
      return store.appendEvent(next.id, event);
    });
    hub.publishEvent(envelope);
    hub.publishSession(next);
    return next;
  }

  function listPendingApprovals(): InboxItem[] {
    const pending = new Map<string, InboxItem>();
    for (const { sessionId, event } of store.replayEvents()) {
      if (event.kind === "approval_request") {
        const { kind: _, ...request } = event;
        pending.set(event.requestId, { ...request, sessionId });
      } else if (event.kind === "approval_resolved") {
        pending.delete(event.requestId);
      }
    }
    return [...pending.values()];
  }

  const interrupted = store.listSessions().filter(session =>
    ["starting", "running", "awaiting_approval"].includes(session.status),
  );
  const interruptedIds = new Set(interrupted.map(session => session.id));
  if (interruptedIds.size) {
    for (const { sessionId, requestId, subagentId } of listPendingApprovals()) {
      if (interruptedIds.has(sessionId)) {
        emit(sessionId, { kind: "approval_resolved", requestId, optionId: null, subagentId });
      }
    }
  }
  for (const session of interrupted) transition(session, "interrupted");

  function settleApproval(id: string, runtime: LiveSession, { request, resolve }: PendingApproval, optionId: string | null): void {
    emit(id, { kind: "approval_resolved", requestId: request.requestId, optionId, subagentId: request.subagentId });
    runtime.approvals.delete(request.requestId);
    resolve(optionId);
  }

  function noteBackgroundActivity(id: string, runtime: LiveSession): void {
    if (live.get(id) !== runtime || runtime.turn) return;
    const session = get(id);
    if (session.status === "starting") return;
    const status = runtime.approvals.size ? "awaiting_approval" : "running";
    if (session.status !== status) transition(session, status, "background");
    clearTimeout(runtime.backgroundTimer);
    runtime.backgroundTimer = setTimeout(() => {
      runtime.backgroundTimer = undefined;
      if (live.get(id) !== runtime || runtime.turn) return;
      runtime.connection.flush();
      if (!runtime.approvals.size) transition(get(id), "idle");
    }, BACKGROUND_QUIET_MS);
  }

  function finishTurn(
    id: string,
    runtime: LiveSession,
    stopReason: TurnEnd["stopReason"],
    error?: string,
  ): void {
    const turn = runtime.turn;
    for (const pending of runtime.approvals.values()) {
      if (!pending.request.subagentId || stopReason === "cancelled" || stopReason === "error") {
        settleApproval(id, runtime, pending, null);
      }
    }
    if (!turn) return;
    runtime.turn = undefined;
    emit(id, { kind: "turn_end", stopReason });
    turn.complete({ stopReason, finalMessage: turn.finalMessage, ...(error ? { error } : {}) });
  }

  function launch(profileId: string) {
    const { profile, env, secretValues } = profiles.launch(profileId);
    const agent = registry.get(profile.agentId);
    if (!agent?.available || !agent.resolvedCommand) {
      throw new ApiError(409, agent?.reason ?? "Agent is unavailable");
    }
    const args = [...agent.args];
    const agentEnv = { ...agent.env, ...env };
    const ignoredModel = profile.model !== undefined && !agent.modelEnv && !agent.modelArg;
    if (profile.model !== undefined) {
      if (agent.modelEnv) agentEnv[agent.modelEnv] = profile.model;
      if (agent.modelArg) args.push(agent.modelArg, profile.model);
    }
    // Agents may echo credentials inherited from the server or set in agents.json.
    for (const [key, value] of Object.entries({ ...process.env, ...agentEnv })) {
      if (value && credentialKey.test(key)) secretValues.push(value);
    }
    return {
      agentId: agent.id, profileName: profile.name,
      command: agent.resolvedCommand, args, env: agentEnv, secretValues, ignoredModel,
      defaultMode: profile.defaultMode,
    };
  }

  async function start(session: SessionInfo, config: ReturnType<typeof launch>, restoring: boolean, requireMcp = false) {
    const { id } = session;
    const mcpAccess = mcp?.issue(session);
    const secretValues = mcpAccess ? [...config.secretValues, mcpAccess.token] : config.secretValues;
    let runtime: LiveSession | undefined;
    let published = !requireMcp;
    let exitDetail: string | undefined;
    try {
      const connection = spawnAcp({ ...config, cwd: session.cwd, secretValues });
      const owned: LiveSession = { connection, mcpAccess, approvals: new Map() };
      runtime = owned;
      live.set(id, owned);

      connection.onActivity(() => {
        if (published) noteBackgroundActivity(id, owned);
      });
      connection.onEvent((_, event) => {
        if (live.get(id) !== owned) return;
        if (event.kind === "status" && event.status === "error") {
          exitDetail = event.detail;
          clearTimeout(owned.backgroundTimer);
          live.delete(id);
          mcpAccess?.revoke();
          finishTurn(id, owned, "error", event.detail);
          if (published) transition(get(id), "error", event.detail);
        } else if (published) {
          const turn = owned.turn;
          if (turn && (event.kind === "agent_message" || event.kind === "tool_call")) turn.hasOutput = true;
          if (turn && event.kind === "agent_message" && !event.subagentId) {
            if (turn.messageId !== event.messageId) turn.finalMessage = "";
            turn.messageId = event.messageId;
            turn.finalMessage += event.text;
          }
          emit(id, event);
        }
      });
      connection.onPermission(async (_, request) => {
        const turn = owned.turn;
        if (live.get(id) !== owned || !published || turn?.cancelled || (!turn && !request.subagentId)) return null;
        const current = get(id);
        if (current.status === "starting") return null;
        if (session.access === "ro" && !readOnlyKinds.has(request.toolKind ?? "")) {
          const optionId = request.options.find(option => option.kind === "reject_once")?.optionId
            ?? request.options.find(option => option.kind === "reject_always")?.optionId ?? null;
          emit(id, { kind: "approval_request", ...request });
          emit(id, { kind: "approval_resolved", requestId: request.requestId, optionId, subagentId: request.subagentId });
          return optionId;
        }
        return new Promise<string | null>(resolve => {
          owned.approvals.set(request.requestId, { request, resolve });
          if (turn) transition(current, "awaiting_approval");
          else noteBackgroundActivity(id, owned);
          emit(id, { kind: "approval_request", ...request });
        });
      });

      await connection.initialize();
      if (live.get(id) !== owned) throw new Error("Agent disconnected during startup");
      const mcpServers = mcpAccess?.serversFor(connection.capabilities) ?? [];
      if (requireMcp) {
        if (!mcpServers.length) throw new ApiError(409, "Draft agent requires HTTP or stdio MCP support");
        transition(session, "starting", modelNote(config));
        published = true;
      }
      if (session.runId && session.role === "lead" && !mcpServers.length) {
        throw new ApiError(409, "Lead agent requires HTTP or stdio MCP support");
      }
      let agentSessionId = session.agentSessionId;
      let restored = false;
      if (restoring && agentSessionId && connection.capabilities.loadSession && connection.loadSession) {
        await connection.loadSession(agentSessionId, session.cwd, mcpServers);
        restored = true;
      } else {
        ({ agentSessionId } = await connection.newSession({ cwd: session.cwd, mcpServers }));
      }
      let modeNote: string | undefined;
      if (!restored && config.defaultMode && live.get(id) === owned) {
        if (!connection.mode?.available.some(({ id }) => id === config.defaultMode)) {
          modeNote = "Profile default mode is unavailable";
        } else if (connection.mode.currentId !== config.defaultMode) {
          try {
            await connection.setMode(agentSessionId, config.defaultMode);
          } catch {
            modeNote = "Profile default mode could not be applied";
          }
        }
      }
      if (live.get(id) !== owned) throw new Error("Agent disconnected during startup");
      connection.onModeChange(mode => {
        if (live.get(id) !== owned) return;
        const next = { ...get(id), mode };
        store.saveSession(next);
        hub.publishSession(next);
      });
      const detail = [restoring && !restored && "context not restored", modeNote].filter(Boolean).join(". ");
      return transition({ ...session, agentSessionId, mode: connection.mode }, "idle", detail || undefined);
    } catch (error) {
      mcpAccess?.revoke();
      const failure = error instanceof ApiError ? error : new ApiError(502, exitDetail ?? (runtime
        ? runtime.connection.startupFailure(error)
        : createRedactor(secretValues).redact(error instanceof Error ? error.message : "Agent startup failed")
          .trim().slice(-4096)));
      if (!runtime || live.get(id) === runtime) {
        clearTimeout(runtime?.backgroundTimer);
        live.delete(id);
        if (published) transition(get(id), "error", failure.message);
        await runtime?.connection.close().catch(() => {});
      }
      if (published && get(id).status === "closed") throw new ApiError(409, "Session was closed");
      throw failure;
    }
  }

  async function runTurn(id: string, agentSessionId: string, runtime: LiveSession, turn: Turn, text: string) {
    let stopReason: TurnEnd["stopReason"] = "error";
    let failureReason: string | undefined;

    async function recordFailure(error: unknown) {
      if (live.get(id) !== runtime || turn.cancelled) return;
      runtime.connection.flush();
      const reason = await runtime.connection.promptFailure(error, turn.finalMessage);
      failureReason = reason || PROMPT_ERROR_PREFIX;
      emit(id, {
        kind: "error",
        message: reason ? `${PROMPT_ERROR_PREFIX}: ${reason}` : PROMPT_ERROR_PREFIX,
      });
    }

    try {
      const result = await runtime.connection.prompt(agentSessionId, text);
      switch (result.stopReason) {
        case "end_turn":
        case "cancelled":
        case "refusal":
        case "max_tokens":
          stopReason = result.stopReason;
          break;
        case "max_turn_requests":
          failureReason = "Agent reached its turn request limit";
          emit(id, { kind: "error", message: failureReason });
          break;
        default:
          await recordFailure(undefined);
          break;
      }
    } catch (error) {
      await recordFailure(error);
    }
    if (live.get(id) !== runtime) return;
    runtime.connection.flush();
    const effectiveStop = turn.cancelled ? "cancelled" : stopReason;
    const isError = !turn.cancelled && stopReason === "error";
    finishTurn(id, runtime, effectiveStop, isError ? failureReason : undefined);
    const noOutput = effectiveStop === "end_turn" && !turn.hasOutput;
    const detail = noOutput ? "no_output" : isError && failureReason && isQuotaFailure(failureReason) ? "quota" : undefined;
    if (runtime.approvals.size) {
      transition(get(id), "awaiting_approval", noOutput ? detail : "background");
      noteBackgroundActivity(id, runtime);
    } else {
      transition(get(id), isError ? "error" : "idle", detail);
    }
  }

  function modelNote(config: ReturnType<typeof launch>): string | undefined {
    if (config.ignoredModel) return "Profile model ignored: the agent has no model mapping";
  }

  async function create(request: CreateSessionRequest, run?: RunSession, requireMcp = false) {
    const project = store.getProject(request.projectId);
    if (!project) throw new ApiError(404, "Project not found");
    const cwd = await checkedCwd(request.cwd ?? project.path);
    run?.signal.throwIfAborted();
    const config = launch(request.profileId);
    const session: SessionInfo = {
      id: randomUUID(),
      projectId: project.id,
      profileId: request.profileId,
      agentId: config.agentId,
      title: request.title ?? config.profileName,
      cwd,
      createdAt: new Date().toISOString(),
      status: "starting",
      ...(run && { runId: run.runId, role: run.role, worktreeId: run.worktreeId, access: run.access }),
    };
    if (!requireMcp) {
      transition(session, "starting", modelNote(config));
      run?.onCreated(session);
    }
    return start(session, config, false, requireMcp);
  }

  async function resume(id: string): Promise<SessionInfo> {
    const session = get(id);
    const existing = live.get(id);
    if (session.status === "starting" || session.status === "closed" ||
        (existing && (session.status === "running" || session.status === "awaiting_approval"))) {
      throw new ApiError(409, "Session cannot be resumed in its current state");
    }
    if (existing && session.status === "idle") return session;

    const config = launch(session.profileId);
    if (config.agentId !== session.agentId) throw new ApiError(409, "Profile agent has changed");
    transition(session, "starting", modelNote(config));
    live.delete(id);
    existing?.mcpAccess?.revoke();
    try {
      await existing?.connection.close();
      const cwd = await checkedCwd(session.cwd);
      if (get(id).status !== "starting") throw new ApiError(409, "Session was closed");
      return start({ ...session, cwd }, config, true);
    } catch (error) {
      if (get(id).status === "starting") transition(get(id), "error", "Could not resume the agent session");
      throw error;
    }
  }

  async function beginPrompt(id: string, text: string) {
    let session = get(id);
    if (session.status !== "idle" || resumingForPrompt.has(id)) {
      throw new ApiError(409, "Session is not ready for a prompt");
    }
    if (!text.trim()) throw new ApiError(400, "Prompt text is required");
    if (!live.has(id)) {
      // Reserve the first turn even after startup publishes idle.
      resumingForPrompt.add(id);
      try {
        await resume(id);
        session = get(id);
      } finally {
        resumingForPrompt.delete(id);
      }
    }
    const runtime = live.get(id);
    if (!runtime || !session.agentSessionId || session.status !== "idle") {
      throw new ApiError(409, "Session is not ready for a prompt");
    }
    const { promise, resolve } = Promise.withResolvers<TurnResult>();
    const turn: Turn = { cancelled: false, hasOutput: false, finalMessage: "", complete: resolve };
    runtime.turn = turn;
    emit(id, { kind: "user_message", text: runtime.connection.redact(text) });
    transition(session, "running");
    void runTurn(id, session.agentSessionId, runtime, turn, text);
    return { completion: promise };
  }

  return {
    create,
    createWithMcp: request => create(request, undefined, true),
    async prompt(id, text) {
      await beginPrompt(id, text);
    },
    async promptAndWait(id, text) {
      return (await beginPrompt(id, text)).completion;
    },
    async cancel(id) {
      const session = get(id);
      const runtime = live.get(id);
      const turn = runtime?.turn;
      if (!runtime || !turn || !session.agentSessionId) throw new ApiError(409, "No prompt is running");
      if (turn.cancelled) return;

      turn.cancelled = true;
      const notification = runtime.connection.cancel(session.agentSessionId);
      for (const pending of runtime.approvals.values()) settleApproval(id, runtime, pending, null);
      if (session.status === "awaiting_approval") transition(session, "running");
      try {
        await notification;
      } catch {
        throw new ApiError(502, "Could not cancel the agent prompt");
      }
    },
    async setMode(id, modeId) {
      const session = get(id);
      const runtime = live.get(id);
      if (!runtime || !session.agentSessionId || session.status === "starting") {
        throw new ApiError(409, "Session is not connected");
      }
      const mode = runtime.connection.mode;
      if (!mode?.available.length) throw new ApiError(409, "Agent has no session modes");
      if (!mode.available.some(option => option.id === modeId)) throw new ApiError(400, "Unknown session mode");
      if (runtime.settingMode) throw new ApiError(409, "Session mode change in progress");
      runtime.settingMode = true;
      try {
        await runtime.connection.setMode(session.agentSessionId, modeId);
        if (live.get(id) !== runtime) throw new Error("Agent disconnected");
      } catch {
        throw new ApiError(502, "Could not change the agent session mode");
      } finally {
        runtime.settingMode = false;
      }
    },
    async resolveApproval(id, { requestId, optionId }) {
      const session = get(id);
      const runtime = live.get(id);
      const pending = runtime?.approvals.get(requestId);
      if (!runtime || !pending) throw new ApiError(404, "Pending approval not found");
      if (optionId !== null && !pending.request.options.some(option => option.optionId === optionId)) {
        throw new ApiError(400, "Unknown approval option");
      }
      settleApproval(id, runtime, pending, optionId);
      if (runtime.turn && !runtime.approvals.size) transition(session, "running");
      if (!runtime.turn) noteBackgroundActivity(id, runtime);
    },
    resume,
    async close(id) {
      const session = get(id);
      if (session.status === "closed") return;
      const runtime = live.get(id);
      clearTimeout(runtime?.backgroundTimer);
      runtime?.connection.flush();
      live.delete(id);
      runtime?.mcpAccess?.revoke();
      if (runtime) finishTurn(id, runtime, "cancelled");
      transition(session, "closed");
      await runtime?.connection.close();
    },
    list: projectId => store.listSessions(projectId),
    listPendingApprovals,
  };
}
