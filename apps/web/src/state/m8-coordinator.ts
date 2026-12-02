import type { Profile, PublicProfile } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { deriveProfileChoices, type AgentCatalogEntry, type ProfileChoice } from "./catalog.js";

export type CoordinatorAgentInfo = AgentCatalogEntry & {
  mcpSupported?: boolean;
};

export type CoordinatorProfileChoice = ProfileChoice & {
  compatible: boolean;
  incompatibleReason?: string;
};

/**
 * Derives coordinator profile choices from profiles + agent registry,
 * disabling profiles whose backing agent is unavailable or lacks MCP support.
 */
export function deriveCoordinatorProfileChoices(
  profiles: readonly (Profile | PublicProfile)[],
  agents: readonly CoordinatorAgentInfo[],
): readonly CoordinatorProfileChoice[] {
  const baseChoices = deriveProfileChoices(profiles, agents);
  const agentById = new Map(agents.map(agent => [agent.id, agent]));

  return baseChoices.map(choice => {
    const agent = agentById.get(choice.profile.agentId);
    if (!choice.available) {
      return {
        ...choice,
        compatible: false,
        incompatibleReason: choice.unavailableReason ?? STRINGS.coordinator.unavailableAgent,
      };
    }
    if (agent && agent.mcpSupported === false) {
      return {
        ...choice,
        compatible: false,
        incompatibleReason: STRINGS.coordinator.incompatibleMcp,
      };
    }
    return {
      ...choice,
      compatible: true,
    };
  });
}
