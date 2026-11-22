import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  boardRunSchema, boardStateSchema, boardViewSchema, type Board, type Sample,
} from "@ygg/protocol";
import { bodyHash } from "../src/board/body-hash.js";
import { loadBoard } from "../src/board/files.js";
import { gitLine, openRepository } from "../src/board/git.js";
import { parseJUnit } from "../src/board/junit.js";
import { runBoardTests } from "../src/board/run.js";
import { boardStatePath, readBoardState } from "../src/board/state.js";
import { createRequestHandler } from "../src/http/handler.js";
import { openStore } from "../src/store/index.js";

const origin = "http://127.0.0.1:4317";
const token = "board-test-token";
const testFile = "tests/probe.test.ts";
const testName = "Outer > Inner > works";
const bound: Sample = {
  id: "bound", text: "Runs the probe", layer: "fact", test: { file: testFile, name: testName },
};
const unbound: Sample = { id: "unbound", text: "Has no test", layer: "fact" };
const testCommand = 'bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH"';

function probe(expected: number): string {
  return `import { describe, expect, test } from "bun:test";
describe("Outer", () => describe("Inner", () => {
  test("works", () => expect(1).toBe(${expected}));
  test.skip("skipped", () => {});
}));\n`;
}

async function write(root: string, file: string, source: string) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, source);
}

async function commit(root: string, subject: string): Promise<string> {
  await gitLine(root, "add", "-A");
  await gitLine(root, "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-gpg-sign", "-m", subject);
  return gitLine(root, "rev-parse", "HEAD");
}

function boardFixture(): Board {
  return {
    version: 1, rev: 1, testCommand, features: [
      {
        id: "owned", title: "Owned", slot: { row: 0, col: 0 }, confirmed: true,
        paths: ["src"], behaviours: [], samples: [bound],
      },
      {
        id: "mixed", title: "Mixed", slot: { row: 0, col: 1 }, confirmed: true,
        paths: [], behaviours: [], samples: [
          unbound,
          bound,
          { ...bound, id: "absent", test: { file: testFile, name: "absent" } },
          { ...bound, id: "skipped", test: { file: testFile, name: "Outer > Inner > skipped" } },
        ],
      },
    ],
  };
}

async function withRepository(run: (fixture: {
  root: string; folder: string; board: Board; store: ReturnType<typeof openStore>;
}) => Promise<void>) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "ygg-board-")));
  const root = join(folder, "repo");
  const store = openStore(":memory:");
  try {
    await mkdir(root);
    await gitLine(root, "init", "--quiet");
    await gitLine(root, "config", "user.name", "Board fixture");
    await gitLine(root, "config", "user.email", "board@example.test");
    await write(root, testFile, probe(1));
    await run({ root, folder, board: boardFixture(), store });
  } finally {
    store.close();
    await rm(folder, { recursive: true, force: true });
  }
}

function boardApi(store: ReturnType<typeof openStore>, root: string) {
  const { project } = store.addProject(root);
  const handle = createRequestHandler({ store, token, webRoot: "" });
  const connection = { origin, upgrade: () => false };
  async function request(suffix = "", init?: RequestInit) {
    return (await handle(new Request(`${origin}/api/projects/${project.id}/board${suffix}`, {
      headers: { Authorization: `Bearer ${token}`, Origin: origin },
      ...init,
    }), connection))!;
  }
  return {
    request,
    async get() {
      const response = await request();
      expect(response.status).toBe(200);
      return boardViewSchema.parse(await response.json());
    },
    async run() {
      const response = await request("/test-run", { method: "POST" });
      expect(response.status).toBe(200);
      return boardRunSchema.parse(await response.json());
    },
    seen(eventSeq: number, commit: string) {
      return request("/seen", { method: "POST", body: JSON.stringify({ eventSeq, commit }) });
    },
  };
}

