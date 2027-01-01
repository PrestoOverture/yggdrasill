import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  AgentChoice,
  AgentEvent,
  AgentSettings,
  AgentSettingsResponse,
  BrowserSession,
  CheckProfileRequest,
  CreateProfileRequest,
  PairingLinkResponse,
  Profile,
  ProfileCheckResult,
  Project,
  ProjectConversation,
  ProjectSettings,
  ProviderChangeConfirmationRequired,
  PublicProfile,
  Run,
  UpdateAgentSettingsRequest,
  UpdateProfileRequest,
  UpdateProjectSettingsRequest,
  WorkItem,
  WorkerAutonomy,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  attachSettingsEscapeListener,
  evaluateSettingsCloseAttempt,
  type AgentsSettingsScope,
  type SettingsCloseTrigger,
} from "../state/agent-settings.js";
import type { AntigravitySignInApi } from "../state/antigravity-accounts.js";
import {
  executeCreatePairingLink,
  executeRevokeBrowserSession,
  executeSignOutBrowser,
} from "../state/browser-auth.js";
import type {
  CoordinatorAgentInfo,
  SelectCoordinatorOutcome,
} from "../state/m8-coordinator.js";
import {
  applyProjectSettingsSaveResult,
  executeProjectSettingsSave,
  createAcceptanceSettingsDraft,
  executeWorkerAutonomySave,
  isProjectSettingsDraftDirty,
  isProjectSettingsSaveDisabled,
  reconcileWorkerAutonomySaveStatus,
  resolveAutoFalsify,
  resolveWorkerAutonomy,
  resyncDraftField,
  type WorkerAutonomySaveStatus,
} from "../state/m8-settings.js";
import type { SessionViewModel } from "../state/viewModels.js";
import { AcceptanceSettingsFields } from "./AcceptanceSettingsFields.js";
import { AgentSettingsPanel } from "./AgentSettingsPanel.js";
import { BrowserSessionsView } from "./BrowserSessionsView.js";
import { copyTextToClipboard } from "./clipboard.js";
import { HistoryView } from "./HistoryView.js";
import { LanguageSwitcher, useUiLocale } from "./LanguageSwitcher.js";
import { NotificationSettings } from "./NotificationSettings.js";
import { ProfilesManager } from "./ProfilesManager.js";

export type SettingsTab = "agents" | "project" | "profiles" | "browsers" | "history";

