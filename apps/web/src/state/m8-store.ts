import type {
  AgentEvent,
  ConversationEntry,
  M8ServerUpdate,
  PendingDecisionEntry,
  ProjectConversation,
  ProjectConversationResponse,
  ProjectSettings,
  ProjectSettingsResponse,
  SessionInfo,
  TaskOutcome,
  WorkItem,
  WorkItemDetailResponse,
  WorkItemListResponse,
  StartCoordinatorResponse,
} from "@ygg/protocol";
import { ApiClientError } from "../api/client.js";

export type M8ProjectState = {
  projectId: string;
  conversation: ProjectConversation | null;
  settings: ProjectSettings | null;
  entries: readonly ConversationEntry[];
  pendingDecisions: readonly PendingDecisionEntry[];
  hasServerPendingDecisions: boolean;
  nextBeforeSeq: number | null;
  workItems: readonly WorkItem[];
  taskOutcomes: readonly TaskOutcome[];
  conversationSnapshotRev: number;
  conversationMetaRev: number;
  settingsSnapshotRev: number;
  settingsRev: number;
  workItemsSnapshotRev: number;
  workItemsRev: number;
  entryRevisions: ReadonlyMap<string, number>;
  workItemRevisions: ReadonlyMap<string, number>;
  activeSyncId: number;
  syncing: {
    conversation: boolean;
    settings: boolean;
    workItems: boolean;
  };
  bufferedFrames: readonly M8ServerUpdate[];
};

export type M8SnapshotApplyOptions = {
  syncId?: number;
  onlyWhenNotSyncing?: boolean;
};

export function createInitialM8ProjectState(projectId: string): M8ProjectState {
  return {
    projectId,
    conversation: null,
    settings: null,
    entries: [],
    pendingDecisions: [],
    hasServerPendingDecisions: false,
    nextBeforeSeq: null,
    workItems: [],
    taskOutcomes: [],
    conversationSnapshotRev: -1,
    conversationMetaRev: -1,
    settingsSnapshotRev: -1,
    settingsRev: -1,
    workItemsSnapshotRev: -1,
    workItemsRev: -1,
    entryRevisions: new Map(),
    workItemRevisions: new Map(),
    activeSyncId: 0,
    syncing: {
      conversation: false,
      settings: false,
      workItems: false,
    },
    bufferedFrames: [],
  };
}

/**
 * True before a project's settings have arrived and no coordinator is known yet,
 * so the header never claims "No coordinator" after a reload or project switch.
 */
export function isProjectCoordinatorPending(
  state: Pick<
    M8ProjectState,
    "conversation" | "settings" | "conversationSnapshotRev" | "settingsSnapshotRev"
  > | null | undefined,
): boolean {
  if (!state) return true;
  if (
    state.settings?.agents?.orchestration?.coordinator ||
    state.conversation?.coordinator ||
    state.settings?.coordinatorProfileId
  ) {
    return false;
  }
  return state.settings === null && state.settingsSnapshotRev < 0;
}

function maxRevisionInMap(revisions: ReadonlyMap<string, number>): number {
  let max = -1;
  for (const rev of revisions.values()) {
    if (rev > max) max = rev;
  }
  return max;
}

function getConversationMaxRev(state: M8ProjectState): number {
  return Math.max(
    state.conversationSnapshotRev,
    state.conversationMetaRev,
    maxRevisionInMap(state.entryRevisions),
  );
}

function getSettingsMaxRev(state: M8ProjectState): number {
  return Math.max(state.settingsSnapshotRev, state.settingsRev);
}

function getWorkItemsMaxRev(state: M8ProjectState): number {
  return Math.max(
    state.workItemsSnapshotRev,
    state.workItemsRev,
    maxRevisionInMap(state.workItemRevisions),
  );
}

