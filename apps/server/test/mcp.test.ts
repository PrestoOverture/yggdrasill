import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer as BoardMcpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { randomUUID } from "node:crypto";
import {
  arrangeGraphPlaces, type AgentCapabilities, boardSchema, boardViewSchema, compileBoardScene, sessionInfoSchema, type Board, type Relation,
} from "@ygg/protocol";
import { loadBoard, readBoardSource } from "../src/board/files.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { parseJUnit } from "../src/board/junit.js";
import { createBoardSampleScene } from "../src/board/scene-sample.js";
import { boardStatePath, updateBoardState } from "../src/board/state.js";
import { makeBoardVerification } from "../src/board/verification.js";
import { createBoardView } from "../src/board/view.js";
import { startServer } from "../src/index.js";
import { falsificationRecord } from "../src/m8/falsification.js";
import { registerBoardReadTool, registerBoardTools } from "../src/mcp/board-tools.js";
import { createMcpService } from "../src/mcp/server.js";
import { coordinatorProfiles, registerTaskTools } from "../src/mcp/task-tools.js";
import type { M8Engine } from "../src/m8/index.js";
import type { Profiles } from "../src/profiles/store.js";
import { createSnapshotWorktree } from "../src/orchestration/worktrees.js";
import { openStore } from "../src/store/index.js";
import { testAgentEnvironment } from "./fixtures/server-env.js";
import { isolateServerTemp } from "./fixtures/temp-root.js";

setDefaultTimeout(20_000); // Many Git commands per test, next to other suites.

isolateServerTemp();

// Inspect raw stored bytes (including legacy fields), without the loadBoard migrations.
function storedBoard(file: string) {
  const text = () => readBoardSource(dirname(dirname(file)));
  return { text, json: async () => JSON.parse(await text()) };
}

const fixture = fileURLToPath(new URL("./fixtures/fake-acp-agent.ts", import.meta.url));
const bridge = fileURLToPath(new URL("../src/mcp/bridge.ts", import.meta.url));
const draft = {
  featureId: "draft", title: "Draft", samples: [{ id: "sample", layer: "hypothesis" as const, text: "it works" }],
};
const initialBoard: Board & { branches: NonNullable<Board["branches"]> } = {
  version: 1, rev: 7, branches: [],
  features: [0, 2, 3].map(col => ({
    id: `card-${col}`, title: `Card ${col}`, slot: { row: 0, col },
    paths: [], behaviours: [{ id: "fact", text: "Existing fact", layer: "fact" }], samples: [],
  })),
};

function migratedInitialFeatures(features = initialBoard.features) {
  return features.map(({ slot, ...feature }, place) => ({
    ...feature, branchId: "_unsorted", place,
    samples: feature.samples.map((sample, index) => ({ ...sample, place: index })),
  }));
}

async function harness() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-mcp-")));
  const projectPath = join(dir, "project");
  const boardFile = join(projectPath, ".yggdrasill/board.json");
  const received = join(dir, "received.json");
  await mkdir(join(projectPath, ".yggdrasill"), { recursive: true });
  await gitLine(projectPath, "init", "--quiet", "--template=");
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
  const { server, token } = startServer({ store, agentEnvironment: testAgentEnvironment, dataDir: dir, port: 0 });

  function api(method: string, path: string, body?: object) {
    return fetch(new URL(`/api${path}`, server.url), {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const clients: Client[] = [];
  const readMcpConfig = async (): Promise<McpServer[]> => JSON.parse(await readFile(received, "utf8"));
  return {
    origin: server.url.origin, project, projectPath, dir, store, api, readMcpConfig,
    readBoard: async () => boardSchema.parse(JSON.parse(await storedBoard(boardFile).text())),
    async startAgent(agentId: "http" | "stdio" | "none", projectId = project.id) {
      const response = await api("POST", "/sessions", { projectId, profileId: `default:${agentId}` });
      expect(response.status).toBe(201);
      const session = sessionInfoSchema.parse(await response.json());
      return { id: session.id, servers: await readMcpConfig() };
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

async function commitBoardFixture(root: string) {
  await gitLine(root, "init", "--quiet", "--template=");
  await gitLine(root, "add", "-A");
  return commitFixture(root, "Initial board");
}

async function commitFixture(root: string, message: string) {
  await gitLine(root, "-c", "user.name=MCP fixture", "-c", "user.email=mcp@example.test", "-c", "commit.gpgsign=false",
    "commit", "--quiet", "-m", message);
  return gitLine(root, "rev-parse", "HEAD");
}

async function withTrustBoard(
  features: (Board["features"][number] & { confirmed: boolean })[],
  run: (context: {
    client: Client;
    root: string;
    boardFile: string;
    scene: () => Promise<ReturnType<typeof compileBoardScene>>;
  }) => Promise<void>,
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-trust-board-")));
  const boardFile = join(root, ".yggdrasill", "board.json");
  const server = new BoardMcpServer({ name: "board", version: "1.0.0" });
  const client = new Client({ name: "ygg-mcp-test", version: "1.0.0" });
  try {
    await mkdir(join(root, ".yggdrasill"));
    await gitLine(root, "init", "--quiet", "--template=");
    await writeFile(boardFile, JSON.stringify({ version: 1, rev: 7, features }));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    registerBoardReadTool(server, root);
    registerBoardTools(server, { projectPath: root });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    await run({
      root, boardFile, client,
      scene: async () => compileBoardScene(await createBoardView(root, await loadBoard(root), { runs: [] }, new Map())),
    });
  } finally {
    await client.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}

const legacyCard = {
  id: "card", title: "Card", slot: { row: 0, col: 0 }, confirmed: true, paths: [],
  behaviours: [], samples: [],
};

const evidencePath = "src/policy.py";
const literalPath = ":(glob)*.py";
const policyQuote = 'POLICY = "[strict].*"';
const fallbackQuote = 'FALLBACK = "deny-by-default"';
const policySource = `${policyQuote}\n${fallbackQuote}\n# Policy configuration\n`;
const featureIds = ["plugins", "policy", "reports", "export"];
const pluginRelation: Relation = {
  featureId: "plugins", reliesOn: "policy", text: "Plugins apply the configured policy before running.",
  evidence: [{ path: evidencePath, quote: policyQuote }],
};
const reverseRelation: Relation = {
  ...pluginRelation, featureId: "policy", reliesOn: "plugins",
  text: "Policy checks use the plugin eligibility state.",
};
const reportRelation: Relation = {
  ...pluginRelation, featureId: "reports", reliesOn: "export", text: "Reports use the export format.",
};

function withRelationBoard(run: Parameters<typeof withTrustBoard>[1]) {
  const features = featureIds.map(id => ({ ...legacyCard, id, title: id }));
  return withTrustBoard(features, async context => {
    await mkdir(join(context.root, "src"));
    await writeFile(join(context.root, evidencePath), policySource);
    await writeFile(join(context.root, literalPath), policySource);
    await commitBoardFixture(context.root);
    await run(context);
  });
}

test("the first relation batch arranges its final board and later writes keep Graph positions", async () => {
  await withRelationBoard(async ({ client, root, boardFile, scene }) => {
    const file = storedBoard(boardFile);
    const stored = async (): Promise<Board> => file.json();
    const cells = async () => Object.fromEntries((await scene()).graph.nodes.map(({ featureId, cell }) => [featureId, cell]));
    const call = async (name: string, expectedRev: number, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: { expectedRev, ...args } });
      expect(result.isError, name).toBe(false);
      expect(result.structuredContent).toMatchObject({ rev: expectedRev + 1 });
    };

    expect(await cells()).toEqual({
      export: { col: 0, row: 0 }, plugins: { col: 1, row: 0 }, policy: { col: 2, row: 0 }, reports: { col: 3, row: 0 },
    });
    await call("set_board_meta", 7, { trunk: "The board has no relations yet." });
    expect(await stored()).not.toHaveProperty("graphPlaces");
    await call("apply_board_changes", 8, { changes: [
      { op: "upsert_relation", ...pluginRelation },
      { op: "upsert_branch", branchId: "release", name: "Release" },
      { op: "upsert_feature", featureId: "new", title: "New", branchId: "release" },
      { op: "upsert_relation", ...reportRelation, featureId: "new" },
    ] });
    const first = await stored();
    const { graphPlaces, ...noPlaces } = first;
    if (!graphPlaces) throw new Error("The first relation write did not persist Graph places");
    expect(graphPlaces).toEqual(arrangeGraphPlaces(first));
    expect(Object.keys(graphPlaces)).toHaveLength(5);
    expect(await cells()).toEqual(graphPlaces);

    // A separate branch has no local Board yet. Seed its legacy checkout.
    await gitLine(root, "switch", "-c", "legacy-graph");
    await Bun.write(boardFile, JSON.stringify(noPlaces));
    await commitBoardFixture(root);
    expect(await cells()).toEqual(graphPlaces);
    expect(await stored()).not.toHaveProperty("graphPlaces");
    await call("set_board_meta", 9, { language: "en" });
    expect((await stored()).graphPlaces).toEqual(graphPlaces);

    const stable = async () => {
      expect((await stored()).graphPlaces).toEqual(graphPlaces);
      expect(await cells()).toEqual(graphPlaces);
    };
    await call("upsert_relation", 10, reverseRelation);
    await stable();
    await call("upsert_relation", 11, { ...pluginRelation, text: "Plugins now consult policy before loading." });
    await stable();
    const persisted = await file.text();
    await writeFile(join(root, evidencePath), "# No quote remains\n");
    expect((await scene()).graph.edges.every(edge => !edge.verified)).toBe(true);
    await stable();
    expect(await file.text()).toBe(persisted);

    const { featureId, reliesOn } = pluginRelation;
    await call("remove_relation", 12, { featureId, reliesOn });
    await stable();
    await call("upsert_feature", 13, { featureId, title: "Plugins", branchId: "release" });
    await stable();
    await call("upsert_feature", 14, { featureId, title: "Plugin eligibility" });
    await stable();
    await call("upsert_feature", 15, { featureId, title: "Plugin eligibility", samples: [
      { id: "check", text: "Preserves eligibility", layer: "intent" },
    ] });
    await stable();
    await call("apply_board_changes", 16, { changes: [
      { op: "remove_relation", featureId: "new", reliesOn: "export" },
      { op: "remove_relation", featureId: reliesOn, reliesOn: featureId },
    ] });
    expect(await stored()).not.toHaveProperty("relations");
    expect((await scene()).graph.empty).not.toBeNull();
    await stable();

    // Without relations a new feature is still stored, so a later one with a smaller ID cannot displace it.
    await call("upsert_feature", 17, { featureId: "zeta", title: "Zeta", branchId: "release" });
    const { zeta } = (await stored()).graphPlaces!;
    expect(await cells()).toEqual({ ...graphPlaces, zeta });
    await call("upsert_feature", 18, { featureId: "alpha", title: "Alpha", branchId: "release" });
    expect((await stored()).graphPlaces).toMatchObject({ ...graphPlaces, zeta });
  });
  // Twelve Board writes, each a real Git commit of about ten process rounds (~1.7 s in all on an idle machine).
  // Spawn latency multiplies while other suites run, so the 5 s default is too tight for this test.
}, 20_000);

test("hand-edited Graph cells repair in board and ID order, and clients cannot set positions via MCP", async () => {
  await withRelationBoard(async ({ client, root, boardFile, scene }) => {
    const file = storedBoard(boardFile);
    const initial = await file.json();
    const handEdited = {
      ...initial, graphPlaces: {
        plugins: { col: 2, row: 1 }, export: { col: 2, row: 1 }, policy: { col: "0", row: 0 },
        reports: { col: 0, row: 200 }, unknown: { col: 2, row: 0 },
      },
    };
    await Bun.write(boardFile, JSON.stringify(handEdited));
    await commitBoardFixture(root);
    const expected = {
      plugins: { col: 2, row: 1 }, export: { col: 2, row: 0 }, policy: { col: 1, row: 0 }, reports: { col: 1, row: 1 },
    };
    expect(Object.fromEntries((await scene()).graph.nodes.map(({ featureId, cell }) => [featureId, cell]))).toEqual(expected);
    expect(await file.json()).toEqual(handEdited);

    const { tools } = await client.listTools();
    expect(tools.some(tool => tool.name.includes("rearrange"))).toBe(false);
    const newFeature = { featureId: "new", title: "New feature" };
    for (const [name, args] of [
      ["upsert_feature", { ...newFeature, graphPlaces: {} }],
      ["upsert_relation", { ...pluginRelation, graphPlaces: {} }],
      ["apply_board_changes", { graphPlaces: {}, changes: [{ op: "upsert_feature", ...newFeature }] }],
      ["apply_board_changes", { changes: [{ op: "upsert_feature", ...newFeature, graphPlaces: {} }] }],
    ] as const) {
      const rejected = await client.callTool({ name, arguments: { expectedRev: 7, ...args } });
      expect(rejected.isError, name).toBe(true);
      expect(await file.json()).toEqual(handEdited);
    }

    const linked = { ...pluginRelation, featureId: "new", reliesOn: "plugins" };
    const added = await client.callTool({ name: "apply_board_changes", arguments: { expectedRev: 7, changes: [
      { op: "upsert_feature", ...newFeature }, { op: "upsert_relation", ...linked },
    ] } });
    expect(added.isError).toBe(false);
    const withNew = { ...expected, new: { col: 3, row: 1 } };
    expect((await file.json()).graphPlaces).toEqual(withNew);
    const removed = await client.callTool({ name: "remove_feature", arguments: { expectedRev: 8, featureId: "policy" } });
    expect(removed.isError).toBe(false);
    const { policy, ...remaining } = withNew;
    expect((await file.json()).graphPlaces).toEqual(remaining);
  });
});

test("MCP writes, replaces, reads and removes ordered relations in standalone calls and batches", async () => {
  await withRelationBoard(async ({ client, boardFile }) => {
    const { tools } = await client.listTools();
    for (const name of ["upsert_relation", "remove_relation", "apply_board_changes"]) {
      const description = tools.find(tool => tool.name === name)?.description;
      expect(description).toContain("featureId relies on reliesOn");
      expect(description).toContain("naming the behaviour");
      expect(description).toMatch(/1–3 verbatim.*quotes.*tracked.*files/);
    }

    const upsert = (relation: Relation, expectedRev: number) =>
      client.callTool({ name: "upsert_relation", arguments: { ...relation, expectedRev } });
    const stored = async () => boardSchema.parse(JSON.parse(await storedBoard(boardFile).text()));
    const { featureId, reliesOn } = pluginRelation;
    const pair = { featureId, reliesOn };
    const remove = (expectedRev: number) => client.callTool({
      name: "remove_relation", arguments: { ...pair, expectedRev },
    });

    const created = await upsert({ ...pluginRelation, text: `  ${pluginRelation.text}  ` }, 7);
    expect(created.isError).toBe(false);
    expect(created.structuredContent).toEqual({ rev: 8, applied: 1 });
    expect(await stored()).toMatchObject({ version: 1, rev: 8, relations: [pluginRelation] });

    const replacement: Relation = {
      ...pluginRelation, text: "Plugins fall back to the default policy.",
      evidence: [{ path: literalPath, quote: fallbackQuote }],
    };
    const batch = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 8, changes: [
        { op: "upsert_relation", ...replacement },
        { op: "upsert_relation", ...reverseRelation },
      ] },
    });
    expect(batch.isError).toBe(false);
    expect(batch.structuredContent).toEqual({ rev: 9, applied: 2 });
    const bytes = await storedBoard(boardFile).text();
    const read = await client.callTool({ name: "get_board" });
    expect(read.isError).toBe(false);
    const relations = [replacement, reverseRelation].map(relation => ({
      ...relation, verified: true, evidence: relation.evidence.map(item => ({ ...item, found: true })),
    }));
    expect(read.structuredContent).toEqual(expect.objectContaining({ relations }));
    for (const conflict of [await upsert(pluginRelation, 8), await remove(8)]) {
      expect(conflict.isError).toBe(true);
      expect(conflict.structuredContent).toEqual({ error: "Revision mismatch", rev: 9,
        read: expect.stringContaining("get_board(") });
    }
    const staleBatch = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 8, changes: [{ op: "remove_relation", ...pair }] },
    });
    expect(staleBatch.isError).toBe(true);
    expect(staleBatch.structuredContent).toMatchObject({ error: "Revision mismatch", rev: 9 });
    expect(await storedBoard(boardFile).text()).toBe(bytes);

    expect((await remove(9)).structuredContent).toEqual({ rev: 10, applied: 1 });
    expect((await stored()).relations).toEqual([reverseRelation]);
    const removedLast = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 10, changes: [
        { op: "remove_relation", featureId: reliesOn, reliesOn: featureId },
      ] },
    });
    expect(removedLast.isError).toBe(false);
    expect(removedLast.structuredContent).toEqual({ rev: 11, applied: 1 });
    const withoutRelations = await storedBoard(boardFile).text();
    expect(withoutRelations).not.toContain('"relations"');
    const missing = await remove(11);
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent).toEqual({ error: "Relation not found", status: 404 });
    expect(await storedBoard(boardFile).text()).toBe(withoutRelations);
  });
});

