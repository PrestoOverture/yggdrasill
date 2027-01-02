import type { AcceptanceConcern, BoardM8Merged, BoardM8Working, BoardScene, WorkItem } from "@ygg/protocol";
import type { StringsCatalog } from "../i18n/strings.js";
import { STRINGS } from "../i18n/strings.js";
import { isCoordinatorHandledWorkItem } from "./m8-tasks.js";
import { boardHasNotRunYet, type SampleDotVisual, type SceneStatusCode } from "./board-tree.js";

export type BoardPrimaryFilterKey =
  | "working"
  | "planned"
  | "merged"
  | "problems"
  | "verified"
  | "deferred";
export type BoardMoreFilterKey = "failed" | "stale" | "untested" | "changed" | "unmapped";
/** Set by the "N untested" fact: the server's list, which is narrower than the Untested menu item. */
export type BoardFactFilterKey = "untested_fact";
export type BoardFilterKey = BoardPrimaryFilterKey | BoardMoreFilterKey | BoardFactFilterKey;
/** The filters that pick features. "Unmapped files" lists files in the rail and leaves the map alone. */
export type BoardFeatureFilterKey = Exclude<BoardFilterKey, "unmapped">;

export type BoardFilterTone =
  | "working"
  | "planned"
  | "merged"
  | "problems"
  | "verified"
  | "deferred"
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

export type BoardNodeEvidenceMark =
  | {
      kind: "status";
      code: SceneStatusCode;
      label: string;
      dotVisual: SampleDotVisual;
    }
  | {
      kind: "concern";
      code: AcceptanceConcern["code"];
      label: string;
      emphasized: boolean;
    };

export type BoardNodeWorkMark =
  | {
      kind: "working";
      executing: boolean;
      label: string;
    }
  | {
      kind: "planned";
      label: string;
    }
  | {
      kind: "merged";
      label: string;
    };

export type BoardNodeNeedsYouMark = {
  kind: "needs_you";
  label: string;
};

/**
 * Calmer Board node mark budget (27.4):
 * - Strictly 1 evidence-status mark (status glyph, or acceptance concern diamond when non-failed).
 * - At most 1 work-status mark (priority: working > planned > merged).
 * - At most 1 needs-you mark, shown ONLY when a decision (approval / question) is pending.
 * - Per-sample twigs and sample dots stay hidden passively (`showSamples: false`) and reveal
 *   only on hover, focus, or selection.
 */
