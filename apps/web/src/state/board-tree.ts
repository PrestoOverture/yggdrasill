import type { BoardIntent, BoardScene, SampleStatus } from "@ygg/protocol";

export const BOARD_MIN_PX_PER_GU = 24;
export const BOARD_MAX_PX_PER_GU = 38;

export const BOARD_EDGE_WEIGHT_WIDTH_PX: Readonly<Record<1 | 2 | 3 | 4, number>> = {
  1: 1.5,
  2: 2.5,
  3: 4,
  4: 6,
};

export const BOARD_TWIG_STROKE_WIDTH_PX = 1.25;

export type SceneStatusCode = SampleStatus | "passed_verified";

export type StatusVisual = {
  code: SceneStatusCode;
  tone: "danger" | "positive" | "warning" | "neutral";
  symbol: "cross" | "hollow-tick" | "clock" | "hollow-circle" | "solid-tick";
  filled: boolean;
  borderStyle: "solid" | "dashed";
};

export type SampleDotShape =
  | "cross"
  | "triangle"
  | "hollow-ring-tick"
  | "small-hollow-ring"
  | "solid-ring-tick";

export type SampleDotVisual = {
  code: SceneStatusCode;
  tone: "danger" | "positive" | "warning" | "neutral";
  shape: SampleDotShape;
  sizePx: number;
  filled: boolean;
};

const STATUS_VISUALS: Readonly<Record<SceneStatusCode, StatusVisual>> = {
  failed: {
    code: "failed",
    tone: "danger",
    symbol: "cross",
    filled: false,
    borderStyle: "solid",
  },
  passed_unfalsified: {
    code: "passed_unfalsified",
    tone: "positive",
    symbol: "hollow-tick",
    filled: false,
    borderStyle: "dashed",
  },
  stale: {
    code: "stale",
    tone: "warning",
    symbol: "clock",
    filled: false,
    borderStyle: "solid",
  },
  untested: {
    code: "untested",
    tone: "neutral",
    symbol: "hollow-circle",
    filled: false,
    borderStyle: "solid",
  },
  passed_verified: {
    code: "passed_verified",
    tone: "positive",
    symbol: "solid-tick",
    filled: true,
    borderStyle: "solid",
  },
};

const SAMPLE_DOT_VISUALS: Readonly<Record<SceneStatusCode, SampleDotVisual>> = {
  failed: {
    code: "failed",
    tone: "danger",
    shape: "cross",
    sizePx: 12,
    filled: false,
  },
  stale: {
    code: "stale",
    tone: "warning",
    shape: "triangle",
    sizePx: 11,
    filled: false,
  },
  passed_unfalsified: {
    code: "passed_unfalsified",
    tone: "positive",
    shape: "hollow-ring-tick",
    sizePx: 11,
    filled: false,
  },
  untested: {
    code: "untested",
    tone: "neutral",
    shape: "small-hollow-ring",
    sizePx: 10,
    filled: false,
  },
  passed_verified: {
    code: "passed_verified",
    tone: "positive",
    shape: "solid-ring-tick",
    sizePx: 11,
    filled: true,
  },
};

export function getStatusVisual(code: SceneStatusCode): StatusVisual {
  return STATUS_VISUALS[code];
}

export function getSampleDotVisual(code: SceneStatusCode): SampleDotVisual {
  return SAMPLE_DOT_VISUALS[code];
}

export type BoardPoint = {
  x: number;
  y: number;
};

export type CubicEdgeGeometry = {
  from: BoardPoint;
  to: BoardPoint;
  mx: number;
  cp1: BoardPoint;
  cp2: BoardPoint;
  pathD: string;
};

export function getEdgeStrokeWidthPx(weightClass: 1 | 2 | 3 | 4): number {
  return BOARD_EDGE_WEIGHT_WIDTH_PX[weightClass];
}

/**
 * Computes the cubic Bezier control points specified in Board Format v3 §3.2:
 * `C (mx, y1), (mx, y2)` with `mx = (x1 + x2) / 2`.
 */
export function computeCubicEdgeGeometry(from: BoardPoint, to: BoardPoint): CubicEdgeGeometry {
  const mx = (from.x + to.x) / 2;
  const cp1: BoardPoint = { x: mx, y: from.y };
  const cp2: BoardPoint = { x: mx, y: to.y };
  return {
    from,
    to,
    mx,
    cp1,
    cp2,
    pathD: `M ${from.x} ${from.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${to.x} ${to.y}`,
  };
}

export function getEdgeKey(
  edge: Pick<BoardScene["map"]["edges"][number], "kind" | "branchId"> & { featureId?: string },
): string {
  return edge.kind === "trunk_branch"
    ? `trunk_branch:${edge.branchId}`
    : `branch_feature:${edge.featureId ?? ""}`;
}

