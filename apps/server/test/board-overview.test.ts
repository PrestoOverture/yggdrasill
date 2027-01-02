import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gitLine } from "../src/board/git.js";
import { listPaths, overviewLimit } from "../src/board/overview.js";
import { registerBoardReadTool, registerBoardTools } from "../src/mcp/board-tools.js";

async function write(root: string, file: string, source: string) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), source);
}

/** A repository without a Board and the Board tools as an agent calls them. `outside` is a folder next to it. */
async function withRepository(run: (repository: {
  root: string; outside: string; call(name: string, args?: Record<string, unknown>): Promise<{ data: any; bytes: number; isError: boolean }>;
}) => Promise<void>) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ygg-overview-")));
  const [root, outside] = [join(dir, "project"), join(dir, "outside")];
  const client = new Client({ name: "agent", version: "1" });
  try {
    await Promise.all([mkdir(root), mkdir(outside)]);
    await gitLine(root, "init", "--quiet", "--initial-branch=main");
    await gitLine(root, "config", "user.name", "Board fixture");
    await gitLine(root, "config", "user.email", "board@example.test");
    const server = new McpServer({ name: "board", version: "1" });
    registerBoardReadTool(server, root, undefined, undefined, text => text.replaceAll("s3cret-value", "••••"));
    registerBoardTools(server, { projectPath: root });
    const [near, far] = InMemoryTransport.createLinkedPair();
    await server.connect(far);
    await client.connect(near);
    await run({ root, outside, async call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const [{ text }] = result.content as { text: string }[];
      return { data: result.structuredContent, bytes: Buffer.byteLength(text), isError: Boolean(result.isError) };
    } });
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("a project without a Board gets an overview of its tracked files, README and test setup", async () => {
  await withRepository(async ({ root, outside, call }) => {
    await write(root, "README.md", "# Tables\n\nPrints tables. Token s3cret-value.\n");
    await write(root, "package.json", JSON.stringify({ scripts: { test: "bun test src", build: "tsc" }, token: "not-shown" }));
    await write(root, "src/table.ts", "");
    await write(root, "src/table.test.ts", "");
    await write(root, "test/fixtures/data.json", "{}");
    await write(root, "Cargo.toml", "[package]\n");
    await gitLine(root, "add", "-A");
    // Neither an untracked file nor what lies outside is read, also where Git tracks the path that leads there.
    await write(root, "untracked.test.ts", "");
    await write(root, "apps/local/package.json", JSON.stringify({ scripts: { test: "jest untracked-secret" } }));
    await write(outside, "README.md", "outside-secret");
    await write(outside, "package.json", JSON.stringify({ scripts: { test: "outside-secret" } }));
    await symlink(join(outside, "README.md"), join(root, "README.rst"));
    await write(root, "tool/package.json", "{}");
    await gitLine(root, "add", "--", "README.rst", "tool/package.json");
    await rm(join(root, "tool"), { recursive: true });
    await symlink(outside, join(root, "tool"));

    const { data, isError, bytes } = await call("get_board", { detail: "summary" });
    expect(isError).toBe(false);
    expect(bytes).toBeLessThanOrEqual(overviewLimit);
    expect(data).toMatchObject({
      rev: 0, testFileCount: 1, testFiles: ["src/table.test.ts"],
      readme: { file: "README.md", text: "# Tables\n\nPrints tables. Token ••••.\n" },
      testScripts: [{ file: "package.json", script: "test", command: "bun test src" }],
      testRunners: [expect.stringContaining("bun test --reporter=junit"), "cargo test"],
    });
    expect(data.files).toContain("src/table.ts");
    expect(JSON.stringify(data)).not.toMatch(/untracked|outside-secret|not-shown|s3cret|jest/);
    // A named feature is no reason for an error either.
    expect((await call("get_board", { featureIds: ["grid"] })).data.rev).toBe(0);
  });
});

test("a README that only links outside is left out", async () => {
  await withRepository(async ({ root, outside, call }) => {
    await write(outside, "secret.md", "outside-secret");
    await symlink(join(outside, "secret.md"), join(root, "README.md"));
    await gitLine(root, "add", "-A");
    const { data } = await call("get_board");
    expect(data.readme).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain("outside-secret");
  });
});

