import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { boardSchema, sessionInfoSchema, type Board } from "@ygg/protocol";
import { startServer } from "../src/index.js";
import { openStore } from "../src/store/index.js";

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const bridge = fileURLToPath(new URL("../src/mcp/bridge.ts", import.meta.url));
const draft = {
  featureId: "draft", title: "Draft", samples: [{ id: "sample", layer: "hypothesis" as const, text: "it works" }],
};
const initialBoard: Board = {
  version: 1, rev: 7,
  features: [0, 2, 3].map(col => ({
    id: `card-${col}`, title: `Card ${col}`, slot: { row: 0, col }, confirmed: true,
    paths: [], behaviours: [{ id: "fact", text: "Existing fact", layer: "fact" }], samples: [],
  })),
};

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-mcp-")));
  const projectPath = join(dir, "project");
  const boardFile = join(projectPath, ".yggdrasill/board.json");
  const received = join(dir, "received.json");
  await mkdir(join(projectPath, ".yggdrasill"), { recursive: true });
  await writeFile(boardFile, JSON.stringify(initialBoard));
  await writeFile(join(dir, "agents.json"), JSON.stringify([
    { id: "http", args: [fixture] },
    { id: "stdio", args: [fixture, "--stdio-mcp"] },
    { id: "none", args: [fixture, "--no-mcp"] },
  ].map(agent => ({
    ...agent, name: agent.id, command: process.execPath, env: { FAKE_MCP_CONFIG_FILE: received },
  }))));
  const store = openStore(":memory:");
  const { project } = store.addProject(projectPath);
  const { server, token } = startServer({ store, dataDir: dir, port: 0 });

  function api(method: string, path: string, body?: object) {
    return fetch(new URL(`/api${path}`, server.url), {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const clients: Client[] = [];
  return {
    origin: server.url.origin, projectPath, dir, store,
    readBoard: async () => boardSchema.parse(JSON.parse(await readFile(boardFile, "utf8"))),
    async startAgent(agentId: "http" | "stdio" | "none", projectId = project.id) {
      const response = await api("POST", "/sessions", { projectId, profileId: `default:${agentId}` });
      expect(response.status).toBe(201);
      const session = sessionInfoSchema.parse(await response.json());
      const servers: McpServer[] = JSON.parse(await readFile(received, "utf8"));
      return { id: session.id, servers };
    },
    closeSession: async (id: string) => (await api("DELETE", `/sessions/${id}`)).status,
    async connect(transport: StdioClientTransport | StreamableHTTPClientTransport) {
      const client = new Client({ name: "ygg-mcp-test", version: "1.0.0" });
      clients.push(client);
      await client.connect(transport);
      return client;
    },
    async close() {
      try {
        await Promise.all(clients.map(client => client.close()));
        for (const { id } of store.listSessions()) await api("DELETE", `/sessions/${id}`);
      } finally {
        await server.stop(true);
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

function httpURL(servers: McpServer[]): URL {
  const [spec] = servers;
  expect(servers.length).toBe(1);
  if (!spec || !("type" in spec) || spec.type !== "http") throw new Error("Expected MCP HTTP configuration");
  return new URL(spec.url);
}

function stdioSpec(servers: McpServer[]) {
  const [spec] = servers;
  expect(servers.length).toBe(1);
  if (!spec || !("command" in spec)) throw new Error("Expected MCP stdio configuration");
  return spec;
}

function initialize(url: URL, origin: string) {
  return fetch(url, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }),
  });
}

test("MCP over HTTP lists tools, commits board changes, and returns the current feature on conflict", async () => {
  const h = await harness();
  try {
    const session = await h.startAgent("http");
    const url = httpURL(session.servers);
    const client = await h.connect(new StreamableHTTPClientTransport(url));
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      "bind_sample", "no_semantic_change", "set_mapping", "upsert_feature",
    ]);
    for (const { inputSchema } of tools) expect(inputSchema.required).toContain("expectedRev");

    const upsert = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    const afterUpsert = await h.readBoard();
    expect(afterUpsert.rev).toBe(8);
    expect(afterUpsert.features.at(-1)).toMatchObject({ id: draft.featureId, title: draft.title, samples: draft.samples });
    expect(upsert.structuredContent).toEqual({ rev: 8, feature: afterUpsert.features.at(-1) });
    expect(upsert.isError).toBe(false);

    const binding = { featureId: draft.featureId, sampleId: "sample", test: { file: "check.test.ts", name: "it works" } };
    await writeFile(join(h.projectPath, binding.test.file), 'test("it works", () => {});');
    const bind = await client.callTool({ name: "bind_sample", arguments: { ...binding, expectedRev: 8 } });
    const afterBind = await h.readBoard();
    const feature = afterBind.features.at(-1);
    expect(afterBind.rev).toBe(9);
    expect(feature?.samples).toEqual([{
      ...draft.samples[0], test: { ...binding.test, bodyHash: expect.stringMatching(/^[a-f0-9]{12}$/) },
    }]);
    expect(bind.structuredContent).toEqual({ rev: 9, feature });
    expect(bind.isError).toBe(false);

    const stale = await client.callTool({
      name: "upsert_feature", arguments: { ...draft, title: "Stale title", expectedRev: 8 },
    });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toEqual({ error: "Revision mismatch", rev: 9, feature });
    expect(await h.readBoard()).toEqual(afterBind);

    const unknown = new URL(`/mcp/${"0".repeat(64)}`, h.origin);
    expect((await initialize(unknown, h.origin)).status).toBe(401);
    expect((await initialize(url, "https://foreign.example")).status).toBe(403);
    expect(await h.closeSession(session.id)).toBe(204);
    expect((await initialize(url, h.origin)).status).toBe(401);
  } finally {
    await h.close();
  }
});

test("board tools allocate the first free slot, reject protected fields, and serialize competing writes", async () => {
  const h = await harness();
  try {
    const first = httpURL((await h.startAgent("http")).servers);
    const second = httpURL((await h.startAgent("http")).servers);
    expect(first.pathname !== second.pathname).toBe(true);
    const client = await h.connect(new StreamableHTTPClientTransport(first));
    const other = await h.connect(new StreamableHTTPClientTransport(second));
    for (const fields of [{ slot: { row: 3, col: 3 } }, { confirmed: true }]) {
      const result = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7, ...fields } });
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{
        type: "text", text: expect.stringContaining(Object.keys(fields)[0]),
      }]);
    }
    expect(await h.readBoard()).toEqual(initialBoard);

    for (const [index, slot] of [{ row: 0, col: 1 }, { row: 1, col: 0 }].entries()) {
      const result = await client.callTool({
        name: "upsert_feature", arguments: { ...draft, featureId: `draft-${index}`, expectedRev: 7 + index },
      });
      expect(result.isError).toBe(false);
      expect((await h.readBoard()).features.at(-1)).toMatchObject({ slot, confirmed: false });
    }

    const target = { featureId: "draft-0", expectedRev: 9 };
    const mapping = { name: "set_mapping", arguments: { ...target, paths: ["src"] } };
    const results = await Promise.all([client.callTool(mapping), other.callTool(mapping)]);
    expect(results.map(result => result.isError).sort()).toEqual([false, true]);
    const afterMapping = await h.readBoard();
    expect(afterMapping.rev).toBe(10);
    expect(afterMapping.features.find(feature => feature.id === target.featureId)?.paths).toEqual(["src"]);
    const ack = await client.callTool({ name: "no_semantic_change", arguments: { ...target, expectedRev: 10 } });
    expect(ack.isError).toBe(false);
    expect(await h.readBoard()).toEqual({ ...afterMapping, rev: 11 });
  } finally {
    await h.close();
  }
});

