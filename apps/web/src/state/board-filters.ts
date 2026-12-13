import type { BoardM8Merged, BoardM8Working, BoardScene } from "@ygg/protocol";
import type { StringsCatalog } from "../i18n/strings.js";
import { STRINGS } from "../i18n/strings.js";

export type BoardPrimaryFilterKey = "working" | "planned" | "merged" | "problems" | "verified";
export type BoardMoreFilterKey = "failed" | "stale" | "untested" | "changed" | "unmapped";
export type BoardFilterKey = BoardPrimaryFilterKey | BoardMoreFilterKey;

export type BoardFilterTone =
  | "working"
  | "planned"
  | "merged"
  | "problems"
  | "verified"
  | "more";

export type BoardFilterPillItem = {
  key: BoardFilterKey;
  label: string;
  count: number;
  active: boolean;
  tone: BoardFilterTone;
};

export type BoardFeatureWorkStatus = {
  isWorking: boolean;
  isExecuting: boolean;
  hasNeedsYou: boolean;
  isPlanned: boolean;
  isMerged: boolean;
  isProblem: boolean;
  isVerified: boolean;
  workingRefs: readonly BoardM8Working[];
  mergedRefs: readonly BoardM8Merged[];
};

export type BoardFilterHudModel = {
  primaryFilters: readonly BoardFilterPillItem[];
  moreFilters: readonly BoardFilterPillItem[];
  activeFilter: BoardFilterKey | null;
  activeMoreFilter: BoardFilterPillItem | null;
};

export function toggleBoardFilter(
  current: BoardFilterKey | null,
  key: BoardFilterKey,
): BoardFilterKey | null {
  return current === key ? null : key;
}

export function isMoreBoardFilter(key: BoardFilterKey | null): key is BoardMoreFilterKey {
  return (
    key === "failed" ||
    key === "stale" ||
    key === "untested" ||
    key === "changed" ||
    key === "unmapped"
  );
}

/**
 * Derives the live work progress and status flags for a single Board feature node.
 * Degrades cleanly when M8 27.1 `working` / `merged` arrays are absent.
 */
export function deriveBoardFeatureWorkStatus(
  scene: BoardScene,
  featureId: string,
  disconnected: boolean = false,
): BoardFeatureWorkStatus {
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  const workingRefs = scene.m8?.working?.filter(entry => entry.featureId === featureId) ?? [];
  const mergedRefs = scene.m8?.merged?.filter(entry => entry.featureId === featureId) ?? [];

  const hasNeedsYou = Boolean(
    mapFeature?.markers?.needsYou && mapFeature.markers.needsYou.count > 0,
  );
  const hasWorkingSignal =
    scene.m8?.working !== undefined
      ? workingRefs.length > 0
      : mapFeature?.salience === "active";

  const isExecuting =
    !disconnected &&
    !hasNeedsYou &&
    (scene.m8?.working !== undefined
      ? workingRefs.some(entry => entry.executing)
      : mapFeature?.salience === "active");

  const isPlanned = Boolean(
    scene.m8?.upcoming.some(item => item.featureIds.includes(featureId)) ||
      (mapFeature?.markers?.upcoming && mapFeature.markers.upcoming.count > 0),
  );

  const isMerged = mergedRefs.length > 0;
  const isProblem = Boolean(
    mapFeature && (mapFeature.status.code === "failed" || mapFeature.concern),
  );
  const isVerified = mapFeature?.status.code === "passed_verified";

  return {
    isWorking: hasWorkingSignal,
    isExecuting,
    hasNeedsYou,
    isPlanned,
    isMerged,
    isProblem,
    isVerified,
    workingRefs,
    mergedRefs,
  };
}

/**
 * Returns whether a feature matches the active primary or More filter.
 */
