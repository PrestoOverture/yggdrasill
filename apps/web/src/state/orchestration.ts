import {
  presetSchema,
  runSchema,
  type AgentEvent,
  type CreatePresetRequest,
  type Preset,
  type Run,
  type SessionInfo,
} from "@ygg/protocol";
import { foldSessionEvent } from "./events.js";
import type { SessionViewModel } from "./viewModels.js";
import type { WorkspaceState } from "./workspace.js";

/**
 * Defensive extension of SessionInfo until `worktreeId` lands in `@ygg/protocol`.
 */
export type WebSessionInfo = SessionInfo & { worktreeId?: string };

export type PresetRole = Preset["roles"][number];
export type Topology = Preset["topology"];

export type PresetDraft = {
  id?: string;
  name: string;
  topology: Topology;
  roles: readonly PresetRole[];
  rounds?: number;
  maxConcurrentWorkers?: number;
};

export type PresetValidationResult = {
  valid: boolean;
  errors: readonly string[];
};

export type RunOverrides = {
  roles?: readonly PresetRole[];
  rounds?: number;
  maxConcurrentWorkers?: number;
};

/**
 * Defensive run creation payload including optional `overrides` until `@ygg/protocol` adds it.
 */
export type CreateRunPayload = {
  projectId: string;
  presetId: string;
  prompt: string;
  overrides?: RunOverrides;
};

export type DiagramNode = {
  id: string;
  role: PresetRole["role"];
  label: string;
  sublabel?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  highlighted: boolean;
};

export type DiagramEdge = {
  id: string;
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed?: boolean;
};

export type TopologyDiagram = {
  topology: Topology;
  width: number;
  height: number;
  nodes: readonly DiagramNode[];
  edges: readonly DiagramEdge[];
  summary: string;
};

export type RoundtableRound = {
  round: number;
  text: string;
  streaming: boolean;
  stopReason?: string;
};

export type RoundtableParticipantColumn = {
  sessionId: string;
  title: string;
  agentName: string;
  profileName?: string;
  status?: SessionViewModel["status"];
  rounds: readonly RoundtableRound[];
};

export type RoundtableViewModel = {
  participants: readonly RoundtableParticipantColumn[];
  roundCount: number;
  synthesizerSession?: SessionViewModel;
  synthesizerLiveText?: string;
  synthesis?: string;
};

export type LeadWorkersWorker = {
  sessionId: string;
  vm?: SessionViewModel;
  worktreeId?: string;
};

export type LeadWorkersViewModel = {
  lead?: SessionViewModel;
  leadSessionId?: string;
  workers: readonly LeadWorkersWorker[];
};

export type WorktreeActionResult = {
  ok: boolean;
  merged?: boolean;
  discarded?: boolean;
  conflicts: readonly string[];
  message?: string;
  notImplemented?: boolean;
};

export type RunStatusBadgeMeta = {
  status: Run["status"];
  label: string;
  tone: "active" | "neutral" | "danger" | "muted";
};

const RUN_STATUS_BADGE_MAP: Record<Run["status"], RunStatusBadgeMeta> = {
  running: { status: "running", label: "Running", tone: "active" },
  done: { status: "done", label: "Done", tone: "neutral" },
  error: { status: "error", label: "Error", tone: "danger" },
  cancelled: { status: "cancelled", label: "Cancelled", tone: "muted" },
};

export function getRunStatusBadge(status: Run["status"]): RunStatusBadgeMeta {
  return RUN_STATUS_BADGE_MAP[status];
}

export function getTopologyLabel(topology: Topology): string {
  switch (topology) {
    case "solo":
      return "Solo";
    case "lead_workers":
      return "Lead–Workers";
    case "roundtable":
      return "Roundtable";
  }
}

export function getSessionWorktreeId(session: SessionInfo | undefined): string | undefined {
  if (!session) return undefined;
  const candidate = (session as WebSessionInfo).worktreeId;
  return typeof candidate === "string" && candidate.trim().length > 0 ? candidate : undefined;
}

