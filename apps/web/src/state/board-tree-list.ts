import type { BoardScene } from "@ygg/protocol";
import type { BoardAreasLayout } from "./board-scene.js";
import { reconcileTreeFocus, type TreeArrowKey, type TreeNodeId } from "./board-tree.js";

/** Below this width of the map area three columns have no room for names. */
export const BOARD_TREE_LIST_MAX_WIDTH_PX = 640;

/**
 * Whether the Tree is one column. Next to the rail the map keeps its three columns: the rail moves
 * below it before they get too narrow.
 */
export function isTreeList(areas: BoardAreasLayout): boolean {
  return areas.stacked && areas.mapArea.clientWidth < BOARD_TREE_LIST_MAX_WIDTH_PX;
}

export type TreeListBranch = { branchId: string; featureIds: readonly string[] };

/** Each branch followed by its features, in place order: the order the list shows and the keys follow. */
export function buildTreeList(scene: BoardScene): readonly TreeListBranch[] {
  return scene.map.branches.map(({ branchId }) => ({
    branchId,
    featureIds: scene.map.features
      .filter(feature => feature.branchId === branchId)
      .sort((a, b) => a.place - b.place)
      .map(feature => feature.featureId),
  }));
}

/** The list has no trunk: its first branch takes over. */
export function reconcileTreeListFocus(node: TreeNodeId | null, scene: BoardScene | null): TreeNodeId {
  const valid = reconcileTreeFocus(node, scene);
  const first = scene?.map.branches[0];
  return valid.kind === "trunk" && first ? { kind: "branch", branchId: first.branchId } : valid;
}

/**
 * Up, Down, Home and End walk the rows. Left goes to the branch, Right into a branch's features and a
 * feature's samples, which are one row of their own.
 */
export function moveTreeListFocus(scene: BoardScene, current: TreeNodeId, key: TreeArrowKey): TreeNodeId {
  const node = reconcileTreeListFocus(current, scene);
  if (node.kind === "trunk") return node;
  const rows = buildTreeList(scene).flatMap(({ branchId, featureIds }): TreeNodeId[] => [
    { kind: "branch", branchId },
    ...featureIds.map((featureId): TreeNodeId => ({ kind: "feature", featureId })),
  ]);
  const featureId = node.kind === "branch" ? null : node.featureId;
  const row = rows.findIndex(entry => node.kind === "branch"
    ? entry.kind === "branch" && entry.branchId === node.branchId
    : entry.kind === "feature" && entry.featureId === featureId);
  const feature = scene.map.features.find(entry => entry.featureId === featureId);
  const samples = [...(feature?.samples ?? [])].sort((a, b) => a.place - b.place);
  const sampleAt = node.kind === "sample"
    ? samples.findIndex(sample => sample.sampleId === node.sampleId)
    : -1;

  switch (key) {
    case "Home":
      return rows[0]!;
    case "End":
      return rows.at(-1)!;
    case "ArrowDown":
      return rows[row + 1] ?? node;
    case "ArrowUp":
      return node.kind === "sample" ? rows[row]! : (rows[row - 1] ?? node);
    case "ArrowLeft":
      if (node.kind === "branch") return node;
      if (node.kind === "feature") return { kind: "branch", branchId: feature!.branchId };
      return sampleAt > 0
        ? { ...node, sampleId: samples[sampleAt - 1]!.sampleId }
        : { kind: "feature", featureId: node.featureId };
    case "ArrowRight": {
      if (node.kind === "branch") {
        const next = rows[row + 1];
        return next?.kind === "feature" ? next : node;
      }
      const next = samples[sampleAt + 1];
      return next ? { kind: "sample", featureId: node.featureId, sampleId: next.sampleId } : node;
    }
  }
}