test("board tools preserve facts and keep project-relative paths inside the selected repository", async () => {
  const h = await harness();
  try {
    const otherProjectPath = join(h.dir, "other-project");
    await mkdir(otherProjectPath);
    const { project } = h.store.addProject(otherProjectPath);
    const url = httpURL((await h.startAgent("http", project.id)).servers);
    const client = await h.connect(new StreamableHTTPClientTransport(url));
    const created = await client.callTool({
      name: "upsert_feature", arguments: { ...draft, expectedRev: 0 },
    });
    expect(created.isError).toBe(false);
    const otherBoard = boardSchema.parse(await Bun.file(join(otherProjectPath, ".yggdrasill/board.json")).json());
    expect(otherBoard.rev).toBe(1);
    expect(await h.readBoard()).toEqual(initialBoard);

    const outside = join(h.dir, "outside");
    await mkdir(outside);
    await symlink(outside, join(otherProjectPath, "link"));
    const target = { featureId: draft.featureId, expectedRev: 1 };
    const badMapping = await client.callTool({
      name: "set_mapping", arguments: { ...target, paths: ["link/src"] },
    });
    const badBinding = await client.callTool({
      name: "bind_sample", arguments: { ...target, sampleId: "sample", test: { file: "../outside/file.ts", name: "test" } },
    });
    expect(badMapping.isError).toBe(true);
    expect(badBinding.isError).toBe(true);

    const main = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const fact = await main.callTool({
      name: "upsert_feature",
      arguments: { featureId: "card-0", expectedRev: 7, title: "Card 0",
        behaviours: [{ id: "fact", layer: "hypothesis", text: "Overwrite fact" }] },
    });
    expect(fact.structuredContent).toEqual({ error: "Fact entries cannot be edited" });
    expect(await h.readBoard()).toEqual(initialBoard);
  } finally {
    await h.close();
  }
});

test("the stdio bridge forwards tool listing and a tool call to the same HTTP server", async () => {
  const h = await harness();
  try {
    const { command, args } = stdioSpec((await h.startAgent("stdio")).servers);
    const client = await h.connect(new StdioClientTransport({ command, args, cwd: h.projectPath, stderr: "pipe" }));
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain("upsert_feature");
    const result = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    expect(result.isError).toBe(false);
    expect((await h.readBoard()).rev).toBe(8);
    const http = await h.connect(new StreamableHTTPClientTransport(new URL(args[1])));
    const ack = await http.callTool({
      name: "no_semantic_change", arguments: { featureId: draft.featureId, expectedRev: 8 },
    });
    expect(ack.isError).toBe(false);
    expect((await h.readBoard()).rev).toBe(9);
  } finally {
    await h.close();
  }
});

test("ACP session/new receives HTTP, stdio, or no Yggdrasill server according to capabilities", async () => {
  const h = await harness();
  try {
    const url = httpURL((await h.startAgent("http")).servers);
    expect(url.origin).toBe(h.origin);
    expect(/^\/mcp\/[a-f0-9]{64}$/.test(url.pathname)).toBe(true);

    const stdio = stdioSpec((await h.startAgent("stdio")).servers);
    expect(stdio.command).toBe(process.execPath);
    expect(stdio.args[0]).toBe(bridge);
    expect(stdio.args.length).toBe(2);
    expect(new URL(stdio.args[1]).origin).toBe(h.origin);
    expect((await h.startAgent("none")).servers.length).toBe(0);
  } finally {
    await h.close();
  }
});