export function isReadOnlyPreset(presetId: string): boolean {
  return presetId.startsWith("builtin:") || presetId.startsWith("default:");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizePresetsResponse(raw: unknown): Preset[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.presets)
      ? raw.presets
      : [];

  const result: Preset[] = [];
  for (const item of list) {
    const parsed = presetSchema.safeParse(item);
    if (parsed.success) result.push(parsed.data);
  }
  return result;
}

export function normalizeRunsResponse(raw: unknown): Run[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.runs)
      ? raw.runs
      : [];

  const result: Run[] = [];
  for (const item of list) {
    const parsed = runSchema.safeParse(item);
    if (parsed.success) result.push(parsed.data);
  }
  return result;
}

export function normalizeWorktreeResult(
  raw: unknown,
  status: number,
  action: "merge" | "discard",
): WorktreeActionResult {
  if (action === "merge" && isRecord(raw) && raw.status === "nothing_to_merge") {
    return {
      ok: false,
      merged: false,
      conflicts: [],
      message: "Nothing to merge",
    };
  }

  if (status === 501 || status === 404) {
    return {
      ok: false,
      conflicts: [],
      notImplemented: true,
      message: "Run engine not available yet",
    };
  }

  let conflicts: string[] = [];
  let message: string | undefined;
  let merged: boolean | undefined;
  let discarded: boolean | undefined;

  if (isRecord(raw)) {
    const rawConflicts = Array.isArray(raw.conflicts)
      ? raw.conflicts
      : Array.isArray(raw.conflictFiles)
        ? raw.conflictFiles
        : Array.isArray(raw.files)
          ? raw.files
          : [];
    conflicts = rawConflicts.filter((item): item is string => typeof item === "string");

    if (typeof raw.error === "string") message = raw.error;
    else if (typeof raw.message === "string") message = raw.message;

    if (typeof raw.merged === "boolean") merged = raw.merged;
    if (typeof raw.discarded === "boolean") discarded = raw.discarded;
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      merged: false,
      conflicts,
      message: message ?? "Merge conflict detected",
    };
  }

  if (status >= 200 && status < 300) {
    return {
      ok: true,
      ...(action === "merge" ? { merged: merged ?? true } : { discarded: discarded ?? true }),
      conflicts: [],
      ...(message ? { message } : {}),
    };
  }

  return {
    ok: false,
    conflicts: [],
    message: message ?? `Worktree ${action} failed (${status})`,
  };
}

export function validatePreset(preset: PresetDraft): PresetValidationResult {
  const errors: string[] = [];

  if (!preset.name.trim()) {
    errors.push("Preset name is required.");
  }

  if (preset.roles.some(role => !role.profileId.trim())) {
    errors.push("Every role must have a profile selected.");
  }

  const leads = preset.roles.filter(r => r.role === "lead");
  const workers = preset.roles.filter(r => r.role === "worker");
  const participants = preset.roles.filter(r => r.role === "participant");
  const synthesizers = preset.roles.filter(r => r.role === "synthesizer");

  switch (preset.topology) {
    case "solo": {
      if (participants.length < 1) {
        errors.push("Solo presets require at least 1 participant.");
      }
      if (leads.length > 0 || workers.length > 0 || synthesizers.length > 0) {
        errors.push("Solo presets can only contain participant roles.");
      }
      break;
    }

    case "lead_workers": {
      if (leads.length !== 1) {
        errors.push("Lead–workers presets require exactly 1 lead.");
      }
      if (workers.length < 1) {
        errors.push("Lead–workers presets require at least 1 worker.");
      }
      if (participants.length > 0 || synthesizers.length > 0) {
        errors.push("Lead–workers presets can only contain lead and worker roles.");
      }
      if (preset.maxConcurrentWorkers !== undefined) {
        if (
          !Number.isInteger(preset.maxConcurrentWorkers) ||
          preset.maxConcurrentWorkers < 1
        ) {
          errors.push("Max concurrent workers must be a whole number of at least 1.");
        }
      }
      break;
    }

    case "roundtable": {
      if (participants.length < 2) {
        errors.push("Roundtable presets require at least 2 participants.");
      }
      if (synthesizers.length !== 1) {
        errors.push("Roundtable presets require exactly 1 synthesizer.");
      }
      if (leads.length > 0 || workers.length > 0) {
        errors.push("Roundtable presets can only contain participant and synthesizer roles.");
      }
      if (
        preset.rounds === undefined ||
        !Number.isInteger(preset.rounds) ||
        preset.rounds < 1 ||
        preset.rounds > 5
      ) {
        errors.push("Roundtable presets require rounds between 1 and 5.");
      }
      break;
    }
  }

  return { valid: errors.length === 0, errors };
}

