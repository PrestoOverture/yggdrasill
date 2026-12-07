import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  AgentEvent,
  BrowserSession,
  CreateProfileRequest,
  PairingLinkResponse,
  Profile,
  Project,
  ProjectConversation,
  ProjectSettings,
  ProviderChangeConfirmationRequired,
  PublicProfile,
  Run,
  UpdateProfileRequest,
  UpdateProjectSettingsRequest,
  WorkItem,
  WorkerAutonomy,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  executeCreatePairingLink,
  executeRevokeBrowserSession,
  executeSignOutBrowser,
} from "../state/browser-auth.js";
import {
  deriveCoordinatorProfileChoices,
  describeCoordinatorInactiveState,
  resolveCoordinatorSuccessNotice,
  type CoordinatorAgentInfo,
  type SelectCoordinatorOutcome,
} from "../state/m8-coordinator.js";
import {
  applyProjectSettingsSaveResult,
  executeProjectSettingsSave,
  createAcceptanceSettingsDraft,
  resolveAutoFalsify,
  resolveWorkerAutonomy,
} from "../state/m8-settings.js";
import type { SessionViewModel } from "../state/viewModels.js";
import { AcceptanceSettingsFields } from "./AcceptanceSettingsFields.js";
import { BrowserSessionsView } from "./BrowserSessionsView.js";
import { HistoryView } from "./HistoryView.js";
import { ProfilesManager } from "./ProfilesManager.js";

export type SettingsTab = "coordinator" | "project" | "profiles" | "browsers" | "history";

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below.
    }
  }
  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}

