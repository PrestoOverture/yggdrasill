import { useContext } from "react";
import type { AgentChoice, Project, ProjectCoordinator } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { buildCoordinatorTrouble, coordinatorReason } from "../state/coordinator-trouble.js";
import { describeCoordinatorInactiveState, formatLimitTime } from "../state/m8-coordinator.js";
import type { ViewMode } from "../state/preferences.js";
import { CoordinatorConfirmContext } from "./ConfirmChangedCoordinator.js";

type MiddleHeaderProps = {
  project: Project | null;
  coordinator: ProjectCoordinator | null;
  coordinatorChoice?: AgentChoice | null;
  coordinatorLabel?: string | null;
  coordinatorModelId?: string | null;
  coordinatorProfileName?: string | null;
  mode: ViewMode;
  onChangeMode: (mode: ViewMode) => void;
  onOpenCoordinatorSettings: () => void;
  isDemoMode: boolean;
  disconnected?: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  canToggleRightPanel: boolean;
};

function formatFallbackCoordinatorLabel(
  choice: AgentChoice,
  profileName: string | null | undefined,
): string {
  const baseName = profileName
    ? choice.profileId.startsWith("default:")
      ? profileName.replace(/\s*·\s*default$/i, "").trim() || profileName
      : profileName
    : choice.profileId;
  return choice.model ? `${baseName} · ${choice.model}` : baseName;
}

export function MiddleHeader({
  project,
  coordinator,
  coordinatorChoice,
  coordinatorLabel = null,
  coordinatorModelId = null,
  coordinatorProfileName = null,
  mode,
  onChangeMode,
  onOpenCoordinatorSettings,
  isDemoMode,
  disconnected = false,
  rightPanelOpen,
  onToggleRightPanel,
  canToggleRightPanel,
}: MiddleHeaderProps) {
  // The profile's name as the notice in the conversation gives it.
  const profileName = useContext(CoordinatorConfirmContext)?.profileName || coordinatorProfileName;
  const inactiveCoordinator = disconnected ? null : describeCoordinatorInactiveState(coordinator, undefined, profileName);
  const trouble = !disconnected && coordinator?.status === "error" ? buildCoordinatorTrouble({ coordinator }) : null;
  const errorLabel = STRINGS.coordinatorTrouble.errorStatus;
  const resets = trouble?.quota?.resetsAt && formatLimitTime(trouble.quota.resetsAt, { reset: true });
  const errorReason = trouble?.quota && !trouble.changed
    ? `${STRINGS.coordinator.quotaExhaustedTitle}${resets ? ` · ${STRINGS.coordinator.quotaResetsLabel} ${resets}` : ""}`
    : trouble && coordinatorReason(trouble, profileName);
  const effectiveChoice: AgentChoice | null =
    coordinatorChoice !== undefined
      ? coordinatorChoice
      : coordinator
        ? {
            profileId: coordinator.profileId,
            ...(coordinator.model ? { model: coordinator.model } : {}),
          }
        : null;
  const pillText = effectiveChoice
    ? (coordinatorLabel ?? formatFallbackCoordinatorLabel(effectiveChoice, coordinatorProfileName))
    : STRINGS.coordinator.noCoordinatorBadge;
  const resolvedModelId = coordinatorModelId ?? effectiveChoice?.model ?? null;
  const baseCoordinatorTitle = disconnected
    ? STRINGS.shell.disconnectedCoordinatorTitle
    : inactiveCoordinator
      ? inactiveCoordinator.headerTitle
      : trouble
        ? `${STRINGS.coordinator.statusPrefix}: ${errorLabel}${errorReason ? ` — ${errorReason}` : ""}`
        : coordinator
        ? `${STRINGS.coordinator.statusPrefix}: ${STRINGS.task.timeline.sessionStatus[coordinator.status]}`
        : effectiveChoice
          ? STRINGS.agents.openAgentSettings
          : undefined;
  const pillTitle =
    resolvedModelId && !pillText.includes(resolvedModelId)
      ? baseCoordinatorTitle
        ? `${baseCoordinatorTitle} · ${resolvedModelId}`
        : resolvedModelId
      : baseCoordinatorTitle;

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
            data-coordinator-status={coordinator?.status}
            data-coordinator-model-id={resolvedModelId ?? undefined}
            onClick={onOpenCoordinatorSettings}
            title={pillTitle}
          >
            <span
              className="m8-tone-dot"
              data-tone={
                disconnected
                  ? "muted"
                  : !effectiveChoice
                    ? "neutral"
                    : !coordinator
                      ? "muted"
                      : inactiveCoordinator
                        ? inactiveCoordinator.tone
                        : coordinator.status === "running"
                          ? "active"
                          : coordinator.status === "error"
                            ? "danger"
                            : coordinator.status === "awaiting_approval"
                              ? "warning"
                              : "positive"
              }
              aria-hidden="true"
            />
            <span className="m8-coordinator-pill-text">{pillText}</span>
            {inactiveCoordinator && (
              <span className="m8-coordinator-pill-status" data-coordinator-inactive="true">
                {inactiveCoordinator.headerStatus}
              </span>
            )}
            {trouble && (
              <span className="m8-coordinator-pill-status is-error">{errorLabel}</span>
            )}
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
