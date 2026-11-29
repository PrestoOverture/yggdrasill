import { expect, test } from "bun:test";
import { boardSceneSchema, boardViewSchema, compileBoardScene, type BoardView, type FeatureView } from "../src/index.js";

const fixtures = ["calm", "stale-reasons", "failed", "busy", "twelve"];

test.each([...fixtures, "tree"])("v2 golden %s is byte-identical with persisted sample places", async name => {
  const file = (filename: string) => Bun.file(new URL(`../fixtures/board-scene/${name}/${filename}.json`, import.meta.url));
  const view = boardViewSchema.parse(await file("view").json());
  for (const feature of view.features) {
    for (const [index, sample] of feature.samples.entries()) {
      sample.place = 2 * (feature.samples.length - index);
    }
  }
  expect(JSON.stringify(compileBoardScene(view), null, 2) + "\n").toBe(await file("scene").text());
});

for (const name of fixtures) {
  test(`BoardScene golden matches ${name}`, async () => {
    const file = (filename: string) => Bun.file(new URL(`../fixtures/board-scene/${name}/${filename}.json`, import.meta.url));
    const view = boardViewSchema.parse(await file("view").json());
    const expected = await file("scene").json();
    const scene = compileBoardScene(view);
    expect(scene).toEqual(expected);
    expect(boardSceneSchema.parse(scene)).toEqual(scene);
    if (view.lastRun) {
      view.lastRun = Object.fromEntries(Object.entries(view.lastRun).reverse()) as typeof view.lastRun;
    }
    expect(JSON.stringify(compileBoardScene(view))).toBe(JSON.stringify(scene));
  });
}

test("v2 tree golden covers wrapping, a removed leaf's gap, Unsorted and Chinese text", async () => {
  const file = (name: string) => Bun.file(new URL(`../fixtures/board-scene/tree/${name}.json`, import.meta.url));
  const view = boardViewSchema.parse(await file("view").json());
  const scene = compileBoardScene(view);
  expect(scene).toEqual(await file("scene").json());
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
  expect(JSON.stringify(compileBoardScene(view))).toBe(JSON.stringify(scene));
  expect(scene.map.trunk).toBe("这个项目管理共享记录并生成报告。");
  expect(scene.map.bounds).toEqual({ x: 0, y: 0, w: 29, h: 10 });
  expect(scene.map.branches).toMatchObject([
    {
      branchId: "records", name: "共享记录查阅和…", statusLine: "6 项 · 1 项失败 · 1 项已过期 · 1 项没测",
      status: { code: "failed" }, salience: "urgent", rect: { x: 0, y: 0, w: 5, h: 4 },
      intents: [{ code: "zoom_to_branch", params: { branchId: "records" } }],
    },
    { branchId: "reports", rect: { x: 0, y: 4, w: 5, h: 2 } },
    { branchId: "_unsorted", name: "未分类", rect: { x: 0, y: 6, w: 5, h: 2 } },
  ]);
  expect(scene.map.leaves.find(leaf => leaf.featureId === "restore")).toMatchObject({
    name: "恢复已删除…", place: 6, rect: { x: 5, y: 2, w: 4, h: 2 },
  });
  expect(scene.map.leaves.find(leaf => leaf.featureId === "import")).toMatchObject({ branchId: "_unsorted", place: 0 });
  expect(scene.map.leaves.find(leaf => leaf.featureId === "edit")?.place).toBe(3);
  expect(scene.map.freePlaces.filter(place => place.branchId === "records")).toEqual([
    { branchId: "records", place: 2, rect: { x: 13, y: 0, w: 4, h: 2 } },
    { branchId: "records", place: 7, rect: { x: 9, y: 2, w: 4, h: 2 } },
  ]);
  expect(scene.rail.branches[0]).toMatchObject({
    summary: "查找、编辑和归档共享记录。",
    leaves: [
      { featureId: "search", line: "功能代码在测试运行后发生了变化。", intent: { code: "zoom_to_feature" } },
      { featureId: "lookup", line: "此样例尚未绑定测试。" },
      { featureId: "edit", line: null }, { featureId: "add" }, { featureId: "archive" }, { featureId: "restore" },
    ],
  });
  expect(scene.rail.features.find(feature => feature.featureId === "search")).toMatchObject({
    branch: { text: "共享记录查阅和管理", intent: { code: "zoom_to_branch", params: { branchId: "records" } } },
    summary: "输入关键字即可找到对应的记录。",
    sampleCounts: { failed: 0, stale: 1, untested: 0, passed_unfalsified: 0 },
    primaryReason: { code: "feature_code_changed_since_run", text: "功能代码在测试运行后发生了变化。" },
  });
});

