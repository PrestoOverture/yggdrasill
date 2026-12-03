import type { AgentCapabilities, AgentEvent, PermissionRequest, SessionMode } from "@ygg/protocol";

export type McpToolIdentity = { server: string; tool: string };
export type ShellPermission = { command: string; cwd?: string };

export interface AgentConnection<McpServerSpec> {
  capabilities: AgentCapabilities;
  newSession(options: { cwd: string; mcpServers: McpServerSpec[] }): Promise<{
    agentSessionId: string;
  }>;
  loadSession?(agentSessionId: string, cwd: string, mcpServers?: McpServerSpec[]): Promise<void>;
  readonly mode: SessionMode | undefined;
  readonly authDescriptions: readonly string[];
  setMode(agentSessionId: string, modeId: string, verify?: boolean): Promise<void>;
  onModeChange(callback: (mode: SessionMode | undefined) => void): void;
  prompt(agentSessionId: string, text: string): Promise<{ stopReason: string }>;
  cancel(agentSessionId: string): Promise<void>;
  flush(): void;
  onActivity(callback: () => void): void;
  onEvent(callback: (agentSessionId: string, event: AgentEvent) => void): void;
  onPermission(
    callback: (agentSessionId: string, request: PermissionRequest, locations: string[], mcpTool?: McpToolIdentity, shell?: ShellPermission) =>
      Promise<string | null>,
  ): void;
  close(): Promise<void>;
}