export function createDefaultPresetDraft(
  topology: Topology,
  defaultProfileId: string,
): PresetDraft {
  switch (topology) {
    case "solo":
      return {
        name: "",
        topology: "solo",
        roles: [
          {
            role: "participant",
            profileId: defaultProfileId,
            access: "rw",
            isolation: "none",
          },
        ],
      };
    case "lead_workers":
      return {
        name: "",
        topology: "lead_workers",
        roles: [
          {
            role: "lead",
            profileId: defaultProfileId,
            access: "rw",
            isolation: "none",
          },
          {
            role: "worker",
            profileId: defaultProfileId,
            access: "rw",
            isolation: "worktree",
          },
        ],
        maxConcurrentWorkers: 2,
      };
    case "roundtable":
      return {
        name: "",
        topology: "roundtable",
        roles: [
          {
            role: "participant",
            profileId: defaultProfileId,
            access: "ro",
            isolation: "snapshot",
          },
          {
            role: "participant",
            profileId: defaultProfileId,
            access: "ro",
            isolation: "snapshot",
          },
          {
            role: "synthesizer",
            profileId: defaultProfileId,
            access: "ro",
            isolation: "none",
          },
        ],
        rounds: 2,
      };
  }
}

export function presetToDraft(preset: Preset): PresetDraft {
  return {
    id: preset.id,
    name: preset.name,
    topology: preset.topology,
    roles: preset.roles.map(role => ({ ...role })),
    ...(preset.rounds !== undefined ? { rounds: preset.rounds } : {}),
    ...(preset.maxConcurrentWorkers !== undefined
      ? { maxConcurrentWorkers: preset.maxConcurrentWorkers }
      : {}),
  };
}

export function buildCreatePresetPayload(draft: PresetDraft): CreatePresetRequest {
  const base: CreatePresetRequest = {
    name: draft.name.trim(),
    topology: draft.topology,
    roles: draft.roles.map(role => ({ ...role })),
  };
  if (draft.topology === "roundtable" && draft.rounds !== undefined) {
    base.rounds = draft.rounds;
  }
  if (draft.topology === "lead_workers" && draft.maxConcurrentWorkers !== undefined) {
    base.maxConcurrentWorkers = draft.maxConcurrentWorkers;
  }
  return base;
}

export function buildRunOverrides(
  preset: Preset,
  options: {
    roleProfileIds: readonly string[];
    rounds?: number;
    maxConcurrentWorkers?: number;
  },
): RunOverrides | undefined {
  const overrides: RunOverrides = {};

  const rolesChanged = preset.roles.some(
    (role, index) =>
      options.roleProfileIds[index] !== undefined &&
      options.roleProfileIds[index] !== role.profileId,
  );
  if (rolesChanged) {
    overrides.roles = preset.roles.map((role, index) => ({
      ...role,
      profileId: options.roleProfileIds[index] ?? role.profileId,
    }));
  }

  if (
    preset.topology === "roundtable" &&
    options.rounds !== undefined &&
    options.rounds !== preset.rounds
  ) {
    overrides.rounds = options.rounds;
  }

  if (
    preset.topology === "lead_workers" &&
    options.maxConcurrentWorkers !== undefined &&
    options.maxConcurrentWorkers !== preset.maxConcurrentWorkers
  ) {
    overrides.maxConcurrentWorkers = options.maxConcurrentWorkers;
  }

  return Object.keys(overrides).length > 0 ? overrides : undefined;
}

function resolveProfileLabel(
  profileId: string,
  profileNames?: ReadonlyMap<string, string>,
): string {
  const name = profileNames?.get(profileId) ?? profileId;
  return name.length > 18 ? `${name.slice(0, 17)}…` : name;
}

