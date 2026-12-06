import {
  applyBoardSceneM8,
  type BoardIntent,
  type BoardM8Decision,
  type BoardM8Intent,
  type BoardM8Markers,
  type BoardM8Ready,
  type BoardM8Upcoming,
  type BoardScene,
  type BoardSceneM8,
  type ConversationMessageEntry,
  type M8ServerUpdate,
  type ResolveApprovalCardResponse,
  type WorkItem,
  type WorkItemCandidateChanged,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import type { LandConfirmationRequired, M8Client } from "../api/m8-client.js";
import type { LandConfirmOptions } from "./m8-checks.js";

export type BoardM8MergeIntent = Extract<BoardM8Intent, { code: "merge_task" }>;
export type BoardM8OpenTaskIntent = Extract<BoardM8Intent, { code: "open_task" }>;
export type BoardM8ConfirmationFlag = BoardM8Ready["requiredConfirmations"][number]["flag"];

export type BoardFeatureMarkersViewModel = {
  needsYou: { count: number; text: string } | null;
  upcoming: { count: number; text: string } | null;
};

export type BoardFeatureLinkViewModel = {
  featureId: string;
  label: string;
  intent: Extract<BoardIntent, { code: "zoom_to_feature" }> | null;
};

export type L0AttentionEntry =
  | {
      kind: "attention";
      item: BoardScene["rail"]["attention"][number];
    }
  | {
      kind: "decision";
      item: Extract<BoardScene["rail"]["attention"][number], { code: "pending_decision" }> | null;
      decision: BoardM8Decision;
      features: readonly BoardFeatureLinkViewModel[];
    };

export type L0ReadyGroupViewModel = {
  title: string;
  items: readonly (BoardM8Ready & { features: readonly BoardFeatureLinkViewModel[] })[];
};

export type L1WaitingDecisionViewModel = BoardM8Decision & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1WaitingReadyViewModel = BoardM8Ready & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1WaitingForYouEntryViewModel =
  | {
      kind: "decision";
      decision: L1WaitingDecisionViewModel;
    }
  | {
      kind: "ready";
      ready: L1WaitingReadyViewModel;
    };

export type L1WaitingForYouViewModel = {
  title: string;
  alsoAffectsTitle: string;
  items: readonly L1WaitingForYouEntryViewModel[];
  decisions: readonly L1WaitingDecisionViewModel[];
  ready: readonly L1WaitingReadyViewModel[];
};

export type L1ComingUpItemViewModel = BoardM8Upcoming & {
  otherFeatures: readonly BoardFeatureLinkViewModel[];
};

export type L1ComingUpViewModel = {
  title: string;
  items: readonly L1ComingUpItemViewModel[];
};

export type BoardSceneM8State = {
  baseScene: BoardScene;
  scene: BoardScene;
  baseKey: string;
  m8Revision: number | null;
};

export type BoardSceneM8RefreshPayload =
  | {
      kind: "m8_section";
      baseKey: string;
      m8: BoardSceneM8;
    }
  | {
      kind: "scene";
      scene: BoardScene;
      baseKey?: string;
      /** True when a refresh endpoint returns a full scene scoped to the current base snapshot. */
      requireMatchingBase?: boolean;
    };

export type BoardM8LandResult =
  | { status: "accepted"; workItem: WorkItem }
  | { status: "confirmation_required"; confirmation: LandConfirmationRequired }
  | { status: "candidate_changed"; error: WorkItemCandidateChanged };

export type BoardM8IntentHandlers = {
  resolveApproval: (
    projectId: string,
    cardId: string,
    optionId: string,
  ) => Promise<ResolveApprovalCardResponse>;
  answerQuestion: (
    projectId: string,
    cardId: string,
    text: string,
  ) => Promise<ConversationMessageEntry>;
  mergeTask: (
    projectId: string,
    workItemId: string,
    candidateSha: string,
    confirm?: LandConfirmOptions,
  ) => Promise<BoardM8LandResult>;
  openTask: (workItemId: string, tab?: "diff") => void;
};

export type DispatchBoardM8IntentResult =
  | { ok: true; kind: "resolved" | "answered" | "merged" | "opened" }
  | {
      ok: false;
      error: string;
      confirmation?: LandConfirmationRequired;
      candidateChanged?: WorkItemCandidateChanged;
    };

/** Map scene markers verbatim without deriving status or counts in the renderer. */
export function buildFeatureMarkersViewModel(
  markers?: BoardM8Markers,
): BoardFeatureMarkersViewModel | undefined {
  if (!markers) return undefined;
  const needsYou = markers.needsYou ?? null;
  const upcoming = markers.upcoming ?? null;
  if (!needsYou && !upcoming) return undefined;
  return { needsYou, upcoming };
}

/** Resolve feature labels and existing zoom_to_feature intents from the compiled scene. */
export function resolveBoardFeatureLinks(
  scene: BoardScene,
  featureIds: readonly string[],
  excludeFeatureId?: string,
): readonly BoardFeatureLinkViewModel[] {
  const railTitles = new Map(scene.rail.features.map(f => [f.featureId, f.title] as const));
  const mapById = new Map(scene.map.features.map(f => [f.featureId, f] as const));
  const seen = new Set<string>();
  const links: BoardFeatureLinkViewModel[] = [];

  for (const featureId of featureIds) {
    if (excludeFeatureId && featureId === excludeFeatureId) continue;
    if (seen.has(featureId)) continue;
    seen.add(featureId);
    const mapFeature = mapById.get(featureId);
    const intent =
      mapFeature?.intents.find(
        (item): item is Extract<BoardIntent, { code: "zoom_to_feature" }> =>
          item.code === "zoom_to_feature",
      ) ?? null;
    links.push({
      featureId,
      label: railTitles.get(featureId) ?? mapFeature?.name ?? featureId,
      intent,
    });
  }

  return links;
}

/**
 * Group L0 attention items so `pending_decision` entries render inline controls
 * and deduplicate multi-feature decisions by `cardId`.
 */
export function buildL0AttentionEntries(scene: BoardScene): readonly L0AttentionEntry[] {
  const decisions = scene.m8?.decisions ?? [];
  const decisionsByCardId = new Map(decisions.map(d => [d.cardId, d] as const));
  const seenCardIds = new Set<string>();
  const entries: L0AttentionEntry[] = [];
  let lastDecisionInsertIdx = 0;

  for (const item of scene.rail.attention) {
    if (item.code !== "pending_decision") {
      entries.push({ kind: "attention", item });
      continue;
    }

    const matchedDecision =
      decisionsByCardId.get(item.cardId) ??
      decisions.find(
        d =>
          !seenCardIds.has(d.cardId) &&
          item.featureIds.some(fid => d.featureIds.includes(fid)),
      );

    if (matchedDecision) {
      if (seenCardIds.has(matchedDecision.cardId)) {
        continue;
      }
      seenCardIds.add(matchedDecision.cardId);
      entries.push({
        kind: "decision",
        item,
        decision: matchedDecision,
        features: resolveBoardFeatureLinks(scene, matchedDecision.featureIds),
      });
      lastDecisionInsertIdx = entries.length;
    } else {
      if (seenCardIds.has(item.cardId)) {
        continue;
      }
      seenCardIds.add(item.cardId);
      entries.push({ kind: "attention", item });
      lastDecisionInsertIdx = entries.length;
    }
  }

  // Append remaining decisions (e.g. unscoped project-wide cards) right after pending decisions.
  const trailingDecisions: L0AttentionEntry[] = [];
  for (const decision of decisions) {
    if (seenCardIds.has(decision.cardId)) continue;
    seenCardIds.add(decision.cardId);
    trailingDecisions.push({
      kind: "decision",
      item: null,
      decision,
      features: resolveBoardFeatureLinks(scene, decision.featureIds),
    });
  }

  if (trailingDecisions.length > 0) {
    entries.splice(lastDecisionInsertIdx, 0, ...trailingDecisions);
  }

  return entries;
}

/** Build the calm L0 "Ready to merge" group separated from attention items. */
export function buildL0ReadyGroup(scene: BoardScene): L0ReadyGroupViewModel | null {
  const ready = scene.m8?.ready ?? [];
  if (ready.length === 0 || !scene.m8) return null;

  const seenWorkItemIds = new Set<string>();
  const items: L0ReadyGroupViewModel["items"][number][] = [];
  for (const entry of ready) {
    if (seenWorkItemIds.has(entry.workItemId)) continue;
    seenWorkItemIds.add(entry.workItemId);
    items.push({
      ...entry,
      features: resolveBoardFeatureLinks(scene, entry.featureIds),
    });
  }
  if (items.length === 0) return null;
  return {
    title: scene.m8.titles.readyToMerge,
    items,
  };
}

/** Resolve L1 "Waiting for you" decision & ready references against `scene.m8`. */
export function buildL1WaitingForYou(
  scene: BoardScene,
  feature: BoardScene["rail"]["features"][number],
): L1WaitingForYouViewModel | null {
  const refs = feature.waitingForYou;
  const m8 = scene.m8;
  if (!m8 || !refs || refs.items.length === 0) return null;

  const decisionsByCardId = new Map(m8.decisions.map(d => [d.cardId, d] as const));
  const readyByWorkItemId = new Map(m8.ready.map(r => [r.workItemId, r] as const));

  const seenDecisions = new Set<string>();
  const seenReady = new Set<string>();
  const items: L1WaitingForYouEntryViewModel[] = [];
  const decisions: L1WaitingDecisionViewModel[] = [];
  const ready: L1WaitingReadyViewModel[] = [];

  for (const ref of refs.items) {
    if (ref.kind === "decision") {
      if (seenDecisions.has(ref.cardId)) continue;
      seenDecisions.add(ref.cardId);
      const decision = decisionsByCardId.get(ref.cardId);
      if (!decision) continue;
      const otherFeatureIds =
        ref.alsoAffects.length > 0 ? ref.alsoAffects : decision.featureIds;
      const vm: L1WaitingDecisionViewModel = {
        ...decision,
        otherFeatures: resolveBoardFeatureLinks(scene, otherFeatureIds, feature.featureId),
      };
      decisions.push(vm);
      items.push({ kind: "decision", decision: vm });
      continue;
    }

    if (seenReady.has(ref.workItemId)) continue;
    seenReady.add(ref.workItemId);
    const readyEntry = readyByWorkItemId.get(ref.workItemId);
    if (!readyEntry) continue;
    const otherFeatureIds =
      ref.alsoAffects.length > 0 ? ref.alsoAffects : readyEntry.featureIds;
    const vm: L1WaitingReadyViewModel = {
      ...readyEntry,
      otherFeatures: resolveBoardFeatureLinks(scene, otherFeatureIds, feature.featureId),
    };
    ready.push(vm);
    items.push({ kind: "ready", ready: vm });
  }

  if (items.length === 0) return null;
  return {
    title: refs.title || m8.titles.waitingForYou,
    alsoAffectsTitle: m8.titles.alsoAffects,
    items,
    decisions,
    ready,
  };
}

/** Resolve L1 "Coming up" work-item references against `scene.m8.upcoming`. */
export function buildL1ComingUp(
  scene: BoardScene,
  feature: BoardScene["rail"]["features"][number],
): L1ComingUpViewModel | null {
  const refs = feature.comingUp;
  const m8 = scene.m8;
  if (!m8 || !refs || refs.items.length === 0) return null;

  const upcomingByWorkItemId = new Map(m8.upcoming.map(u => [u.workItemId, u] as const));
  const seen = new Set<string>();
  const items: L1ComingUpItemViewModel[] = [];

  for (const ref of refs.items) {
    if (seen.has(ref.workItemId)) continue;
    seen.add(ref.workItemId);
    const entry = upcomingByWorkItemId.get(ref.workItemId);
    if (!entry) continue;
    items.push({
      ...entry,
      otherFeatures: resolveBoardFeatureLinks(scene, entry.featureIds, feature.featureId),
    });
  }

  if (items.length === 0) return null;
  return {
    title: refs.title || m8.titles.comingUp,
    items,
  };
}

/** Derive a stable base-scene identity invariant across `scene.m8` refreshes when no server baseKey is passed. */
export function deriveBoardSceneBaseKey(scene: BoardScene, explicitBaseKey?: string): string {
  if (explicitBaseKey) return explicitBaseKey;
  const branchSig = scene.map.branches.map(b => `${b.branchId}:${b.name}`).join(",");
  const featureSig = scene.map.features
    .map(f => `${f.featureId}@${f.branchId}#${f.place}:${f.status.code}`)
    .join(",");
  const c = scene.hud.counts;
  const countSig = `${c.failed}/${c.stale}/${c.untested}/${c.passed}/${c.changed}/${c.active}`;
  return `${scene.version}|${scene.map.trunk}|${branchSig}|${featureSig}|${countSig}`;
}

const SALIENCE_RANK: Record<BoardScene["map"]["trunkNode"]["salience"], number> = {
  urgent: 5,
  active: 4,
  changed: 3,
  needs_you: 2,
  normal: 1,
  quiet: 0,
};

function maxSalience(
  nodes: readonly { salience: BoardScene["map"]["trunkNode"]["salience"] }[],
): BoardScene["map"]["trunkNode"]["salience"] {
  let best: BoardScene["map"]["trunkNode"]["salience"] = "quiet";
  for (const node of nodes) {
    if (SALIENCE_RANK[node.salience] > SALIENCE_RANK[best]) {
      best = node.salience;
    }
  }
  return best;
}

/**
 * Remove an applied `m8` overlay cleanly so subsequent `applyBoardSceneM8` calls
 * re-compile markers, `needs_you` salience, L0/L1 entries, and branches from a clean base.
 */
export function stripBoardSceneM8(scene: BoardScene): BoardScene {
  const stripped = structuredClone(scene);
  delete stripped.m8;

  const hasUrgentActiveChanged = stripped.map.features.some(
    f => f.salience === "urgent" || f.salience === "active" || f.salience === "changed",
  );
  for (const feature of stripped.map.features) {
    delete feature.markers;
    if (feature.salience === "needs_you") {
      const isPassed =
        feature.status.code === "passed_unfalsified" || feature.status.code === "passed_verified";
      feature.salience = hasUrgentActiveChanged && isPassed ? "quiet" : "normal";
    }
  }
  for (const node of stripped.graph.nodes) {
    delete node.markers;
  }

  const featureById = new Map(stripped.map.features.map(f => [f.featureId, f] as const));
  for (const branch of stripped.map.branches) {
    branch.salience = maxSalience(
      stripped.map.features.filter(feature => feature.branchId === branch.branchId),
    );
  }
  stripped.map.trunkNode.salience = maxSalience(stripped.map.features);
  const branchById = new Map(stripped.map.branches.map(b => [b.branchId, b] as const));
  for (const edge of stripped.map.edges) {
    edge.salience =
      edge.kind === "branch_feature"
        ? featureById.get(edge.featureId)!.salience
        : branchById.get(edge.branchId)!.salience;
  }

  stripped.rail.attention = stripped.rail.attention.filter(
    item => item.code !== "pending_decision",
  );
  for (const detail of stripped.rail.features) {
    delete detail.waitingForYou;
    delete detail.comingUp;
  }

  return stripped;
}

export function createBoardSceneM8State(
  scene: BoardScene,
  explicitBaseKey?: string,
  explicitBaseScene?: BoardScene,
): BoardSceneM8State {
  const baseScene = explicitBaseScene ?? (scene.m8 ? stripBoardSceneM8(scene) : scene);
  return {
    baseScene,
    scene,
    baseKey: deriveBoardSceneBaseKey(scene, explicitBaseKey),
    m8Revision: scene.m8?.revision ?? null,
  };
}

/**
 * Apply either a cheap `m8_section` update or a full `scene` reload while
 * dropping responses for a mismatched base or an older `m8.revision`.
 */
export function applyBoardSceneM8Refresh(
  current: BoardSceneM8State | null,
  payload: BoardSceneM8RefreshPayload,
): BoardSceneM8State | null {
  if (payload.kind === "m8_section") {
    if (!current) return null;
    if (payload.baseKey !== current.baseKey) return current;
    if (current.m8Revision !== null && payload.m8.revision <= current.m8Revision) {
      return current;
    }
    const nextScene = applyBoardSceneM8(current.baseScene, payload.m8);
    return {
      baseScene: current.baseScene,
      scene: nextScene,
      baseKey: current.baseKey,
      m8Revision: payload.m8.revision,
    };
  }

  const nextBaseKey = deriveBoardSceneBaseKey(payload.scene, payload.baseKey);
  const nextM8Revision = payload.scene.m8?.revision ?? null;

  if (payload.requireMatchingBase) {
    if (!current) return null;
    if (nextBaseKey !== current.baseKey) return current;
    if (
      current.m8Revision !== null &&
      (nextM8Revision === null || nextM8Revision <= current.m8Revision)
    ) {
      return current;
    }
    return {
      baseScene: payload.scene.m8 ? stripBoardSceneM8(payload.scene) : payload.scene,
      scene: payload.scene,
      baseKey: nextBaseKey,
      m8Revision: nextM8Revision,
    };
  }

  if (
    current &&
    nextBaseKey === current.baseKey &&
    current.m8Revision !== null &&
    nextM8Revision !== null &&
    nextM8Revision < current.m8Revision
  ) {
    return current;
  }

  return {
    baseScene: payload.scene.m8 ? stripBoardSceneM8(payload.scene) : payload.scene,
    scene: payload.scene,
    baseKey: nextBaseKey,
    m8Revision: nextM8Revision,
  };
}

/** True when a WebSocket M8 update affects Board decisions, Ready Tasks, or upcoming work. */
export function shouldRefreshBoardForM8Update(
  message: M8ServerUpdate,
  activeProjectId: string | null,
): boolean {
  if (!activeProjectId) return false;
  switch (message.type) {
    case "m8_ready":
      return true;
    case "m8_conversation":
      return message.conversation.projectId === activeProjectId;
    case "m8_conversation_entry":
      return message.entry.projectId === activeProjectId;
    case "m8_work_item":
      return message.workItem.projectId === activeProjectId;
    case "m8_project_settings":
      return false;
  }
}

export function hasAcceptedAllBoardConfirmations(
  requiredConfirmations: readonly BoardM8Ready["requiredConfirmations"][number][],
  accepted: Partial<Record<BoardM8ConfirmationFlag, boolean>>,
): boolean {
  return requiredConfirmations.every(item => Boolean(accepted[item.flag]));
}

export function extractBoardMergeConfirmOptions(
  intent: BoardM8MergeIntent,
  accepted?: Partial<Record<BoardM8ConfirmationFlag, boolean>>,
): LandConfirmOptions {
  const opts: LandConfirmOptions = {};
  if (intent.params.confirmAcceptanceFailed && (!accepted || accepted.confirmAcceptanceFailed)) {
    opts.confirmAcceptanceFailed = true;
  }
  if (intent.params.confirmChecksUnavailable && (!accepted || accepted.confirmChecksUnavailable)) {
    opts.confirmChecksUnavailable = true;
  }
  if (intent.params.confirmPartialChecks && (!accepted || accepted.confirmPartialChecks)) {
    opts.confirmPartialChecks = true;
  }
  return opts;
}

export function createBoardM8IntentHandlersFromClient(
  client: Pick<M8Client, "resolveApprovalCard" | "answerQuestionCard" | "landWorkItem">,
  callbacks: {
    onOpenTask: (workItemId: string, tab?: "diff") => void;
    onApprovalResolved?: (response: ResolveApprovalCardResponse) => void;
    onQuestionAnswered?: (projectId: string, cardId: string, entry: ConversationMessageEntry) => void;
    onLandAccepted?: (workItem: WorkItem) => void;
  },
): BoardM8IntentHandlers {
  return {
    resolveApproval: (projectId, cardId, optionId) =>
      client.resolveApprovalCard(projectId, cardId, { optionId }).then(res => {
        callbacks.onApprovalResolved?.(res);
        return res;
      }),
    answerQuestion: (projectId, cardId, text) =>
      client.answerQuestionCard(projectId, cardId, { text }).then(entry => {
        callbacks.onQuestionAnswered?.(projectId, cardId, entry);
        return entry;
      }),
    mergeTask: async (projectId, workItemId, candidateSha, confirm) => {
      const result = await client.landWorkItem(projectId, workItemId, {
        candidateSha,
        ...(confirm?.confirmAcceptanceFailed ? { confirmAcceptanceFailed: true } : {}),
        ...(confirm?.confirmChecksUnavailable ? { confirmChecksUnavailable: true } : {}),
        ...(confirm?.confirmPartialChecks ? { confirmPartialChecks: true } : {}),
        ...(confirm?.confirmUnreviewed ? { confirmUnreviewed: true } : {}),
      });
      if (result.status === "accepted") {
        callbacks.onLandAccepted?.(result.workItem);
      }
      return result;
    },
    openTask: (workItemId, tab) => callbacks.onOpenTask(workItemId, tab),
  };
}

export async function dispatchBoardM8Intent(opts: {
  projectId: string;
  intent: BoardM8Intent;
  handlers: BoardM8IntentHandlers;
  answerText?: string;
  acceptedConfirmations?: Partial<Record<BoardM8ConfirmationFlag, boolean>>;
  requiredConfirmations?: readonly BoardM8Ready["requiredConfirmations"][number][];
  extraConfirm?: LandConfirmOptions;
}): Promise<DispatchBoardM8IntentResult> {
  const { projectId, intent, handlers } = opts;
  if (!intent.enabled) {
    return {
      ok: false,
      error: intent.disabledReason ?? STRINGS.board.m8.actionFailedFallback,
    };
  }

  try {
    switch (intent.code) {
      case "resolve_approval": {
        await handlers.resolveApproval(projectId, intent.params.cardId, intent.params.optionId);
        return { ok: true, kind: "resolved" };
      }
      case "answer_question": {
        const trimmed = opts.answerText?.trim() ?? "";
        if (!trimmed) {
          return { ok: false, error: STRINGS.board.m8.emptyAnswerError };
        }
        await handlers.answerQuestion(projectId, intent.params.cardId, trimmed);
        return { ok: true, kind: "answered" };
      }
      case "merge_task": {
        if (
          opts.requiredConfirmations &&
          opts.requiredConfirmations.length > 0 &&
          !hasAcceptedAllBoardConfirmations(
            opts.requiredConfirmations,
            opts.acceptedConfirmations ?? {},
          )
        ) {
          return { ok: false, error: STRINGS.board.m8.acceptConfirmationsHint };
        }
        const confirm: LandConfirmOptions = {
          ...extractBoardMergeConfirmOptions(intent, opts.acceptedConfirmations),
          ...opts.extraConfirm,
        };
        const result = await handlers.mergeTask(
          projectId,
          intent.params.workItemId,
          intent.params.candidateSha,
          confirm,
        );
        if (result.status === "accepted") {
          return { ok: true, kind: "merged" };
        }
        if (result.status === "confirmation_required") {
          return {
            ok: false,
            error: result.confirmation.error,
            confirmation: result.confirmation,
          };
        }
        return {
          ok: false,
          error: result.error.error,
          candidateChanged: result.error,
        };
      }
      case "open_task": {
        handlers.openTask(intent.params.workItemId, intent.params.tab);
        return { ok: true, kind: "opened" };
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : STRINGS.board.m8.actionFailedFallback,
    };
  }
}
