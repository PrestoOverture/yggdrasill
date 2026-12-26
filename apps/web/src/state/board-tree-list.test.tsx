import { afterEach, describe, expect, test } from "bun:test";
import type { BoardScene } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { setUiLocale } from "../i18n/strings.js";
import { BoardTreeList } from "../views/BoardTreeList.js";
import {
  buildBranchNodeViewModels,
  buildFeatureNodeViewModels,
  buildMoveSlotOptions,
  buildTreeList,
  computeBoardAreas,
  isTreeList,
  moveTreeListFocus,
  reconcileTreeListFocus,
  type TreeNodeId,
} from "./board.js";

afterEach(() => setUiLocale("en"));

async function demoScene(): Promise<BoardScene> {
  const res = await createM8StubRuntime().api.getBoardScene("records");
  if (res.status !== "ok") throw new Error("no scene");
  return res.scene;
}

const feature = (featureId: string): TreeNodeId => ({ kind: "feature", featureId });
const branch = (branchId: string): TreeNodeId => ({ kind: "branch", branchId });

async function render(opts: {
  scene?: BoardScene; selected?: TreeNodeId; revealed?: string[]; filter?: "working" | null; tabStop?: TreeNodeId;
} = {}) {
  const scene = opts.scene ?? await demoScene();
  return renderToStaticMarkup(
    <BoardTreeList
      label="Tree"
      scene={scene}
      branches={buildBranchNodeViewModels(scene, "all")}
      features={buildFeatureNodeViewModels(scene, "all", opts.filter ?? null, false, new Set(opts.revealed ?? []))}
      selectedNode={opts.selected ?? null}
      focusedNode={null}
      tabStop={opts.tabStop ?? branch(scene.map.branches[0]!.branchId)}
      highlightPath={null}
      mutationBusy={false}
      tooltip={null}
      registerRef={() => () => {}}
      onDispatchIntent={() => {}}
      onKeyDown={() => {}}
      onHover={() => {}}
      onFocusNode={() => {}}
      onLeave={() => {}}
    />,
  );
}

