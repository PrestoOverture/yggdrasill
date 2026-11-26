import { expect, test } from "bun:test";
import { boardSceneSchema, boardViewSchema, compileBoardScene, type BoardView, type FeatureView } from "../src/index.js";

const fixtures = ["calm", "stale-reasons", "failed-and-decision", "busy", "twelve"];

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

function view(features: FeatureView[] = []): BoardView {
  return {
    head: "a".repeat(40), boardRev: 1, features, unlinked: { files: [], commits: [] },
    coverageGap: { count: 0, paths: [] }, sinceLastSeen: null,
  };
}

function feature(id: string, fields: Partial<FeatureView> = {}): FeatureView {
  return {
    id, title: id, slot: { row: 0, col: 0 }, confirmed: true, paths: [], behaviours: [],
    samples: [{ id: "sample", text: "An example", layer: "inference", status: "passed_unfalsified", reasons: [] }],
    active: false, changedSinceSeen: false, status: "passed_unfalsified", ...fields,
  };
}

test("slot rectangles use gu, with four columns minimum and a free row below the cards", () => {
  const empty = compileBoardScene(view()).map;
  expect(empty.bounds).toEqual({ x: 0, y: 0, w: 12, h: 2 });
  expect(empty.freeSlots).toHaveLength(4);
  const facts = view([feature("first", { slot: { row: 1, col: 2 } }), feature("last", { slot: { row: 3, col: 4 } })]);
  const { cards, bounds, freeSlots, regions } = compileBoardScene(facts).map;
  expect(cards.map(({ rect }) => rect)).toEqual([{ x: 6, y: 2, w: 3, h: 2 }, { x: 12, y: 6, w: 3, h: 2 }]);
  expect(bounds).toEqual({ x: 0, y: 0, w: 15, h: 10 });
  expect(regions).toEqual([]);
  expect(freeSlots).toHaveLength(23);
  expect(freeSlots.map(({ rect }) => rect)).not.toContainEqual(cards[0].rect);
  expect(freeSlots.map(({ rect }) => rect)).not.toContainEqual(cards[1].rect);
  expect(freeSlots.slice(-5).map(({ slot }) => slot)).toEqual(
    Array.from({ length: 5 }, (_, col) => ({ row: 4, col })),
  );
  expect(freeSlots.at(-1)).toEqual({ slot: { row: 4, col: 4 }, rect: { x: 12, y: 8, w: 3, h: 2 } });
});

test("oneLine prefers summary, falls back to the first behaviour, and uses an ellipsis within 80 characters", () => {
  const behaviours = [
    { id: "first", layer: "inference", text: "first\n  behaviour" },
    { id: "second", layer: "intent", text: "second behaviour" },
  ] as const;
  const lines = compileBoardScene(view([
    feature("summary", { summary: "  a\t summary\n across lines ", behaviours: [...behaviours] }),
    feature("fallback", { summary: " \t", behaviours: [...behaviours] }),
    feature("no-summary", { behaviours: [{ ...behaviours[0], text: "a".repeat(81) }] }),
    feature("exact", { summary: "b".repeat(80) }),
    feature("unicode", { summary: "c".repeat(78) + "😀 end" }),
    feature("empty"),
  ])).map.cards.map(card => card.lines[1].oneLine);
  expect(lines).toEqual([
    "a summary across lines", "first behaviour", "a".repeat(79) + "…", "b".repeat(80), "c".repeat(78) + "…", "",
  ]);
  expect(lines.every(text => text.length <= 80)).toBe(true);
});

test("each card supplies four lines and selects only its highest-priority signal", () => {
  const failed = {
    status: "failed",
    samples: [{ id: "sample", text: "Fails", layer: "fact", status: "failed", reasons: [] }],
    active: true, changedSinceSeen: true,
  } satisfies Partial<FeatureView>;
  const facts = view([
    feature("decision", { ...failed, confirmed: false }),
    feature("failure", failed),
    feature("active", { ...failed, activeBy: [{ sessionId: "session", title: "Agent session" }] }),
    feature("changed", { changedSinceSeen: true }),
    feature("none"),
  ]);
  facts.sinceLastSeen = {
    commits: [], changedFeatureIds: [],
    sampleStatusChanges: ["decision", "failure"].map(featureId => ({
      featureId, sampleId: "sample", before: "passed_unfalsified", now: "failed",
    })),
  };
  const { cards } = compileBoardScene(facts).map;
  expect(cards.every(card => card.lines.length === 4)).toBe(true);
  expect(cards.map(card => card.lines[3].signal?.code ?? null)).toEqual([
    "needs_decision", "failed_since_seen", "active", "changed_since_seen", null,
  ]);
  expect(cards[2].lines[3].signal?.text).toContain("Agent session");
});

test("only unchanged passing cards can be quiet, and only beside an urgent, active, or changed card", () => {
  const base = [
    feature("stable"),
    feature("stale", { status: "stale" }),
    feature("untested", { status: "untested" }),
  ];
  const salience = (features: FeatureView[]) => compileBoardScene(view(features)).map.cards.map(card => card.salience);
  expect(salience(base)).toEqual(["normal", "normal", "normal"]);
  for (const [fields, expected] of [
    [{ confirmed: false }, "urgent"],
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