function upsertEntrySorted(
  entries: readonly ConversationEntry[],
  next: ConversationEntry,
): readonly ConversationEntry[] {
  const byId = new Map<string, ConversationEntry>();
  for (const entry of entries) {
    byId.set(entry.id, entry);
  }
  byId.set(next.id, next);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

function upsertWorkItemSorted(
  items: readonly WorkItem[],
  next: WorkItem,
): readonly WorkItem[] {
  const byId = new Map<string, WorkItem>();
  for (const item of items) {
    byId.set(item.id, item);
  }
  byId.set(next.id, next);
  return [...byId.values()].sort((a, b) => a.number - b.number);
}

function frameProjectId(frame: M8ServerUpdate): string | null {
  switch (frame.type) {
    case "m8_ready":
      return null;
    case "m8_project_settings":
      return frame.settings.projectId;
    case "m8_conversation":
      return frame.conversation.projectId;
    case "m8_conversation_entry":
      return frame.entry.projectId;
    case "m8_work_item":
      return frame.workItem.projectId;
  }
}

/**
 * Starts a fresh REST sync cycle (e.g. on `m8_ready` or project switch) so incoming
 * M8 WebSocket frames are buffered until the corresponding REST snapshot resolves.
 */
export function beginM8Sync(state: M8ProjectState, syncId?: number): M8ProjectState {
  if (syncId !== undefined && syncId < state.activeSyncId) {
    return state;
  }
  const nextSyncId = syncId ?? state.activeSyncId + 1;
  const alreadySyncing =
    state.syncing.conversation || state.syncing.settings || state.syncing.workItems;
  return {
    ...state,
    activeSyncId: nextSyncId,
    syncing: {
      conversation: true,
      settings: true,
      workItems: true,
    },
    bufferedFrames: alreadySyncing ? state.bufferedFrames : [],
  };
}

/**
 * Clears syncing flags after a failed REST sync so live WebSocket frames are never
 * silently trapped in `bufferedFrames`. Buffered frames for resources that already
 * have a loaded snapshot are replayed; frames for unloaded resources are dropped.
 */
export function abortM8Sync(state: M8ProjectState, syncId?: number): M8ProjectState {
  if (syncId !== undefined && syncId !== state.activeSyncId) {
    return state;
  }
  const frames = state.bufferedFrames;
  let nextState: M8ProjectState = {
    ...state,
    syncing: {
      conversation: false,
      settings: false,
      workItems: false,
    },
    bufferedFrames: [],
  };
  for (const frame of frames) {
    if (
      (frame.type === "m8_conversation" || frame.type === "m8_conversation_entry") &&
      nextState.conversationSnapshotRev >= 0
    ) {
      nextState = applyM8Frame(nextState, frame);
    } else if (frame.type === "m8_project_settings" && nextState.settingsSnapshotRev >= 0) {
      nextState = applyM8Frame(nextState, frame);
    } else if (frame.type === "m8_work_item" && nextState.workItemsSnapshotRev >= 0) {
      nextState = applyM8Frame(nextState, frame);
    }
  }
  return nextState;
}

/**
 * Applies or buffers a live M8 WebSocket frame using monotonic per-resource revisions.
 * Multiple frames sharing the same revision (from one transaction) are all applied.
 * Out-of-order older revisions and frames older than the REST snapshot are ignored.
 */
export function applyM8Frame(state: M8ProjectState, frame: M8ServerUpdate): M8ProjectState {
  if (frame.type === "m8_ready") {
    return beginM8Sync(state);
  }

  const targetProjectId = frameProjectId(frame);
  if (targetProjectId !== state.projectId) {
    return state;
  }

  switch (frame.type) {
    case "m8_project_settings": {
      if (state.syncing.settings) {
        return { ...state, bufferedFrames: [...state.bufferedFrames, frame] };
      }
      if (frame.revision <= state.settingsSnapshotRev || frame.revision < state.settingsRev) {
        return state;
      }
      return {
        ...state,
        settings: frame.settings,
        settingsRev: frame.revision,
      };
    }

    case "m8_conversation": {
      if (state.syncing.conversation) {
        return { ...state, bufferedFrames: [...state.bufferedFrames, frame] };
      }
      if (
        frame.revision <= state.conversationSnapshotRev ||
        frame.revision < state.conversationMetaRev
      ) {
        return state;
      }
      return {
        ...state,
        conversation: frame.conversation,
        conversationMetaRev: frame.revision,
      };
    }

    case "m8_conversation_entry": {
      if (state.syncing.conversation) {
        return { ...state, bufferedFrames: [...state.bufferedFrames, frame] };
      }
      if (frame.revision <= state.conversationSnapshotRev) {
        return state;
      }
      const prevRev = state.entryRevisions.get(frame.entry.id) ?? -1;
      if (frame.revision < prevRev) {
        return state;
      }
      const nextRevisions = new Map(state.entryRevisions);
      nextRevisions.set(frame.entry.id, frame.revision);
      return {
        ...state,
        entries: upsertEntrySorted(state.entries, frame.entry),
        pendingDecisions: upsertOrRemovePendingDecision(state.pendingDecisions, frame.entry),
        entryRevisions: nextRevisions,
      };
    }

    case "m8_work_item": {
      if (state.syncing.workItems) {
        return { ...state, bufferedFrames: [...state.bufferedFrames, frame] };
      }
      if (frame.revision <= state.workItemsSnapshotRev) {
        return state;
      }
      const prevRev = state.workItemRevisions.get(frame.workItem.id) ?? -1;
      if (frame.revision < prevRev) {
        return state;
      }
      const nextRevisions = new Map(state.workItemRevisions);
      nextRevisions.set(frame.workItem.id, frame.revision);
      return {
        ...state,
        workItems: upsertWorkItemSorted(state.workItems, frame.workItem),
        workItemsRev: Math.max(state.workItemsRev, frame.revision),
        workItemRevisions: nextRevisions,
      };
    }
  }
}

/** The conversation a start answered with. A newer live frame wins over it. */
export function applyCoordinatorStart(
  state: M8ProjectState,
  response: StartCoordinatorResponse,
): M8ProjectState {
  if (state.syncing.conversation || response.revision < state.conversationMetaRev) return state;
  return { ...state, conversation: response.conversation, conversationMetaRev: response.revision };
}

/**
 * Replaces conversation entries with the newest REST snapshot page and flushes
 * buffered `m8_conversation` / `m8_conversation_entry` frames newer than `response.revision`.
 * Guards against out-of-order older revisions and superseded sync requests.
 */
export function applyConversationSnapshot(
  state: M8ProjectState,
  response: ProjectConversationResponse,
  options?: M8SnapshotApplyOptions,
): M8ProjectState {
  if (response.conversation.projectId !== state.projectId) {
    return state;
  }
  if (options?.syncId !== undefined && options.syncId !== state.activeSyncId) {
    return state;
  }
  if (options?.onlyWhenNotSyncing && state.syncing.conversation) {
    return state;
  }

  const maxConvRev = getConversationMaxRev(state);
  if (response.revision < maxConvRev) {
    if (!state.syncing.conversation) {
      return state;
    }
    const convFrames: M8ServerUpdate[] = [];
    const remainingBuffered: M8ServerUpdate[] = [];
    for (const frame of state.bufferedFrames) {
      if (frame.type === "m8_conversation" || frame.type === "m8_conversation_entry") {
        convFrames.push(frame);
      } else {
        remainingBuffered.push(frame);
      }
    }
    let nextState: M8ProjectState = {
      ...state,
      syncing: {
        ...state.syncing,
        conversation: false,
      },
      bufferedFrames: remainingBuffered,
    };
    for (const frame of convFrames) {
      nextState = applyM8Frame(nextState, frame);
    }
    return nextState;
  }

  const byId = new Map<string, ConversationEntry>();
  const entryRevisions = new Map<string, number>();
  for (const entry of response.entries) {
    byId.set(entry.id, entry);
    entryRevisions.set(entry.id, response.revision);
  }
  const sortedEntries = [...byId.values()].sort((a, b) => a.seq - b.seq);

  const convFrames: M8ServerUpdate[] = [];
  const remainingBuffered: M8ServerUpdate[] = [];
  for (const frame of state.bufferedFrames) {
    if (frame.type === "m8_conversation" || frame.type === "m8_conversation_entry") {
      convFrames.push(frame);
    } else {
      remainingBuffered.push(frame);
    }
  }

  const hasServerPending = response.pendingDecisions !== undefined;
  const initialPending = hasServerPending
    ? [...(response.pendingDecisions ?? [])].sort((a, b) => a.seq - b.seq)
    : derivePendingDecisionsFromEntries(sortedEntries);

  let nextState: M8ProjectState = {
    ...state,
    conversation: response.conversation,
    entries: sortedEntries,
    pendingDecisions: initialPending,
    hasServerPendingDecisions: hasServerPending,
    nextBeforeSeq: response.nextBeforeSeq,
    conversationSnapshotRev: response.revision,
    conversationMetaRev: response.revision,
    entryRevisions,
    syncing: {
      ...state.syncing,
      conversation: false,
    },
    bufferedFrames: remainingBuffered,
  };

  for (const frame of convFrames) {
    nextState = applyM8Frame(nextState, frame);
  }
  return nextState;
}

/**
 * Merges the latest REST conversation page into existing entries without wiping
 * earlier pages loaded via "Load earlier messages" and without rolling back
 * newer live revisions.
 */
export function applyConversationRefresh(
  state: M8ProjectState,
  response: ProjectConversationResponse,
): M8ProjectState {
  if (response.conversation.projectId !== state.projectId) {
    return state;
  }
  if (state.syncing.conversation) {
    return state;
  }
  const maxConvRev = getConversationMaxRev(state);
  if (response.revision < maxConvRev) {
    return state;
  }

  const byId = new Map<string, ConversationEntry>();
  for (const entry of state.entries) {
    byId.set(entry.id, entry);
  }
  const nextRevisions = new Map(state.entryRevisions);

  for (const entry of response.entries) {
    const existingRev = nextRevisions.get(entry.id) ?? -1;
    if (response.revision >= existingRev) {
      byId.set(entry.id, entry);
      nextRevisions.set(entry.id, response.revision);
    }
  }

  const nextBeforeSeq =
    state.conversationSnapshotRev < 0
      ? response.nextBeforeSeq
      : state.nextBeforeSeq === null || response.nextBeforeSeq === null
        ? null
        : Math.min(state.nextBeforeSeq, response.nextBeforeSeq);

  const nextEntries = [...byId.values()].sort((a, b) => a.seq - b.seq);
  const nextPendingState = reconcilePendingDecisionsOnRefresh(
    state.pendingDecisions,
    state.hasServerPendingDecisions,
    response,
    nextEntries,
    nextRevisions,
  );

  return {
    ...state,
    conversation: response.conversation,
    entries: nextEntries,
    pendingDecisions: nextPendingState.pendingDecisions,
    hasServerPendingDecisions: nextPendingState.hasServerPendingDecisions,
    nextBeforeSeq,
    conversationSnapshotRev: Math.max(state.conversationSnapshotRev, response.revision),
    conversationMetaRev: Math.max(state.conversationMetaRev, response.revision),
    entryRevisions: nextRevisions,
  };
}

/**
 * Merges an older paginated REST response into existing entries without overwriting
 * entries that already have newer live WebSocket revisions.
 */
export function applyConversationOlderPage(
  state: M8ProjectState,
  page: ProjectConversationResponse,
): M8ProjectState {
  if (page.conversation.projectId !== state.projectId) {
    return state;
  }

  const byId = new Map<string, ConversationEntry>();
  for (const entry of state.entries) {
    byId.set(entry.id, entry);
  }
  const nextRevisions = new Map(state.entryRevisions);

  for (const entry of page.entries) {
    const existing = byId.get(entry.id);
    const existingRev = nextRevisions.get(entry.id);
    if (!existing || (existingRev !== undefined && page.revision > existingRev)) {
      byId.set(entry.id, entry);
      nextRevisions.set(entry.id, page.revision);
    }
  }

  const nextBeforeSeq =
    page.nextBeforeSeq === null
      ? null
      : state.nextBeforeSeq === null
        ? null
        : Math.min(state.nextBeforeSeq, page.nextBeforeSeq);

  const nextEntries = [...byId.values()].sort((a, b) => a.seq - b.seq);
  const nextPendingDecisions = state.hasServerPendingDecisions
    ? syncPendingDecisionsWithEntries(state.pendingDecisions, nextEntries)
    : derivePendingDecisionsFromEntries(nextEntries);

  return {
    ...state,
    entries: nextEntries,
    pendingDecisions: nextPendingDecisions,
    nextBeforeSeq,
    entryRevisions: nextRevisions,
  };
}

/**
 * Applies the REST project settings snapshot and flushes buffered `m8_project_settings` frames.
 */
export function applySettingsSnapshot(
  state: M8ProjectState,
  response: ProjectSettingsResponse,
  options?: M8SnapshotApplyOptions,
): M8ProjectState {
  if (response.settings.projectId !== state.projectId) {
    return state;
  }
  if (options?.syncId !== undefined && options.syncId !== state.activeSyncId) {
    return state;
  }
  if (options?.onlyWhenNotSyncing && state.syncing.settings) {
    return state;
  }

  const maxSettingsRev = getSettingsMaxRev(state);
  if (response.revision < maxSettingsRev) {
    if (!state.syncing.settings) {
      return state;
    }
    const settingsFrames: M8ServerUpdate[] = [];
    const remainingBuffered: M8ServerUpdate[] = [];
    for (const frame of state.bufferedFrames) {
      if (frame.type === "m8_project_settings") {
        settingsFrames.push(frame);
      } else {
        remainingBuffered.push(frame);
      }
    }
    let nextState: M8ProjectState = {
      ...state,
      syncing: {
        ...state.syncing,
        settings: false,
      },
      bufferedFrames: remainingBuffered,
    };
    for (const frame of settingsFrames) {
      nextState = applyM8Frame(nextState, frame);
    }
    return nextState;
  }

  const settingsFrames: M8ServerUpdate[] = [];
  const remainingBuffered: M8ServerUpdate[] = [];
  for (const frame of state.bufferedFrames) {
    if (frame.type === "m8_project_settings") {
      settingsFrames.push(frame);
    } else {
      remainingBuffered.push(frame);
    }
  }

  let nextState: M8ProjectState = {
    ...state,
    settings: response.settings,
    settingsSnapshotRev: response.revision,
    settingsRev: response.revision,
    syncing: {
      ...state.syncing,
      settings: false,
    },
    bufferedFrames: remainingBuffered,
  };

  for (const frame of settingsFrames) {
    nextState = applyM8Frame(nextState, frame);
  }
  return nextState;
}

/**
 * Applies the REST work items list snapshot and flushes buffered `m8_work_item` frames.
 * Guards against out-of-order older revisions and superseded sync requests.
 */
export function applyWorkItemsSnapshot(
  state: M8ProjectState,
  response: WorkItemListResponse,
  options?: M8SnapshotApplyOptions,
): M8ProjectState {
  if (options?.syncId !== undefined && options.syncId !== state.activeSyncId) {
    return state;
  }
  if (options?.onlyWhenNotSyncing && state.syncing.workItems) {
    return state;
  }

  const maxWorkItemsRev = getWorkItemsMaxRev(state);
  if (response.revision < maxWorkItemsRev) {
    if (!state.syncing.workItems) {
      return state;
    }
    const workItemFrames: M8ServerUpdate[] = [];
    const remainingBuffered: M8ServerUpdate[] = [];
    for (const frame of state.bufferedFrames) {
      if (frame.type === "m8_work_item") {
        workItemFrames.push(frame);
      } else {
        remainingBuffered.push(frame);
      }
    }
    let nextState: M8ProjectState = {
      ...state,
      syncing: {
        ...state.syncing,
        workItems: false,
      },
      bufferedFrames: remainingBuffered,
    };
    for (const frame of workItemFrames) {
      nextState = applyM8Frame(nextState, frame);
    }
    return nextState;
  }

  const workItemFrames: M8ServerUpdate[] = [];
  const remainingBuffered: M8ServerUpdate[] = [];
  for (const frame of state.bufferedFrames) {
    if (frame.type === "m8_work_item") {
      workItemFrames.push(frame);
    } else {
      remainingBuffered.push(frame);
    }
  }

  const byId = new Map<string, WorkItem>();
  const workItemRevisions = new Map<string, number>();
  for (const item of response.workItems) {
    if (item.projectId !== state.projectId) continue;
    byId.set(item.id, item);
    workItemRevisions.set(item.id, response.revision);
  }

  let nextState: M8ProjectState = {
    ...state,
    workItems: [...byId.values()].sort((a, b) => a.number - b.number),
    workItemsSnapshotRev: response.revision,
    workItemsRev: response.revision,
    workItemRevisions,
    syncing: {
      ...state.syncing,
      workItems: false,
    },
    bufferedFrames: remainingBuffered,
  };

  for (const frame of workItemFrames) {
    nextState = applyM8Frame(nextState, frame);
  }
  return nextState;
}

/**
 * Synchronizes a live WebSocket `{ type: "session", session }` status update into
 * `state.conversation.coordinator` when the session matches the active coordinator.
 * Does not advance `conversationMetaRev`, so subsequent `m8_conversation` frames still
 * take precedence while guaranteeing non-running transitions immediately clear `activity`.
 */
export function applyCoordinatorSessionStatus(
  state: M8ProjectState,
  session: Pick<SessionInfo, "id" | "status">,
): M8ProjectState {
  if (state.syncing.conversation) {
    return state;
  }
  const coordinator = state.conversation?.coordinator;
  if (!coordinator || coordinator.sessionId !== session.id) {
    return state;
  }
  const isTurnActiveStatus =
    session.status === "starting" ||
    session.status === "running" ||
    session.status === "awaiting_approval";
  const nextActivity = session.status === "running" ? coordinator.activity : undefined;
  const nextActiveTurnId = isTurnActiveStatus ? coordinator.activeTurnId : undefined;
  if (
    coordinator.status === session.status &&
    coordinator.activity === nextActivity &&
    coordinator.activeTurnId === nextActiveTurnId
  ) {
    return state;
  }
  const nextCoordinator = { ...coordinator, status: session.status };
  if (session.status !== "running") {
    delete nextCoordinator.activity;
  }
  if (!isTurnActiveStatus) {
    delete nextCoordinator.activeTurnId;
  }
  return {
    ...state,
    conversation: {
      ...state.conversation!,
      coordinator: nextCoordinator,
    },
  };
}

/**
 * Applies a REST-returned conversation entry immediately without advancing WS revision tracking,
 * so subsequent WS frames at `revision > conversationSnapshotRev` still apply cleanly.
 */
export function applyRestConversationEntry(
  state: M8ProjectState,
  entry: ConversationEntry,
): M8ProjectState {
  if (entry.projectId !== state.projectId) return state;
  const liveWsRev = state.entryRevisions.get(entry.id);
  const hasNewerWs = liveWsRev !== undefined && liveWsRev > state.conversationSnapshotRev;
  if (hasNewerWs) {
    return state;
  }
  return {
    ...state,
    entries: upsertEntrySorted(state.entries, entry),
    pendingDecisions: upsertOrRemovePendingDecision(state.pendingDecisions, entry),
  };
}

export function isPendingDecisionEntry(entry: ConversationEntry): entry is PendingDecisionEntry {
  return (
    entry.kind === "card" &&
    (entry.card.kind === "approval" || entry.card.kind === "question") &&
    entry.card.resolution === null
  );
}

export function derivePendingDecisionsFromEntries(
  entries: readonly ConversationEntry[],
): readonly PendingDecisionEntry[] {
  return entries.filter(isPendingDecisionEntry).sort((a, b) => a.seq - b.seq);
}

function upsertOrRemovePendingDecision(
  pending: readonly PendingDecisionEntry[],
  entry: ConversationEntry,
): readonly PendingDecisionEntry[] {
  const without = pending.filter(item => item.id !== entry.id);
  if (!isPendingDecisionEntry(entry)) {
    return without.length === pending.length ? pending : without;
  }
  const next = [...without, entry];
  next.sort((a, b) => a.seq - b.seq);
  return next;
}

function syncPendingDecisionsWithEntries(
  prevPending: readonly PendingDecisionEntry[],
  entries: readonly ConversationEntry[],
): readonly PendingDecisionEntry[] {
  const byId = new Map<string, PendingDecisionEntry>();
  for (const item of prevPending) {
    byId.set(item.id, item);
  }
  for (const entry of entries) {
    if (isPendingDecisionEntry(entry)) {
      byId.set(entry.id, entry);
    } else if (entry.kind === "card" && (entry.card.kind === "approval" || entry.card.kind === "question")) {
      byId.delete(entry.id);
    }
  }
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

function reconcilePendingDecisionsOnRefresh(
  prevPending: readonly PendingDecisionEntry[],
  hadServerPending: boolean,
  response: ProjectConversationResponse,
  mergedEntries: readonly ConversationEntry[],
  entryRevisions: ReadonlyMap<string, number>,
): {
  pendingDecisions: readonly PendingDecisionEntry[];
  hasServerPendingDecisions: boolean;
} {
  if (response.pendingDecisions !== undefined) {
    const byId = new Map<string, PendingDecisionEntry>();
    for (const item of response.pendingDecisions) {
      byId.set(item.id, item);
    }
    for (const entry of mergedEntries) {
      const entryRev = entryRevisions.get(entry.id) ?? -1;
      if (entryRev > response.revision) {
        if (isPendingDecisionEntry(entry)) {
          byId.set(entry.id, entry);
        } else if (entry.kind === "card" && (entry.card.kind === "approval" || entry.card.kind === "question")) {
          byId.delete(entry.id);
        }
      }
    }
    return {
      pendingDecisions: [...byId.values()].sort((a, b) => a.seq - b.seq),
      hasServerPendingDecisions: true,
    };
  }
  if (hadServerPending) {
    return {
      pendingDecisions: syncPendingDecisionsWithEntries(prevPending, mergedEntries),
      hasServerPendingDecisions: true,
    };
  }
  return {
    pendingDecisions: derivePendingDecisionsFromEntries(mergedEntries),
    hasServerPendingDecisions: false,
  };
}

/**
 * Applies a REST-returned WorkItem immediately without overwriting a newer live WS update
 * or newer snapshot revision.
 */
export function applyRestWorkItem(
  state: M8ProjectState,
  workItem: WorkItem,
  revision?: number,
): M8ProjectState {
  if (workItem.projectId !== state.projectId) return state;
  const liveWsRev = state.workItemRevisions.get(workItem.id);
  if (revision !== undefined) {
    if (revision < Math.max(state.workItemsSnapshotRev, liveWsRev ?? -1)) {
      return state;
    }
  } else {
    const hasNewerWs = liveWsRev !== undefined && liveWsRev > state.workItemsSnapshotRev;
    if (hasNewerWs) {
      return state;
    }
  }
  return {
    ...state,
    workItems: upsertWorkItemSorted(state.workItems, workItem),
  };
}

/**
 * Returns true if an open Task detail view should be refetched when a given M8 frame arrives.
 */
export function shouldRefetchWorkItemDetail(
  openTaskId: string | null,
  frame: M8ServerUpdate,
): boolean {
  if (!openTaskId) return false;
  switch (frame.type) {
    case "m8_ready":
      return true;
    case "m8_work_item":
      return frame.workItem.id === openTaskId;
    case "m8_conversation_entry": {
      if (frame.entry.kind !== "card") return false;
      const { card } = frame.entry;
      if (card.workItemId === openTaskId) return true;
      if (card.kind === "task_routed" && card.previousWorkItemId === openTaskId) return true;
      return false;
    }
    case "m8_project_settings":
    case "m8_conversation":
      return false;
  }
}

/**
 * Replaces the project's task outcome log snapshot, guarding against superseded sync requests.
 */
export function applyTaskOutcomesSnapshot(
  state: M8ProjectState,
  outcomes: readonly TaskOutcome[],
  options?: Pick<M8SnapshotApplyOptions, "syncId">,
): M8ProjectState {
  if (options?.syncId !== undefined && options.syncId !== state.activeSyncId) {
    return state;
  }
  return {
    ...state,
    taskOutcomes: [...outcomes],
  };
}

/**
 * Returns true if project task outcomes should be refreshed when a given M8 frame arrives.
 */
export function shouldRefetchTaskOutcomes(frame: M8ServerUpdate): boolean {
  switch (frame.type) {
    case "m8_ready":
      return true;
    case "m8_work_item":
      return frame.workItem.state === "landed";
    case "m8_conversation_entry":
      return frame.entry.kind === "card" && frame.entry.card.kind === "task_landed";
    case "m8_project_settings":
    case "m8_conversation":
      return false;
  }
}

/**
 * Orchestrates an incremental project task-outcomes refresh with a monotonic request-id guard
 * and explicit error reporting so transient failures are surfaced and reloadable.
 */
export async function executeTaskOutcomesRefresh(params: {
  projectId: string;
  requestId: number;
  isLatestRequest: (projectId: string, requestId: number) => boolean;
  fetchOutcomes: (projectId: string) => Promise<readonly TaskOutcome[]>;
  updateState: (projectId: string, updater: (prev: M8ProjectState) => M8ProjectState) => void;
  onSuccess?: (projectId: string) => void;
  onError?: (projectId: string, error: string) => void;
}): Promise<boolean> {
  const { projectId, requestId, isLatestRequest, fetchOutcomes, updateState, onSuccess, onError } =
    params;
  try {
    const outcomes = await fetchOutcomes(projectId);
    if (!isLatestRequest(projectId, requestId)) return false;
    updateState(projectId, state => applyTaskOutcomesSnapshot(state, outcomes));
    onSuccess?.(projectId);
    return true;
  } catch (err) {
    if (!isLatestRequest(projectId, requestId)) return false;
    if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
      return false;
    }
    const message = err instanceof Error ? err.message : "Failed to load task outcomes";
    onError?.(projectId, message);
    return false;
  }
}

export type M8ProjectSyncSnapshots = {
  conversation: ProjectConversationResponse;
  settings: ProjectSettingsResponse;
  workItems: WorkItemListResponse;
  taskOutcomes?: readonly TaskOutcome[];
};

/**
 * Orchestrates a full project M8 REST sync with a monotonic request-id guard and
 * failure cleanup so `state.syncing` never freezes and overlapping syncs never race.
 */
export async function executeM8ProjectSync(params: {
  projectId: string;
  syncId: number;
  isCurrentSync: (projectId: string, syncId: number) => boolean;
  fetchSnapshots: (projectId: string) => Promise<M8ProjectSyncSnapshots>;
  updateState: (projectId: string, updater: (prev: M8ProjectState) => M8ProjectState) => void;
  setLoading: (projectId: string, loading: boolean) => void;
  setUnavailable: (projectId: string, unavailable: boolean) => void;
  setError: (projectId: string, error: string | null) => void;
}): Promise<void> {
  const {
    projectId,
    syncId,
    isCurrentSync,
    fetchSnapshots,
    updateState,
    setLoading,
    setUnavailable,
    setError,
  } = params;

  setLoading(projectId, true);
  setError(projectId, null);
  updateState(projectId, state => beginM8Sync(state, syncId));

  try {
    const { conversation, settings, workItems, taskOutcomes } = await fetchSnapshots(projectId);
    if (!isCurrentSync(projectId, syncId)) return;

    setUnavailable(projectId, false);
    updateState(projectId, state => {
      let next = applyConversationSnapshot(state, conversation, { syncId });
      next = applySettingsSnapshot(next, settings, { syncId });
      next = applyWorkItemsSnapshot(next, workItems, { syncId });
      if (taskOutcomes !== undefined) {
        next = applyTaskOutcomesSnapshot(next, taskOutcomes, { syncId });
      }
      return next;
    });
  } catch (err) {
    if (!isCurrentSync(projectId, syncId)) return;
    updateState(projectId, state => abortM8Sync(state, syncId));
    if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
      setUnavailable(projectId, true);
    } else {
      setError(
        projectId,
        err instanceof Error ? err.message : "Failed to load project conversation",
      );
    }
  } finally {
    if (isCurrentSync(projectId, syncId)) {
      setLoading(projectId, false);
    }
  }
}