function roleDisplayLabel(role: PresetRole["role"], indexInGroup: number, groupCount: number): string {
  const base =
    role === "lead"
      ? "Lead"
      : role === "worker"
        ? "Worker"
        : role === "synthesizer"
          ? "Synthesizer"
          : "Participant";
  return groupCount > 1 ? `${base} ${indexInGroup + 1}` : base;
}

export function buildTopologyDiagram(
  preset: {
    topology: Topology;
    roles: readonly PresetRole[];
    rounds?: number;
    maxConcurrentWorkers?: number;
  },
  lookups?: { profileNames?: ReadonlyMap<string, string> },
): TopologyDiagram {
  const profileNames = lookups?.profileNames;

  if (preset.topology === "solo") {
    const participants = preset.roles;
    const count = Math.max(participants.length, 1);
    const nodeWidth = 104;
    const nodeHeight = 42;
    const gap = 16;
    const padX = 20;
    const width = Math.max(320, padX * 2 + count * nodeWidth + (count - 1) * gap);
    const height = 96;
    const totalRowWidth = count * nodeWidth + (count - 1) * gap;
    const startX = (width - totalRowWidth) / 2 + nodeWidth / 2;
    const centerY = height / 2;

    const nodes: DiagramNode[] = participants.map((role, idx) => ({
      id: `solo-${idx}`,
      role: role.role,
      label: roleDisplayLabel(role.role, idx, participants.length),
      sublabel: resolveProfileLabel(role.profileId, profileNames),
      x: Math.round(startX + idx * (nodeWidth + gap)),
      y: Math.round(centerY),
      width: nodeWidth,
      height: nodeHeight,
      highlighted: false,
    }));

    return {
      topology: "solo",
      width,
      height,
      nodes,
      edges: [],
      summary: `${participants.length} independent session${participants.length === 1 ? "" : "s"} side by side`,
    };
  }

  if (preset.topology === "lead_workers") {
    const leads = preset.roles.filter(r => r.role === "lead");
    const workers = preset.roles.filter(r => r.role === "worker");
    const workerCount = Math.max(workers.length, 1);
    const nodeWidth = 102;
    const nodeHeight = 40;
    const gap = 14;
    const padX = 20;
    const width = Math.max(340, padX * 2 + workerCount * nodeWidth + (workerCount - 1) * gap);
    const height = 164;
    const leadY = 38;
    const workerY = 124;

    const nodes: DiagramNode[] = [];
    const edges: DiagramEdge[] = [];

    const lead = leads[0];
    if (lead) {
      nodes.push({
        id: "lead-0",
        role: "lead",
        label: "Lead",
        sublabel: resolveProfileLabel(lead.profileId, profileNames),
        x: Math.round(width / 2),
        y: leadY,
        width: nodeWidth + 12,
        height: nodeHeight,
        highlighted: true,
      });
    }

    const totalWorkersWidth = workers.length * nodeWidth + Math.max(0, workers.length - 1) * gap;
    const startX = (width - totalWorkersWidth) / 2 + nodeWidth / 2;

    workers.forEach((worker, idx) => {
      const wx = Math.round(startX + idx * (nodeWidth + gap));
      const workerId = `worker-${idx}`;
      nodes.push({
        id: workerId,
        role: "worker",
        label: roleDisplayLabel("worker", idx, workers.length),
        sublabel: resolveProfileLabel(worker.profileId, profileNames),
        x: wx,
        y: workerY,
        width: nodeWidth,
        height: nodeHeight,
        highlighted: false,
      });

      if (lead) {
        edges.push({
          id: `edge-lead-0-${workerId}`,
          from: "lead-0",
          to: workerId,
          x1: Math.round(width / 2),
          y1: leadY + nodeHeight / 2,
          x2: wx,
          y2: workerY - nodeHeight / 2,
        });
      }
    });

    const capText =
      preset.maxConcurrentWorkers !== undefined
        ? ` · max ${preset.maxConcurrentWorkers} concurrent`
        : "";
    return {
      topology: "lead_workers",
      width,
      height,
      nodes,
      edges,
      summary: `1 lead delegating to ${workers.length} worker${workers.length === 1 ? "" : "s"}${capText}`,
    };
  }

  // roundtable: participants arranged around a circle with a highlighted synthesizer
  const participants = preset.roles.filter(r => r.role === "participant");
  const synthesizer = preset.roles.find(r => r.role === "synthesizer");

  const width = 380;
  const height = 228;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 128;
  const ry = 80;
  const nodeWidth = 98;
  const nodeHeight = 36;

  const nodes: DiagramNode[] = [];
  const edges: DiagramEdge[] = [];

  const participantNodes: DiagramNode[] = participants.map((role, idx) => {
    const angle = (2 * Math.PI * idx) / Math.max(participants.length, 1) - Math.PI / 2;
    const x = Math.round(cx + rx * Math.cos(angle));
    const y = Math.round(cy + ry * Math.sin(angle));
    return {
      id: `participant-${idx}`,
      role: "participant",
      label: roleDisplayLabel("participant", idx, participants.length),
      sublabel: resolveProfileLabel(role.profileId, profileNames),
      x,
      y,
      width: nodeWidth,
      height: nodeHeight,
      highlighted: false,
    };
  });

  nodes.push(...participantNodes);

  if (participantNodes.length >= 2) {
    for (let i = 0; i < participantNodes.length; i += 1) {
      const a = participantNodes[i];
      const b = participantNodes[(i + 1) % participantNodes.length];
      if (!a || !b) continue;
      // Avoid duplicate undirected ring edge when exactly 2 participants
      if (participantNodes.length === 2 && i === 1) continue;
      edges.push({
        id: `ring-${a.id}-${b.id}`,
        from: a.id,
        to: b.id,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        dashed: true,
      });
    }
  }

  if (synthesizer) {
    const synthNode: DiagramNode = {
      id: "synthesizer-0",
      role: "synthesizer",
      label: "Synthesizer",
      sublabel: resolveProfileLabel(synthesizer.profileId, profileNames),
      x: Math.round(cx),
      y: Math.round(cy),
      width: nodeWidth + 8,
      height: nodeHeight,
      highlighted: true,
    };
    nodes.push(synthNode);

    for (const participant of participantNodes) {
      edges.push({
        id: `synth-${participant.id}`,
        from: participant.id,
        to: synthNode.id,
        x1: participant.x,
        y1: participant.y,
        x2: synthNode.x,
        y2: synthNode.y,
      });
    }
  }

  const roundsLabel = preset.rounds !== undefined ? ` · ${preset.rounds} round${preset.rounds === 1 ? "" : "s"}` : "";
  return {
    topology: "roundtable",
    width,
    height,
    nodes,
    edges,
    summary: `${participants.length} participants${synthesizer ? " + synthesizer" : ""}${roundsLabel}`,
  };
}