test("Invalid relation writes return status 400 and leave board bytes and revision unchanged", async () => {
  await withRelationBoard(async ({ client, root, boardFile }) => {
    const longQuote = "q".repeat(201);
    const shortQuote = "a b c d e f g";
    await writeFile(join(root, evidencePath), policySource + shortQuote + "\n" + longQuote + "\n");
    await writeFile(join(root, "large.py"), policySource + "x".repeat(1024 * 1024));
    await writeFile(join(root, "untracked.py"), policySource);
    await symlink(evidencePath, join(root, "indexed-link.py"));
    await mkdir(join(root, "nested"));
    await writeFile(join(root, "nested/policy.py"), policySource);
    await writeFile(join(root, "-policy.py"), policySource);
    await gitLine(root, "add", "--", "large.py", "indexed-link.py", "nested/policy.py", "-policy.py");
    await rm(join(root, "nested"), { recursive: true });
    await symlink("src", join(root, "nested"), "dir");
    await rm(join(root, "-policy.py"));
    await symlink(evidencePath, join(root, "-policy.py"));

    const initial = await storedBoard(boardFile).text();
    const cases: [string, Partial<Relation>][] = [
      ["unknown source", { featureId: "missing" }],
      ["unknown target", { reliesOn: "missing" }],
      ["self-relation", { reliesOn: pluginRelation.featureId }],
      ["empty sentence", { text: "" }],
      ["whitespace-only sentence", { text: "   " }],
      ["over-long sentence", { text: "x".repeat(121) }],
      ["multiline sentence", { text: "First line.\nSecond line." }],
      ["trailing newline", { text: "One line.\n" }],
      ["no evidence", { evidence: [] }],
      ["four evidence items", { evidence: Array(4).fill(pluginRelation.evidence[0]) }],
    ];
    for (const quote of [shortQuote, longQuote, `${policyQuote}\n${fallbackQuote}`, "POLICY = .+"]) {
      cases.push([`invalid quote ${JSON.stringify(quote)}`, { evidence: [{ path: evidencePath, quote }] }]);
    }
    for (const path of [
      "untracked.py", "indexed-link.py", "nested/policy.py", "-policy.py",
      "../policy.py", "src/../src/policy.py", join(root, evidencePath), "large.py",
      ":(glob)src/*.py", "src/*.py", "src",
    ]) {
      cases.push([`invalid path ${path}`, { evidence: [{ path, quote: policyQuote }] }]);
    }
    for (const [label, patch] of cases) {
      const rejected = await client.callTool({
        name: "upsert_relation", arguments: { ...pluginRelation, ...patch, expectedRev: 7 },
      });
      expect(rejected.isError, label).toBe(true);
      const error = patch.evidence?.length === 1 ? expect.stringContaining(patch.evidence[0].path) : expect.any(String);
      expect(rejected.structuredContent, label).toEqual({ status: 400, error });
      expect(await storedBoard(boardFile).text(), label).toBe(initial);
    }
    for (const arguments_ of [
      { ...pluginRelation, layer: "inference" },
      { ...pluginRelation, verified: true },
      { ...pluginRelation, evidence: [{ ...pluginRelation.evidence[0], found: true }] },
    ]) {
      const rejected = await client.callTool({
        name: "upsert_relation", arguments: { ...arguments_, expectedRev: 7 },
      });
      expect(rejected.isError).toBe(true);
      expect(await storedBoard(boardFile).text()).toBe(initial);
    }

    const batch = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 7, changes: [
        { op: "upsert_feature", featureId: "new", title: "New feature" },
        { op: "upsert_relation", ...pluginRelation, featureId: "new" },
        { op: "upsert_relation", ...reverseRelation, evidence: [{ path: "untracked.py", quote: policyQuote }] },
      ] },
    });
    expect(batch.isError).toBe(true);
    expect(batch.structuredContent).toEqual({ error: "Invalid board changes", errors: [
      { index: 2, op: "upsert_relation", status: 400, error: expect.stringContaining("untracked.py") },
    ] });
    expect(await storedBoard(boardFile).text()).toBe(initial);
  });
});

test("Relation freshness uses current tracked working-tree quotes and recovers without a board write", async () => {
  await withRelationBoard(async ({ client, root, boardFile }) => {
    const relation: Relation = {
      ...pluginRelation,
      evidence: [...pluginRelation.evidence, { path: `./${evidencePath}`, quote: fallbackQuote },
        { path: literalPath, quote: policyQuote }],
    };
    const upsert = await client.callTool({ name: "upsert_relation", arguments: { ...relation, expectedRev: 7 } });
    expect(upsert.isError).toBe(false);
    const persisted = await storedBoard(boardFile).text();
    expect(JSON.parse(persisted).relations).toEqual([relation]);

    async function checkFreshness(...flags: boolean[]) {
      const view = boardViewSchema.parse(await createBoardView(root, await loadBoard(root), { runs: [] }, new Map()));
      const expected = { ...relation, verified: flags.every(Boolean),
        evidence: relation.evidence.map((item, index) => ({ ...item, found: flags[index] })) };
      expect(view.boardRev).toBe(8);
      expect(view.relations).toEqual([expected]);
      const read = await client.callTool({ name: "get_board" });
      expect(read.isError).toBe(false);
      expect(read.structuredContent).toEqual(expect.objectContaining({ relations: [expected] }));
      expect(await storedBoard(boardFile).text()).toBe(persisted);
    }

    const file = join(root, evidencePath);
    await checkFreshness(true, true, true);
    const unrelatedEdit = policySource.replace("# Policy configuration", "# Comment for future maintainers");
    await writeFile(file, unrelatedEdit);
    await checkFreshness(true, true, true);
    await gitLine(root, "add", "--", evidencePath);
    await commitFixture(root, "Edit an unrelated line");
    await checkFreshness(true, true, true);

    await writeFile(file, unrelatedEdit.replace("[strict].*", "permissive"));
    await checkFreshness(false, true, true);
    await writeFile(file, unrelatedEdit);
    await checkFreshness(true, true, true);

    await rm(file);
    await checkFreshness(false, false, true);
    await writeFile(file, policySource);
    await checkFreshness(true, true, true);
    await gitLine(root, "rm", "--cached", "--", evidencePath);
    await checkFreshness(false, false, true);
    await gitLine(root, "add", "--", evidencePath);
    await checkFreshness(true, true, true);

    await rm(file);
    await symlink(fileURLToPath(import.meta.url), file);
    await checkFreshness(false, false, true);
  });
});

test("Relation lifecycle prunes hand-edited pairs, keeps feature edits, and filters by either endpoint", async () => {
  await withRelationBoard(async ({ client, root, boardFile }) => {
    const stored = async () => JSON.parse(await storedBoard(boardFile).text()) as Board;
    const handEdited: Board = {
      ...await stored(),
      relations: [
        { ...pluginRelation, reliesOn: "unknown" }, pluginRelation, reverseRelation,
        { ...pluginRelation, reliesOn: "plugins" }, { ...pluginRelation, text: "Duplicate pair." }, reportRelation,
      ],
    };
    const bytes = JSON.stringify(handEdited);
    await writeFile(boardFile, bytes);
    await commitBoardFixture(root);
    const read = async (featureId?: string) => {
      const result = await client.callTool({ name: "get_board", arguments: featureId ? { featureId } : {} });
      expect(result.isError).toBe(false);
      return result.structuredContent;
    };
    const verified = (relation: Relation) => ({
      ...relation, verified: true, evidence: relation.evidence.map(item => ({ ...item, found: true })),
    });
    const live = [pluginRelation, reverseRelation, reportRelation];
    expect(await read()).toEqual(expect.objectContaining({ relations: live.map(verified) }));
    expect(await read("plugins")).toEqual(expect.objectContaining({ relations: [pluginRelation, reverseRelation].map(verified) }));
    expect(await read("reports")).toEqual(expect.objectContaining({ relations: [verified(reportRelation)] }));
    expect(await storedBoard(boardFile).text()).toBe(bytes);

    const write = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 7, changes: [
        { op: "upsert_branch", branchId: "tools", name: "Tools" },
        { op: "upsert_feature", featureId: "plugins", title: "Extensions", branchId: "tools" },
        { op: "upsert_branch", branchId: "tools", name: "Integrations" },
        { op: "set_mapping", featureId: "plugins", paths: [evidencePath] },
      ] },
    });
    expect(write.isError).toBe(false);
    expect(await stored()).toMatchObject({ rev: 8, relations: live });
    expect((await loadBoard(root)).features.find(feature => feature.id === "plugins")).toMatchObject({
      title: "Extensions", branchId: "tools", paths: [evidencePath],
    });

    const removal = await client.callTool({ name: "remove_feature", arguments: { featureId: "policy", expectedRev: 8 } });
    expect(removal.isError).toBe(false);
    expect(removal.structuredContent).toEqual({ rev: 9, applied: 1 });
    expect(await stored()).toMatchObject({ rev: 9, relations: [reportRelation] });
    expect(await read("plugins")).toEqual(expect.objectContaining({ relations: [] }));

    const recreate = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 9, changes: [
        { op: "remove_feature", featureId: "reports" },
        { op: "upsert_feature", featureId: "reports", title: "Recreated reports" },
      ] },
    });
    expect(recreate.isError).toBe(false);
    expect((await stored()).rev).toBe(10);
    expect(await storedBoard(boardFile).text()).not.toContain('"relations"');
  });
});

