import type {
  AgentEvent,
  ApprovalOption,
  CoordinatorTurnKind, AgentQuotaError,
  SessionInfo,
  SessionStatus,
} from "@ygg/protocol";
import {
  getUiLocale,
  STRINGS,
  STRINGS_EN,
  STRINGS_ZH,
  type StringsCatalog,
  type UiLocale,
} from "../i18n/strings.js";
import { localizeDraftServerMessage } from "./board-draft.js";
import type { WorkspaceState } from "./workspace.js";

export type PlanEntry = {
  content: string;
  status: "pending" | "in_progress" | "completed";
  priority?: "high" | "medium" | "low";
};

export type ApprovalItem = {
  requestId: string;
  sessionId: string;
  sessionTitle: string;
  agentName: string;
  toolCallId?: string;
  title: string;
  options: readonly ApprovalOption[];
};

export type ToolCallDisplayStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export type TurnEndStopReason = Extract<AgentEvent, { kind: "turn_end" }>["stopReason"];

type SubagentItem = {
  kind: "subagent";
  key: string;
  ts?: string;
  title?: string | null;
  description?: string | null;
  status?: "Running" | "Done";
  items: TimelineItem[];
};

export type TimelineItem =
  | { kind: "user_message"; key: string; ts?: string; text: string; coordinatorTurnKind?: CoordinatorTurnKind }
  | { kind: "agent_message"; key: string; ts?: string; messageId: string; text: string; final: boolean }
  | { kind: "agent_thought"; key: string; ts?: string; messageId: string; text: string }
  | {
      kind: "tool_call";
      key: string;
      ts?: string;
      toolCallId: string;
      title: string;
      toolKind?: string;
      status: ToolCallDisplayStatus;
      locations?: readonly string[];
      output?: string;
    }
  | {
      kind: "approval";
      key: string;
      ts?: string;
      requestId: string;
      toolCallId?: string;
      title: string;
      options: readonly ApprovalOption[];
      resolved: boolean;
      resolvedOptionId?: string | null;
      resolvedOptionName?: string;
    }
  | {
      kind: "turn_end";
      key: string;
      ts?: string;
      stopReason: TurnEndStopReason;
      usage?: { inputTokens?: number; outputTokens?: number };
    }
  | { kind: "status_notice"; key: string; ts?: string; status: SessionStatus; detail: string }
  | { kind: "plan"; key: string; ts?: string; entries: readonly PlanEntry[] }
  | SubagentItem
  | { kind: "error"; key: string; ts?: string; message: string; quota?: AgentQuotaError };

export type StatusBadgeMeta = {
  status: SessionStatus;
  label: string;
  tone: "neutral" | "active" | "warning" | "danger" | "muted";
};

export type SessionViewModel = {
  session: SessionInfo;
  title: string;
  agentId: string;
  agentName: string;
  profileName?: string;
  status: SessionStatus;
  statusBadge: StatusBadgeMeta;
  statusDetail?: string;
  items: readonly TimelineItem[];
  plan: readonly PlanEntry[];
  pendingApprovals: readonly ApprovalItem[];
  canPrompt: boolean;
  canCancel: boolean;
  canResume: boolean;
  canClose: boolean;
};

const STATUS_BADGE_TONE_MAP: Record<SessionStatus, StatusBadgeMeta["tone"]> = {
  starting: "active",
  idle: "neutral",
  running: "active",
  awaiting_approval: "warning",
  error: "danger",
  closed: "muted",
  interrupted: "warning",
};

export function getStatusBadge(
  status: SessionStatus,
  detail?: string,
  strings: StringsCatalog = STRINGS,
): StatusBadgeMeta {
  const labels = strings.settings.historyStatusBadges;
  if (status === "error" && detail === "quota") {
    return { status: "error", label: labels.quota, tone: "danger" };
  }
  return { status, label: labels[status], tone: STATUS_BADGE_TONE_MAP[status] };
}