/**
 * Extracts a participant's answers grouped by turn into rounds (one turn per round).
 * Accepts either already-folded timelines or raw event lists.
 */
export function extractSessionRounds(events: readonly AgentEvent[]): readonly RoundtableRound[] {
  const folded = events.reduce<readonly AgentEvent[]>(
    (acc, event) => foldSessionEvent(acc, event),
    [],
  );

  const rounds: RoundtableRound[] = [];
  let currentMessages: { text: string; final: boolean }[] = [];
  let turnOpen = false;

  function flushTurn(streaming: boolean, stopReason?: string) {
    const text = currentMessages
      .map(msg => msg.text)
      .filter(part => part.length > 0)
      .join("\n\n");
    rounds.push({
      round: rounds.length + 1,
      text,
      streaming,
      ...(stopReason !== undefined ? { stopReason } : {}),
    });
    currentMessages = [];
    turnOpen = false;
  }

  for (const event of folded) {
    switch (event.kind) {
      case "user_message":
        if (currentMessages.length > 0) {
          flushTurn(false);
        }
        turnOpen = true;
        break;

      case "agent_message":
        if (event.subagentId) break;
        currentMessages.push({ text: event.text, final: event.final });
        turnOpen = true;
        break;

      case "turn_end":
        if (currentMessages.length > 0 || turnOpen) {
          flushTurn(false, event.stopReason);
        }
        break;

      default:
        break;
    }
  }

  if (currentMessages.length > 0) {
    const isStreaming = currentMessages.some(msg => !msg.final);
    flushTurn(isStreaming);
  }

  return rounds;
}

