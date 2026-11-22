import {
  AgentApp, ndJsonStream, PROTOCOL_VERSION, RequestError, type McpServer, type SessionUpdate,
} from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { writeSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { Readable, Writable } from "node:stream";

const sessionId = "fake-acp-session";
const agentArgs = Bun.argv.slice(2);
if (agentArgs.includes("--fail-on-start")) {
  writeSync(2, `boom ${process.env.FAKE_AGENT_TOKEN} ${process.env.FAKE_REGISTRY_API_KEY}\n`);
  process.exit(1);
}
const runRole = agentArgs.find(arg => arg.startsWith("--run-role="))?.split("=")[1];
let loaded = false;
let mcpServer: McpServer | undefined;
let finishCancellation: (() => void) | undefined;
const connection = new AgentApp()
  .onRequest("initialize", ({ params }) => {
    const { fs, terminal } = params.clientCapabilities ?? {};
    if (fs?.readTextFile || fs?.writeTextFile || terminal) {
      throw new Error("Unexpected client capability");
    }
    return {
      protocolVersion: PROTOCOL_VERSION, authMethods: [],
      agentCapabilities: {
        loadSession: !agentArgs.includes("--no-load"),
        mcpCapabilities: {
          http: !agentArgs.includes("--stdio-mcp") && !agentArgs.includes("--no-mcp"),
          ...(agentArgs.includes("--no-mcp") && { _meta: { "yggdrasill.dev/mcpStdio": false } }),
        },
      },
    };
  })
  .onRequest("session/new", async ({ params }) => {
    if (agentArgs.includes("--reject-session")) {
      throw new Error(`session refused ${process.env.FAKE_AGENT_TOKEN}`);
    }
    mcpServer = params.mcpServers[0];
    if (process.env.FAKE_MCP_CONFIG_FILE) {
      await writeFile(process.env.FAKE_MCP_CONFIG_FILE, JSON.stringify(params.mcpServers), { mode: 0o600 });
    }
    return { sessionId };
  })
  .onRequest("session/load", async ({ params, client }) => {
    if (params.sessionId !== sessionId || agentArgs.includes("--no-load")) {
      throw new Error("Unexpected session/load");
    }
    loaded = true;
    await client.notify("session/update", {
      sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Replay from agent" } },
    });
    return {};
  })
  .onRequest("session/prompt", async ({ params, client }) => {
    if (params.sessionId !== sessionId) throw new Error("Unexpected session ID");
    function update(event: SessionUpdate) {
      return client.notify("session/update", { sessionId, update: event });
    }
    function message(text: string) {
      return update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    }
    const prompt = params.prompt[0];
    if (prompt?.type !== "text") throw new Error("Expected text prompt");
    if (process.env.FAKE_PROMPT_FILE) {
      await writeFile(process.env.FAKE_PROMPT_FILE, prompt.text, { mode: 0o600 });
    }

    async function permission(kind: "read" | "edit" | "execute" | undefined, reject = true) {
      const { outcome } = await client.request("session/request_permission", {
        sessionId,
        toolCall: { toolCallId: kind ?? "tool-approval", title: "Write a file", kind },
        options: [
          { optionId: "allow-current", name: "Allow", kind: "allow_once" },
          ...(reject ? [{ optionId: "reject-current", name: "Reject", kind: "reject_once" as const }] : []),
        ],
      });
      return outcome.outcome === "selected" ? outcome.optionId : null;
    }

    if (runRole === "lead") {
      if (!mcpServer) throw new Error("No MCP server configured");
      const transport = "command" in mcpServer
        ? new StdioClientTransport({ command: mcpServer.command, args: mcpServer.args })
        : new StreamableHTTPClientTransport(new URL(mcpServer.url));
      const mcp = new Client({ name: "fake-lead", version: "1.0.0" });
      try {
        await mcp.connect(transport);
        async function call(name: string, args: Record<string, unknown> = {}) {
          const result = await mcp.callTool({ name, arguments: args });
          if (result.isError || typeof result.structuredContent !== "object" || result.structuredContent === null) {
            throw new Error(`MCP tool ${name} failed`);
          }
          return result.structuredContent;
        }
        const tools = (await mcp.listTools()).tools.map(tool => tool.name);
        const tasks = prompt.text === "cancel run"
          ? ["cancel first", "cancel second"]
          : prompt.text === "worker quota fail"
            ? ["quota error", "second task"]
            : ["first task\nEdit a tracked file and add a new file.", "second task"];
        const first = await call("delegate", { task: tasks[0] });
        const second = await call("delegate", { task: tasks[1], profileId: "default:other-worker" });
        if (!("workerId" in first) || !("workerId" in second)) throw new Error("Expected worker IDs");
        const before = await call("list_workers");
        await message(JSON.stringify({ tools, first, second, before }) + "\n");
        if (prompt.text !== "lead ends early") {
          const waits = await Promise.all([
            call("wait_worker", { workerId: first.workerId }), call("wait_worker", { workerId: second.workerId }),
          ]);
          await message(JSON.stringify({ waits, after: await call("list_workers") }));
        }
      } finally {
        await mcp.close();
      }
      return { stopReason: "end_turn" };
    }
    if (runRole === "worker") {
      if (prompt.text === "quota error") {
        throw new RequestError(-32000, "You've hit your usage limit — try again at 11:19 PM");
      }
      if (prompt.text !== "second task") {
        if (await permission("edit") === "allow-current") {
          await writeFile("tracked.txt", "worker edit\n");
          await writeFile("new.txt", "worker addition\n");
        }
      }
      await message("Worker reply: ");
      await message(prompt.text);
      return { stopReason: "end_turn" };
    }
    if (runRole === "alpha" || runRole === "beta") {
      if (!prompt.text.includes("Round 2:")) {
        const outcome = runRole === "alpha" ? await permission("edit") : await permission("execute", false);
        await message(`${runRole} round-one answer (${outcome ?? "cancelled"})`);
      } else {
        await message(`${runRole} round-two answer`);
      }
      return { stopReason: "end_turn" };
    }
    if (runRole === "synthesizer") {
      await update({ sessionUpdate: "tool_call", toolCallId: "tool-approval", kind: "read", title: "Read a file" });
      if (await permission(undefined) !== "allow-current") throw new Error("Could not read the snapshot");
      await message("Combined ");
      await message("synthesis.");
      return { stopReason: "end_turn" };
    }
    switch (prompt.text) {
      case "approve": {
        const optionId = await permission(undefined);
        await message(optionId === null ? "approval cancelled" : `selected ${optionId}`);
        break;
      }
      case "cancel": {
        const cancelled = new Promise<void>(resolve => { finishCancellation = resolve; });
        await message("Waiting to be cancelled");
        await cancelled;
        return { stopReason: "cancelled" };
      }
      case "touch feature": {
        const cancelled = new Promise<void>(resolve => { finishCancellation = resolve; });
        await update({
          sessionUpdate: "tool_call", toolCallId: "tool-location", kind: "read", status: "completed",
          title: "Read feature file", locations: [{ path: "src/a/future.ts" }],
        });
        await cancelled;
        return { stopReason: "cancelled" };
      }
      case "inspect": {
        const token = process.env.FAKE_AGENT_TOKEN ?? "";
        await message(token.slice(0, 5));
        await message(token.slice(5));
        await message(` | ${process.env.FAKE_AGENT_LABEL} | ${JSON.stringify(agentArgs)}`);
        break;
      }
      case "exit":
        process.stderr.write(`simulated failure: ${process.env.FAKE_AGENT_TOKEN}\n`);
        process.exit(7);
        break;
      case "fail-acp-quota":
        throw new RequestError(-32000, "You've hit your usage limit — try again at 11:19 PM");
      case "fail-agent-message-quota":
        await message("You've hit your usage limit — try again at 11:19 PM");
        throw new RequestError(-32603, "Internal error");
      case "fail-stderr-429":
        writeSync(2, `HTTP 429 Too Many Requests for ${process.env.FAKE_AGENT_TOKEN}\n`);
        throw new RequestError(-32603, "Internal error");
      case "fail-secret":
        throw new RequestError(-32000, `Upstream auth error with ${process.env.FAKE_AGENT_TOKEN}`);
      case "fail-long":
        throw new RequestError(-32000, `${"x".repeat(470)}${process.env.FAKE_AGENT_TOKEN ?? "secret"}${"y".repeat(100)}`);
      case "resume":
        await message(loaded ? "restored" : "fresh session");
        break;
      default:
        await message("Hello ");
        await message("world");
        await update({
          sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Thinking" },
        });
        await update({
          sessionUpdate: "tool_call", toolCallId: "tool-1", kind: "read", status: "pending",
          title: "Read file", locations: [{ path: "/fake/readme.txt" }],
        });
        await update({
          sessionUpdate: "tool_call_update", toolCallId: "tool-1", status: "completed",
          content: [{ type: "content", content: { type: "text", text: "file content" } }],
        });
        await update({
          sessionUpdate: "plan", entries: [{ content: "Read file", status: "completed", priority: "high" }],
        });
    }
    return { stopReason: "end_turn" };
  })
  .onNotification("session/cancel", ({ params }) => {
    if (params.sessionId !== sessionId) throw new Error("Unexpected session ID");
    finishCancellation?.();
  })
  .connect(ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as unknown as ReadableStream<Uint8Array>,
  ));

await connection.closed;
