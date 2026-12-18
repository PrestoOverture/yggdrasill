import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  boardSceneSchema,
  boardViewSchema,
  compileBoardScene,
  type BoardScene,
} from "@ygg/protocol";
import { createApiClient } from "../api/client.js";
import { BoardGraph } from "../views/BoardGraph.js";
import { BoardRelationRail } from "../views/BoardRelationRail.js";
import {
  buildGraphViewModel,
  buildRelationGroups,
  getGraphNodeTabIndex,
  graphEdgeKey,
  isIncidentTo,
  layoutBoardGraph,
  moveGraphFocus,
  placeGraphEdgeSentence,
} from "./board-graph.js";
import {
  buildL1RailViewModel,
  dispatchBoardIntent,
  layoutBoardScene,
  resolveSalience,
  stepOutBoardNav,
  type BoardIntentContext,
  type BoardSceneNavState,
} from "./board-scene.js";
import {
  defaultPreferences,
  getProjectBoardView,
  loadPreferences,
  savePreferences,
  setProjectBoardView,
} from "./preferences.js";

const fixtures = ["relations", "twelve", "tree"] as const;
const viewport = { containerWidthPx: 1280, mapClientWidthPx: 925 };

function readFixture(name: typeof fixtures[number], filename: "scene" | "view"): unknown {
  return JSON.parse(readFileSync(resolve(
    import.meta.dir, "../../../../packages/protocol/fixtures/board-scene", name, `${filename}.json`,
  ), "utf8"));
}

function sceneFixture(name: typeof fixtures[number]) {
  return boardSceneSchema.parse(readFixture(name, "scene"));
}

const relations = sceneFixture("relations");
const mapLevel = { level: "L0" } as const;
const policyLevel = { level: "L1", featureId: "policy" } as const;

function makeContext(scene: BoardScene, overrides: Partial<BoardIntentContext> = {}): BoardIntentContext {
  function unexpected(): never {
    throw new Error("Unexpected board action");
  }
  return {
    projectId: "one",
    scene,
    lastSeq: 0,
    api: {
      draftBoard: unexpected,
      markBoardSeen: unexpected,
      moveBoardFeature: unexpected,
      rearrangeBoardGraph: unexpected,
      runBoardTests: unexpected,
    },
    navigate: unexpected,
    zoomOut: unexpected,
    setLens: unexpected,
    setView: unexpected,
    confirmGraphRearrange: unexpected,
    openDraftDialog: unexpected,
    onDraftStarted: unexpected,
    openMoveDialog: unexpected,
    onAskAgent: unexpected,
    onConflict: unexpected,
    onError: unexpected,
    refetchScene: unexpected,
    ...overrides,
  };
}

