import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  AgentChoice,
  AgentSettings,
  AgentSettingsResponse,
  CheckProfileRequest,
  Profile,
  ProfileCheckResult,
  Project,
  ProjectConversation,
  ProjectSettings,
  ProviderChangeConfirmationRequired,
  PublicProfile,
  UpdateAgentSettingsRequest,
  UpdateProjectSettingsRequest,
} from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  addWorkerDraftRow,
  completeConfirmedProjectCoordinatorSwitch,
  createInitialProfileChecksState,
  createOrchestrationDraft,
  createProfileChecksController,
  deriveAgentSettingsViewModel,
  deriveModelComboboxOptions,
  executeAppAgentSettingsSave,
  executeProjectAgentSettingsSave,
  getAgentProfileStatusLabel,
  removeWorkerDraftRow,
  resolveEffectiveCoordinatorChoice,
  resolveModelDisplayName,
  updateWorkerDraftRow,
  type AgentProfileStatus,
  type AgentsSettingsScope,
  type OrchestrationDraft,
  type ProfileChecksController,
  type ProfileChecksState,
} from "../state/agent-settings.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import type { SelectCoordinatorOutcome } from "../state/m8-coordinator.js";
import { resolveWorkerAutonomy } from "../state/m8-settings.js";
import { copyTextToClipboard } from "./clipboard.js";
import { ModelCombobox } from "./ModelCombobox.js";

type PendingSwitchState = {
  coordinator: AgentChoice;
  workersToSave: AgentChoice[] | null;
};

