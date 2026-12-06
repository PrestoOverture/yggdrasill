import type { AgentQuotaError, Profile, PublicProfile } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { deriveProfileChoices, type AgentCatalogEntry, type ProfileChoice } from "./catalog.js";

/**
 * Resolve localized guidance for an AgentQuotaError from its structured code,
 * falling back to the legacy server hint when code is absent.
 */
export function formatQuotaHint(quota: Pick<AgentQuotaError, "hint" | "code">): string {
  if (quota.code === "choose_another_model") {
    return STRINGS.coordinator.quotaHints.choose_another_model;
  }
  return quota.hint;
}

export type CoordinatorAgentInfo = AgentCatalogEntry & {
  mcpSupported?: boolean;
};

export type CoordinatorProfileChoice = ProfileChoice & {
  compatible: boolean;
  incompatibleReason?: string;
};

export type SelectCoordinatorOutcome = "updated" | "confirmation_required" | "noop";

/**
 * Returns the success notice for a coordinator selection only when the server
 * actually updated the coordinator (never when confirmation is still required).
 */
export function resolveCoordinatorSuccessNotice(
  outcome: SelectCoordinatorOutcome | void,
  mode: "update" | "switch",
): string | null {
  if (outcome !== "updated") return null;
  return mode === "switch" ? "Coordinator provider switched." : "Coordinator updated.";
}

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