export type BoardNodeMarksViewModel = {
  evidenceMark: BoardNodeEvidenceMark;
  workMark: BoardNodeWorkMark | null;
  needsYouMark: BoardNodeNeedsYouMark | null;
  showSamples: boolean;
  visibleMarkCount: number;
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

export function featureFilter(key: BoardFilterKey | null | undefined): BoardFeatureFilterKey | null {
  return key === undefined || key === "unmapped" ? null : key;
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
 * True when a working entry is still running according to live WorkItems (if available).
 * Prevents a Task that transitioned to waiting/ready/landed from reading "Working now"
 * before the next scene refresh lands.
 */
export function isWorkingRefRunning(
  entry: BoardM8Working,
  workItemsById?: ReadonlyMap<string, WorkItem>,
): boolean {
  // Ready Tasks live in their own "Ready to merge" group, so running-work lists leave them out.
  if (entry.ready) return false;
  if (!workItemsById) return true;
  const live = workItemsById.get(entry.task.workItemId);
  if (!live) return true;
  if (isCoordinatorHandledWorkItem(live)) return true;
  return live.state === "working" || live.state === "reviewing" || live.state === "landing";
}

/**
 * True only while a worker, check, or review is actually running for `featureId`.
 * A feature whose Task is waiting for the person (question or approval) is not actively working.
 */
export function isFeatureActivelyWorking(
  scene: BoardScene,
  featureId: string,
  workItemsById?: ReadonlyMap<string, WorkItem>,
): boolean {
  if (scene.m8?.working !== undefined) {
    return scene.m8.working.some(
      entry => entry.featureId === featureId && isWorkingRefRunning(entry, workItemsById),
    );
  }
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  if (mapFeature?.salience !== "active") return false;
  const hasExplicitDecision =
    scene.m8?.decisions.some(decision => decision.featureIds.includes(featureId)) ?? false;
  return !hasExplicitDecision;
}

/**
 * Derives the live work progress and status flags for a single Board feature node.
 * Degrades cleanly when M8 27.1 `working` / `merged` arrays are absent.
 */
export function deriveBoardFeatureWorkStatus(
  scene: BoardScene,
  featureId: string,
  disconnected: boolean = false,
  workItemsById?: ReadonlyMap<string, WorkItem>,
): BoardFeatureWorkStatus {
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  const workingRefs = (scene.m8?.working?.filter(entry => entry.featureId === featureId) ?? []).filter(
    entry => isWorkingRefRunning(entry, workItemsById),
  );
  const mergedRefs = scene.m8?.merged?.filter(entry => entry.featureId === featureId) ?? [];

  const hasExplicitDecision =
    scene.m8?.decisions.some(decision => decision.featureIds.includes(featureId)) ?? false;
  const hasReadyOnly =
    !hasExplicitDecision &&
    (scene.m8?.ready.some(ready => ready.featureIds.includes(featureId)) ?? false);
  const hasNeedsYou =
    hasExplicitDecision ||
    (!hasReadyOnly &&
      Boolean(mapFeature?.markers?.needsYou && mapFeature.markers.needsYou.count > 0));
  const hasWorkingSignal = isFeatureActivelyWorking(scene, featureId, workItemsById);

  const isExecuting =
    !disconnected &&
    !hasNeedsYou &&
    hasWorkingSignal &&
    (scene.m8?.working !== undefined
      ? workingRefs.some(entry => entry.executing)
      : mapFeature?.salience === "active");

  const isPlanned = Boolean(
    scene.m8?.upcoming.some(item => item.featureIds.includes(featureId)) ||
      (mapFeature?.markers?.upcoming && mapFeature.markers.upcoming.count > 0),
  );

  // The server's list also holds features finished without a Task.
  const isMerged = scene.m8?.filterFeatureIds?.merged.includes(featureId) ?? mergedRefs.length > 0;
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
 * Derives the bounded mark set rendered on a Tree or Graph feature node.
 * Guarantees at most 1 evidence-status mark + at most 1 work-status mark,
 * plus 1 needs-you mark only when a decision is pending.
 */
export function deriveBoardNodeMarks(params: {
  status: { code: SceneStatusCode; text: string; dotVisual: SampleDotVisual };
  concern?: { code: AcceptanceConcern["code"]; label: string; emphasized: boolean };
  workStatus: BoardFeatureWorkStatus;
  markers?: {
    needsYou?: { count: number; text: string } | null;
    upcoming?: { count: number; text: string } | null;
  };
  showSamples?: boolean;
  strings?: StringsCatalog;
}): BoardNodeMarksViewModel {
  const { status, concern, workStatus, markers, showSamples = false, strings = STRINGS } = params;

  const evidenceMark: BoardNodeEvidenceMark =
    concern && status.code !== "failed"
      ? {
          kind: "concern",
          code: concern.code,
          label: concern.label,
          emphasized: concern.emphasized,
        }
      : {
          kind: "status",
          code: status.code,
          label: status.text,
          dotVisual: status.dotVisual,
        };

  let workMark: BoardNodeWorkMark | null = null;
  if (workStatus.isWorking) {
    workMark = {
      kind: "working",
      executing: workStatus.isExecuting,
      label: workStatus.isExecuting ? strings.boardStatus.executing : strings.boardStatus.working,
    };
  } else if (workStatus.isPlanned) {
    workMark = {
      kind: "planned",
      label: markers?.upcoming?.text ?? strings.boardStatus.planned,
    };
  } else if (workStatus.isMerged) {
    workMark = {
      kind: "merged",
      label: strings.boardStatus.merged,
    };
  }

  const needsYouMark: BoardNodeNeedsYouMark | null = workStatus.hasNeedsYou
    ? {
        kind: "needs_you",
        label: markers?.needsYou?.text ?? strings.boardStatus.needsYou,
      }
    : null;

  const visibleMarkCount = 1 + (workMark ? 1 : 0) + (needsYouMark ? 1 : 0);

  return {
    evidenceMark,
    workMark,
    needsYouMark,
    showSamples: Boolean(showSamples),
    visibleMarkCount,
  };
}

/**
 * Returns whether a feature matches the active primary or More filter.
 */
export function doesFeatureMatchBoardFilter(
  scene: BoardScene,
  featureId: string,
  filter: BoardFeatureFilterKey,
): boolean {
  const mapFeature = scene.map.features.find(feature => feature.featureId === featureId);
  if (!mapFeature) return false;
  const railFeature = scene.rail.features.find(feature => feature.featureId === featureId);
  const workStatus = deriveBoardFeatureWorkStatus(scene, featureId, false);

  if (filter === "deferred") {
    return mapFeature.scope?.state === "deferred";
  }
  if (filter === "untested_fact") {
    return scene.m8?.decisionSummary?.untestedFeatureIds.includes(featureId) ?? false;
  }
  // The server's own lists, so each count and its highlighted features always agree.
  const listed = scene.m8?.filterFeatureIds;
  if (listed && filter in listed) {
    return listed[filter as Exclude<BoardPrimaryFilterKey, "deferred">].includes(featureId);
  }

  switch (filter) {
    case "working":
      return (
        workStatus.isWorking ||
        Boolean(scene.m8?.working?.some(entry => entry.featureId === featureId && entry.ready))
      );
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
        mapFeature.scope?.state !== "deferred" &&
        (mapFeature.status.code === "untested" ||
          (railFeature?.sampleCounts.untested ?? 0) > 0)
      );
    case "changed":
      return Boolean(
        railFeature?.sinceLastSeen &&
          (railFeature.sinceLastSeen.commits.length > 0 ||
            railFeature.sinceLastSeen.sampleStatusChanges.length > 0),
      );
  }
}

function countMatchingFeatures(scene: BoardScene, filter: BoardFeatureFilterKey): number {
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

  const deferredCount = scene.hud.counts.deferred ?? countMatchingFeatures(scene, "deferred");
  if (deferredCount > 0) {
    primaryFilters.push({
      key: "deferred",
      label: strings.boardFilters.deferred,
      count: deferredCount,
      active: activeFilter === "deferred",
      tone: "deferred",
    });
  }

  const notRunYet = boardHasNotRunYet(scene);
  const untestedLabel = notRunYet ? strings.boardFilters.notRunYet : strings.boardFilters.untested;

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
      label: untestedLabel,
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

  const activeMoreFilter: BoardFilterPillItem | null = activeFilter === "untested_fact"
    ? {
        key: activeFilter,
        label: untestedLabel,
        count: countMatchingFeatures(scene, activeFilter),
        active: true,
        tone: "more",
      }
    : moreFilters.find(item => item.active) ?? null;

  return {
    // Without independent proof or a hidden acceptance package, "Verified 0" would only mislead.
    primaryFilters: scene.m8?.verifiedAvailable === false
      ? primaryFilters.filter(pill => pill.key !== "verified")
      : primaryFilters,
    moreFilters,
    activeFilter,
    activeMoreFilter,
  };
}