export function makeTaskDetailKey(projectId: string, taskId: string): string {
  return `${projectId}:${taskId}`;
}

export type TaskDetailState = {
  selectedTaskKey: string | null;
  detailsByTaskKey: ReadonlyMap<string, WorkItemDetailResponse>;
  latestRequestIdByTaskKey: ReadonlyMap<string, number>;
  loading: boolean;
  error: string | null;
};

export function createInitialTaskDetailState(): TaskDetailState {
  return {
    selectedTaskKey: null,
    detailsByTaskKey: new Map(),
    latestRequestIdByTaskKey: new Map(),
    loading: false,
    error: null,
  };
}

export function selectTaskDetail(
  state: TaskDetailState,
  projectId: string | null,
  taskId: string | null,
): TaskDetailState {
  const nextKey = projectId && taskId ? makeTaskDetailKey(projectId, taskId) : null;
  if (nextKey === state.selectedTaskKey) {
    return state;
  }
  return {
    ...state,
    selectedTaskKey: nextKey,
    loading: false,
    error: null,
  };
}

export function beginTaskDetailLoad(
  state: TaskDetailState,
  projectId: string,
  taskId: string,
  requestId: number,
  showLoading: boolean,
): TaskDetailState {
  const key = makeTaskDetailKey(projectId, taskId);
  const prevReqId = state.latestRequestIdByTaskKey.get(key) ?? 0;
  const latestRequestIdByTaskKey = new Map(state.latestRequestIdByTaskKey);
  latestRequestIdByTaskKey.set(key, Math.max(prevReqId, requestId));

  if (state.selectedTaskKey === key && showLoading) {
    return {
      ...state,
      latestRequestIdByTaskKey,
      loading: true,
      error: null,
    };
  }
  return {
    ...state,
    latestRequestIdByTaskKey,
  };
}

