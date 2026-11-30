import { expect, test } from "bun:test";
import {
  arrangeGraphPlaces, compileBoardScene, resolveGraphPlaces,
  type Board, type BoardScene, type BoardView, type FeatureView, type GraphPlaces, type RelationView,
} from "../src/index.js";

function boardFeature(id: string, place: number, branchId?: string): FeatureView {
  return { id, title: id, place, branchId, paths: [], behaviours: [], samples: [], status: "untested",
    active: false, changedSinceSeen: false };
}

function relation(from: string, to: string, verified = true): RelationView {
  return { reliesOn: from, featureId: to, verified, text: `${to} uses the output of ${from}.`,
    evidence: [{ path: "src/example.ts", quote: "export const example = true", found: verified }] };
}

function facts(features: FeatureView[], relations: RelationView[], graphPlaces?: GraphPlaces): BoardView {
  return { head: "a".repeat(40), boardRev: 3, features, relations, graphPlaces,
    unlinked: { files: [], commits: [] }, coverageGap: { count: 0, paths: [] }, sinceLastSeen: null };
}

function random(seed: number) {
  return (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % limit;
  };
}

function shuffled<T>(items: readonly T[], next: (limit: number) => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = next(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const distance = (a: GraphPlaces[string], b: GraphPlaces[string]) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
const relationDistance = (relations: NonNullable<Board["relations"]>, places: GraphPlaces) =>
  relations.reduce((sum, { featureId, reliesOn }) => sum + distance(places[featureId], places[reliesOn]), 0);

test("an unplaced, relationless board uses tree order with Unsorted last and compacts tree gaps", () => {
  const features = [
    boardFeature("unknown", 99, "unknown"), boardFeature("last", 9, "a"),
    boardFeature("third", 2, "b"), boardFeature("first", 0, "a"), boardFeature("unsorted", 0),
  ];
  const board = { features, branches: [{ id: "a", name: "A" }, { id: "b", name: "B" }] };
  expect(resolveGraphPlaces(board)).toEqual({
    first: { col: 0, row: 0 }, last: { col: 1, row: 0 }, third: { col: 2, row: 0 },
    unsorted: { col: 3, row: 0 }, unknown: { col: 4, row: 0 },
  });
  const scene = compileBoardScene({ ...facts(features, []), ...board });
  expect(scene.graph).toMatchObject({
    bounds: { x: 0, y: 0, w: 30, h: 3 }, edges: [], empty: { text: expect.any(String) },
    intents: [{ code: "rearrange_graph", enabled: false, disabledReason: expect.any(String), params: { expectedRev: 3 } }],
  });
  expect(scene.graph.nodes.map(node => [node.featureId, node.branchName])).toEqual([
    ["first", "A"], ["last", "A"], ["third", "B"], ["unsorted", "Unsorted"], ["unknown", "Unsorted"],
  ]);
  expect(scene.map.intents.slice(-2)).toMatchObject([
    { code: "set_view", params: { view: "tree" }, enabled: true },
    { code: "set_view", params: { view: "graph" }, enabled: true },
  ]);
  expect(scene.hud.intents.some(intent => intent.code === "draft_board")).toBe(true);
});

test("Arrange reaches length 12 on a scrambled, connected lattice cycle", () => {
  const ids = ["i", "d", "b", "k", "h", "g", "c", "l", "a", "j", "f", "e"];
  const board = {
    features: [...ids].sort().map((id, i) => boardFeature(id, i)),
    relations: ids.map((id, index) => relation(id, ids[(index + 1) % ids.length], index % 2 === 0)),
  };
  const tree = resolveGraphPlaces({ features: board.features });
  expect(relationDistance(board.relations, tree)).toBeGreaterThan(12);
  const result = arrangeGraphPlaces(board);
  expect(relationDistance(board.relations, result)).toBe(12);
  expect(JSON.stringify(result)).toBe(JSON.stringify(arrangeGraphPlaces({
    features: [...board.features].reverse(), relations: [...board.relations].reverse(),
  })));
});

test("Arrange preserves or improves weighted tree cost with mutual pairs and mixed branches", () => {
  const next = random(782);
  const branches = ["a", "b", "c"].map(id => ({ id, name: id }));
  for (let run = 0; run < 20; run++) {
    const n = 6 + next(20);
    const features = Array.from({ length: n }, (_, i) => boardFeature(String(i), i, branches[next(3)].id));
    const pairs = features.flatMap(a => features.filter(b => b !== a).map(b => relation(a.id, b.id, next(2) === 0)));
    const relations = shuffled(pairs, next).slice(0, 2 * n);
    const board = { branches, features, relations };
    const cost = (places: GraphPlaces) => {
      let total = 10 * relationDistance(relations, places);
      features.forEach((a, i) => {
        for (const b of features.slice(i + 1)) {
          if (a.branchId === b.branchId) total += 3 * distance(places[a.id], places[b.id]);
        }
      });
      return total;
    };
    const arranged = arrangeGraphPlaces(board);
    expect(cost(arranged)).toBeLessThanOrEqual(cost(resolveGraphPlaces({ branches, features })));
    expect(Object.keys(arranged)).toHaveLength(n);
    expect(new Set(Object.values(arranged).map(({ row, col }) => row * 5 + col)).size).toBe(n);
    expect(Object.values(arranged).every(({ row, col }) => row < Math.ceil((n + 2) / 5) && col < 5)).toBe(true);
    expect(JSON.stringify(arrangeGraphPlaces({ branches, features: shuffled(features, next),
      relations: shuffled(relations, next) }))).toBe(JSON.stringify(arranged));
  }
});

test("Arrange handles 100 features and 200 relations within a generous regression bound", () => {
  const features = Array.from({ length: 100 }, (_, i) => boardFeature(String(i), i));
  const next = random(783);
  const relations = shuffled(features.flatMap(a => features.filter(b => a !== b).map(b => relation(a.id, b.id))), next)
    .slice(0, 200);
  const started = performance.now();
  const arranged = arrangeGraphPlaces({ features, relations });
  const elapsed = performance.now() - started;
  expect(Object.keys(arranged)).toHaveLength(100);
  expect(elapsed).toBeLessThan(300);
});

test("a new feature may open one further row, at its cheapest column", () => {
  const features = ["a", "b", "c", "d", "e", "new"].map((id, index) => boardFeature(id, index));
  const graphPlaces = Object.fromEntries(["a", "b", "c", "d", "e"].map((id, col) => [id, { col, row: 0 }]));
  expect(resolveGraphPlaces({ ...facts(features, [relation("e", "new"), relation("new", "e")], graphPlaces) }))
    .toEqual({ ...graphPlaces, new: { col: 4, row: 1 } });
});

test("oversized boards still draw overflow features beyond the tracked cell limit", () => {
  const features = Array.from({ length: 1001 }, (_, i) => boardFeature(String(i), i));
  const relations = [relation("999", "1000")];
  const arranged = arrangeGraphPlaces({ features, relations });
  expect(arranged["1000"]).toEqual({ col: 0, row: 200 });
  const { "1000": overflow, ...graphPlaces } = arranged;
  const graph = compileBoardScene(facts(features, relations, graphPlaces)).graph;
  expect(graph.bounds.h).toBe(603);
  expect(graph.nodes.at(-1)?.cell).toEqual(overflow);
  expect(graph.edges).toHaveLength(1);
});

type Graph = BoardScene["graph"];
type Point = Graph["edges"][number]["points"][number];
type Rect = Graph["nodes"][number]["rect"];
type Segment = { horizontal: boolean; fixed: number; start: number; end: number };

function segment(a: Point, b: Point): Segment {
  if (a.x === b.x && a.y !== b.y) {
    return { horizontal: false, fixed: a.x, start: Math.min(a.y, b.y), end: Math.max(a.y, b.y) };
  }
  if (a.y === b.y && a.x !== b.x) {
    return { horizontal: true, fixed: a.y, start: Math.min(a.x, b.x), end: Math.max(a.x, b.x) };
  }
  throw new Error(`Invalid segment ${JSON.stringify([a, b])}`);
}

function onSide({ x, y }: Point, rect: Rect) {
  const right = rect.x + rect.w, bottom = rect.y + rect.h;
  return ((x === rect.x || x === right) && y > rect.y && y < bottom)
    || ((y === rect.y || y === bottom) && x > rect.x && x < right);
}

function verifyGeometry({ edges, nodes, bounds }: Graph) {
  const rectangles = new Map(nodes.map(({ featureId, rect }) => [featureId, rect]));
  const lanes = [new Map<number, Segment[]>(), new Map<number, Segment[]>()];
  for (const { from, to, points } of edges) {
    if (!onSide(points[0], rectangles.get(from)!) || !onSide(points.at(-1)!, rectangles.get(to)!)) {
      throw new Error(`Edge ${from} → ${to} missed one of its ports`);
    }
    for (const { x, y } of points) {
      if (x < bounds.x || y < bounds.y || x > bounds.x + bounds.w || y > bounds.y + bounds.h) {
        throw new Error(`Edge ${from} → ${to} left the bounds`);
      }
    }
    for (let i = 1; i < points.length; i++) {
      const s = segment(points[i - 1], points[i]);
      for (const [id, { x, y, w, h }] of rectangles) {
        const [across, acrossEnd, along, alongEnd] = s.horizontal ? [y, y + h, x, x + w] : [x, x + w, y, y + h];
        if (s.fixed < across || s.fixed > acrossEnd) continue;
        const overlapStart = Math.max(s.start, along), overlapEnd = Math.min(s.end, alongEnd);
        if (overlapStart > overlapEnd) continue;
        const endpoint = id === from && i === 1 ? points[0] : id === to && i === points.length - 1 ? points[i] : undefined;
        if (!endpoint || overlapStart !== overlapEnd || overlapStart !== (s.horizontal ? endpoint.x : endpoint.y)) {
          throw new Error(`Edge ${from} → ${to} hit node ${id}`);
        }
      }
      const axis = lanes[Number(s.horizontal)];
      const sameLane = axis.get(s.fixed) ?? [];
      if (sameLane.some(other => Math.max(other.start, s.start) < Math.min(other.end, s.end))) {
        throw new Error(`Edge ${from} → ${to} overlapped another segment`);
      }
      sameLane.push(s);
      axis.set(s.fixed, sameLane);
    }
  }
}

test("routes are deterministic and disjoint from nodes and collinear edges on 240 seeded boards", () => {
  const next = random(8103);
  const ids = Array.from({ length: 40 }, (_, i) => String(i).padStart(2, "0"));
  const counts = new Set<number>();
  for (let run = 0; run < 240; run++) {
    const n = 2 + next(39);
    const features = ids.slice(0, n).map((id, i) => boardFeature(id, i));
    const cells = shuffled(Array.from({ length: Math.max(n + 4, 12) }, (_, i) => i), next);
    const graphPlaces = Object.fromEntries(features.map(({ id }, i) =>
      [id, { col: cells[i] % 5, row: Math.floor(cells[i] / 5) }]));
    const pairs = features.flatMap(a => features.filter(b => b !== a).map(b => relation(a.id, b.id, next(2) === 0)));
    // Reserve the first two directions on half the boards so mutual pairs are frequent.
    const mutual = run % 2 ? [relation(ids[0], ids[1]), relation(ids[1], ids[0])] : [];
    const others = pairs.filter(pair => !mutual.some(m => pair.featureId === m.featureId && pair.reliesOn === m.reliesOn));
    const m = Math.min(80, pairs.length);
    const relations = [...mutual, ...shuffled(others, next).slice(0, run % 12 === 0 ? m : next(m + 1 - mutual.length))];
    counts.add(relations.length);
    const view = facts(features, relations, graphPlaces);
    const { graph } = compileBoardScene(view);
    verifyGeometry(graph);
    expect(graph.edges).toHaveLength(relations.length);
    const serialized = JSON.stringify(graph);
    expect(JSON.stringify(compileBoardScene(view).graph)).toBe(serialized);
    expect(JSON.stringify(compileBoardScene({
      ...view, features: shuffled(features, next), relations: shuffled(relations, next),
      graphPlaces: Object.fromEntries(shuffled(Object.entries(graphPlaces), next)),
    }).graph)).toBe(serialized);
  }
  expect(counts.has(0)).toBe(true);
  expect(counts.has(80)).toBe(true);
});

const overview = (scene: BoardScene) => scene.graph.edges.filter(edge => edge.overview).map(({ from, to }) => [from, to]);

test("overview caps are min(24, N) total and four incident edges, ranked by branch and endpoint IDs", () => {
  const small = ["a", "b", "c", "d"].map((id, i) => boardFeature(id, i));
  expect(overview(compileBoardScene(facts(small,
    small.flatMap(a => small.filter(b => a !== b).map(b => relation(a.id, b.id)))),
  ))).toEqual([["a", "b"], ["a", "c"], ["a", "d"], ["b", "a"]]);

  const many = Array.from({ length: 60 }, (_, i) => boardFeature(String(i).padStart(2, "0"), i));
  const unique = many.slice(0, 30).map(({ id }, i) => relation(id, many[i + 30].id));
  expect(overview(compileBoardScene(facts(many, [...unique].reverse())))).toEqual(
    unique.slice(0, 24).map(({ reliesOn, featureId }) => [reliesOn, featureId]));

  const hub = ["a", "b", "c", "d", "e", "f", "g", "hub"].map((id, i) =>
    boardFeature(id, i, ["b", "c", "e", "f"].includes(id) ? "other" : "home"));
  const branches = [{ id: "home", name: "Home" }, { id: "other", name: "Other" }];
  const ranked = [
    relation("hub", "a"), relation("hub", "f"), relation("hub", "c", false), relation("hub", "e"),
    relation("hub", "b"), relation("hub", "d"), relation("g", "hub"),
  ];
  const baseline = { ...facts(hub, ranked), branches };
  const scene = compileBoardScene(baseline);
  expect(overview(scene)).toEqual([["hub", "b"], ["hub", "c"], ["hub", "e"], ["hub", "f"]]);
  expect(overview(compileBoardScene({ ...baseline, relations: ranked.map(item => ({ ...item, verified: !item.verified })) })))
    .toEqual(overview(scene));
  const changed = compileBoardScene({ ...baseline, features: hub.map((feature, i) => ({
    ...feature, status: i === 1 ? "failed" : "passed_unfalsified", active: i === 2, changedSinceSeen: i === 3,
  })), sinceLastSeen: { changedFeatureIds: ["a", "f"], commits: [], sampleStatusChanges: [] } });
  const geometry = (value: BoardScene) => value.graph.edges.map(({ from, to, points, overview }) =>
    ({ from, to, points, overview }));
  expect(geometry(changed)).toEqual(geometry(scene));
  expect(changed.graph.nodes.map(node => node.rect)).toEqual(scene.graph.nodes.map(node => node.rect));
});

test("the overview gives every related feature an edge before filling up", () => {
  const features = ["a", "b", "c", "d"].map((id, i) => boardFeature(id, i));
  const relations = [["a", "b"], ["a", "c"], ["b", "a"], ["b", "c"], ["c", "d"]].map(([from, to]) => relation(from, to));
  expect(overview(compileBoardScene(facts(features, relations)))).toEqual([["a", "b"], ["a", "c"], ["b", "a"], ["c", "d"]]);
});

test("checkNext marks only outgoing edges from failed or changed features and only their dependents", () => {
  const features = ["a", "b", "c", "d"].map((id, i) => boardFeature(id, i));
  const relations = [relation("a", "b"), relation("b", "a", false), relation("a", "c", false), relation("c", "d")];
  const spots = resolveGraphPlaces({ features, relations });
  const baseline = compileBoardScene(facts(features, relations, spots));
  const { graph } = baseline;
  const check = (scene: BoardScene, nodes: string[], edges: string[][]) => {
    expect(scene.graph.nodes.filter(node => node.checkNext).map(node => node.featureId)).toEqual(nodes);
    expect(scene.graph.edges.filter(edge => edge.checkNext).map(({ from, to }) => [from, to])).toEqual(edges);
    expect({ ...scene.graph, nodes: scene.graph.nodes.map(node => ({ ...node, checkNext: false })),
      edges: scene.graph.edges.map(edge => ({ ...edge, checkNext: false })) }).toEqual(graph);
  };
  check(baseline, [], []);
  const failed = features.map(feature => feature.id === "a" ? { ...feature, status: "failed" as const } : feature);
  check(compileBoardScene(facts(failed, relations, spots)), ["b", "c"], [["a", "b"], ["a", "c"]]);
  const changed = features.map(feature => feature.id === "b" ? { ...feature, changedSinceSeen: true, active: true } : feature);
  check(compileBoardScene(facts(changed, relations, spots)), ["a"], [["b", "a"]]);
  check(compileBoardScene({ ...facts(features, relations, spots),
    sinceLastSeen: { commits: [], changedFeatureIds: ["b"] } }), ["a"], [["b", "a"]]);
  const both = facts([failed[0], ...changed.slice(1)], relations, spots);
  const scene = compileBoardScene(both);
  check(scene, ["a", "b", "c"], [["a", "b"], ["a", "c"], ["b", "a"]]);
  const without = compileBoardScene({ ...both, relations: [] });
  expect(scene.hud).toEqual(without.hud);
  expect(scene.map).toEqual(without.map);
  expect(scene.rail).toEqual({ ...without.rail, features: without.rail.features.map(({ relations, ...detail }, i) =>
    ({ ...detail, relations: scene.rail.features[i].relations })) });
});

test.each([
  ["en", "Check next", "Depends on", "This relation needs rechecking."],
  ["zh-CN", "接下来检查", "依赖于", "此关系需要重新核查。"],
])("rail lists both directions in tree order with evidence and recheck in %s", (language, checkNext, dependsOn, recheck) => {
  const [a, b, c] = [boardFeature("a", 2), boardFeature("b", 1), boardFeature("c", 0)];
  const intoA = relation("b", "a", false);
  const outOfA = relation("a", "b");
  const scene = compileBoardScene({ ...facts([a, b, c], [intoA, outOfA, relation("a", "c")]), language });
  expect(scene.rail.titles).toMatchObject({ checkNext, dependsOn });
  const rail = scene.rail.features[0].relations;
  expect(rail.checkNext.items.map(item => item.featureId)).toEqual(["c", "b"]);
  expect(rail.checkNext.items[1]).toMatchObject({
    featureId: "b", name: "b", status: { code: "untested" }, text: outOfA.text, verified: true,
    recheck: null, evidence: outOfA.evidence, intent: { code: "zoom_to_feature", params: { featureId: "b" } },
  });
  expect(rail.dependsOn).toMatchObject({ count: 1, visibleCount: 1, items: [
    { featureId: "b", name: "b", status: { code: "untested" }, text: intoA.text, verified: false,
      recheck, evidence: intoA.evidence, intent: { code: "zoom_to_feature", params: { featureId: "b" } } },
  ] });
});
