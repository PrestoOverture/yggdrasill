import { expect, test } from "bun:test";
import {
  boardSceneSchema, boardViewSchema, compileBoardScene, MAP_W, ROW_H, BRANCH_GAP, NODE_H, SAMPLE_COLS, SAMPLES_PER_ROW,
  type BoardScene, type BoardView, type FeatureView, type SampleView,
} from "../src/index.js";

const fixtures = ["calm", "stale-reasons", "failed", "busy", "twelve", "tree", "dense", "relations"];

function fixtureFile(name: string, filename: string) {
  return Bun.file(new URL(`../fixtures/board-scene/${name}/${filename}.json`, import.meta.url));
}

test.each(fixtures)("v4 golden %s is byte-identical and schema-valid", async name => {
  const view = boardViewSchema.parse(await fixtureFile(name, "view").json());
  const scene = compileBoardScene(view);
  expect(JSON.stringify(scene, null, 2) + "\n").toBe(await fixtureFile(name, "scene").text());
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
  if (view.lastRun) {
    view.lastRun = Object.fromEntries(Object.entries(view.lastRun).reverse()) as typeof view.lastRun;
  }
  expect(JSON.stringify(compileBoardScene(view))).toBe(JSON.stringify(scene));
});

test("tree golden preserves a middle gap, the Unsorted band and Chinese rail text", async () => {
  const scene = await fixtureFile("tree", "scene").json() as BoardScene;
  expect(scene.map.trunk).toBe("这个项目管理共享记录并生成报告。");
  expect(scene.map.bounds).toEqual({ x: 0, y: 0, w: 30, h: 14.5 });
  expect(scene.map.branches).toMatchObject([
    {
      branchId: "records", name: "共享记录查阅和…", statusLine: "6 项 · 1 项失败 · 1 项已过期 · 1 项没测",
      status: { code: "failed" }, salience: "urgent", rect: { x: 4.6, y: 4.5, w: 4.8, h: 1.5 },
      intents: [{ code: "zoom_to_branch", params: { branchId: "records" } }],
    },
    { branchId: "reports", rect: { x: 4.6, y: 11, w: 4.8, h: 1.5 } },
    { branchId: "_unsorted", name: "未分类", rect: { x: 4.6, y: 13, w: 4.8, h: 1.5 } },
  ]);
  expect(scene.map.features.find(leaf => leaf.featureId === "restore")).toMatchObject({
    name: "恢复已删除…", place: 6, rect: { x: 11.4, y: 9, w: 5.6, h: 1.5 },
  });
  expect(scene.map.features.find(leaf => leaf.featureId === "import")).toMatchObject({ branchId: "_unsorted", place: 0 });
  expect(scene.map.features.find(leaf => leaf.featureId === "edit")?.place).toBe(3);
  expect(scene.map.freePlaces.filter(place => place.branchId === "records")).toEqual([
    { branchId: "records", place: 2, rect: { x: 11.4, y: 3, w: 5.6, h: 1.5 } },
    { branchId: "records", place: 7, rect: { x: 11.4, y: 10.5, w: 5.6, h: 1.5 } },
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

test("dense golden keeps the removed tail allocated and the last failure visible", async () => {
  const scene = await fixtureFile("dense", "scene").json() as BoardScene;
  const map = scene.map;
  expect(map.bounds.h).toBe(8);
  expect(map.features.map(({ featureId, rect }) => [featureId, rect.y])).toEqual([["checks", 0], ["reports", 6.5]]);
  expect(map.freePlaces.find(({ branchId, place }) => branchId === "work" && place === 1)?.rect.y).toBe(3);
  expect(map.features[0].samples).toHaveLength(50);
  expect(map.features[0].samples.at(-1)).toMatchObject({
    sampleId: "check-49", place: 49, point: { x: 17.75, y: 2.55 }, status: { code: "failed" }, salience: "urgent",
  });
  expect(scene.rail.attention).toMatchObject([
    { code: "failed", intent: { params: { featureId: "checks", sampleId: "check-49" } } },
  ]);
});

test("relations golden covers every route, a mutual pair, a capped hub and stale evidence", async () => {
  const { graph, rail } = await fixtureFile("relations", "scene").json() as BoardScene;
  const edge = (from: string, to: string) => graph.edges.find(candidate => candidate.from === from && candidate.to === to)!;
  expect(edge("policy", "core").points).toHaveLength(2);   // Facing top and bottom.
  expect(edge("core", "policy").points).toHaveLength(2);
  expect(edge("policy", "core").points[0].x).not.toBe(edge("core", "policy").points[0].x);
  expect(edge("policy", "publish").points).toHaveLength(4); // Same column, via its right gutter.
  expect(edge("archive", "export").points[1].x).toBeGreaterThan(28.6); // Right margin.
  expect(edge("policy", "formats").points).toHaveLength(2); // Adjacent columns on the same row.
  expect(edge("policy", "review").points).toHaveLength(4);  // Adjacent columns on different rows.
  expect(edge("policy", "archive").points[2].y).toBeGreaterThan(4.5); // Farther columns, route down.
  expect(edge("policy", "read").points[2].y).toBeLessThan(3);         // Farther columns, route up.
  expect(edge("policy", "search").points).toHaveLength(6); // Farther columns on the same row.
  expect(edge("policy", "read")).toMatchObject({ verified: false, overview: false, checkNext: true });
  expect(graph.edges.filter(e => e.overview && (e.from === "policy" || e.to === "policy"))).toHaveLength(4);
  expect(rail.features.find(feature => feature.featureId === "policy")?.relations.checkNext).toMatchObject({
    count: 9, visibleCount: 8,
  });
});

function view(features: FeatureView[] = []): BoardView {
  return {
    head: "a".repeat(40), boardRev: 1, features: features.map((feature, place) => ({ place, ...feature })), unlinked: { files: [], commits: [] },
    coverageGap: { count: 0, paths: [] }, sinceLastSeen: null,
  };
}

test.each([
  ["zh", "zh", "需要关注"],
  ["zh-CN", "zh", "需要关注"],
  ["zh-TW", "zh", "需要关注"],
  ["ZH-tw", "zh", "需要关注"],
  ["en", "en", "Needs your attention"],
  [undefined, "en", "Needs your attention"],
  ["fr", "en", "Needs your attention"],
  ["zhx", "en", "Needs your attention"],
])("Board language %s reports the locale used for compiler text", (language, expected, heading) => {
  const scene = compileBoardScene({ ...view(), language });
  expect(scene.language).toBe(expected);
  expect(scene.rail.titles.attention).toBe(heading);
});

test("BoardScene parses a legacy scene without language", () => {
  const { language: _language, ...legacyScene } = compileBoardScene(view());
  expect(boardSceneSchema.parse(legacyScene)).toEqual(legacyScene);
});

function feature(id: string, fields: Partial<FeatureView> = {}): FeatureView {
  return {
    id, title: id, paths: [], behaviours: [],
    samples: [{ id: "sample", text: "An example", layer: "inference", status: "passed_unfalsified", reasons: [] }],
    active: false, changedSinceSeen: false, status: "passed_unfalsified", ...fields,
  };
}

test("v3 centres the trunk and branches over wrapped and retained rows", () => {
  const facts = view([
    feature("dense", { branchId: "work", samples: [0, 1, 2, 47, 48, 49].map(place => ({
      id: String(place), text: String(place), place, layer: "intent", reasons: [],
      status: place === 49 ? "failed" : "passed_unfalsified",
    })), status: "failed" }),
    feature("sparse", { branchId: "work", place: 2 }),
    feature("next", { branchId: "review", place: 0 }),
  ]);
  facts.branches = [{ id: "work", name: "Work" }, { id: "review", name: "Review" }];
  facts.rowSpans = { work: [1, 2, 1, 2] };
  expect([MAP_W, ROW_H, BRANCH_GAP, NODE_H, SAMPLE_COLS, SAMPLES_PER_ROW]).toEqual([30, 1.5, 0.5, 1.5, 24, 48]);
  expect(compileBoardScene(facts)).toMatchObject({
    version: 4,
    map: {
      bounds: { x: 0, y: 0, w: 30, h: 12.5 },
      trunkNode: { rect: { x: 0, y: 5.5, w: 2.6, h: 1.5 }, status: { code: "failed" }, salience: "urgent" },
      branches: [
        { rect: { x: 4.6, y: 4.5, w: 4.8, h: 1.5 }, sampleCount: 7 },
        { rect: { x: 4.6, y: 11, w: 4.8, h: 1.5 }, sampleCount: 1 },
      ],
      features: [
        { rect: { x: 11.4, y: 0, w: 5.6, h: 1.5 }, sampleCount: 6, twigs: [
          { from: { x: 17.25, y: 0.75 }, to: { x: 29.25, y: 0.75 } },
          { from: { x: 17.25, y: 2.25 }, to: { x: 17.75, y: 2.25 } },
          { from: { x: 17.25, y: 0.75 }, to: { x: 17.25, y: 2.25 } },
        ], samples: [
          { place: 0, point: { x: 17.75, y: 0.45 }, salience: "quiet" },
          { place: 1, point: { x: 17.75, y: 1.05 } },
          { place: 2, point: { x: 18.25, y: 0.45 } },
          { place: 47, point: { x: 29.25, y: 1.05 } },
          { place: 48, point: { x: 17.75, y: 1.95 } },
          { place: 49, point: { x: 17.75, y: 2.55 }, status: { code: "failed" }, salience: "urgent",
            intents: [{ code: "zoom_to_sample", params: { featureId: "dense", sampleId: "49" } }] },
        ] },
        { rect: { x: 11.4, y: 6, w: 5.6, h: 1.5 } },
        { rect: { x: 11.4, y: 11, w: 5.6, h: 1.5 } },
      ],
      freePlaces: [
        { branchId: "work", place: 1, rect: { x: 11.4, y: 3, w: 5.6, h: 1.5 } },
        { branchId: "work", place: 3, rect: { x: 11.4, y: 7.5, w: 5.6, h: 1.5 } },
        { branchId: "work", place: 4, rect: { x: 11.4, y: 10.5, w: 5.6, h: 1.5 } },
        { branchId: "review", place: 1, rect: { x: 11.4, y: 12.5, w: 5.6, h: 1.5 } },
      ],
      edges: [
        { kind: "trunk_branch", branchId: "work", from: { x: 2.6, y: 6.25 }, to: { x: 4.6, y: 5.25 },
          weightClass: 1, status: { code: "failed" }, salience: "urgent" },
        { kind: "trunk_branch", branchId: "review", from: { x: 2.6, y: 6.25 }, to: { x: 4.6, y: 11.75 } },
        { kind: "branch_feature", branchId: "work", featureId: "dense",
          from: { x: 9.4, y: 5.25 }, to: { x: 11.4, y: 0.75 }, status: { code: "failed" }, salience: "urgent" },
        { kind: "branch_feature", branchId: "work", featureId: "sparse",
          from: { x: 9.4, y: 5.25 }, to: { x: 11.4, y: 6.75 } },
        { kind: "branch_feature", branchId: "review", featureId: "next",
          from: { x: 9.4, y: 11.75 }, to: { x: 11.4, y: 11.75 } },
      ],
    },
  });
});

function sample(place: number, status: SampleView["status"] = "passed_unfalsified"): SampleView {
  return { id: String(place), text: String(place), layer: "intent", reasons: [], status, place };
}

test.each([[7, 1], [8, 2], [19, 2], [20, 3], [39, 3], [40, 4]] as const)(
  "%i live samples produce edge weight class %i for their feature and branch", (count, weightClass) => {
    const facts = view([feature("a", { samples: Array.from({ length: count }, (_, index) => sample(2 * index)) })]);
    const { branches, features, edges } = compileBoardScene(facts).map;
    expect([branches[0].sampleCount, features[0].sampleCount]).toEqual([count, count]);
    expect(edges.map(edge => edge.weightClass)).toEqual([weightClass, weightClass]);
  },
);

test("branch edges weigh all live descendants and twigs connect across empty wrapped rows", () => {
  const facts = view([
    feature("first", { samples: [sample(0), sample(96), sample(97), sample(98)] }),
    feature("second", { samples: [sample(0), sample(1), sample(2), sample(3)] }),
  ]);
  const map = compileBoardScene(facts).map;
  expect(map.edges.map(({ weightClass }) => weightClass)).toEqual([2, 1, 1]);
  expect(map.features[0].twigs).toEqual([
    { from: { x: 17.25, y: 0.75 }, to: { x: 17.75, y: 0.75 } },
    { from: { x: 17.25, y: 3.75 }, to: { x: 18.25, y: 3.75 } },
    { from: { x: 17.25, y: 0.75 }, to: { x: 17.25, y: 3.75 } },
  ]);
  facts.features[0].samples.shift();
  expect(compileBoardScene(facts).map.features[0].twigs).toEqual(map.features[0].twigs.slice(1));
});

test("sample salience follows status changes and board-wide attention independently of its feature signal", () => {
  const facts = view([
    feature("steady", { samples: [sample(0), sample(1, "stale"), sample(2, "untested")], status: "stale" }),
    feature("changed", { samples: [sample(0), sample(1, "untested")], status: "untested" }),
  ]);
  const saliences = () => compileBoardScene(facts).map.features.map(feature =>
    feature.samples.map(sample => [sample.status.code, sample.salience]));
  expect(saliences()).toEqual([
    [["passed_unfalsified", "normal"], ["stale", "normal"], ["untested", "normal"]],
    [["passed_unfalsified", "normal"], ["untested", "normal"]],
  ]);
  facts.sinceLastSeen = { commits: [], changedFeatureIds: [], sampleStatusChanges: [
    { featureId: "changed", sampleId: "0", before: "stale", now: "passed_unfalsified" },
    { featureId: "changed", sampleId: "1", before: "stale", now: "untested" },
  ] };
  expect(saliences()).toEqual([
    [["passed_unfalsified", "quiet"], ["stale", "normal"], ["untested", "normal"]],
    [["passed_unfalsified", "changed"], ["untested", "changed"]],
  ]);
  const { trunkNode, branches, features } = compileBoardScene(facts).map;
  expect([trunkNode.salience, branches[0].salience, features[1].signal]).toEqual(["changed", "changed", null]);
});

test.each([0, 1, 2, 3])("scene positions survive board mutations with retained spans (case %i)", extraRows => {
  const facts = view(["top", "work", "bottom"].flatMap(branchId =>
    [0, 1, 2].map(place => feature(`${branchId}-${place}`, {
      branchId, place, samples: [sample(0), sample(5 + extraRows)],
    }))));
  facts.branches = ["top", "work", "bottom"].map(id => ({ id, name: id }));
  const id = "work-1";
  const dense = facts.features.find(feature => feature.id === id)!;
  dense.samples.push(sample(46));
  facts.rowSpans = { top: [1 + extraRows, 1, 1], work: [1, 1, 1], bottom: [1, 1, 1, 2] };
  const map = () => compileBoardScene(facts).map;
  const centreRects = (scene: ReturnType<typeof map>) => [
    scene.trunkNode.rect, ...scene.branches.map(({ rect }) => rect),
  ];
  const anchors = (scene: ReturnType<typeof map>) => scene.edges.map(({ from, to }) => ({ from, to }));
  function expectExistingPositions(before: ReturnType<typeof map>, after: ReturnType<typeof map>,
    shift: (feature: BoardScene["map"]["features"][number]) => number = () => 0, skipFeature?: string) {
    for (const feature of before.features) {
      if (feature.featureId === skipFeature) continue;
      const current = after.features.find(candidate => candidate.featureId === feature.featureId);
      const dy = shift(feature);
      expect(current?.rect).toEqual({ ...feature.rect, y: feature.rect.y + dy });
      for (const sample of feature.samples) {
        const point = current?.samples.find(candidate => candidate.sampleId === sample.sampleId)?.point;
        if (point) {
          expect(point.x).toBe(sample.point.x);
          expect(point.y).toBeCloseTo(sample.point.y + dy, 10);
        } else {
          expect(facts.features.find(candidate => candidate.id === feature.featureId)?.samples
            .some(candidate => candidate.id === sample.sampleId)).toBe(false);
        }
      }
    }
  }

  const before = map();
  dense.samples.push(sample(47));
  const full = map();
  expectExistingPositions(before, full);
  expect(centreRects(full)).toEqual(centreRects(before));
  expect(anchors(full)).toEqual(anchors(before));

  dense.samples.push(sample(48));
  const wrapped = map();
  expectExistingPositions(full, wrapped, feature => feature.branchId === "bottom" || feature.featureId === "work-2" ? 1.5 : 0);
  expect(centreRects(wrapped).map(({ y }, index) => y - centreRects(full)[index].y)).toEqual([0.75, 0, 0.75, 1.5]);
  expect(wrapped.bounds.h - full.bounds.h).toBe(1.5);

  facts.rowSpans.work[1] = 2;
  dense.samples.pop();
  const shrunk = map();
  expectExistingPositions(wrapped, shrunk);
  expect(centreRects(shrunk)).toEqual(centreRects(wrapped));
  expect(anchors(shrunk)).toEqual(anchors(wrapped));

  facts.features = facts.features.filter(feature => feature.id !== id);
  const middleRemoved = map();
  expectExistingPositions(shrunk, middleRemoved, undefined, id);
  expect(centreRects(middleRemoved)).toEqual(centreRects(shrunk));

  facts.features = facts.features.filter(feature => feature.id !== "work-2");
  const tailRemoved = map();
  expectExistingPositions(middleRemoved, tailRemoved, undefined, "work-2");
  expect(centreRects(tailRemoved)).toEqual(centreRects(middleRemoved));

  const moving = facts.features.find(feature => feature.id === "work-0")!;
  Object.assign(moving, { branchId: "bottom", place: 3 });
  const moved = map();
  expectExistingPositions(tailRemoved, moved, undefined, moving.id);
  expect(centreRects(moved)).toEqual(centreRects(tailRemoved));

  for (const place of [0, 1, 2]) {
    facts.features.push(feature(`new-${place}`, { branchId: "work", place }));
  }
  const filledGaps = map();
  expectExistingPositions(moved, filledGaps);
  expect(centreRects(filledGaps)).toEqual(centreRects(moved));
  facts.features.push(feature("new-tail", { branchId: "work", place: 3 }));
  const appended = map();
  expectExistingPositions(filledGaps, appended, feature => feature.branchId === "bottom" ? 1.5 : 0);
  expect(centreRects(appended).map(({ y }, index) => y - centreRects(filledGaps)[index].y)).toEqual([0.75, 0, 0.75, 1.5]);
});

test("an empty board fits its trunk and an empty branch exposes its first place", () => {
  const empty = compileBoardScene(view()).map;
  expect(empty.bounds).toEqual({ x: 0, y: 0, w: 30, h: 1.5 });
  expect(empty.trunkNode.rect).toEqual({ x: 0, y: 0, w: 2.6, h: 1.5 });
  expect(empty.freePlaces).toEqual([]);
  const facts = view([feature("first", { branchId: "work", place: 0 })]);
  facts.branches = [{ id: "empty", name: "Empty" }, { id: "work", name: "Work" }];
  const { branches, features, bounds, freePlaces } = compileBoardScene(facts).map;
  expect(branches.map(({ rect }) => rect)).toEqual([
    { x: 4.6, y: 0, w: 4.8, h: 1.5 }, { x: 4.6, y: 2, w: 4.8, h: 1.5 },
  ]);
  expect(features[0].rect).toEqual({ x: 11.4, y: 2, w: 5.6, h: 1.5 });
  expect(bounds).toEqual({ x: 0, y: 0, w: 30, h: 3.5 });
  expect(freePlaces).toEqual([
    { branchId: "empty", place: 0, rect: { x: 11.4, y: 0, w: 5.6, h: 1.5 } },
    { branchId: "work", place: 1, rect: { x: 11.4, y: 3.5, w: 5.6, h: 1.5 } },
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
  expect(map.features.map(leaf => leaf.name)).toEqual(["a short name", "a".repeat(18) + "😀…", "b".repeat(20)]);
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
  const { features: leaves } = compileBoardScene(facts).map;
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
  const salience = (features: FeatureView[]) => compileBoardScene(view(features)).map.features.map(leaf => leaf.salience);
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

test("a live branch line counts passed and proven samples, while a feature is verified only as a whole", () => {
  const facts = view([feature("mixed", { samples: [
    sample(0, "passed_verified"), sample(1, "passed_unfalsified"), sample(2, "passed_verified"),
  ] })]);
  facts.hasTestCommand = true;
  const { map, rail } = compileBoardScene(facts);
  expect(map.features[0].status.text).toBe("passed · unverified");
  expect(rail.features[0].statusSentence).toContain("without independent acceptance proof");
  expect(map.branches[0].statusLine).toBe("1 feature · 3 passed · 2 verified");
  expect(rail.branches[0].statusLine).toBe(map.branches[0].statusLine);
  expect(compileBoardScene({ ...facts, language: "zh-CN" }).map.branches[0].statusLine)
    .toBe("1 项 · 3 个样例通过 · 2 个样例有独立验收证明");
});

test("the scene lists the first 50 unmapped files next to their count, and a scene without the list still parses", () => {
  const paths = Array.from({ length: 60 }, (_, index) => `docs/${index}.md`);
  const { hud } = compileBoardScene({ ...view(), coverageGap: { count: 80, paths } });
  expect(hud).toMatchObject({ coverageGap: 80, unmappedFiles: paths.slice(0, 50) });
  const covered = compileBoardScene(view());
  expect(covered.hud).not.toHaveProperty("unmappedFiles");
  expect(boardSceneSchema.parse(covered)).toEqual(covered);
});

test("running verification disables every run-tests intent and preserves tree and Graph geometry", async () => {
  const facts = boardViewSchema.parse(await fixtureFile("relations", "view").json());
  const idle = compileBoardScene(facts);
  expect(idle.hud).not.toHaveProperty("runningVerify");
  expect(idle.hud.intents).toContainEqual({ code: "run_tests", enabled: true, disabledReason: null });
  const { id: featureId, samples: [sample] } = facts.features.find(feature => feature.samples.length)!;
  const runningVerify = { id: "verify", startedAt: "2026-12-03T10:00:00Z", featureId, sampleId: sample.id,
    head: facts.head, baseSha: "b".repeat(40) };
  const busy = compileBoardScene({ ...facts, runningVerify });
  expect(boardSceneSchema.parse(busy).hud).toMatchObject({ running: true, runningVerify });
  for (const { intents } of [busy.hud, ...busy.rail.features]) {
    expect(intents).toContainEqual({ code: "run_tests", enabled: false, disabledReason: "Board verification is already running." });
  }
  expect(busy.map).toEqual(idle.map);
  expect(busy.graph).toEqual(idle.graph);
});

test("verified samples roll into counts, quiet salience and branch status, and older v4 scenes still parse", () => {
  const verified = feature("verified", { status: "passed_verified", samples: [sample(0, "passed_verified")] });
  const dashed = feature("unfalsified");
  const active = feature("active", { active: true, status: "untested", samples: [sample(0, "untested")] });
  const facts = view([{ ...verified, branchId: "proofs" }, dashed, active]);
  facts.branches = [{ id: "proofs", name: "Proofs" }];
  facts.runningVerify = { id: "verify", startedAt: "2026-12-03T10:00:00Z", featureId: "verified", sampleId: "0",
    head: facts.head, baseSha: "b".repeat(40) };
  const scene = compileBoardScene(boardViewSchema.parse(facts));
  expect(scene.hud).toMatchObject({ counts: { passed: 2, passed_verified: 1, passed_unfalsified: 1 }, running: true });
  expect(scene.hud.intents).toContainEqual(expect.objectContaining({ code: "run_tests", enabled: false }));
  expect(scene.map.branches).toContainEqual(expect.objectContaining({ branchId: "proofs", status: {
    code: "passed_verified", text: "passed · verified",
  } }));
  expect(scene.map.features.find(node => node.featureId === "verified")).toMatchObject({
    status: { code: "passed_verified" }, salience: "quiet",
    samples: [{ status: { code: "passed_verified" }, salience: "quiet" }],
  });
  expect(scene.rail.features[0].sampleCounts).toMatchObject({ passed_verified: 1, passed_unfalsified: 0 });
  delete scene.hud.counts.passed_verified;
  delete scene.hud.counts.passed_unfalsified;
  scene.rail.features.forEach(feature => delete feature.sampleCounts.passed_verified);
  expect(boardSceneSchema.parse(scene)).toEqual(scene);
});

test("a live branch line counts passes without proof as passed, and the overview counts deferred features", () => {
  const passing = (id: string) => feature(id, { status: "passed_unfalsified", samples: [sample(0), sample(1)] });
  const later = { ...passing("later"), scope: { state: "deferred" as const } };
  const facts = view([passing("one"), passing("two"), later].map(value => ({ ...value, branchId: "all" })));
  facts.branches = [{ id: "all", name: "All" }];
  const scene = compileBoardScene(boardViewSchema.parse(facts), { hasTestCommand: true });
  expect(scene.map.branches[0].statusLine).toBe("3 features · 4 passed");
  expect(scene.hud.counts).toMatchObject({ passed: 2, untested: 0, deferred: 1 });
});

test("the numbers behind a state stand beside a feature, its branch and the overview, each test counted once", async () => {
  const view = boardViewSchema.parse(await fixtureFile("tree", "view").json());
  const branchId = view.branches![0].id;
  const feature = view.features.find(feature => feature.branchId === branchId && feature.samples.length)!;
  const covers = { file: "test/test_output.py", prefix: "test_grid_" };
  const group: SampleView = {
    id: "grid", text: "画表格", layer: "intent", covers, status: "passed_unfalsified", reasons: [],
    tests: { passed: 98, failed: 0, skipped: 3 },
  };
  const missing: SampleView = { id: "none", text: "没有测试", layer: "intent", status: "untested", reasons: ["no_test_bound"] };
  feature.samples = [group, missing];
  feature.status = "untested";
  feature.tests = group.tests;
  view.tests = { all: group.tests!, branches: { [branchId]: group.tests! } };
  const scene = boardSceneSchema.parse(compileBoardScene(view));
  const tally = "1 项没有测试 · 98 项通过 · 3 项跳过";
  const detail = scene.rail.features.find(entry => entry.featureId === feature.id)!;
  expect(detail).toMatchObject({ tests: group.tests, withoutTest: 1, tally });
  expect(detail.samples.items[0]).toMatchObject({ covers, tests: group.tests });
  const branch = scene.rail.branches.find(entry => entry.branchId === branchId)!;
  expect(branch.tests).toEqual(group.tests);
  expect(branch.statusLine).toContain("3 项测试跳过");
  expect(branch.leaves.find(leaf => leaf.featureId === feature.id)).toMatchObject({ withoutTest: 1, line: tally });
  expect(scene.map.features.find(leaf => leaf.featureId === feature.id)?.tests).toEqual(group.tests);
  expect(scene.hud.tests).toEqual(group.tests);
  expect(scene.hud.withoutTest).toBeGreaterThanOrEqual(1);
});