export function applyTaskDetailSuccess(
  state: TaskDetailState,
  projectId: string,
  taskId: string,
  requestId: number,
  detail: WorkItemDetailResponse,
): { state: TaskDetailState; acceptedDetail: boolean } {
  if (detail.workItem.projectId !== projectId || detail.workItem.id !== taskId) {
    return { state, acceptedDetail: false };
  }
  const key = makeTaskDetailKey(projectId, taskId);
  const existing = state.detailsByTaskKey.get(key);
  const acceptedDetail = existing === undefined || detail.revision >= existing.revision;
  const latestReqId = state.latestRequestIdByTaskKey.get(key);
  const isLatestRequest = latestReqId === undefined || requestId >= latestReqId;

  let detailsByTaskKey = state.detailsByTaskKey;
  if (acceptedDetail) {
    const nextMap = new Map(state.detailsByTaskKey);
    nextMap.set(key, detail);
    detailsByTaskKey = nextMap;
  }

  const isSelected = state.selectedTaskKey === key;
  return {
    acceptedDetail,
    state: {
      ...state,
      detailsByTaskKey,
      ...(isSelected && isLatestRequest ? { loading: false, error: null } : {}),
    },
  };
}

export function applyTaskDetailError(
  state: TaskDetailState,
  projectId: string,
  taskId: string,
  requestId: number,
  errorMessage: string,
): TaskDetailState {
  const key = makeTaskDetailKey(projectId, taskId);
  const latestReqId = state.latestRequestIdByTaskKey.get(key);
  const isLatestRequest = latestReqId === undefined || requestId >= latestReqId;
  if (state.selectedTaskKey !== key || !isLatestRequest) {
    return state;
  }
  return {
    ...state,
    loading: false,
    error: errorMessage,
  };
}