type ProjectSettingsDialogProps = {
  initialTab?: SettingsTab;
  initialAgentsScope?: AgentsSettingsScope;
  initialHistorySessionId?: string | null;
  initialConfirmDiscard?: boolean;
  initialAutonomySave?: WorkerAutonomySaveStatus;
  project: Project | null;
  settings: ProjectSettings | null;
  conversation: ProjectConversation | null;
  appAgentSettings?: AgentSettings | null;
  initialProfileChecks?: readonly ProfileCheckResult[];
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
  pendingProviderChangeModel?: string | null;
  currentBrowserSessionId?: string | null;
  initialBrowserSessions?: readonly BrowserSession[];
  onListBrowserSessions?: () => Promise<BrowserSession[]>;
  onRevokeBrowserSession?: (sessionId: string) => Promise<void>;
  onSignOutBrowser?: () => Promise<void>;
  onCreatePairingLink?: () => Promise<PairingLinkResponse>;
  onSignedOut?: () => void;
  onRefreshCatalog: () => void;
  onGetAgentSettings?: () => Promise<AgentSettingsResponse>;
  onUpdateAgentSettings?: (payload: UpdateAgentSettingsRequest) => Promise<AgentSettingsResponse>;
  onListProfileChecks?: () => Promise<ProfileCheckResult[]>;
  onCheckProfile?: (profileId: string, payload?: CheckProfileRequest) => Promise<ProfileCheckResult>;
  antigravitySignInApi?: AntigravitySignInApi;
  onAddAntigravityAccount?: (name: string) => Promise<Profile | PublicProfile>;
  onRefreshProfiles?: () => Promise<void>;
  onAppAgentSettingsLoaded?: (settings: AgentSettings) => void;
  onSelectCoordinator: (
    choice: AgentChoice,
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
  initialTab = "agents",
  initialAgentsScope,
  initialHistorySessionId = null,
  initialConfirmDiscard = false,
  initialAutonomySave = { status: "idle" },
  project,
  settings,
  conversation,
  appAgentSettings = null,
  initialProfileChecks = [],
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
  pendingProviderChangeModel = null,
  currentBrowserSessionId = null,
  initialBrowserSessions = [],
  onListBrowserSessions,
  onRevokeBrowserSession,
  onSignOutBrowser,
  onCreatePairingLink,
  onSignedOut,
  onRefreshCatalog,
  onGetAgentSettings,
  onUpdateAgentSettings,
  onListProfileChecks,
  onCheckProfile,
  antigravitySignInApi,
  onAddAntigravityAccount,
  onRefreshProfiles,
  onAppAgentSettingsLoaded,
  onSelectCoordinator,
  onCancelProviderChange,
  onUpdateSettings,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onClose,
}: ProjectSettingsDialogProps) {
  useUiLocale();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [instructions, setInstructions] = useState(settings?.instructions ?? "");
  const [decisions, setDecisions] = useState(settings?.decisions ?? "");
  const [maxConcurrentTasks, setMaxConcurrentTasks] = useState(
    String(settings?.maxConcurrentTasks ?? 2),
  );
  const [workerAutonomy, setWorkerAutonomy] = useState<WorkerAutonomy | undefined>(() =>
    resolveWorkerAutonomy(settings),
  );
  const [autonomySave, setAutonomySave] = useState<WorkerAutonomySaveStatus>(initialAutonomySave);
  const [autoFalsify, setAutoFalsify] = useState<boolean>(() => resolveAutoFalsify(settings));
  const [acceptance, setAcceptance] = useState(() => createAcceptanceSettingsDraft(settings?.acceptance));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [agentsDirty, setAgentsDirty] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(initialConfirmDiscard);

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

  // When the saved settings change (e.g. the Task worker permission saved on its own), only
  // fields the person has not edited follow the new saved values; other drafts are kept.
  const lastSettingsRef = useRef(settings);
  useEffect(() => {
    const prev = lastSettingsRef.current;
    lastSettingsRef.current = settings;
    if (prev === settings) return;
    if (!prev || !settings || prev.projectId !== settings.projectId) {
      setInstructions(settings?.instructions ?? "");
      setDecisions(settings?.decisions ?? "");
      setMaxConcurrentTasks(String(settings?.maxConcurrentTasks ?? 2));
      setWorkerAutonomy(resolveWorkerAutonomy(settings));
      setAutoFalsify(resolveAutoFalsify(settings));
      setAcceptance(createAcceptanceSettingsDraft(settings?.acceptance));
      setAutonomySave({ status: "idle" });
      return;
    }
    setInstructions(draft => resyncDraftField(draft, prev.instructions, settings.instructions));
    setDecisions(draft => resyncDraftField(draft, prev.decisions, settings.decisions));
    setMaxConcurrentTasks(draft =>
      resyncDraftField(draft, String(prev.maxConcurrentTasks), String(settings.maxConcurrentTasks)),
    );
    const previousAutonomy = resolveWorkerAutonomy(prev);
    const nextAutonomy = resolveWorkerAutonomy(settings);
    setWorkerAutonomy(draft => resyncDraftField(draft, previousAutonomy, nextAutonomy));
    setAutonomySave(status =>
      reconcileWorkerAutonomySaveStatus(status, previousAutonomy, nextAutonomy),
    );
    setAutoFalsify(draft =>
      resyncDraftField(draft, resolveAutoFalsify(prev), resolveAutoFalsify(settings)),
    );
    setAcceptance(draft =>
      JSON.stringify(draft) === JSON.stringify(createAcceptanceSettingsDraft(prev.acceptance))
        ? createAcceptanceSettingsDraft(settings.acceptance)
        : draft,
    );
  }, [settings]);

  async function handleChooseWorkerAutonomy(next: WorkerAutonomy) {
    if (!settings || autonomySave.status === "saving" || next === workerAutonomy) return;
    setWorkerAutonomy(next);
    setAutonomySave({ status: "saving", value: next });
    const result = await executeWorkerAutonomySave({ current: settings, next, onUpdateSettings });
    setAutonomySave(result);
    if (result.status === "error") setWorkerAutonomy(result.previous);
  }

  useEffect(() => {
    if (pendingProviderChange) {
      setTab("agents");
    }
  }, [pendingProviderChange]);

  const projectTabDirty = useMemo(
    () =>
      isProjectSettingsDraftDirty(settings, {
        instructions,
        decisions,
        maxConcurrentTasks,
        autoFalsify,
        acceptance,
      }),
    [settings, instructions, decisions, maxConcurrentTasks, autoFalsify, acceptance],
  );
  const saveDisabled = isProjectSettingsSaveDisabled(saving, autonomySave);
  const hasUnsavedChanges = agentsDirty || projectTabDirty;

  useEffect(() => {
    if (!hasUnsavedChanges && !initialConfirmDiscard) {
      setConfirmDiscardOpen(false);
    }
  }, [hasUnsavedChanges, initialConfirmDiscard]);

  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Move focus into the dialog on open without preempting App's opener capture,
  // while still allowing Escape to close Settings even when nothing inside has focus.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const dialog = dialogRef.current;
      if (!dialog || typeof document === "undefined") return;
      if (!dialog.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const requestClose = useCallback(
    (trigger: SettingsCloseTrigger, eventDefaultPrevented = false) => {
      const decision = evaluateSettingsCloseAttempt({
        trigger,
        hasUnsavedChanges,
        confirmDiscardOpen,
        eventDefaultPrevented,
      });
      if (decision.action === "close") {
        onClose();
        return true;
      }
      setConfirmDiscardOpen(decision.confirmDiscardOpen);
      return !(trigger === "escape" && eventDefaultPrevented);
    },
    [confirmDiscardOpen, hasUnsavedChanges, onClose],
  );

  useEffect(() => {
    return attachSettingsEscapeListener({
      doc: typeof document !== "undefined" ? document : null,
      win: typeof window !== "undefined" ? window : null,
      onEscape: eventDefaultPrevented => requestClose("escape", eventDefaultPrevented),
    });
  }, [requestClose]);

  const workItemSessionIds = useMemo(
    () =>
      new Set(
        workItems
          .map(item => item.sessionId)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    [workItems],
  );

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (!project || !settings || saveDisabled) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const result = await executeProjectSettingsSave({
      current: settings,
      draft: {
        instructions,
        decisions,
        maxConcurrentTasks,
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
    { id: "agents", label: STRINGS.settings.tabs.agents },
    { id: "project", label: STRINGS.settings.tabs.project },
    { id: "profiles", label: STRINGS.settings.tabs.profiles },
    { id: "browsers", label: STRINGS.settings.tabs.browsers },
    { id: "history", label: STRINGS.settings.tabs.history },
  ];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target !== event.currentTarget) return;
        // The press would take the focus away again after closing has restored it.
        event.preventDefault();
        requestClose("backdrop");
      }}
    >
      <div
        ref={dialogRef}
        className="modal modal-wide m8-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="m8-settings-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="m8-settings-header-title">
            <h2 id="m8-settings-title">{STRINGS.settings.title}</h2>
            {project && <p className="modal-subtitle">{project.name} · {project.path}</p>}
          </div>
          <div className="m8-settings-header-actions">
            <LanguageSwitcher />
            <button
              type="button"
              className="btn-icon"
              onClick={() => requestClose("close_button")}
              aria-label={STRINGS.settings.closeSettings}
            >
              ×
            </button>
          </div>
        </div>

        <div className="m8-settings-tabs" role="tablist" aria-label={STRINGS.settings.settingsSectionsLabel}>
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

        {confirmDiscardOpen && (
          <div
            className="m8-confirm-box m8-discard-confirm-box m8-settings-discard-confirm"
            role="alertdialog"
            data-settings-discard-confirm="true"
            aria-label={STRINGS.settings.discardChangesTitle}
          >
            <div className="m8-settings-discard-copy">
              <strong>{STRINGS.settings.discardChangesTitle}</strong>
              <p>{STRINGS.settings.discardChangesBody}</p>
            </div>
            <div className="m8-card-actions">
              <button
                type="button"
                className="btn btn-sm m8-btn-danger-solid"
                data-action="discard-changes"
                onClick={onClose}
              >
                {STRINGS.settings.discardChangesConfirm}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                data-action="keep-editing"
                onClick={() => setConfirmDiscardOpen(false)}
              >
                {STRINGS.settings.keepEditing}
              </button>
            </div>
          </div>
        )}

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

          {tab === "agents" && (
            <AgentSettingsPanel
              project={project}
              projectSettings={settings}
              conversation={conversation}
              profiles={profiles}
              agents={agents}
              catalogLoading={catalogLoading}
              initialScope={initialAgentsScope}
              initialAppSettings={appAgentSettings}
              initialProfileChecks={initialProfileChecks}
              pendingProviderChange={pendingProviderChange}
              pendingProviderChangeModel={pendingProviderChangeModel}
              onGetAgentSettings={onGetAgentSettings}
              onUpdateAgentSettings={onUpdateAgentSettings}
              onListProfileChecks={onListProfileChecks}
              onCheckProfile={onCheckProfile}
              antigravitySignInApi={antigravitySignInApi}
              onAddAntigravityAccount={onAddAntigravityAccount}
              onRefreshProfiles={onRefreshProfiles}
              onSelectCoordinator={onSelectCoordinator}
              onCancelProviderChange={onCancelProviderChange}
              onUpdateProjectSettings={onUpdateSettings}
              onAppAgentSettingsLoaded={onAppAgentSettingsLoaded}
              onDirtyChange={setAgentsDirty}
              onOpenProfilesTab={() => {
                setTab("profiles");
                setError(null);
                setNotice(null);
              }}
            />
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
                          disabled={saving || autonomySave.status === "saving"}
                          onChange={() => void handleChooseWorkerAutonomy("ask")}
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
                          disabled={saving || autonomySave.status === "saving"}
                          onChange={() => void handleChooseWorkerAutonomy("autonomous")}
                        />
                        <span className="m8-autonomy-option-body">
                          <span className="m8-autonomy-option-title">
                            {STRINGS.settings.workerAutonomyAutonomousLabel}{" "}
                            <span className="meta-pill">{STRINGS.settings.workerAutonomyDefaultPill}</span>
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
                    {autonomySave.status !== "idle" && (
                      <p
                        className={`m8-autonomy-save-status ${
                          autonomySave.status === "error" ? "is-error" : ""
                        }`}
                        data-autonomy-save={autonomySave.status}
                        role={autonomySave.status === "error" ? "alert" : "status"}
                      >
                        {autonomySave.status === "saving"
                          ? STRINGS.settings.workerAutonomySaving
                          : autonomySave.status === "saved"
                            ? STRINGS.settings.workerAutonomySaved
                            : STRINGS.settings.workerAutonomySaveFailed(autonomySave.error)}
                      </p>
                    )}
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
                    <button type="submit" className="btn btn-primary" disabled={saveDisabled}>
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

          {tab === "browsers" && <NotificationSettings />}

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
              initialSessionId={initialHistorySessionId}
            />
          )}
        </div>
      </div>
    </div>
  );
}
