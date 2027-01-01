// What the server already knows about the Board: publication, counts, checks and bindings (board-truth-ui).

import type { BoardScene, BoardSyncIntent, CheckHealth, LandRefusalDetails, TestIdentity, WorkItem } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { isCoordinatorChanged } from "./coordinator-confirm.js";
import { formatMergeRefusalPaths, isCoordinatorHandledWorkItem } from "./m8-tasks.js";

// ---- Facts and project-wide lists ----

export type BoardFact = { key: "failed" | "planned" | "untested"; count: number; text: string };

/** The facts under "No decisions pending". Null while anything waits for the person. */
export function buildDecisionSummary(
  scene: BoardScene,
  locale: UiLocale = getUiLocale(),
  workItemsById?: ReadonlyMap<string, WorkItem>,
): { title: string; facts: BoardFact[] } | null {
  const summary = scene.m8?.decisionSummary;
  if (!summary) return null;
  const text = getStrings(locale).boardTruth;
  let failedTasks = summary.failedTasks;
  if (workItemsById && failedTasks > 0) {
    const handledFailedIds = new Set<string>();
    for (const problem of scene.m8?.problems ?? []) {
      if (problem.kind === "failed_task" && problem.task) {
        if (isCoordinatorHandledWorkItem(workItemsById.get(problem.task.workItemId))) {
          handledFailedIds.add(problem.task.workItemId);
        }
      }
    }
    failedTasks = Math.max(0, failedTasks - handledFailedIds.size);
  }
  const facts: BoardFact[] = [
    { key: "failed", count: failedTasks, text: text.failedTasks(failedTasks) },
    { key: "planned", count: summary.planned, text: text.planned(summary.planned) },
    { key: "untested", count: summary.untested, text: text.untested(summary.untested) },
  ];
  return { title: text.noDecisions, facts: facts.filter(fact => fact.count > 0) };
}

export type ProjectProblem = {
  key: string;
  text: string;
  task?: NonNullable<NonNullable<BoardScene["m8"]>["problems"]>[number]["task"];
};

/** Problems no feature can show, so the Problems filter has to list them. */
export function buildProjectProblems(
  scene: BoardScene,
  locale: UiLocale = getUiLocale(),
  workItemsById?: ReadonlyMap<string, WorkItem>,
): ProjectProblem[] {
  const text = getStrings(locale).boardTruth;
  const health = scene.hud.checkHealth;
  const seen = new Set<string>();
  return (scene.m8?.problems ?? []).flatMap((problem): ProjectProblem[] => {
    if (problem.featureIds.length) return [];
    if (
      problem.task &&
      (problem.kind === "failed_task" || problem.kind === "parked_task") &&
      isCoordinatorHandledWorkItem(workItemsById?.get(problem.task.workItemId))
    ) {
      return [];
    }
    const key = `${problem.kind}:${problem.task?.workItemId ?? ""}`;
    if (seen.has(key)) return [];
    seen.add(key);
    // The Board's own report problem has a title that says more than its kind.
    const title = problem.kind === "report_problem" && !problem.task && health?.state === "report_problem"
      ? text.reportProblems[health.kind] : text.problemKinds[problem.kind];
    return [{ key, text: title, ...(problem.task && { task: problem.task }) }];
  });
}

// ---- Check health ----

export type CheckHealthView = {
  state: CheckHealth["state"];
  title: string;
  detail: string | null;
  action: string;
  message: string;
  requestKey: string;
};

export function buildCheckHealthView(scene: BoardScene, locale: UiLocale = getUiLocale()): CheckHealthView | null {
  const health = scene.hud.checkHealth;
  if (!health) return null;
  const text = getStrings(locale).boardTruth;
  const base = { state: health.state };
  if (health.state === "not_set_up") {
    return {
      ...base, title: text.checksNotSetUp, detail: null, action: text.askConfigure,
      message: text.configureMessage, requestKey: "checks:not_set_up",
    };
  }
  const report = health.state === "report_problem";
  const title = report ? text.reportProblems[health.kind] : text.runnerError;
  return {
    ...base, title, detail: health.text, action: text.askFix,
    message: text.fixMessage(title, health.text),
    requestKey: `checks:${health.state}:${health.text}`,
  };
}