export type TreeNodeId =
  | { kind: "trunk" }
  | { kind: "branch"; branchId: string }
  | { kind: "feature"; featureId: string }
  | { kind: "sample"; featureId: string; sampleId: string };

export type TreeArrowKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End";

export function treeNodeKey(node: TreeNodeId): string {
  switch (node.kind) {
    case "trunk":
      return "trunk";
    case "branch":
      return `branch:${node.branchId}`;
    case "feature":
      return `feature:${node.featureId}`;
    case "sample":
      return `sample:${node.featureId}:${node.sampleId}`;
  }
}

export function sampleNodeKey(featureId: string, sampleId: string): string {
  return `${featureId}:${sampleId}`;
}

export function sameTreeNode(a: TreeNodeId | null, b: TreeNodeId | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return treeNodeKey(a) === treeNodeKey(b);
}

function getSortedBranchFeatures(
  scene: BoardScene,
  branchId: string,
): BoardScene["map"]["features"] {
  return scene.map.features
    .filter(feature => feature.branchId === branchId)
    .sort((a, b) => a.place - b.place);
}

function getSortedFeatureSamples(
  feature: BoardScene["map"]["features"][number],
): BoardScene["map"]["features"][number]["samples"] {
  return [...feature.samples].sort((a, b) => a.place - b.place);
}

export function reconcileTreeFocus(
  node: TreeNodeId | null,
  scene: BoardScene | null,
): TreeNodeId {
  if (!scene || !node || node.kind === "trunk") {
    return { kind: "trunk" };
  }
  if (node.kind === "branch") {
    return scene.map.branches.some(branch => branch.branchId === node.branchId)
      ? node
      : { kind: "trunk" };
  }
  const feature = scene.map.features.find(entry => entry.featureId === node.featureId);
  if (!feature) {
    return { kind: "trunk" };
  }
  if (node.kind === "feature") {
    return node;
  }
  return feature.samples.some(sample => sample.sampleId === node.sampleId)
    ? node
    : { kind: "feature", featureId: feature.featureId };
}

/**
 * Moves roving focus within the feature tree:
 * - Left: parent node (or previous sample in a twig back to its feature)
 * - Right: first child (or next sample in a twig)
 * - Up / Down: sibling within the same parent (branch, feature in branch, or sample in twig)
 */
