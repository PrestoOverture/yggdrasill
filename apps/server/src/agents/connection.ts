import type { AgentCapabilities, AgentEvent, PermissionRequest } from "@ygg/protocol";

export interface AgentConnection<McpServerSpec> {
  capabilities: AgentCapabilities;
  newSession(options: { cwd: string; mcpServers: McpServerSpec[] }): Promise<{
    agentSessionId: string;
  }>;
  loadSession?(agentSessionId: string, cwd: string, mcpServers?: McpServerSpec[]): Promise<void>;
  prompt(agentSessionId: string, text: string): Promise<{ stopReason: string }>;
  cancel(agentSessionId: string): Promise<void>;
  onEvent(callback: (agentSessionId: string, event: AgentEvent) => void): void;
  onPermission(
    callback: (agentSessionId: string, request: PermissionRequest) => Promise<string | null>,
  ): void;
  close(): Promise<void>;
}