describe("Tree in one column (SC5)", () => {
  test("the width of the map decides, above the rail and next to it", () => {
    const list = (containerWidthPx: number, mapClientWidthPx: number) =>
      isTreeList(computeBoardAreas(containerWidthPx, "L0", { mapClientWidthPx }));
    expect(list(352, 337)).toBe(true);
    expect(list(614, 599)).toBe(true);
    // Windows 880 and 980 px wide, with the rail next to the map.
    expect(list(832, 477)).toBe(true);
    expect(list(932, 577)).toBe(true);
    expect(list(615, 600)).toBe(false);
    // The measured map areas of windows 760, 1024 and 1440 px wide keep their columns.
    expect(list(712, 697)).toBe(false);
    expect(list(976, 621)).toBe(false);
    expect(list(1220, 865)).toBe(false);
  });

  test("branches keep their order and each is followed by its features in place order", async () => {
    const scene = await demoScene();
    const shuffled = structuredClone(scene);
    shuffled.map.features.reverse();
    const expected = [
      { branchId: "records", featureIds: ["lookup", "edit", "links"] },
      { branchId: "export", featureIds: ["csv", "summary", "audit-log"] },
    ];
    expect(buildTreeList(scene)).toEqual(expected);
    expect(buildTreeList(shuffled)).toEqual(expected);
  });

  test("every branch and feature shows its full name, not the map's shortened one", async () => {
    const scene = await demoScene();
    scene.map.features[0]!.name = "Shortened na…";
    const html = await render({ scene });
    const at = [
      ...buildTreeList(scene).flatMap(group => [`data-branch-id="${group.branchId}"`, ...group.featureIds.map(id => `data-feature-id="${id}"`)]),
    ].map(marker => html.indexOf(marker));
    expect(at.every(i => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const f of scene.rail.features) {
      expect(html).toContain(`>${f.title}</span>`);
    }
    for (const b of scene.rail.branches) expect(html).toContain(`>${b.name}</span>`);
    expect(html).not.toContain("Shortened na…");
  });

  test("the marks are those of the three columns; nothing can be dragged; Move stays", async () => {
    const html = await render();
    expect(html).toContain('data-board-marker="needs-you"');
    expect(html).toContain('data-work-mark="working"');
    expect(html).toContain('data-work-mark="planned"');
    expect(html).toContain('data-work-mark="merged"');
    expect(html).toContain('data-evidence-mark="concern"');
    expect(html).not.toContain('draggable="true"');
    expect(html.split("board-feature-move-btn")).toHaveLength(7);
    // Positions come from the page, not from the map's coordinates.
    expect(html).not.toMatch(/board-tree-(?:branch|feature)[^>]*style=/);
  });

  test("the Move dialog names features as the list does", async () => {
    const scene = await demoScene();
    const labels = buildMoveSlotOptions(scene, "lookup", true).options.map(option => option.label);
    for (const f of scene.rail.features) expect(labels).toContain(f.title);
    expect(buildMoveSlotOptions(scene, "lookup", true).featureTitle).toBe("Search by record ID");
    expect(buildMoveSlotOptions(scene, "lookup").featureTitle).toBe("Record lookup");
  });

  test("samples show below their feature only while it is revealed, and a filter dims without removing", async () => {
    expect(await render()).not.toContain("data-sample-id");
    const open = await render({ revealed: ["lookup"], selected: feature("lookup") });
    const samples = open.indexOf('data-sample-id="exact-match"');
    expect(samples).toBeGreaterThan(open.indexOf('data-feature-id="lookup"'));
    expect(samples).toBeLessThan(open.indexOf('data-feature-id="edit"'));
    expect(open).toMatch(/class="board-tree-feature[^"]*is-selected[^"]*"[^>]*data-feature-id="lookup"/);

    const filtered = await render({ filter: "working" });
    expect(filtered).toContain('data-filter-dimmed="true"');
    expect(filtered).toContain('data-filter-match="true"');
    expect(filtered.split('role="treeitem"')).toHaveLength((await render()).split('role="treeitem"').length);
  });

  test("exactly one Tab stop, which is a visible node", async () => {
    const scene = await demoScene();
    expect(reconcileTreeListFocus({ kind: "trunk" }, scene)).toEqual(branch("records"));
    expect(reconcileTreeListFocus(feature("gone"), scene)).toEqual(branch("records"));
    expect(reconcileTreeListFocus(feature("edit"), scene)).toEqual(feature("edit"));
    expect((await render()).split('tabindex="0"')).toHaveLength(2);
  });

  test("up and down follow the visible order, left goes to the branch, right into the samples", async () => {
    const scene = await demoScene();
    const move = (node: TreeNodeId, key: Parameters<typeof moveTreeListFocus>[2]) => moveTreeListFocus(scene, node, key);
    const order = [branch("records"), feature("lookup"), feature("edit"), feature("links"),
      branch("export"), feature("csv"), feature("summary"), feature("audit-log")];
    order.forEach((node, i) => {
      expect(move(node, "ArrowDown")).toEqual(order[Math.min(i + 1, order.length - 1)]!);
      expect(move(node, "ArrowUp")).toEqual(order[Math.max(i - 1, 0)]!);
      expect(move(node, "Home")).toEqual(order[0]!);
      expect(move(node, "End")).toEqual(order.at(-1)!);
    });
    expect(move(branch("export"), "ArrowRight")).toEqual(feature("csv"));
    expect(move(branch("export"), "ArrowLeft")).toEqual(branch("export"));
    expect(move(feature("edit"), "ArrowLeft")).toEqual(branch("records"));

    const samples = [...scene.map.features.find(f => f.featureId === "lookup")!.samples].sort((a, b) => a.place - b.place);
    const first: TreeNodeId = { kind: "sample", featureId: "lookup", sampleId: samples[0]!.sampleId };
    const second: TreeNodeId = { kind: "sample", featureId: "lookup", sampleId: samples[1]!.sampleId };
    expect(move(feature("lookup"), "ArrowRight")).toEqual(first);
    expect(move(first, "ArrowRight")).toEqual(second);
    expect(move(second, "ArrowLeft")).toEqual(first);
    expect(move(first, "ArrowLeft")).toEqual(feature("lookup"));
    // The samples are one row below their feature.
    expect(move(second, "ArrowUp")).toEqual(feature("lookup"));
    expect(move(second, "ArrowDown")).toEqual(feature("edit"));
  });
});