const expectedOutcome = { id: "intent", text: "Expected outcome", layer: "intent" } as const;

function sampleDraft(id: string) {
  return { ...expectedOutcome, id };
}

async function storedSamplePlaces(boardFile: string, featureId = legacyCard.id) {
  const stored: Board = await storedBoard(boardFile).json();
  return stored.features.find(feature => feature.id === featureId)?.samples.map(({ id, place }) => [id, place]);
}

test("row spans derive before the first write and survive removal of a legacy tail", async () => {
  const samples = Array.from({ length: 49 }, (_, index) => sampleDraft(String(index)));
  await withTrustBoard([legacyCard, { ...legacyCard, id: "tail", slot: { row: 0, col: 1 }, samples }],
    async ({ client, root, boardFile, scene }) => {
      expect((await loadBoard(root)).rowSpans).toEqual({ _unsorted: [1, 2] });
      expect(await storedBoard(boardFile).json()).not.toHaveProperty("rowSpans");
      await commitBoardFixture(root);
      const result = await client.callTool({
        name: "remove_feature", arguments: { expectedRev: 7, featureId: "tail" },
      });
      expect(result.isError).toBe(false);
      expect(await storedBoard(boardFile).json()).toMatchObject({ rev: 8, rowSpans: { _unsorted: [1, 2] } });
      // Unsorted keeps its retained tail while it has a feature, and disappears once it is empty.
      expect((await scene()).map.branches).toMatchObject([{ branchId: "_unsorted" }]);
      const empty = await client.callTool({
        name: "remove_feature", arguments: { expectedRev: 8, featureId: legacyCard.id },
      });
      expect(empty.isError).toBe(false);
      expect((await scene()).map).toMatchObject({ branches: [], features: [], freePlaces: [] });
      expect(await storedBoard(boardFile).json()).toMatchObject({ rev: 9, rowSpans: { _unsorted: [] } });
    });
});

test("upsert_feature expands a wrapped place and remove_item keeps its allocation", async () => {
  const samples = Array.from({ length: 48 }, (_, index) => sampleDraft(String(index)));
  const neighbour = { ...legacyCard, id: "next", slot: { row: 0, col: 1 }, samples: [sampleDraft("next")] };
  await withTrustBoard([{ ...legacyCard, samples }, neighbour], async ({ client, root, boardFile, scene }) => {
    await commitBoardFixture(root);
    const before = await scene();
    expect(before.map.features[1].rect.y).toBe(1.5);
    const wrap = await client.callTool({
      name: "upsert_feature", arguments: {
        expectedRev: 7, featureId: legacyCard.id, title: legacyCard.title, samples: [sampleDraft("last")],
      },
    });
    expect(wrap.isError).toBe(false);
    expect(await storedBoard(boardFile).json()).toMatchObject({ rowSpans: { _unsorted: [2, 1] } });
    const wrapped = await scene();
    expect(wrapped.map.features[1].rect.y).toBe(3);
    expect(wrapped.map.features[0].samples.at(-1)).toMatchObject({ place: 48, point: { x: 17.75, y: 1.95 } });
    const remove = await client.callTool({
      name: "remove_item", arguments: { expectedRev: 8, featureId: legacyCard.id, itemId: "last", kind: "sample" },
    });
    expect(remove.isError).toBe(false);
    expect(await storedBoard(boardFile).json()).toMatchObject({ rev: 9, rowSpans: { _unsorted: [2, 1] } });
    const after = await scene();
    expect(after.map.bounds).toEqual(wrapped.map.bounds);
    expect(after.map.features[0].samples).toEqual(before.map.features[0].samples);
    expect(after.map.features[1].samples).toEqual(wrapped.map.features[1].samples);
  });
});

test("apply_board_changes repairs invalid stored row spans, preserves valid spans and persists an append", async () => {
  await withTrustBoard([], async ({ client, root, boardFile }) => {
    const stored = {
      version: 1, rev: 7,
      branches: ["work", "empty", "__proto__"].map(id => ({ id, name: id })),
      rowSpans: Object.fromEntries([
        ["work", [0, -3, 1.5, "bad", 3, null]], ["empty", false], ["__proto__", [2]], ["unknown", [5]],
      ]),
      features: [{ ...legacyCard, branchId: "work", place: 1, samples: [{ ...sampleDraft("wrapped"), place: 50 }] }],
    };
    await Bun.write(boardFile, JSON.stringify(stored));
    const expected = JSON.parse('{"work":[1,2,1,1,3],"empty":[],"__proto__":[2],"_unsorted":[]}');
    expect((await loadBoard(root)).rowSpans).toEqual(expected);
    expect(await storedBoard(boardFile).text()).toBe(JSON.stringify(stored));
    const changes = ["two", "three", "four", "five"].map(featureId => ({
      op: "upsert_feature", featureId, title: featureId, branchId: "work",
    }));
    const write = await client.callTool({ name: "apply_board_changes", arguments: { expectedRev: 7, changes } });
    expect(write.isError).toBe(false);
    expect(write.structuredContent).toMatchObject({ rev: 8, applied: 4 });
    expect((await loadBoard(root)).features.slice(-4)).toMatchObject([{ place: 2 }, { place: 3 }, { place: 4 }, { place: 5 }]);
    expected.work.push(1);
    expect((await storedBoard(boardFile).json()).rowSpans).toEqual(expected);
    expect((await loadBoard(root)).rowSpans).toEqual(expected);
  });
});

test("MCP writers reject injected row spans without changing the board", async () => {
  await withTrustBoard([legacyCard], async ({ client, boardFile }) => {
    const before = await storedBoard(boardFile).text();
    const fields = { featureId: legacyCard.id, title: legacyCard.title };
    const rowSpans = { _unsorted: [50] };
    const change = { op: "upsert_feature", ...fields };
    for (const [name, args] of [
      ["upsert_feature", { ...fields, rowSpans }],
      ["apply_board_changes", { changes: [change], rowSpans }],
      ["apply_board_changes", { changes: [{ ...change, rowSpans }] }],
    ] as const) {
      const result = await client.callTool({ name, arguments: { expectedRev: 7, ...args } });
      expect(result.isError).toBe(true);
    }
    expect(await storedBoard(boardFile).text()).toBe(before);
  });
});

test("sample places are derived on read and persisted by an unrelated feature edit", async () => {
  const samples = [sampleDraft("z"), sampleDraft("a")];
  const other = { ...legacyCard, id: "other" };
  await withTrustBoard([{ ...legacyCard, samples }, other], async ({ client, root, boardFile }) => {
    await commitBoardFixture(root);
    const read = await client.callTool({ name: "get_board", arguments: { featureId: legacyCard.id } });
    expect(read.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["z", undefined], ["a", undefined]]);
    const edit = await client.callTool({
      name: "upsert_feature", arguments: { expectedRev: 7, featureId: other.id, title: "Updated title" },
    });
    expect(edit.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["z", 0], ["a", 1]]);
    expect(read.structuredContent).toMatchObject({
      rev: 7, features: [{ id: legacyCard.id, samples: [{ id: "z", place: 0 }, { id: "a", place: 1 }] }],
    });
  });
});

test.each(["upsert_feature", "apply_board_changes"])("%s preserves sample places through updates and reordering", async name => {
  const samples = [{ ...sampleDraft("a"), place: 5 }, { ...sampleDraft("b"), place: 2 }];
  await withTrustBoard([{ ...legacyCard, samples }], async ({ client, boardFile }) => {
    function upsert(expectedRev: number, fields: object) {
      return client.callTool({ name, arguments: name === "upsert_feature" ? { expectedRev, ...fields } : {
        expectedRev, changes: [{ op: "upsert_feature", ...fields }],
      } });
    }

    const created = await upsert(7, { featureId: "new", title: "New", samples: [sampleDraft("new")] });
    expect(created.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile, "new")).toEqual([["new", 0]]);

    const updated = await upsert(8, {
      featureId: legacyCard.id, title: legacyCard.title,
      samples: [
        { ...sampleDraft("b"), text: "Revised text" }, sampleDraft("c"),
        { ...sampleDraft("a"), layer: "hypothesis" }, sampleDraft("d"),
      ],
    });
    expect(updated.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["a", 5], ["b", 2], ["c", 6], ["d", 7]]);
    const stored: Board = await storedBoard(boardFile).json();
    expect(stored.features[0].samples).toMatchObject([
      { id: "a", layer: "hypothesis" }, { id: "b", text: "Revised text" }, { id: "c" }, { id: "d" },
    ]);
  });
});

test.each(["upsert_feature", "apply_board_changes"])("%s rejects an agent-supplied sample place", async name => {
  await withTrustBoard([{ ...legacyCard, samples: [{ ...sampleDraft("a"), place: 5 }] }], async ({ client, boardFile }) => {
    const before = await storedBoard(boardFile).text();
    const fields = { featureId: legacyCard.id, title: legacyCard.title, samples: [{ ...sampleDraft("a"), place: 99 }] };
    const rejected = await client.callTool({ name, arguments: name === "upsert_feature" ? { expectedRev: 7, ...fields } : {
      expectedRev: 7, changes: [{ op: "upsert_feature", ...fields }],
    } });
    expect(rejected.isError).toBe(true);
    expect(await storedBoard(boardFile).text()).toBe(before);
  });
});

test("bind_sample preserves the bound sample's place and its neighbours", async () => {
  const samples = [{ ...sampleDraft("a"), place: 3 }, { ...sampleDraft("b"), place: 8 }];
  await withTrustBoard([{ ...legacyCard, samples }], async ({ client, root, boardFile }) => {
    const file = "probe.test.ts";
    await Bun.write(join(root, file), 'test("probe", () => {});');
    const bound = await client.callTool({
      name: "bind_sample",
      arguments: { expectedRev: 7, featureId: legacyCard.id, sampleId: "a", test: { file, name: "probe" } },
    });
    expect(bound.isError).toBe(false);
    expect(bound.structuredContent).toMatchObject({ verified: true });
    expect(await storedSamplePlaces(boardFile)).toEqual([["a", 3], ["b", 8]]);
  });
});

test("remove_item leaves a gap and appending uses the highest surviving sample place", async () => {
  const samples = ["a", "b", "c"].map((id, place) => ({ ...sampleDraft(id), place }));
  await withTrustBoard([{ ...legacyCard, samples }], async ({ client, boardFile }) => {
    const removedMiddle = await client.callTool({
      name: "remove_item", arguments: { expectedRev: 7, featureId: legacyCard.id, itemId: "b", kind: "sample" },
    });
    expect(removedMiddle.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["a", 0], ["c", 2]]);

    const appended = await client.callTool({
      name: "upsert_feature",
      arguments: { expectedRev: 8, featureId: legacyCard.id, title: legacyCard.title, samples: [sampleDraft("d")] },
    });
    expect(appended.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["a", 0], ["c", 2], ["d", 3]]);

    const replacedLast = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 9, changes: [
        { op: "remove_item", featureId: legacyCard.id, itemId: "d", kind: "sample" },
        { op: "remove_item", featureId: legacyCard.id, itemId: "c", kind: "sample" },
        { op: "upsert_feature", featureId: legacyCard.id, title: legacyCard.title, samples: [sampleDraft("e")] },
      ] },
    });
    expect(replacedLast.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toEqual([["a", 0], ["e", 1]]);
  });
});

test("remove_feature leaves sample places on surviving features intact", async () => {
  const survivor = { ...legacyCard, id: "keep", samples: [{ ...sampleDraft("a"), place: 5 }] };
  await withTrustBoard([legacyCard, survivor], async ({ client, boardFile }) => {
    const removed = await client.callTool({
      name: "remove_feature", arguments: { expectedRev: 7, featureId: legacyCard.id },
    });
    expect(removed.isError).toBe(false);
    expect(await storedSamplePlaces(boardFile)).toBeUndefined();
    expect(await storedSamplePlaces(boardFile, survivor.id)).toEqual([["a", 5]]);
  });
});

test("v2 legacy slots migrate in row-major order with ID ties and are stripped by MCP writes", async () => {
  const features = [
    { ...legacyCard, id: "last", slot: { row: 2, col: 0 } },
    { ...legacyCard, id: "beta", slot: { row: 0, col: 3 } },
    { ...legacyCard, id: "first", slot: { row: 0, col: 1 } },
    { ...legacyCard, id: "alpha", slot: { row: 0, col: 3 } },
  ];
  await withTrustBoard(features, async ({ client, root, boardFile, scene }) => {
    await commitBoardFixture(root);
    const before = await scene();
    expect(before.map.branches).toMatchObject([{ branchId: "_unsorted", name: "Unsorted" }]);
    expect(before.map.features.map(({ featureId, place }) => [featureId, place])).toEqual([
      ["first", 0], ["alpha", 1], ["beta", 2], ["last", 3],
    ]);
    const write = await client.callTool({
      name: "no_semantic_change", arguments: { expectedRev: 7, featureId: "last" },
    });
    expect(write.isError).toBe(false);
    const stored = await storedBoard(boardFile).json();
    expect(stored.features).toMatchObject([3, 2, 0, 1].map(place => ({ branchId: "_unsorted", place })));
    for (const feature of stored.features) expect(feature).not.toHaveProperty("slot");
    const after = await scene();
    expect(after.map.features.map(({ featureId, rect }) => ({ featureId, rect })))
      .toEqual(before.map.features.map(({ featureId, rect }) => ({ featureId, rect })));
  });
});

