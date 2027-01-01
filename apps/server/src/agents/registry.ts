import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentDefSchema, type AgentAvailability, type AgentDef } from "@ygg/protocol";

export const autonomousWorkerModes: Readonly<Record<string, readonly string[]>> = {
  claude: ["bypassPermissions"],
  codex: ["agent-full-access"],
  // ACP still reports default. Only a confined worker launch adds the bypass flag.
  antigravity: ["default"],
};
export const autonomousWorkerEligible = (id: string) => Object.hasOwn(autonomousWorkerModes, id);

export function roleMode(agentId: string, role: "coordinator" | "task-worker"): string | undefined {
  if (agentId === "claude" || agentId === "antigravity") return "default";
  if (agentId === "codex") return role === "coordinator" ? "read-only" : "workspace-write";
}

export function manualWorkerMode(agentId: string, profileMode?: string): string | undefined {
  if (agentId === "antigravity") return profileMode === "plan" ? "plan" : "default";
  const allowed = agentId === "codex" ? ["read-only", "workspace-write"] : ["default", "plan", "read-only"];
  return profileMode && allowed.includes(profileMode) ? profileMode : roleMode(agentId, "task-worker");
}

export function validModel(value: string) {
  return /^[A-Za-z0-9._:/@+-]{1,200}$/.test(value);
}

const builtIns: AgentDef[] = [
  {
    id: "claude", name: "Claude Code", command: "npx",
    args: ["-y", "@agentclientprotocol/claude-agent-acp@0.114.0"], modelEnv: "ANTHROPIC_MODEL",
    docsUrl: "https://github.com/agentclientprotocol/claude-agent-acp",
  },
  {
    id: "codex", name: "Codex", command: "npx",
    args: ["-y", "@agentclientprotocol/codex-acp@2.14.1"],
    docsUrl: "https://github.com/agentclientprotocol/codex-acp/",
  },
  {
    id: "antigravity", name: "Antigravity (Gemini)", command: "agy", args: ["acp"],
    docsUrl: "https://antigravity.google/docs/cli/acp/",
  },
  {
    id: "gemini", name: "Gemini CLI", command: "gemini", args: ["--acp"], modelArg: "--model",
    docsUrl: "https://geminicli.com/docs/cli/acp-mode/",
    notes: "Gemini CLI stopped serving individual accounts in June 2026.",
  },
  {
    id: "qwen", name: "Qwen Code", command: "qwen", args: ["--acp"], modelArg: "--model",
    docsUrl: "https://qwenlm.github.io/qwen-code-docs/en/developers/architecture/",
  },
  {
    id: "kimi", name: "Kimi Code", command: "kimi", args: ["acp"],
    docsUrl: "https://www.kimi.com/code/docs/en/kimi-code-cli/guides/ides",
  },
  {
    id: "mimo", name: "MiMo Code", command: "mimo", args: ["acp"],
    docsUrl: "https://mimo.mi.com/docs/en-US/tokenplan/integration/mimo-code",
  },
  {
    id: "deepseek", name: "DeepSeek Harness", command: "dsh", args: ["--profile", "acp"],
    docsUrl: "https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/acp-app/README.md",
  },
  {
    id: "minimax", name: "MiniMax Code", command: "mcode", args: ["acp"],
    docsUrl: "https://github.com/MiniMax-AI/minimax-code/blob/main/docs/tui-capabilities.md",
  },
  {
    id: "opencode", name: "OpenCode", command: "opencode", args: ["acp"],
    docsUrl: "https://opencode.ai/docs/cli/acp/",
  },
  {
    id: "cursor", name: "Cursor CLI", command: "agent", args: ["acp"],
    docsUrl: "https://cursor.com/docs/cli/using",
  },
  {
    id: "grok", name: "Grok Build", command: "grok", args: ["agent", "stdio"],
    docsUrl: "https://docs.x.ai/build/cli/reference",
  },
];

const overridesSchema = agentDefSchema.partial().required({ id: true }).array();

function readOverrides(dataDir: string) {
  try {
    return overridesSchema.parse(JSON.parse(readFileSync(join(dataDir, "agents.json"), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Invalid agents.json");
  }
}

type AgentEntry = AgentDef & AgentAvailability;

export function loadAgentRegistry(dataDir: string) {
  const definitions = new Map(builtIns.map(agent => [agent.id, agent]));
  const overrides = readOverrides(dataDir);
  for (const entry of overrides) {
    definitions.set(entry.id, agentDefSchema.parse({ ...definitions.get(entry.id), ...entry }));
  }

  /** Whether the agent still has the command it ships with, which `agents.json` can replace. */
  function hasBuiltInCommand(id: string) {
    const [builtIn, current] = [builtIns.find(agent => agent.id === id), definitions.get(id)];
    return builtIn !== undefined && builtIn.command === current?.command && Bun.deepEquals(builtIn.args, current.args);
  }

  const entries = new Map<string, AgentEntry>();
  // Without this option Bun uses the PATH the process started with, whatever it is now.
  const lookup = { PATH: process.env.PATH ?? "" };
  const claudeExecutable = Bun.which("claude", lookup);
  for (const agent of definitions.values()) {
    const installer = agent.id === "antigravity" && !overrides.some(entry => entry.id === agent.id && entry.command !== undefined);
    const resolvedCommand = Bun.which(agent.command, lookup) ??
      (installer ? Bun.which(join(process.env.HOME || homedir(), ".gemini/bin/agy")) : null);
    const notes = agent.command === "npx"
      ? [agent.notes, "Availability checks npx only. Launch may fetch the ACP package."].filter(Boolean).join(" ")
      : agent.notes;
    entries.set(agent.id, {
      ...agent,
      ...(agent.id === "claude" && claudeExecutable && {
        env: { CLAUDE_CODE_EXECUTABLE: claudeExecutable, ...agent.env },
      }),
      notes,
      autonomousWorkerEligible: autonomousWorkerEligible(agent.id),
      available: resolvedCommand !== null,
      resolvedCommand: resolvedCommand ?? undefined,
      reason: resolvedCommand ? undefined : `Executable not found on PATH${installer ? " or in ~/.gemini/bin" : ""}: ${agent.command}`,
    });
  }

  return {
    get: (id: string) => entries.get(id),
    list: () => [...entries.values()],
    hasBuiltInCommand,
  };
}

export type AgentRegistry = ReturnType<typeof loadAgentRegistry>;