export function formatHistorySessionTitle(
  title: string,
  strings: StringsCatalog = STRINGS,
): string {
  const trimmed = title.trim();
  if (!trimmed) return strings.settings.historySessionTitleUntitled;
  if (trimmed === "Draft board") return strings.board.empty.draftStatusTitle;
  if (trimmed === "Project coordinator") return strings.settings.historySessionTitleCoordinator;
  return trimmed;
}

export function formatHistoryStatusDetail(
  detail: string,
  strings: StringsCatalog = STRINGS,
): string {
  const trimmed = detail.trim();
  if (!trimmed) return "";
  if (trimmed === "quota") return strings.settings.historyStatusBadges.quota;
  return localizeDraftServerMessage(trimmed);
}

export function getSessionModeControl({ mode, status }: Pick<SessionInfo, "mode" | "status">) {
  const options = mode?.available ?? [];
  const currentId = mode?.currentId ?? "";
  return {
    currentId,
    currentLabel: options.find(option => option.id === currentId)?.name ?? (currentId || "No modes"),
    options,
    disabled: options.length === 0 || ["starting", "interrupted", "closed"].includes(status),
  };
}

export const EFFECTIVE_MODE_AUTONOMY_BY_ID: Readonly<Record<string, "autonomous" | "ask">> = {
  bypassPermissions: "autonomous",
  "agent-full-access": "autonomous",
  "--dangerously-skip-permissions": "autonomous",
  default: "ask",
  "workspace-write": "ask",
  "read-only": "ask",
  plan: "ask",
};

/**
 * Classifies known ACP effective mode IDs into person-facing autonomy categories.
 */
export function classifyEffectiveModeId(modeId: string): "autonomous" | "ask" | null {
  return EFFECTIVE_MODE_AUTONOMY_BY_ID[modeId] ?? null;
}

const EFFECTIVE_MODE_DETAIL_SEGMENT_RE = /Effective agent mode is "(?:[^"\\]|\\.)*"\.?/;

/**
 * Localized text for a status event's coded mode note. Known modes show only their translated
 * autonomy label without the raw adapter ID; unknown modes show the raw id. Unknown codes return
 * null so the caller keeps the server's English `detail`.
 */
export function formatModeNote(
  note: { code: string; mode: string } | undefined,
  strings: StringsCatalog = STRINGS,
): string | null {
  if (!note || note.code !== "effective_mode" || !note.mode.trim()) return null;
  const mode = note.mode.trim();
  const autonomy = classifyEffectiveModeId(mode);
  if (autonomy === "ask") return strings.codedNotices.modeNote(strings.settings.workerAutonomyAskLabel);
  if (autonomy === "autonomous") {
    return strings.codedNotices.modeNote(strings.settings.workerAutonomyAutonomousLabel);
  }
  return strings.codedNotices.modeNote(mode);
}

function localeForStrings(strings: StringsCatalog): UiLocale {
  if (strings === STRINGS_ZH) return "zh";
  if (strings === STRINGS_EN) return "en";
  return getUiLocale();
}

/**
 * Localizes known server status notes (such as `"Context could not be restored."`) and
 * the `"Effective agent mode is …"` segment of a status detail so compound notices keep both parts.
 */
export function formatStatusDetailWithModeNote(
  detail: string,
  note: { code: string; mode: string } | undefined,
  strings: StringsCatalog = STRINGS,
): string {
  const locale = localeForStrings(strings);
  const formatted = formatModeNote(note, strings);
  if (!formatted) {
    return localizeDraftServerMessage(detail, locale);
  }
  const match = EFFECTIVE_MODE_DETAIL_SEGMENT_RE.exec(detail);
  if (match) {
    const before = detail.slice(0, match.index).trim();
    const after = detail.slice(match.index + match[0].length).trim();
    const parts = [
      before ? localizeDraftServerMessage(before, locale) : "",
      formatted,
      after ? localizeDraftServerMessage(after, locale) : "",
    ].filter(Boolean);
    return parts.join(" ");
  }
  const localizedDetail = detail.trim() ? localizeDraftServerMessage(detail, locale) : "";
  return localizedDetail ? `${localizedDetail} ${formatted}` : formatted;
}