test("agent upserts reuse a retained tail and rebranch without moving any other feature", async () => {
  await withTrustBoard([], async ({ client, root, boardFile, scene }) => {
    const branches = [{ id: "work", name: "Work" }, { id: "review", name: "Review" }];
    const feature = (id: string, branchId: string, place: number) => ({
      id, title: id, branchId, place, paths: [], behaviours: [], samples: [],
    });
    await Bun.write(boardFile, JSON.stringify({
      version: 1, rev: 7, branches, rowSpans: { work: [1, 1, 1, 1] }, features: [
        feature("start", "work", 0), feature("finish", "work", 2), feature("keep", "review", 1),
      ],
    }));
    await commitBoardFixture(root);
    const rects = (compiled: Awaited<ReturnType<typeof scene>>) => compiled.map.features
      .filter(leaf => leaf.featureId !== "new").map(({ featureId, rect }) => ({ featureId, rect }));
    const before = rects(await scene());
    const args = { featureId: "new", title: "New feature", shortName: "New" };
    const create = await client.callTool({
      name: "upsert_feature", arguments: { ...args, expectedRev: 7, branchId: "work" },
    });
    expect(create.isError).toBe(false);
    expect(create.structuredContent).toEqual({ rev: 8, applied: 1, created: { features: ["new"] } });
    expect((await loadBoard(root)).features.at(-1)).toMatchObject({ branchId: "work", shortName: "New", place: 3 });
    const created = await scene();
    expect(rects(created)).toEqual(before);
    const unknown = await client.callTool({
      name: "upsert_feature", arguments: { ...args, expectedRev: 8, branchId: "missing" },
    });
    expect(unknown.structuredContent).toMatchObject({ status: 400, error: expect.stringContaining("missing") });
    const move = await client.callTool({
      name: "apply_board_changes", arguments: {
        expectedRev: 8, changes: [{ op: "upsert_feature", ...args, branchId: "review" }],
      },
    });
    expect(move.isError).toBe(false);
    expect(move.structuredContent).toEqual({ rev: 9, applied: 1 });
    expect((await loadBoard(root)).features.at(-1)).toMatchObject({ branchId: "review", place: 2 });
    expect(rects(await scene())).toEqual(before);
    expect(await storedBoard(boardFile).json()).toMatchObject({
      rowSpans: { work: [1, 1, 1, 1], review: [1, 1, 1], _unsorted: [] },
    });
    const read = await client.callTool({ name: "get_board", arguments: { featureId: "new" } });
    expect(read.structuredContent).toMatchObject({ branches, features: [{ branchId: "review", shortName: "New", place: 2 }] });
  });
});

test("remove_branch rejects non-empty branches atomically and drops the spans of removed branches", async () => {
  await withTrustBoard([], async ({ client, root, boardFile }) => {
    const branches = [{ id: "work", name: "Work" }, { id: "empty", name: "Empty" }];
    const document = {
      version: 1, rev: 7, branches, rowSpans: { empty: [3, 1] },
      features: [{ id: "one", title: "One", branchId: "work", place: 0, paths: [], behaviours: [], samples: [] }],
    };
    const before = JSON.stringify(document);
    await Bun.write(boardFile, before);
    await commitBoardFixture(root);
    const rejected = await client.callTool({ name: "remove_branch", arguments: { expectedRev: 7, branchId: "work" } });
    expect(rejected.isError).toBe(true);
    expect(rejected.structuredContent).toMatchObject({ status: 400, error: expect.stringContaining("not empty") });
    const rejectedBatch = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 7, changes: [
        { op: "upsert_branch", branchId: "extra", name: "Extra" },
        { op: "remove_branch", branchId: "work" },
      ] },
    });
    expect(rejectedBatch.structuredContent).toMatchObject({ errors: [{ index: 1, op: "remove_branch", status: 400 }] });
    expect(await storedBoard(boardFile).text()).toBe(before);
    const rename = await client.callTool({
      name: "upsert_branch", arguments: { expectedRev: 7, branchId: "work", name: "Renamed", summary: "Still contains One." },
    });
    const work = { id: "work", name: "Renamed", summary: "Still contains One." };
    expect(rename.structuredContent).toEqual({ rev: 8, applied: 1 });
    expect((await loadBoard(root)).branches).toMatchObject([work, branches[1]]);
    const append = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 8, changes: [
        { op: "upsert_branch", branchId: "extra", name: "Extra" },
        { op: "remove_branch", branchId: "empty" },
      ] },
    });
    expect(append.structuredContent).toEqual({ rev: 9, applied: 2, created: { branches: ["extra"] } });
    expect((await loadBoard(root)).branches).toMatchObject([work, { id: "extra", name: "Extra" }]);
    expect((await storedBoard(boardFile).json()).rowSpans).toEqual({ work: [1], extra: [], _unsorted: [] });
    const remove = await client.callTool({ name: "remove_branch", arguments: { expectedRev: 9, branchId: "extra" } });
    expect(remove.structuredContent).toEqual({ rev: 10, applied: 1 });
    expect(await storedBoard(boardFile).json()).toEqual({
      ...document, rev: 10, branches: [work], rowSpans: { work: [1], _unsorted: [] },
    });
  });
});

test("v2 test.each binds a template and aggregates expanded JUnit cases within its exact suite", async () => {
  const file = "parse.test.ts";
  const name = "Parser > Nested > parses %s";
  const namedTemplate = "Parser > Nested > adds $a + $obj.path";
  const legacy = { ...legacyCard, samples: [expectedOutcome, { ...expectedOutcome, id: "named" }] };
  await withTrustBoard([legacy], async ({ client, root }) => {
    await Bun.write(join(root, file), [
      'describe("Parser", () => describe("Nested", () => {',
      '  test.each(["ok", "very > long"])("parses %s", () => {});',
      '  it.each([{ a: 1, obj: { path: 2 } }])("adds $a + $obj.path", () => {});',
      '}));',
    ].join("\n"));
    const commit = await commitBoardFixture(root);
    const bind = await client.callTool({
      name: "bind_sample", arguments: { expectedRev: 7, featureId: "card", sampleId: "intent", test: { file, name } },
    });
    expect(bind.isError).toBe(false);
    const named = await client.callTool({
      name: "bind_sample", arguments: {
        expectedRev: 8, featureId: "card", sampleId: "named", test: { file, name: namedTemplate },
      },
    });
    expect(named.structuredContent).toMatchObject({ verified: true });
    const repo = await openRepository(root);
    const path = await boardStatePath(repo);
    const report = (failure: string) => parseJUnit(`
      <testsuite name="${file}" file="${file}">
        <testsuite name="Parser"><testsuite name="Nested">
          <testcase name="parses ok"/>
          <testcase name="parses very &gt; long">${failure}</testcase>
          <testcase name="adds 1 + 2"><skipped/></testcase>
          <testcase name="adds 8 + 13"><skipped/></testcase>
        </testsuite></testsuite>
        <testsuite name="Other"><testsuite name="Nested">
          <testcase name="parses ok"><failure message="Different suite"/></testcase>
        </testsuite></testsuite>
      </testsuite>`, root);
    const status = async (failure: string) => {
      const results = report(failure);
      updateBoardState(path, state => state.runs.push({
        id: String(state.runs.length), commit, results, dirty: false, startedAt: "2026-11-27T10:00:00Z",
        exitCode: 1,
      }));
      return createBoardSampleScene(repo, "card", "intent");
    };
    const failed = await status('<failure message="Expanded case failed"/>');
    expect(failed).toMatchObject({ status: { code: "failed" }, failureMessage: "Expanded case failed" });
    const passed = await status("");
    expect(passed).toMatchObject({
      status: { code: "passed_unfalsified" },
      source: { code: "found", text: expect.stringContaining('test.each(["ok", "very > long"])') },
      history: [{ result: { code: "passed" } }, { result: { code: "failed" } }],
    });
    expect(bind.structuredContent).toMatchObject({ applied: 1, verified: true });
    expect((await loadBoard(root)).features.find(feature => feature.id === "card")?.samples).toMatchObject([
      { test: { file, name, bodyHash: expect.stringMatching(/^[a-f0-9]{12}$/) } }, { id: "named" },
    ]);
    expect(await createBoardSampleScene(repo, "card", "named")).toMatchObject({
      status: { code: "untested" }, reasons: [{ code: "skipped" }],
      history: [{ result: { code: "skipped" } }, { result: { code: "skipped" } }],
    });
  });
});

test("v2 remove_item names both kinds for a shared ID and removes only the selected kind", async () => {
  const shared = { ...legacyCard, behaviours: [expectedOutcome], samples: [expectedOutcome] };
  for (const batched of [false, true]) {
    await withTrustBoard([shared], async ({ client, boardFile }) => {
      const remove = (fields: object) => {
        const item = { featureId: "card", itemId: "intent", ...fields };
        return client.callTool(batched ? {
          name: "apply_board_changes", arguments: { expectedRev: 7, changes: [{ op: "remove_item", ...item }] },
        } : { name: "remove_item", arguments: { expectedRev: 7, ...item } });
      };
      const rejected = await remove({});
      const error = { status: 400, error: expect.stringMatching(/intent.*behaviour.*sample/) };
      expect(rejected.structuredContent).toMatchObject(batched ? { errors: [error] } : error);
      expect(await storedBoard(boardFile).json()).toEqual({ version: 1, rev: 7, features: [shared] });
      const valid = await remove({ kind: batched ? "behaviour" : "sample" });
      expect(valid.structuredContent).toMatchObject({ rev: 8 });
      expect((await storedBoard(boardFile).json()).features[0]).toMatchObject({
        behaviours: batched ? [] : [expectedOutcome], samples: batched ? [expectedOutcome] : [],
      });
    });
  }
});

test("v2 set_board_meta excludes coverageIgnore pathspecs and rejects repository escapes", async () => {
  await withTrustBoard([], async ({ client, root, boardFile }) => {
    await mkdir(join(root, "docs"));
    await Bun.write(join(root, "docs/guide.md"), "Documentation");
    await Bun.write(join(root, "feature.ts"), "export {};");
    await commitBoardFixture(root);
    const get = () => client.callTool({ name: "get_board" });
    expect((await get()).structuredContent).toMatchObject({
      coverageGap: { count: 2, paths: ["docs/guide.md", "feature.ts"] },
    });
    const meta = { trunk: "一个示例项目。", language: "zh-CN", coverageIgnore: [":(glob)docs/*.md"] };
    const write = await client.callTool({ name: "set_board_meta", arguments: { expectedRev: 7, ...meta } });
    expect(write.structuredContent).toEqual({ rev: 8, applied: 1 });
    expect((await get()).structuredContent).toMatchObject({
      ...meta, coverageGap: { count: 1, paths: ["feature.ts"] },
    });
    const before = await storedBoard(boardFile).text();
    const invalid = { trunk: "Changed", coverageIgnore: [":(glob)../private/*.md"] };
    const rejected = await client.callTool({ name: "set_board_meta", arguments: { expectedRev: 8, ...invalid } });
    expect(rejected.structuredContent).toMatchObject({ status: 400, error: expect.stringContaining("repository") });
    await symlink(join(root, ".."), join(root, "docs/escape"));
    const symlinkEscape = await client.callTool({
      name: "set_board_meta", arguments: { expectedRev: 8, coverageIgnore: [":(glob)docs/escape/*.md"] },
    });
    expect(symlinkEscape.structuredContent).toMatchObject({ status: 400, error: expect.stringContaining("escapes") });
    const rejectedBatch = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 8, changes: [{ op: "set_board_meta", ...invalid }] },
    });
    expect(rejectedBatch.structuredContent).toMatchObject({ errors: [{ status: 400 }] });
    expect(await storedBoard(boardFile).text()).toBe(before);
    const cleared = await client.callTool({
      name: "apply_board_changes", arguments: { expectedRev: 8, changes: [{ op: "set_board_meta", coverageIgnore: [] }] },
    });
    expect(cleared.structuredContent).toEqual({ rev: 9, applied: 1 });
    expect((await get()).structuredContent).toMatchObject({ coverageGap: { count: 2 } });
  });
});

test("trust board: an agent upsert publishes intent behaviours immediately with a quiet attention list", async () => {
  await withTrustBoard([], async ({ client, root, scene }) => {
    await commitBoardFixture(root);
    const result = await client.callTool({
      name: "upsert_feature",
      arguments: { expectedRev: 7, featureId: "new", title: "New feature", behaviours: [expectedOutcome] },
    });
    expect(result.isError).toBe(false);
    const compiled = await scene();
    expect(compiled.rail.attention).toEqual([]);
    expect(compiled.map.features[0].signal).toBeNull();
    expect(compiled.map.features[0]).not.toHaveProperty("lifecycle");
    expect(compiled.rail.features[0].behaviours.items).toEqual([
      { id: "intent", text: "Expected outcome", layer: { code: "intent", text: null } },
    ]);
  });
});

