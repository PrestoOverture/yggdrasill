import { randomUUID } from "node:crypto";
import {
  ClientApp, ndJsonStream, PROTOCOL_VERSION, RequestError, type McpServer,
  type AgentRequestParamsByMethod, type AgentRequestResponsesByMethod, type LoadSessionResponse, type SessionConfigOption,
} from "@agentclientprotocol/sdk/unstable";
import type { AgentCapabilities, AgentEvent, PermissionRequest, SessionMode } from "@ygg/protocol";
import { join } from "node:path";
import { noBrowserEnv } from "../../no-browser.js";
import { antigravityFailure, antigravityLogin } from "../antigravity.js";
import { PROMPT_ERROR_PREFIX, repeatsFailure } from "../failure-text.js";
import type { AgentConnection, McpToolIdentity, ShellPermission } from "../connection.js";
import { antigravityPermissionTool, claudePermissionTool } from "./mcp-permission.js";
import { shellPermission } from "./shell-permission.js";
import { processGroupTree, processTreeCpu } from "./startup-liveness.js";
import { createRedactor, createUpdateMapper, mapSubagentUpdate } from "./updates.js";

type Launch = {
  agentId: string; command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv; secretValues: string[];
  privateAcceptance?: boolean;
  projectSettingsOnly?: boolean;
  profileCheck?: boolean;
  confined?: boolean;
  /** What to tell a person whose Antigravity profile is signed out. */
  signInHint?: string;
};

// The pinned Claude adapter passes these options through on both new and loaded sessions.
// The "local" source also enables per-checkout MCP entries stored in the person's .claude.json.
// strictMcpConfig (--strict-mcp-config) keeps only the MCP servers this launch hands over. Without it Claude
// Code adds its account-attached `claude-artifacts` server (`/api/artifacts/mcp`) for any claude.ai login.
const claudeWorkerMeta = (profileCheck: boolean) => ({
  claudeCode: { options: {
    settingSources: ["project"],
    strictMcpConfig: true,
    settings: {
      disableClaudeAiConnectors: true, syncClaudeAiPlugins: false, syncClaudeAiSkills: false,
      ...(profileCheck && { disableAllHooks: true }),
    },
  } },
});

type StartupWatch = {
  now: () => number;
  scheduleSample: (sample: () => Promise<void>) => () => void;
  sampleCpu: typeof processTreeCpu;
};

type StartupOperation = "initialize" | "logout" | "session/options" | "session/new" | "session/load" | "session/set_mode" | "session/set_config_option";

const STARTUP_IDLE_MS = 60_000;
const defaultStartupWatch: StartupWatch = {
  now: () => performance.now(),
  scheduleSample(sample) {
    const interval = setInterval(sample, 2_000);
    return () => clearInterval(interval);
  },
  sampleCpu: processTreeCpu,
};