export function moveTreeFocus(
  scene: BoardScene,
  current: TreeNodeId,
  key: TreeArrowKey,
): TreeNodeId {
  const validCurrent = reconcileTreeFocus(current, scene);

  if (key === "Home") {
    return { kind: "trunk" };
  }

  if (key === "End") {
    for (let i = scene.map.branches.length - 1; i >= 0; i -= 1) {
      const branch = scene.map.branches[i]!;
      const branchFeatures = getSortedBranchFeatures(scene, branch.branchId);
      const lastFeature = branchFeatures.at(-1);
      if (lastFeature) {
        const lastSample = getSortedFeatureSamples(lastFeature).at(-1);
        if (lastSample) {
          return {
            kind: "sample",
            featureId: lastFeature.featureId,
            sampleId: lastSample.sampleId,
          };
        }
        return { kind: "feature", featureId: lastFeature.featureId };
      }
    }
    const lastBranch = scene.map.branches.at(-1);
    return lastBranch ? { kind: "branch", branchId: lastBranch.branchId } : { kind: "trunk" };
  }

  if (validCurrent.kind === "trunk") {
    if (key === "ArrowRight") {
      const firstBranch = scene.map.branches[0];
      return firstBranch ? { kind: "branch", branchId: firstBranch.branchId } : validCurrent;
    }
    return validCurrent;
  }

  if (validCurrent.kind === "branch") {
    const branchIndex = scene.map.branches.findIndex(
      branch => branch.branchId === validCurrent.branchId,
    );
    if (key === "ArrowLeft") {
      return { kind: "trunk" };
    }
    if (key === "ArrowRight") {
      const firstFeature = getSortedBranchFeatures(scene, validCurrent.branchId)[0];
      return firstFeature ? { kind: "feature", featureId: firstFeature.featureId } : validCurrent;
    }
    if (key === "ArrowUp" && branchIndex > 0) {
      return { kind: "branch", branchId: scene.map.branches[branchIndex - 1]!.branchId };
    }
    if (key === "ArrowDown" && branchIndex >= 0 && branchIndex + 1 < scene.map.branches.length) {
      return { kind: "branch", branchId: scene.map.branches[branchIndex + 1]!.branchId };
    }
    return validCurrent;
  }

  if (validCurrent.kind === "feature") {
    const feature = scene.map.features.find(entry => entry.featureId === validCurrent.featureId);
    if (!feature) return { kind: "trunk" };

    if (key === "ArrowLeft") {
      return { kind: "branch", branchId: feature.branchId };
    }
    if (key === "ArrowRight") {
      const firstSample = getSortedFeatureSamples(feature)[0];
      return firstSample
        ? { kind: "sample", featureId: feature.featureId, sampleId: firstSample.sampleId }
        : validCurrent;
    }
    const siblings = getSortedBranchFeatures(scene, feature.branchId);
    const featureIndex = siblings.findIndex(entry => entry.featureId === feature.featureId);
    if (key === "ArrowUp" && featureIndex > 0) {
      return { kind: "feature", featureId: siblings[featureIndex - 1]!.featureId };
    }
    if (key === "ArrowDown" && featureIndex >= 0 && featureIndex + 1 < siblings.length) {
      return { kind: "feature", featureId: siblings[featureIndex + 1]!.featureId };
    }
    return validCurrent;
  }

  const feature = scene.map.features.find(entry => entry.featureId === validCurrent.featureId);
  if (!feature) return { kind: "trunk" };
  const samples = getSortedFeatureSamples(feature);
  const sampleIndex = samples.findIndex(sample => sample.sampleId === validCurrent.sampleId);
  if (sampleIndex < 0) {
    return { kind: "feature", featureId: feature.featureId };
  }

  if (key === "ArrowLeft") {
    return sampleIndex > 0
      ? {
          kind: "sample",
          featureId: feature.featureId,
          sampleId: samples[sampleIndex - 1]!.sampleId,
        }
      : { kind: "feature", featureId: feature.featureId };
  }
  if (key === "ArrowRight" || key === "ArrowDown") {
    if (sampleIndex + 1 < samples.length) {
      return {
        kind: "sample",
        featureId: feature.featureId,
        sampleId: samples[sampleIndex + 1]!.sampleId,
      };
    }
    return validCurrent;
  }
  if (key === "ArrowUp" && sampleIndex > 0) {
    return {
      kind: "sample",
      featureId: feature.featureId,
      sampleId: samples[sampleIndex - 1]!.sampleId,
    };
  }
  return validCurrent;
}

/**
 * Produces roving tabIndex values guaranteeing exactly one `tabIndex=0` Tab stop
 * across the entire tree (trunk, branches, features, and samples).
 */
export function computeTreeTabIndices(
  scene: BoardScene,
  focusedNode: TreeNodeId | null,
): ReadonlyMap<string, 0 | -1> {
  const map = new Map<string, 0 | -1>();
  map.set("trunk", -1);
  for (const branch of scene.map.branches) {
    map.set(treeNodeKey({ kind: "branch", branchId: branch.branchId }), -1);
  }
  for (const feature of scene.map.features) {
    map.set(treeNodeKey({ kind: "feature", featureId: feature.featureId }), -1);
    for (const sample of feature.samples) {
      map.set(
        treeNodeKey({ kind: "sample", featureId: feature.featureId, sampleId: sample.sampleId }),
        -1,
      );
    }
  }
  const activeKey = treeNodeKey(reconcileTreeFocus(focusedNode, scene));
  map.set(activeKey, 0);
  return map;
}

export function getTreeNodeActivationIntent(
  scene: BoardScene,
  node: TreeNodeId,
): BoardIntent | null {
  switch (node.kind) {
    case "trunk":
      return (
        scene.map.trunkNode.intents.find(intent => intent.code === "zoom_to_map") ??
        scene.map.trunkNode.intents[0] ??
        null
      );
    case "branch": {
      const branch = scene.map.branches.find(entry => entry.branchId === node.branchId);
      return (
        branch?.intents.find(intent => intent.code === "zoom_to_branch") ??
        branch?.intents[0] ??
        null
      );
    }
    case "feature": {
      const feature = scene.map.features.find(entry => entry.featureId === node.featureId);
      return (
        feature?.intents.find(intent => intent.code === "zoom_to_feature") ??
        feature?.intents[0] ??
        null
      );
    }
    case "sample": {
      const feature = scene.map.features.find(entry => entry.featureId === node.featureId);
      const sample = feature?.samples.find(entry => entry.sampleId === node.sampleId);
      return (
        sample?.intents.find(intent => intent.code === "zoom_to_sample") ??
        sample?.intents[0] ??
        null
      );
    }
  }
}

