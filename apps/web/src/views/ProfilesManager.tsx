import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  CreateProfileRequest,
  Profile,
  PublicProfile,
  UpdateProfileRequest,
} from "@ygg/protocol";
import type { AgentCatalogEntry } from "../state/catalog.js";
import { STRINGS } from "../i18n/strings.js";
import { extractSignInErrorCode, localizeSignInError } from "../state/antigravity-accounts.js";
import { localizeDraftServerMessage } from "../state/board-draft.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import {
  ANTHROPIC_COMPATIBLE_EXAMPLES,
  SECRET_MASK,
  applyAnthropicCompatibleTemplate,
  buildCreateProfilePayload,
  buildUpdateProfilePayload,
  createEmptyProfileDraft,
  createEnvRow,
  formatProfileListName,
  isDefaultProfile,
  profileToDraft,
  setProfileEnvRowKey,
  setProfileEnvRowSecret,
  setProfileEnvRowValue,
  validateProfileDraft,
  type ProfileFormDraft,
} from "../state/profiles.js";

type ProfilesManagerProps = {
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  loading: boolean;
  profilesUnavailable: boolean;
  agentsUnavailable: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onCreate: (payload: CreateProfileRequest) => Promise<Profile | PublicProfile>;
  onUpdate: (id: string, payload: UpdateProfileRequest) => Promise<Profile | PublicProfile>;
  onDelete: (id: string) => Promise<void>;
};

