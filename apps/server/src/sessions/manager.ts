import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import {
  COORDINATOR_CONFIGURATION_CHANGED, DEFAULT_WORKER_AUTONOMY, type AgentEvent, type CreateSessionRequest, type EventEnvelope, type PermissionRequest,
  type ResolveApprovalRequest, type SessionInfo, type SessionStatus, type WorkerAutonomy,
} from "@ygg/protocol";
import { credentialValues, isProviderVariable, looksLikeProviderSetting, type ProviderParts } from "../agents/provider-environment.js";
import {
  antigravityAccountLogin, antigravityBypass, antigravityEffectiveMode, antigravityLaunch, antigravityLogin, antigravityUnknownModel,
} from "../agents/antigravity.js";
import {
  dropAntigravitySignIn, linkAntigravitySignIn, openAntigravityFolder, removeAntigravityFolder, sweepAntigravitySessions, UnsafeAntigravityFolder,
} from "../agents/antigravity-folders.js";
import { isQuotaFailure, quotaReset, spawnAcp } from "../agents/acp/adapter.js";
import { createRedactor } from "../agents/acp/updates.js";
import { PROMPT_ERROR_PREFIX, readableFailure } from "../agents/failure-text.js";
import { createAccounts, type Accounts } from "../profiles/accounts.js";
import { createProfileChecks } from "../profiles/checks.js";
import { createAgentPolicy } from "../profiles/settings.js";
import { autonomousWorkerEligible, autonomousWorkerModes, manualWorkerMode, roleMode, validModel, type AgentRegistry } from "../agents/registry.js";
import { ApiError } from "../http/errors.js";
import { confine, confineFreeAntigravity, isWorkerEditLocation, type AntigravityState, type ManagedRole } from "../m8/confinement.js";
import { touchesCheckout } from "../m8/checkout-warning.js";
import { isQuietCoordinatorRead } from "../m8/coordinator-reads.js";
import type { McpService } from "../mcp/server.js";
import type { Profiles } from "../profiles/store.js";
import type { Store } from "../store/index.js";
import { createWebSocketHub } from "../ws/hub.js";
import { findTaskWorktree } from "../orchestration/worktrees.js";

type InboxItem = PermissionRequest & { sessionId: string };
type RunSession = Pick<SessionInfo, "worktreeId" | "access"> & {
  runId: string;
  role: string;
  signal: AbortSignal;
  onCreated: (session: SessionInfo) => void;
};
type ManagedSession = {
  role: ManagedRole;
  startupSignal?: AbortSignal;
  model?: string;
  worktreeId?: string;
  onCreated?: (session: SessionInfo) => void;
  confirmedProvider?: { key: string; fingerprint: string };
};
type DraftOptions = Pick<ManagedSession, "model" | "confirmedProvider"> & {
  onLaunch?: (session: SessionInfo) => void;
};
/** The provider configuration of a profile. The fingerprint decides whether it changed, the parts say what did. */
export type ProviderConfiguration = { agentId: string; fingerprint: string; parts: ProviderParts };
type TurnResult = { stopReason: TurnEnd["stopReason"]; finalMessage: string; error?: string; failedReply?: true };

export interface SessionManager {
  agents: ReturnType<typeof createAgentPolicy>;
  accounts: Accounts;
  create(request: CreateSessionRequest, run?: RunSession): Promise<SessionInfo>;
  createManaged(request: CreateSessionRequest, options: ManagedSession): Promise<SessionInfo>;
  providerFingerprint(profileId: string, key: string): string;
  providerConfiguration(profileId: string, key: string): ProviderConfiguration;
  shutdown(): Promise<void>;
  connected(sessionId: string): boolean;
  subscribe(listener: (envelope: EventEnvelope) => void): void;
  redact(sessionId: string, text: string): string;
  /**
   * The mark on what the server hands a connected coordinator during a turn as from the person. The session's output
   * is redacted of it, so it can't reach a worker or the conversation.
   */
  personMark(sessionId: string): string | undefined;
  /**
   * Ends the message a connected agent is writing, with the text held back for redaction, so that what it writes next
   * is a message of its own, also if the agent goes on under the same ID.
   */
  flush(sessionId: string): void;
  redactTaskPatch(text: string, truncated: boolean): string;
  failureReason(profileId: string, text: string): string;
  createWithMcp(request: CreateSessionRequest, options?: DraftOptions): Promise<SessionInfo>;
  prompt(sessionId: string, text: string): Promise<void>;
  promptAndWait(sessionId: string, text: string, accept?: () => (() => void) | void, transcriptText?: string): Promise<TurnResult>;
  cancel(sessionId: string): Promise<void>;
  setMode(sessionId: string, modeId: string): Promise<void>;
  applyWorkerAutonomy(projectId: string, autonomy: WorkerAutonomy): void;
  resolveApproval(sessionId: string, request: ResolveApprovalRequest): Promise<void>;
  resume(sessionId: string, workerCheckout?: string): Promise<SessionInfo>;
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
  /** The final message is the text of the error that ended the turn. */
  failedReply?: true;
  complete: (result: TurnResult) => void;
};
type LiveSession = {
  connection: ReturnType<typeof spawnAcp>;
  profileId: string;
  ownSignIn: boolean;
  /** Once its processes are gone: removes the Antigravity state of a session that is over, or a sign-in left in it. */
  forget?: () => Promise<void>;
  model: string;
  managedRole?: ManagedRole;
  secretValues: string[];
  personMark?: string;
  approvals: Map<string, PendingApproval>;
  mcpAccess?: ReturnType<McpService["issue"]>;
  turn?: Turn;
  backgroundTimer?: ReturnType<typeof setTimeout>;
  settingMode?: boolean;
  coordinatorShellChanged?: boolean;
  launchAutonomy?: WorkerAutonomy;
  applyAutonomy?: (autonomy: WorkerAutonomy) => void;
  draft?: boolean;
  dispose?: () => Promise<void>;
};
type TurnEnd = Extract<AgentEvent, { kind: "turn_end" }>;
const readOnlyKinds = new Set(["read", "search", "think", "fetch"]);
const BACKGROUND_QUIET_MS = 3_000;
const quotaDetails = (model: string, resetsAt?: string) =>
  ({ model, hint: "Choose another model in the profile", code: "choose_another_model" as const, ...(resetsAt && { resetsAt }) });
