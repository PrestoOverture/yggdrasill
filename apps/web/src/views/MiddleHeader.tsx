import { useContext } from "react";
import type { AgentChoice, Project, ProjectCoordinator } from "@ygg/protocol";
import { getStrings, STRINGS } from "../i18n/strings.js";
import { buildCoordinatorTrouble, coordinatorReason } from "../state/coordinator-trouble.js";
import {
  describeCoordinatorActivity,
  describeCoordinatorInactiveState,
  formatCoordinatorLiveBarText,
  formatLimitTime,
} from "../state/m8-coordinator.js";
import {
  formatProjectDisplayName,
  resolveProjectParentLabels,
} from "../state/project-labels.js";
import type { ViewMode } from "../state/preferences.js";
import { CoordinatorConfirmContext } from "./ConfirmChangedCoordinator.js";
import { useUiLocale } from "./LanguageSwitcher.js";

type MiddleHeaderProps = {
  project: Project | null;
  projects?: readonly Project[];
  projectParentLabel?: string | null;
  coordinator: ProjectCoordinator | null;
  coordinatorChoice?: AgentChoice | null;
  coordinatorPending?: boolean;
  coordinatorLabel?: string | null;
  coordinatorModelId?: string | null;
  coordinatorProfileName?: string | null;
  mode: ViewMode;
  hasUnreadReplies?: boolean;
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
  projects,
  projectParentLabel,
  coordinator,
  coordinatorChoice,
  coordinatorPending = false,
  coordinatorLabel = null,
  coordinatorModelId = null,
  coordinatorProfileName = null,
  mode,
  hasUnreadReplies = false,
  onChangeMode,
  onOpenCoordinatorSettings,
  isDemoMode,
  disconnected = false,
  rightPanelOpen,
  onToggleRightPanel,
  canToggleRightPanel,
}: MiddleHeaderProps) {
  const uiLocale = useUiLocale();
  const parentLabel =
    projectParentLabel !== undefined
      ? projectParentLabel
      : project && projects
        ? (resolveProjectParentLabels(projects).get(project.id) ?? null)
        : null;
  const projectAriaLabel =
    project && parentLabel ? formatProjectDisplayName(project.name, parentLabel) : undefined;
  // The profile's name as the notice in the conversation gives it.
  const profileName = useContext(CoordinatorConfirmContext)?.profileName || coordinatorProfileName;
  const inactiveCoordinator = disconnected ? null : describeCoordinatorInactiveState(coordinator, undefined, profileName);
  const activeCoordinator = describeCoordinatorActivity(coordinator, disconnected, uiLocale);
  const activeCoordinatorDetail =
    !disconnected && activeCoordinator
      ? formatCoordinatorLiveBarText(coordinator, {
          nowMs: Date.now(),
          strings: getStrings(uiLocale),
        })
      : null;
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
        : activeCoordinator
          ? `${STRINGS.coordinator.statusPrefix}: ${activeCoordinatorDetail?.text ?? activeCoordinator.label}`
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
        <h1 className="m8-project-heading" title={project?.path} aria-label={projectAriaLabel}>
          {project ? (
            <>
              <span className="m8-project-heading-name">{project.name}</span>
              {parentLabel && (
                <span className="m8-project-parent" data-project-parent={parentLabel}>
                  {parentLabel}
                </span>
              )}
            </>
          ) : (
            STRINGS.shell.brand
          )}
        </h1>
        {project && (effectiveChoice !== null || !coordinatorPending) && (
          <button
            type="button"
            className="m8-coordinator-pill"
            data-coordinator-status={coordinator?.status}
            data-coordinator-model-id={resolvedModelId ?? undefined}
            onClick={onOpenCoordinatorSettings}
            title={pillTitle}
          >
            <span
              className={`m8-tone-dot ${activeCoordinator?.animated ? "is-animated" : ""}`}
              data-tone={
                disconnected
                  ? "muted"
                  : !effectiveChoice
                    ? "neutral"
                    : !coordinator
                      ? "muted"
                      : inactiveCoordinator
                        ? inactiveCoordinator.tone
                        : activeCoordinator
                          ? activeCoordinator.tone
                          : coordinator.status === "error"
                            ? "danger"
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
            {activeCoordinator && (
              <span
                className="m8-coordinator-pill-status is-active"
                data-coordinator-activity={activeCoordinator.status}
              >
                {activeCoordinator.label}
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
        {mode === "chat" && canToggleRightPanel && (
          <button
            type="button"
            className="btn btn-sm btn-subtle m8-panel-toggle-btn"
            onClick={onToggleRightPanel}
          >
            {rightPanelOpen ? STRINGS.shell.closeRightPanel : STRINGS.shell.openTaskPanel}
          </button>
        )}

        <div className="segmented m8-mode-switch" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "chat"}
            className={`segmented-btn ${mode === "chat" ? "is-active" : ""}`}
            onClick={() => onChangeMode("chat")}
          >
            <span>{STRINGS.shell.modes.conversation}</span>
            {mode === "board" && hasUnreadReplies && (
              <span
                className="m8-unread-dot"
                data-unread-replies="true"
                role="img"
                aria-label={STRINGS.shell.unreadReplies}
                title={STRINGS.shell.unreadReplies}
              />
            )}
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
      </div>
    </header>
  );
}
