import { describe, expect, test } from "bun:test";
import type { AgentEvent, Preset, Run, SessionInfo } from "@ygg/protocol";
import {
  buildRunOverrides,
  buildTopologyDiagram,
  createDefaultPresetDraft,
  deriveLeadWorkersViewModel,
  deriveRoundtableViewModel,
  extractSessionRounds,
  normalizeWorktreeResult,
  validatePreset,
  type WebSessionInfo,
} from "./orchestration.js";
import { deriveSessionViewModel } from "./viewModels.js";

describe("preset validation rules", () => {
  test("solo: requires >= 1 participant and rejects other role kinds", () => {
    expect(
      validatePreset({
        name: "Single",
        topology: "solo",
        roles: [{ role: "participant", profileId: "default:claude", access: "rw", isolation: "none" }],
      }).valid,
    ).toBe(true);

    expect(
      validatePreset({
        name: "Side by side",
        topology: "solo",
        roles: [
          { role: "participant", profileId: "default:claude", access: "rw", isolation: "none" },
          { role: "participant", profileId: "default:codex", access: "rw", isolation: "none" },
        ],
      }).valid,
    ).toBe(true);

    // 0 participants -> invalid
    const empty = validatePreset({ name: "Empty solo", topology: "solo", roles: [] });
    expect(empty.valid).toBe(false);
    expect(empty.errors.some(e => e.includes("at least 1 participant"))).toBe(true);

    // Wrong role kind -> invalid
    const wrongRole = validatePreset({
      name: "Bad solo",
      topology: "solo",
      roles: [{ role: "lead", profileId: "default:claude", access: "rw", isolation: "none" }],
    });
    expect(wrongRole.valid).toBe(false);
    expect(wrongRole.errors.some(e => e.includes("only contain participant"))).toBe(true);

    // Blank name or missing profile -> invalid
    expect(
      validatePreset({
        name: "   ",
        topology: "solo",
        roles: [{ role: "participant", profileId: "", access: "rw", isolation: "none" }],
      }).valid,
    ).toBe(false);
  });

  test("lead_workers: requires exactly 1 lead, >= 1 worker, valid maxConcurrentWorkers", () => {
    expect(
      validatePreset({
        name: "Feature team",
        topology: "lead_workers",
        roles: [
          { role: "lead", profileId: "default:claude", access: "rw", isolation: "none" },
          { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
          { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
        ],
        maxConcurrentWorkers: 2,
      }).valid,
    ).toBe(true);

    // 0 leads -> invalid
    const noLead = validatePreset({
      name: "No lead",
      topology: "lead_workers",
      roles: [{ role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" }],
    });
    expect(noLead.valid).toBe(false);
    expect(noLead.errors.some(e => e.includes("exactly 1 lead"))).toBe(true);

    // 2 leads -> invalid
    const twoLeads = validatePreset({
      name: "Two leads",
      topology: "lead_workers",
      roles: [
        { role: "lead", profileId: "default:claude", access: "rw", isolation: "none" },
        { role: "lead", profileId: "default:claude", access: "rw", isolation: "none" },
        { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
      ],
    });
    expect(twoLeads.valid).toBe(false);

    // 0 workers -> invalid
    const noWorkers = validatePreset({
      name: "No workers",
      topology: "lead_workers",
      roles: [{ role: "lead", profileId: "default:claude", access: "rw", isolation: "none" }],
    });
    expect(noWorkers.valid).toBe(false);
    expect(noWorkers.errors.some(e => e.includes("at least 1 worker"))).toBe(true);

    // Disallowed role -> invalid
    const extraRole = validatePreset({
      name: "Bad role",
      topology: "lead_workers",
      roles: [
        { role: "lead", profileId: "default:claude", access: "rw", isolation: "none" },
        { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
        { role: "synthesizer", profileId: "default:claude", access: "ro", isolation: "none" },
      ],
    });
    expect(extraRole.valid).toBe(false);

    // Invalid maxConcurrentWorkers -> invalid
    expect(
      validatePreset({
        name: "Zero workers cap",
        topology: "lead_workers",
        roles: [
          { role: "lead", profileId: "default:claude", access: "rw", isolation: "none" },
          { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
        ],
        maxConcurrentWorkers: 0,
      }).valid,
    ).toBe(false);
  });

  test("roundtable: requires >= 2 participants, exactly 1 synthesizer, rounds 1-5", () => {
    const validBase = {
      name: "Design review",
      topology: "roundtable" as const,
      roles: [
        { role: "participant" as const, profileId: "default:claude", access: "ro" as const, isolation: "snapshot" as const },
        { role: "participant" as const, profileId: "default:codex", access: "ro" as const, isolation: "snapshot" as const },
        { role: "synthesizer" as const, profileId: "default:claude", access: "ro" as const, isolation: "none" as const },
      ],
      rounds: 3,
    };

    expect(validatePreset(validBase).valid).toBe(true);
    expect(validatePreset({ ...validBase, rounds: 1 }).valid).toBe(true);
    expect(validatePreset({ ...validBase, rounds: 5 }).valid).toBe(true);

    // Only 1 participant -> invalid
    const oneParticipant = validatePreset({
      ...validBase,
      roles: [
        { role: "participant", profileId: "default:claude", access: "ro", isolation: "snapshot" },
        { role: "synthesizer", profileId: "default:claude", access: "ro", isolation: "none" },
      ],
    });
    expect(oneParticipant.valid).toBe(false);
    expect(oneParticipant.errors.some(e => e.includes("at least 2 participants"))).toBe(true);

    // 0 synthesizers -> invalid
    const noSynth = validatePreset({
      ...validBase,
      roles: [
        { role: "participant", profileId: "default:claude", access: "ro", isolation: "snapshot" },
        { role: "participant", profileId: "default:codex", access: "ro", isolation: "snapshot" },
      ],
    });
    expect(noSynth.valid).toBe(false);
    expect(noSynth.errors.some(e => e.includes("exactly 1 synthesizer"))).toBe(true);

    // 2 synthesizers -> invalid
    const twoSynth = validatePreset({
      ...validBase,
      roles: [
        ...validBase.roles,
        { role: "synthesizer", profileId: "default:codex", access: "ro", isolation: "none" },
      ],
    });
    expect(twoSynth.valid).toBe(false);

    // Rounds out of range (0, 6, non-integer, undefined) -> invalid
    expect(validatePreset({ ...validBase, rounds: 0 }).valid).toBe(false);
    expect(validatePreset({ ...validBase, rounds: 6 }).valid).toBe(false);
    expect(validatePreset({ ...validBase, rounds: 2.5 }).valid).toBe(false);
    expect(validatePreset({ ...validBase, rounds: undefined }).valid).toBe(false);

    // Default drafts created by helper are valid once named
    for (const topology of ["solo", "lead_workers", "roundtable"] as const) {
      const draft = { ...createDefaultPresetDraft(topology, "default:claude"), name: `Valid ${topology}` };
      expect(validatePreset(draft).valid).toBe(true);
    }
  });
});

describe("topology diagram layout data", () => {
  const profileNames = new Map([
    ["p-claude", "Claude"],
    ["p-codex", "Codex"],
    ["p-gemini", "Gemini"],
  ]);

  test("solo places participant boxes side by side on a single row with no edges", () => {
    const diagram = buildTopologyDiagram(
      {
        topology: "solo",
        roles: [
          { role: "participant", profileId: "p-claude", access: "rw", isolation: "none" },
          { role: "participant", profileId: "p-codex", access: "rw", isolation: "none" },
          { role: "participant", profileId: "p-gemini", access: "rw", isolation: "none" },
        ],
      },
      { profileNames },
    );

    expect(diagram.topology).toBe("solo");
    expect(diagram.nodes).toHaveLength(3);
    expect(diagram.edges).toHaveLength(0);
    // All boxes share the same row y, strictly increasing x
    expect(diagram.nodes[0]!.y).toBe(diagram.nodes[1]!.y);
    expect(diagram.nodes[1]!.y).toBe(diagram.nodes[2]!.y);
    expect(diagram.nodes[0]!.x).toBeLessThan(diagram.nodes[1]!.x);
    expect(diagram.nodes[1]!.x).toBeLessThan(diagram.nodes[2]!.x);
    expect(diagram.nodes.map(n => n.sublabel)).toEqual(["Claude", "Codex", "Gemini"]);
  });

  test("lead_workers places 1 lead box above N worker boxes with edges from lead to each worker", () => {
    const diagram = buildTopologyDiagram(
      {
        topology: "lead_workers",
        roles: [
          { role: "lead", profileId: "p-claude", access: "rw", isolation: "none" },
          { role: "worker", profileId: "p-codex", access: "rw", isolation: "worktree" },
          { role: "worker", profileId: "p-gemini", access: "rw", isolation: "worktree" },
        ],
        maxConcurrentWorkers: 2,
      },
      { profileNames },
    );

    expect(diagram.topology).toBe("lead_workers");
    const lead = diagram.nodes.find(n => n.role === "lead")!;
    const workers = diagram.nodes.filter(n => n.role === "worker");
    expect(lead).toBeDefined();
    expect(lead.highlighted).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[0]!.y).toBe(workers[1]!.y);
    expect(lead.y).toBeLessThan(workers[0]!.y);
    expect(workers[0]!.x).toBeLessThan(workers[1]!.x);

    expect(diagram.edges).toHaveLength(2);
    for (const worker of workers) {
      expect(diagram.edges.some(e => e.from === lead.id && e.to === worker.id)).toBe(true);
    }
  });

  test("roundtable places participants on a circle with a highlighted synthesizer", () => {
    const diagram = buildTopologyDiagram(
      {
        topology: "roundtable",
        roles: [
          { role: "participant", profileId: "p-claude", access: "ro", isolation: "snapshot" },
          { role: "participant", profileId: "p-codex", access: "ro", isolation: "snapshot" },
          { role: "participant", profileId: "p-gemini", access: "ro", isolation: "snapshot" },
          { role: "synthesizer", profileId: "p-claude", access: "ro", isolation: "none" },
        ],
        rounds: 3,
      },
      { profileNames },
    );

    expect(diagram.topology).toBe("roundtable");
    const participants = diagram.nodes.filter(n => n.role === "participant");
    const synth = diagram.nodes.find(n => n.role === "synthesizer")!;
    expect(participants).toHaveLength(3);
    expect(synth).toBeDefined();
    expect(synth.highlighted).toBe(true);
    expect(participants.every(p => !p.highlighted)).toBe(true);

    // Every participant is positioned at a distinct point around the synthesizer center
    const positions = new Set(participants.map(p => `${p.x},${p.y}`));
    expect(positions.size).toBe(3);
    for (const p of participants) {
      const dist = Math.hypot(p.x - synth.x, p.y - synth.y);
      expect(dist).toBeGreaterThan(40);
      expect(diagram.edges.some(e => e.from === p.id && e.to === synth.id)).toBe(true);
    }
    // Ring edges between participants are dashed
    const ringEdges = diagram.edges.filter(e => e.dashed);
    expect(ringEdges).toHaveLength(3);
  });
});

describe("roundtable round extraction and view model", () => {
  test("groups each participant's agent messages by turn into rounds, folding chunks and multi-message turns", () => {
    const events: AgentEvent[] = [
      { kind: "user_message", text: "Round 1 prompt" },
      { kind: "agent_message", messageId: "m1", text: "First ", final: false },
      { kind: "agent_message", messageId: "m1", text: "thought.", final: true },
      { kind: "tool_call", toolCallId: "tc1", title: "Read file", status: "completed" },
      { kind: "agent_message", messageId: "m2", text: "Final R1 answer.", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
      { kind: "user_message", text: "Round 2 prompt with peer answers" },
      { kind: "agent_message", messageId: "m3", text: "Updated R2 position.", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
      { kind: "user_message", text: "Round 3 prompt" },
      { kind: "agent_message", messageId: "m4", text: "Still streaming R3", final: false },
    ];

    const rounds = extractSessionRounds(events);
    expect(rounds).toEqual([
      { round: 1, text: "First thought.\n\nFinal R1 answer.", streaming: false, stopReason: "end_turn" },
      { round: 2, text: "Updated R2 position.", streaming: false, stopReason: "end_turn" },
      { round: 3, text: "Still streaming R3", streaming: true },
    ]);
  });

  test("groups turns cleanly when separated only by user_message or only by turn_end", () => {
    const turnEndOnly = extractSessionRounds([
      { kind: "agent_message", messageId: "a", text: "Answer 1", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
      { kind: "agent_message", messageId: "b", text: "Answer 2", final: true },
      { kind: "turn_end", stopReason: "end_turn" },
    ]);
    expect(turnEndOnly.map(r => r.text)).toEqual(["Answer 1", "Answer 2"]);

    const userMsgOnly = extractSessionRounds([
      { kind: "user_message", text: "Q1" },
      { kind: "agent_message", messageId: "a", text: "Resp 1", final: true },
      { kind: "user_message", text: "Q2" },
      { kind: "agent_message", messageId: "b", text: "Resp 2", final: true },
    ]);
    expect(userMsgOnly.map(r => r.text)).toEqual(["Resp 1", "Resp 2"]);
  });

  test("deriveRoundtableViewModel builds participant columns and highlights run.result synthesis", () => {
    const mkSession = (id: string, role: string, agentId: string): SessionInfo => ({
      id,
      projectId: "p1",
      profileId: `default:${agentId}`,
      agentId,
      title: `${agentId} (${role})`,
      cwd: "/repo",
      status: "idle",
      createdAt: "2026-11-22T00:00:00.000Z",
      runId: "run-1",
      role,
    });

    const p1 = mkSession("s1", "participant", "claude");
    const p2 = mkSession("s2", "participant", "codex");
    const synth = mkSession("s3", "synthesizer", "claude");

    const timelines = new Map<string, readonly AgentEvent[]>([
      [
        "s1",
        [
          { kind: "user_message", text: "R1" },
          { kind: "agent_message", messageId: "1", text: "Claude R1", final: true },
          { kind: "turn_end", stopReason: "end_turn" },
          { kind: "user_message", text: "R2" },
          { kind: "agent_message", messageId: "2", text: "Claude R2", final: true },
          { kind: "turn_end", stopReason: "end_turn" },
        ],
      ],
      [
        "s2",
        [
          { kind: "user_message", text: "R1" },
          { kind: "agent_message", messageId: "1", text: "Codex R1", final: true },
          { kind: "turn_end", stopReason: "end_turn" },
        ],
      ],
      [
        "s3",
        [
          { kind: "agent_message", messageId: "s", text: "Draft synthesis", final: true },
        ],
      ],
    ]);

    const sessionsById = new Map([
      ["s1", deriveSessionViewModel(p1, timelines.get("s1")!)],
      ["s2", deriveSessionViewModel(p2, timelines.get("s2")!)],
      ["s3", deriveSessionViewModel(synth, timelines.get("s3")!)],
    ]);

    const run: Run = {
      id: "run-1",
      projectId: "p1",
      presetId: "preset-rt",
      topology: "roundtable",
      prompt: "Compare approaches",
      status: "done",
      sessionIds: ["s1", "s2", "s3"],
      createdAt: "2026-11-22T00:00:00.000Z",
      result: "Final consensus recommendation.",
    };

    const vm = deriveRoundtableViewModel(run, sessionsById, timelines);
    expect(vm.participants).toHaveLength(2);
    expect(vm.roundCount).toBe(2);
    expect(vm.participants[0]!.rounds.map(r => r.text)).toEqual(["Claude R1", "Claude R2"]);
    expect(vm.participants[1]!.rounds.map(r => r.text)).toEqual(["Codex R1"]);
    expect(vm.synthesizerSession?.session.id).toBe("s3");
    expect(vm.synthesis).toBe("Final consensus recommendation.");
  });
});

describe("lead-workers view model, run overrides, and worktree responses", () => {
  test("separates lead and workers and extracts defensive worktreeId", () => {
    const leadSession: WebSessionInfo = {
      id: "s-lead",
      projectId: "p1",
      profileId: "default:claude",
      agentId: "claude",
      title: "Lead",
      cwd: "/repo",
      status: "running",
      createdAt: "2026-11-22T00:00:00.000Z",
      runId: "r1",
      role: "lead",
    };
    const workerSession: WebSessionInfo = {
      id: "s-w1",
      projectId: "p1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Worker 1",
      cwd: "/repo/.git/yggdrasill/worktrees/wt-1",
      status: "idle",
      createdAt: "2026-11-22T00:01:00.000Z",
      runId: "r1",
      role: "worker",
      worktreeId: "wt-1",
    };

    const sessionsById = new Map([
      ["s-lead", deriveSessionViewModel(leadSession, [])],
      ["s-w1", deriveSessionViewModel(workerSession, [])],
    ]);

    const run: Run = {
      id: "r1",
      projectId: "p1",
      presetId: "preset-lw",
      topology: "lead_workers",
      prompt: "Implement feature",
      status: "running",
      sessionIds: ["s-lead", "s-w1"],
      createdAt: "2026-11-22T00:00:00.000Z",
    };

    const vm = deriveLeadWorkersViewModel(run, sessionsById);
    expect(vm.lead?.session.id).toBe("s-lead");
    expect(vm.workers).toHaveLength(1);
    expect(vm.workers[0]!.worktreeId).toBe("wt-1");
  });

  test("buildRunOverrides omits overrides when unchanged and emits minimal overrides when changed", () => {
    const preset: Preset = {
      id: "preset-1",
      name: "Roundtable",
      topology: "roundtable",
      roles: [
        { role: "participant", profileId: "p1", access: "ro", isolation: "snapshot" },
        { role: "participant", profileId: "p2", access: "ro", isolation: "snapshot" },
        { role: "synthesizer", profileId: "p1", access: "ro", isolation: "none" },
      ],
      rounds: 2,
    };

    expect(
      buildRunOverrides(preset, { roleProfileIds: ["p1", "p2", "p1"], rounds: 2 }),
    ).toBeUndefined();

    expect(
      buildRunOverrides(preset, { roleProfileIds: ["p1", "p3", "p1"], rounds: 4 }),
    ).toEqual({
      roles: [
        { role: "participant", profileId: "p1", access: "ro", isolation: "snapshot" },
        { role: "participant", profileId: "p3", access: "ro", isolation: "snapshot" },
        { role: "synthesizer", profileId: "p1", access: "ro", isolation: "none" },
      ],
      rounds: 4,
    });
  });

  test("normalizeWorktreeResult handles merge success, conflicts list, and 501 engine unavailable", () => {
    expect(normalizeWorktreeResult({ merged: true }, 200, "merge")).toEqual({
      ok: true,
      merged: true,
      conflicts: [],
    });

    expect(
      normalizeWorktreeResult(
        { error: "Merge conflicts", conflicts: ["src/a.ts", "src/b.ts"] },
        409,
        "merge",
      ),
    ).toEqual({
      ok: false,
      merged: false,
      conflicts: ["src/a.ts", "src/b.ts"],
      message: "Merge conflicts",
    });

    expect(normalizeWorktreeResult({ error: "Not implemented" }, 501, "merge")).toMatchObject({
      ok: false,
      notImplemented: true,
      conflicts: [],
    });
  });

  test("normalizeWorktreeResult maps nothing_to_merge (409) to Nothing to merge, never Merged", () => {
    expect(normalizeWorktreeResult({ status: "nothing_to_merge" }, 409, "merge")).toEqual({
      ok: false,
      merged: false,
      conflicts: [],
      message: "Nothing to merge",
    });
  });
});
