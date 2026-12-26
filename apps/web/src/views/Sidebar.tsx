import { useEffect, useState } from "react";
import type { ConversationEntry, Project, WorkItem } from "@ygg/protocol";
import type { StubFileEntry } from "../api/m8-stub.js";
import type { ConnectionStatus } from "../api/socket.js";
import { STRINGS } from "../i18n/strings.js";
import type { SidebarDisplayMode } from "../state/m8-layout.js";
import { getWorkItemStatusMeta, type TaskSidebarGroups } from "../state/m8-tasks.js";
import { isConnectionDisconnected } from "../state/reconnect.js";
import { waitingCount } from "../state/waiting.js";

export type SidebarProps = {
  projects: readonly Project[];
  selectedProjectId: string | null;
  taskGroups: TaskSidebarGroups;
  conversationEntries?: readonly ConversationEntry[];
  /** From `reviewLimitText`: shown for a Task whose review waits for the usage limit. */
  reviewLimit?: string | null;
  selectedTaskId: string | null;
  selectedFilePath: string | null;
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
  onSelectFile: (filePath: string) => void;
  onOpenSettings: () => void;
  connectionStatus: ConnectionStatus;
  isDemoMode: boolean;
  files: readonly StubFileEntry[];
  modalOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
};

function TaskGroupList({
  title,
  items,
  conversationEntries,
  reviewLimit,
  selectedTaskId,
  disconnected,
  onSelectTask,
}: {
  title: string;
  items: readonly WorkItem[];
  conversationEntries?: readonly ConversationEntry[];
  reviewLimit?: string | null;
  selectedTaskId: string | null;
  disconnected: boolean;
  onSelectTask: (taskId: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="m8-sidebar-group">
      <div className="m8-sidebar-group-header">
        <span>{title}</span>
        <span className="m8-sidebar-count">{items.length}</span>
      </div>
      <ul className="m8-sidebar-list">
        {items.map(item => {
          const meta = getWorkItemStatusMeta(item, { disconnected, entries: conversationEntries, reviewLimit });
          const active = item.id === selectedTaskId;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`m8-task-row ${active ? "is-active" : ""}`}
                onClick={() => onSelectTask(item.id)}
                title={`#${item.number} ${item.title} — ${meta.label}`}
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
  taskGroups,
  conversationEntries,
  reviewLimit,
  selectedTaskId,
  selectedFilePath,
  onSelectProject,
  onOpenAddProject,
  addProjectBusy = false,
  addProjectBusyLabel = null,
  addProjectError = null,
  onDismissAddProjectError,
  onSelectTask,
  onSelectFile,
  onOpenSettings,
  onCollapse,
  connectionStatus,
  isDemoMode,
  files,
}: Omit<SidebarProps, "sidebarMode" | "canToggleExpandInPlace" | "onToggleExpandInPlace"> & {
  onCollapse: () => void;
}) {
  const totalTasks =
    taskGroups.needsYou.length +
    taskGroups.working.length +
    taskGroups.ready.length +
    taskGroups.done.length +
    taskGroups.discarded.length;

  const disconnected = isConnectionDisconnected(connectionStatus, isDemoMode);
  const connLabel = isDemoMode
    ? STRINGS.shell.connection.Demo
    : STRINGS.shell.connection[connectionStatus];
  const busyLabel = addProjectBusyLabel ?? STRINGS.addProject.choosingFolder;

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
        <section className="m8-sidebar-section" aria-label={STRINGS.sidebar.projectsHeading}>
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
            <ul className="m8-sidebar-list">
              {projects.map(project => {
                const active = project.id === selectedProjectId;
                const waiting = project.waiting ? waitingCount(project.waiting) : 0;
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      className={`m8-project-row ${active ? "is-active" : ""}`}
                      onClick={() => onSelectProject(project.id)}
                      title={project.path}
                      aria-label={waiting ? `${project.name} · ${STRINGS.waiting.project(waiting)}` : undefined}
                    >
                      <span className="m8-project-name">{project.name}</span>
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

        <section className="m8-sidebar-section" aria-label={STRINGS.sidebar.tasksHeading}>
          <div className="m8-sidebar-section-header">
            <span>{STRINGS.sidebar.tasksHeading}</span>
            <span className="m8-sidebar-count">{totalTasks}</span>
          </div>

          {totalTasks === 0 ? (
            <p className="m8-sidebar-muted">{STRINGS.sidebar.noTasks}</p>
          ) : (
            <div className="m8-sidebar-task-groups">
              <TaskGroupList
                title={STRINGS.sidebar.groups.needs_you}
                items={taskGroups.needsYou}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
              <TaskGroupList
                title={
                  disconnected
                    ? STRINGS.shell.disconnectedWorkingGroup
                    : STRINGS.sidebar.groups.working
                }
                items={taskGroups.working}
                reviewLimit={reviewLimit}
                conversationEntries={conversationEntries}
                selectedTaskId={selectedTaskId}
                disconnected={disconnected}
                onSelectTask={onSelectTask}
              />
              <TaskGroupList
                title={STRINGS.sidebar.groups.ready}
                items={taskGroups.ready}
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
              {taskGroups.discarded.length > 0 && (
                <details
                  className="m8-sidebar-collapsible m8-sidebar-discarded"
                  data-sidebar-group="discarded"
                >
                  <summary className="m8-sidebar-collapsible-summary">
                    <span>{STRINGS.sidebar.groups.discarded}</span>
                    <span className="m8-sidebar-count">{taskGroups.discarded.length}</span>
                  </summary>
                  <ul className="m8-sidebar-list m8-sidebar-done-list">
                    {taskGroups.discarded.map(item => {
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
        </section>

        <section className="m8-sidebar-section" aria-label={STRINGS.sidebar.filesHeading}>
          <details className="m8-sidebar-collapsible">
            <summary className="m8-sidebar-collapsible-summary">
              <span>{STRINGS.sidebar.filesHeading}</span>
              {files.length > 0 && <span className="m8-sidebar-count">{files.length}</span>}
            </summary>
            <div className="m8-sidebar-files-body">
              <p className="m8-sidebar-placeholder-note">
                {files.length > 0 ? STRINGS.sidebar.filesStubHint : STRINGS.sidebar.filesPlaceholder}
              </p>
              {files.length > 0 && (
                <ul className="m8-sidebar-list">
                  {files.map(file => (
                    <li key={file.path}>
                      <button
                        type="button"
                        className={`m8-file-row ${selectedFilePath === file.path ? "is-active" : ""}`}
                        onClick={() => onSelectFile(file.path)}
                        title={file.note}
                      >
                        <code className="m8-file-path">{file.path}</code>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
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
};

export function SidebarView(props: SidebarViewProps) {
  const { drawerOpen, onSetDrawerOpen } = props;
  const disconnected = isConnectionDisconnected(props.connectionStatus, props.isDemoMode);
  const firstAttentionTask =
    props.taskGroups.needsYou[0] ?? props.taskGroups.working[0] ?? props.taskGroups.ready[0] ?? null;

  if (props.sidebarMode === "expanded") {
    return (
      <aside className="m8-sidebar" aria-label={STRINGS.sidebar.sidebarLabel}>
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
      <aside className="m8-sidebar-rail" aria-label={STRINGS.sidebar.railNavLabel}>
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
            if (firstAttentionTask) props.onSelectTask(firstAttentionTask.id);
            else onSetDrawerOpen(true);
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

        <button
          type="button"
          className="m8-rail-btn"
          title={STRINGS.sidebar.filesHeading}
          aria-label={STRINGS.sidebar.filesHeading}
          onClick={() => onSetDrawerOpen(true)}
        >
          📁
        </button>

        {props.projects.some(project => project.waiting && waitingCount(project.waiting) > 0) && (
        <div className="m8-rail-projects">
          {props.projects.map(project => {
            const waiting = project.waiting ? waitingCount(project.waiting) : 0;
            if (waiting === 0) return null;
            const label = `${project.name} · ${STRINGS.waiting.project(waiting)}`;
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
              onSelectFile={filePath => {
                props.onSelectFile(filePath);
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
  const { sidebarMode, modalOpen = false, onDrawerOpenChange } = props;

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

  return <SidebarView {...props} drawerOpen={drawerOpen} onSetDrawerOpen={setDrawerOpen} />;
}