// ---- Unbound tests ----

export type UnboundTestsView = {
  tests: readonly TestIdentity[];
  summary: string;
  message: string;
  requestKey: string;
};

const MESSAGE_TEST_LIMIT = 10;
const testKey = (test: TestIdentity) => `${test.file}\n${test.name}`;

/** `featureTitle` is absent for tests no feature can claim. */
export function buildUnboundTestsView(
  tests: readonly TestIdentity[] | undefined,
  featureTitle: string | undefined,
  locale: UiLocale = getUiLocale(),
): UnboundTestsView | null {
  if (!tests?.length) return null;
  const text = getStrings(locale).boardTruth;
  const named = tests.slice(0, MESSAGE_TEST_LIMIT).map(test => `- ${test.file} › ${test.name}`);
  if (tests.length > named.length) named.push(text.moreTests(tests.length - named.length));
  return {
    tests,
    summary: text.unboundCount(tests.length),
    message: `${featureTitle === undefined ? text.bindProjectMessage : text.bindMessage(featureTitle)}\n${named.join("\n")}`,
    requestKey: `bind:${featureTitle ?? ""}:${tests.map(testKey).join("|")}`,
  };
}

export function featureUnboundTests(scene: BoardScene, featureId: string): readonly TestIdentity[] | undefined {
  return scene.rail.features.find(feature => feature.featureId === featureId)?.unboundTests;
}

/** Board-level unbound tests that no feature lists. */
export function projectUnboundTests(scene: BoardScene): TestIdentity[] {
  const claimed = new Set(scene.rail.features.flatMap(feature => (feature.unboundTests ?? []).map(testKey)));
  return (scene.hud.unboundTests ?? []).filter(test => !claimed.has(testKey(test)));
}

// ---- Older binding ----

/** The revision a Ready candidate's frozen binding came from, when the server says it is older. */
export function candidateFrozenBindingRev(
  workItem: WorkItem | undefined,
  candidateSha: string | undefined,
  scene: BoardScene | null | undefined,
): number | undefined {
  if (!workItem || !candidateSha || workItem.candidateSha !== candidateSha) return undefined;
  if (workItem.state !== "ready" && workItem.state !== "landing") return undefined;
  const ready = scene?.m8?.ready.find(entry => entry.workItemId === workItem.id && entry.candidateSha === candidateSha);
  // The Board compares against the current binding, so its silence overrides the Task's recorded value.
  return ready ? ready.frozenBindingRev : workItem.frozenBindingRev;
}

// ---- Keyboard focus ----

/**
 * After a control the person used has gone, puts the focus on the first of `selectors` that is there.
 * Focus that is anywhere else is left alone.
 */
export function focusIfLost(
  root: Pick<ParentNode, "querySelector"> | null,
  selectors: readonly string[],
  doc: { activeElement: unknown; body: unknown } = document,
): void {
  if (!root || (doc.activeElement && doc.activeElement !== doc.body)) return;
  for (const selector of selectors) {
    const target = root.querySelector<HTMLElement>(selector);
    if (target) return target.focus({ preventScroll: true });
  }
}

// ---- Staying readable ----

/** How far left a box that starts at `left` has to move so that its right side stays on the screen. */
export function onScreenShift(left: number, width: number, viewportWidth: number, margin = 8): number {
  const over = left + width - (viewportWidth - margin);
  return over > 0 ? -Math.max(0, Math.min(over, left - margin)) : 0;
}

/**
 * How many lines a branch's subtitle may take before it would run into the next branch's name,
 * given the distance between the two branches' centres. No next branch, no limit.
 */