export function deriveSessionStatus(
  fallbackStatus: SessionStatus,
  events: readonly AgentEvent[],
): { status: SessionStatus; detail?: string } {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.kind === "status") {
      if (event.detail === undefined) return { status: event.status };
      const sentinel = event.detail === "background" || event.detail === "no_output";
      return {
        status: event.status,
        detail: sentinel ? event.detail : formatStatusDetailWithModeNote(event.detail, event.modeNote),
      };
    }
  }
  return { status: fallbackStatus };
}

export function deriveLatestPlan(events: readonly AgentEvent[]): readonly PlanEntry[] {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.kind === "plan" && !event.subagentId) return event.entries;
  }
  return [];
}

function collectResolvedApprovals(events: readonly AgentEvent[]): ReadonlyMap<string, string | null> {
  const resolved = new Map<string, string | null>();
  for (const event of events) {
    if (event.kind === "approval_resolved") {
      resolved.set(event.requestId, event.optionId);
    }
  }
  return resolved;
}

export function resolveIncompleteToolCallStatus(
  stopReason: TurnEndStopReason,
): "cancelled" | "interrupted" {
  return stopReason === "cancelled" ? "cancelled" : "interrupted";
}

/**
 * Derives terminal display statuses for tool calls that were still `pending` or `in_progress`
 * when their turn ended (`turn_end`), without mutating stored events.
 */
export function finalizeEndedTurnToolCalls(
  items: readonly TimelineItem[],
): readonly TimelineItem[] {
  const result = [...items];
  let openTurnToolIndices: number[] = [];

  for (let i = 0; i < result.length; i += 1) {
    const item = result[i];
    if (!item) continue;
    if (item.kind === "tool_call") {
      if (item.status === "pending" || item.status === "in_progress") {
        openTurnToolIndices.push(i);
      }
    } else if (item.kind === "turn_end") {
      if (openTurnToolIndices.length > 0) {
        const nextStatus = resolveIncompleteToolCallStatus(item.stopReason);
        for (const idx of openTurnToolIndices) {
          const toolCall = result[idx];
          if (toolCall?.kind === "tool_call") {
            result[idx] = { ...toolCall, status: nextStatus };
          }
        }
        openTurnToolIndices = [];
      }
    } else if (item.kind === "user_message") {
      openTurnToolIndices = [];
    }
  }

  return result;
}