/**
 * Orchestrates loading a Task's detail + optional worker session events with
 * monotonic revision, request-id, and selected-task guards.
 */
export async function executeTaskDetailLoad(params: {
  projectId: string;
  taskId: string;
  requestId: number;
  showLoading: boolean;
  isLatestRequest: (key: string, requestId: number) => boolean;
  getAcceptedRevision?: (key: string) => number;
  recordAcceptedRevision?: (key: string, revision: number) => void;
  fetchDetail: (projectId: string, taskId: string) => Promise<WorkItemDetailResponse>;
  fetchSessionEvents?: (sessionId: string) => Promise<readonly AgentEvent[]>;
  updateDetailState: (updater: (prev: TaskDetailState) => TaskDetailState) => void;
  onWorkItem: (projectId: string, workItem: WorkItem, revision: number) => void;
  onSessionEvents?: (sessionId: string, events: readonly AgentEvent[]) => void;
}): Promise<void> {
  const {
    projectId,
    taskId,
    requestId,
    showLoading,
    isLatestRequest,
    getAcceptedRevision,
    recordAcceptedRevision,
    fetchDetail,
    fetchSessionEvents,
    updateDetailState,
    onWorkItem,
    onSessionEvents,
  } = params;
  const key = makeTaskDetailKey(projectId, taskId);

  updateDetailState(prev => beginTaskDetailLoad(prev, projectId, taskId, requestId, showLoading));

  try {
    const detail = await fetchDetail(projectId, taskId);
    updateDetailState(
      prev => applyTaskDetailSuccess(prev, projectId, taskId, requestId, detail).state,
    );

    const prevRev = getAcceptedRevision ? getAcceptedRevision(key) : -1;
    if (detail.revision < prevRev) {
      return;
    }
    recordAcceptedRevision?.(key, detail.revision);

    onWorkItem(projectId, detail.workItem, detail.revision);

    if (detail.workItem.sessionId && fetchSessionEvents && onSessionEvents) {
      try {
        const events = await fetchSessionEvents(detail.workItem.sessionId);
        if (isLatestRequest(key, requestId)) {
          onSessionEvents(detail.workItem.sessionId, events);
        }
      } catch {
        // Optional legacy session event replay; Task still renders durable messages and cards.
      }
    }
  } catch (err) {
    const message =
      err instanceof ApiClientError && (err.status === 404 || err.status === 501)
        ? "Task detail endpoint not available on server yet."
        : err instanceof Error
          ? err.message
          : "Failed to load task details";
    updateDetailState(prev => applyTaskDetailError(prev, projectId, taskId, requestId, message));
  }
}