test("trust board: legacy flags are ignored in the scene and stripped on the next board write", async () => {
  const legacyIntent = { ...expectedOutcome, proposed: true };
  const legacy = { ...legacyCard, confirmed: false, behaviours: [legacyIntent], samples: [legacyIntent] };
  await withTrustBoard([legacy], async ({ client, root, boardFile, scene }) => {
    await commitBoardFixture(root);
    const before = await scene();
    expect(before.rail.attention).toEqual([]);
    expect(before.map.features[0].signal).toBeNull();
    expect(before.map.features[0]).not.toHaveProperty("lifecycle");
    expect(before.rail.features[0]).not.toHaveProperty("decisions");
    expect(JSON.stringify(before)).not.toContain("proposed");

    const read = await client.callTool({ name: "get_board", arguments: {} });
    expect(read.isError).toBe(false);
    expect(JSON.stringify(read.structuredContent)).not.toMatch(/"proposed"|"confirmed"/);
    expect(await storedBoard(boardFile).json()).toEqual({ version: 1, rev: 7, features: [legacy] });
    const written = await client.callTool({
      name: "no_semantic_change", arguments: { expectedRev: 7, featureId: "card" },
    });
    expect(written.isError).toBe(false);
    const { confirmed: _confirmed, slot, ...feature } = legacyCard;
    expect(await storedBoard(boardFile).json()).toEqual({
      version: 1, rev: 8, branches: [], rowSpans: { _unsorted: [1] },
      features: [{
        ...feature, branchId: "_unsorted", place: 0, behaviours: [expectedOutcome], samples: [{ ...expectedOutcome, place: 0 }],
      }],
    });
  });
});

test("trust board: standalone and batched removals protect facts and verdicts and free only the removed place", async () => {
  const protectedCard = {
    ...legacyCard, id: "protected",
    behaviours: [{ id: "fact", text: "Verified", layer: "fact" as const }],
    samples: [{ id: "verdict", text: "Human decision", layer: "verdict" as const }],
  };
  const removable = {
    ...legacyCard, id: "removable", slot: { row: 0, col: 1 },
    behaviours: [{ id: "inference", text: "Inferred", layer: "inference" as const }],
    samples: [expectedOutcome],
  };
  const neighbour = { ...legacyCard, slot: { row: 0, col: 2 } };
  for (const batched of [false, true]) {
    await withTrustBoard([protectedCard, removable, neighbour], async ({ client, root, boardFile, scene }) => {
      await commitBoardFixture(root);
      const before = await scene();
      const remove = (op: string, fields: object, expectedRev = 7) =>
        client.callTool(batched ? {
          name: "apply_board_changes", arguments: { expectedRev, changes: [{ op, ...fields }] },
        } : { name: op, arguments: { expectedRev, ...fields } });

      for (const [op, fields] of [
        ["remove_item", { featureId: "protected", itemId: "fact" }],
        ["remove_item", { featureId: "protected", itemId: "verdict" }],
        ["remove_feature", { featureId: "protected" }],
      ] as const) {
        const result = await remove(op, fields);
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject(batched ? { errors: [{ status: 400 }] } : { status: 400 });
      }
      if (batched) {
        const failedBatch = await client.callTool({
          name: "apply_board_changes",
          arguments: {
            expectedRev: 7,
            changes: [
              { op: "remove_item", featureId: "removable", itemId: "inference" },
              { op: "remove_item", featureId: "protected", itemId: "fact" },
            ],
          },
        });
        expect(failedBatch.structuredContent).toMatchObject({ errors: [{ index: 1, status: 400 }] });
      }
      expect(await storedBoard(boardFile).json()).toEqual({ version: 1, rev: 7, features: [protectedCard, removable, neighbour] });

      const removedItem = await remove("remove_item", { featureId: "removable", itemId: "inference" });
      expect(removedItem.isError).toBe(false);
      expect(removedItem.structuredContent).toMatchObject({ rev: 8 });
      expect((await loadBoard(root)).features[1]).toMatchObject({ behaviours: [], samples: [expectedOutcome] });
      const stale = await remove("remove_feature", { featureId: "removable" });
      expect(stale.structuredContent).toMatchObject({ error: "Revision mismatch", rev: 8 });
      expect((await loadBoard(root)).features[1].id).toBe("removable");

      const removedFeature = await remove("remove_feature", { featureId: "removable" }, 8);
      expect(removedFeature.isError).toBe(false);
      expect(removedFeature.structuredContent).toMatchObject({ rev: 9 });
      const after = await scene();
      expect(after.map.freePlaces).toContainEqual({ branchId: "_unsorted", place: 1, rect: { x: 11.4, y: 1.5, w: 5.6, h: 1.5 } });
      const rects = (cards: typeof after.map.features) => cards.map(({ featureId, rect }) => ({ featureId, rect }));
      expect(rects(after.map.features)).toEqual(rects(before.map.features.filter(card => card.featureId !== "removable")));
    });
  }
});

test("trust board: coverage gaps stay in the HUD and get_board, including focused reads", async () => {
  await withTrustBoard([legacyCard, { ...legacyCard, id: "mapped", paths: ["mapped.ts"] }], async ({ root, client, scene }) => {
    const paths = Array.from({ length: 21 }, (_, index) => `unmapped-${10 + index}.ts`);
    await Promise.all([...paths, "mapped.ts"].map(path => writeFile(join(root, path), "export {};\n")));
    await commitBoardFixture(root);
    const compiled = await scene();
    expect(compiled.hud.coverageGap).toBe(21);
    expect(compiled.hud.unmappedFiles).toEqual(paths);
    expect(compiled.rail.attention).toEqual([]);
    for (const featureId of [undefined, "card"]) {
      const read = await client.callTool({ name: "get_board", arguments: featureId ? { featureId } : {} });
      expect(read.isError).toBe(false);
      expect(read.structuredContent).toMatchObject({ coverageGap: { count: 21, paths: paths.slice(0, 20) } });
    }
  });
});

test("MCP over HTTP lists tools, commits board changes, and returns the current feature on conflict", async () => {
  const h = await harness();
  try {
    const session = await h.startAgent("http");
    const url = httpURL(session.servers);
    const client = await h.connect(new StreamableHTTPClientTransport(url));
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      "apply_board_changes", "bind_sample", "get_board", "no_semantic_change", "remove_branch", "remove_feature", "remove_item",
      "remove_relation", "set_board_meta", "set_mapping", "set_test_command", "upsert_branch", "upsert_feature", "upsert_relation",
    ]);
    for (const { name, inputSchema } of tools) {
      if (name !== "get_board") expect(inputSchema.required).toContain("expectedRev");
    }

    const upsert = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    const afterUpsert = await h.readBoard();
    expect(afterUpsert.rev).toBe(8);
    expect(afterUpsert.features.at(-1)).toMatchObject({ id: draft.featureId, title: draft.title, samples: draft.samples });
    expect(upsert.structuredContent).toEqual({ rev: 8, applied: 1,
      created: { features: [draft.featureId], items: { [draft.featureId]: draft.samples.map(sample => sample.id) } } });
    expect(upsert.isError).toBe(false);

    const binding = { featureId: draft.featureId, sampleId: "sample", test: { file: "check.test.ts", name: "it works" } };
    await writeFile(join(h.projectPath, binding.test.file), 'test("it works", () => {});');
    const bind = await client.callTool({ name: "bind_sample", arguments: { ...binding, expectedRev: 8 } });
    const afterBind = await h.readBoard();
    const feature = afterBind.features.at(-1);
    expect(afterBind.rev).toBe(9);
    expect(feature?.samples).toEqual([{
      ...draft.samples[0], place: 0, test: { ...binding.test, bodyHash: expect.stringMatching(/^[a-f0-9]{12}$/) },
    }]);
    expect(bind.structuredContent).toEqual({ rev: 9, applied: 1, verified: true });
    expect(bind.isError).toBe(false);

    const stale = await client.callTool({
      name: "upsert_feature", arguments: { ...draft, title: "Stale title", expectedRev: 8 },
    });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toEqual({ error: "Revision mismatch", rev: 9,
      read: `Call get_board({ featureIds: ["${draft.featureId}"] }) for what is there now, then write again with this rev.` });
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

test("get_board counts a sample with stored revert evidence as passed_unfalsified in the summary", async () => {
  const h = await harness();
  try {
    const board = structuredClone(initialBoard);
    const feature = board.features[0];
    const binding = { file: "board.test.ts", name: "checks the feature" };
    feature.samples = [{ id: "proof", text: "Checked behaviour", layer: "intent", test: binding }];
    await writeFile(join(h.projectPath, binding.file), 'test("checks the feature", () => {});');
    await writeFile(join(h.projectPath, ".yggdrasill/board.json"), JSON.stringify(board));
    const commit = await commitBoardFixture(h.projectPath);
    const date = () => new Date().toISOString();
    const run = {
      id: "verified-run", commit, dirty: false, startedAt: date(), exitCode: 0,
      results: [{ ...binding, status: "passed" as const }],
    };
    const proof = await makeBoardVerification(h.projectPath, board, board, [], run,
      falsificationRecord(date, "completed", undefined, [{ ...binding, verdict: "falsified" }]));
    h.store.m8.verifications.set(h.project.id, proof.id, proof);
    updateBoardState(await boardStatePath(await openRepository(h.projectPath)), state => { state.runs.push(run); });

    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const summary = await client.callTool({ name: "get_board", arguments: { detail: "summary", featureId: feature.id } });
    expect(summary.structuredContent).toMatchObject({ features: [{ status: "passed_unfalsified", attentionSamples: [],
      sampleCounts: { failed: 0, passed_verified: 0, passed_unfalsified: 1, stale: 0, untested: 0 } }] });
  } finally {
    await h.close();
  }
});

test("get_board over HTTP returns the current board view and selects a feature by ID", async () => {
  const h = await harness();
  try {
    const marker = join(h.dir, "should-not-run.txt");
    const board = {
      ...structuredClone(initialBoard), testCommand: `touch ${JSON.stringify(marker)}`,
      testCwd: "checks", junitPath: "checks/report.xml", testTimeoutSec: 60,
      trunk: "A board of checks", language: "en-GB", coverageIgnore: ["ignored.txt"],
    };
    const binding = { file: "checks/board.test.ts", name: "check board" };
    const passing = { ...binding, name: "check another case" };
    const stale = { file: "checks/stale.test.ts", name: "check changed case" };
    const feature = board.features[1];
    feature.summary = "Board checks";
    feature.shortName = "Checks";
    feature.paths = ["checks/**"];
    feature.samples = [
      { id: "bound", text: "Stored check", layer: "fact", test: binding, input: "fixture input", output: "fixture output" },
      { id: "passing", text: "Fresh pass", layer: "fact", test: passing },
      { id: "stale", text: "Changed since last run", layer: "fact", test: stale },
      { id: "unbound", text: "Unbound sample", layer: "hypothesis" },
    ];
    await mkdir(join(h.projectPath, "checks"));
    await writeFile(join(h.projectPath, binding.file), 'test("check board", () => {});\ntest("check another case", () => {});');
    await writeFile(join(h.projectPath, stale.file), 'test("check changed case", () => {});');
    await writeFile(join(h.projectPath, "ignored.txt"), "");
    await writeFile(join(h.projectPath, "unmapped.txt"), "");
    await writeFile(join(h.projectPath, ".yggdrasill/board.json"), JSON.stringify(board));
    const commit = await commitBoardFixture(h.projectPath);
    await writeFile(join(h.projectPath, stale.file), 'test("check changed case", () => { expect(1).toBe(1); });');
    updateBoardState(await boardStatePath(await openRepository(h.projectPath)), state => {
      state.runs.push({ id: "latest", commit, dirty: false, startedAt: new Date().toISOString(), exitCode: 1,
        results: [
          { ...binding, status: "failed", message: "Raw result details" },
          { ...passing, status: "passed" },
          { ...stale, status: "passed" },
        ] });
    });

    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const write = await client.callTool({ name: "no_semantic_change", arguments: { featureId: feature.id, expectedRev: 7 } });
    expect(write.isError).toBe(false);

    const response = await h.api("GET", `/projects/${h.project.id}/board`);
    expect(response.status).toBe(200);
    const view = boardViewSchema.parse(await response.json());
    expect(view.boardRev).toBe(8);
    expect(view.features[1].status).toBe("failed");
    expect(view.features[1].samples.map(sample => sample.status)).toEqual(["failed", "passed_unfalsified", "stale", "untested"]);
    expect(view.features[1].samples.map(sample => sample.place)).toEqual([0, 1, 2, 3]);
    const boardFields = {
      rev: 8, testCommand: board.testCommand, testCwd: "checks", coverageGap: { count: 1, paths: ["unmapped.txt"] },
      trunk: "A board of checks", language: "en-GB", coverageIgnore: ["ignored.txt"], branches: [], relations: [],
    };
    const featureFields = [
      { id: "card-0", title: "Card 0", branchId: "_unsorted", place: 0, paths: [], status: "untested" },
      { id: "card-2", title: "Card 2", summary: "Board checks", branchId: "_unsorted", shortName: "Checks",
        place: 1, paths: ["checks/**"], status: "failed", tests: { passed: 2, failed: 1, skipped: 0 } },
      { id: "card-3", title: "Card 3", branchId: "_unsorted", place: 2, paths: [], status: "untested" },
    ];
    const behaviours = [{ id: "fact", text: "Existing fact", layer: "fact" }];
    const expected = {
      ...boardFields,
      features: [
        { ...featureFields[0], behaviours, samples: [] },
        { ...featureFields[1], behaviours, samples: [
          { id: "bound", text: "Stored check", layer: "fact", place: 0, test: binding, status: "failed", reasons: [] },
          { id: "passing", text: "Fresh pass", layer: "fact", place: 1, test: passing, status: "passed_unfalsified", reasons: [] },
          { id: "stale", text: "Changed since last run", layer: "fact", place: 2, test: stale,
            status: "stale", reasons: ["test_changed_since_run"] },
          { id: "unbound", text: "Unbound sample", layer: "hypothesis", place: 3,
            status: "untested", reasons: ["no_test_bound"] },
        ] },
        { ...featureFields[2], behaviours, samples: [] },
      ],
    };
    const all = await client.callTool({ name: "get_board", arguments: {} });
    expect(all.isError).toBe(false);
    expect(all.structuredContent).toEqual(expected);

    const selected = await client.callTool({ name: "get_board", arguments: { featureId: feature.id } });
    expect(selected.isError).toBe(false);
    expect(selected.structuredContent).toEqual({ ...expected, features: [expected.features[1]] });

    const emptyCounts = { failed: 0, passed_verified: 0, passed_unfalsified: 0, stale: 0, untested: 0 };
    const summaryFields = { ...boardFields, junitPath: "checks/report.xml", testTimeoutSec: 60 };
    const summaryFeatures = [
      { ...featureFields[0], behaviourCount: 1, sampleCounts: emptyCounts, attentionSamples: [] },
      { ...featureFields[1], behaviourCount: 1, sampleCounts: { failed: 1, passed_verified: 0, passed_unfalsified: 1, stale: 1, untested: 1 },
        attentionSamples: [
          { id: "bound", status: "failed", reasons: [] },
          { id: "stale", status: "stale", reasons: ["test_changed_since_run"] },
          { id: "unbound", status: "untested", reasons: ["no_test_bound"] },
        ] },
      { ...featureFields[2], behaviourCount: 1, sampleCounts: emptyCounts, attentionSamples: [] },
    ];
    const summary = await client.callTool({ name: "get_board", arguments: { detail: "summary" } });
    expect(summary.isError).toBe(false);
    expect(summary.structuredContent).toEqual({ ...summaryFields, features: summaryFeatures });
    const focusedSummary = await client.callTool({ name: "get_board", arguments: { detail: "summary", featureId: feature.id } });
    expect(focusedSummary.isError).toBe(false);
    expect(focusedSummary.structuredContent).toEqual({ ...summaryFields, features: [summaryFeatures[1]] });

    const unknown = await client.callTool({ name: "get_board", arguments: { featureId: feature.title } });
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent).toEqual({ error: "Feature not found", status: 404 });
    expect(await h.readBoard()).toEqual({ ...board, rev: 8, rowSpans: { _unsorted: [1, 1, 1] }, features: migratedInitialFeatures(board.features) });
    expect(await Bun.file(marker).exists()).toBe(false);
  } finally {
    await h.close();
  }
});

