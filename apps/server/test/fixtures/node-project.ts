import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gitLine } from "../../src/board/git.js";

/** The real Node, if this machine has one. */
export const node = Bun.which("node");
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
/** NODE_TEST_CONTEXT makes a nested `node --test` report to its parent instead of writing a report. */
export const nodeTestCommand = (files = "") => `env -u NODE_TEST_CONTEXT ${quote(node ?? "node")} --test --test-reporter=junit ` +
  `--test-reporter-destination="$YGG_JUNIT_PATH" ${files}`.trim();

export const nodeProject: Record<string, string> = {
  "test/math.test.js": `const { test, describe, it } = require("node:test");
const assert = require("node:assert/strict");
test("adds", () => assert.equal(1 + 1, 2));
test('says "hi"', () => {});
test("fails by assertion", () => assert.equal(1, 2));
test("fails by exception", () => { null.x; });
test("mentions an assertion", () => { throw new Error("cause: AssertionError [ERR_ASSERTION]: no"); });
test("wraps an assertion", () => { throw new Error("wrapped", { cause: new assert.AssertionError({ message: "inner" }) }); });
test("throws like chai", () => { throw Object.assign(new Error("expected 1 to equal 2"), { name: "AssertionError" }); });
test("times out", { timeout: 20 }, () => new Promise(resolve => setTimeout(resolve, 200)));
test("is skipped", { skip: true }, () => {});
test("is still to do", { todo: true }, () => assert.ok(false));
describe("outer", () => {
  describe("inner", { concurrency: 1 }, () => {
    it("is nested", () => {});
    for (const n of [1, 2]) it(\`runs case \${n}\`, () => {});
  });
});
test("parent", async t => {
  await t.test("child", () => {});
  await t.test("middle", async t => { await t.test("leaf", () => {}); });
});
`,
  "test/hooks.test.mjs": `import assert from "node:assert/strict";
import { beforeEach, describe, it, test } from "node:test";
describe("with a broken hook", () => {
  beforeEach(() => assert.ok(false));
  it("never starts", () => {});
});
test("same name", () => {});
describe("hooks", () => it("same title", () => {}));
`,
  "test/other.test.mjs": `import { describe, it, test } from "node:test";
test("same name", () => {});
describe("other", () => it("same title", () => {}));
`,
  "test/load.test.mjs": 'import "./missing.mjs";\n',
};

export async function writeFiles(root: string, files: Record<string, string>) {
  for (const [file, source] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), source);
  }
}

export async function initRepository(root: string, files: Record<string, string>) {
  await mkdir(root, { recursive: true });
  await gitLine(root, "init", "--quiet");
  await writeFiles(root, files);
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "core.hooksPath=/dev/null",
    "commit", "--quiet", "--no-gpg-sign", "-m", "Node project");
}