function view(features: FeatureView[] = []): BoardView {
  return {
    head: "a".repeat(40), boardRev: 1, features: features.map((feature, place) => ({ place, ...feature })), unlinked: { files: [], commits: [] },
    coverageGap: { count: 0, paths: [] }, sinceLastSeen: null,
  };
}

function feature(id: string, fields: Partial<FeatureView> = {}): FeatureView {
  return {
    id, title: id, paths: [], behaviours: [],
    samples: [{ id: "sample", text: "An example", layer: "inference", status: "passed_unfalsified", reasons: [] }],
    active: false, changedSinceSeen: false, status: "passed_unfalsified", ...fields,
  };
}

test("tree rectangles use fixed gu width and retain one leaf line below the branches", () => {
  const empty = compileBoardScene(view()).map;
  expect(empty.bounds).toEqual({ x: 0, y: 0, w: 29, h: 2 });
  expect(empty.freePlaces).toEqual([]);
  const facts = view([feature("first", { branchId: "work", place: 0 }), feature("last", { branchId: "work", place: 6 })]);
  facts.branches = [{ id: "empty", name: "Empty" }, { id: "work", name: "Work" }];
  const { branches, leaves, bounds, freePlaces } = compileBoardScene(facts).map;
  expect(branches.map(({ rect }) => rect)).toEqual([{ x: 0, y: 0, w: 5, h: 2 }, { x: 0, y: 2, w: 5, h: 4 }]);
  expect(leaves.map(({ rect }) => rect)).toEqual([{ x: 5, y: 2, w: 4, h: 2 }, { x: 5, y: 4, w: 4, h: 2 }]);
  expect(bounds).toEqual({ x: 0, y: 0, w: 29, h: 8 });
  expect(freePlaces.map(({ branchId, place }) => [branchId, place])).toEqual([
    ["empty", 0], ["work", 1], ["work", 2], ["work", 3], ["work", 4], ["work", 5], ["work", 7],
  ]);
});

test("map names prefer short names and ellipsize the title or branch name at the content budget", () => {
  const facts = view([
    feature("short", { branchId: "work", shortName: "  a\t short\n name " }),
    feature("fallback", { branchId: "work", title: "a".repeat(18) + "😀 end" }),
    feature("exact", { branchId: "work", title: "b".repeat(20) }),
  ]);
  facts.branches = [{ id: "work", name: "c".repeat(25) }];
  const map = compileBoardScene(facts).map;
  expect(map.leaves.map(leaf => leaf.name)).toEqual(["a short name", "a".repeat(18) + "😀…", "b".repeat(20)]);
  expect(map.branches[0].name).toBe("c".repeat(23) + "…");
});

test("each leaf supplies name and status plus at most its highest-priority signal", () => {
  const failed = {
    status: "failed",
    samples: [{ id: "sample", text: "Fails", layer: "fact", status: "failed", reasons: [] }],
    active: true, changedSinceSeen: true,
  } satisfies Partial<FeatureView>;
  const facts = view([
    feature("failure", failed),
    feature("active", { ...failed, activeBy: [{ sessionId: "session", title: "Agent session" }] }),
    feature("changed", { changedSinceSeen: true }),
    feature("none"),
  ]);
  facts.sinceLastSeen = {
    commits: [], changedFeatureIds: [],
    sampleStatusChanges: [
      { featureId: "failure", sampleId: "sample", before: "passed_unfalsified", now: "failed" },
    ],
  };
  const { leaves } = compileBoardScene(facts).map;
  expect(leaves.map(leaf => leaf.signal?.code ?? null)).toEqual([
    "failed_since_seen", "active", "changed_since_seen", null,
  ]);
  expect(leaves[1].signal).toMatchObject({ text: "Working now", sessions: [{ title: "Agent session" }] });
});

test("only unchanged passing leaves can be quiet, and only beside an urgent, active, or changed leaf", () => {
  const base = [
    feature("stable"),
    feature("stale", { status: "stale" }),
    feature("untested", { status: "untested" }),
  ];
  const salience = (features: FeatureView[]) => compileBoardScene(view(features)).map.leaves.map(leaf => leaf.salience);
  expect(salience(base)).toEqual(["normal", "normal", "normal"]);
  for (const [fields, expected] of [
    [{ status: "failed" }, "urgent"],
    [{ active: true }, "active"],
    [{ changedSinceSeen: true }, "changed"],
  ] as const) {
    expect(salience([...base, feature("attention", fields)])).toEqual(["quiet", "normal", "normal", expected]);
  }
});

test("inference sample tokens carry no visible label", () => {
  const scene = compileBoardScene(view([feature("feature")]));
  expect(scene.rail.features[0].samples.items[0].layer).toEqual({ code: "inference", text: null });
});