test("get_board selects multiple features and their incident relations in full and summary reads", async () => {
  await withRelationBoard(async ({ client, boardFile }) => {
    const board: Board = await storedBoard(boardFile).json();
    const branches = [{ id: "config", name: "Configuration", summary: "Policy settings" }];
    const features = board.features.map(feature => feature.id === "policy" ? { ...feature, branchId: "config" } : feature);
    const unverified = { ...reportRelation, evidence: [{ path: evidencePath, quote: "A missing quote" }] };
    const unrelated = { ...pluginRelation, reliesOn: "reports" };
    const bothSelected = { ...pluginRelation, featureId: "policy", reliesOn: "export" };
    await writeFile(boardFile, JSON.stringify({
      ...board, branches, features, relations: [pluginRelation, unrelated, unverified, reverseRelation, bothSelected],
    }));
    const featureIds = ["export", "policy"];
    const verified = (relation: Relation) => ({ ...relation, verified: true,
      evidence: relation.evidence.map(item => ({ ...item, found: true })) });
    const needsRepair = { ...unverified, verified: false, evidence: [{ ...unverified.evidence[0], found: false }] };
    const full = await client.callTool({ name: "get_board", arguments: { detail: "full", featureIds } });
    expect(full.isError).toBe(false);
    expect(full.structuredContent).toMatchObject({
      features: [{ id: "policy" }, { id: "export" }],
      relations: [verified(pluginRelation), needsRepair, verified(reverseRelation), verified(bothSelected)],
    });
    const summary = await client.callTool({ name: "get_board", arguments: { detail: "summary", featureIds } });
    expect(summary.isError).toBe(false);
    expect(summary.structuredContent).toMatchObject({
      branches, features: [{ id: "policy", branchId: "config" }, { id: "export" }],
    });
    const withoutEvidence = ({ evidence, ...relation }: Relation) => ({ ...relation, verified: true });
    const { relations } = summary.structuredContent as { relations: unknown };
    expect(relations).toEqual([
      withoutEvidence(pluginRelation), needsRepair, withoutEvidence(reverseRelation), withoutEvidence(bothSelected),
    ]);

    const unknown = await client.callTool({ name: "get_board", arguments: { featureIds: ["policy", "missing", "also-missing"] } });
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent).toEqual({ error: 'Feature not found: "missing", "also-missing"', status: 404 });
    for (const [args, message] of [
      [{ featureId: "policy", featureIds }, "Use either featureId or featureIds"],
      [{ featureIds: [] }, "featureIds"],
      [{ featureIds: ["policy", "policy"] }, "featureIds must contain unique IDs"],
    ] as const) {
      const invalid = await client.callTool({ name: "get_board", arguments: args });
      expect(invalid.isError).toBe(true);
      expect(invalid.content).toEqual([{ type: "text", text: expect.stringContaining(message) }]);
    }
  });
});

test("a 40-feature board with 20 passing samples each summarizes below 15% of the full payload", async () => {
  const file = "checks.test.ts";
  const samples = Array.from({ length: 20 }, (_, index) => ({
    id: `case-${index}`, text: `Sample ${index} demonstrates the expected outcome for the feature's test case.`,
    layer: "fact" as const, test: { file, name: `checks the expected outcome for case ${index}` },
  }));
  const features = Array.from({ length: 40 }, (_, index) => ({
    ...legacyCard, id: `feature-${index}`, title: `Feature ${index}`, samples,
  }));
  await withTrustBoard(features, async ({ root, client }) => {
    await writeFile(join(root, file), samples.map(({ test }) => `test(${JSON.stringify(test.name)}, () => {});`).join("\n"));
    const commit = await commitBoardFixture(root);
    updateBoardState(await boardStatePath(await openRepository(root)), state => {
      state.runs.push({ id: "latest", commit, dirty: false, startedAt: new Date().toISOString(), exitCode: 0,
        results: samples.map(({ test }) => ({ ...test, status: "passed" })) });
    });
    const full = await client.callTool({ name: "get_board" });
    const summary = await client.callTool({ name: "get_board", arguments: { detail: "summary" } });
    expect(full.isError).toBe(false);
    expect(summary.isError).toBe(false);
    expect(summary.structuredContent).toMatchObject({
      features: features.map(({ id }) => ({
        id, status: "passed_unfalsified", attentionSamples: [],
        sampleCounts: { failed: 0, passed_verified: 0, passed_unfalsified: 20, stale: 0, untested: 0 },
      })),
    });
    const fullBytes = Buffer.byteLength(JSON.stringify(full.structuredContent));
    const summaryBytes = Buffer.byteLength(JSON.stringify(summary.structuredContent));
    expect(summaryBytes).toBeLessThan(fullBytes * 0.15);
  });
}, 20_000);

test("a read-only snapshot session can list and call get_board over HTTP while writes are unavailable", async () => {
  const h = await harness();
  try {
    await commitBoardFixture(h.projectPath);
    const snapshot = await createSnapshotWorktree(h.projectPath, "mcp-reader");
    const id = "snapshot-reader";
    h.store.saveSession({ id, projectId: h.project.id, profileId: "default:http", agentId: "http",
      title: "Snapshot reader", cwd: snapshot.path, worktreeId: snapshot.id, status: "interrupted",
      createdAt: new Date().toISOString(), access: "ro" });
    const resume = await h.api("POST", `/sessions/${id}/resume`);
    expect(resume.status).toBe(200);
    expect(sessionInfoSchema.parse(await resume.json()).access).toBe("ro");
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL(await h.readMcpConfig())));
    const { tools } = await client.listTools();
    expect(tools.map(tool => tool.name)).toEqual(["get_board"]);
    expect(tools[0]?.annotations?.readOnlyHint).toBe(true);
    const read = await client.callTool({ name: "get_board" });
    expect(read.isError).toBe(false);
    const boardFields = {
      rev: 7, trunk: "", language: "en", coverageIgnore: [], branches: [], coverageGap: { count: 0, paths: [] },
      relations: [],
    };
    expect(read.structuredContent).toEqual({
      ...boardFields,
      features: migratedInitialFeatures().map(feature => ({ ...feature, status: "untested" })),
    });

    const summary = await client.callTool({ name: "get_board", arguments: { detail: "summary" } });
    expect(summary.isError).toBe(false);
    expect(summary.structuredContent).toEqual({
      ...boardFields,
      features: migratedInitialFeatures().map(({ behaviours, samples, ...feature }) => ({
        ...feature, status: "untested", behaviourCount: behaviours.length,
        sampleCounts: { failed: 0, passed_verified: 0, passed_unfalsified: 0, stale: 0, untested: 0 }, attentionSamples: [],
      })),
    });

    const rejected = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    expect(rejected.isError).toBe(true);
    expect(rejected.content).toEqual([{ type: "text", text: expect.stringContaining("Tool upsert_feature not found") }]);
    expect(await h.readBoard()).toEqual(initialBoard);
  } finally {
    await h.close();
  }
});

test("bind_sample rejects a misspelled title and a missing test file without writing the board", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const file = "checks.test.ts";
    const correctName = "board tools preserve facts and keep project-relative paths inside the selected repository";
    await writeFile(join(h.projectPath, file), [
      'test("unrelated", () => {});',
      'test("preserve facts", () => {});',
      'it.skip("repository paths", () => {});',
      `test(${JSON.stringify(correctName)}, () => {});`,
    ].join("\n"));
    const prior = structuredClone(initialBoard);
    const legacy = { ...draft.samples[0], test: { file, name: "old title" } };
    prior.features[0].samples.push(legacy);
    await writeFile(join(h.projectPath, ".yggdrasill/board.json"), JSON.stringify(prior));
    const upsert = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    expect(upsert.isError).toBe(false);
    const before = await h.readBoard();
    expect(before.features[0].samples).toEqual([{ ...legacy, place: 0 }]);
    const target = { featureId: draft.featureId, sampleId: "sample", expectedRev: 8 };
    const typo = await client.callTool({
      name: "bind_sample", arguments: { ...target, test: { file, name: correctName.replace("selected ", "") } },
    });
    expect(typo.isError).toBe(true);
    const { error } = typo.structuredContent as { error: string };
    expect(error).toContain(`Closest test names: ${JSON.stringify(correctName)}`);
    expect(error.split("Closest test names: ")[1]?.split(", ")).toHaveLength(3);
    expect(await h.readBoard()).toEqual(before);

    const missing = await client.callTool({
      name: "bind_sample", arguments: { ...target, test: { file: "missing/checks.test.ts", name: correctName } },
    });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent).toEqual({ error: "Test file does not exist: missing/checks.test.ts" });
    expect(await h.readBoard()).toEqual(before);
  } finally {
    await h.close();
  }
});

test("bind_sample verifies full describe paths and test modifiers", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    const file = "nested.test.ts";
    await writeFile(join(h.projectPath, file), [
      'describe("Outer", () => {',
      '  describe.only("Inner", () => {',
      '    it.only("focused", () => {});',
      '    test.skip("skipped", () => {});',
      '    it.each([1, 2])("parameterized", () => {});',
      '    test.only.each`value\n${1}`("tagged", () => {});',
      '  });',
      '});',
    ].join("\n"));
    const target = { featureId: draft.featureId, sampleId: "sample" };
    const wrongSuite = await client.callTool({
      name: "bind_sample", arguments: { ...target, expectedRev: 8, test: { file, name: "Outer > focused" } },
    });
    expect(wrongSuite.isError).toBe(true);
    expect(wrongSuite.structuredContent).toEqual({ error: expect.stringContaining("Outer > Inner > focused") });

    for (const [index, title] of ["focused", "skipped", "parameterized", "tagged"].entries()) {
      const test = { file, name: `Outer > Inner > ${title}` };
      const result = await client.callTool({ name: "bind_sample", arguments: { ...target, expectedRev: 8 + index, test } });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toMatchObject({ verified: true });
      expect((await h.readBoard()).features.at(-1)?.samples[0].test).toMatchObject(test);
    }
  } finally {
    await h.close();
  }
});