export function deriveRoundtableViewModel(
  run: Run,
  sessionsById: ReadonlyMap<string, SessionViewModel>,
  timelines: ReadonlyMap<string, readonly AgentEvent[]>,
  preset?: Preset,
): RoundtableViewModel {
  const participants: RoundtableParticipantColumn[] = [];
  let synthesizerSession: SessionViewModel | undefined;

  for (const sessionId of run.sessionIds) {
    const vm = sessionsById.get(sessionId);
    const events = timelines.get(sessionId) ?? [];

    if (vm?.session.role === "synthesizer") {
      synthesizerSession = vm;
      continue;
    }

    const rounds = extractSessionRounds(events);
    participants.push({
      sessionId,
      title: vm?.title ?? sessionId,
      agentName: vm?.agentName ?? vm?.session.agentId ?? "Participant",
      profileName: vm?.profileName,
      status: vm?.status,
      rounds,
    });
  }

  const maxObservedRounds = participants.reduce(
    (max, col) => Math.max(max, col.rounds.length),
    0,
  );
  const expectedRounds = preset?.topology === "roundtable" ? (preset.rounds ?? 0) : 0;
  const roundCount = Math.max(expectedRounds, maxObservedRounds);

  let synthesizerLiveText: string | undefined;
  if (synthesizerSession) {
    const synthRounds = extractSessionRounds(timelines.get(synthesizerSession.session.id) ?? []);
    const lastRound = synthRounds[synthRounds.length - 1];
    if (lastRound?.text) {
      synthesizerLiveText = lastRound.text;
    }
  }

  return {
    participants,
    roundCount,
    ...(synthesizerSession ? { synthesizerSession } : {}),
    ...(synthesizerLiveText ? { synthesizerLiveText } : {}),
    ...(run.result !== undefined ? { synthesis: run.result } : {}),
  };
}

export function deriveLeadWorkersViewModel(
  run: Run,
  sessionsById: ReadonlyMap<string, SessionViewModel>,
): LeadWorkersViewModel {
  let leadSessionId: string | undefined;
  const workerIds: string[] = [];

  for (const sessionId of run.sessionIds) {
    const vm = sessionsById.get(sessionId);
    const role = vm?.session.role;
    if (role === "lead" && !leadSessionId) {
      leadSessionId = sessionId;
    } else if (role === "worker") {
      workerIds.push(sessionId);
    }
  }

  // Fallback if sessions don't carry explicit roles yet: first is lead, rest are workers.
  if (!leadSessionId && workerIds.length === 0 && run.sessionIds.length > 0) {
    leadSessionId = run.sessionIds[0];
    for (let i = 1; i < run.sessionIds.length; i += 1) {
      const id = run.sessionIds[i];
      if (id) workerIds.push(id);
    }
  } else {
    for (const sessionId of run.sessionIds) {
      if (sessionId !== leadSessionId && !workerIds.includes(sessionId)) {
        workerIds.push(sessionId);
      }
    }
  }

  const lead = leadSessionId ? sessionsById.get(leadSessionId) : undefined;
  const workers: LeadWorkersWorker[] = workerIds.map(sessionId => {
    const vm = sessionsById.get(sessionId);
    const worktreeId = getSessionWorktreeId(vm?.session);
    return {
      sessionId,
      ...(vm ? { vm } : {}),
      ...(worktreeId ? { worktreeId } : {}),
    };
  });

  return {
    ...(lead ? { lead } : {}),
    ...(leadSessionId ? { leadSessionId } : {}),
    workers,
  };
}

export function deriveProjectRuns(
  state: WorkspaceState,
  projectId: string | null,
): readonly Run[] {
  if (!projectId) return [];
  return [...state.runs]
    .filter(run => run.projectId === projectId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