export function branchSubtitleLines(centreDistancePx: number | undefined): number | undefined {
  if (centreDistancePx === undefined) return undefined;
  // Name half-heights (8px each side) are taken; one line is 12px.
  return Math.max(1, Math.floor((centreDistancePx - 16) / 12));
}

// ---- Publication ----

export type BoardPublication =
  | { state: "pending"; branch: string; pendingRevs?: number; commit: BoardSyncIntent | null }
  | {
      state: "diverged";
      branch: string;
      boardRev: number | null;
      branchRev: number | null;
      /** Short commit ids: they tell the two versions apart when the revisions are equal. */
      boardCommit: string | null;
      branchCommit: string | null;
      keep: BoardSyncIntent | null;
      useBranch: BoardSyncIntent | null;
      reconcileMessage: string;
      reconcileKey: string;
    };

export type BoardShareAction = {
  branch: string;
  commit: BoardSyncIntent | null;
};

export function buildBoardShareAction(scene: BoardScene): BoardShareAction | null {
  const sync = scene.hud.boardSync;
  if (!sync || sync.branchHasBoard !== false || sync.state !== "pending") return null;
  const commit = scene.hud.boardSyncIntents?.find(entry => entry.code === "commit_board") ?? null;
  return { branch: sync.branch, commit };
}

export function buildBoardPublication(scene: BoardScene, locale: UiLocale = getUiLocale()): BoardPublication | null {
  const sync = scene.hud.boardSync;
  if (!sync || sync.state === "in_sync") return null;
  const intent = (code: BoardSyncIntent["code"]) =>
    scene.hud.boardSyncIntents?.find(entry => entry.code === code) ?? null;
  if (sync.state === "pending") {
    if (sync.branchHasBoard === false) return null;
    return {
      state: "pending",
      branch: sync.branch,
      ...(sync.pendingRevs !== undefined && { pendingRevs: sync.pendingRevs }),
      commit: intent("commit_board"),
    };
  }
  const boardRev = sync.refRev ?? null, branchRev = sync.branchRev ?? null;
  const boardCommit = sync.refSha?.slice(0, 7) || null;
  const branchCommit = scene.hud.head.slice(0, 7) || null;
  const text = getStrings(locale).boardTruth;
  const version = (rev: number | null, commit: string | null) =>
    [text.revision(rev), commit && text.commit(commit)].filter(Boolean).join(" · ");
  return {
    state: "diverged",
    branch: sync.branch,
    boardRev,
    branchRev,
    boardCommit,
    branchCommit,
    keep: intent("keep_board"),
    useBranch: intent("use_branch"),
    reconcileMessage: text.reconcileMessage(sync.branch, version(boardRev, boardCommit), version(branchRev, branchCommit)),
    reconcileKey: `reconcile:${sync.branch}:${boardRev}:${branchRev}`,
  };
}

export type BoardSyncActionResult = { status: "ok" } | { status: "refused"; message: string };
/** The person's words for a refused commit or choice. Unknown reasons stay as the server wrote them. */
export function formatBoardSyncRefusal(
  message: string,
  refusal?: Partial<LandRefusalDetails> | null,
  locale: UiLocale = getUiLocale(),
): string {
  const text = getStrings(locale).boardTruth.refusals;
  const paths = formatMergeRefusalPaths(refusal?.paths, refusal?.more, locale);
  if (refusal?.kind === "recovery_needed" && refusal.paths && paths) {
    // The same next steps as the server's own message, which is only in English.
    return text.interrupted(paths, refusal.expectedBranch ? text.interruptedBranch(refusal.expectedBranch)
      : refusal.hasTracked === false ? text.interruptedUntracked
      : text.interruptedRestore(`git restore --staged --worktree ${refusal.paths.join(" ")}`));
  }
  if (paths) return text.paths(paths);
  if (refusal?.kind === "wrong_branch" && refusal.expectedBranch) return text.wrongBranch(refusal.expectedBranch);
  if (refusal?.kind === "git_operation") return text.gitOperation;
  return /^The (?:branch or Board changed|checkout changed branches)\b/.test(message) ? text.changed : message;
}