type ProjectSettingsDialogProps = {
  initialTab?: SettingsTab;
  project: Project | null;
  settings: ProjectSettings | null;
  conversation: ProjectConversation | null;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly CoordinatorAgentInfo[];
  catalogLoading: boolean;
  profilesUnavailable: boolean;
  agentsUnavailable: boolean;
  catalogError: string | null;
  legacySessions: readonly SessionViewModel[];
  legacyRuns: readonly Run[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  workItems?: readonly WorkItem[];
  pendingProviderChange: ProviderChangeConfirmationRequired | null;
  currentBrowserSessionId?: string | null;
  initialBrowserSessions?: readonly BrowserSession[];
  onListBrowserSessions?: () => Promise<BrowserSession[]>;
  onRevokeBrowserSession?: (sessionId: string) => Promise<void>;
  onSignOutBrowser?: () => Promise<void>;
  onCreatePairingLink?: () => Promise<PairingLinkResponse>;
  onSignedOut?: () => void;
  onRefreshCatalog: () => void;
  onSelectCoordinator: (
    profileId: string,
    confirmationToken?: string,
  ) => Promise<SelectCoordinatorOutcome | void>;
  onCancelProviderChange: () => void;
  onUpdateSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
  onCreateProfile: (payload: CreateProfileRequest) => Promise<Profile | PublicProfile>;
  onUpdateProfile: (id: string, payload: UpdateProfileRequest) => Promise<Profile | PublicProfile>;
  onDeleteProfile: (id: string) => Promise<void>;
  onClose: () => void;
};

export function ProjectSettingsDialog({
  initialTab = "project",
  project,
  settings,
  conversation,
  profiles,
  agents,
  catalogLoading,
  profilesUnavailable,
  agentsUnavailable,
  catalogError,
  legacySessions,
  legacyRuns,
  timelines,
  workItems = [],
  pendingProviderChange,
  currentBrowserSessionId = null,
  initialBrowserSessions = [],
  onListBrowserSessions,
  onRevokeBrowserSession,
  onSignOutBrowser,
  onCreatePairingLink,
  onSignedOut,
  onRefreshCatalog,
  onSelectCoordinator,
  onCancelProviderChange,
  onUpdateSettings,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onClose,
}: ProjectSettingsDialogProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [coordinatorProfileId, setCoordinatorProfileId] = useState(
    settings?.coordinatorProfileId ?? "",
  );
  const [instructions, setInstructions] = useState(settings?.instructions ?? "");
  const [decisions, setDecisions] = useState(settings?.decisions ?? "");
  const [maxConcurrentTasks, setMaxConcurrentTasks] = useState(
    String(settings?.maxConcurrentTasks ?? 2),
  );
  const [workerAutonomy, setWorkerAutonomy] = useState<WorkerAutonomy>(() =>
    resolveWorkerAutonomy(settings),
  );
  const [autoFalsify, setAutoFalsify] = useState<boolean>(() => resolveAutoFalsify(settings));
  const [acceptance, setAcceptance] = useState(() => createAcceptanceSettingsDraft(settings?.acceptance));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [browserSessions, setBrowserSessions] = useState<readonly BrowserSession[]>(
    () => initialBrowserSessions,
  );
  const [browsersLoading, setBrowsersLoading] = useState(false);
  const [browsersError, setBrowsersError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [createdLink, setCreatedLink] = useState<PairingLinkResponse | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const refreshBrowserSessions = useCallback(async () => {
    if (!onListBrowserSessions) return;
    setBrowsersLoading(true);
    setBrowsersError(null);
    try {
      const list = await onListBrowserSessions();
      setBrowserSessions(list);
    } catch (err) {
      setBrowsersError(err instanceof Error ? err.message : "Failed to load browser sessions");
    } finally {
      setBrowsersLoading(false);
    }
  }, [onListBrowserSessions]);

  useEffect(() => {
    if (tab === "browsers") {
      void refreshBrowserSessions();
    }
  }, [tab, refreshBrowserSessions]);

  useEffect(() => {
    setCoordinatorProfileId(settings?.coordinatorProfileId ?? "");
    setInstructions(settings?.instructions ?? "");
    setDecisions(settings?.decisions ?? "");
    setMaxConcurrentTasks(String(settings?.maxConcurrentTasks ?? 2));
    setWorkerAutonomy(resolveWorkerAutonomy(settings));
    setAutoFalsify(resolveAutoFalsify(settings));
    setAcceptance(createAcceptanceSettingsDraft(settings?.acceptance));
  }, [settings]);

  useEffect(() => {
    if (pendingProviderChange) {
      setTab("coordinator");
    }
  }, [pendingProviderChange]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const coordinatorChoices = useMemo(
    () => deriveCoordinatorProfileChoices(profiles, agents),
    [profiles, agents],
  );

  const profileNames = useMemo(
    () => new Map(profiles.map(p => [p.id, p.name])),
    [profiles],
  );

  const workItemSessionIds = useMemo(
    () =>
      new Set(
        workItems
          .map(item => item.sessionId)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    [workItems],
  );

  async function handleSaveCoordinator(event: FormEvent) {
    event.preventDefault();
    if (!project || !coordinatorProfileId || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await onSelectCoordinator(coordinatorProfileId);
      const nextNotice = resolveCoordinatorSuccessNotice(outcome, "update");
      if (nextNotice) {
        setNotice(nextNotice);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update coordinator");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmProviderSwitch() {
    if (!pendingProviderChange || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await onSelectCoordinator(
        pendingProviderChange.toProfileId,
        pendingProviderChange.confirmationToken,
      );
      const nextNotice = resolveCoordinatorSuccessNotice(outcome, "switch");
      if (nextNotice) {
        setNotice(nextNotice);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch coordinator provider");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (!project || !settings || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const result = await executeProjectSettingsSave({
      current: settings,
      draft: {
        instructions,
        decisions,
        maxConcurrentTasks,
        workerAutonomy,
        autoFalsify,
        acceptance,
      },
      onUpdateSettings,
    });
    const next = applyProjectSettingsSaveResult(
      {
        instructions,
        decisions,
        maxConcurrentTasks,
        workerAutonomy,
        autoFalsify,
        saving: true,
        error: null,
        notice: null,
      },
      result,
    );
    setWorkerAutonomy(next.workerAutonomy);
    setAutoFalsify(next.autoFalsify);
    setError(next.error);
    setNotice(next.notice);
    setSaving(next.saving);
  }

  function handleExportJson() {
    if (!settings) return;
    const payload = JSON.stringify(settings, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project?.name ?? settings.projectId}-settings.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRevokeBrowser(sessionId: string) {
    if (!onRevokeBrowserSession || revokingId || signingOut) return;
    setRevokingId(sessionId);
    setBrowsersError(null);
    const result = await executeRevokeBrowserSession({
      sessionId,
      currentSessionId: currentBrowserSessionId,
      revokeSession: onRevokeBrowserSession,
      onSignedOut,
    });
    setRevokingId(null);
    if (result.status === "error") {
      setBrowsersError(result.message);
    } else if (result.status === "revoked") {
      setBrowserSessions(prev => prev.filter(item => item.id !== sessionId));
    }
  }

  async function handleSignOut() {
    if (!onSignOutBrowser || signingOut) return;
    setSigningOut(true);
    setBrowsersError(null);
    const result = await executeSignOutBrowser({
      logout: onSignOutBrowser,
      onSignedOut,
    });
    if (result.status === "error") {
      setSigningOut(false);
      setBrowsersError(result.message);
    }
  }

  async function handleCreateLink() {
    if (!onCreatePairingLink || creatingLink) return;
    setCreatingLink(true);
    setBrowsersError(null);
    setCopiedLink(false);
    const result = await executeCreatePairingLink({
      createPairingLink: onCreatePairingLink,
    });
    setCreatingLink(false);
    if (result.status === "ok") {
      setCreatedLink(result.link);
    } else {
      setBrowsersError(result.message);
    }
  }

  async function handleCopyLink(url: string) {
    const ok = await copyTextToClipboard(url);
    if (ok) setCopiedLink(true);
  }

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: "coordinator", label: STRINGS.settings.tabs.coordinator },
    { id: "project", label: STRINGS.settings.tabs.project },
    { id: "profiles", label: STRINGS.settings.tabs.profiles },
    { id: "browsers", label: STRINGS.settings.tabs.browsers },
    { id: "history", label: STRINGS.settings.tabs.history },
  ];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal modal-wide m8-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="m8-settings-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="m8-settings-title">{STRINGS.settings.title}</h2>
            {project && <p className="modal-subtitle">{project.name} · {project.path}</p>}
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close settings"
          >
            ×
          </button>
        </div>

        <div className="m8-settings-tabs" role="tablist" aria-label="Settings sections">
          {tabs.map(entry => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              className={`m8-settings-tab ${tab === entry.id ? "is-active" : ""}`}
              onClick={() => {
                setTab(entry.id);
                setError(null);
                setNotice(null);
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="m8-settings-body">
          {error && (
            <div className="inline-error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="inline-notice" role="status">
              {notice}
            </div>
          )}

          {tab === "coordinator" && (
            <div className="m8-settings-pane">
              {!project ? (
                <p className="muted-note">{STRINGS.shell.noProjectTitle}</p>
              ) : (
                <>
                  {pendingProviderChange && (
                    <div className="m8-confirm-box" role="alertdialog" aria-label={STRINGS.coordinator.providerChangeTitle}>
                      <strong>{STRINGS.coordinator.providerChangeTitle}</strong>
                      <p>{STRINGS.coordinator.providerChangeBody}</p>
                      <div className="m8-kv-row">
                        <span>From</span>
                        <strong>
                          {profileNames.get(pendingProviderChange.fromProfileId) ??
                            pendingProviderChange.fromProfileId}
                        </strong>
                      </div>
                      <div className="m8-kv-row">
                        <span>To</span>
                        <strong>
                          {profileNames.get(pendingProviderChange.toProfileId) ??
                            pendingProviderChange.toProfileId}
                        </strong>
                      </div>
                      <div className="m8-card-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={saving}
                          onClick={() => void handleConfirmProviderSwitch()}
                        >
                          {STRINGS.coordinator.confirmSwitch}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-subtle"
                          disabled={saving}
                          onClick={onCancelProviderChange}
                        >
                          {STRINGS.coordinator.cancelSwitch}
                        </button>
                      </div>
                    </div>
                  )}

                  <form className="m8-settings-form" onSubmit={event => void handleSaveCoordinator(event)}>
                    <div className="field">
                      <label htmlFor="m8-coordinator-select">
                        {STRINGS.settings.coordinatorProfileLabel}
                      </label>
                      <select
                        id="m8-coordinator-select"
                        className="select select-full"
                        value={coordinatorProfileId}
                        onChange={event => setCoordinatorProfileId(event.target.value)}
                      >
                        <option value="" disabled>
                          {STRINGS.settings.selectProfilePlaceholder}
                        </option>
                        {coordinatorChoices.map(choice => (
                          <option
                            key={choice.profile.id}
                            value={choice.profile.id}
                            disabled={!choice.compatible}
                          >
                            {choice.profile.name} ({choice.agentName})
                            {!choice.compatible && choice.incompatibleReason
                              ? ` — ${choice.incompatibleReason}`
                              : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    {conversation?.coordinator && (
                      <div className="m8-kv-row">
                        <span>{STRINGS.coordinator.statusPrefix}</span>
                        <span className="meta-pill">
                          {describeCoordinatorInactiveState(conversation.coordinator)
                            ?.headerStatus ?? conversation.coordinator.status}
                        </span>
                      </div>
                    )}

                    <div className="modal-footer">
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={saving || !coordinatorProfileId}
                      >
                        {saving ? STRINGS.coordinator.startingCoordinator : STRINGS.settings.applyCoordinator}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          )}

          {tab === "project" && (
            <div className="m8-settings-pane">
              {!project || !settings ? (
                <p className="muted-note">{STRINGS.shell.noProjectTitle}</p>
              ) : (
                <form className="m8-settings-form" onSubmit={event => void handleSaveSettings(event)}>
                  <fieldset
                    className="field m8-autonomy-fieldset"
                    data-worker-autonomy={workerAutonomy}
                  >
                    <legend className="m8-autonomy-legend">
                      <span>{STRINGS.settings.workerAutonomyLabel}</span>
                      <span className="meta-pill">{STRINGS.settings.workerAutonomyMacOsNote}</span>
                    </legend>
                    <p className="m8-settings-hint">{STRINGS.settings.workerAutonomyTimingNote}</p>
                    <div className="m8-autonomy-options">
                      <label
                        className={`m8-autonomy-option ${
                          workerAutonomy === "ask" ? "is-selected" : ""
                        }`}
                        data-autonomy-option="ask"
                      >
                        <input
                          type="radio"
                          name="workerAutonomy"
                          value="ask"
                          checked={workerAutonomy === "ask"}
                          disabled={saving}
                          onChange={() => setWorkerAutonomy("ask")}
                        />
                        <span className="m8-autonomy-option-body">
                          <span className="m8-autonomy-option-title">
                            {STRINGS.settings.workerAutonomyAskLabel}
                          </span>
                          <span className="m8-autonomy-option-desc">
                            {STRINGS.settings.workerAutonomyAskBody}
                          </span>
                        </span>
                      </label>

                      <label
                        className={`m8-autonomy-option ${
                          workerAutonomy === "autonomous" ? "is-selected" : ""
                        }`}
                        data-autonomy-option="autonomous"
                      >
                        <input
                          type="radio"
                          name="workerAutonomy"
                          value="autonomous"
                          checked={workerAutonomy === "autonomous"}
                          disabled={saving}
                          onChange={() => setWorkerAutonomy("autonomous")}
                        />
                        <span className="m8-autonomy-option-body">
                          <span className="m8-autonomy-option-title">
                            {STRINGS.settings.workerAutonomyAutonomousLabel}
                          </span>
                          <span className="m8-autonomy-option-desc">
                            {STRINGS.settings.workerAutonomyAutonomousBody}
                          </span>
                          <span className="m8-autonomy-details">
                            <span className="m8-autonomy-detail-line m8-autonomy-not-protected">
                              <strong>{STRINGS.settings.workerAutonomyNotProtectedLabel}</strong>{" "}
                              {STRINGS.settings.workerAutonomyNotProtectedBody}
                            </span>
                          </span>
                        </span>
                      </label>
                    </div>
                    <p className="m8-autonomy-shared-details">
                      <strong>{STRINGS.settings.workerAutonomyStillProtectedLabel}</strong>{" "}
                      {STRINGS.settings.workerAutonomyStillProtectedBody}
                    </p>
                  </fieldset>

                  <div className="field m8-toggle-field" data-auto-falsify={autoFalsify ? "on" : "off"}>
                    <label className="m8-toggle-row" htmlFor="m8-auto-falsify">
                      <input
                        id="m8-auto-falsify"
                        type="checkbox"
                        checked={autoFalsify}
                        disabled={saving}
                        onChange={event => setAutoFalsify(event.target.checked)}
                      />
                      <span className="m8-toggle-body">
                        <span className="m8-toggle-title">{STRINGS.settings.autoFalsifyLabel}</span>
                        <span className="m8-settings-hint">{STRINGS.settings.autoFalsifyHint}</span>
                      </span>
                    </label>
                  </div>

                  <div className="field">
                    <label htmlFor="m8-max-concurrent">{STRINGS.settings.maxConcurrentLabel}</label>
                    <input
                      id="m8-max-concurrent"
                      type="number"
                      min={1}
                      max={16}
                      className="input"
                      value={maxConcurrentTasks}
                      onChange={event => setMaxConcurrentTasks(event.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="m8-instructions">{STRINGS.settings.instructionsLabel}</label>
                    <textarea
                      id="m8-instructions"
                      className="prompt-input m8-settings-textarea"
                      rows={4}
                      value={instructions}
                      onChange={event => setInstructions(event.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="m8-decisions">{STRINGS.settings.decisionsLabel}</label>
                    <textarea
                      id="m8-decisions"
                      className="prompt-input m8-settings-textarea"
                      rows={4}
                      value={decisions}
                      onChange={event => setDecisions(event.target.value)}
                    />
                  </div>

                  <AcceptanceSettingsFields draft={acceptance} onChange={setAcceptance} disabled={saving} />

                  <div className="modal-footer modal-footer-split">
                    <button type="button" className="btn btn-subtle" onClick={handleExportJson}>
                      {STRINGS.settings.exportJson}
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={saving}>
                      {saving ? STRINGS.settings.savingSettings : STRINGS.settings.saveSettings}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === "profiles" && (
            <ProfilesManager
              profiles={profiles}
              agents={agents}
              loading={catalogLoading}
              profilesUnavailable={profilesUnavailable}
              agentsUnavailable={agentsUnavailable}
              loadError={catalogError}
              onRefresh={onRefreshCatalog}
              onCreate={onCreateProfile}
              onUpdate={onUpdateProfile}
              onDelete={onDeleteProfile}
            />
          )}

          {tab === "browsers" && (
            <BrowserSessionsView
              sessions={browserSessions}
              currentSessionId={currentBrowserSessionId}
              loading={browsersLoading}
              error={browsersError}
              revokingId={revokingId}
              signingOut={signingOut}
              creatingLink={creatingLink}
              createdLink={createdLink}
              copiedLink={copiedLink}
              onRefresh={() => void refreshBrowserSessions()}
              onRevoke={handleRevokeBrowser}
              onSignOut={handleSignOut}
              onCreatePairingLink={handleCreateLink}
              onCopyPairingLink={handleCopyLink}
            />
          )}

          {tab === "history" && (
            <HistoryView
              sessions={legacySessions}
              runs={legacyRuns}
              timelines={timelines}
              coordinatorSessionId={conversation?.coordinator?.sessionId ?? null}
              workItemSessionIds={workItemSessionIds}
            />
          )}
        </div>
      </div>
    </div>
  );
}
