import type {
  AgentChoice,
  Profile,
  ProfileCheckResult,
  PublicProfile,
} from "@ygg/protocol";
import type { StringsCatalog } from "../i18n/strings.js";
import { STRINGS } from "../i18n/strings.js";
import {
  formatProfileShortName,
  resolveModelDisplayName,
  type ModelNameCache,
} from "./agent-settings.js";
import type { AgentCatalogEntry } from "./catalog.js";

export type TaskWorkerKind =
  | "claude"
  | "codex"
  | "qwen"
  | "kimi"
  | "opencode"
  | "cursor"
  | "other"
  | "unknown";

export type TaskWorkerMarkViewModel = {
  kind: TaskWorkerKind;
  agentId: string | null;
  monogram: string | null;
  workerName: string;
  modelName: string | null;
  modelId: string | null;
  label: string;
  tooltip: string;
  resolved: boolean;
};

const KNOWN_WORKER_KINDS = new Map<string, { kind: TaskWorkerKind; monogram: string }>([
  ["claude", { kind: "claude", monogram: "Cl" }],
  ["codex", { kind: "codex", monogram: "Cx" }],
  ["qwen", { kind: "qwen", monogram: "Qw" }],
  ["kimi", { kind: "kimi", monogram: "Km" }],
  ["opencode", { kind: "opencode", monogram: "Oc" }],
  ["cursor", { kind: "cursor", monogram: "Cu" }],
]);

function deriveFallbackMonogram(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, " ").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]![0]!.toUpperCase()}${words[1]![0]!.toLowerCase()}`;
  }
  const single = words[0] ?? "";
  if (single.length >= 2) {
    return `${single[0]!.toUpperCase()}${single[1]!.toLowerCase()}`;
  }
  if (single.length === 1) {
    return single[0]!.toUpperCase();
  }
  return "Ag";
}

/**
 * Resolves a Task's `{ profileId, model? }` worker choice against loaded profiles,
 * agent catalog, and model display names. Falls back to a neutral worker mark when
 * the profile/agent cannot be resolved.
 */
export function resolveTaskWorkerMark(params: {
  choice?: Pick<AgentChoice, "profileId" | "model"> | null;
  profiles?: readonly (Profile | PublicProfile)[];
  agents?: readonly Pick<AgentCatalogEntry, "id" | "name">[];
  checksByProfileId?: ReadonlyMap<string, ProfileCheckResult>;
  cachedModelNames?: ModelNameCache | null;
  strings?: StringsCatalog;
}): TaskWorkerMarkViewModel {
  const {
    choice,
    profiles = [],
    agents = [],
    checksByProfileId,
    cachedModelNames,
    strings = STRINGS,
  } = params;

  const profileId = choice?.profileId?.trim() || "";
  const profile = profileId ? profiles.find(item => item.id === profileId) : undefined;

  let resolvedAgentId: string | null = null;
  let agent: Pick<AgentCatalogEntry, "id" | "name"> | undefined;
  let workerName = strings.legibility.unknownWorker;
  let resolved = false;

  if (profile) {
    resolvedAgentId = profile.agentId;
    agent = agents.find(item => item.id === profile.agentId);
    workerName = formatProfileShortName(profile, agent);
    resolved = true;
  } else if (profileId.startsWith("default:")) {
    const candidateAgentId = profileId.slice("default:".length).trim();
    const matchedAgent = candidateAgentId
      ? agents.find(item => item.id === candidateAgentId)
      : undefined;
    if (matchedAgent) {
      resolvedAgentId = matchedAgent.id;
      agent = matchedAgent;
      workerName = matchedAgent.name;
      resolved = true;
    }
  }

  const rawModel = (choice?.model ?? profile?.model)?.trim() || null;
  const check = profileId ? checksByProfileId?.get(profileId) : undefined;
  const cachedForProfile = profileId ? cachedModelNames?.[profileId] : undefined;
  const modelDisplay = resolveModelDisplayName(rawModel, check, cachedForProfile);
  const modelName = modelDisplay?.name ?? null;
  const modelId = modelDisplay?.id ?? null;

  let kind: TaskWorkerKind = "unknown";
  let monogram: string | null = null;

  if (resolved && resolvedAgentId) {
    const normalizedId = resolvedAgentId.trim().toLowerCase();
    const known = KNOWN_WORKER_KINDS.get(normalizedId);
    if (known) {
      kind = known.kind;
      monogram = known.monogram;
    } else {
      kind = "other";
      monogram = deriveFallbackMonogram(agent?.name ?? workerName ?? normalizedId);
    }
  }

  const label = modelName ? `${workerName} · ${modelName}` : workerName;
  const tooltip = resolved ? strings.legibility.workerTooltip(label) : label;

  return {
    kind,
    agentId: resolvedAgentId,
    monogram,
    workerName,
    modelName,
    modelId,
    label,
    tooltip,
    resolved,
  };
}
