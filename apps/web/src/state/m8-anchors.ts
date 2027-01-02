import {
  boardAnchorSchema,
  type BoardAnchor,
  type BoardSampleScene,
  type BoardScene,
  type SendConversationMessageRequest,
} from "@ygg/protocol";

export type ComposerAnchorChip = {
  featureId: string;
  sampleId?: string;
  boardRev: number;
  featureTitle: string;
  sampleText?: string;
  label: string;
};

export type HistoricalAnchorViewModel = {
  label: string;
  boardRev: number;
  stale: boolean;
  navigable: boolean;
  target: {
    featureId: string;
    sampleId?: string;
  };
};

/**
 * Extracts the Board revision (`boardRev`) carried by a compiled BoardScene.
 */
export function extractSceneBoardRev(scene: BoardScene): number {
  const rearrange = scene.graph.intents.find(intent => intent.code === "rearrange_graph");
  if (rearrange && rearrange.code === "rearrange_graph") {
    return Math.max(0, Math.floor(rearrange.params.expectedRev));
  }
  for (const feature of scene.map.features) {
    const move = feature.intents.find(intent => intent.code === "move_feature");
    if (move && move.code === "move_feature") {
      return Math.max(0, Math.floor(move.params.expectedRev));
    }
  }
  return 0;
}

/**
 * Builds a structured composer anchor chip from a Board `ask_agent` selection.
 */
export function createAnchorChipFromBoard(
  anchor: { featureId: string; sampleId?: string },
  scene: BoardScene,
  sampleScene?: BoardSampleScene | null,
): ComposerAnchorChip {
  const boardRev = extractSceneBoardRev(scene);
  const feature = scene.rail.features.find(entry => entry.featureId === anchor.featureId);
  const featureTitle = feature?.title ?? anchor.featureId;

  if (!anchor.sampleId) {
    return {
      featureId: anchor.featureId,
      boardRev,
      featureTitle,
      label: featureTitle,
    };
  }

  const railSample = feature?.samples.items.find(item => item.id === anchor.sampleId);
  const matchedSampleScene =
    sampleScene &&
    sampleScene.featureId === anchor.featureId &&
    sampleScene.id === anchor.sampleId
      ? sampleScene
      : null;

  const sampleText = matchedSampleScene?.text ?? railSample?.text ?? anchor.sampleId;
  return {
    featureId: anchor.featureId,
    sampleId: anchor.sampleId,
    boardRev,
    featureTitle,
    sampleText,
    label: `${featureTitle} · ${sampleText}`,
  };
}

function sameAnchorKey(
  a: { featureId: string; sampleId?: string },
  b: { featureId: string; sampleId?: string },
): boolean {
  return a.featureId === b.featureId && (a.sampleId ?? undefined) === (b.sampleId ?? undefined);
}

/**
 * Appends or updates an anchor chip in the composer without duplicating identical feature/sample targets.
 */
export function addComposerAnchor(
  chips: readonly ComposerAnchorChip[],
  next: ComposerAnchorChip,
): readonly ComposerAnchorChip[] {
  const idx = chips.findIndex(chip => sameAnchorKey(chip, next));
  if (idx < 0) return [...chips, next];
  return chips.map((chip, position) => (position === idx ? next : chip));
}

export function removeComposerAnchor(
  chips: readonly ComposerAnchorChip[],
  target: { featureId: string; sampleId?: string },
): readonly ComposerAnchorChip[] {
  return chips.filter(chip => !sameAnchorKey(chip, target));
}

export function toProtocolBoardAnchors(chips: readonly ComposerAnchorChip[]): BoardAnchor[] {
  return chips.map(chip =>
    boardAnchorSchema.parse({
      featureId: chip.featureId,
      ...(chip.sampleId !== undefined ? { sampleId: chip.sampleId } : {}),
      boardRev: chip.boardRev,
    }),
  );
}

/**
 * Builds the M8 conversation POST payload carrying structured Board anchors instead of flattening text.
 */
export function buildConversationMessagePayload(
  text: string,
  chips: readonly ComposerAnchorChip[],
  options?: {
    route?: SendConversationMessageRequest["route"];
    intent?: SendConversationMessageRequest["intent"];
  },
): SendConversationMessageRequest {
  const anchors = toProtocolBoardAnchors(chips);
  return {
    text,
    ...(options?.intent ? { intent: options.intent } : {}),
    ...(anchors.length > 0 ? { anchors } : {}),
    ...(options?.route ? { route: options.route } : {}),
  };
}

/**
 * Resolves a persisted BoardAnchor against the current BoardScene, keeping missing or older-rev
 * anchors visible as historical references while marking live matches as navigable.
 */
export function resolveHistoricalAnchor(
  anchor: BoardAnchor,
  scene: BoardScene | null,
): HistoricalAnchorViewModel {
  if (!scene) {
    return {
      label: anchor.sampleId ? `${anchor.featureId} · ${anchor.sampleId}` : anchor.featureId,
      boardRev: anchor.boardRev,
      stale: false,
      navigable: false,
      target: {
        featureId: anchor.featureId,
        ...(anchor.sampleId !== undefined ? { sampleId: anchor.sampleId } : {}),
      },
    };
  }

  const currentRev = extractSceneBoardRev(scene);
  const feature = scene.rail.features.find(entry => entry.featureId === anchor.featureId);
  if (!feature) {
    return {
      label: anchor.sampleId ? `${anchor.featureId} · ${anchor.sampleId}` : anchor.featureId,
      boardRev: anchor.boardRev,
      stale: true,
      navigable: false,
      target: {
        featureId: anchor.featureId,
        ...(anchor.sampleId !== undefined ? { sampleId: anchor.sampleId } : {}),
      },
    };
  }

  if (!anchor.sampleId) {
    return {
      label: feature.title,
      boardRev: anchor.boardRev,
      stale: currentRev !== anchor.boardRev,
      navigable: true,
      target: { featureId: anchor.featureId },
    };
  }

  const sample = feature.samples.items.find(item => item.id === anchor.sampleId);
  if (!sample) {
    return {
      label: `${feature.title} · ${anchor.sampleId}`,
      boardRev: anchor.boardRev,
      stale: true,
      navigable: true,
      target: { featureId: anchor.featureId },
    };
  }

  return {
    label: `${feature.title} · ${sample.text}`,
    boardRev: anchor.boardRev,
    stale: currentRev !== anchor.boardRev,
    navigable: true,
    target: { featureId: anchor.featureId, sampleId: anchor.sampleId },
  };
}
