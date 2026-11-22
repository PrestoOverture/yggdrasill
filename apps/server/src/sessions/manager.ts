import type {
  CreateSessionRequest,
  ResolveApprovalRequest,
  SessionInfo,
} from "@ygg/protocol";

export interface SessionManager {
  create(request: CreateSessionRequest): Promise<SessionInfo>;
  prompt(sessionId: string, text: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  resolveApproval(sessionId: string, request: ResolveApprovalRequest): Promise<void>;
  resume(sessionId: string): Promise<SessionInfo>;
  close(sessionId: string): Promise<void>;
  list(projectId?: string): SessionInfo[];
}
