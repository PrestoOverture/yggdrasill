import { describe, expect, test } from "bun:test";
import {
  deriveProfileChoices,
  deriveUnavailableAgentsWithoutProfile,
  normalizeAgentsResponse,
  normalizeProfilesResponse,
} from "./catalog.js";

describe("agents and profiles catalog derivation", () => {
  test("normalizes flat, paired, and envelope GET /api/agents payloads", () => {
    const flat = normalizeAgentsResponse([
      { id: "claude", name: "Claude Code", command: "npx", args: [], available: true, version: "1.0" },
      { id: "gemini", name: "Gemini CLI", command: "gemini", args: ["--acp"], available: false, reason: "not on PATH" },
    ]);
    expect(flat).toHaveLength(2);
    expect(flat[0]).toMatchObject({ id: "claude", name: "Claude Code", available: true });
    expect(flat[1]).toMatchObject({ id: "gemini", available: false, reason: "not on PATH" });

    const envelope = normalizeAgentsResponse({
      agents: [
        { id: "codex", name: "Codex", command: "npx", args: [] },
        { id: "qwen", name: "Qwen Code", command: "qwen", args: ["--acp"] },
      ],
      availability: [
        { id: "codex", available: true },
        { id: "qwen", available: false, reason: "binary missing" },
      ],
    });
    expect(envelope[0]).toMatchObject({ id: "codex", available: true });
    expect(envelope[1]).toMatchObject({ id: "qwen", available: false, reason: "binary missing" });

    const paired = normalizeAgentsResponse([
      {
        def: { id: "opencode", name: "OpenCode", command: "opencode", args: ["acp"] },
        availability: { id: "opencode", available: false, reason: "not installed" },
      },
    ]);
    expect(paired[0]).toMatchObject({ id: "opencode", available: false, reason: "not installed" });
  });

  test("marks profiles whose agent is unavailable as disabled with reason and lists unprofiled unavailable agents", () => {
    const agents = normalizeAgentsResponse([
      { id: "claude", name: "Claude Code", available: true },
      { id: "codex", name: "Codex", available: false, reason: "npx not found" },
      { id: "kimi", name: "Kimi Code", available: false, reason: "kimi not on PATH" },
    ]);
    const profiles = normalizeProfilesResponse([
      { id: "p-claude", name: "Claude Code · default", agentId: "claude", env: [] },
      { id: "p-codex", name: "Codex · default", agentId: "codex", env: [] },
    ]);

    const choices = deriveProfileChoices(profiles, agents);
    expect(choices[0]).toMatchObject({
      agentName: "Claude Code",
      available: true,
      unavailableReason: undefined,
    });
    expect(choices[1]).toMatchObject({
      agentName: "Codex",
      available: false,
      unavailableReason: "npx not found",
    });

    const unprofiled = deriveUnavailableAgentsWithoutProfile(profiles, agents);
    expect(unprofiled.map(a => a.id)).toEqual(["kimi"]);
  });

  test("preserves modelEnv, modelArg, mcpSupported, and autonomousWorkerEligible across agent payload shapes", () => {
    const flat = normalizeAgentsResponse([
      {
        id: "claude",
        name: "Claude Code",
        command: "npx",
        args: [],
        modelEnv: "ANTHROPIC_MODEL",
        available: true,
        mcpSupported: true,
        autonomousWorkerEligible: true,
      },
    ]);
    expect(flat[0]).toMatchObject({
      id: "claude",
      modelEnv: "ANTHROPIC_MODEL",
      mcpSupported: true,
      autonomousWorkerEligible: true,
    });

    const paired = normalizeAgentsResponse([
      {
        def: { id: "qwen", name: "Qwen Code", command: "qwen", args: ["--acp"], modelArg: "--model" },
        availability: {
          id: "qwen",
          available: true,
          mcpSupported: true,
          autonomousWorkerEligible: false,
        },
      },
    ]);
    expect(paired[0]).toMatchObject({
      id: "qwen",
      modelArg: "--model",
      mcpSupported: true,
      autonomousWorkerEligible: false,
    });

    const envelope = normalizeAgentsResponse({
      agents: [{ id: "opencode", name: "OpenCode", command: "opencode", args: ["acp"] }],
      availability: [
        {
          id: "opencode",
          available: true,
          mcpSupported: false,
          autonomousWorkerEligible: false,
        },
      ],
    });
    expect(envelope[0]).toMatchObject({
      id: "opencode",
      mcpSupported: false,
      autonomousWorkerEligible: false,
    });
  });
});