test("board statuses distinguish clean passes, failures, stale test files, stale bodies and missing tests", async () => {
  await withRepository(async ({ root, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Add fixture board and probe");
    const api = boardApi(store, root);

    const before = await api.get();
    expect(before.features[0].samples[0].status).toBe("untested");
    expect(before.lastRun).toBeUndefined();

    const passed = await api.run();
    expect(passed).toMatchObject({ commit: initial, dirty: false, exitCode: 0 });
    let view = await api.get();
    expect(view.lastRun?.id).toBe(passed.id);
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(view.features[0].samples[0]).toMatchObject({
      status: "passed_unfalsified", runCommit: initial, result: { file: testFile, name: testName, status: "passed" },
    });
    expect(view.features[1].status).toBe("untested");
    expect(view.features[1].samples.map(sample => sample.status))
      .toEqual(["untested", "passed_unfalsified", "untested", "untested"]);

    await write(root, testFile, probe(2));
    const broken = await commit(root, "Break the probe");
    const failed = await api.run();
    expect(failed).toMatchObject({ commit: broken, dirty: false, exitCode: 1 });
    view = await api.get();
    expect(view.features[0].samples[0].status).toBe("failed");
    expect(view.features[1].status).toBe("failed");

    await write(root, "README.md", "Unrelated to the failing probe");
    const afterFailure = await commit(root, "Change an unrelated file after a failure");
    view = await api.get();
    expect(view.head).toBe(afterFailure);
    expect(view.features[0].samples[0]).toMatchObject({ status: "failed", runCommit: broken });
    expect(view.features[0].status).toBe("failed");

    await write(root, testFile, probe(1));
    await commit(root, "Restore the probe");
    await api.run();
    const commented = "// A comment outside the test body\n" + probe(1);
    await write(root, testFile, commented);
    await commit(root, "Touch only the test file without changing its body");
    expect(bodyHash(testFile, commented, testName)).toBe(bodyHash(testFile, probe(1), testName));
    view = await api.get();
    expect(view.features[0].samples[0].status).toBe("stale");
    expect(view.features[1].samples[0].status).toBe("untested");
    expect(view.features[1].status).toBe("stale");

    const clean = await api.run();
    expect(clean.dirty).toBe(false);
    await write(root, testFile, probe(2));
    view = await api.get();
    expect(view.head).toBe(clean.commit);
    expect(view.features[0].samples[0].status).toBe("stale");

    await write(root, testFile, commented);
    await write(root, "scratch.txt", "dirty at launch");
    const dirty = await api.run();
    expect(dirty).toMatchObject({ commit: clean.commit, dirty: true, exitCode: 0 });
    await rm(join(root, "scratch.txt"));
    view = await api.get();
    expect(view.features[0].status).toBe("stale");
    expect(view.features[1].samples[3].status).toBe("untested");

    const rerun = await api.run();
    expect(rerun.dirty).toBe(false);
    await write(root, "README.md", "Unrelated to the passing probe");
    const afterPass = await commit(root, "Change an unrelated file after a pass");
    view = await api.get();
    expect(view.head).toBe(afterPass);
    expect(view.features[0].samples[0]).toMatchObject({
      status: "passed_unfalsified", runCommit: rerun.commit,
    });
    expect(view.features[0].status).toBe("passed_unfalsified");
    expect(view.features[1].samples[3].status).toBe("untested");

    await write(root, "src/owned.ts", "export const feature = true;");
    await commit(root, "Change a feature path");
    view = await api.get();
    expect(view.features[0].samples[0].status).toBe("stale");
    expect(view.features[1].samples[1].status).toBe("passed_unfalsified");
  });
});

test("JUnit parses nested suites, inherited and overriding file attributes, and classname fallback", () => {
  const root = "/fixture";
  const results = parseJUnit(`<?xml version="1.0"?>
    <testsuites>
      <testsuite name="tests/a.test.ts" file="tests/a.test.ts">
        <testsuite name="Outer">
          <testsuite name="Inner">
            <testcase name="passes &amp; returns" classname="Inner &gt; Outer" time="0.01"/>
            <testcase name="fails" file="/fixture/tests/b.test.ts">
              <failure message="Expected &lt;2&gt;"/>
            </testcase>
            <testcase name="skips"><skipped /></testcase>
            <testcase name="errors"><error><![CDATA[runner error]]></error></testcase>
            <testcase name="other repo" file="/elsewhere/b.test.ts"/>
          </testsuite>
        </testsuite>
      </testsuite>
      <testsuite name="Flat"><testcase name="class file" classname="tests/c.test.ts"/></testsuite>
    </testsuites>`, root);
  expect(results).toEqual([
    { file: "tests/a.test.ts", name: "Outer > Inner > passes & returns", status: "passed", durationMs: 10 },
    { file: "tests/b.test.ts", name: "Outer > Inner > fails", status: "failed", message: "Expected <2>" },
    { file: "tests/a.test.ts", name: "Outer > Inner > skips", status: "skipped" },
    { file: "tests/a.test.ts", name: "Outer > Inner > errors", status: "failed", message: "runner error" },
    { file: "tests/c.test.ts", name: "Flat > class file", status: "passed" },
  ]);
  expect(() => parseJUnit("<testsuite><testcase></testsuite>", root)).toThrow();
});

test("JS and TS body hashes use the balanced call and handle comments and delimiters inside literals", () => {
  const source = 'const before = 1;\nit("x", () => { /* ) */ return `)${foo(/\\)/)}`; });';
  expect(bodyHash("probe.ts", source, "suite > x")).toMatch(/^[0-9a-f]{12}$/);
  expect(bodyHash("probe.js", source, "x")).toBe(bodyHash("probe.ts", source, "suite > x"));
  expect(bodyHash("probe.ts", source.replace("before = 1", "before = 2"), "x"))
    .toBe(bodyHash("probe.ts", source, "x"));
  expect(bodyHash("probe.ts", source.replace("foo(", "bar("), "x"))
    .not.toBe(bodyHash("probe.ts", source, "x"));
  expect(bodyHash("probe.ts", source, "missing")).toBeUndefined();
});

test("board since last seen lists later commits and maps Git pathspecs and unlinked files", async () => {
  await withRepository(async ({ root, board, store }) => {
    board.features[0].paths = [":(glob)src/**/*.ts", ":(exclude)src/ignored.ts"];
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    await write(root, "README.md", "Already seen");
    const initial = await commit(root, "Initial board");
    const api = boardApi(store, root);
    expect(await api.get()).toMatchObject({
      sinceLastSeen: null, unlinked: { files: [], commits: [] },
    });
    expect((await api.seen(3, "HEAD")).status).toBe(400);
    expect((await api.seen(3, initial)).status).toBe(204);
    expect((await api.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });

    await write(root, "src/nested/owned.ts", "export const feature = true;");
    await write(root, "src/ignored.ts", "export const ignored = true;");
    const mixed = await commit(root, "Change a mapped and an excluded path");
    await write(root, "notes.txt", "Unlinked");
    const unmatched = await commit(root, "Add a standalone note");

    const view = await api.get();
    expect(view.sinceLastSeen).toEqual({
      commits: [
        { sha: unmatched, subject: "Add a standalone note", files: ["notes.txt"] },
        { sha: mixed, subject: "Change a mapped and an excluded path", files: ["src/ignored.ts", "src/nested/owned.ts"] },
      ],
      changedFeatureIds: ["owned"],
    });
    expect(view.features.map(feature => feature.changedSinceSeen)).toEqual([true, false]);
    expect(view.unlinked).toEqual({ files: ["notes.txt", "src/ignored.ts"], commits: [unmatched, mixed] });
    expect((await api.seen(9, unmatched)).status).toBe(204);
    expect((await api.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });
  });
});

test("board rejects traversal, absolute paths, and test symlinks outside the repository", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    const outside = join(folder, "outside.test.ts");
    await writeFile(outside, probe(1));
    await symlink(outside, join(root, "alias.test.ts"));
    const api = boardApi(store, root);
    for (const file of ["../outside.test.ts", outside, join(root, testFile), "alias.test.ts"]) {
      const features = [{ ...board.features[0], samples: [{ ...bound, test: { file, name: testName } }] }];
      await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, features }));
      const response = await api.request();
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining("repository") });
    }
    await write(root, ".yggdrasill/board.json", JSON.stringify({ ...board, junitPath: "../report.xml" }));
    expect((await api.request("/test-run", { method: "POST" })).status).toBe(400);
  });
});

