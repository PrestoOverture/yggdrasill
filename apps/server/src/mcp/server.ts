import { randomBytes } from "node:crypto";
import type { McpServer as McpServerSpec } from "@agentclientprotocol/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { AgentCapabilities, SessionInfo } from "@ygg/protocol";
import type { McpToolIdentity } from "../agents/connection.js";
import { BoardError } from "../board/git.js";
import { alignFirst } from "../m8/alignment.js";
import { limitRequestBody } from "../http/errors.js";
import type { Store } from "../store/index.js";
import { registerBoardReadTool, registerBoardTools } from "./board-tools.js";

type McpToolContext = {
  sessionId: string; projectId: string; projectPath: string; role?: string; authorize: () => void;
};
type ToolProvider = (server: McpServer, context: McpToolContext) => void;
type McpSession = Pick<SessionInfo, "id" | "projectId" | "access" | "role">;

class ScopedMcpServer extends McpServer {
  readonly toolNames = new Set<string>();
  /** Told the name of each tool that finished without an error. */
  onToolFinished?: (name: string) => void;
  override registerTool: McpServer["registerTool"] = (name, config, handler) => {
    const run = handler as (...args: unknown[]) => unknown;
    const tool = super.registerTool(name, config, (async (...args: unknown[]) => {
      const value = await run(...args) as { isError?: boolean };
      try {
        if (!value.isError) this.onToolFinished?.(name);
      } catch {
        // The tool has done its work. Failing to note it must not tell the agent to do it again.
      }
      return value;
    }) as typeof handler);
    this.toolNames.add(name);
    return tool;
  };
}

export function createMcpService(options: {
  store: Store; origin: () => string; bridgePath: string;
  publishBoard?: (projectId: string, rev: number) => void;
  redact?: (sessionId: string, text: string) => string;
}) {
  const sessions = new Map<string, McpSession>();
  const providers: ToolProvider[] = [];
  let observer: ((projectId: string, sessionId: string, tool: string) => void) | undefined;

  function registerSessionTools(server: ScopedMcpServer, session: McpSession, project: { id: string; path: string }) {
    const { id: projectId, path: projectPath } = project;
    const { id: sessionId, role } = session;
    function authorize() {
      if (role === "coordinator" && options.store.m8.project(projectId).conversation.coordinator?.sessionId !== sessionId) {
        throw new BoardError(409, "The coordinator session is not selected");
      }
    }

    const context = { sessionId, projectId, projectPath, role, authorize };
    server.onToolFinished = tool => {
      if (role === "coordinator") observer?.(projectId, sessionId, tool);
    };
    registerBoardReadTool(server, projectPath, authorize, () => options.store.m8.verifications.listAll(projectId));
    if (role === "coordinator" || (role !== "task-worker" && session.access !== "ro")) {
      // Each MCP request has its own registration. Recheck that same turn before Git
      // advances the ref, even if the write waited on another Board mutation.
      const turnId = role === "coordinator" ? options.store.m8.project(projectId).turn?.id : undefined;
      registerBoardTools(server, {
        ...context, guidance: role === "coordinator" ? alignFirst : undefined,
        authorize() {
          authorize();
          if (role === "coordinator" && (!turnId || options.store.m8.project(projectId).turn?.id !== turnId)) {
            throw new BoardError(409, "Board writes require an active coordinator turn");
          }
        },
        onBoardWrite: rev => options.publishBoard?.(projectId, rev),
        redact: text => options.redact?.(sessionId, text) ?? text,
      });
    }
    for (const register of providers) register(server, context);
  }

  return {
    observeTools(listener: (projectId: string, sessionId: string, tool: string) => void): void {
      observer = listener;
    },
    registerTools(provider: ToolProvider): void {
      providers.push(provider);
    },
    issue(session: McpSession) {
      const token = randomBytes(32).toString("hex");
      const managed = session.role === "coordinator" || session.role === "task-worker";
      // A fresh server name prevents collisions with servers configured in the agent's own settings.
      const name = managed ? `yggdrasill_${randomBytes(12).toString("hex")}` : "yggdrasill";
      return {
        token,
        serversFor({ mcpHttp, mcpStdio }: AgentCapabilities): McpServerSpec[] {
          if (!mcpHttp && !mcpStdio) return [];
          const url = new URL(`/mcp/${token}`, options.origin()).href;
          sessions.set(token, session);
          return mcpHttp
            ? [{ type: "http", name, url, headers: [] }]
            : [{ name, command: process.execPath, args: [options.bridgePath, url], env: [] }];
        },
        matchesTool(identity: McpToolIdentity): boolean {
          if (!managed || !sessions.has(token) || identity.server !== name) return false;
          const project = options.store.getProject(session.projectId);
          if (!project) return false;
          const server = new ScopedMcpServer({ name, version: "1.0.0" });
          registerSessionTools(server, session, project);
          return server.toolNames.has(identity.tool);
        },
        revoke() {
          sessions.delete(token);
        },
      };
    },
    async handle(request: Request, token: string): Promise<Response> {
      const session = sessions.get(token);
      if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
      const project = options.store.getProject(session.projectId);
      if (!project) return Response.json({ error: "Project not found" }, { status: 404 });
      // The tool server does not send standalone SSE messages.
      if (request.method === "GET") return new Response(null, { status: 405, headers: { Allow: "POST, DELETE" } });

      return limitRequestBody(request, async req => {
        // Each HTTP request is independent. The URL credential supplies the agent session context.
        const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
        const server = new ScopedMcpServer({ name: "yggdrasill", version: "1.0.0" });
        try {
          registerSessionTools(server, session, project);
          await server.connect(transport);
          return await transport.handleRequest(req);
        } catch {
          return Response.json({ error: "MCP request failed" }, { status: 500 });
        } finally {
          await server.close();
        }
      });
    },
  };
}

export type McpService = ReturnType<typeof createMcpService>;