export function deriveSessionViewModel(
  session: SessionInfo,
  events: readonly AgentEvent[],
  lookups?: {
    agentNames?: ReadonlyMap<string, string>;
    profileNames?: ReadonlyMap<string, string>;
    eventTimestamps?: readonly (string | undefined)[];
  },
): SessionViewModel {
  const title = session.title.trim() || "Untitled session";
  const agentName = lookups?.agentNames?.get(session.agentId) ?? session.agentId;
  const profileName = lookups?.profileNames?.get(session.profileId);

  const { status, detail: statusDetail } = deriveSessionStatus(session.status, events);
  const statusBadge = getStatusBadge(status, statusDetail);
  const plan = deriveLatestPlan(events);
  const resolvedApprovals = collectResolvedApprovals(events);

  const items: TimelineItem[] = [];
  const subagents = new Map<string, SubagentItem>();
  const pendingApprovals: ApprovalItem[] = [];
  const seenPendingRequestIds = new Set<string>();
  const eventTimestamps = lookups?.eventTimestamps;

  events.forEach((event, index) => {
    const ts = eventTimestamps?.[index];
    const tsField = ts ? { ts } : {};
    let timeline = items;
    if ("subagentId" in event && event.subagentId) {
      let group = subagents.get(event.subagentId);
      if (!group) {
        group = { kind: "subagent", key: `subagent-${event.subagentId}`, ...tsField, items: [] };
        subagents.set(event.subagentId, group);
        items.push(group);
      } else if (!group.ts && ts) {
        group.ts = ts;
      }
      if (event.kind === "subagent") {
        if (event.title !== undefined) group.title = event.title;
        if (event.description !== undefined) group.description = event.description;
        if (event.state !== undefined) {
          group.status = event.state === "idle" ? "Done"
            : event.state === "running" || event.state === "requires_action" ? "Running" : undefined;
        }
        return;
      }
      timeline = group.items;
    }
    switch (event.kind) {
      case "user_message":
        timeline.push({ ...event, key: `u-${index}`, ...tsField });
        break;
      case "agent_message":
        timeline.push({
          kind: "agent_message",
          key: `m-${event.messageId}`,
          ...tsField,
          messageId: event.messageId,
          text: event.text,
          final: event.final,
        });
        break;
      case "agent_thought":
        timeline.push({
          kind: "agent_thought",
          key: `th-${event.messageId}`,
          ...tsField,
          messageId: event.messageId,
          text: event.text,
        });
        break;
      case "tool_call":
        timeline.push({
          kind: "tool_call",
          key: `tc-${event.toolCallId}`,
          ...tsField,
          toolCallId: event.toolCallId,
          title: event.title,
          toolKind: event.toolKind,
          status: event.status,
          locations: event.locations,
          output: event.output,
        });
        break;
      case "approval_request": {
        const isResolved = resolvedApprovals.has(event.requestId);
        const resolvedOptionId = isResolved ? resolvedApprovals.get(event.requestId) : undefined;
        const resolvedOptionName = isResolved
          ? resolvedOptionId === null
            ? "Cancelled"
            : (event.options.find(opt => opt.optionId === resolvedOptionId)?.name ?? resolvedOptionId)
          : undefined;

        timeline.push({
          kind: "approval",
          key: `ap-${event.requestId}-${index}`,
          ...tsField,
          requestId: event.requestId,
          toolCallId: event.toolCallId,
          title: event.title,
          options: event.options,
          resolved: isResolved,
          resolvedOptionId,
          resolvedOptionName,
        });

        if (!isResolved && !seenPendingRequestIds.has(event.requestId)) {
          seenPendingRequestIds.add(event.requestId);
          pendingApprovals.push({
            requestId: event.requestId,
            sessionId: session.id,
            sessionTitle: title,
            agentName,
            toolCallId: event.toolCallId,
            title: event.title,
            options: event.options,
          });
        }
        break;
      }
      case "turn_end":
        timeline.push({
          kind: "turn_end",
          key: `te-${index}`,
          ...tsField,
          stopReason: event.stopReason,
          usage: event.usage,
        });
        break;
      case "status":
        if (event.detail && event.detail !== "background") {
          const detail = event.detail === "no_output"
            ? ["Agent returned nothing — it may need login", ...(event.authDescriptions ?? [])].join("\n")
            : formatStatusDetailWithModeNote(event.detail, event.modeNote);
          timeline.push({
            kind: "status_notice",
            key: `st-${index}`,
            ...tsField,
            status: event.status,
            detail,
          });
        }
        break;
      case "error":
        timeline.push({ kind: "error", key: `err-${index}`, ...tsField, message: event.message, ...(event.quota && { quota: event.quota }) });
        break;
      case "plan":
        if (event.subagentId) timeline.push({ kind: "plan", key: `plan-${index}`, ...tsField, entries: event.entries });
        break;
      case "approval_resolved":
        break;
    }
  });

  return {
    session,
    title,
    agentId: session.agentId,
    agentName,
    profileName,
    status,
    statusBadge,
    statusDetail,
    items: finalizeEndedTurnToolCalls(items),
    plan,
    pendingApprovals,
    canPrompt: status === "idle" || status === "error",
    canCancel: statusDetail !== "background" && statusDetail !== "no_output"
      && (status === "running" || status === "awaiting_approval"),
    canResume: status === "interrupted" || status === "error",
    canClose: status !== "closed",
  };
}