function AgentStatusBadge({
  status,
  title,
}: {
  status: AgentProfileStatus;
  title?: string;
}) {
  const label = getAgentProfileStatusLabel(status);
  const toneClass =
    status === "logged_in"
      ? "is-positive"
      : status === "unverified"
        ? "is-warning"
        : status === "checking"
          ? "is-checking"
          : "is-muted";
  return (
    <span
      className={`m8-agent-pill ${toneClass}`}
      data-agent-status={status}
      data-checking={status === "checking" ? "true" : undefined}
      data-auth={
        status === "unverified"
          ? "unknown"
          : status === "needs_login"
            ? "unauthenticated"
            : undefined
      }
      title={title}
    >
      {status === "checking" && <span className="m8-agent-spinner" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export type AgentSettingsPanelProps = {
  project: Project | null;
  projectSettings: ProjectSettings | null;
  conversation: ProjectConversation | null;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  catalogLoading: boolean;
  initialScope?: AgentsSettingsScope;
  initialAppSettings?: AgentSettings | null;
  initialProfileChecks?: readonly ProfileCheckResult[];
  pendingProviderChange: ProviderChangeConfirmationRequired | null;
  pendingProviderChangeModel?: string | null;
  onGetAgentSettings?: () => Promise<AgentSettingsResponse>;
  onUpdateAgentSettings?: (payload: UpdateAgentSettingsRequest) => Promise<AgentSettingsResponse>;
  onListProfileChecks?: () => Promise<ProfileCheckResult[]>;
  onCheckProfile?: (profileId: string, payload?: CheckProfileRequest) => Promise<ProfileCheckResult>;
  onSelectCoordinator: (
    choice: AgentChoice,
    confirmationToken?: string,
  ) => Promise<SelectCoordinatorOutcome | void>;
  onCancelProviderChange: () => void;
  onUpdateProjectSettings: (payload: UpdateProjectSettingsRequest) => Promise<void>;
  onAppAgentSettingsLoaded?: (settings: AgentSettings) => void;
  onOpenProfilesTab: () => void;
};

export function AgentSettingsPanel({
  project,
  projectSettings,
  conversation,
  profiles,
  agents,
  catalogLoading,
  initialScope,
  initialAppSettings = null,
  initialProfileChecks = [],
  pendingProviderChange,
  pendingProviderChangeModel = null,
  onGetAgentSettings,
  onUpdateAgentSettings,
  onListProfileChecks,
  onCheckProfile,
  onSelectCoordinator,
  onCancelProviderChange,
  onUpdateProjectSettings,
  onAppAgentSettingsLoaded,
  onOpenProfilesTab,
}: AgentSettingsPanelProps) {
  const rowSeqRef = useRef(0);
  const nextRowId = () => {
    rowSeqRef.current += 1;
    return `worker-row-${rowSeqRef.current}`;
  };

  const [scope, setScope] = useState<AgentsSettingsScope>(
    () => initialScope ?? (project ? "project" : "app"),
  );
  const [appDraft, setAppDraft] = useState<OrchestrationDraft>(() =>
    createOrchestrationDraft(initialAppSettings?.orchestration, nextRowId),
  );
  const [appDraftDirty, setAppDraftDirty] = useState(false);

  const effectiveProjectCoordinator = useMemo(
    () => resolveEffectiveCoordinatorChoice(projectSettings, conversation),
    [projectSettings, conversation],
  );
  const [projectDraft, setProjectDraft] = useState<OrchestrationDraft>(() =>
    createOrchestrationDraft(
      projectSettings?.agents?.orchestration,
      nextRowId,
      effectiveProjectCoordinator,
    ),
  );

  const [checksState, setChecksState] = useState<ProfileChecksState>(() =>
    createInitialProfileChecksState(initialProfileChecks),
  );
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitchState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedHintProfileId, setCopiedHintProfileId] = useState<string | null>(null);

  const checksControllerRef = useRef<ProfileChecksController | null>(null);
  const openedChecksRef = useRef(false);
  const appDraftDirtyRef = useRef(false);
  appDraftDirtyRef.current = appDraftDirty;

  const onGetAgentSettingsRef = useRef(onGetAgentSettings);
  onGetAgentSettingsRef.current = onGetAgentSettings;
  const onListProfileChecksRef = useRef(onListProfileChecks);
  onListProfileChecksRef.current = onListProfileChecks;
  const onCheckProfileRef = useRef(onCheckProfile);
  onCheckProfileRef.current = onCheckProfile;
  const onAppAgentSettingsLoadedRef = useRef(onAppAgentSettingsLoaded);
  onAppAgentSettingsLoadedRef.current = onAppAgentSettingsLoaded;
  const hasCheckCallbacks = Boolean(onListProfileChecks && onCheckProfile);

  useEffect(() => {
    if (initialScope) {
      setScope(initialScope);
    }
  }, [initialScope]);

  useEffect(() => {
    if (pendingProviderChange) {
      setScope("project");
    }
  }, [pendingProviderChange]);

  useEffect(() => {
    if (!project && scope === "project") {
      setScope("app");
    }
  }, [project, scope]);

  useEffect(() => {
    if (!pendingProviderChange) {
      setProjectDraft(
        createOrchestrationDraft(
          projectSettings?.agents?.orchestration,
          nextRowId,
          effectiveProjectCoordinator,
        ),
      );
    }
  }, [projectSettings, effectiveProjectCoordinator, pendingProviderChange]);

  useEffect(() => {
    const getSettings = onGetAgentSettingsRef.current;
    if (!getSettings) return;
    let cancelled = false;
    void getSettings()
      .then(res => {
        if (cancelled) return;
        onAppAgentSettingsLoadedRef.current?.(res.settings);
        if (!appDraftDirtyRef.current) {
          setAppDraft(createOrchestrationDraft(res.settings.orchestration, nextRowId));
        }
      })
      .catch(() => {
        // Older servers or stubs without /api/settings/agents keep local defaults.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hasCheckCallbacks) return;
    const controller = createProfileChecksController({
      listProfileChecks: async () => {
        const fn = onListProfileChecksRef.current;
        return fn ? fn() : [];
      },
      checkProfile: async (profileId, payload) => {
        const fn = onCheckProfileRef.current;
        if (!fn) {
          throw new Error(STRINGS.agents.checkFailedFallback);
        }
        return fn(profileId, payload);
      },
      initialChecks: initialProfileChecks,
      onStateChange: setChecksState,
    });
    checksControllerRef.current = controller;
    openedChecksRef.current = false;
    return () => {
      if (checksControllerRef.current === controller) {
        checksControllerRef.current = null;
      }
      controller.dispose();
    };
  }, [hasCheckCallbacks]);

  const draft = scope === "app" ? appDraft : projectDraft;
  const setDraft = (updater: (prev: OrchestrationDraft) => OrchestrationDraft) => {
    setError(null);
    setNotice(null);
    if (scope === "app") {
      setAppDraftDirty(true);
      setAppDraft(updater);
    } else {
      setProjectDraft(updater);
    }
  };

  useEffect(() => {
    const controller = checksControllerRef.current;
    if (!controller || catalogLoading || agents.length === 0 || openedChecksRef.current) return;
    openedChecksRef.current = true;
    const activeModels = new Map<string, string | undefined>();
    const activeDraft = scope === "app" ? appDraft : projectDraft;
    if (activeDraft.coordinatorProfileId && activeDraft.coordinatorModel.trim()) {
      activeModels.set(activeDraft.coordinatorProfileId, activeDraft.coordinatorModel.trim());
    }
    void controller.openPage(profiles, agents, activeModels);
  }, [agents, appDraft, catalogLoading, profiles, projectDraft, scope]);

  const viewModel = useMemo(
    () =>
      deriveAgentSettingsViewModel({
        profiles,
        agents,
        checksByProfileId: checksState.checksByProfileId,
        checkingProfileIds: checksState.checkingProfileIds,
        queuedProfileIds: checksState.queuedProfileIds,
        errorsByProfileId: checksState.errorsByProfileId,
      }),
    [profiles, agents, checksState],
  );

  const activeCheckingCount =
    checksState.checkingProfileIds.size + checksState.queuedProfileIds.size;

  const profileNames = useMemo(
    () => new Map(profiles.map(profile => [profile.id, profile.name])),
    [profiles],
  );

  const selectedCoordEntry = draft.coordinatorProfileId
    ? viewModel.entriesByProfileId.get(draft.coordinatorProfileId)
    : undefined;
  const coordSelectedIneligible = Boolean(
    draft.coordinatorProfileId &&
      !viewModel.eligibleCoordinators.some(
        entry => entry.profile.id === draft.coordinatorProfileId,
      ),
  );
  const coordModelOptions = useMemo(
    () =>
      deriveModelComboboxOptions({
        check: selectedCoordEntry?.check,
        profile: selectedCoordEntry?.profile,
      }),
    [selectedCoordEntry?.check, selectedCoordEntry?.profile],
  );

  const isAutonomousWorkers =
    scope === "project" && resolveWorkerAutonomy(projectSettings) === "autonomous";

  const activeError = error ?? checksState.listError;

  function buildModelsMapForChecks(): Map<string, string | undefined> {
    const map = new Map<string, string | undefined>();
    if (draft.coordinatorProfileId && draft.coordinatorModel.trim()) {
      map.set(draft.coordinatorProfileId, draft.coordinatorModel.trim());
    }
    for (const row of draft.workers) {
      if (row.profileId && row.model.trim() && !map.has(row.profileId)) {
        map.set(row.profileId, row.model.trim());
      }
    }
    return map;
  }

  function handleRecheckProfile(profileId: string, model?: string) {
    const controller = checksControllerRef.current;
    if (!controller) return;
    void controller.recheckProfile(profileId, model);
  }

  function handleRecheckAll() {
    const controller = checksControllerRef.current;
    if (!controller) return;
    void controller.recheckAll(profiles, agents, buildModelsMapForChecks());
  }

  async function handleCopyLoginHint(profileId: string, hint: string) {
    const ok = await copyTextToClipboard(hint);
    if (ok) {
      setCopiedHintProfileId(profileId);
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      if (scope === "app") {
        if (!onUpdateAgentSettings) {
          setError(STRINGS.agents.saveFailedFallback);
          return;
        }
        const res = await executeAppAgentSettingsSave({
          draft: appDraft,
          updateAgentSettings: onUpdateAgentSettings,
        });
        if (res.ok) {
          setAppDraftDirty(false);
          onAppAgentSettingsLoaded?.(res.response.settings);
          setAppDraft(createOrchestrationDraft(res.response.settings.orchestration, nextRowId));
          setNotice(res.notice);
        } else {
          setError(res.error);
        }
        return;
      }

      if (!project) return;
      const result = await executeProjectAgentSettingsSave({
        currentSettings: projectSettings,
        currentConversation: conversation,
        draft: projectDraft,
        onSelectCoordinator,
        onUpdateProjectSettings,
      });
      if (result.status === "confirmation_required") {
        setPendingSwitch({
          coordinator: result.pendingCoordinator,
          workersToSave: result.pendingWorkersToSave,
        });
      } else if (result.status === "saved") {
        setPendingSwitch(null);
        setNotice(result.notice);
      } else {
        setError(result.error);
      }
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
      const targetChoice: AgentChoice = pendingSwitch?.coordinator ?? {
        profileId: pendingProviderChange.toProfileId,
        ...(pendingProviderChangeModel ? { model: pendingProviderChangeModel } : {}),
      };
      const result = await completeConfirmedProjectCoordinatorSwitch({
        pendingCoordinator: targetChoice,
        pendingWorkersToSave: pendingSwitch?.workersToSave ?? null,
        confirmationToken: pendingProviderChange.confirmationToken,
        onSelectCoordinator,
        onUpdateProjectSettings,
      });
      if (result.status === "saved") {
        setPendingSwitch(null);
        setNotice(result.notice);
      } else if (result.status === "error") {
        setError(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  const canSave =
    scope === "app"
      ? Boolean(onUpdateAgentSettings) && !saving
      : Boolean(project) &&
        !saving &&
        (Boolean(projectDraft.coordinatorProfileId) || projectDraft.workersTouched);

  return (
    <div className="m8-settings-pane m8-agents-panel" data-agents-scope={scope}>
      <div className="m8-agents-topbar">
        <div className="segmented" role="tablist" aria-label={STRINGS.agents.scopeLabel}>
          <button
            type="button"
            role="tab"
            data-scope="app"
            aria-selected={scope === "app"}
            className={`segmented-btn ${scope === "app" ? "is-active" : ""}`}
            onClick={() => {
              setScope("app");
              setError(null);
              setNotice(null);
            }}
          >
            {STRINGS.agents.scopeAppDefaults}
          </button>
          <button
            type="button"
            role="tab"
            data-scope="project"
            aria-selected={scope === "project"}
            disabled={!project}
            className={`segmented-btn ${scope === "project" ? "is-active" : ""}`}
            onClick={() => {
              if (!project) return;
              setScope("project");
              setError(null);
              setNotice(null);
            }}
          >
            {STRINGS.agents.scopeThisProject}
          </button>
        </div>

        <div className="m8-agents-topbar-actions">
          {activeCheckingCount > 0 && (
            <span className="m8-agent-pill is-checking" data-checking="true">
              <span className="m8-agent-spinner" aria-hidden="true" />
              <span>{STRINGS.agents.checkingCount(activeCheckingCount)}</span>
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={
              !onCheckProfile ||
              activeCheckingCount > 0 ||
              viewModel.installedProfileIds.length === 0
            }
            onClick={handleRecheckAll}
          >
            {STRINGS.agents.recheckAll}
          </button>
        </div>
      </div>

      <p className="m8-settings-hint m8-agents-scope-caption">
        {scope === "app"
          ? STRINGS.agents.appDefaultsCaption
          : project
            ? `${project.name} — ${STRINGS.agents.thisProjectCaption}`
            : STRINGS.agents.noProjectSelectedHint}
      </p>

      {activeError && (
        <div className="inline-error" role="alert">
          {activeError}
        </div>
      )}
      {notice && (
        <div className="inline-notice" role="status">
          {notice}
        </div>
      )}

      <form className="m8-settings-form" onSubmit={event => void handleSave(event)}>
        <section
          className="m8-agents-mode-section"
          data-agent-mode="orchestration"
          aria-labelledby="m8-agents-mode-orchestration"
        >
          <h3 id="m8-agents-mode-orchestration" className="m8-agents-mode-heading">
            {STRINGS.agents.modeOrchestration}
          </h3>

          <div className="m8-agents-subsection" data-agents-subsection="coordinator">
            <div className="m8-agents-subsection-head">
              <div>
                <div className="m8-agents-subsection-title">
                  {STRINGS.agents.coordinatorHeading}
                </div>
                <p className="m8-settings-hint">{STRINGS.agents.coordinatorHint}</p>
              </div>
            </div>

            {scope === "project" && pendingProviderChange && (
              <div
                className="m8-confirm-box"
                role="alertdialog"
                aria-label={STRINGS.coordinator.providerChangeTitle}
              >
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
                    {(() => {
                      const targetModelId =
                        pendingSwitch?.coordinator.model ?? pendingProviderChangeModel;
                      if (!targetModelId) return "";
                      const targetEntry = viewModel.entriesByProfileId.get(
                        pendingProviderChange.toProfileId,
                      );
                      const resolved = resolveModelDisplayName(targetModelId, targetEntry?.check);
                      if (!resolved) return "";
                      return resolved.hasDistinctName
                        ? ` · ${STRINGS.agents.modelIdTooltip(resolved.name, resolved.id)}`
                        : ` · ${resolved.id}`;
                    })()}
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
                    onClick={() => {
                      setPendingSwitch(null);
                      onCancelProviderChange();
                    }}
                  >
                    {STRINGS.coordinator.cancelSwitch}
                  </button>
                </div>
              </div>
            )}

            <div className="m8-agent-choice-row" data-coordinator-row="true">
              <select
                id="m8-agents-coordinator-profile"
                className="select m8-agent-profile-select"
                aria-label={STRINGS.agents.coordinatorProfileAriaLabel}
                value={draft.coordinatorProfileId}
                disabled={saving}
                onChange={event => {
                  const nextProfileId = event.target.value;
                  setDraft(prev => ({
                    ...prev,
                    coordinatorProfileId: nextProfileId,
                    coordinatorModel:
                      nextProfileId === prev.coordinatorProfileId ? prev.coordinatorModel : "",
                  }));
                }}
              >
                <option value="">{STRINGS.agents.selectCoordinatorPlaceholder}</option>
                {coordSelectedIneligible && (
                  <option value={draft.coordinatorProfileId} disabled>
                    {selectedCoordEntry?.displayName ?? draft.coordinatorProfileId}
                  </option>
                )}
                {viewModel.eligibleCoordinators.map(entry => (
                  <option key={entry.profile.id} value={entry.profile.id}>
                    {entry.displayName}
                  </option>
                ))}
              </select>

              <ModelCombobox
                id="m8-agents-coordinator-model"
                ariaLabel={STRINGS.agents.coordinatorModelAriaLabel}
                value={draft.coordinatorModel}
                options={coordModelOptions}
                disabled={saving || !draft.coordinatorProfileId}
                onChange={nextModel =>
                  setDraft(prev => ({ ...prev, coordinatorModel: nextModel }))
                }
              />

              <div className="m8-agent-row-status">
                {selectedCoordEntry ? (
                  <AgentStatusBadge
                    status={selectedCoordEntry.status}
                    title={selectedCoordEntry.checkError ?? selectedCoordEntry.unavailableReason}
                  />
                ) : draft.coordinatorProfileId ? (
                  <AgentStatusBadge status="unavailable" />
                ) : null}
              </div>

              <div className="m8-agent-row-actions">
                {selectedCoordEntry?.installed ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    disabled={!onCheckProfile || selectedCoordEntry.checking}
                    onClick={() =>
                      handleRecheckProfile(
                        selectedCoordEntry.profile.id,
                        draft.coordinatorModel,
                      )
                    }
                  >
                    {STRINGS.agents.recheck}
                  </button>
                ) : (
                  <span className="m8-agent-recheck-spacer" aria-hidden="true" />
                )}
                <span className="m8-agent-remove-spacer" aria-hidden="true" />
              </div>
            </div>

            {coordSelectedIneligible && selectedCoordEntry?.status !== "checking" && (
              <p className="m8-settings-hint">{STRINGS.agents.currentCoordinatorIneligibleNote}</p>
            )}
            {viewModel.eligibleCoordinators.length === 0 &&
              (checksState.loadingList || activeCheckingCount > 0 || viewModel.checking.length > 0 ? (
                <p className="m8-settings-hint">{STRINGS.agents.checkingCoordinatorsHint}</p>
              ) : (
                <p className="m8-settings-hint">{STRINGS.agents.noEligibleCoordinators}</p>
              ))}
            {selectedCoordEntry?.checkError && (
              <p className="m8-settings-hint">{selectedCoordEntry.checkError}</p>
            )}
          </div>

          <div className="m8-agents-subsection" data-agents-subsection="workers">
            <div className="m8-agents-subsection-head">
              <div>
                <div className="m8-agents-subsection-title">{STRINGS.agents.workersHeading}</div>
                <p className="m8-settings-hint">{STRINGS.agents.workersHint}</p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                disabled={saving || viewModel.eligibleWorkers.length === 0}
                onClick={() =>
                  setDraft(prev =>
                    addWorkerDraftRow(prev, viewModel.eligibleWorkers, nextRowId),
                  )
                }
              >
                + {STRINGS.agents.addWorker}
              </button>
            </div>

            {draft.workers.length === 0 ? (
              <p className="m8-workers-empty-note" data-coordinator-only="true">
                <strong>{STRINGS.agents.coordinatorOnly}</strong> — {STRINGS.agents.coordinatorOnlyHint}
              </p>
            ) : (
              <div className="m8-worker-list">
                {draft.workers.map((row, index) => {
                  const entry = viewModel.entriesByProfileId.get(row.profileId);
                  const rowIneligible = Boolean(
                    row.profileId &&
                      !viewModel.eligibleWorkers.some(
                        item => item.profile.id === row.profileId,
                      ),
                  );
                  const workerModelOptions = deriveModelComboboxOptions({
                    check: entry?.check,
                    profile: entry?.profile,
                  });
                  const requiresAskMode = Boolean(
                    isAutonomousWorkers && entry && !entry.autonomousEligible,
                  );

                  return (
                    <div key={row.rowId} className="m8-worker-row" data-worker-row="true">
                      <select
                        className="select m8-agent-profile-select"
                        aria-label={STRINGS.agents.workerProfileAriaLabel(index + 1)}
                        value={row.profileId}
                        disabled={saving}
                        onChange={event =>
                          setDraft(prev =>
                            updateWorkerDraftRow(prev, row.rowId, {
                              profileId: event.target.value,
                            }),
                          )
                        }
                      >
                        {rowIneligible && (
                          <option value={row.profileId} disabled>
                            {entry?.displayName ?? row.profileId}
                          </option>
                        )}
                        {viewModel.eligibleWorkers.map(item => (
                          <option key={item.profile.id} value={item.profile.id}>
                            {item.displayName}
                          </option>
                        ))}
                      </select>

                      <ModelCombobox
                        ariaLabel={STRINGS.agents.workerModelAriaLabel(index + 1)}
                        value={row.model}
                        options={workerModelOptions}
                        disabled={saving}
                        onChange={nextModel =>
                          setDraft(prev =>
                            updateWorkerDraftRow(prev, row.rowId, { model: nextModel }),
                          )
                        }
                      />

                      <div className="m8-agent-row-status">
                        <AgentStatusBadge
                          status={entry ? entry.status : "unavailable"}
                          title={entry?.checkError ?? entry?.unavailableReason}
                        />
                      </div>

                      <div className="m8-agent-row-actions">
                        {entry?.installed ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-subtle"
                            disabled={!onCheckProfile || entry.checking}
                            onClick={() => handleRecheckProfile(entry.profile.id, row.model)}
                          >
                            {STRINGS.agents.recheck}
                          </button>
                        ) : (
                          <span className="m8-agent-recheck-spacer" aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          className="btn-icon m8-agent-remove-btn"
                          disabled={saving}
                          aria-label={STRINGS.agents.removeWorker}
                          title={STRINGS.agents.removeWorker}
                          onClick={() =>
                            setDraft(prev => removeWorkerDraftRow(prev, row.rowId))
                          }
                        >
                          ×
                        </button>
                      </div>

                      {requiresAskMode && (
                        <div className="m8-agent-row-sub">
                          <span
                            className="m8-agent-pill is-warning"
                            data-requires-ask-mode="true"
                          >
                            {STRINGS.agents.requiresAskMode}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {viewModel.needsLogin.length > 0 && (
          <details className="m8-agents-disclosure" data-agent-group="needs-login">
            <summary className="m8-agents-disclosure-summary">
              {STRINGS.agents.needsLoginSummary(viewModel.needsLogin.length)}
            </summary>
            <ul className="m8-agents-disclosure-list">
              {viewModel.needsLogin.map(entry => (
                <li key={entry.profile.id} className="m8-agents-disclosure-row">
                  <div className="m8-agents-disclosure-main">
                    <span className="m8-agents-disclosure-name">{entry.displayName}</span>
                    <AgentStatusBadge status={entry.checking ? "checking" : "needs_login"} />
                    {entry.check?.loginHint && (
                      <span className="m8-login-hint-row">
                        <code className="m8-login-hint-code">{entry.check.loginHint}</code>
                        <button
                          type="button"
                          className="btn btn-sm btn-subtle"
                          onClick={() =>
                            void handleCopyLoginHint(entry.profile.id, entry.check!.loginHint!)
                          }
                        >
                          {copiedHintProfileId === entry.profile.id
                            ? STRINGS.agents.copiedHint
                            : STRINGS.agents.copyHint}
                        </button>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    disabled={!onCheckProfile || entry.checking}
                    onClick={() => handleRecheckProfile(entry.profile.id)}
                  >
                    {STRINGS.agents.recheck}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        {viewModel.unavailable.length > 0 && (
          <details className="m8-agents-disclosure" data-agent-group="unavailable">
            <summary className="m8-agents-disclosure-summary">
              {STRINGS.agents.unavailableSummary(viewModel.unavailable.length)}
            </summary>
            <ul className="m8-agents-disclosure-list">
              {viewModel.unavailable.map(item => (
                <li key={item.key} className="m8-agents-disclosure-row">
                  <div className="m8-agents-disclosure-main">
                    <span className="m8-agents-disclosure-name">{item.displayName}</span>
                    <AgentStatusBadge status="unavailable" title={item.reason} />
                  </div>
                  <span className="m8-settings-hint">{item.reason}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="modal-footer modal-footer-split">
          <button
            type="button"
            className="btn btn-subtle"
            onClick={onOpenProfilesTab}
          >
            {STRINGS.agents.advancedProfiles}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canSave}>
            {saving
              ? STRINGS.agents.saving
              : scope === "app"
                ? STRINGS.agents.saveAppDefaults
                : STRINGS.agents.saveProjectAgents}
          </button>
        </div>
      </form>
    </div>
  );
}