test("linked Git worktrees read and update the main worktree's state.json", async () => {
  await withRepository(async ({ root, folder, board, store }) => {
    await write(root, ".yggdrasill/board.json", JSON.stringify(board));
    const initial = await commit(root, "Add board for linked worktree");
    const main = boardApi(store, root);
    const run = await main.run();

    const linkedRoot = join(folder, "linked");
    await gitLine(root, "worktree", "add", "--quiet", "--detach", linkedRoot);
    const linked = boardApi(store, linkedRoot);
    const primaryState = await boardStatePath(await openRepository(root));
    const linkedState = await boardStatePath(await openRepository(linkedRoot));
    expect(linkedState).toBe(join(root, ".git", "yggdrasill", "state.json"));
    expect(linkedState).toBe(primaryState);
    expect((await linked.get()).lastRun?.id).toBe(run.id);
    expect((await linked.get()).features[0].status).toBe("passed_unfalsified");
    expect((await linked.seen(12, initial)).status).toBe(204);
    const state = boardStateSchema.parse(JSON.parse(await readFile(primaryState, "utf8")));
    expect(state.runs).toEqual([run]);
    expect(state.lastSeen).toMatchObject({ eventSeq: 12, commit: initial });
    expect((await main.get()).sinceLastSeen).toEqual({ commits: [], changedFeatureIds: [] });
  });
});

test("board test runs time out and refuse to ingest a prior report", async () => {
  await withRepository(async ({ root, board }) => {
    await write(root, "report.xml", '<testsuite><testcase file="tests/probe.test.ts" name="old"/></testsuite>');
    await write(root, ".yggdrasill/board.json", JSON.stringify({
      ...board, junitPath: "report.xml", testCommand: "bun -e 'await Bun.sleep(10000)'",
    }));
    await commit(root, "Add an old report");
    const repo = await openRepository(root);
    const config = await loadBoard(root);
    await expect(runBoardTests(repo, config, 100)).rejects.toMatchObject({ status: 504 });
    await expect(runBoardTests(repo, { ...config, testCommand: "true" }))
      .rejects.toMatchObject({ status: 422 });
    expect(readBoardState(await boardStatePath(repo))).toEqual({ runs: [] });
  });
});