test("bind_sample accepts unparseable files and non-literal titles with verified false", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7 } });
    const sources = [
      ["dynamic.test.ts", 'const title = "computed title"; test.only(title, () => {});'],
      ["tests.py", "def test_computed_title(): pass"],
      ["malformed.test.ts", "const = ;"],
    ];
    for (const [index, [file, source]] of sources.entries()) {
      await writeFile(join(h.projectPath, file), source);
      const test = { file, name: "computed title" };
      const result = await client.callTool({
        name: "bind_sample", arguments: { featureId: draft.featureId, sampleId: "sample", expectedRev: 8 + index, test },
      });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toMatchObject({ verified: false });
      expect((await h.readBoard()).features.at(-1)?.samples[0].test).toEqual(test);
    }
  } finally {
    await h.close();
  }
});

test("board tools append places, reject protected fields, and serialize competing writes", async () => {
  const h = await harness();
  try {
    const first = httpURL((await h.startAgent("http")).servers);
    const second = httpURL((await h.startAgent("http")).servers);
    expect(first.pathname !== second.pathname).toBe(true);
    const client = await h.connect(new StreamableHTTPClientTransport(first));
    const other = await h.connect(new StreamableHTTPClientTransport(second));
    for (const fields of [{ place: 3 }, { slot: { row: 3, col: 3 } }, { confirmed: true }]) {
      const result = await client.callTool({ name: "upsert_feature", arguments: { ...draft, expectedRev: 7, ...fields } });
      expect(result.isError).toBe(true);
      expect(result.content).toEqual([{
        type: "text", text: expect.stringContaining(Object.keys(fields)[0]),
      }]);
    }
    expect(await h.readBoard()).toEqual(initialBoard);

    for (const [index, place] of [3, 4].entries()) {
      const result = await client.callTool({
        name: "upsert_feature", arguments: { ...draft, featureId: `draft-${index}`, expectedRev: 7 + index },
      });
      expect(result.isError).toBe(false);
      expect((await h.readBoard()).features.at(-1)).toMatchObject({ branchId: "_unsorted", place });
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
    await gitLine(otherProjectPath, "init", "--quiet", "--template=");
    const { project } = h.store.addProject(otherProjectPath);
    const url = httpURL((await h.startAgent("http", project.id)).servers);
    const client = await h.connect(new StreamableHTTPClientTransport(url));
    const created = await client.callTool({
      name: "upsert_feature", arguments: { ...draft, expectedRev: 0 },
    });
    expect(created.isError).toBe(false);
    const otherBoard = boardSchema.parse(await storedBoard(join(otherProjectPath, ".yggdrasill/board.json")).json());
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

test("apply_board_changes writes 3 features, mappings, and 6 bound samples atomically in one rev bump", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const testFile = "batch.test.ts";
    await writeFile(join(h.projectPath, testFile), [
      'test("f1 s1", () => {});',
      'test("f1 s2", () => {});',
      'test("f2 s1", () => {});',
      'test("f2 s2", () => {});',
      'test("f3 s1", () => {});',
      'test("f3 s2", () => {});',
    ].join("\n"));

    const changes = [
      ...[1, 2, 3].map(num => ({
        op: "upsert_feature" as const,
        featureId: `f-${num}`,
        title: `Feature ${num}`,
        summary: `Summary ${num}`,
        behaviours: [{ id: `b-${num}`, layer: "inference" as const, text: `Behaviour ${num}` }],
        samples: [
          { id: `s-${num}-1`, layer: "hypothesis" as const, text: `Sample ${num}.1` },
          { id: `s-${num}-2`, layer: "hypothesis" as const, text: `Sample ${num}.2` },
        ],
      })),
      ...[1, 2, 3].map(num => ({
        op: "set_mapping" as const,
        featureId: `f-${num}`,
        paths: [`src/f${num}`, testFile],
      })),
      ...[1, 2, 3].flatMap(num => [1, 2].map(sampleNum => ({
        op: "bind_sample" as const,
        featureId: `f-${num}`,
        sampleId: `s-${num}-${sampleNum}`,
        test: { file: testFile, name: `f${num} s${sampleNum}` },
      }))),
    ];

    const result = await client.callTool({ name: "apply_board_changes", arguments: { expectedRev: 7, changes } });
    expect(result.isError).toBe(false);

    const board = await h.readBoard();
    expect(board.rev).toBe(8);
    expect(board.features.slice(0, 3)).toEqual(migratedInitialFeatures());
    const added = board.features.slice(3);
    expect(added).toHaveLength(3);
    expect(added.map(feature => feature.place)).toEqual([3, 4, 5]);
    for (const [index, feature] of added.entries()) {
      const num = index + 1;
      expect(feature).toMatchObject({
        id: `f-${num}`,
        title: `Feature ${num}`,
        summary: `Summary ${num}`,
        paths: [`src/f${num}`, testFile],
        behaviours: [{ id: `b-${num}`, layer: "inference", text: `Behaviour ${num}` }],
        samples: [
          {
            id: `s-${num}-1`, layer: "hypothesis", text: `Sample ${num}.1`,
            test: { file: testFile, name: `f${num} s1`, bodyHash: expect.stringMatching(/^[a-f0-9]{12}$/) },
          },
          {
            id: `s-${num}-2`, layer: "hypothesis", text: `Sample ${num}.2`,
            test: { file: testFile, name: `f${num} s2`, bodyHash: expect.stringMatching(/^[a-f0-9]{12}$/) },
          },
        ],
      });
    }
    expect(result.structuredContent).toEqual({ rev: 8, applied: 12, verified: true, created: {
      features: added.map(feature => feature.id),
      items: Object.fromEntries(added.map(({ id, behaviours, samples }) => [id, [...behaviours, ...samples].map(item => item.id)])),
    } });
  } finally {
    await h.close();
  }
});

test("apply_board_changes reports bad binds by index, then accepts unverified binds", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const file = "checks.test.ts";
    await writeFile(join(h.projectPath, file), 'test("it works", () => {});');
    const binding = { op: "bind_sample", featureId: draft.featureId, sampleId: "sample" };
    for (const [test, expectedError] of [
      [{ file, name: "it work" }, 'Closest test names: "it works"'],
      [{ file: "missing.test.ts", name: "it works" }, "Test file does not exist: missing.test.ts"],
    ] as const) {
      const invalid = await client.callTool({
        name: "apply_board_changes", arguments: {
          expectedRev: 7, changes: [{ op: "upsert_feature", ...draft }, { ...binding, test }],
        },
      });
      expect(invalid.isError).toBe(true);
      expect(invalid.structuredContent).toEqual({
        error: "Invalid board changes",
        errors: [{ index: 1, op: "bind_sample", error: expect.stringContaining(expectedError) }],
      });
      expect(await h.readBoard()).toEqual(initialBoard);
    }

    const dynamic = { file: "dynamic.test.ts", name: "computed title" };
    await writeFile(join(h.projectPath, dynamic.file), 'const title = "computed title"; test(title, () => {});');
    const result = await client.callTool({
      name: "apply_board_changes", arguments: {
        expectedRev: 7, changes: [
          { ...draft, op: "upsert_feature", samples: [...draft.samples, { ...draft.samples[0], id: "static" }] },
          { ...binding, test: dynamic },
          { ...binding, sampleId: "static", test: { file, name: "it works" } },
        ],
      },
    });
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toMatchObject({ verified: false });
    expect((await h.readBoard()).features.at(-1)?.samples[0].test).toEqual(dynamic);
  } finally {
    await h.close();
  }
});

test("apply_board_changes rejects invalid batches atomically with per-change errors and rejects stale revisions", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));

    const missingFeature = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 7,
        changes: [
          { op: "upsert_feature", featureId: "valid-draft", title: "Valid Draft" },
          { op: "set_mapping", featureId: "missing-feature", paths: ["src"] },
        ],
      },
    });
    expect(missingFeature.isError).toBe(true);
    expect(missingFeature.structuredContent).toEqual({
      error: "Invalid board changes",
      errors: [{ index: 1, op: "set_mapping", error: "Feature not found" }],
    });
    expect(await h.readBoard()).toEqual(initialBoard);

    const multipleErrors = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 7,
        changes: [
          {
            op: "upsert_feature", featureId: "ok", title: "OK",
            samples: [{ id: "s1", layer: "hypothesis", text: "ok" }],
          },
          { op: "bind_sample", featureId: "ok", sampleId: "missing-sample", test: { file: "a.test.ts", name: "t" } },
          { op: "set_mapping", featureId: "ok", paths: ["../outside"] },
          {
            op: "upsert_feature", featureId: "card-0", title: "Card 0",
            behaviours: [{ id: "fact", layer: "hypothesis", text: "Overwrite fact" }],
          },
        ],
      },
    });
    expect(multipleErrors.isError).toBe(true);
    expect(multipleErrors.structuredContent).toEqual({
      error: "Invalid board changes",
      errors: [
        { index: 1, op: "bind_sample", error: "Sample not found" },
        { index: 2, op: "set_mapping", error: expect.any(String) },
        { index: 3, op: "upsert_feature", error: "Fact entries cannot be edited" },
      ],
    });
    expect(await h.readBoard()).toEqual(initialBoard);

    for (const invalidChange of [
      { op: "upsert_feature", featureId: "bad", title: "Bad", confirmed: true },
      { op: "upsert_feature", featureId: "bad", title: "Bad", slot: { row: 2, col: 2 } },
      { op: "upsert_feature", featureId: "bad", title: "Bad", behaviours: [{ id: "f", layer: "fact", text: "x" }] },
    ]) {
      const schemaRejected = await client.callTool({
        name: "apply_board_changes",
        arguments: {
          expectedRev: 7,
          changes: [{ op: "upsert_feature", featureId: "ok", title: "OK" }, invalidChange],
        },
      });
      expect(schemaRejected.isError).toBe(true);
      expect(schemaRejected.content).toEqual([{ type: "text", text: expect.stringContaining("changes[1]") }]);
      expect(await h.readBoard()).toEqual(initialBoard);
    }

    const stale = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 6,
        changes: [{ op: "upsert_feature", featureId: "stale-draft", title: "Stale" }],
      },
    });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toEqual({ error: "Revision mismatch", rev: 7,
      read: 'Call get_board({ detail: "summary" }) for what is there now, then write again with this rev.' });
    expect(await h.readBoard()).toEqual(initialBoard);
  } finally {
    await h.close();
  }
});