describe("Graph rendering", () => {
  for (const name of fixtures) {
    test(`${name} keeps the scene geometry at every level under both lenses`, () => {
      const scene = sceneFixture(name);
      const layout = layoutBoardGraph(scene.graph, viewport.mapClientWidthPx);
      const tree = layoutBoardScene(scene, 1280, "L0", "all", viewport);
      expect(layout.pxPerGu).toBe(tree.pxPerGu);
      expect(layout.nodes.map(node => node.rect)).toEqual(scene.graph.nodes.map(node => node.rect));
      expect(layout.edges.map(edge => edge.points)).toEqual(scene.graph.edges.map(edge => edge.points));
      const feature = scene.map.features[0]!;
      const levels: BoardSceneNavState[] = [
        mapLevel,
        { level: "branch", branchId: feature.branchId },
        { level: "L1", featureId: feature.featureId },
        { level: "L2", featureId: feature.featureId, sampleId: feature.samples[0]!.sampleId },
      ];

      for (const nav of levels) {
        for (const lens of ["all", "attention"] as const) {
          const markup = renderToStaticMarkup(
            <BoardGraph
              scene={scene}
              nav={nav}
              lens={lens}
              viewport={viewport}
              paneRef={{ current: null }}
              projectName="Golden"
              mutationBusy={false}
              onDispatchIntent={() => {}}
            />,
          );

          expect([...markup.matchAll(/class="board-graph-node /g)]).toHaveLength(layout.nodes.length);
          expect([...markup.matchAll(/class="board-graph-node-name"/g)]).toHaveLength(layout.nodes.length);
          expect([...markup.matchAll(/class="board-graph-node-secondary"/g)]).toHaveLength(layout.nodes.length);
          expect([...markup.matchAll(/tabindex="0"/gi)]).toHaveLength(1);
          for (const { featureId, pxRect } of layout.nodes) {
            const { left, top, width, height } = pxRect;
            expect(markup).toContain(`data-feature-id="${featureId}"`);
            expect(markup).toContain(`left:${left}px;top:${top}px;width:${width}px;height:${height}px`);
          }
          const selected = nav.level === "L1" || nav.level === "L2" ? nav.featureId : null;
          const visible = layout.edges.filter(edge => edge.overview || (selected && isIncidentTo(edge, selected))
            || (lens === "attention" && edge.checkNext));
          expect([...markup.matchAll(/class="board-graph-edge-hit"/g)]).toHaveLength(visible.length);
          for (const edge of visible) {
            const { x, y } = edge.pxPoints.at(-1)!;
            expect(edge.path.endsWith(`L ${x} ${y}`)).toBe(true);
            expect(markup).toContain(`d="${edge.path}" marker-end="`);
          }
          if (visible.length) expect(markup).toContain('refX="8" refY="3" orient="auto"');
          expect(markup).not.toContain('role="tooltip"');
          if (scene.graph.empty) {
            expect(markup).toContain("There are no relations on this board yet.");
            expect(markup).toContain("Draft board");
            expect(markup).toContain(
              'disabled="" title="There are no relations on this board yet.">Re-arrange',
            );
          }
        }
      }
    });

    test(`${name} can reach every feature by arrows and assign it the only Tab stop`, async () => {
      const scene = sceneFixture(name);
      const nodes = scene.graph.nodes;
      for (const key of ["ArrowRight", "ArrowDown"] as const) {
        const visited = new Set<string>();
        let current = moveGraphFocus(nodes, null, key);
        while (current && !visited.has(current)) {
          visited.add(current);
          expect(nodes.filter(node => getGraphNodeTabIndex(node.featureId, current, false) === 0))
            .toEqual([nodes.find(node => node.featureId === current)!]);
          expect(nodes.every(node => getGraphNodeTabIndex(node.featureId, current, true) === -1)).toBe(true);
          current = moveGraphFocus(nodes, current, key);
        }
        expect(visited).toEqual(new Set(nodes.map(node => node.featureId)));
      }
      const isolated = nodes.find(node => !scene.graph.edges.some(edge => isIncidentTo(edge, node.featureId)));
      if (name !== "relations") expect(isolated).toBeDefined();
      const activated = isolated ?? nodes[0]!;
      const action = buildGraphViewModel(scene, mapLevel, "all").nodes.find(node => node.featureId === activated.featureId)!.intent!;
      const navigate = mock(() => {});
      await dispatchBoardIntent(action, makeContext(scene, { navigate }));
      const next = { level: "L1", featureId: activated.featureId } as const;
      expect(navigate).toHaveBeenCalledWith(next);
      const branch = stepOutBoardNav(next, scene);
      expect(branch.level).toBe("branch");
      expect(stepOutBoardNav(branch, scene)).toEqual(mapLevel);
    });
  }

  test("shows every incident edge on select, hover, or keyboard focus, with identical routes", () => {
    const expectedKeys = relations.graph.edges
      .filter(edge => edge.overview || isIncidentTo(edge, "policy")).map(graphEdgeKey);
    expect(expectedKeys.length).toBeGreaterThan(relations.graph.edges.filter(edge => edge.overview).length);
    for (const view of [
      buildGraphViewModel(relations, policyLevel, "all"),
      buildGraphViewModel(relations, mapLevel, "all", { hoveredFeatureId: "policy" }),
      buildGraphViewModel(relations, mapLevel, "all", { focusedFeatureId: "policy" }),
    ]) {
      expect(view.edges.map(edge => edge.key)).toEqual(expectedKeys);
    }
  });

  test("marks exactly the unverified edges for the dashed style", () => {
    const markup = renderToStaticMarkup(
      <BoardGraph
        scene={relations}
        nav={policyLevel}
        lens="all"
        viewport={viewport}
        paneRef={{ current: null }}
        projectName="Golden"
        mutationBusy={false}
        onDispatchIntent={() => {}}
      />,
    );
    const drawn = relations.graph.edges.filter(edge => edge.overview || isIncidentTo(edge, "policy"));
    const overviewCount = relations.graph.edges.filter(edge => edge.overview).length;
    expect(markup).toContain(`${overviewCount} of ${relations.graph.edges.length} relations shown.`);
    expect(drawn.some(edge => !edge.verified)).toBe(true);
    for (const { from, to, verified } of drawn) {
      expect(markup).toMatch(new RegExp(`data-from="${from}" data-to="${to}" data-salience="\\w+" data-verified="${verified}"`));
    }
    const css = readFileSync(resolve(import.meta.dir, "../views/BoardGraph.css"), "utf8");
    expect(css).toMatch(/\[data-verified="false"\] \.board-graph-edge-line \{[^}]*stroke-dasharray/);
  });

  test("attention brings forward only the features to check", () => {
    const scene = structuredClone(relations);
    for (const feature of scene.map.features) feature.salience = "quiet";
    for (const node of scene.graph.nodes) node.checkNext = node.featureId === "core";
    expect(buildGraphViewModel(scene, mapLevel, "attention").nodes.filter(node => node.salience !== "quiet")
      .map(node => node.featureId)).toEqual(["core"]);
    expect(buildGraphViewModel(scene, mapLevel, "all").nodes.every(node => node.salience === "quiet")).toBe(true);
  });

  test("keeps the edge sentence beside its route and inside the viewport", () => {
    const route = [{ x: 40, y: 75 }, { x: 260, y: 75 }];
    const size = { width: 160, height: 32 };
    const area = { left: 0, top: 25, width: 320, height: 130 };
    const obstacle = { left: 175, top: 82, width: 200, height: 50 };
    expect(placeGraphEdgeSentence(route, size, area, [obstacle], [route]))
      .toEqual({ x: 70, y: 36 });
    expect(placeGraphEdgeSentence(route, size, area, [area], [route])).toBeNull();
  });

  test("salience follows attention, selected feature, L2 and branch without changing node content", () => {
    const baseline = buildGraphViewModel(relations, mapLevel, "all");
    const attention = buildGraphViewModel(relations, mapLevel, "attention");
    const checkNext = new Map(relations.graph.nodes.map(node => [node.featureId, node.checkNext]));
    for (const raw of relations.map.features) {
      const all = baseline.nodes.find(node => node.featureId === raw.featureId)!;
      const focused = attention.nodes.find(node => node.featureId === raw.featureId)!;
      const expected = resolveSalience(raw.salience, "attention");
      expect(all.salience).toBe(raw.salience);
      expect(focused).toEqual({ ...all, salience: expected === "quiet" && checkNext.get(raw.featureId) ? "normal" : expected });
      expect(focused.status).toEqual(raw.status);
      expect(focused.name).toBe(raw.name);
    }
    for (const edge of relations.graph.edges.filter(edge => edge.overview)) {
      expect(baseline.edges.find(e => e.key === graphEdgeKey(edge))?.salience).toBe("normal");
      expect(attention.edges.find(e => e.key === graphEdgeKey(edge))?.salience).toBe(edge.checkNext ? "normal" : "quiet");
    }

    const feature = relations.map.features.find(feature => feature.featureId === "core")!;
    const focus = buildGraphViewModel(relations, { level: "L1", featureId: "core" }, "attention");
    const policy = relations.map.features.find(feature => feature.featureId === "policy")!;
    expect(buildGraphViewModel(relations, {
      level: "L2", featureId: policy.featureId, sampleId: policy.samples[0]!.sampleId,
    }, "attention")).toEqual(buildGraphViewModel(relations, policyLevel, "attention"));
    const neighbours = relations.graph.edges.filter(edge => isIncidentTo(edge, "core"));
    for (const node of focus.nodes) {
      const keep = node.featureId === "core" || neighbours.some(edge => isIncidentTo(edge, node.featureId));
      expect(node.salience).toBe(keep ? attention.nodes.find(n => n.featureId === node.featureId)!.salience : "quiet");
    }
    expect(focus.edges.filter(edge => edge.prominent).map(edge => edge.key)).toEqual(neighbours.map(graphEdgeKey));

    const branch = buildGraphViewModel(relations, { level: "branch", branchId: feature.branchId }, "all");
    branch.nodes.forEach((node, index) => {
      const source = relations.map.features[index]!;
      expect(node.salience).toBe(source.branchId === feature.branchId ? source.salience : "quiet");
    });
  });
});

test("set_view changes only the project preference, with a Tree fallback for unknown values", async () => {
  const nav = policyLevel;
  const lens = "attention";
  const rail = buildL1RailViewModel(relations, nav.featureId);
  let preferences = defaultPreferences;
  const context = makeContext(relations, {
    setView: view => { preferences = setProjectBoardView(preferences, "one", view); },
  });
  for (const view of ["graph", "tree", "graph"] as const) {
    const intent = relations.map.intents.find(i => i.code === "set_view" && i.params.view === view)!;
    expect(await dispatchBoardIntent(intent, context)).toEqual({ ok: true });
    expect(getProjectBoardView(preferences, "one")).toBe(view);
    expect(nav).toEqual({ level: "L1", featureId: "policy" });
    expect(lens).toBe("attention");
    expect(buildL1RailViewModel(relations, nav.featureId)).toEqual(rail);
  }
  let value = "";
  const storage = { getItem: () => value, setItem: (_: string, next: string) => { value = next; } };
  savePreferences(storage, preferences);
  expect(getProjectBoardView(loadPreferences(storage), "one")).toBe("graph");
  expect(getProjectBoardView(loadPreferences(storage), "two")).toBe("tree");
  value = JSON.stringify({ boardViewByProject: { one: "future" } });
  expect(getProjectBoardView(loadPreferences(storage), "one")).toBe("tree");
});

test("the shared L1 rail uses scene order and details, with evidence and overflow collapsed", async () => {
  const rail = buildL1RailViewModel(relations, "policy")!;
  const raw = relations.rail.features.find(feature => feature.featureId === rail.featureId)!.relations;
  const groups = buildRelationGroups(rail, rail.relations);
  expect(groups).toEqual([
    { key: "checkNext", title: rail.titles.checkNext, visible: raw.checkNext.items.slice(0, 8), collapsed: raw.checkNext.items.slice(8) },
    { key: "dependsOn", title: rail.titles.dependsOn, visible: raw.dependsOn.items, collapsed: [] },
  ]);
  const markup = renderToStaticMarkup(<BoardRelationRail rail={rail} onDispatchIntent={() => {}} />);
  const recheck = raw.checkNext.items.find(item => !item.verified)!;
  expect(markup).toContain(recheck.recheck!);
  expect(markup).toContain('<details class="board-graph-rail-evidence"><summary>Evidence</summary>');
  expect(markup).toContain('<details class="board-graph-rail-more"><summary>1 more</summary>');
  expect(markup).not.toContain(" open=");
  expect(markup.indexOf(rail.titles.checkNext)).toBeLessThan(markup.indexOf(rail.titles.dependsOn));
  const navigate = mock(() => {});
  await dispatchBoardIntent(recheck.intent, makeContext(relations, { navigate }));
  expect(navigate).toHaveBeenCalledWith({ level: "L1", featureId: recheck.featureId });

  const tree = sceneFixture("tree");
  const empty = buildL1RailViewModel(tree, tree.map.features[0]!.featureId)!;
  expect(renderToStaticMarkup(<BoardRelationRail rail={empty} onDispatchIntent={() => {}} />)).toBe("");
});

test("re-arrange is disabled without relations and a 409 refreshes the scene before confirming again", async () => {
  const tree = sceneFixture("tree");
  expect(await dispatchBoardIntent(tree.graph.intents[0]!, makeContext(tree))).toEqual({
    ok: false, disabledReason: tree.graph.empty!.text,
  });

  const current = boardViewSchema.parse(readFixture("relations", "view"));
  current.boardRev += 1;
  const returned = compileBoardScene(current);
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  const mockFetch = mock(async (url: string, init?: RequestInit) => {
    expect(url).toBe("/api/projects/one/board/graph/rearrange");
    expect(init?.method).toBe("POST");
    const payload = JSON.parse(init!.body as string);
    expect(Object.keys(payload)).toEqual(["expectedRev"]);
    calls.push(`POST:${payload.expectedRev}`);
    return Response.json(current, { status: payload.expectedRev < current.boardRev ? 409 : 200 });
  });
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  try {
    const context = makeContext(relations, {
      api: createApiClient("test"),
      confirmGraphRearrange: retry => {
        calls.push(retry ? "confirm again" : "confirm");
        return true;
      },
      onSceneUpdate: scene => {
        expect(scene).toEqual(returned);
        calls.push("update");
      },
      onConflict: () => { calls.push("conflict"); },
      refetchScene: async () => { calls.push("refetch"); },
    });

    expect(await dispatchBoardIntent(relations.graph.intents[0]!, {
      ...context, confirmGraphRearrange: () => false,
    })).toEqual({ ok: true });
    expect(calls).toEqual([]);
    expect(await dispatchBoardIntent(relations.graph.intents[0]!, context)).toEqual({ ok: true });
    expect(calls).toEqual([
      "confirm", `POST:${current.boardRev - 1}`, "update", "conflict", "refetch",
      "confirm again", `POST:${current.boardRev}`, "refetch",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