export type BoardSyncActionState = { busy: boolean; error: string | null };
export const IDLE_BOARD_SYNC: BoardSyncActionState = { busy: false, error: null };

/**
 * Runs one commit or choice at a time. It stays busy until the scene has been read again, so the
 * button cannot send a second request from an outdated Board. A refusal also refreshes the choices.
 */
export function createBoardSyncController(deps: {
  run: (projectId: string, intent: BoardSyncIntent) => Promise<BoardSyncActionResult>;
  refresh: (projectId: string) => Promise<unknown>;
  onChange: (state: BoardSyncActionState) => void;
}) {
  let generation = 0;
  let busy = false;
  return {
    reset() {
      generation += 1;
      busy = false;
      deps.onChange(IDLE_BOARD_SYNC);
    },
    async dispatch(projectId: string, intent: BoardSyncIntent): Promise<void> {
      if (busy || !intent.enabled) return;
      busy = true;
      const own = generation;
      deps.onChange({ busy: true, error: null });
      const result = await deps.run(projectId, intent).catch((error: unknown): BoardSyncActionResult => ({
        status: "refused", message: error instanceof Error ? error.message : String(error),
      }));
      if (own !== generation) return;
      await deps.refresh(projectId).catch(() => {});
      if (own !== generation) return;
      busy = false;
      deps.onChange({ busy: false, error: result.status === "refused" ? result.message : null });
    },
  };
}

// ---- One-click requests to the coordinator ----

export type CoordinatorRequestState =
  | { status: "sending" }
  | { status: "sent"; messageId?: string }
  | {
      status: "failed";
      message: string;
      noCoordinator: boolean;
      /** The request as it was refused because the coordinator's profile changed. */
      changedText?: string;
    };

export type CoordinatorRequestStore = ReturnType<typeof createCoordinatorRequestStore>;

/** Remembers which problems were already sent, so leaving and reopening the Board cannot send them twice. */
export function createCoordinatorRequestStore(send: (projectId: string, text: string) => Promise<string | void>) {
  let entries: ReadonlyMap<string, CoordinatorRequestState> = new Map();
  const listeners = new Set<() => void>();
  const id = (projectId: string, key: string) => `${projectId}\n${key}`;
  const commit = (next: Map<string, CoordinatorRequestState>) => {
    entries = next;
    for (const listener of listeners) listener();
  };
  const set = (entry: string, state: CoordinatorRequestState) => commit(new Map(entries).set(entry, state));
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => entries,
    get: (projectId: string, key: string) => entries.get(id(projectId, key)),
    async request(projectId: string, key: string, text: string): Promise<void> {
      const entry = id(projectId, key);
      const current = entries.get(entry)?.status;
      if (current === "sending" || current === "sent") return;
      set(entry, { status: "sending" });
      try {
        const messageId = await send(projectId, text);
        set(entry, { status: "sent", ...(messageId && { messageId }) });
      } catch (error) {
        set(entry, {
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
          noCoordinator: (error as { code?: unknown } | null)?.code === "coordinator_required",
          ...(isCoordinatorChanged(error) && { changedText: text }),
        });
      }
    },
    /** A coordinator is set now, so "none is set up" is no longer true. */
    clearNoCoordinator(projectId: string) {
      const prefix = id(projectId, "");
      const next = new Map([...entries].filter(([entry, state]) =>
        !(entry.startsWith(prefix) && state.status === "failed" && state.noCoordinator)));
      if (next.size !== entries.size) commit(next);
    },
    /** A problem that went away may be asked about again if it comes back. */
    forget(projectId: string, keyPrefix: string) {
      const prefix = id(projectId, keyPrefix);
      const stale = [...entries.keys()].filter(entry => entry.startsWith(prefix));
      if (!stale.length) return;
      const next = new Map(entries);
      for (const entry of stale) next.delete(entry);
      commit(next);
    },
  };
}