const MAX_PROMPT_ERROR_CHARS = 500;
const MAX_REASON_CHARS = MAX_PROMPT_ERROR_CHARS - `${PROMPT_ERROR_PREFIX}: `.length;
const quotaPatterns = [
  /\b(?:usage|rate|credit)[\s_-]*limits?(?:\b|_)|(?:\b|_)quota(?:\b|_)/i,
  /\b(?:out of|insufficient|not enough|no remaining)\s+(?:usage\s+)?credits\b/i,
  /\bcredit balance\b.*\b(?:too low|exhausted|depleted)\b/i,
  /\b(?:http(?:\/[\d.]+)?\s*|status(?:\s*code)?["']?\s*[:=]?\s*)429\b|\b429\s+too\s+many\s+requests\b/i,
];
const quotaCode = /^(?:429|insufficient_quota|quota_(?:exceeded|exhausted)|resource_exhausted|credit_balance_too_low|billing_hard_limit_reached|(?:rate|usage)_?limit(?:_?exceeded|_?reached|ed)?)$/i;

/** The Agent Client Protocol reserves this code for an exhausted quota. Codex's adapter also sends it for a spend limit. */
const acpQuotaCode = -32003;

function hasQuotaCode(value: unknown) {
  if (typeof value === "string" || typeof value === "number") return quotaCode.test(String(value));
  if (!value || typeof value !== "object") return false;
  const { code, status, statusCode, httpStatusCode, type, errorKind } = value as Record<string, unknown>;
  return [code, status, statusCode, httpStatusCode, type, errorKind].some(code =>
    (typeof code === "string" || typeof code === "number") && quotaCode.test(String(code)));
}

export function isQuotaFailure(reason: string, error?: unknown): boolean {
  if (quotaPatterns.some(pattern => pattern.test(reason)) || quotaCode.test(reason.trim())) return true;
  if (!(error instanceof RequestError)) return false;
  const data = error.data;
  if (error.code === acpQuotaCode || hasQuotaCode(error.code) || hasQuotaCode(data)) return true;
  if (!data || typeof data !== "object") return false;
  const { error: providerError, codexErrorInfo } = data as Record<string, unknown>;
  return hasQuotaCode(providerError) || hasQuotaCode(codexErrorInfo) ||
    (typeof codexErrorInfo === "object" && codexErrorInfo !== null && Object.values(codexErrorInfo).some(hasQuotaCode));
}

const MAX_QUOTA_RESET_MS = 8 * 24 * 60 * 60_000;

/**
 * When a usage limit resets, from the data of a failed prompt. Claude's adapter sends `rateLimit` with a Unix time,
 * Codex's an ISO time next to the pool that is used up. A time outside the next eight days is not believed.
 */
export function quotaReset(error: unknown, now = Date.now()): string | undefined {
  if (!(error instanceof RequestError) || !error.data || typeof error.data !== "object") return;
  const { rateLimit, resetsAt } = error.data as Record<string, unknown>;
  const limit = rateLimit && typeof rateLimit === "object" ? rateLimit as Record<string, unknown> : { resetsAt };
  // A short refusal by the API can come with the state of a plan limit that isn't reached. Its reset ends nothing.
  if (typeof limit.status === "string" && limit.status.startsWith("allowed")) return;
  const at = limit.resetsAt;
  // Unix times are in seconds. One in milliseconds would lie thousands of years ahead.
  const time = typeof at === "number" ? at < 1e11 ? at * 1000 : at : typeof at === "string" ? Date.parse(at) : NaN;
  if (time > now && time <= now + MAX_QUOTA_RESET_MS) return new Date(time).toISOString();
}

type AcpMode = {
  currentId: string;
  available: { id: string; name: string; description?: string | null }[];
};

function configSelect(category: "mode" | "model", options: SessionConfigOption[] | null | undefined): (AcpMode & { configId: string }) | undefined {
  const option = options?.find(option => option.id === category) ?? options?.find(option => option.category === category);
  if (option?.type !== "select") return;
  return {
    configId: option.id,
    currentId: option.currentValue,
    available: option.options.flatMap(option => "group" in option ? option.options : [option])
      .map(({ value, name, description }) => ({ id: value, name, description })),
  };
}

function truncateStart(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function truncateEnd(text: string, max: number): string {
  if (text.length <= max) return text;
  return `…${text.slice(-(max - 1)).trimStart()}`;
}

function pickErrorField(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function extractErrorData(data: unknown): string {
  if (typeof data === "string") return data.trim();
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  const status = record.status ?? record.statusCode;
  let text = pickErrorField(record, ["details", "message", "detail", "reason"]);
  if (!text) {
    if (typeof record.error === "string" && record.error.trim()) {
      text = record.error.trim();
    } else if (record.error && typeof record.error === "object") {
      text = pickErrorField(record.error as Record<string, unknown>, ["message", "details", "detail", "reason"]);
    }
  }
  if (text) {
    return status === 429 && !text.includes("429") ? `HTTP 429: ${text}` : text;
  }
  if (Object.keys(record).length > 0) {
    try {
      const serialized = JSON.stringify(record);
      if (serialized && serialized !== "{}" && serialized !== "[]") return serialized;
    } catch {
      // Ignore non-serializable error data.
    }
  }
  return "";
}

function extractAcpError(error: unknown): { reason: string; fallback: string } {
  if (error instanceof RequestError) {
    const message = error.message.trim();
    const dataText = extractErrorData(error.data);
    if (message && message !== "Internal error") {
      if (!dataText) return { reason: message, fallback: message };
      if (dataText.includes(message)) return { reason: dataText, fallback: message };
      if (message.includes(dataText)) return { reason: message, fallback: message };
      return { reason: `${message}: ${dataText}`, fallback: message };
    }
    return { reason: dataText, fallback: message };
  }
  if (error instanceof Error) {
    const message = error.message.trim();
    return { reason: message, fallback: message };
  }
  if (typeof error === "string") {
    const message = error.trim();
    return { reason: message, fallback: message };
  }
  return { reason: "", fallback: "" };
}

export function spawnAcp({ agentId, command, args, cwd, env, secretValues, privateAcceptance, projectSettingsOnly, profileCheck = false, confined, signInHint = antigravityLogin }: Launch,
  watch: StartupWatch = defaultStartupWatch) {
  const sessionMetadata = agentId === "claude" && (projectSettingsOnly || profileCheck)
    ? { _meta: claudeWorkerMeta(profileCheck) } : {};
  const antigravity = agentId === "antigravity";
  const grouped = process.platform !== "win32";
  const child = Bun.spawn([command, ...args], {
    detached: grouped,
    cwd, env: { ...env, ...noBrowserEnv }, stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const redactor = createRedactor(secretValues);
  let eventHandler: (id: string, event: AgentEvent) => void = () => {};
  let permissionHandler: (id: string, request: PermissionRequest, locations: string[], mcpTool?: McpToolIdentity, shell?: ShellPermission) =>
    Promise<string | null> = async () => null;
  let modeHandler: (mode: SessionMode | undefined) => void = () => {};
  let activityHandler: () => void = () => {};
  let authDescriptions: string[] = [];
  let hasAuthStatus = false;
  let hasSessionOptions = false;
  let mode: SessionMode | undefined;
  let modeConfigId: string | undefined;
  let model: ReturnType<typeof configSelect>;
  const authUpdate = Promise.withResolvers<string>();
  let modeReports = 0;
  let sessionId = "";
  let loading = false;
  let stopping = false;
  let disposed: Promise<void> | undefined;
  let lastOutputAt = watch.now();
  function observeOutput<Chunk>() {
    return new TransformStream<Chunk, Chunk>({
      transform(chunk, controller) {
        lastOutputAt = watch.now();
        controller.enqueue(chunk);
      },
    });
  }
  // The MCP servers of this connection. Their calls are shown by the tool's name, and the CLI's
  // reads of their descriptions, which agy keeps in its state folder, are not shown.
  const geminiHome = args.find(arg => arg.startsWith("--gemini-dir="))?.slice("--gemini-dir=".length);
  const ownTools = antigravity && geminiHome
    ? { descriptions: join(geminiHome, "antigravity-cli", "mcp"), servers: new Set<string>() } : undefined;
  const updates = createUpdateMapper(event => eventHandler(sessionId, event), redactor, privateAcceptance, ownTools);
  const subagents = new Map<string, ReturnType<typeof createUpdateMapper>>();

  function updatesFor(id: string) {
    const mapper = id === sessionId && sessionId ? updates : subagents.get(id);
    if (!mapper) console.warn("Ignoring ACP traffic for an unknown session");
    return mapper;
  }

  function flush() {
    updates.flush();
    for (const mapper of subagents.values()) mapper.flush();
  }

  function updateMode(next: AcpMode | undefined): void {
    modeReports++;
    if (next && redactor.redact(next.currentId) === next.currentId) {
      mode = {
        currentId: next.currentId,
        available: next.available.filter(({ id }) => redactor.redact(id) === id)
          .map(({ id, name, description }) => ({
            id, name: redactor.redact(name),
            description: description == null ? undefined : redactor.redact(description),
          })),
      };
    } else {
      mode = undefined;
    }
    modeHandler(mode);
  }

  function updateConfigMode(options: SessionConfigOption[] | null | undefined): void {
    const next = configSelect("mode", options);
    model = configSelect("model", options) ?? model;
    if (next || modeConfigId !== undefined) {
      modeConfigId = next?.configId ?? modeConfigId;
      updateMode(next);
    }
  }

  function captureMode(response: LoadSessionResponse | null): void {
    if (response?.configOptions) updateConfigMode(response.configOptions);
    if (modeConfigId === undefined && response?.modes) {
      const { currentModeId, availableModes } = response.modes;
      updateMode({ currentId: currentModeId, available: availableModes });
    }
  }

  const client = new ClientApp()
    .onNotification("auth/status_update", ({ params }) => {
      if (params.state !== "unknown") authUpdate.resolve(params.state);
    })
    .onNotification("session/update", ({ params }) => {
      if (stopping) return;
      const mapper = updatesFor(params.sessionId);
      if (!mapper) return;
      const { update } = params;
      if (update.sessionUpdate === "subagent_update") {
        const id = update.sessionId;
        if (!id || id === sessionId || redactor.redact(id) !== id) return;
        let childUpdates = subagents.get(id);
        if (!childUpdates) {
          childUpdates = createUpdateMapper(event => eventHandler(sessionId, { ...event, subagentId: id }), redactor, privateAcceptance, ownTools);
          subagents.set(id, childUpdates);
        }
        if (!loading) {
          activityHandler();
          const event = mapSubagentUpdate(update, redactor.redact);
          if (event.state === "idle") childUpdates.flush();
          eventHandler(sessionId, event);
        }
      } else if (update.sessionUpdate === "current_mode_update" || update.sessionUpdate === "config_option_update") {
        if (mapper !== updates) return;
        if (update.sessionUpdate === "config_option_update") updateConfigMode(update.configOptions);
        else if (mode) updateMode({ ...mode, currentId: update.currentModeId });
      } else if (!loading) {
        mapper.update(update, activityHandler);
      }
    })
    .onRequest("session/request_permission", async ({ params }) => {
      const mapper = stopping ? undefined : updatesFor(params.sessionId);
      if (!mapper) return { outcome: { outcome: "cancelled" } };
      const optionIds = new Map<string, string>();
      const toolCallId = mapper.toolId(params.toolCall.toolCallId);
      const request: PermissionRequest = {
        requestId: randomUUID(),
        ...(mapper !== updates && { subagentId: params.sessionId }),
        toolCallId,
        toolKind: params.toolCall.kind ?? mapper.toolKind(toolCallId),
        ...mapper.permissionText(params.toolCall, params._meta),
        options: params.options.map(({ optionId, name, kind }) => {
          const publicId = redactor.redact(optionId) === optionId ? optionId : randomUUID();
          optionIds.set(publicId, optionId);
          return { optionId: publicId, name: redactor.redact(name), kind };
        }),
      };
      const locations = params.toolCall.locations?.map(({ path }) => path) ?? mapper.toolLocations(toolCallId) ?? [];
      let mcpTool: McpToolIdentity | undefined;
      if (agentId === "claude") mcpTool = claudePermissionTool(params.toolCall);
      if (antigravity) mcpTool = antigravityPermissionTool(params.toolCall);
      if (agentId === "codex" && params._meta?.is_mcp_tool_approval === true && params.toolCall.kind === "execute") {
        mcpTool = mapper.codexMcpTool(toolCallId);
      }
      const selected = await permissionHandler(sessionId, request, locations, mcpTool,
        mcpTool ? undefined : shellPermission(agentId, params.toolCall, mapper.toolKind(toolCallId)));
      const optionId = selected === null ? undefined : optionIds.get(selected);
      return { outcome: optionId === undefined ? { outcome: "cancelled" } : { outcome: "selected", optionId } };
    });

  const connection = client.connect(ndJsonStream(new WritableStream({
    async write(chunk) {
      child.stdin.write(chunk);
      await child.stdin.flush();
    },
  }), child.stdout.pipeThrough(observeOutput<Uint8Array>())));

  let stderr = "";
  let pendingStderr = "";
  const stderrAbort = new AbortController();
  const stderrRead = child.stderr.pipeThrough(observeOutput<BufferSource>()).pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({
    write(text) {
      if (antigravity) {
        if (isQuotaFailure(text)) stderr = "Antigravity quota exhausted";
        return;
      }
      const result = redactor.chunk(pendingStderr + text);
      pendingStderr = result.pending;
      stderr = (stderr + result.text).slice(-4096);
    },
  }), { signal: stderrAbort.signal }).catch(() => {});

  function stderrTail(trailing = ""): string {
    return (stderr + trailing).slice(-4096).trim();
  }

  function exitDetail(code: number | null): string {
    const tail = stderrTail(stderrAbort.signal.aborted ? "" : pendingStderr);
    return `Agent process exited (${child.signalCode ?? code})${tail ? `: ${tail}` : ""}`;
  }

  // The adapter may be a thin launcher. Its exit (even before close) says
  // nothing about children still running in the group or holding our pipes.
  // Darwin reports EPERM when no member can be signalled, e.g. when only
  // zombies remain that their parent (or launchd) has not reaped yet.
  function groupState(signal: NodeJS.Signals | 0): "live" | "zombie" | "gone" {
    try {
      process.kill(-child.pid, signal);
      return "live";
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ESRCH") return "gone";
      if (code === "EPERM") return "zombie";
      throw error;
    }
  }
  const signalGroup = (signal: NodeJS.Signals | 0) => groupState(signal) === "live";

  function signalPid(pid: number, signal: NodeJS.Signals | 0): boolean {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      // ESRCH, or EPERM for a PID that has since been reused by someone else.
      return false;
    }
  }

  async function terminate() {
    // The boundary owns all descendants, including detached orphans. Only
    // signal our direct child here. The boundary sweeps after the launcher exits.
    if (!grouped || confined) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      const timeout = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }, confined ? 500 : 1000);
      try {
        await child.exited;
      } finally {
        clearTimeout(timeout);
      }
      return;
    }
    // A descendant can leave the group (setsid, detached spawn). Track those by
    // parent link while the tree is still connected, in addition to the group.
    const tracked = new Set(await processGroupTree(child.pid));
    const alive = () => {
      let any = signalGroup(0);
      for (const pid of tracked) {
        if (signalPid(pid, 0)) any = true;
        else tracked.delete(pid);
      }
      return any;
    };
    const send = (signal: NodeJS.Signals) => {
      signalGroup(signal);
      for (const pid of tracked) signalPid(pid, signal);
    };
    if (alive()) {
      send("SIGTERM");
      const deadline = performance.now() + 500;
      while (performance.now() < deadline && alive()) await Bun.sleep(10);
      for (const pid of await processGroupTree(child.pid, tracked)) tracked.add(pid);
      // SIGKILL is asynchronous. Wait for the whole tree before releasing
      // scratch, even when the launcher itself exited immediately on TERM.
      if (alive()) {
        send("SIGKILL");
        const reapDeadline = performance.now() + 2000;
        while (alive()) {
          if (performance.now() >= reapDeadline) throw new Error("Agent process tree did not exit");
          await Bun.sleep(10);
        }
      }
    }
    await child.exited;
    // Without ps (e.g. inside Seatbelt) only the group is known. Its killed
    // members stay visible as zombies until reaped; wait briefly for that.
    const zombieDeadline = performance.now() + 1000;
    while (groupState(0) === "zombie" && performance.now() < zombieDeadline) await Bun.sleep(10);
  }

  function stopProcess(): Promise<void> {
    return disposed ??= terminate();
  }

  // Broken stdio must also terminate a process that is still alive.
  void connection.closed.then(() => {
    if (!stopping) return stopProcess();
  }).catch(() => {});

  const disconnected = child.exited.then(async code => {
    if (stopping) return;
    // Descendants can inherit stderr and keep it open after the agent exits.
    const drainTimeout = setTimeout(() => stderrAbort.abort(), 250);
    try {
      await Promise.allSettled([stderrRead, stopProcess()]);
    } finally {
      clearTimeout(drainTimeout);
    }
    if (stopping) return;
    connection.close();
    flush();
    eventHandler(sessionId, { kind: "status", status: "error", detail: exitDetail(code) });
  });
  void disconnected.catch(() => {});

  async function request<T>(operation: Promise<T>): Promise<T> {
    try {
      return await operation;
    } catch (error) {
      if (connection.signal.aborted) await disconnected;
      throw error;
    }
  }

  const capabilities: AgentCapabilities = {
    approvals: false, cancel: false, loadSession: false, mcpHttp: false, mcpStdio: false, usage: false,
  };
  const agent = connection.agent;

  async function startupRequest<Method extends StartupOperation>(operation: Method, params: AgentRequestParamsByMethod[Method]):
    Promise<AgentRequestResponsesByMethod[Method]> {
    const cancel = new AbortController();
    let lastProgressAt = watch.now();
    let previousCpu = new Map<number, number>();
    let sampling = false;
    let waiting = true;
    let stalled: Error | undefined;
    const stopSampling = watch.scheduleSample(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const cpu = await watch.sampleCpu(child.pid).catch(() => undefined);
        if (!waiting) return;
        if (cpu) {
          if ([...cpu].some(([pid, time]) => time > (previousCpu.get(pid) ?? 0))) lastProgressAt = watch.now();
          previousCpu = cpu;
        }
        if (watch.now() - Math.max(lastOutputAt, lastProgressAt) >= STARTUP_IDLE_MS &&
            child.exitCode === null && child.signalCode === null) {
          stalled = new Error(`Agent startup stalled during ${operation}: no stdout, stderr, or process CPU progress`);
          cancel.abort();
        }
      } finally {
        sampling = false;
      }
    });
    try {
      return await request(agent.request(operation, params, { cancellationSignal: cancel.signal, stopWaitingOnCancel: true }));
    } catch (error) {
      if (stalled) throw stalled;
      if (!stopping && (child.exitCode !== null || child.signalCode !== null)) {
        await disconnected;
        throw new Error(exitDetail(child.exitCode));
      }
      throw error;
    } finally {
      waiting = false;
      stopSampling();
    }
  }

  const adapter: AgentConnection<McpServer> & {
    initialize(): Promise<void>;
    authStatus(): Promise<string>;
    discoverModels(): Promise<typeof model>;
    /** Whether the agent can sign out, and the request that does it. */
    logout(): Promise<void>;
    applyModel(id: string, value: string, mapped: boolean): Promise<void>;
    redact(text: string): string;
    startupFailure(error: unknown): string;
    /** `inReply` says that the last agent message is the error text itself. */
    promptFailure(error: unknown, lastAgentMessage?: string): Promise<{ reason: string; quota: boolean; inReply: boolean }>;
  } = {
    capabilities,
    get mode() { return mode; },
    get authDescriptions() { return authDescriptions; },
    redact: redactor.redact,
    startupFailure(error) {
      let message = error instanceof Error ? error.message : "";
      if (error instanceof RequestError && message === "Internal error") {
        // The SDK sends a plain Error's message in data.details.
        const data = error.data;
        if (data && typeof data === "object" && "details" in data && typeof data.details === "string") {
          message = data.details;
        } else {
          message = stderrTail() || message;
        }
      }
      if (antigravity) return antigravityFailure(message, isQuotaFailure(message || stderr, error),
        error instanceof RequestError && error.code === -32000, true, signInHint);
      return redactor.redact(message || stderrTail()).trim().slice(-4096) || "Agent startup failed";
    },
    async promptFailure(error, lastAgentMessage = "") {
      const { reason: acpReason, fallback } = extractAcpError(error);
      const fromAcp = redactor.redact(acpReason).trim();
      const fromMessage = redactor.redact(lastAgentMessage).trim();
      const failure = (diagnostic: string, truncate = truncateStart) => ({
        reason: truncate(diagnostic, MAX_REASON_CHARS),
        quota: isQuotaFailure(diagnostic, error),
        // Only an error with a text of its own can tell its text from half an answer.
        inReply: repeatsFailure(fromMessage, fromAcp),
      });
      if (antigravity) {
        const diagnostic = fromAcp || fromMessage || stderr;
        return failure(antigravityFailure(diagnostic, isQuotaFailure(diagnostic, error),
          error instanceof RequestError && error.code === -32000, false, signInHint));
      }
      if (fromAcp) return failure(fromAcp);
      if (fromMessage) return failure(fromMessage);
      let tail = redactor.redact(stderr + pendingStderr).trim();
      if (!tail && child.exitCode === null && child.signalCode === null) {
        await Bun.sleep(20);
        tail = redactor.redact(stderr + pendingStderr).trim();
      }
      if (tail) return failure(tail, truncateEnd);
      return failure(redactor.redact(fallback).trim());
    },
    async initialize() {
      const init = await startupRequest("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { subagents: {} },
      });
      if (init.protocolVersion !== PROTOCOL_VERSION) throw new Error("Unsupported ACP protocol version");
      hasAuthStatus = !!init.agentCapabilities?.auth?.status;
      hasSessionOptions = !!init.agentCapabilities?.sessionCapabilities?.options;
      authDescriptions = antigravity ? [signInHint] : (init.authMethods ?? []).flatMap(({ description }) =>
        description?.trim() ? [redactor.redact(description.trim())] : []);
      Object.assign(capabilities, {
        // ACP v1 has baseline permissions, cancel, and stdio MCP, with no usage negotiation.
        approvals: true, cancel: true,
        // Allow agents that cannot spawn an MCP subprocess to opt out explicitly.
        mcpStdio: init.agentCapabilities?.mcpCapabilities?._meta?.["yggdrasill.dev/mcpStdio"] !== false,
        loadSession: init.agentCapabilities?.loadSession === true,
        mcpHttp: init.agentCapabilities?.mcpCapabilities?.http === true,
      });
    },
    async authStatus() {
      // agy 1.5 gates session/new on sign-in, but doesn't implement auth/status.
      // Reuse the isolated session for discovery and never call authenticate.
      if (profileCheck && antigravity && !hasAuthStatus) {
        try {
          await adapter.newSession({ cwd, mcpServers: [] });
          return "authenticated";
        } catch (error) {
          if (error instanceof RequestError && error.code === -32000) return "unauthenticated";
          throw error;
        }
      }
      if (!hasAuthStatus) return "unknown";
      const status = await agent.request("auth/status", {}).catch(() => undefined);
      if (!status) return "unknown";
      if (status.state !== "unknown") return status.state;
      // Codex can take several seconds to read the account after initialization.
      const timeout = setTimeout(() => authUpdate.resolve("unknown"), 6000);
      try {
        return await authUpdate.promise;
      } finally {
        clearTimeout(timeout);
      }
    },
    async discoverModels() {
      if (antigravity && sessionId) return model;
      const options = hasSessionOptions
        ? await agent.request("session/options", { cwd, ...sessionMetadata }).catch(() => undefined) : undefined;
      const available = configSelect("model", options?.configOptions);
      if (available) return available;
      // Gemini CLI versions without auth/status retry login in session/new
      // and only return legacy models, not a model config option.
      if (agentId === "gemini" && !hasAuthStatus) return;
      await adapter.newSession({ cwd, mcpServers: [] });
      return model;
    },
    async applyModel(id, value, mapped) {
      if (!model && hasSessionOptions) {
        const options = await startupRequest("session/options", { sessionId: id, cwd, ...sessionMetadata });
        model = configSelect("model", options.configOptions);
      }
      if (!model) {
        if (mapped) return;
        throw new Error("Adapter did not advertise a model option");
      }
      if (antigravity && !model.available.some(option => option.id === value)) throw new Error("Unknown model");
      const response = await startupRequest("session/set_config_option", {
        sessionId: id, configId: model.configId, value,
      });
      const reported = configSelect("model", response.configOptions);
      if (reported?.configId !== model.configId || reported.currentId !== value) {
        throw new Error("The adapter did not confirm the requested model");
      }
      updateConfigMode(response.configOptions);
    },
    async newSession(options) {
      for (const server of options.mcpServers) ownTools?.servers.add(server.name);
      const session = await startupRequest("session/new", { ...options, ...sessionMetadata });
      if (!session.sessionId || redactor.redact(session.sessionId) !== session.sessionId) {
        throw new Error("Invalid ACP session ID");
      }
      sessionId = session.sessionId;
      captureMode(session);
      return { agentSessionId: sessionId };
    },
    async logout() {
      await startupRequest("logout", {});
    },
    async loadSession(id, cwd, mcpServers = []) {
      for (const server of mcpServers) ownTools?.servers.add(server.name);
      // session/load replays history already present in our own event log.
      loading = true;
      try {
        sessionId = id;
        const response = await startupRequest("session/load", { sessionId: id, cwd, mcpServers, ...sessionMetadata });
        captureMode(response);
      } finally {
        loading = false;
      }
    },
    async setMode(id, modeId, verify = false) {
      if (modeConfigId !== undefined) {
        const response = await startupRequest("session/set_config_option", {
          sessionId: id, configId: modeConfigId, value: modeId,
        });
        updateConfigMode(response.configOptions);
      } else {
        const previousReport = modeReports;
        await startupRequest("session/set_mode", { sessionId: id, modeId });
        if (modeReports !== previousReport) return;
        // The legacy reply is empty. Managed sessions require an agent report.
        if (verify) throw new Error("Agent did not report an effective mode after session/set_mode");
        if (mode) updateMode({ ...mode, currentId: modeId });
      }
    },
    async prompt(id, text) {
      const response = await request(agent.request("session/prompt", {
        sessionId: id, prompt: [{ type: "text", text }],
      }));
      return { stopReason: response.stopReason };
    },
    cancel: id => agent.notify("session/cancel", { sessionId: id }),
    flush,
    onActivity(callback) { activityHandler = callback; },
    onEvent(callback) { eventHandler = callback; },
    onModeChange(callback) { modeHandler = callback; },
    onPermission(callback) { permissionHandler = callback; },
    async close() {
      stopping = true;
      authUpdate.resolve("unknown");
      connection.close();
      stderrAbort.abort();
      await stopProcess();
    },
  };
  return adapter;
}