test("both upsert tools reject protected layers and write intents directly", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ygg-mcp-intents-")));
  const boardFile = join(root, ".yggdrasill", "board.json");
  const server = new BoardMcpServer({ name: "board", version: "1.0.0" });
  const client = new Client({ name: "ygg-mcp-test", version: "1.0.0" });
  const readBoard = async () => boardSchema.parse(await storedBoard(boardFile).json());
  try {
    const board = structuredClone(initialBoard);
    board.features[0].samples.push(
      { id: "verdict", text: "Human decision", layer: "verdict" },
      { id: "fact", text: "Verified fact", layer: "fact" },
    );
    await mkdir(join(root, ".yggdrasill"));
    await gitLine(root, "init", "--quiet", "--template=");
    await writeFile(boardFile, JSON.stringify(board));
    await writeFile(join(root, "probe.test.ts"), 'test("probe", () => {});');
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    registerBoardTools(server, { projectPath: root });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const intent = { id: "intent", layer: "intent", text: "Expected outcome" };
    let expectedRev = 7;
    for (const name of ["apply_board_changes", "upsert_feature"]) {
      const upsert = (fields: object) => {
        const feature = { ...draft, featureId: "card-0", ...fields };
        return client.callTool({
          name,
          arguments: name === "upsert_feature" ? { expectedRev, ...feature } : {
            expectedRev, changes: [{ op: "upsert_feature", ...feature }],
          },
        });
      };
      const before = await readBoard();
      for (const item of [
        { ...intent, layer: "verdict" },
        { ...intent, layer: "fact" },
        { ...intent, proposed: false },
      ]) {
        for (const field of ["behaviours", "samples"]) {
          expect((await upsert({ [field]: [item] })).isError).toBe(true);
        }
      }
      expect(await readBoard()).toEqual(before);

      expect((await upsert({ behaviours: [intent], samples: [{ ...intent, id: "sample" }] })).isError).toBe(false);
      const saved = await readBoard();
      expect(saved.rev).toBe(++expectedRev);
      expect(saved.features[0]).toMatchObject({
        behaviours: [initialBoard.features[0].behaviours[0], intent],
        samples: [...board.features[0].samples, { ...intent, id: "sample" }],
      });

      const inference = { ...intent, layer: "inference", text: "Revised wording" } as const;
      expect((await upsert({ behaviours: [inference], samples: [{ ...inference, id: "sample" }] })).isError).toBe(false);
      const revised = await readBoard();
      expect(revised.rev).toBe(++expectedRev);
      expect(revised.features[0].behaviours[1]).toEqual(inference);
      expect(revised.features[0].samples[2]).toEqual({ ...inference, id: "sample", place: 2 });
    }

    const testBinding = { file: "probe.test.ts", name: "probe" };
    const before = await readBoard();
    for (const sampleId of ["verdict", "fact"]) {
      const bind = { featureId: "card-0", sampleId, test: testBinding };
      expect((await client.callTool({
        name: "bind_sample", arguments: { ...bind, expectedRev },
      })).isError).toBe(true);
      expect((await client.callTool({
        name: "apply_board_changes", arguments: { expectedRev, changes: [{ ...bind, op: "bind_sample" }] },
      })).isError).toBe(true);
    }
    expect(await readBoard()).toEqual(before);
    expect((await client.callTool({
      name: "bind_sample", arguments: { featureId: "card-0", sampleId: "sample", test: testBinding, expectedRev },
    })).isError).toBe(false);
    expect((await readBoard()).features[0].samples[2]).toMatchObject({ test: testBinding });
  } finally {
    await client.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("set_test_command validates, stores without executing, and works standalone and in apply_board_changes", async () => {
  const h = await harness();
  try {
    const client = await h.connect(new StreamableHTTPClientTransport(httpURL((await h.startAgent("http")).servers)));
    const marker = join(h.dir, "should-not-run.txt");
    const cmd = `touch ${JSON.stringify(marker)} && bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"`;

    const stored = await client.callTool({
      name: "set_test_command",
      arguments: { expectedRev: 7, testCommand: cmd },
    });
    expect(stored.isError).toBe(false);
    expect(stored.structuredContent).toEqual({ rev: 8, applied: 1 });
    expect(await h.readBoard()).toEqual({ ...initialBoard, rev: 8, rowSpans: { _unsorted: [1, 1, 1] }, features: migratedInitialFeatures(), testCommand: cmd });
    expect(await Bun.file(marker).exists()).toBe(false);

    const maxLenCmd = "x".repeat(500);
    const subdir = "pkg";
    await mkdir(join(h.projectPath, subdir), { recursive: true });
    const withCwdAndJunit = await client.callTool({
      name: "set_test_command",
      arguments: {
        expectedRev: 8, testCommand: maxLenCmd, testCwd: subdir, junitPath: "reports/junit.xml", testTimeoutSec: 1200,
      },
    });
    expect(withCwdAndJunit.isError).toBe(false);
    expect(withCwdAndJunit.structuredContent).toEqual({ rev: 9, applied: 1 });
    expect(await h.readBoard()).toEqual({
      ...initialBoard, rev: 9, rowSpans: { _unsorted: [1, 1, 1] }, features: migratedInitialFeatures(), testCommand: maxLenCmd, testCwd: subdir, junitPath: "reports/junit.xml", testTimeoutSec: 1200,
    });

    const clearedCwdAndJunit = await client.callTool({
      name: "set_test_command",
      arguments: { expectedRev: 9, testCommand: "bun test" },
    });
    expect(clearedCwdAndJunit.isError).toBe(false);
    expect(clearedCwdAndJunit.structuredContent).toEqual({ rev: 10, applied: 1, warning: expect.stringContaining("$YGG_JUNIT_PATH") });
    const snapshotRev10 = await h.readBoard();
    expect(snapshotRev10).toEqual({ ...initialBoard, rev: 10, rowSpans: { _unsorted: [1, 1, 1] }, features: migratedInitialFeatures(), testCommand: "bun test" });

    for (const boundaryTimeout of [10, 3600]) {
      const okBoundary = await client.callTool({
        name: "set_test_command",
        arguments: { expectedRev: (await h.readBoard()).rev, testCommand: "bun test", testTimeoutSec: boundaryTimeout },
      });
      expect(okBoundary.isError).toBe(false);
      expect((await h.readBoard()).testTimeoutSec).toBe(boundaryTimeout);
    }
    const resetRev = await client.callTool({
      name: "set_test_command",
      arguments: { expectedRev: (await h.readBoard()).rev, testCommand: "bun test" },
    });
    expect(resetRev.isError).toBe(false);
    const revAfterTimeoutBoundaries = (await h.readBoard()).rev;
    expect(revAfterTimeoutBoundaries).toBe(13);
    const snapshotRev13 = await h.readBoard();
    expect(snapshotRev13).toEqual({ ...initialBoard, rev: 13, rowSpans: { _unsorted: [1, 1, 1] }, features: migratedInitialFeatures(), testCommand: "bun test" });

    const outside = join(h.dir, "outside-junit");
    await mkdir(outside);
    await symlink(outside, join(h.projectPath, "junit-link"));
    await writeFile(join(h.projectPath, "not-a-dir.txt"), "hello\n");

    for (const invalid of [
      { testCommand: "" },
      { testCommand: "   " },
      { testCommand: "bun test\necho hi" },
      { testCommand: "bun test\recho hi" },
      { testCommand: "x".repeat(501) },
      { testCommand: "bun test", junitPath: "../escape.xml" },
      { testCommand: "bun test", junitPath: "junit-link/report.xml" },
      { testCommand: "bun test", testCwd: "../x" },
      { testCommand: "bun test", testCwd: "nonexistent" },
      { testCommand: "bun test", testCwd: "not-a-dir.txt" },
      { testCommand: "bun test", testCwd: "/tmp" },
      { testCommand: "bun test", testCwd: "junit-link" },
      { testCommand: "bun test", testTimeoutSec: 9 },
      { testCommand: "bun test", testTimeoutSec: 0 },
      { testCommand: "bun test", testTimeoutSec: -5 },
      { testCommand: "bun test", testTimeoutSec: 3601 },
      { testCommand: "bun test", testTimeoutSec: 12.5 },
    ]) {
      const rejected = await client.callTool({
        name: "set_test_command",
        arguments: { expectedRev: revAfterTimeoutBoundaries, ...invalid },
      });
      expect(rejected.isError).toBe(true);
      expect(await h.readBoard()).toEqual(snapshotRev13);
    }

    const stale = await client.callTool({
      name: "set_test_command",
      arguments: { expectedRev: 9, testCommand: "bun test" },
    });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toEqual({ error: "Revision mismatch", rev: 13,
      read: expect.stringContaining('get_board({ detail: "summary" })') });
    expect(await h.readBoard()).toEqual(snapshotRev13);

    const batched = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 13,
        changes: [
          { op: "upsert_feature", featureId: "runner", title: "Runner" },
          {
            op: "set_test_command",
            testCommand: 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"',
            testCwd: subdir,
            junitPath: "out/junit.xml",
            testTimeoutSec: 450,
          },
        ],
      },
    });
    expect(batched.isError).toBe(false);
    const snapshotRev14 = await h.readBoard();
    expect(snapshotRev14.rev).toBe(14);
    expect(snapshotRev14.testCommand).toBe('bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"');
    expect(snapshotRev14.testCwd).toBe(subdir);
    expect(snapshotRev14.junitPath).toBe("out/junit.xml");
    expect(snapshotRev14.testTimeoutSec).toBe(450);
    expect(snapshotRev14.features.at(-1)?.id).toBe("runner");

    const badBatchPath = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 14,
        changes: [
          { op: "upsert_feature", featureId: "should-rollback", title: "Rollback" },
          { op: "set_test_command", testCommand: "bun test", junitPath: "../outside.xml" },
        ],
      },
    });
    expect(badBatchPath.isError).toBe(true);
    expect(badBatchPath.structuredContent).toEqual({
      error: "Invalid board changes",
      errors: [{ index: 1, op: "set_test_command", error: expect.any(String) }],
    });
    expect(await h.readBoard()).toEqual(snapshotRev14);

    const badBatchCwd = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 14,
        changes: [
          { op: "upsert_feature", featureId: "should-rollback-cwd", title: "Rollback Cwd" },
          { op: "set_test_command", testCommand: "bun test", testCwd: "nonexistent" },
        ],
      },
    });
    expect(badBatchCwd.isError).toBe(true);
    expect(badBatchCwd.structuredContent).toEqual({
      error: "Invalid board changes",
      errors: [{ index: 1, op: "set_test_command", error: expect.stringContaining("does not exist") }],
    });
    expect(await h.readBoard()).toEqual(snapshotRev14);

    for (const invalidTimeout of [9, 3601, 10.5]) {
      const badBatchTimeout = await client.callTool({
        name: "apply_board_changes",
        arguments: {
          expectedRev: 14,
          changes: [
            { op: "upsert_feature", featureId: "should-rollback-timeout", title: "Rollback Timeout" },
            { op: "set_test_command", testCommand: "bun test", testTimeoutSec: invalidTimeout },
          ],
        },
      });
      expect(badBatchTimeout.isError).toBe(true);
      expect(await h.readBoard()).toEqual(snapshotRev14);
    }

    const badBatchNewline = await client.callTool({
      name: "apply_board_changes",
      arguments: {
        expectedRev: 14,
        changes: [
          { op: "upsert_feature", featureId: "should-rollback", title: "Rollback" },
          { op: "set_test_command", testCommand: "bun test\nrm -rf /" },
        ],
      },
    });
    expect(badBatchNewline.isError).toBe(true);
    expect(await h.readBoard()).toEqual(snapshotRev14);
  } finally {
    await h.close();
  }
}, 20_000);

test("MCP scopes coordinator profiles and denies ask_question from a foreign coordinator session", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-mcp-profiles-")));
  const store = openStore(":memory:");
  try {
    await gitLine(dir, "init", "--quiet", "--template=");
    const { project } = store.addProject(dir);
    const profiles = {
      list: () => [
        { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
        { id: "4b8c0d55-6f43-4c5e-9d2a-0f1e2d3c4b5a", name: "Claude Code · Opus 5.5", agentId: "claude", model: "opus-model",
          defaultMode: "default", env: [
            { key: "API_TOKEN", secret: true, value: "••••", hasValue: true },
            { key: "BASE_URL", secret: false, value: "https://profile-env.invalid" },
          ] },
      ],
    } as unknown as Pick<Profiles, "list">;
    expect(JSON.stringify(coordinatorProfiles(profiles))).toBe(JSON.stringify([
      { id: "default:codex", name: "Codex · default", agentId: "codex", builtIn: true, autonomousEligible: true },
      { id: "4b8c0d55-6f43-4c5e-9d2a-0f1e2d3c4b5a", name: "Claude Code · Opus 5.5", agentId: "claude", model: "opus-model", builtIn: false, autonomousEligible: true },
    ]));
    const mcp = createMcpService({ store, origin: () => "http://127.0.0.1:9", bridgePath: bridge });
    const selected = randomUUID();
    const state = store.m8.project(project.id);
    state.conversation.coordinator = { profileId: "default:codex", sessionId: selected, status: "running" };
    store.m8.saveProject(state);
    const questionSessions: string[] = [];
    const engine = {
      project: () => project,
      tools: (_project: unknown, sessionId: string, role?: string) =>
        role === "task-worker" ? { kind: "worker", ask: () => null } : {
          kind: "coordinator", workerPool: () => undefined, acceptance: {}, ask: () => { questionSessions.push(sessionId); },
        },
    } as unknown as M8Engine;
    registerTaskTools(mcp, engine, profiles);
    async function toolCalls(role: "coordinator" | "task-worker", id: string) {
      const issued = mcp.issue({ id, projectId: project.id, access: "rw", role });
      const [server] = issued.serversFor({ mcpHttp: true, mcpStdio: false } as AgentCapabilities);
      if (!server || !("url" in server)) throw new Error("Expected an HTTP MCP server");
      const token = new URL(server.url).pathname.split("/").at(-1)!;
      const client = new Client({ name: "profiles-test", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(server.url), {
        fetch: (input, init) => mcp.handle(new Request(input, init), token),
      }));
      try {
        const names = (await client.listTools()).tools.map(tool => tool.name);
        const call = await client.callTool({ name: "list_profiles", arguments: {} });
        const question = await client.callTool({ name: "ask_question", arguments: { text: "Which format?", featureIds: ["one"] } });
        return { names, call, question };
      } finally {
        await client.close();
        issued.revoke();
      }
    }
    const coordinator = await toolCalls("coordinator", selected);
    expect(coordinator.names).toContain("list_profiles");
    expect(coordinator.names).toContain("create_task");
    expect(coordinator.question.isError).toBeFalsy();
    const foreign = await toolCalls("coordinator", randomUUID());
    expect(foreign.question).toMatchObject({ isError: true, content: [{ text: "The coordinator session is not selected" }] });
    expect(questionSessions).toEqual([selected]);
    const worker = await toolCalls("task-worker", randomUUID());
    expect(worker.names).toContain("ask_question");
    expect(worker.names).not.toContain("list_profiles");
    expect(worker.call.isError).toBeTrue();
    expect(worker.question.isError).toBeTrue();
    expect(JSON.stringify(worker.call)).not.toContain("Opus 5.5");
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
