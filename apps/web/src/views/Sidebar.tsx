import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import type { ConversationEntry, PendingDecisionEntry, Project, WorkItem } from "@ygg/protocol";
import type { ConnectionStatus } from "../api/socket.js";
import { STRINGS } from "../i18n/strings.js";
import type { SidebarDisplayMode } from "../state/m8-layout.js";
import {
  formatSidebarRunningTaskMeta,
  isRunningTaskForActivityDisplay,
} from "../state/m8-legibility.js";
import {
  formatSidebarDecisionSummary,
  getWorkItemStatusMeta,
  type TaskSidebarGroups,
} from "../state/m8-tasks.js";
import { isReadyUnreviewed, isReviewStopped } from "../state/m8-checks.js";
import { isConnectionDisconnected } from "../state/reconnect.js";
import {
  formatProjectDisplayName,
  resolveProjectParentLabels,
} from "../state/project-labels.js";
import type { TaskActivityByWorkItem, TaskActivityValue } from "../state/task-activity.js";
import { waitingCount } from "../state/waiting.js";
import { useLiveClockNowMs, WaitingClockContext } from "./WaitingTime.js";

export type SidebarProps = {
  projects: readonly Project[];
  selectedProjectId: string | null;
  /** Live `needsYou + ready` count for the selected project, keeping the project badge aligned with the shared Needs-you function. */
  selectedProjectWaitingCount?: number;
  taskGroups: TaskSidebarGroups;
  taskActivities?: TaskActivityByWorkItem;
  conversationEntries?: readonly ConversationEntry[];
  /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
  reviewLimit?: string | null;
  /** Optional clock override for deterministic tests; defaults to WaitingClockContext. */
  nowMs?: number;
  selectedTaskId: string | null;
  sidebarMode: SidebarDisplayMode;
  canToggleExpandInPlace: boolean;
  onToggleExpandInPlace: () => void;
  onSelectProject: (projectId: string) => void;
  onOpenAddProject: () => void;
  addProjectBusy?: boolean;
  addProjectBusyLabel?: string | null;
  addProjectError?: string | null;
  onDismissAddProjectError?: () => void;
  onSelectTask: (taskId: string) => void;
  onShowApproval?: (cardId: string) => void;
  onOpenSettings: () => void;
  connectionStatus: ConnectionStatus;
  isDemoMode: boolean;
  modalOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
};