const MAX_FAILURE_REASON_CHARS = 500;

function managedRole(session: SessionInfo): ManagedRole | undefined {
  if (session.role === "coordinator" || session.role === "task-worker") return session.role;
}

// Claude saves "Always allow" to `.claude/settings.local.json` in its working directory. A confined
// coordinator runs in the person's checkout, where that write is denied by design, so the option
// cannot succeed. Drop it while a once-only allow remains; worker cards keep every option.
export function withoutUnsavableAlways(role: ManagedRole | undefined, agentId: string, request: PermissionRequest): PermissionRequest {
  if (role !== "coordinator" || agentId !== "claude" || !request.options.some(option => option.kind === "allow_once")) return request;
  return { ...request, options: request.options.filter(option => option.kind !== "allow_always") };
}

function modeMismatch(required: string, mode: SessionInfo["mode"]): string {
  const reported = mode ? `Agent reported mode ${JSON.stringify(mode.currentId)}.` : "Agent did not report an effective mode.";
  return `Managed session requires mode ${JSON.stringify(required)}. ${reported}`;
}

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
  store, registry, profiles, hub = createWebSocketHub(store), mcp, dataDir, ownsDataDir = false, agentEnvironment = process.env,
  workerFixtureHome, checkTimeoutMs, signInTimeoutMs, beforeWorkerLaunch, onPermissionRequest, launchToken,
}: {
  store: Store;
  registry: AgentRegistry;
  profiles: Profiles;
  hub?: ReturnType<typeof createWebSocketHub>;
  mcp?: McpService;
  dataDir?: string;
  /** Only the server with the complete session database may sweep this directory at startup. */
  ownsDataDir?: boolean;
  agentEnvironment?: NodeJS.ProcessEnv;
  workerFixtureHome?: string;
  checkTimeoutMs?: number;
  signInTimeoutMs?: number;
  // The manual probe runs a separate child with the exact worker launch boundary.
  beforeWorkerLaunch?: (launch: {
    cwd: string; launcher: { command: string; args: string[] }; env: NodeJS.ProcessEnv; args: string[];
  }) => Promise<void>;
  onPermissionRequest?: (sessionId: string) => void;
  launchToken?: string;
}): SessionManager {
  const listeners: ((event: EventEnvelope) => void)[] = [];
  const live = new Map<string, LiveSession>();
  const resumingForPrompt = new Set<string>();
  // Values of every launch configuration a profile has had, so an edit or deletion during a launch
  // cannot let an old value through failureReason.
  const environmentValues = new Map<string, Set<string>>();
  let stopping = false;
  // A close can outlast removal from live, e.g. during mode drift or startup failure.
  const closing = new Map<Promise<void>, { id: string; profileId: string }>();
  const closed = (match: (owner: { id: string; profileId: string }) => boolean) =>
    Promise.allSettled([...closing].filter(([, owner]) => match(owner)).map(([done]) => done));
  function closeRuntime(id: string, runtime: LiveSession) {
    const done: Promise<void> = runtime.connection.close().finally(() => runtime.dispose?.())
      .finally(() => runtime.forget?.()).finally(() => closing.delete(done));
    closing.set(done, { id, profileId: runtime.profileId });
    return done;
  }

  // An Antigravity session keeps its conversation in a folder of its own, as long as the session.
  async function forgetState(id: string, folder: string | undefined, draft = false) {
    if (!dataDir) return;
    const over = draft || (store.getSession(id)?.status ?? "closed") === "closed";
    await (over ? removeAntigravityFolder(dataDir, "sessions", id) : folder ? dropAntigravitySignIn(folder) : Promise.resolve())
      .catch(() => console.warn("Could not clean up the state folder of an Antigravity session"));
  }
  const swept = ownsDataDir && dataDir ? Promise.all([
    sweepAntigravitySessions(dataDir, id => (store.getSession(id)?.status ?? "closed") === "closed"),
    // An unconfirmed account folder can be a login interrupted after agy saved its result.
    ...store.listProfiles().filter(profile => profile.ownSignIn && !profile.signedIn).map(profile =>
      removeAntigravityFolder(dataDir, "accounts", profile.id)
        .catch(() => console.warn("Could not remove an unconfirmed Antigravity sign-in"))),
  ]) : undefined;

  function get(id: string): SessionInfo {
    const session = store.getSession(id);
    if (!session) throw new ApiError(404, "Session not found");
    return session;
  }

  function emit(id: string, event: AgentEvent): void {
    const envelope = hub.appendEvent(id, event);
    for (const listener of listeners) listener(envelope);
  }

  function transition(session: SessionInfo, status: SessionStatus, detail?: string, effectiveMode?: string): SessionInfo {
    const next = { ...session, status };
    if (detail === "no_output") checks.invalidate(session.profileId);
    const authDescriptions = detail === "no_output" ? live.get(session.id)?.connection.authDescriptions : undefined;
    const event: AgentEvent = {
      kind: "status", status, detail,
      ...(effectiveMode && { modeNote: { code: "effective_mode", mode: effectiveMode } }),
      ...(authDescriptions?.length && { authDescriptions: [...authDescriptions] }),
    };
    const envelope = store.transaction(() => {
      store.saveSession(next);
      return store.appendEvent(next.id, event);
    });
    hub.publishEvent(envelope);
    hub.publishSession(next);
    for (const listener of listeners) listener(envelope);
    return next;
  }

  function listPendingApprovals(): InboxItem[] {
    const pending = new Map<string, InboxItem>();
    for (const { sessionId, event } of store.replayEvents()) {
      if (event.kind === "approval_request") {
        const { kind: _, ...request } = event;
        pending.set(`${sessionId}:${event.requestId}`, { ...request, sessionId });
      } else if (event.kind === "approval_resolved") {
        pending.delete(`${sessionId}:${event.requestId}`);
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

  function recordApproval(id: string, request: PermissionRequest, optionId: string | null, automatic = false) {
    emit(id, {
      kind: "approval_resolved", requestId: request.requestId, optionId, subagentId: request.subagentId,
      ...(automatic && { automatic, toolCallId: request.toolCallId }),
    });
  }

  function settleApproval(id: string, runtime: LiveSession, { request, resolve }: PendingApproval, optionId: string | null, automatic = false): void {
    recordApproval(id, request, optionId, automatic);
    runtime.approvals.delete(request.requestId);
    resolve(optionId);
  }

  function afterApproval(id: string, runtime: LiveSession) {
    if (!runtime.turn) noteBackgroundActivity(id, runtime);
    else if (!runtime.approvals.size) transition(get(id), "running");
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
      if (runtime.draft || !pending.request.subagentId || stopReason === "cancelled" || stopReason === "error") {
        settleApproval(id, runtime, pending, null);
      }
    }
    if (!turn) return;
    runtime.turn = undefined;
    emit(id, { kind: "turn_end", stopReason });
    turn.complete({ stopReason, finalMessage: turn.finalMessage, ...(error ? { error } : {}), ...(turn.failedReply && { failedReply: true }) });
  }

  function launch(profileId: string, model?: string) {
    const { profile, env, secretValues } = profiles.launch(profileId);
    const agent = registry.get(profile.agentId);
    if (!agent?.available || !agent.resolvedCommand) {
      throw new ApiError(409, agent?.reason ?? "Agent is unavailable");
    }
    const args = [...agent.args];
    const agentEnv = { ...agent.env, ...env };
    const selectedModel = model ?? profile.model;
    if (selectedModel !== undefined) {
      if (!validModel(selectedModel)) throw new ApiError(400, "Invalid model ID");
      if (agent.modelEnv) agentEnv[agent.modelEnv] = selectedModel;
      if (agent.modelArg) args.push(agent.modelArg, selectedModel);
    }
    const effectiveEnv = { ...agentEnvironment, ...agentEnv };
    // Agents may echo credentials inherited from the server or set in agents.json.
    secretValues.push(...credentialValues(effectiveEnv));
    const configuredEnv = (inherited: (name: string) => boolean) =>
      Object.entries(effectiveEnv).filter(([name]) => Object.hasOwn(agentEnv, name) || inherited(name));
    const values = environmentValues.get(profileId) ?? new Set();
    environmentValues.set(profileId, values);
    for (const [, value] of configuredEnv(looksLikeProviderSetting)) {
      // The selected model is public. A shorter value, such as "1", would only garble the reason.
      if (value && value.length >= 4 && value !== selectedModel) values.add(value);
    }
    return {
      agentId: agent.id, profileName: profile.name, selectedModel, version: agent.version, ownSignIn: !!profile.ownSignIn,
      mapped: Boolean(agent.modelArg || agent.modelEnv),
      command: agent.resolvedCommand, args, env: agentEnv, effectiveEnv, secretValues,
      providerEnv: configuredEnv(registry.hasBuiltInCommand(agent.id) ? name => isProviderVariable(agent.id, name) : looksLikeProviderSetting),
      defaultMode: profile.defaultMode,
    };
  }

  const checks = createProfileChecks(profiles, launch, dataDir, workerFixtureHome, checkTimeoutMs,
    profileId => accounts.removing(profileId));
  const agents = createAgentPolicy(profiles, registry, checks);
  // Sessions of a profile that are still starting, some of them not yet in the store.
  const startingProfiles = new Map<string, number>();
  const accounts = createAccounts({
    profiles, checks, launch, dataDir, fixtureHome: workerFixtureHome, timeoutMs: signInTimeoutMs,
    sessions: {
      working: profileId => !!startingProfiles.get(profileId) || [...live].some(([id, runtime]) =>
        runtime.profileId === profileId && (!!runtime.turn || !!runtime.approvals.size || !!runtime.backgroundTimer ||
          ["starting", "running", "awaiting_approval"].includes(store.getSession(id)?.status ?? "starting"))),
      async release(profileId) {
        await swept;
        for (const [id, runtime] of live) {
          if (runtime.profileId !== profileId) continue;
          live.delete(id);
          runtime.mcpAccess?.revoke();
          void closeRuntime(id, runtime).catch(() => {});
        }
        await closed(owner => owner.profileId === profileId);
        for (const session of store.listSessions()) {
          if (session.profileId !== profileId) continue;
          await removeAntigravityFolder(dataDir!, "sessions", session.id);
          if (session.status !== "closed" && session.agentSessionId) {
            store.saveSession({ ...get(session.id), agentSessionId: undefined });
          }
        }
      },
    },
  });

  function knownSecretValues() {
    const values = [
      ...profiles.secretValues(), ...[...live.values()].flatMap(session => session.secretValues),
      ...credentialValues(agentEnvironment),
      ...(launchToken ? [launchToken] : []),
    ];
    // Git prefixes individual lines, including lines from a multiline credential.
    return values.flatMap(value => value.split(/\r?\n/));
  }

  function fingerprint({ agentId, command, args, providerEnv }: ReturnType<typeof launch>, key: string): string {
    // Everything the profile and agents.json set counts, whatever its name: an adapter may read it to reach the provider.
    const effective = [...providerEnv].sort(([a], [b]) => a.localeCompare(b));
    return createHmac("sha256", key).update(JSON.stringify({ agentId, command, args, effective })).digest("hex");
  }

  function providerParts({ agentId, command, args, providerEnv }: ReturnType<typeof launch>, key: string): ProviderParts {
    const hash = (...part: unknown[]) => createHmac("sha256", key).update(JSON.stringify(part)).digest("hex");
    return {
      agent: hash("agent", agentId), command: hash("command", command, args),
      // The name is part of the hash, so two variables with the same value don't show it.
      variables: Object.fromEntries(providerEnv.map(([name, value]) => [name, hash("variable", name, value)])),
    };
  }

  function workerAutonomyFor(session: SessionInfo): WorkerAutonomy | undefined {
    if (session.role === "task-worker") {
      // Only adapters that can exclude personal MCP servers and connectors may skip approvals. Others ask.
      if (!autonomousWorkerEligible(session.agentId)) return "ask";
      const projectId = store.getProject(session.projectId)?.id ?? session.projectId;
      return store.m8.project(projectId).settings.workerAutonomy ?? DEFAULT_WORKER_AUTONOMY;
    }
  }

  function requireAccount(profileId: string) {
    if (accounts.removing(profileId)) {
      throw new ApiError(409, "This profile is being signed out or deleted", undefined, "profile_busy");
    }
    if (!profiles.get(profileId).signedIn) throw new ApiError(409, antigravityAccountLogin, undefined, "not_signed_in");
  }

  // A saved path can lead to another Task's checkout by now, so Git is asked where this Task's own one is.
  async function ownCheckout({ projectId, worktreeId }: SessionInfo) {
    const project = store.getProject(projectId);
    if (!project || !worktreeId) throw new ApiError(409, "Task worktree or branch changed");
    return (await findTaskWorktree(project.path, worktreeId, `ygg/${worktreeId}`)).path;
  }

  async function start(session: SessionInfo, config: ReturnType<typeof launch>, restoring: boolean, requireMcp = false, startupSignal?: AbortSignal) {
    const { id } = session;
    const role = managedRole(session);
    let workerAutonomy = workerAutonomyFor(session);
    const autonomous = workerAutonomy === "autonomous";
    const autonomousModes = autonomousWorkerEligible(session.agentId)
      ? autonomousWorkerModes[session.agentId] : [];
    const ineligible = (reason: string) => new ApiError(409, `This adapter cannot be an autonomous worker. ${reason}`);
    const mcpAccess = mcp?.issue(session);
    const personMark = role === "coordinator" ? randomBytes(16).toString("hex") : undefined;
    const secretValues = [...config.secretValues, ...(mcpAccess ? [mcpAccess.token] : []), ...(personMark ? [personMark] : [])];
    let runtime: LiveSession | undefined;
    let published = !requireMcp;
    let exitDetail: string | undefined;
    let boundary: Awaited<ReturnType<typeof confine>> | undefined;
    const antigravity = session.agentId === "antigravity";
    let dispose: LiveSession["dispose"];
    let agentSessionId = session.agentSessionId;
    let loadingConversation = false;
    let forget: LiveSession["forget"];
    startingProfiles.set(session.profileId, (startingProfiles.get(session.profileId) ?? 0) + 1);
    // MCP sessions are unpublished until initialization succeeds, so close(id)
    // alone cannot interrupt a stalled handshake.
    function abortStartup() {
      if (!runtime || live.get(id) !== runtime) return;
      live.delete(id);
      mcpAccess?.revoke();
      if (published) transition(get(id), "closed");
      void closeRuntime(id, runtime).catch(() => {});
    }
    try {
      startupSignal?.throwIfAborted();
      // The worker runs in, and may write, this path alone.
      if (role === "task-worker") session = { ...session, cwd: await ownCheckout(session) };
      if (config.ownSignIn) {
        requireAccount(session.profileId);
        if (!dataDir) throw new ApiError(409, "Antigravity accounts require a data directory");
      }
      // Where agy keeps this conversation. `kept` says it may hold an earlier one.
      let state: AntigravityState | undefined;
      let kept = false;
      if (antigravity && dataDir) {
        // A connection that is still closing, or the sweep at startup, would remove what this one needs.
        await swept;
        await closed(owner => owner.id === id);
        // Even opening the folder or linking the account can fail before agy gets to load the conversation.
        loadingConversation = restoring && !!agentSessionId;
        const folder = await openAntigravityFolder(dataDir, "sessions", id);
        state = { folder: folder.path, account: config.ownSignIn };
        kept = folder.existed;
        forget = () => forgetState(id, folder.path, requireMcp && !role);
      }
      if (restoring && antigravity && agentSessionId && !kept) {
        // Its folder is gone. Forget the ID before another operation can fail and leave it for the new folder.
        loadingConversation = false;
        agentSessionId = undefined;
        store.saveSession({ ...get(id), agentSessionId });
      }
      if (state && dataDir) {
        if (config.ownSignIn) state.signIn = await linkAntigravitySignIn(dataDir, state.folder, session.profileId);
        else await dropAntigravitySignIn(state.folder);
      }
      if (role && dataDir) boundary = await confine(role, session.cwd, store.getProject(session.projectId)!.path, dataDir, id, {
        agentId: session.agentId, command: config.command, args: config.args, env: config.effectiveEnv, fixtureHome: workerFixtureHome,
        antigravity: state,
      });
      if (role === "coordinator" && !boundary) throw new ApiError(409, "Coordinator filesystem confinement is unavailable");
      if (role === "task-worker" && !boundary) throw new ApiError(409, "Task worker filesystem confinement is unavailable");
      dispose = boundary?.dispose;
      const adapter = boundary?.adapter ?? config;
      const env = { ...config.effectiveEnv, ...boundary?.env };
      let args = adapter.args;
      let launcher = boundary && { command: boundary.command, args: boundary.args };
      if (antigravity) {
        let home = state?.folder;
        if (!home) {
          const scratch = await mkdtemp(join(tmpdir(), "ygg-agy-"));
          dispose = () => rm(scratch, { recursive: true, force: true });
          home = join(scratch, "gemini");
        }
        args = await antigravityLaunch(args, env, home, { autonomous, ownSignIn: config.ownSignIn });
        if (!launcher && state?.account) launcher = await confineFreeAntigravity(dataDir!, state, env.HOME);
      }
      if (role === "task-worker" && launcher && beforeWorkerLaunch) {
        await beforeWorkerLaunch({ cwd: session.cwd, launcher, env, args });
      }
      if (stopping) throw new ApiError(409, "Server is stopping");
      startupSignal?.throwIfAborted();
      if (published && get(id).status !== "starting") throw new ApiError(409, "Session was closed");
      const connection = spawnAcp({
        ...config, cwd: session.cwd, secretValues, env,
        privateAcceptance: role === "coordinator",
        projectSettingsOnly: role === "task-worker",
        command: launcher?.command ?? config.command, confined: !!boundary,
        args: launcher ? [...launcher.args, adapter.command, ...args] : args,
        signInHint: config.ownSignIn ? antigravityAccountLogin : undefined,
      });
      const owned: LiveSession = {
        connection, profileId: session.profileId, ownSignIn: config.ownSignIn, forget,
        model: connection.redact(config.selectedModel ?? "agent default"), managedRole: role, secretValues, mcpAccess, approvals: new Map(),
        draft: requireMcp && !role, dispose, launchAutonomy: workerAutonomy, personMark,
      };
      runtime = owned;
      live.set(id, owned);
      startupSignal?.addEventListener("abort", abortStartup, { once: true });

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
          void closeRuntime(id, owned).catch(() => {});
          const quota = isQuotaFailure(exitDetail ?? "");
          if (published && quota && exitDetail) emit(id, { kind: "error", message: exitDetail, quota: quotaDetails(owned.model) });
          finishTurn(id, owned, "error", event.detail);
          if (published) transition(get(id), "error", quota ? "quota" : exitDetail);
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
      connection.onPermission(async (_, request, locations, mcpTool, shell) => {
        onPermissionRequest?.(id);
        const turn = owned.turn;
        if (live.get(id) !== owned || !published || turn?.cancelled || (!turn && !request.subagentId)) return null;
        if (get(id).status === "starting") return null;
        request = withoutUnsavableAlways(role, session.agentId, request);
        const allow = request.options.find(option => option.kind === "allow_once");
        if (allow && mcpTool && mcpAccess?.matchesTool(mcpTool)) return allow.optionId;
        if (allow && role === "coordinator" && boundary && shell && !request.subagentId &&
            (shell.cwd !== undefined || !owned.coordinatorShellChanged) &&
            await isQuietCoordinatorRead(shell, session.cwd, boundary.commonDir, env) &&
            (shell.cwd !== undefined || !owned.coordinatorShellChanged) &&
            live.get(id) === owned && !turn?.cancelled &&
            store.m8.project(session.projectId).conversation.coordinator?.sessionId === id) {
          return allow.optionId;
        }
        if (session.access === "ro" && !readOnlyKinds.has(request.toolKind ?? "")) {
          const optionId = request.options.find(option => option.kind === "reject_once")?.optionId
            ?? request.options.find(option => option.kind === "reject_always")?.optionId ?? null;
          emit(id, { kind: "approval_request", ...request });
          emit(id, { kind: "approval_resolved", requestId: request.requestId, optionId, subagentId: request.subagentId });
          return optionId;
        }
        if (allow && role === "task-worker" && boundary && request.toolKind === "edit" && locations.length &&
            (await Promise.all(locations.map(path => isWorkerEditLocation(session.cwd, path)))).every(Boolean)) {
          if (live.get(id) === owned && !turn?.cancelled) return allow.optionId;
        }
        if (live.get(id) !== owned || turn?.cancelled) return null;
        if (allow && workerAutonomy === "autonomous") {
          recordApproval(id, request, allow.optionId, true);
          return allow.optionId;
        }
        const root = boundary && store.getProject(session.projectId)?.path;
        const cwd = owned.coordinatorShellChanged || request.subagentId ? undefined : session.cwd;
        if (root && boundary && touchesCheckout(root, boundary.commonDir, cwd, env.HOME, request.toolKind, locations, shell)) {
          request.touchesCheckout = true;
        }
        return new Promise<string | null>(resolve => {
          owned.approvals.set(request.requestId, { request, resolve });
          if (turn) transition(get(id), "awaiting_approval");
          else noteBackgroundActivity(id, owned);
          emit(id, { kind: "approval_request", ...request });
        });
      });

      await connection.initialize();
      if (live.get(id) !== owned) throw new Error("Agent disconnected during startup");
      const mcpServers = mcpAccess?.serversFor(connection.capabilities) ?? [];
      if (requireMcp) {
        if (!mcpServers.length) throw new ApiError(409, `${role === "coordinator" ? "Coordinator" : "Draft agent"} requires HTTP or stdio MCP support`);
        transition(session, "starting");
        published = true;
      }
      if (session.runId && session.role === "lead" && !mcpServers.length) {
        throw new ApiError(409, "Lead agent requires HTTP or stdio MCP support");
      }
      let restored = false;
      // A new agy folder, such as after signing out, holds nothing to load.
      if (restoring && (!antigravity || kept) && agentSessionId) {
        if (connection.capabilities.loadSession && connection.loadSession) {
          await connection.loadSession(agentSessionId, session.cwd, mcpServers);
          restored = true;
          loadingConversation = false;
        } else if (antigravity) {
          throw new ApiError(502, "Antigravity cannot load this conversation. Check the agy version and try again.");
        }
      }
      if (!restored) ({ agentSessionId } = await connection.newSession({ cwd: session.cwd, mcpServers }));
      if (!agentSessionId) throw new Error("Agent did not create a session");
      if (config.selectedModel !== undefined) {
        try {
          await connection.applyModel(agentSessionId, config.selectedModel, config.mapped);
        } catch (error) {
          if (antigravity) {
            const message = connection.startupFailure(error);
            if (isQuotaFailure(message) || message === antigravityLogin || message === antigravityAccountLogin) throw error;
            if (message === antigravityUnknownModel) throw new ApiError(409, message);
          }
          throw new ApiError(409, "Could not apply and verify the requested model. Check the profile and model selection.");
        }
      }
      const agyBypass = antigravity && args.includes(antigravityBypass);
      const effectiveMode = (mode: SessionInfo["mode"]) => agyBypass ? antigravityEffectiveMode(mode) : mode;
      let modeNote: string | undefined;
      let requiredMode: string | undefined;
      const autonomousMode = () => autonomousModes.find(mode => connection.mode?.available.some(option => option.id === mode));
      if (role) {
        if (autonomous) {
          requiredMode = autonomousMode();
          if (!requiredMode) throw ineligible(`It did not advertise ${autonomousModes.join(" or ")}.`);
        } else if (role === "task-worker") {
          requiredMode = manualWorkerMode(session.agentId, config.defaultMode);
          if (!requiredMode) throw new ApiError(409, "Choose an explicit manual profile mode for this Task worker");
        } else {
          requiredMode = antigravity ? "default" : config.defaultMode ?? roleMode(session.agentId, role);
          if (!requiredMode) throw new ApiError(409, "Choose an explicit profile mode for this managed agent");
        }
        const required = connection.redact(requiredMode);
        if (!connection.mode?.available.some(({ id }) => id === requiredMode)) {
          throw new ApiError(409, `Required mode ${JSON.stringify(required)} is unavailable. ${modeMismatch(required, connection.mode)}`);
        }
        try {
          await connection.setMode(agentSessionId, requiredMode, true);
        } catch (error) {
          const detail = `Could not apply required mode ${JSON.stringify(required)}. ${connection.startupFailure(error)}`;
          throw autonomous ? ineligible(detail) : new ApiError(409, detail);
        }
        if (connection.mode?.currentId !== requiredMode) {
          const detail = modeMismatch(required, connection.mode);
          throw autonomous ? ineligible(detail) : new ApiError(409, detail);
        }
        modeNote = `Effective agent mode is ${JSON.stringify(agyBypass ? antigravityBypass : required)}.`;
      } else if (!restored && config.defaultMode && live.get(id) === owned) {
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
      let switchingTo: string | undefined;
      connection.onModeChange(mode => {
        if (live.get(id) !== owned) return;
        const next = { ...get(id), mode: effectiveMode(mode) };
        if (switchingTo && mode?.currentId === switchingTo && requiredMode !== switchingTo) {
          requiredMode = switchingTo;
          transition(next, next.status, `Effective agent mode is ${JSON.stringify(requiredMode)}.`, requiredMode);
          return;
        }
        if (requiredMode && mode?.currentId !== requiredMode) {
          const detail = modeMismatch(connection.redact(requiredMode), mode);
          live.delete(id);
          clearTimeout(owned.backgroundTimer);
          mcpAccess?.revoke();
          finishTurn(id, owned, "error", detail);
          transition(next, "error", detail);
          void closeRuntime(id, owned).catch(() => {});
          return;
        }
        store.saveSession(next);
        hub.publishSession(next);
      });
      if (role === "task-worker" && autonomousModes.length) {
        const workerSessionId = agentSessionId;
        // Serialize ACP writes. A newer setting takes effect for permissions immediately,
        // even while the adapter is still answering the previous mode request.
        const syncMode = async () => {
          if (switchingTo) return;
          const desired = workerAutonomy;
          const mode = desired === "autonomous" ? autonomousMode() : manualWorkerMode(session.agentId, config.defaultMode);
          if (!mode || !connection.mode?.available.some(option => option.id === mode)) return;
          switchingTo = mode;
          try {
            await connection.setMode(workerSessionId, mode, true);
          } catch {
            // Some adapters refuse a change during a turn. Keep the last reported mode
            // and let the permission handler enforce the project setting independently.
          } finally {
            switchingTo = undefined;
          }
          if (live.get(id) === owned && desired !== workerAutonomy) await syncMode();
        };
        owned.applyAutonomy = autonomy => {
          if (workerAutonomy === autonomy) return;
          workerAutonomy = autonomy;
          // Require a verified launch again before the next prompt, even after a
          // rapid round trip to the original setting with an ACP write in flight.
          owned.launchAutonomy = undefined;
          if (autonomy === "autonomous" && owned.approvals.size) {
            for (const pending of owned.approvals.values()) {
              const allow = pending.request.options.find(option => option.kind === "allow_once");
              if (allow) settleApproval(id, owned, pending, allow.optionId, true);
            }
            afterApproval(id, owned);
          }
          // The agy bypass flag cannot be revoked over ACP. Retire that
          // process immediately, even mid-turn, before returning to Ask.
          if (antigravity && autonomous && autonomy === "ask") {
            live.delete(id);
            clearTimeout(owned.backgroundTimer);
            mcpAccess?.revoke();
            const detail = "Antigravity stopped when switched to Ask. Continue to start it with approvals.";
            const active = !!owned.turn;
            finishTurn(id, owned, "error", detail);
            transition(get(id), active ? "error" : "idle", detail);
            void closeRuntime(id, owned).catch(() => {});
            return;
          }
          void syncMode();
        };
      }
      const contextNote = restoring && !restored ? role ? "Context could not be restored." : "context not restored" : undefined;
      const detail = [contextNote, modeNote].filter(Boolean).join(role ? " " : ". ");
      return transition({ ...session, agentSessionId, mode: effectiveMode(connection.mode) }, "idle", detail || undefined,
        agyBypass ? antigravityBypass : requiredMode);
    } catch (error) {
      mcpAccess?.revoke();
      const failure = error instanceof ApiError ? error : new ApiError(502, exitDetail ?? (runtime
        ? runtime.connection.startupFailure(error)
        : createRedactor(secretValues).redact(error instanceof Error ? error.message : "Agent startup failed")
          .trim().slice(-4096)));
      if (!runtime || live.get(id) === runtime) {
        clearTimeout(runtime?.backgroundTimer);
        live.delete(id);
        if (published && !stopping && get(id).status !== "closed") {
          const current = get(id);
          const quota = runtime && isQuotaFailure(failure.message, error);
          if (quota && runtime) emit(id, { kind: "error", message: failure.message, quota: quotaDetails(runtime.model, quotaReset(error)) });
          transition(role && runtime ? { ...current, agentSessionId, mode: runtime.connection.mode } : current,
            "error", quota ? "quota" : failure.message);
        }
        if (runtime) await closeRuntime(id, runtime).catch(() => {});
        else {
          await dispose?.();
          await forget?.();
        }
      }
      if (published && !stopping && get(id).status === "closed") throw new ApiError(409, "Session was closed");
      if (loadingConversation && role === "task-worker" && !(error instanceof UnsafeAntigravityFolder)) {
        throw new ApiError(failure.status, failure.message, undefined, "conversation_load_failed");
      }
      throw failure;
    } finally {
      startupSignal?.removeEventListener("abort", abortStartup);
      startingProfiles.set(session.profileId, startingProfiles.get(session.profileId)! - 1);
    }
  }

  async function runTurn(id: string, agentSessionId: string, runtime: LiveSession, turn: Turn, text: string) {
    let stopReason: TurnEnd["stopReason"] = "error";
    let failureReason: string | undefined;
    let quotaFailure = false;

    async function recordFailure(error: unknown) {
      if (live.get(id) !== runtime || turn.cancelled) return;
      runtime.connection.flush();
      const { reason, quota, inReply } = await runtime.connection.promptFailure(error, turn.finalMessage);
      if (live.get(id) !== runtime || turn.cancelled) return;
      failureReason = reason || PROMPT_ERROR_PREFIX;
      quotaFailure = quota;
      if (inReply) turn.failedReply = true;
      emit(id, {
        kind: "error",
        message: reason ? `${PROMPT_ERROR_PREFIX}: ${reason}` : PROMPT_ERROR_PREFIX,
        ...(quota && { quota: quotaDetails(runtime.model, quotaReset(error)) }),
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
    const detail = noOutput ? "no_output" : isError && quotaFailure ? "quota" : undefined;
    if (runtime.approvals.size) {
      transition(get(id), "awaiting_approval", noOutput ? detail : "background");
      noteBackgroundActivity(id, runtime);
    } else {
      transition(get(id), isError ? "error" : "idle", detail);
    }
    // Draft board is a single turn. Keep its final status and diagnostics in History.
    if (runtime.draft) {
      live.delete(id);
      runtime.mcpAccess?.revoke();
      await closeRuntime(id, runtime).catch(() => console.warn("Could not stop the Board draft agent"));
    }
  }

  async function create(request: CreateSessionRequest, run?: RunSession, requireMcp = false, options?: ManagedSession | DraftOptions) {
    const managed = options && "role" in options ? options : undefined;
    const project = store.getProject(request.projectId);
    if (!project) throw new ApiError(404, "Project not found");
    const cwd = await checkedCwd(request.cwd ?? project.path);
    if (stopping) throw new ApiError(409, "Server is stopping");
    run?.signal.throwIfAborted();
    const config = launch(request.profileId, options?.model);
    const confirmed = options?.confirmedProvider;
    if (confirmed && fingerprint(launch(request.profileId), confirmed.key) !== confirmed.fingerprint) {
      throw new ApiError(409, "Coordinator profile changed before startup", undefined, COORDINATOR_CONFIGURATION_CHANGED);
    }
    const session: SessionInfo = {
      id: randomUUID(),
      projectId: project.id,
      profileId: request.profileId,
      agentId: config.agentId, model: config.selectedModel,
      title: request.title ?? config.profileName,
      cwd,
      createdAt: new Date().toISOString(),
      status: "starting",
      ...(managed && { role: managed.role, worktreeId: managed.worktreeId }),
      ...(run && { runId: run.runId, role: run.role, worktreeId: run.worktreeId, access: run.access }),
    };
    if (options && "onLaunch" in options) options.onLaunch?.(session);
    if (!requireMcp) {
      transition(session, "starting");
      run?.onCreated(session);
      try {
        managed?.onCreated?.(session);
      } catch (error) {
        transition(session, "closed");
        throw error;
      }
    }
    return start(session, config, false, requireMcp, managed?.startupSignal);
  }

  async function resume(id: string, workerCheckout?: string): Promise<SessionInfo> {
    const session = get(id);
    const existing = live.get(id);
    if (session.status === "starting" || session.status === "closed" ||
        (existing && (session.status === "running" || session.status === "awaiting_approval"))) {
      throw new ApiError(409, "Session cannot be resumed in its current state");
    }
    if (existing?.ownSignIn) requireAccount(session.profileId);
    // The running worker's write permissions still name its launch path, even if Git moved the checkout.
    if (existing && session.status === "idle" && existing.launchAutonomy === workerAutonomyFor(session) &&
        (workerCheckout === undefined || workerCheckout === session.cwd)) return session;

    const config = launch(session.profileId, session.model);
    if (session.role === "coordinator") throw new ApiError(409, "Select the coordinator in the project conversation");
    if (config.agentId !== session.agentId) throw new ApiError(409, "Profile agent has changed");
    transition(session, "starting");
    live.delete(id);
    existing?.mcpAccess?.revoke();
    try {
      if (existing) await closeRuntime(id, existing);
      // A worker's checkout is looked up by its ID at the start. Its saved path may not even exist any more.
      const cwd = session.role === "task-worker" ? session.cwd : await checkedCwd(session.cwd);
      if (get(id).status !== "starting") throw new ApiError(409, "Session was closed");
      return start({ ...session, cwd, model: config.selectedModel }, config, true);
    } catch (error) {
      if (get(id).status === "starting") transition(get(id), "error", "Could not resume the agent session");
      throw error;
    }
  }

  async function beginPrompt(id: string, text: string, accept?: () => (() => void) | void, transcriptText = text) {
    let session = get(id);
    if (session.status !== "idle" || resumingForPrompt.has(id)) {
      throw new ApiError(409, "Session is not ready for a prompt");
    }
    if (!text.trim()) throw new ApiError(400, "Prompt text is required");
    const existing = live.get(id);
    if (!existing || existing.launchAutonomy !== workerAutonomyFor(session)) {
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
    if (!runtime || !session.agentSessionId || session.status !== "idle" ||
        runtime.launchAutonomy !== workerAutonomyFor(session)) {
      throw new ApiError(409, "Session is not ready for a prompt");
    }
    // A check can revoke the sign-in while this connection is idle or resuming.
    if (runtime.ownSignIn) requireAccount(session.profileId);
    const { promise, resolve } = Promise.withResolvers<TurnResult>();
    const turn: Turn = { cancelled: false, hasOutput: false, finalMessage: "", complete: resolve };
    const { envelope, publish } = store.transaction(() => {
      const publish = accept?.();
      const envelope = store.appendEvent(id, { kind: "user_message", text: runtime.connection.redact(transcriptText) });
      return { envelope, publish };
    });
    runtime.turn = turn;
    publish?.();
    hub.publishEvent(envelope);
    for (const listener of listeners) listener(envelope);
    transition(session, "running");
    void runTurn(id, session.agentSessionId, runtime, turn, text);
    return { completion: promise };
  }

  return {
    create, agents, accounts,
    createManaged: (request, options) => create(request, undefined, options.role === "coordinator", options),
    providerFingerprint: (profileId, key) => fingerprint(launch(profileId), key),
    providerConfiguration(profileId, key) {
      const config = launch(profileId);
      return { agentId: config.agentId, fingerprint: fingerprint(config, key), parts: providerParts(config, key) };
    },
    async shutdown() {
      stopping = true;
      const pending: Promise<unknown>[] = [accounts.stop(), checks.stop(), swept ?? Promise.resolve(), ...closing.keys()];
      for (const [id, runtime] of live) {
        live.delete(id);
        clearTimeout(runtime.backgroundTimer);
        runtime.mcpAccess?.revoke();
        for (const approval of runtime.approvals.values()) approval.resolve(null);
        runtime.turn?.complete({ stopReason: "cancelled", finalMessage: "" });
        pending.push(closeRuntime(id, runtime));
      }
      await Promise.allSettled(pending);
    },
    connected: id => live.has(id),
    subscribe: listener => { listeners.push(listener); },
    redact: (id, text) => live.get(id)?.connection.redact(text) ?? text,
    personMark: id => live.get(id)?.personMark,
    flush: id => live.get(id)?.connection.flush(),
    redactTaskPatch(text, truncated) {
      const redactor = createRedactor(knownSecretValues());
      return truncated ? redactor.chunk(text).text : redactor.redact(text);
    },
    /** A short diagnostic for the person, without secrets or the profile's environment values. */
    failureReason(profileId, text) {
      const { redact } = createRedactor([...knownSecretValues(), ...environmentValues.get(profileId) ?? []]);
      const reason = readableFailure(redact(text)
        .replace(/\/\/[^\s/@]+@/g, "//••••@") // Credentials inside a URL that is not itself a configured value.
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\s+/g, " "));
      if (reason.length <= MAX_FAILURE_REASON_CHARS) return reason;
      // The start names the failed step and the end of standard error usually holds the cause.
      const head = reason.slice(0, 200).trimEnd();
      return `${head} … ${reason.slice(head.length + 3 - MAX_FAILURE_REASON_CHARS).trimStart()}`;
    },
    createWithMcp: (request, options) => create(request, undefined, true, options),
    async prompt(id, text) {
      await beginPrompt(id, text);
    },
    async promptAndWait(id, text, accept, transcriptText) {
      return (await beginPrompt(id, text, accept, transcriptText)).completion;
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
      if (managedRole(session)) throw new ApiError(409, "Managed sessions use the profile and role to select an agent mode");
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
    applyWorkerAutonomy(projectId, autonomy) {
      for (const [id, runtime] of live) {
        if (runtime.applyAutonomy && store.getProject(get(id).projectId)?.id === projectId) {
          runtime.applyAutonomy(autonomy);
        }
      }
    },
    async resolveApproval(id, { requestId, optionId }) {
      const session = get(id);
      const runtime = live.get(id);
      const pending = runtime?.approvals.get(requestId);
      if (!runtime || !pending) throw new ApiError(404, "Pending approval not found");
      const selected = pending.request.options.find(option => option.optionId === optionId);
      if (optionId !== null && !selected) {
        throw new ApiError(400, "Unknown approval option");
      }
      // Claude's shell can keep its working directory across calls and its ACP
      // Bash requests don't report cwd. An approved unclassified tool ends the shortcut.
      if (session.role === "coordinator" && selected?.kind.startsWith("allow") && !readOnlyKinds.has(pending.request.toolKind ?? "")) {
        runtime.coordinatorShellChanged = true;
      }
      settleApproval(id, runtime, pending, optionId);
      afterApproval(id, runtime);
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
      if (runtime) await closeRuntime(id, runtime);
      else if (session.agentId === "antigravity") await forgetState(id, undefined);
    },
    list: projectId => store.listSessions(projectId),
    listPendingApprovals,
  };
}