export function deriveProjectSessions(
  state: WorkspaceState,
  projectId: string | null,
  lookups?: {
    agentNames?: ReadonlyMap<string, string>;
    profileNames?: ReadonlyMap<string, string>;
  },
): readonly SessionViewModel[] {
  if (!projectId) return [];
  return state.sessions
    .filter(session => session.projectId === projectId)
    .map(session => deriveSessionViewModel(session, state.timelines.get(session.id) ?? [], lookups));
}

export function deriveApprovalsInbox(
  state: WorkspaceState,
  options?: {
    projectId?: string | null;
    agentNames?: ReadonlyMap<string, string>;
  },
): readonly ApprovalItem[] {
  const sessionById = new Map<string, SessionInfo>();
  for (const session of state.sessions) {
    sessionById.set(session.id, session);
  }

  const inbox: ApprovalItem[] = [];
  const seenKey = new Set<string>();

  for (const [sessionId, events] of state.timelines.entries()) {
    const session = sessionById.get(sessionId);
    if (options?.projectId && session && session.projectId !== options.projectId) {
      continue;
    }
    const resolved = collectResolvedApprovals(events);
    const sessionTitle = session?.title.trim() || sessionId;
    const agentName = session
      ? (options?.agentNames?.get(session.agentId) ?? session.agentId)
      : "Agent";

    for (const event of events) {
      if (event.kind !== "approval_request") continue;
      if (resolved.has(event.requestId)) continue;
      const key = `${sessionId}:${event.requestId}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);

      inbox.push({
        requestId: event.requestId,
        sessionId,
        sessionTitle,
        agentName,
        toolCallId: event.toolCallId,
        title: event.title,
        options: event.options,
      });
    }
  }

  inbox.sort((a, b) => {
    const seqA = state.approvalSeqs.get(`${a.sessionId}:${a.requestId}`) ?? Number.MAX_SAFE_INTEGER;
    const seqB = state.approvalSeqs.get(`${b.sessionId}:${b.requestId}`) ?? Number.MAX_SAFE_INTEGER;
    return seqA - seqB;
  });

  return inbox;
}

export type ManagedM8SessionRole = "coordinator" | "task-worker";

export type HistoryManagedSession = {
  vm: SessionViewModel;
  managedRole: ManagedM8SessionRole;
};

export type HistorySessionPartition = {
  managedSessions: readonly HistoryManagedSession[];
  legacySessions: readonly SessionViewModel[];
};

export type HistoryPartitionOptions = {
  coordinatorSessionId?: string | null;
  workItemSessionIds?: ReadonlySet<string>;
};

export type HistoryEventPresentation = {
  kindCode: string;
  label: string;
};

/**
 * Classifies whether a session belongs to the M8 project coordinator or a Task worker,
 * rather than being a legacy M1–M7 free or orchestration run session.
 */
export function getManagedM8SessionRole(
  session: SessionInfo,
  options?: HistoryPartitionOptions,
): ManagedM8SessionRole | null {
  if (session.role === "coordinator" || session.id === options?.coordinatorSessionId) {
    return "coordinator";
  }
  if (session.role === "task-worker" || options?.workItemSessionIds?.has(session.id)) {
    return "task-worker";
  }
  return null;
}

/**
 * Separates M8 coordinator & Task worker sessions from legacy M1–M7 sessions for Settings → History.
 */
export function partitionHistorySessions(
  sessions: readonly SessionViewModel[],
  options?: HistoryPartitionOptions,
): HistorySessionPartition {
  const managedSessions: HistoryManagedSession[] = [];
  const legacySessions: SessionViewModel[] = [];

  for (const vm of sessions) {
    const managedRole = getManagedM8SessionRole(vm.session, options);
    if (managedRole) {
      managedSessions.push({ vm, managedRole });
    } else {
      legacySessions.push(vm);
    }
  }

  return { managedSessions, legacySessions };
}

function legacyCoordinatorTurnKind(text: string, role: ManagedM8SessionRole | null): CoordinatorTurnKind | undefined {
  if (
    text.startsWith("You are this project's coordinator.") ||
    text.includes("This is your briefing.") ||
    text.startsWith("The live board can have local edits that are absent from the checkout.")
  ) {
    return "briefing";
  }
  if (role !== "coordinator") return;
  if (text.startsWith("Server candidate review for Task #")) return "review_wake";
  if (text.startsWith("Server Task update.")) return "wake";
}

/**
 * Derives a human-readable event label for Settings → History timelines so server-injected
 * coordinator briefings and wakes are never mislabelled as the person's "user message".
 */
export function getHistoryEventPresentation(
  session: SessionInfo,
  item: TimelineItem,
  options?: { managedRole?: ManagedM8SessionRole | null },
): HistoryEventPresentation {
  const role = options?.managedRole ?? getManagedM8SessionRole(session);

  if (item.kind === "user_message") {
    const trimmed = item.text.trimStart();
    switch (item.coordinatorTurnKind ?? legacyCoordinatorTurnKind(trimmed, role)) {
      case "briefing":
        return { kindCode: "system_briefing", label: STRINGS.settings.historyEventSystemBriefing };
      case "review_wake":
        return { kindCode: "review_wake", label: STRINGS.settings.historyEventReviewWake };
      case "wake":
        return { kindCode: "server_wake", label: STRINGS.settings.historyEventServerWake };
    }
    if (role === "task-worker") {
      if (trimmed.startsWith("Coordinator review of candidate ")) {
        return {
          kindCode: "review_rework",
          label: STRINGS.settings.historyEventReviewRework,
        };
      }
      return {
        kindCode: "task_prompt",
        label: STRINGS.settings.historyEventTaskPrompt,
      };
    }
    return {
      kindCode: "user_message",
      label: STRINGS.settings.historyEventUserMessage,
    };
  }

  switch (item.kind) {
    case "agent_message":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventAgentMessage };
    case "agent_thought":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventAgentThought };
    case "tool_call":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventToolCall };
    case "approval":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventApproval };
    case "turn_end":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventTurnEnd };
    case "status_notice":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventStatusNotice };
    case "plan":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventPlan };
    case "subagent":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventSubagent };
    case "error":
      return { kindCode: item.kind, label: STRINGS.settings.historyEventError };
  }
}

export function isHistoryBriefingEvent(presentation: HistoryEventPresentation): boolean {
  return presentation.kindCode === "system_briefing";
}

/** Single-line preview shown on the collapsed briefing summary in Settings → History. */
export function formatHistoryBriefingPreview(text: string, maxLength = 120): string {
  const firstLine = text
    .split(/\r?\n/u)
    .map(line => line.trim())
    .find(line => line.length > 0);
  if (!firstLine) return "";
  const collapsed = firstLine.replace(/\s+/gu, " ");
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

export type ScrollableTimelineElement = {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
};

export function scrollHistoryTimelineToNewest(
  element: ScrollableTimelineElement | null | undefined,
): void {
  if (!element) return;
  element.scrollTop = element.scrollHeight;
}

export function isHistoryTimelineNearNewest(
  element: ScrollableTimelineElement,
  thresholdPx = 48,
): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight < thresholdPx;
}

export function resolveSelectedHistorySessionId<T extends { vm: SessionViewModel }>(
  entries: readonly T[],
  selectedSessionId: string | null,
  initialSessionId?: string | null,
): string | null {
  if (selectedSessionId && entries.some(entry => entry.vm.session.id === selectedSessionId)) {
    return selectedSessionId;
  }
  if (initialSessionId && entries.some(entry => entry.vm.session.id === initialSessionId)) {
    return initialSessionId;
  }
  return entries[0]?.vm.session.id ?? null;
}
