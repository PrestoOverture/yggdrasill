import {
  agentAvailabilitySchema,
  agentDefSchema,
  profileSchema,
  publicProfileSchema,
  type AgentAvailability,
  type AgentDef,
  type Profile,
  type PublicProfile,
} from "@ygg/protocol";

export type AgentCatalogEntry = {
  id: string;
  name: string;
  command?: string;
  docsUrl?: string;
  notes?: string;
  modelEnv?: string;
  modelArg?: string;
  available: boolean;
  resolvedCommand?: string;
  version?: string;
  reason?: string;
  mcpSupported?: boolean;
  autonomousWorkerEligible?: boolean;
};

export type ProfileChoice = {
  profile: Profile | PublicProfile;
  agentName: string;
  available: boolean;
  unavailableReason?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type AgentExtraFields = Pick<
  AgentCatalogEntry,
  "modelEnv" | "modelArg" | "mcpSupported" | "autonomousWorkerEligible"
>;

function pickStringField(...sources: Array<Record<string, unknown> | undefined>): {
  modelEnv?: string;
  modelArg?: string;
} {
  let modelEnv: string | undefined;
  let modelArg: string | undefined;
  for (const src of sources) {
    if (!src) continue;
    if (modelEnv === undefined && typeof src.modelEnv === "string") modelEnv = src.modelEnv;
    if (modelArg === undefined && typeof src.modelArg === "string") modelArg = src.modelArg;
  }
  return {
    ...(modelEnv !== undefined ? { modelEnv } : {}),
    ...(modelArg !== undefined ? { modelArg } : {}),
  };
}

function pickBooleanExtras(...sources: Array<Record<string, unknown> | undefined>): {
  mcpSupported?: boolean;
  autonomousWorkerEligible?: boolean;
} {
  let mcpSupported: boolean | undefined;
  let autonomousWorkerEligible: boolean | undefined;
  for (const src of sources) {
    if (!src) continue;
    if (mcpSupported === undefined && typeof src.mcpSupported === "boolean") {
      mcpSupported = src.mcpSupported;
    }
    if (
      autonomousWorkerEligible === undefined &&
      typeof src.autonomousWorkerEligible === "boolean"
    ) {
      autonomousWorkerEligible = src.autonomousWorkerEligible;
    }
  }
  return {
    ...(mcpSupported !== undefined ? { mcpSupported } : {}),
    ...(autonomousWorkerEligible !== undefined ? { autonomousWorkerEligible } : {}),
  };
}

function mergeDefAndAvailability(
  def: Partial<AgentDef> & { id: string },
  availability?: Partial<AgentAvailability>,
  extras?: AgentExtraFields,
): AgentCatalogEntry {
  const modelEnv = extras?.modelEnv ?? def.modelEnv;
  const modelArg = extras?.modelArg ?? def.modelArg;
  return {
    id: def.id,
    name: def.name ?? def.id,
    command: def.command,
    docsUrl: def.docsUrl,
    notes: def.notes,
    ...(modelEnv !== undefined ? { modelEnv } : {}),
    ...(modelArg !== undefined ? { modelArg } : {}),
    available: availability?.available ?? false,
    resolvedCommand: availability?.resolvedCommand,
    version: availability?.version,
    reason: availability?.reason,
    ...(extras?.mcpSupported !== undefined ? { mcpSupported: extras.mcpSupported } : {}),
    ...(extras?.autonomousWorkerEligible !== undefined
      ? { autonomousWorkerEligible: extras.autonomousWorkerEligible }
      : {}),
  };
}

/**
 * Normalizes GET /api/agents payloads across the plausible wire formats:
 * - Array of flat merged objects: `{ ...AgentDef, ...AgentAvailability }[]`
 * - Array of paired objects: `{ agent|def: AgentDef, availability: AgentAvailability }[]`
 * - Envelope object: `{ agents|registry: AgentDef[], availability: AgentAvailability[] }`
 */
export function normalizeAgentsResponse(raw: unknown): AgentCatalogEntry[] {
  if (Array.isArray(raw)) {
    const entries: AgentCatalogEntry[] = [];
    for (const item of raw) {
      if (!isRecord(item)) continue;

      const nestedDef = isRecord(item.agent)
        ? item.agent
        : isRecord(item.def)
          ? item.def
          : undefined;
      const nestedAvail = isRecord(item.availability) ? item.availability : undefined;

      if (nestedDef) {
        const parsedDef = agentDefSchema.safeParse(nestedDef);
        const parsedAvail = nestedAvail ? agentAvailabilitySchema.safeParse(nestedAvail) : undefined;
        if (parsedDef.success) {
          entries.push(
            mergeDefAndAvailability(
              parsedDef.data,
              parsedAvail?.success ? parsedAvail.data : undefined,
              {
                ...pickStringField(nestedDef, item),
                ...pickBooleanExtras(nestedAvail, item, nestedDef),
              },
            ),
          );
          continue;
        }
      }

      const id = typeof item.id === "string" ? item.id : undefined;
      if (!id) continue;
      const name = typeof item.name === "string" ? item.name : id;
      const available = typeof item.available === "boolean"
        ? item.available
        : nestedAvail && typeof nestedAvail.available === "boolean"
          ? nestedAvail.available
          : false;
      const reason = typeof item.reason === "string"
        ? item.reason
        : nestedAvail && typeof nestedAvail.reason === "string"
          ? nestedAvail.reason
          : undefined;
      const resolvedCommand = typeof item.resolvedCommand === "string"
        ? item.resolvedCommand
        : nestedAvail && typeof nestedAvail.resolvedCommand === "string"
          ? nestedAvail.resolvedCommand
          : undefined;
      const version = typeof item.version === "string"
        ? item.version
        : nestedAvail && typeof nestedAvail.version === "string"
          ? nestedAvail.version
          : undefined;

      entries.push({
        id,
        name,
        command: typeof item.command === "string" ? item.command : undefined,
        docsUrl: typeof item.docsUrl === "string" ? item.docsUrl : undefined,
        notes: typeof item.notes === "string" ? item.notes : undefined,
        ...pickStringField(item, nestedDef),
        available,
        resolvedCommand,
        version,
        reason,
        ...pickBooleanExtras(item, nestedAvail, nestedDef),
      });
    }
    return entries;
  }

  if (isRecord(raw)) {
    const defsRaw = Array.isArray(raw.agents)
      ? raw.agents
      : Array.isArray(raw.registry)
        ? raw.registry
        : [];
    const availRaw = Array.isArray(raw.availability) ? raw.availability : [];
    const availById = new Map<string, AgentAvailability>();
    const rawAvailById = new Map<string, Record<string, unknown>>();
    for (const entry of availRaw) {
      if (isRecord(entry) && typeof entry.id === "string") {
        rawAvailById.set(entry.id, entry);
      }
      const parsed = agentAvailabilitySchema.safeParse(entry);
      if (parsed.success) availById.set(parsed.data.id, parsed.data);
    }

    const entries: AgentCatalogEntry[] = [];
    for (const def of defsRaw) {
      const parsedDef = agentDefSchema.safeParse(def);
      if (parsedDef.success) {
        const rawDef = isRecord(def) ? def : undefined;
        const rawAvail = rawAvailById.get(parsedDef.data.id);
        entries.push(
          mergeDefAndAvailability(parsedDef.data, availById.get(parsedDef.data.id), {
            ...pickStringField(rawDef),
            ...pickBooleanExtras(rawAvail, rawDef),
          }),
        );
      } else if (isRecord(def) && typeof def.id === "string") {
        const inlineAvail = typeof def.available === "boolean"
          ? {
              id: def.id,
              available: def.available,
              reason: typeof def.reason === "string" ? def.reason : undefined,
            }
          : availById.get(def.id);
        const rawAvail = rawAvailById.get(def.id);
        entries.push(
          mergeDefAndAvailability(
            { id: def.id, name: typeof def.name === "string" ? def.name : def.id },
            inlineAvail,
            {
              ...pickStringField(def),
              ...pickBooleanExtras(def, rawAvail),
            },
          ),
        );
      }
    }
    return entries;
  }

  return [];
}

export function normalizeProfilesResponse(raw: unknown): (Profile | PublicProfile)[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.profiles)
      ? raw.profiles
      : [];

  const result: (Profile | PublicProfile)[] = [];
  for (const item of list) {
    const pub = publicProfileSchema.safeParse(item);
    if (pub.success) {
      result.push(pub.data);
      continue;
    }
    const base = profileSchema.safeParse(item);
    if (base.success) {
      result.push(base.data);
    }
  }
  return result;
}

export function deriveProfileChoices(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly AgentCatalogEntry[],
): readonly ProfileChoice[] {
  const agentById = new Map(agents.map(agent => [agent.id, agent]));
  const hasRegistry = agents.length > 0;

  return profiles.map(profile => {
    const agent = agentById.get(profile.agentId);
    if (agent) {
      return {
        profile,
        agentName: agent.name,
        available: agent.available,
        unavailableReason: agent.available
          ? undefined
          : (agent.reason ?? "Agent is unavailable"),
      };
    }
    if (hasRegistry) {
      return {
        profile,
        agentName: profile.agentId,
        available: false,
        unavailableReason: "Agent is not installed or registered",
      };
    }
    return {
      profile,
      agentName: profile.agentId,
      available: true,
    };
  });
}

export function deriveUnavailableAgentsWithoutProfile(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly AgentCatalogEntry[],
): readonly AgentCatalogEntry[] {
  const profiledAgentIds = new Set(profiles.map(p => p.agentId));
  return agents.filter(agent => !agent.available && !profiledAgentIds.has(agent.id));
}
