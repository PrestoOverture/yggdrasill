import type {
  ConversationEntry,
  M8ServerUpdate,
  ProjectConversation,
  ProjectConversationResponse,
  ProjectSettings,
  ProjectSettingsResponse,
  WorkItem,
  WorkItemListResponse,
} from "@ygg/protocol";

export type M8ProjectState = {
  projectId: string;
  conversation: ProjectConversation | null;
  settings: ProjectSettings | null;
  entries: readonly ConversationEntry[];
  nextBeforeSeq: number | null;
  workItems: readonly WorkItem[];
  conversationSnapshotRev: number;
  conversationMetaRev: number;
  settingsSnapshotRev: number;
  settingsRev: number;
  workItemsSnapshotRev: number;
  entryRevisions: ReadonlyMap<string, number>;
  workItemRevisions: ReadonlyMap<string, number>;
  syncing: {
    conversation: boolean;
    settings: boolean;
    workItems: boolean;
  };
  bufferedFrames: readonly M8ServerUpdate[];
};

export function createInitialM8ProjectState(projectId: string): M8ProjectState {
  return {
    projectId,
    conversation: null,
    settings: null,
    entries: [],
    nextBeforeSeq: null,
    workItems: [],
    conversationSnapshotRev: -1,
    conversationMetaRev: -1,
    settingsSnapshotRev: -1,
    settingsRev: -1,
    workItemsSnapshotRev: -1,
    entryRevisions: new Map(),
    workItemRevisions: new Map(),
    syncing: {
      conversation: false,
      settings: false,
      workItems: false,
    },
    bufferedFrames: [],
  };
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
export function beginM8Sync(state: M8ProjectState): M8ProjectState {
  return {
    ...state,
    syncing: {
      conversation: true,
      settings: true,
      workItems: true,
    },
    bufferedFrames: [],
  };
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
        workItemRevisions: nextRevisions,
      };
    }
  }
}

/**
 * Replaces conversation entries with the newest REST snapshot page and flushes
 * buffered `m8_conversation` / `m8_conversation_entry` frames newer than `response.revision`.
 */
export function applyConversationSnapshot(
  state: M8ProjectState,
  response: ProjectConversationResponse,
): M8ProjectState {
  if (response.conversation.projectId !== state.projectId) {
    return state;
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

  let nextState: M8ProjectState = {
    ...state,
    conversation: response.conversation,
    entries: sortedEntries,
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

  return {
    ...state,
    entries: [...byId.values()].sort((a, b) => a.seq - b.seq),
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
): M8ProjectState {
  if (response.settings.projectId !== state.projectId) {
    return state;
  }
  if (!state.syncing.settings && response.revision < state.settingsRev) {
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
 */
export function applyWorkItemsSnapshot(
  state: M8ProjectState,
  response: WorkItemListResponse,
): M8ProjectState {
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
  };
}

/**
 * Applies a REST-returned WorkItem immediately without overwriting a newer live WS update.
 */
export function applyRestWorkItem(
  state: M8ProjectState,
  workItem: WorkItem,
): M8ProjectState {
  if (workItem.projectId !== state.projectId) return state;
  const liveWsRev = state.workItemRevisions.get(workItem.id);
  const hasNewerWs = liveWsRev !== undefined && liveWsRev > state.workItemsSnapshotRev;
  if (hasNewerWs) {
    return state;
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
