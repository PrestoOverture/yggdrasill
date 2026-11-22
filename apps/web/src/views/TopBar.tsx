import type { Project } from "@ygg/protocol";
import type { ConnectionStatus } from "../state/reconnect.js";
import type { ColumnCount, ViewMode } from "../state/preferences.js";

type TopBarProps = {
  projects: readonly Project[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onOpenAddProject: () => void;
  mode: ViewMode;
  onChangeMode: (mode: ViewMode) => void;
  columns: ColumnCount;
  onChangeColumns: (columns: ColumnCount) => void;
  onOpenNewSession: () => void;
  onOpenNewRun: () => void;
  onOpenProfiles: () => void;
  pendingApprovalCount: number;
  inboxOpen: boolean;
  onToggleInbox: () => void;
  connectionStatus: ConnectionStatus;
  hasToken: boolean;
};

const COLUMN_OPTIONS: readonly ColumnCount[] = [1, 2, 3, 4];

export function TopBar({
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenAddProject,
  mode,
  onChangeMode,
  columns,
  onChangeColumns,
  onOpenNewSession,
  onOpenNewRun,
  onOpenProfiles,
  pendingApprovalCount,
  inboxOpen,
  onToggleInbox,
  connectionStatus,
  hasToken,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="brand">Yggdrasill</span>
        <span
          className="conn-pill"
          data-conn={hasToken ? connectionStatus.toLowerCase() : "missing"}
          role="status"
          title={hasToken ? `WebSocket: ${connectionStatus}` : "Missing launch token"}
        >
          <span className="conn-dot" aria-hidden="true" />
          <span>{hasToken ? connectionStatus : "No token"}</span>
        </span>

        <div className="project-picker">
          <label className="sr-only" htmlFor="project-select">Project</label>
          <select
            id="project-select"
            className="select"
            value={selectedProjectId ?? ""}
            onChange={event => onSelectProject(event.target.value)}
            disabled={!hasToken || projects.length === 0}
          >
            {projects.length === 0 ? (
              <option value="">No projects</option>
            ) : (
              projects.map(project => (
                <option key={project.id} value={project.id} title={project.path}>
                  {project.name}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={onOpenAddProject}
            disabled={!hasToken}
            title="Add a Git repository root"
          >
            + Project
          </button>
        </div>

        <div className="segmented" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "chat"}
            className={`segmented-btn ${mode === "chat" ? "is-active" : ""}`}
            onClick={() => onChangeMode("chat")}
          >
            Chat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "board"}
            className={`segmented-btn ${mode === "board" ? "is-active" : ""}`}
            onClick={() => onChangeMode("board")}
          >
            Board
          </button>
        </div>
      </div>

      <div className="topbar-right">
        {mode === "chat" && (
          <div className="col-selector" role="group" aria-label="Grid columns">
            <span className="col-label">Cols</span>
            {COLUMN_OPTIONS.map(count => (
              <button
                key={count}
                type="button"
                className={`col-btn ${columns === count ? "is-active" : ""}`}
                aria-pressed={columns === count}
                onClick={() => onChangeColumns(count)}
                title={`${count} column${count > 1 ? "s" : ""}`}
              >
                {count}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          className="btn btn-subtle"
          onClick={onOpenProfiles}
          disabled={!hasToken}
          title="Manage agent profiles and secrets"
        >
          Profiles
        </button>

        <button
          type="button"
          className="btn btn-subtle"
          onClick={onOpenNewRun}
          disabled={!hasToken || !selectedProjectId}
          title={selectedProjectId ? "Start a new multi-agent run" : "Select or add a project first"}
        >
          New run
        </button>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenNewSession}
          disabled={!hasToken || !selectedProjectId}
          title={selectedProjectId ? "Start a new agent session" : "Select or add a project first"}
        >
          + New session
        </button>

        <button
          type="button"
          className={`btn btn-inbox ${pendingApprovalCount > 0 ? "has-pending" : ""} ${inboxOpen ? "is-open" : ""}`}
          onClick={onToggleInbox}
          aria-expanded={inboxOpen}
          aria-haspopup="dialog"
        >
          <span>Approvals</span>
          <span className="count-badge" data-empty={pendingApprovalCount === 0}>
            {pendingApprovalCount}
          </span>
        </button>
      </div>
    </header>
  );
}