export type SampleTooltipViewModel = {
  featureId: string;
  sampleId: string;
  featureName: string;
  text: string;
  status: {
    token: { code: SceneStatusCode; text: string };
    visual: StatusVisual;
    dotVisual: SampleDotVisual;
  };
  primaryReason: string | null;
  detailLine: string | null;
  ariaLabel: string;
};

/**
 * Resolves a map sample's display text, status, primary reason, and accessible name
 * from `scene.rail.features[].samples.items` by `(featureId, sampleId)` (§4.2).
 */
export function resolveSampleMetadata(
  scene: BoardScene,
  featureId: string,
  sampleId: string,
): SampleTooltipViewModel | null {
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  const mapSample = mapFeature?.samples.find(sample => sample.sampleId === sampleId);
  if (!mapFeature || !mapSample) return null;

  const railFeature = scene.rail.features.find(feature => feature.featureId === featureId);
  const railSample = railFeature?.samples.items.find(sample => sample.id === sampleId);

  const text = railSample?.text ?? sampleId;
  const primaryReason = railSample?.reasons[0]?.text ?? null;
  const detailLine = primaryReason ?? railSample?.summary ?? null;

  return {
    featureId,
    sampleId,
    featureName: railFeature?.title ?? mapFeature.name,
    text,
    status: {
      token: mapSample.status,
      visual: getStatusVisual(mapSample.status.code),
      dotVisual: getSampleDotVisual(mapSample.status.code),
    },
    primaryReason,
    detailLine,
    ariaLabel: detailLine
      ? `${text} — ${mapSample.status.text} — ${detailLine}`
      : `${text} — ${mapSample.status.text}`,
  };
}

export type SampleTooltipPosition = {
  leftPx: number;
  topPx: number;
  alignX: "left" | "right";
  placeY: "above" | "below";
};

export function computeSampleTooltipPosition(
  pxPoint: BoardPoint,
  canvas: { widthPx: number; heightPx: number },
): SampleTooltipPosition {
  const alignX: "left" | "right" = pxPoint.x > canvas.widthPx * 0.55 ? "right" : "left";
  const placeY: "above" | "below" = pxPoint.y < 84 ? "below" : "above";
  const leftPx =
    alignX === "right"
      ? Math.max(8, pxPoint.x - 10)
      : Math.min(Math.max(8, canvas.widthPx - 8), pxPoint.x + 10);
  const topPx = placeY === "above" ? Math.max(8, pxPoint.y - 12) : pxPoint.y + 12;
  return { leftPx, topPx, alignX, placeY };
}

export type TreeHighlightPath = {
  trunk: boolean;
  branchIds: ReadonlySet<string>;
  featureIds: ReadonlySet<string>;
  sampleKeys: ReadonlySet<string>;
  edgeKeys: ReadonlySet<string>;
  twigFeatureIds: ReadonlySet<string>;
};

export function computeHighlightedPath(
  scene: BoardScene,
  activeNode: TreeNodeId | null,
): TreeHighlightPath {
  const empty: TreeHighlightPath = {
    trunk: false,
    branchIds: new Set(),
    featureIds: new Set(),
    sampleKeys: new Set(),
    edgeKeys: new Set(),
    twigFeatureIds: new Set(),
  };
  if (!activeNode) return empty;

  if (activeNode.kind === "trunk") {
    return { ...empty, trunk: true };
  }

  if (activeNode.kind === "branch") {
    if (!scene.map.branches.some(branch => branch.branchId === activeNode.branchId)) {
      return empty;
    }
    return {
      ...empty,
      trunk: true,
      branchIds: new Set([activeNode.branchId]),
      edgeKeys: new Set([`trunk_branch:${activeNode.branchId}`]),
    };
  }

  const feature = scene.map.features.find(entry => entry.featureId === activeNode.featureId);
  if (!feature) return empty;

  if (activeNode.kind === "feature") {
    return {
      trunk: true,
      branchIds: new Set([feature.branchId]),
      featureIds: new Set([feature.featureId]),
      sampleKeys: new Set(),
      edgeKeys: new Set([
        `trunk_branch:${feature.branchId}`,
        `branch_feature:${feature.featureId}`,
      ]),
      twigFeatureIds: new Set(),
    };
  }

  if (!feature.samples.some(sample => sample.sampleId === activeNode.sampleId)) {
    return empty;
  }

  return {
    trunk: true,
    branchIds: new Set([feature.branchId]),
    featureIds: new Set([feature.featureId]),
    sampleKeys: new Set([sampleNodeKey(feature.featureId, activeNode.sampleId)]),
    edgeKeys: new Set([
      `trunk_branch:${feature.branchId}`,
      `branch_feature:${feature.featureId}`,
    ]),
    twigFeatureIds: new Set([feature.featureId]),
  };
}