function SidebarRunningTaskRow({
  item,
  allWorkItems,
  taskActivity,
  conversationEntries,
  reviewLimit,
  nowMs: propNowMs,
  active,
  disconnected,
  onSelectTask,
}: {
  item: WorkItem;
  allWorkItems?: readonly WorkItem[];
  taskActivity: TaskActivityValue | string | null;
  conversationEntries?: readonly ConversationEntry[];
  reviewLimit?: string | null;
  nowMs?: number;
  active: boolean;
  disconnected: boolean;
  onSelectTask: (taskId: string) => void;
}) {
  const waitingClock = useContext(WaitingClockContext);
  const effectiveNowMs = useLiveClockNowMs(propNowMs, {
    enabled: !disconnected,
    fallbackNow: waitingClock,
  });
  const meta = getWorkItemStatusMeta(item, {
    disconnected,
    entries: conversationEntries,
    allWorkItems,
    reviewLimit,
  });
  const runningMeta = formatSidebarRunningTaskMeta({
    item,
    allWorkItems,
    taskActivity,
    disconnected,
    reviewLimit,
    nowMs: effectiveNowMs,
  });
  const unreviewedReady = isReadyUnreviewed(item) && !item.pendingMerge;
  const reviewStopped = isReviewStopped(item);
  const rowTitle = runningMeta
    ? `#${item.number} ${item.title} — ${runningMeta.fullText}`
    : `#${item.number} ${item.title} — ${meta.label}`;
  return (
    <li>
      <button
        type="button"
        className={`m8-task-row ${active ? "is-active" : ""}`}
        data-ready-unreviewed={unreviewedReady ? "true" : undefined}
        data-review-stopped={reviewStopped ? "true" : undefined}
        onClick={() => onSelectTask(item.id)}
        title={rowTitle}
      >
        <span className="m8-task-row-top">
          <span className="m8-task-title">{item.title}</span>
          <span className="m8-task-num">#{item.number}</span>
        </span>
        <span
          className="m8-task-row-meta"
          data-sidebar-running-activity={runningMeta ? "true" : undefined}
        >
          <span className="m8-tone-dot" data-tone={meta.tone} aria-hidden="true" />
          {runningMeta ? (
            <>
              <span className="m8-task-row-meta-primary">{runningMeta.primaryText}</span>
              {runningMeta.buildsOnLabel && (
                <span
                  className="m8-task-row-meta-builds-on"
                  data-on-top-of={runningMeta.buildsOnTaskNumber ?? undefined}
                >
                  <span aria-hidden="true"> · </span>
                  {runningMeta.buildsOnLabel}
                </span>
              )}
            </>
          ) : (
            <span>{meta.sublabel ?? meta.label}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function TaskGroupList({
  title,
  count,
  items,
  allWorkItems,
  decisions = [],
  taskActivities,
  nowMs,
  conversationEntries,
  reviewLimit,
  selectedTaskId,
  disconnected,
  onSelectTask,
  onShowApproval,
}: {
  title: string;
  count?: number;
  items: readonly WorkItem[];
  allWorkItems?: readonly WorkItem[];
  decisions?: readonly PendingDecisionEntry[];
  taskActivities?: TaskActivityByWorkItem;
  nowMs?: number;
  conversationEntries?: readonly ConversationEntry[];
  reviewLimit?: string | null;
  selectedTaskId: string | null;
  disconnected: boolean;
  onSelectTask: (taskId: string) => void;
  onShowApproval?: (cardId: string) => void;
}) {
  if (items.length === 0 && decisions.length === 0) return null;
  return (
    <div className="m8-sidebar-group">
      <div className="m8-sidebar-group-header">
        <span>{title}</span>
        <span className="m8-sidebar-count">{count ?? items.length + decisions.length}</span>
      </div>
      <ul className="m8-sidebar-list">
        {decisions.map(entry => {
          const summary = formatSidebarDecisionSummary(entry);
          const origin = STRINGS.legibility.coordinatorOrigin;
          return (
            <li key={`decision-${entry.id}`}>
              <button
                type="button"
                className="m8-task-row m8-sidebar-decision-row"
                data-sidebar-decision={entry.id}
                data-decision-kind={entry.card.kind}
                onClick={() => onShowApproval?.(entry.id)}
                title={`${origin} — ${summary}`}
              >
                <span className="m8-task-row-top">
                  <span className="m8-task-title">{origin}</span>
                </span>
                <span className="m8-task-row-meta">
                  <span className="m8-tone-dot" data-tone="warning" aria-hidden="true" />
                  <span>{summary}</span>
                </span>
              </button>
            </li>
          );
        })}
        {items.map(item => {
          const active = item.id === selectedTaskId;
          if (!disconnected && isRunningTaskForActivityDisplay(item, reviewLimit)) {
            return (
              <SidebarRunningTaskRow
                key={item.id}
                item={item}
                allWorkItems={allWorkItems}
                taskActivity={taskActivities?.get(item.id) ?? null}
                conversationEntries={conversationEntries}
                reviewLimit={reviewLimit}
                nowMs={nowMs}
                active={active}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
            );
          }
          const meta = getWorkItemStatusMeta(item, {
            disconnected,
            entries: conversationEntries,
            allWorkItems,
            reviewLimit,
          });
          const unreviewedReady = isReadyUnreviewed(item) && !item.pendingMerge;
          const reviewStopped = isReviewStopped(item);
          const rowTitle = `#${item.number} ${item.title} — ${meta.label}`;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`m8-task-row ${active ? "is-active" : ""}`}
                data-ready-unreviewed={unreviewedReady ? "true" : undefined}
                data-review-stopped={reviewStopped ? "true" : undefined}
                onClick={() => onSelectTask(item.id)}
                title={rowTitle}
              >
                <span className="m8-task-row-top">
                  <span className="m8-task-title">{item.title}</span>
                  <span className="m8-task-num">#{item.number}</span>
                </span>
                <span className="m8-task-row-meta">
                  <span className="m8-tone-dot" data-tone={meta.tone} aria-hidden="true" />
                  <span>{meta.sublabel ?? meta.label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SidebarContent({
  projects,
  selectedProjectId,
  selectedProjectWaitingCount,
  taskGroups,
  taskActivities,
  conversationEntries,
  reviewLimit,
  nowMs,
  selectedTaskId,
  onSelectProject,
  onOpenAddProject,
  addProjectBusy = false,
  addProjectBusyLabel = null,
  addProjectError = null,
  onDismissAddProjectError,
  onSelectTask,
  onShowApproval,
  onOpenSettings,
  onCollapse,
  activeProjectRef,
  connectionStatus,
  isDemoMode,
}: Omit<SidebarProps, "sidebarMode" | "canToggleExpandInPlace" | "onToggleExpandInPlace"> & {
  onCollapse: () => void;
  activeProjectRef?: RefObject<HTMLButtonElement | null>;
}) {
  const effectiveNowMs = nowMs;
  const disconnected = isConnectionDisconnected(connectionStatus, isDemoMode);

  const allWorkItems = [
    ...taskGroups.needsYou,
    ...taskGroups.working,
    ...taskGroups.upNext,
    ...taskGroups.ready,
    ...taskGroups.done,
    ...taskGroups.closed,
  ];
  const totalTasks = allWorkItems.length;
  const needsYouDecisions = taskGroups.needsYouDecisions ?? [];
  const hasAnySidebarItems = totalTasks > 0 || needsYouDecisions.length > 0;

  const connLabel = isDemoMode
    ? STRINGS.shell.connection.Demo
    : STRINGS.shell.connection[connectionStatus];
  const busyLabel = addProjectBusyLabel ?? STRINGS.addProject.choosingFolder;
  const projectParents = resolveProjectParentLabels(projects);

  return (
    <div className="m8-sidebar-inner">
      <div className="m8-sidebar-top">
        <div className="m8-brand-row">
          <span className="m8-brand">{STRINGS.shell.brand}</span>
          <span
            className="m8-conn-badge"
            data-conn={isDemoMode ? "demo" : connectionStatus.toLowerCase()}
            title={connLabel}
          >
            <span className="m8-conn-dot" aria-hidden="true" />
            <span className="m8-conn-label">{connLabel}</span>
          </span>
        </div>
        <button
          type="button"
          className="btn-icon m8-sidebar-collapse-btn"
          onClick={onCollapse}
          aria-label={STRINGS.sidebar.collapseSidebar}
          title={STRINGS.sidebar.collapseSidebar}
        >
          ◂
        </button>
      </div>

      <div className="m8-sidebar-scroll">
        <section
          className="m8-sidebar-section m8-sidebar-projects"
          aria-label={STRINGS.sidebar.projectsHeading}
        >
          <div className="m8-sidebar-section-header">
            <span>{STRINGS.sidebar.projectsHeading}</span>
            {projects.length > 0 && (
              <button
                type="button"
                className="m8-sidebar-mini-btn"
                onClick={onOpenAddProject}
                disabled={addProjectBusy}
                aria-busy={addProjectBusy || undefined}
                title={addProjectBusy ? busyLabel : STRINGS.sidebar.addProject}
                aria-label={addProjectBusy ? busyLabel : STRINGS.sidebar.addProject}
              >
                +
              </button>
            )}
          </div>
          {projects.length > 0 && addProjectBusy && (
            <p className="m8-sidebar-status" role="status">
              {busyLabel}
            </p>
          )}
          {projects.length === 0 ? (
            <button
              type="button"
              className="btn btn-sm btn-subtle m8-sidebar-empty-btn"
              onClick={onOpenAddProject}
              disabled={addProjectBusy}
              aria-busy={addProjectBusy || undefined}
            >
              {addProjectBusy ? busyLabel : STRINGS.shell.addProjectCta}
            </button>
          ) : (
            <div className="m8-sidebar-section-scroll" data-sidebar-scroll="projects">
              <ul className="m8-sidebar-list">
                {projects.map(project => {
                  const active = project.id === selectedProjectId;
                  const waiting =
                    active && selectedProjectWaitingCount !== undefined
                      ? selectedProjectWaitingCount
                      : project.waiting
                        ? waitingCount(project.waiting)
                        : 0;
                  const parent = projectParents.get(project.id) ?? null;
                  const displayName = formatProjectDisplayName(project.name, parent);
                  const ariaLabel = waiting
                    ? `${displayName} · ${STRINGS.waiting.project(waiting)}`
                    : parent
                      ? displayName
                      : undefined;
                  return (
                    <li key={project.id}>
                      <button
                        ref={active ? activeProjectRef : undefined}
                        type="button"
                        className={`m8-project-row ${active ? "is-active" : ""}`}
                        onClick={() => onSelectProject(project.id)}
                        title={project.path}
                        aria-label={ariaLabel}
                      >
                        <span className="m8-project-label">
                          <span className="m8-project-name">{project.name}</span>
                          {parent && (
                            <span className="m8-project-parent" data-project-parent={parent}>
                              {parent}
                            </span>
                          )}
                        </span>
                        {waiting > 0 && (
                          <span className="m8-project-waiting" data-project-waiting={waiting} title={STRINGS.waiting.project(waiting)}>
                            {waiting}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {addProjectError && (
            <div className="inline-error m8-sidebar-error" role="alert">
              <span>{addProjectError}</span>
              {onDismissAddProjectError && (
                <button
                  type="button"
                  className="btn-icon m8-inline-error-dismiss"
                  onClick={onDismissAddProjectError}
                  aria-label={STRINGS.addProject.dismissError}
                >
                  ×
                </button>
              )}
            </div>
          )}
        </section>

        <section
          className="m8-sidebar-section m8-sidebar-tasks"
          aria-label={STRINGS.sidebar.tasksHeading}
        >
          <div className="m8-sidebar-section-header">
            <span>{STRINGS.sidebar.tasksHeading}</span>
            <span className="m8-sidebar-count">{totalTasks}</span>
          </div>

          <div className="m8-sidebar-section-scroll" data-sidebar-scroll="tasks">
          {!hasAnySidebarItems ? (
            <p className="m8-sidebar-muted">{STRINGS.sidebar.noTasks}</p>
          ) : (
            <div className="m8-sidebar-task-groups">
              <TaskGroupList
                title={STRINGS.sidebar.groups.needs_you}
                count={taskGroups.attentionCount}
                items={taskGroups.needsYou}
                allWorkItems={allWorkItems}
                decisions={needsYouDecisions}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
                onShowApproval={onShowApproval}
              />
              <TaskGroupList
                title={
                  disconnected
                    ? STRINGS.shell.disconnectedWorkingGroup
                    : STRINGS.sidebar.groups.working
                }
                items={taskGroups.working}
                allWorkItems={allWorkItems}
                taskActivities={taskActivities}
                nowMs={effectiveNowMs}
                reviewLimit={reviewLimit}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
              <TaskGroupList
                title={STRINGS.sidebar.groups.up_next}
                items={taskGroups.upNext}
                allWorkItems={allWorkItems}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
              <TaskGroupList
                title={STRINGS.sidebar.groups.ready}
                items={taskGroups.ready}
                allWorkItems={allWorkItems}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
              {taskGroups.done.length > 0 && (
                <details className="m8-sidebar-collapsible" data-sidebar-group="done">
                  <summary className="m8-sidebar-collapsible-summary">
                    <span>{STRINGS.sidebar.groups.done}</span>
                    <span className="m8-sidebar-count">{taskGroups.done.length}</span>
                  </summary>
                  <ul className="m8-sidebar-list m8-sidebar-done-list">
                    {taskGroups.done.map(item => {
                      const meta = getWorkItemStatusMeta(item);
                      const active = item.id === selectedTaskId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`m8-task-row is-done ${active ? "is-active" : ""}`}
                            onClick={() => onSelectTask(item.id)}
                            title={`#${item.number} ${item.title} — ${meta.label}`}
                          >
                            <span className="m8-task-row-top">
                              <span className="m8-task-num">#{item.number}</span>
                              <span className="m8-task-title">{item.title}</span>
                            </span>
                            <span className="m8-task-row-meta">
                              <span className="m8-tone-dot" data-tone={meta.tone} aria-hidden="true" />
                              <span>{meta.label}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
              {taskGroups.closed.length > 0 && (
                <details
                  className="m8-sidebar-collapsible m8-sidebar-discarded"
                  data-sidebar-group="closed"
                >
                  <summary className="m8-sidebar-collapsible-summary">
                    <span>{STRINGS.sidebar.groups.closed}</span>
                    <span className="m8-sidebar-count">{taskGroups.closed.length}</span>
                  </summary>
                  <ul className="m8-sidebar-list m8-sidebar-done-list">
                    {taskGroups.closed.map(item => {
                      const meta = getWorkItemStatusMeta(item);
                      const active = item.id === selectedTaskId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`m8-task-row is-done ${active ? "is-active" : ""}`}
                            onClick={() => onSelectTask(item.id)}
                            title={`#${item.number} ${item.title} — ${meta.label}`}
                          >
                            <span className="m8-task-row-top">
                              <span className="m8-task-num">#{item.number}</span>
                              <span className="m8-task-title">{item.title}</span>
                            </span>
                            <span className="m8-task-row-meta">
                              <span className="m8-tone-dot" data-tone={meta.tone} aria-hidden="true" />
                              <span>{meta.label}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          )}
          </div>
        </section>
      </div>

      <div className="m8-sidebar-footer">
        <button type="button" className="btn btn-sm btn-subtle m8-settings-btn" onClick={onOpenSettings}>
          <span>⚙</span>
          <span>{STRINGS.sidebar.settingsButton}</span>
        </button>
      </div>
    </div>
  );
}

export type SidebarViewProps = SidebarProps & {
  drawerOpen: boolean;
  onSetDrawerOpen: (next: boolean | ((open: boolean) => boolean)) => void;
  activeProjectRef?: RefObject<HTMLButtonElement | null>;
};

export function SidebarView(props: SidebarViewProps) {
  const { drawerOpen, onSetDrawerOpen } = props;
  const disconnected = isConnectionDisconnected(props.connectionStatus, props.isDemoMode);
  const projectParents = resolveProjectParentLabels(props.projects);
  const firstAttentionTask =
    props.taskGroups.needsYou[0] ??
    props.taskGroups.working[0] ??
    props.taskGroups.upNext[0] ??
    props.taskGroups.ready[0] ??
    null;

  if (props.sidebarMode === "expanded") {
    return (
      <aside className="m8-sidebar" aria-label={STRINGS.sidebar.sidebarLabel} inert={props.modalOpen}>
        <SidebarContent
          {...props}
          onCollapse={() => {
            if (props.canToggleExpandInPlace) props.onToggleExpandInPlace();
          }}
        />
      </aside>
    );
  }

  return (
    <>
      <aside className="m8-sidebar-rail" aria-label={STRINGS.sidebar.railNavLabel} inert={props.modalOpen}>
        <button
          type="button"
          className="m8-rail-btn"
          aria-label={STRINGS.sidebar.expandSidebar}
          title={STRINGS.sidebar.expandSidebar}
          aria-expanded={drawerOpen}
          onClick={() => {
            if (props.canToggleExpandInPlace) {
              props.onToggleExpandInPlace();
            } else {
              onSetDrawerOpen(open => !open);
            }
          }}
        >
          ☰
        </button>

        <button
          type="button"
          className="m8-rail-btn"
          title={`${STRINGS.sidebar.groups.needs_you} (${props.taskGroups.attentionCount})`}
          aria-label={STRINGS.sidebar.groups.needs_you}
          onClick={() => {
            const firstDecision = (props.taskGroups.needsYouDecisions ?? [])[0];
            if (props.taskGroups.needsYou[0]) {
              props.onSelectTask(props.taskGroups.needsYou[0].id);
            } else if (firstDecision && props.onShowApproval) {
              props.onShowApproval(firstDecision.id);
            } else if (firstAttentionTask) {
              props.onSelectTask(firstAttentionTask.id);
            } else {
              onSetDrawerOpen(true);
            }
          }}
        >
          <span>!</span>
          {props.taskGroups.attentionCount > 0 && (
            <span className="m8-rail-badge is-warning">{props.taskGroups.attentionCount}</span>
          )}
        </button>

        <button
          type="button"
          className="m8-rail-btn"
          title={
            disconnected
              ? `${STRINGS.shell.disconnectedWorkingGroup} (${props.taskGroups.activeCount})`
              : `${STRINGS.sidebar.groups.working} (${props.taskGroups.activeCount})`
          }
          aria-label={
            disconnected ? STRINGS.shell.disconnectedWorkingGroup : STRINGS.sidebar.groups.working
          }
          onClick={() => {
            const working = props.taskGroups.working[0];
            if (working) props.onSelectTask(working.id);
            else onSetDrawerOpen(true);
          }}
        >
          <span>⚡</span>
          {props.taskGroups.activeCount > 0 && (
            <span className={`m8-rail-badge ${disconnected ? "" : "is-active"}`}>
              {props.taskGroups.activeCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className="m8-rail-btn"
          title={`${STRINGS.sidebar.groups.ready} (${props.taskGroups.readyCount})`}
          aria-label={STRINGS.sidebar.groups.ready}
          onClick={() => {
            const ready = props.taskGroups.ready[0];
            if (ready) props.onSelectTask(ready.id);
            else onSetDrawerOpen(true);
          }}
        >
          <span>✓</span>
          {props.taskGroups.readyCount > 0 && (
            <span className="m8-rail-badge is-positive">{props.taskGroups.readyCount}</span>
          )}
        </button>

        {props.projects.some(project => {
          const waiting =
            project.id === props.selectedProjectId && props.selectedProjectWaitingCount !== undefined
              ? props.selectedProjectWaitingCount
              : project.waiting
                ? waitingCount(project.waiting)
                : 0;
          return waiting > 0;
        }) && (
        <div className="m8-rail-projects">
          {props.projects.map(project => {
            const waiting =
              project.id === props.selectedProjectId && props.selectedProjectWaitingCount !== undefined
                ? props.selectedProjectWaitingCount
                : project.waiting
                  ? waitingCount(project.waiting)
                  : 0;
            if (waiting === 0) return null;
            const parent = projectParents.get(project.id) ?? null;
            const displayName = formatProjectDisplayName(project.name, parent);
            const label = `${displayName} · ${STRINGS.waiting.project(waiting)}`;
            return (
              <button
                key={project.id}
                type="button"
                className={`m8-rail-btn m8-rail-project ${project.id === props.selectedProjectId ? "is-active" : ""}`}
                data-rail-project={project.id}
                title={label}
                aria-label={label}
                onClick={() => props.onSelectProject(project.id)}
              >
                <span aria-hidden="true">{Array.from(project.name).slice(0, 2).join("")}</span>
                <span className="m8-rail-badge is-warning" aria-hidden="true">{waiting}</span>
              </button>
            );
          })}
        </div>
        )}

        <div className="m8-rail-spacer" />

        <button
          type="button"
          className="m8-rail-btn"
          title={STRINGS.sidebar.settingsButton}
          aria-label={STRINGS.sidebar.settingsButton}
          onClick={props.onOpenSettings}
        >
          ⚙
        </button>
      </aside>

      {drawerOpen && (
        <div
          className="m8-sidebar-drawer-backdrop"
          onMouseDown={event => {
            if (event.target === event.currentTarget) onSetDrawerOpen(false);
          }}
        >
          <aside className="m8-sidebar m8-sidebar-drawer" aria-label={STRINGS.sidebar.drawerLabel}>
            <SidebarContent
              {...props}
              onSelectProject={id => {
                props.onSelectProject(id);
                onSetDrawerOpen(false);
              }}
              onSelectTask={taskId => {
                props.onSelectTask(taskId);
                onSetDrawerOpen(false);
              }}
              onShowApproval={cardId => {
                props.onShowApproval?.(cardId);
                onSetDrawerOpen(false);
              }}
              onOpenSettings={() => {
                props.onOpenSettings();
                onSetDrawerOpen(false);
              }}
              onCollapse={() => onSetDrawerOpen(false)}
            />
          </aside>
        </div>
      )}
    </>
  );
}

export function Sidebar(props: SidebarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const activeProjectRef = useRef<HTMLButtonElement | null>(null);
  const { sidebarMode, modalOpen = false, onDrawerOpenChange } = props;

  const hasTasks =
    props.taskGroups.needsYou.length +
      props.taskGroups.working.length +
      props.taskGroups.upNext.length +
      props.taskGroups.ready.length +
      props.taskGroups.done.length +
      props.taskGroups.closed.length +
      (props.taskGroups.needsYouDecisions?.length ?? 0) >
    0;

  useEffect(() => {
    activeProjectRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [props.selectedProjectId, props.projects.length, hasTasks, sidebarMode, drawerOpen]);

  useEffect(() => {
    if (sidebarMode === "expanded" && drawerOpen) {
      setDrawerOpen(false);
    }
  }, [sidebarMode, drawerOpen]);

  useEffect(() => {
    onDrawerOpenChange?.(sidebarMode === "rail" && drawerOpen);
  }, [sidebarMode, drawerOpen, onDrawerOpenChange]);

  useEffect(() => {
    if (!drawerOpen || sidebarMode !== "rail" || modalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      setDrawerOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, sidebarMode, modalOpen]);

  return (
    <SidebarView
      {...props}
      drawerOpen={drawerOpen}
      onSetDrawerOpen={setDrawerOpen}
      activeProjectRef={activeProjectRef}
    />
  );
}
