import { useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { BoardScene, BoardSyncIntent, ConversationIntent, WorkItem } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import type { ComposerAnchorChip } from "../state/m8-anchors.js";
import type { ConnectionStatus } from "../state/reconnect.js";
import { localizeServerMessage } from "../state/server-messages.js";
import {
  formatMergedTimeDisplay,
  sortMergedTasksNewestFirst,
} from "../state/board-m8.js";
import {
  buildDecisionSummary,
  buildProjectProblems,
  buildUnboundTestsView,
  onScreenShift,
  type BoardFact,
  type BoardPublication,
  type BoardShareAction,
  type BoardSyncActionState,
  type CheckHealthView,
  type CoordinatorRequestStore,
  type UnboundTestsView,
} from "../state/board-truth.js";
import { CLOCK_TICK_FINISHED_MS } from "../state/m8-legibility.js";
import type { BoardM8DispatchFn } from "./BoardM8Cards.js";
import { ConfirmChangedCoordinator, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";
import { WaitingClockContext } from "./WaitingTime.js";

/** What the one-click buttons need. Absent in views that cannot send messages. */
export type CoordinatorAsk = {
  store: CoordinatorRequestStore;
  projectId: string;
  onOpenAgentSettings: () => void;
  /** Messages waiting in the coordinator queue (stopped coordinator or running another turn). */
  waitingIds?: ReadonlySet<string>;
  connectionStatus?: ConnectionStatus;
};

export function FrozenBindingNote({ rev, locale }: { rev: number | undefined; locale?: UiLocale }) {
  if (rev === undefined) return null;
  return (
    <p className="board-truth-note is-warning" data-board-note="frozen-binding">
      {getStrings(locale).boardTruth.frozenBinding(rev)}
    </p>
  );
}

export function CoordinatorAskButton({
  ask, requestKey, message, label, locale, intent, anchors,
}: {
  ask: CoordinatorAsk;
  requestKey: string;
  message: string;
  label: string;
  locale: UiLocale;
  intent?: ConversationIntent;
  anchors?: readonly ComposerAnchorChip[];
}) {
  const text = getStrings(locale).boardTruth;
  useSyncExternalStore(ask.store.subscribe, ask.store.snapshot, ask.store.snapshot);
  const state = ask.store.get(ask.projectId, requestKey);
  const confirmKey = `ask:${requestKey}`;
  const confirm = useCoordinatorConfirm(confirmKey);
  const changedText = state?.status === "failed" ? state.changedText : undefined;
  const changedOptions = state?.status === "failed" ? state.changedOptions : undefined;
  const done = state?.status === "sending" || state?.status === "sent";
  const waiting = state?.status === "sent" && state.messageId !== undefined &&
    ask.waitingIds?.has(state.messageId);
  const requestOptions = {
    ...(intent ? { intent } : {}),
    ...(anchors?.length ? { anchors } : {}),
    ...(ask.connectionStatus ? { connectionStatus: ask.connectionStatus } : {}),
  };
  return (
    <span className="board-ask">
      <button
        type="button"
        className="btn btn-sm btn-subtle"
        data-ask-key={requestKey}
        data-ask-state={waiting ? "waiting" : state?.status ?? "idle"}
        aria-disabled={done || undefined}
        onClick={() => {
          if (confirm?.confirming) return;
          confirm?.clear();
          void ask.store.request(ask.projectId, requestKey, message, requestOptions);
        }}
      >
        {waiting ? text.waitingForCoordinator
          : state?.status === "sent" ? text.sent : state?.status === "sending" ? text.sending : label}
      </button>
      {changedText !== undefined && (
        <ConfirmChangedCoordinator
          requestKey={confirmKey}
          repeat={() =>
            ask.store.request(ask.projectId, requestKey, changedText, {
              ...changedOptions,
              ...(ask.connectionStatus ? { connectionStatus: ask.connectionStatus } : {}),
            })
          }
          focusFallbacks={[`[data-ask-key="${requestKey.replace(/["\\]/g, "\\$&")}"]`]}
          locale={locale}
        />
      )}
      {state?.status === "failed" && changedText === undefined && (
        <span className="board-ask-error" role="alert">
          {state.noCoordinator
            ? text.noCoordinator
            : text.sendFailed(localizeServerMessage(state.message, locale))}
          {state.noCoordinator && (
            <button type="button" className="board-ask-settings" onClick={ask.onOpenAgentSettings}>
              {text.openAgentSettings}
            </button>
          )}
        </span>
      )}
    </span>
  );
}

/** Moves a box that would run off the right of the window back into it. */
function useKeepOnScreen() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!element) return;
    const place = () => {
      element.style.marginLeft = "";
      const { left, width } = element.getBoundingClientRect();
      element.style.marginLeft = `${onScreenShift(left, width, document.documentElement.clientWidth)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [element]);
  return setElement;
}

/** A header button with its details behind a click. Escape or a click elsewhere closes it. */
function HeaderPopover({
  label, className, panelLabel, children, ...data
}: {
  label: ReactNode;
  className: string;
  panelLabel: string;
  children: (close: () => void) => ReactNode;
  "data-board-badge": string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useKeepOnScreen();
  // Closing from inside removes what has the focus, so hand it back to the badge.
  const close = () => {
    if (ref.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    // Capture, so the Board does not also zoom out on the same Escape.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("mousedown", outside);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  return (
    <div className="board-popover-wrap" ref={ref}>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        {...data}
      >
        {label}
      </button>
      {open && (
        <div className="board-popover" ref={panel} role="dialog" aria-label={panelLabel}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

export function BoardPublicationBadge({
  publication, action, onDispatch, ask, locale,
}: {
  publication: BoardPublication;
  action: BoardSyncActionState;
  onDispatch: (intent: BoardSyncIntent) => void;
  ask?: CoordinatorAsk;
  locale: UiLocale;
}) {
  const text = getStrings(locale).boardTruth;
  const refusalBox = useKeepOnScreen();
  const refusal = action.error && (
    <span className="board-sync-error" role="alert" ref={publication.state === "pending" ? refusalBox : undefined}>{text.refused(action.error)}</span>
  );

  if (publication.state === "pending") {
    const { commit, pendingRevs } = publication;
    const hint =
      pendingRevs && pendingRevs > 0
        ? text.pendingCountHint(publication.branch, pendingRevs)
        : text.pendingHint(publication.branch);
    return (
      <div className="board-sync" data-board-sync="pending">
        <button
          type="button"
          className="board-sync-badge"
          data-board-badge="commit"
          title={hint}
          disabled={!commit?.enabled}
          aria-disabled={action.busy || undefined}
          aria-busy={action.busy || undefined}
          onClick={() => commit && onDispatch(commit)}
        >
          <span className="board-sync-dot" aria-hidden="true" />
          <span>{action.busy ? text.committing : text.commitTo(publication.branch)}</span>
          {!action.busy && pendingRevs !== undefined && pendingRevs > 0 && (
            <span className="board-sync-count" data-board-pending-revs={pendingRevs}>
              {pendingRevs}
            </span>
          )}
        </button>
        {refusal}
      </div>
    );
  }

  const choice = (intent: BoardSyncIntent | null, label: string, hint: string) => (
    <button
      type="button"
      className="board-popover-choice"
      data-sync-choice={intent?.code}
      disabled={!intent?.enabled}
      aria-disabled={action.busy || undefined}
      onClick={() => intent && !action.busy && onDispatch(intent)}
    >
      <strong>{label}</strong>
      <span>{hint}</span>
    </button>
  );
  const version = (rev: number | null, commit: string | null) => (
    <>
      {text.revision(rev)}
      {commit && <> · <code>{text.commit(commit)}</code></>}
    </>
  );
  return (
    <div className="board-sync" data-board-sync="diverged">
      <HeaderPopover
        className="board-sync-badge is-warning"
        data-board-badge="diverged"
        panelLabel={text.divergedTitle}
        label={<><span className="board-sync-dot" aria-hidden="true" />{text.divergedBadge}</>}
      >
        {close => (
          <>
            <div className="board-popover-head">
              <strong>{text.divergedTitle}</strong>
              <button type="button" className="btn-icon" aria-label={text.close} onClick={close}>×</button>
            </div>
            <dl className="board-sync-versions">
              <dt>{text.boardVersion}</dt>
              <dd>{version(publication.boardRev, publication.boardCommit)}</dd>
              <dt>{text.branchVersion(publication.branch)}</dt>
              <dd>{version(publication.branchRev, publication.branchCommit)}</dd>
            </dl>
            {choice(publication.keep, text.keepBoard, text.keepBoardHint(publication.branch))}
            {choice(publication.useBranch, text.useBranch, text.useBranchHint(publication.branch))}
            {ask && (
              <CoordinatorAskButton
                ask={ask}
                locale={locale}
                label={text.askReconcile}
                requestKey={publication.reconcileKey}
                message={publication.reconcileMessage}
              />
            )}
            {refusal}
          </>
        )}
      </HeaderPopover>
    </div>
  );
}

export type BoardMenuDraftAction = {
  label: string;
  disabled: boolean;
  busy?: boolean;
  title?: string;
  onTrigger: () => void;
};

export function BoardShareMenu({
  share, draft, action, onDispatch, locale, initialOpen = false,
}: {
  share?: BoardShareAction | null;
  draft?: BoardMenuDraftAction | null;
  action?: BoardSyncActionState;
  onDispatch?: (intent: BoardSyncIntent) => void;
  locale: UiLocale;
  initialOpen?: boolean;
}) {
  const text = getStrings(locale).boardTruth;
  const [open, setOpen] = useState(initialOpen);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useKeepOnScreen();

  const close = () => {
    if (wrapRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("mousedown", outside);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  if (!share && !draft) return null;

  return (
    <div
      className="board-menu-wrap"
      ref={wrapRef}
      data-board-sync={share ? "local" : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-sm btn-subtle board-actions-menu-trigger"
        data-board-menu="trigger"
        aria-label={text.boardMenu}
        title={text.boardMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        ⋯
      </button>
      {open && (
        <div
          className="board-popover board-menu-panel"
          ref={panelRef}
          role="menu"
          data-board-menu="panel"
          aria-label={text.boardMenu}
        >
          {share && (
            <>
              <div className="board-menu-status" data-board-local-only="true">
                <strong>{text.localOnlyTitle}</strong>
                <p className="board-menu-note">{text.localOnlyNote}</p>
              </div>
              <button
                type="button"
                role="menuitem"
                className="board-popover-choice"
                data-board-action="share"
                disabled={!share.commit?.enabled}
                aria-disabled={action?.busy || undefined}
                aria-busy={action?.busy || undefined}
                onClick={() => share.commit && !action?.busy && onDispatch?.(share.commit)}
              >
                <strong>{action?.busy ? text.sharingBoard : text.shareBoard}</strong>
                <span>{text.shareBoardHint(share.branch)}</span>
              </button>
              {action?.error && (
                <span className="board-sync-error" role="alert" data-board-share-error="true">
                  {text.refused(action.error)}
                </span>
              )}
            </>
          )}
          {draft && (
            <button
              type="button"
              role="menuitem"
              className="board-popover-choice"
              data-board-action="draft"
              disabled={draft.disabled}
              aria-busy={draft.busy || undefined}
              title={draft.title}
              onClick={() => {
                if (draft.disabled) return;
                setOpen(false);
                draft.onTrigger();
              }}
            >
              <strong>{draft.label}</strong>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CheckHealthBody({ health, ask, locale }: { health: CheckHealthView; ask?: CoordinatorAsk; locale: UiLocale }) {
  return (
    <>
      {health.detail && <p className="board-truth-detail">{health.detail}</p>}
      {ask && (
        <CoordinatorAskButton
          ask={ask} locale={locale} label={health.action}
          requestKey={health.requestKey} message={health.message}
        />
      )}
    </>
  );
}

export function BoardHealthBadge({ health, ask, locale }: { health: CheckHealthView; ask?: CoordinatorAsk; locale: UiLocale }) {
  return (
    <HeaderPopover
      className="board-sync-badge is-warning"
      data-board-badge="checks"
      panelLabel={health.title}
      label={<><span className="board-sync-dot" aria-hidden="true" />{health.title}</>}
    >
      {close => (
        <>
          <div className="board-popover-head">
            <strong>{health.title}</strong>
            <button type="button" className="btn-icon" aria-label={getStrings(locale).boardTruth.close} onClick={close}>×</button>
          </div>
          <CheckHealthBody health={health} ask={ask} locale={locale} />
        </>
      )}
    </HeaderPopover>
  );
}

export function CheckHealthNotice({ health, ask, locale }: { health: CheckHealthView; ask?: CoordinatorAsk; locale: UiLocale }) {
  return (
    <div className="board-truth-block is-warning" data-board-section="check-health" data-check-state={health.state}>
      <p className="board-truth-title">{health.title}</p>
      <CheckHealthBody health={health} ask={ask} locale={locale} />
    </div>
  );
}

export function UnboundTests({ view, ask, locale }: { view: UnboundTestsView; ask?: CoordinatorAsk; locale: UiLocale }) {
  const text = getStrings(locale).boardTruth;
  const [expanded, setExpanded] = useState(false);
  const several = view.tests.length > 1;
  return (
    <section className="board-truth-block" data-board-section="unbound-tests">
      {several ? (
        <button
          type="button"
          className="board-truth-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span> {view.summary}
        </button>
      ) : (
        <p className="board-truth-title">{view.summary}</p>
      )}
      {view.tests.length > 0 && (!several || expanded) && (
        <ul className="board-truth-tests">
          {view.tests.map((test, index) => (
            <li key={`${test.file}\n${test.name}\n${index}`}>
              <span>{test.name}</span>
              <code>{test.file}</code>
            </li>
          ))}
        </ul>
      )}
      {ask && (
        <CoordinatorAskButton
          ask={ask}
          locale={locale}
          label={text.askBind}
          requestKey={view.requestKey}
          message={view.message}
          intent={view.intent}
          anchors={view.anchors}
        />
      )}
    </section>
  );
}

/** The files behind "Unmapped files", above whatever the rail shows. The scene names only the first ones. */
export function UnmappedFiles({ scene, locale }: { scene: BoardScene; locale: UiLocale }) {
  const text = getStrings(locale).boardFilters;
  const { coverageGap: count, unmappedFiles: files = [] } = scene.hud;
  const more = files.length ? count - files.length : 0;
  return (
    <section className="board-truth-block board-unmapped-files" data-board-section="unmapped-files">
      <p className="board-truth-title" role="status">{text.unmappedTitle(count)}</p>
      {files.length > 0 && (
        <ul className="board-truth-tests">
          {files.map(file => <li key={file}><code>{file}</code></li>)}
        </ul>
      )}
      {more > 0 && <p className="board-truth-note">{text.unmappedMore(more)}</p>}
    </section>
  );
}

export function DecisionSummary({
  scene, lastRunLine, onSelectFact, activeFact, locale, workItemsById, drafting,
}: {
  scene: BoardScene;
  lastRunLine: string;
  onSelectFact: (fact: BoardFact["key"]) => void;
  activeFact: BoardFact["key"] | null;
  locale: UiLocale;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  drafting?: boolean;
}) {
  const summary = buildDecisionSummary(scene, locale, workItemsById, { drafting });
  if (!summary) return null;
  return (
    <div className="board-truth-summary" data-board-section="decision-summary">
      <p className="board-rail-empty-title">{summary.title}</p>
      {summary.facts.length > 0 && (
        <p className="board-truth-facts">
          {summary.facts.map((fact, index) => (
            <span key={fact.key}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <button
                type="button"
                className="board-truth-fact"
                data-board-fact={fact.key}
                aria-pressed={activeFact === fact.key}
                onClick={() => onSelectFact(fact.key)}
              >
                {fact.text}
              </button>
            </span>
          ))}
        </p>
      )}
      <p className="board-rail-empty-meta">{lastRunLine}</p>
    </div>
  );
}

export function MergedTasksLine({
  tasks, onDispatchM8, onChoose, locale, defaultExpanded = false,
}: {
  tasks: NonNullable<NonNullable<BoardScene["m8"]>["mergedTasks"]>;
  onDispatchM8: BoardM8DispatchFn;
  onChoose?: () => void;
  locale: UiLocale;
  defaultExpanded?: boolean;
}) {
  const strings = getStrings(locale);
  const clockNow = useContext(WaitingClockContext);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const hasMergedAt = tasks.some(task => Boolean(task.mergedAt));
  useEffect(() => {
    if (!hasMergedAt) return undefined;
    const timer = setInterval(rerender, CLOCK_TICK_FINISHED_MS);
    return () => clearInterval(timer);
  }, [hasMergedAt]);

  if (!tasks.length) return null;
  const sorted = sortMergedTasksNewestFirst(tasks);
  const nowMs = clockNow();
  const visible = expanded ? sorted : sorted.slice(0, 1);
  const hasEarlier = sorted.length > 1;
  return (
    <section className="board-truth-block board-merged-tasks-block" data-board-section="merged-task-list">
      {hasEarlier ? (
        <button
          type="button"
          className="board-truth-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span> {strings.boardTruth.tasksMerged(sorted.length)}
        </button>
      ) : (
        <p className="board-truth-title">{strings.boardTruth.tasksMerged(sorted.length)}</p>
      )}
      <div className="board-working-list board-merged-task-list">
        {visible.map((task, index) => {
          const mergedTime = formatMergedTimeDisplay(task.mergedAt, nowMs, locale);
          return (
            <button
              key={task.workItemId}
              type="button"
              className="board-pulse-link is-merged"
              data-work-item-id={task.workItemId}
              data-latest-merged={index === 0 ? "true" : undefined}
              disabled={!task.openIntent.enabled}
              title={task.title}
              onClick={() => {
                onChoose?.();
                void onDispatchM8({ intent: task.openIntent });
              }}
            >
              <span className="board-merged-task-row">
                <span className="board-m8-merged-check" aria-hidden="true">✓</span>
                <span className="board-m8-working-title">{task.title}</span>
                <span className="board-merged-task-meta">
                  <span className="board-m8-task-number">{strings.boardEvidence.taskRef(task.number)}</span>
                  {mergedTime && (
                    <time
                      className="board-merged-task-time"
                      dateTime={task.mergedAt}
                      title={mergedTime.exact ?? undefined}
                      data-merged-at={task.mergedAt}
                    >
                      {mergedTime.relative}
                    </time>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ProjectProblems({
  scene, onDispatchM8, locale, workItemsById,
}: {
  scene: BoardScene;
  onDispatchM8: BoardM8DispatchFn;
  locale: UiLocale;
  workItemsById?: ReadonlyMap<string, WorkItem>;
}) {
  const strings = getStrings(locale);
  const problems = buildProjectProblems(scene, locale, workItemsById);
  if (!problems.length) return null;
  return (
    <section className="board-truth-block" data-board-section="project-problems">
      <p className="board-truth-title">{strings.board.m8.titles.projectWide}</p>
      <ul className="board-truth-problems">
        {problems.map(problem => (
          <li key={problem.key}>
            {problem.task ? (
              <button
                type="button"
                className="board-truth-fact"
                onClick={() => void onDispatchM8({ intent: problem.task!.openIntent })}
              >
                {strings.boardEvidence.taskRef(problem.task.number)} · {problem.text} · {problem.task.title}
              </button>
            ) : (
              <span>{problem.text}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export type L0Truth = {
  onOpenMergedTask?: () => void;
  scene: BoardScene;
  health: CheckHealthView | null;
  unbound: ReturnType<typeof buildUnboundTestsView>;
  activeFact: BoardFact["key"] | null;
  showProjectProblems: boolean;
  onSelectFact: (fact: BoardFact["key"]) => void;
  ask?: CoordinatorAsk;
  /** The conversation's notice about a coordinator that isn't running. */
  coordinatorNotice?: ReactNode;
  drafting?: boolean;
};
