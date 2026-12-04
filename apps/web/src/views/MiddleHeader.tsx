import type { Project, ProjectCoordinator } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import type { ViewMode } from "../state/preferences.js";

type MiddleHeaderProps = {
  project: Project | null;
  coordinator: ProjectCoordinator | null;
  coordinatorProfileName: string | null;
  mode: ViewMode;
  onChangeMode: (mode: ViewMode) => void;
  onOpenCoordinatorSettings: () => void;
  isDemoMode: boolean;
  disconnected?: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  canToggleRightPanel: boolean;
};

export function MiddleHeader({
  project,
  coordinator,
  coordinatorProfileName,
  mode,
  onChangeMode,
  onOpenCoordinatorSettings,
  isDemoMode,
  disconnected = false,
  rightPanelOpen,
  onToggleRightPanel,
  canToggleRightPanel,
}: MiddleHeaderProps) {
  return (
    <header className="m8-middle-header">
      <div className="m8-middle-header-left">
        <h1 className="m8-project-heading" title={project?.path}>
          {project ? project.name : STRINGS.shell.brand}
        </h1>
        {project && (
          <button
            type="button"
            className="m8-coordinator-pill"
            onClick={onOpenCoordinatorSettings}
            title={
              disconnected
                ? STRINGS.shell.disconnectedCoordinatorTitle
                : coordinator
                  ? `${STRINGS.coordinator.statusPrefix}: ${coordinator.status}`
                  : undefined
            }
          >
            <span
              className="m8-tone-dot"
              data-tone={
                disconnected
                  ? "muted"
                  : !coordinator
                    ? "neutral"
                    : coordinator.status === "running"
                      ? "active"
                      : coordinator.status === "error"
                        ? "danger"
                        : coordinator.status === "awaiting_approval" ||
                            coordinator.status === "interrupted"
                          ? "warning"
                          : "positive"
              }
              aria-hidden="true"
            />
            <span className="m8-coordinator-pill-text">
              {coordinator
                ? `${STRINGS.coordinator.coordinatorPrefix} ${coordinatorProfileName ?? coordinator.profileId}`
                : STRINGS.coordinator.noCoordinatorBadge}
            </span>
          </button>
        )}
        {isDemoMode && <span className="m8-demo-pill">{STRINGS.shell.connection.Demo}</span>}
      </div>

      <div className="m8-middle-header-right">
        <div className="segmented" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "chat"}
            className={`segmented-btn ${mode === "chat" ? "is-active" : ""}`}
            onClick={() => onChangeMode("chat")}
          >
            {STRINGS.shell.modes.conversation}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "board"}
            className={`segmented-btn ${mode === "board" ? "is-active" : ""}`}
            onClick={() => onChangeMode("board")}
          >
            {STRINGS.shell.modes.board}
          </button>
        </div>

        {mode === "chat" && canToggleRightPanel && (
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            onClick={onToggleRightPanel}
          >
            {rightPanelOpen ? STRINGS.shell.closeRightPanel : STRINGS.shell.openTaskPanel}
          </button>
        )}
      </div>
    </header>
  );
}