export function ProfilesManager({
  profiles,
  agents,
  loading,
  profilesUnavailable,
  agentsUnavailable,
  loadError,
  onRefresh,
  onCreate,
  onUpdate,
  onDelete,
}: ProfilesManagerProps) {
  const rowSeqRef = useRef(0);
  const nextRowId = () => {
    rowSeqRef.current += 1;
    return `env-row-${rowSeqRef.current}`;
  };

  const firstAvailableAgentId = useMemo(
    () => agents.find(agent => agent.available)?.id ?? "",
    [agents],
  );

  const [selectedId, setSelectedId] = useState<string | "new">("new");
  const [draft, setDraft] = useState<ProfileFormDraft>(() =>
    createEmptyProfileDraft(firstAvailableAgentId),
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId === "new" && !draft.agentId && firstAvailableAgentId) {
      setDraft(prev => (prev.agentId ? prev : { ...prev, agentId: firstAvailableAgentId }));
    }
  }, [selectedId, draft.agentId, firstAvailableAgentId]);

  const selectedProfile = useMemo(
    () => (selectedId === "new" ? undefined : profiles.find(p => p.id === selectedId)),
    [profiles, selectedId],
  );

  const isReadOnly = selectedProfile ? isDefaultProfile(selectedProfile.id) : false;

  const agentNames = useMemo(
    () => new Map(agents.map(agent => [agent.id, agent.name])),
    [agents],
  );

  const uiLocale = useUiLocale();
  const validationErrors = useMemo(
    () => (isReadOnly ? [] : validateProfileDraft(draft, agents, uiLocale)),
    [draft, agents, isReadOnly, uiLocale],
  );

  const claudeAgent = useMemo(
    () => agents.find(agent => agent.id === "claude"),
    [agents],
  );

  function selectProfile(profile: Profile | PublicProfile) {
    setSelectedId(profile.id);
    setDraft(profileToDraft(profile));
    setError(null);
    setNotice(null);
  }

  function startNewProfile() {
    setSelectedId("new");
    setDraft(createEmptyProfileDraft(firstAvailableAgentId));
    setError(null);
    setNotice(null);
  }

  function handleApplyAnthropicTemplate() {
    if (isReadOnly) {
      setSelectedId("new");
      setDraft(
        applyAnthropicCompatibleTemplate(createEmptyProfileDraft("claude"), nextRowId, uiLocale),
      );
    } else {
      setDraft(prev => applyAnthropicCompatibleTemplate(prev, nextRowId, uiLocale));
    }
    setError(null);
    setNotice(STRINGS.profiles.templateAppliedNotice);
  }

  function handlePickExampleUrl(baseUrl: string, label: string, modelHint: string) {
    if (isReadOnly) return;
    setDraft(prev => {
      const hasUrlRow = prev.env.some(row => row.key.trim() === "ANTHROPIC_BASE_URL");
      const nextEnv = hasUrlRow
        ? prev.env.map(row =>
            row.key.trim() === "ANTHROPIC_BASE_URL"
              ? { ...row, value: baseUrl, userEditedValue: true }
              : row,
          )
        : [
            ...prev.env,
            createEnvRow(nextRowId(), {
              key: "ANTHROPIC_BASE_URL",
              value: baseUrl,
              secret: false,
              userEditedValue: true,
            }),
          ];
      return {
        ...prev,
        name: prev.name.trim() ? prev.name : `Claude Code · ${label}`,
        model: prev.model.trim() ? prev.model : modelHint,
        env: nextEnv,
      };
    });
  }

  function handleAddEnvRow() {
    setDraft(prev => ({
      ...prev,
      env: [...prev.env, createEnvRow(nextRowId())],
    }));
  }

  function handleRemoveEnvRow(rowId: string) {
    setDraft(prev => ({
      ...prev,
      env: prev.env.filter(row => row.rowId !== rowId),
    }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly || saving || validationErrors.length > 0) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (selectedId === "new") {
        const created = await onCreate(buildCreateProfilePayload(draft));
        setSelectedId(created.id);
        setDraft(profileToDraft(created));
        setNotice(STRINGS.profiles.createdNotice(created.name));
      } else {
        const updated = await onUpdate(
          selectedId,
          buildUpdateProfilePayload(draft, selectedProfile),
        );
        setDraft(profileToDraft(updated));
        setNotice(STRINGS.profiles.savedNotice(updated.name));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? localizeDraftServerMessage(err.message, uiLocale)
          : STRINGS.profiles.saveFailedFallback,
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selectedProfile || isReadOnly || deleting) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await onDelete(selectedProfile.id);
      startNewProfile();
      setNotice(STRINGS.profiles.deletedNotice(selectedProfile.name));
    } catch (err) {
      setError(
        extractSignInErrorCode(err)
          ? localizeSignInError(err, uiLocale)
          : err instanceof Error
            ? localizeDraftServerMessage(err.message, uiLocale)
            : STRINGS.profiles.deleteFailedFallback,
      );
    } finally {
      setDeleting(false);
    }
  }

  const hasAnthropicBaseUrlRow = draft.env.some(
    row => row.key.trim() === "ANTHROPIC_BASE_URL",
  );
  const selectedProfileDisplayName = selectedProfile
    ? formatProfileListName(selectedProfile, uiLocale)
    : undefined;

  return (
    <div className="m8-profiles-manager">
      <div className="m8-profiles-topbar">
        <p className="muted-note">{STRINGS.profiles.intro}</p>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? STRINGS.profiles.loading : STRINGS.profiles.refresh}
        </button>
      </div>

      {(loadError || profilesUnavailable || agentsUnavailable) && (
        <div className="modal-banner">
          {loadError && (
            <div className="inline-error">{localizeDraftServerMessage(loadError, uiLocale)}</div>
          )}
          {(profilesUnavailable || agentsUnavailable) && (
            <p className="muted-note">{STRINGS.profiles.endpointsUnavailable}</p>
          )}
        </div>
      )}

      <div className="profiles-layout">
        <aside className="profiles-sidebar" aria-label={STRINGS.profiles.savedProfilesAriaLabel}>
          <button
            type="button"
            className={`btn btn-primary profiles-new-btn ${selectedId === "new" ? "is-selected" : ""}`}
            onClick={startNewProfile}
          >
            {STRINGS.profiles.newProfileButton}
          </button>

          {profiles.length === 0 ? (
            <p className="empty-list-note">
              {loading ? STRINGS.profiles.loadingProfiles : STRINGS.profiles.noProfiles}
            </p>
          ) : (
            <ul className="profiles-nav-list">
              {profiles.map(profile => {
                const isDefault = isDefaultProfile(profile.id);
                const isActive = selectedId === profile.id;
                return (
                  <li key={profile.id}>
                    <button
                      type="button"
                      className={`profiles-nav-item ${isActive ? "is-active" : ""}`}
                      onClick={() => selectProfile(profile)}
                    >
                      <div className="profiles-nav-name">
                        {formatProfileListName(profile, uiLocale)}
                      </div>
                      <div className="profiles-nav-meta">
                        <span className="meta-pill">
                          {agentNames.get(profile.agentId) ?? profile.agentId}
                        </span>
                        {profile.model && <span className="meta-pill">{profile.model}</span>}
                        {isDefault && (
                          <span className="meta-pill">{STRINGS.profiles.defaultBadge}</span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <form className="profiles-editor" onSubmit={event => void handleSubmit(event)}>
          <div className="profiles-editor-header">
            <h3>
              {selectedId === "new"
                ? STRINGS.profiles.newProfileHeading
                : isReadOnly
                  ? STRINGS.profiles.readOnlyHeading(
                      selectedProfileDisplayName ?? STRINGS.profiles.defaultProfileFallback,
                    )
                  : STRINGS.profiles.editProfileHeading(
                      selectedProfileDisplayName ?? STRINGS.profiles.profileFallback,
                    )}
            </h3>
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={handleApplyAnthropicTemplate}
              title={STRINGS.profiles.anthropicTemplateTitle}
            >
              {STRINGS.profiles.anthropicTemplateButton}
            </button>
          </div>

          {isReadOnly && <p className="muted-note">{STRINGS.profiles.readOnlyNote}</p>}

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="profile-name">{STRINGS.profiles.nameLabel}</label>
              <input
                id="profile-name"
                type="text"
                className="input"
                value={draft.name}
                disabled={isReadOnly}
                onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))}
                placeholder={STRINGS.profiles.namePlaceholder}
              />
            </div>

            <div className="field">
              <label htmlFor="profile-agent">{STRINGS.profiles.agentLabel}</label>
              <select
                id="profile-agent"
                className="select select-full"
                value={draft.agentId}
                disabled={isReadOnly}
                onChange={event => setDraft(prev => ({ ...prev, agentId: event.target.value }))}
              >
                <option value="" disabled>
                  {STRINGS.profiles.selectAgentPlaceholder}
                </option>
                {agents.map(agent => (
                  <option key={agent.id} value={agent.id} disabled={!agent.available}>
                    {agent.name}
                    {!agent.available
                      ? STRINGS.profiles.agentUnavailableSuffix(agent.reason)
                      : ""}
                  </option>
                ))}
                {draft.agentId && !agents.some(a => a.id === draft.agentId) && (
                  <option value={draft.agentId}>{draft.agentId}</option>
                )}
              </select>
              {draft.agentId === "claude" && claudeAgent && !claudeAgent.available && (
                <span className="field-warn">
                  {STRINGS.profiles.claudeUnavailableWarn(claudeAgent.reason)}
                </span>
              )}
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="profile-model">{STRINGS.profiles.modelLabel}</label>
              <input
                id="profile-model"
                type="text"
                className="input"
                value={draft.model}
                disabled={isReadOnly}
                onChange={event => setDraft(prev => ({ ...prev, model: event.target.value }))}
                placeholder={STRINGS.profiles.modelPlaceholder}
              />
            </div>

            <div className="field">
              <label htmlFor="profile-default-mode">{STRINGS.profiles.defaultModeLabel}</label>
              <input
                id="profile-default-mode"
                type="text"
                className="input"
                value={draft.defaultMode}
                disabled={isReadOnly}
                onChange={event =>
                  setDraft(prev => ({ ...prev, defaultMode: event.target.value }))
                }
                placeholder={STRINGS.profiles.defaultModePlaceholder}
              />
            </div>
          </div>

          <div className="field">
            <div className="field-header">
              <span>{STRINGS.profiles.envHeading}</span>
              {!isReadOnly && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle"
                  onClick={handleAddEnvRow}
                >
                  {STRINGS.profiles.addEnvRow}
                </button>
              )}
            </div>

            {hasAnthropicBaseUrlRow && !isReadOnly && (
              <div className="template-examples">
                <span className="template-examples-label">
                  {STRINGS.profiles.exampleBaseUrlsLabel}
                </span>
                <div className="template-example-chips">
                  {ANTHROPIC_COMPATIBLE_EXAMPLES.map(example => (
                    <button
                      key={example.id}
                      type="button"
                      className="btn btn-sm btn-subtle"
                      onClick={() =>
                        handlePickExampleUrl(example.baseUrl, example.label, example.modelHint)
                      }
                      title={example.baseUrl}
                    >
                      {example.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {draft.env.length === 0 ? (
              <p className="muted-note">{STRINGS.profiles.noEnvVars}</p>
            ) : (
              <div className="env-table">
                {draft.env.map(row => {
                  const valuePlaceholder = row.secret
                    ? row.hasStoredValue
                      ? STRINGS.profiles.envSecretSavedPlaceholder(SECRET_MASK)
                      : (row.placeholder ?? STRINGS.profiles.envSecretPlaceholder)
                    : (row.placeholder ?? STRINGS.profiles.envValuePlaceholder);

                  return (
                    <div key={row.rowId} className="env-row">
                      <input
                        type="text"
                        className="input env-key-input"
                        value={row.key}
                        disabled={isReadOnly}
                        onChange={event =>
                          setDraft(prev =>
                            setProfileEnvRowKey(prev, row.rowId, event.target.value),
                          )
                        }
                        placeholder={STRINGS.profiles.envKeyPlaceholder}
                        aria-label={STRINGS.profiles.envKeyAriaLabel}
                      />
                      <div className="env-val-wrap">
                        <input
                          type={row.secret ? "password" : "text"}
                          className="input env-val-input"
                          value={row.value}
                          disabled={isReadOnly}
                          autoComplete="off"
                          onChange={event =>
                            setDraft(prev =>
                              setProfileEnvRowValue(prev, row.rowId, event.target.value),
                            )
                          }
                          placeholder={valuePlaceholder}
                          aria-label={STRINGS.profiles.envValueAriaLabel(row.key)}
                        />
                        {row.secret && row.hasStoredValue && !row.userEditedValue && (
                          <span
                            className="secret-pill"
                            title={STRINGS.profiles.secretStoredTitle}
                          >
                            {SECRET_MASK}
                          </span>
                        )}
                      </div>
                      <label className="env-secret-check">
                        <input
                          type="checkbox"
                          checked={row.secret}
                          disabled={isReadOnly}
                          onChange={event =>
                            setDraft(prev =>
                              setProfileEnvRowSecret(prev, row.rowId, event.target.checked),
                            )
                          }
                        />
                        <span>{STRINGS.profiles.secretCheckboxLabel}</span>
                      </label>
                      {!isReadOnly && (
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => handleRemoveEnvRow(row.rowId)}
                          title={STRINGS.profiles.removeRowTitle}
                          aria-label={STRINGS.profiles.removeRowAriaLabel(row.key)}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {validationErrors.length > 0 && (
            <ul className="validation-list" role="alert">
              {validationErrors.map(msg => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          )}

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

          <div className="modal-footer modal-footer-split">
            <div>
              {selectedProfile && !isReadOnly && (
                <button
                  type="button"
                  className="btn btn-danger-subtle"
                  disabled={deleting || saving}
                  onClick={() => void handleDelete()}
                >
                  {deleting ? STRINGS.profiles.deleting : STRINGS.profiles.deleteProfile}
                </button>
              )}
            </div>
            <div className="modal-footer-right">
              {!isReadOnly && (
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving || validationErrors.length > 0}
                >
                  {saving
                    ? STRINGS.profiles.saving
                    : selectedId === "new"
                      ? STRINGS.profiles.createProfile
                      : STRINGS.profiles.saveChanges}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
