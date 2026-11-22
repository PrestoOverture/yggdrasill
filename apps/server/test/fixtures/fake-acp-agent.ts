import {
  AgentApp, ndJsonStream, PROTOCOL_VERSION, type SessionUpdate,
} from "@agentclientprotocol/sdk";
import { writeFile } from "node:fs/promises";
import { Readable, Writable } from "node:stream";

const sessionId = "fake-acp-session";
const agentArgs = Bun.argv.slice(2);
let loaded = false;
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
    switch (prompt.text) {
      case "approve": {
        const { outcome } = await client.request("session/request_permission", {
          sessionId,
          toolCall: { toolCallId: "tool-approval", title: "Write a file" },
          options: [
            { optionId: "allow-current", name: "Allow", kind: "allow_once" },
            { optionId: "reject-current", name: "Reject", kind: "reject_once" },
          ],
        });
        await message(outcome.outcome === "selected" ? `selected ${outcome.optionId}` : "approval cancelled");
        break;
      }
      case "cancel":
        await message("Waiting to be cancelled");
        await new Promise<void>(resolve => { finishCancellation = resolve; });
        return { stopReason: "cancelled" };
      case "touch feature":
        await update({
          sessionUpdate: "tool_call", toolCallId: "tool-location", kind: "read", status: "completed",
          title: "Read feature file", locations: [{ path: "src/a/future.ts" }],
        });
        await new Promise<void>(resolve => { finishCancellation = resolve; });
        return { stopReason: "cancelled" };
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