for (const [shape, path] of [
  ["in many folders", (index: number) => `packages/package_${index % 200}/${index % 10 ? "src" : "test"}/module_${index}.test.ts`],
  ["in one folder", (index: number) => `module_with_a_long_name_${index}.test.ts`],
] as const) {
  test(`20,000 files ${shape} and a Chinese README stay within the limit`, async () => {
    await withRepository(async ({ root, call }) => {
      await write(root, "README.md", "# 表格\n\n" + "这是一个把数据排成表格的小库，支持很多种样式。\n".repeat(3000));
      await gitLine(root, "add", "README.md");
      const blob = await gitLine(root, "hash-object", "-w", "README.md");
      // Index entries are all that the overview lists, so 20,000 files need not exist.
      const index = Bun.spawn(["git", "-C", root, "update-index", "--index-info"], {
        stdin: new TextEncoder().encode(Array.from({ length: 20_000 }, (_, i) => `100644 ${blob}\t${path(i)}\n`).join("")),
      });
      expect(await index.exited).toBe(0);
      const { data, bytes } = await call("get_board", { detail: "summary" });
      expect(bytes).toBeLessThanOrEqual(overviewLimit);
      expect(data.fileCount).toBe(20_001);
      expect(data.testFileCount).toBeGreaterThan(1000);
      expect(data.files.join("\n")).toMatch(shape === "in one folder" ? /… and \d+ more files/ : /packages\/.*\(\d+ files\)/);
      expect(data.readme.cut).toBe(true);
      expect(data.readme.text).toStartWith("# 表格");
      expect(data.readme.text.length).toBeGreaterThan(500);
    });
  });
}

test("folders open while there is room, and every file is counted once", () => {
  const paths = ["README.md", "src/a.ts", "src/b.ts", ...Array.from({ length: 500 }, (_, i) => `data/row_${i}.csv`)];
  expect(listPaths(paths, 200)).toEqual(["README.md", "src/a.ts", "src/b.ts", "data/ (500 files)"]);
});

const ids = Array.from({ length: 9 }, (_, feature) => `output-table-format-${feature}`);
/** Nine features with sixty samples in one write, as a large branch of a draft has them. */
const changes = (file: string) => [
  { op: "upsert_branch", branchId: "output-formats", name: "输出格式" },
  ...ids.map((featureId, feature) => ({
    op: "upsert_feature", featureId, branchId: "output-formats", title: `表格输出格式 ${feature}`, summary: "把数据排成表格".repeat(5),
    behaviours: [{ id: `${featureId}-behaviour`, layer: "intent", text: "每一列都按最宽的内容对齐".repeat(3) }],
    samples: Array.from({ length: feature < 6 ? 7 : 6 }, (_, sample) => ({
      id: `${featureId}-sample-${sample}`, layer: "intent", text: "带有中文的单元格也能对齐".repeat(3),
      covers: { file, prefix: `test_${feature}_${sample}_` },
    })),
  })),
];

test("a write of nine features with sixty samples gets a short reply that repeats no text", async () => {
  await withRepository(async ({ root, call }) => {
    await write(root, "test_output.py", "");
    const written = await call("apply_board_changes", { expectedRev: 0, changes: changes("test_output.py") });
    expect(written.isError).toBe(false);
    expect(written.bytes).toBeLessThan(overviewLimit);
    expect(written.data).toMatchObject({ rev: 1, applied: 10, created: { branches: ["output-formats"], features: ids } });
    // Samples with groups are named there, what else is new under `items`.
    expect(written.data.created.items).toEqual(Object.fromEntries(ids.map(id => [id, [`${id}-behaviour`]])));
    expect(written.data.groups).toHaveLength(60);
    expect(written.data.note).toContain("not counted");
    expect(JSON.stringify(written.data)).not.toMatch(/[表格单元]/);
    // The same again creates nothing.
    const again = await call("apply_board_changes", { expectedRev: 1, changes: changes("test_output.py") });
    expect(again.data.created).toBeUndefined();

    const stale = await call("apply_board_changes", { expectedRev: 1, changes: changes("test_output.py") });
    expect(stale.data).toMatchObject({ error: "Revision mismatch", rev: 2 });
    expect(stale.data.read).toContain(`get_board({ featureIds: ${JSON.stringify(ids)} })`);
    expect(stale.bytes).toBeLessThan(overviewLimit);

    // Sixty errors don't all fit. The reply says how many it leaves out.
    const refused = await call("apply_board_changes", { expectedRev: 2, changes: changes(`${"missing_".repeat(40)}.py`) });
    expect(refused.bytes).toBeLessThan(overviewLimit);
    expect(refused.data).toMatchObject({ error: "Invalid board changes", errors: expect.any(Array) });
    expect(refused.data.errors.length + refused.data.omitted).toBe(60);
  });
});
