import type { Preset } from "@ygg/protocol";

const claude = "default:claude";
const codex = "default:codex";

export const builtInPresets: readonly Preset[] = [
  {
    id: "solo",
    name: "Solo",
    topology: "solo",
    roles: [{ role: "participant", profileId: claude, access: "rw", isolation: "none" }],
  },
  {
    id: "claude-leads-codex-works",
    name: "Claude leads, Codex works",
    topology: "lead_workers",
    roles: [
      { role: "lead", profileId: claude, access: "rw", isolation: "none" },
      { role: "worker", profileId: codex, access: "rw", isolation: "worktree" },
    ],
  },
  {
    id: "claude-codex-roundtable",
    name: "Roundtable: Claude + Codex, Claude synthesizes",
    topology: "roundtable",
    roles: [
      { role: "participant", profileId: claude, access: "ro", isolation: "snapshot" },
      { role: "participant", profileId: codex, access: "ro", isolation: "snapshot" },
      { role: "synthesizer", profileId: claude, access: "ro", isolation: "snapshot" },
    ],
    rounds: 2,
  },
];
