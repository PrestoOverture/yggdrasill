import type { AgentChoice, AgentSettings, ProjectSettings } from "@ygg/protocol";
import { manualWorkerMode, validModel, type AgentRegistry } from "../agents/registry.js";
import { ApiError } from "../http/errors.js";
import type { createProfileChecks } from "./checks.js";
import type { Profiles } from "./store.js";

export function createAgentPolicy(profiles: Profiles, registry: AgentRegistry, checks: ReturnType<typeof createProfileChecks>) {
  function validateModel(agentId: string, model?: string, profileId = `default:${agentId}`) {
    if (model === undefined) return;
    if (!validModel(model)) throw new ApiError(400, "Invalid model ID");
    const agent = registry.get(agentId);
    if (agent?.modelArg || agent?.modelEnv) return;
    const check = checks.cached(profileId);
    if (check?.models || (agentId === "codex" && (!check || check.error))) return;
    throw new ApiError(400, "This adapter has no model mapping or verified model option. Check the profile or use Agent default.");
  }

  function requireSignIn(profile: ReturnType<Profiles["get"]>) {
    if (profile.ownSignIn && !profile.signedIn) {
      throw new ApiError(409, "Sign in to this account before selecting it", undefined, "not_signed_in");
    }
  }

  function validate(choice: AgentChoice, coordinator = false) {
    const { profileId } = choice;
    const profile = profiles.get(profileId);
    requireSignIn(profile);
    const agent = registry.get(profile.agentId);
    if (!agent?.available) throw new ApiError(400, "Agent is unavailable");
    const model = choice.model ?? profile.model;
    validateModel(agent.id, model, profileId);
    const check = checks.cached(profileId);
    if (check?.auth === "unauthenticated") throw new ApiError(409, "Sign in and recheck this profile before selecting it");
    const knownMcp = agent.id === "claude" || agent.id === "codex";
    const mcp = check?.mcp || (knownMcp && (!check || check.error));
    if (coordinator && !mcp) {
      throw new ApiError(409, "Coordinator requires HTTP or stdio MCP support. Check this profile first.");
    }
    return { profileId, model };
  }

  function worker(settings: ProjectSettings, choice: AgentChoice, resolved = false): AgentChoice {
    const pool = settings.agents?.orchestration.workers;
    if (pool?.length === 0) throw new ApiError(409, "No workers allowed");
    const { profileId } = choice;
    const profile = profiles.get(profileId);
    requireSignIn(profile);
    if (!pool) return resolved ? choice : validate(choice);
    const matches = pool.filter(entry => entry.profileId === profileId)
      .map(entry => ({ profileId, model: entry.model ?? profile.model }));
    if (choice.model === undefined && !resolved && matches.length > 1) {
      throw new ApiError(409, "Specify a model for this profile. Choices: " +
        matches.map(entry => entry.model ?? "Agent default").join(", "));
    }
    const match = choice.model === undefined && !resolved ? matches[0] : matches.find(entry => entry.model === choice.model);
    if (!match) throw new ApiError(409, "Profile and model are outside the allowed worker pool");
    // A saved pool remains usable across server restarts, even if discovery
    // has not run again. The adapter must still verify this model on startup.
    return match;
  }

  return {
    /** Whether a Task worker can start with this profile. */
    canWork({ profileId }: AgentChoice) {
      const { agentId, defaultMode } = profiles.get(profileId);
      return manualWorkerMode(agentId, defaultMode) !== undefined;
    },
    worker, checks, validateModel,
    validate(settings: AgentSettings) {
      const { coordinator, workers } = settings.orchestration;
      const selected = coordinator && validate(coordinator, true);
      for (const choice of workers ?? []) validate(choice);
      return selected;
    },
  };
}