export function doesFeatureMatchBoardFilter(
  scene: BoardScene,
  featureId: string,
  filter: BoardFilterKey,
): boolean {
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  if (!mapFeature) return false;
  const railFeature = scene.rail.features.find(feature => feature.featureId === featureId);
  const workStatus = deriveBoardFeatureWorkStatus(scene, featureId, false);

  switch (filter) {
    case "working":
      return workStatus.isWorking;
    case "planned":
      return workStatus.isPlanned;
    case "merged":
      return workStatus.isMerged;
    case "problems":
      return workStatus.isProblem;
    case "verified":
      return workStatus.isVerified;
    case "failed":
      return (
        mapFeature.status.code === "failed" ||
        (railFeature?.sampleCounts.failed ?? 0) > 0
      );
    case "stale":
      return (
        mapFeature.status.code === "stale" ||
        (railFeature?.sampleCounts.stale ?? 0) > 0
      );
    case "untested":
      return (
        mapFeature.status.code === "untested" ||
        (railFeature?.sampleCounts.untested ?? 0) > 0
      );
    case "changed":
      return Boolean(
        railFeature?.sinceLastSeen &&
          (railFeature.sinceLastSeen.commits.length > 0 ||
            railFeature.sinceLastSeen.sampleStatusChanges.length > 0),
      );
    case "unmapped":
      return railFeature ? railFeature.paths.count === 0 : false;
  }
}

function countMatchingFeatures(scene: BoardScene, filter: BoardFilterKey): number {
  let count = 0;
  for (const feature of scene.map.features) {
    if (doesFeatureMatchBoardFilter(scene, feature.featureId, filter)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Builds the 5 primary Board filter pills and the secondary More filter menu items.
 * Prefers server-supplied `scene.m8.filterCounts` when present, falling back to
 * feature-level counts when older servers omit `filterCounts`.
 */
export function buildBoardFilterHud(
  scene: BoardScene,
  activeFilter: BoardFilterKey | null,
  strings: StringsCatalog = STRINGS,
): BoardFilterHudModel {
  const serverCounts = scene.m8?.filterCounts;

  const primaryFilters: BoardFilterPillItem[] = [
    {
      key: "working",
      label: strings.boardFilters.working,
      count: serverCounts?.working ?? countMatchingFeatures(scene, "working"),
      active: activeFilter === "working",
      tone: "working",
    },
    {
      key: "planned",
      label: strings.boardFilters.planned,
      count: serverCounts?.planned ?? countMatchingFeatures(scene, "planned"),
      active: activeFilter === "planned",
      tone: "planned",
    },
    {
      key: "merged",
      label: strings.boardFilters.merged,
      count: serverCounts?.merged ?? countMatchingFeatures(scene, "merged"),
      active: activeFilter === "merged",
      tone: "merged",
    },
    {
      key: "problems",
      label: strings.boardFilters.problems,
      count: serverCounts?.problems ?? countMatchingFeatures(scene, "problems"),
      active: activeFilter === "problems",
      tone: "problems",
    },
    {
      key: "verified",
      label: strings.boardFilters.verified,
      count: serverCounts?.verified ?? countMatchingFeatures(scene, "verified"),
      active: activeFilter === "verified",
      tone: "verified",
    },
  ];

  const moreFilters: BoardFilterPillItem[] = [
    {
      key: "failed",
      label: strings.boardFilters.failed,
      count: countMatchingFeatures(scene, "failed"),
      active: activeFilter === "failed",
      tone: "more",
    },
    {
      key: "stale",
      label: strings.boardFilters.stale,
      count: countMatchingFeatures(scene, "stale"),
      active: activeFilter === "stale",
      tone: "more",
    },
    {
      key: "untested",
      label: strings.boardFilters.untested,
      count: countMatchingFeatures(scene, "untested"),
      active: activeFilter === "untested",
      tone: "more",
    },
    {
      key: "changed",
      label: strings.boardFilters.changed,
      count: countMatchingFeatures(scene, "changed"),
      active: activeFilter === "changed",
      tone: "more",
    },
    {
      key: "unmapped",
      label: strings.boardFilters.unmapped,
      count: scene.hud.coverageGap,
      active: activeFilter === "unmapped",
      tone: "more",
    },
  ];

  const activeMoreFilter = moreFilters.find(item => item.active) ?? null;

  return {
    primaryFilters,
    moreFilters,
    activeFilter,
    activeMoreFilter,
  };
}
