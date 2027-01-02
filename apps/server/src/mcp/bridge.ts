import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, CallToolResultSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

async function bridge(url: URL) {
  const info = { name: "yggdrasill", version: "1.0.0" };
  const client = new Client(info);
  const server = new Server(info, { capabilities: { tools: {} } });
  try {
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { redirect: "error" } }));
    server.setRequestHandler(ListToolsRequestSchema, ({ params }, { signal }) =>
      client.listTools(params, { signal }).catch(() => { throw new Error("Could not list Yggdrasill tools"); }));
    server.setRequestHandler(CallToolRequestSchema, ({ params }, { signal }) =>
      client.callTool(params, CallToolResultSchema, {
        // Both take as long as the work does. The server bounds them and ends them on Stop.
        signal, ...((params.name === "wait_worker" || params.name === "run_tests") && { timeout: 2_147_483_647 }),
      }).catch(() => {
        throw new Error("Could not call Yggdrasill tool");
      }));
    const transport = new StdioServerTransport();
    const eof = new Promise<void>(resolve => process.stdin.once("end", resolve));
    await server.connect(transport);
    await eof;
  } finally {
    await Promise.all([server.close(), client.close()]);
  }
}

try {
  await bridge(new URL(process.argv[2]));
} catch {
  console.error("Could not connect the Yggdrasill MCP bridge");
  process.exitCode = 1;
}
