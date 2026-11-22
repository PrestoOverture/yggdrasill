import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  CreateProfileRequest,
  Profile,
  PublicProfile,
  UpdateProfileRequest,
} from "@ygg/protocol";
import type { AgentCatalogEntry } from "../state/catalog.js";
import {
  ANTHROPIC_COMPATIBLE_EXAMPLES,
  SECRET_MASK,
  applyAnthropicCompatibleTemplate,
  buildCreateProfilePayload,
  buildUpdateProfilePayload,
  createEmptyProfileDraft,
  createEnvRow,
  isDefaultProfile,
  profileToDraft,
  setProfileEnvRowKey,
  setProfileEnvRowSecret,
  setProfileEnvRowValue,
  validateProfileDraft,
  type ProfileFormDraft,
} from "../state/profiles.js";

type ProfilesDialogProps = {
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
  onClose: () => void;
};

export function ProfilesDialog({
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
  onClose,
}: ProfilesDialogProps) {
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

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const selectedProfile = useMemo(
    () => (selectedId === "new" ? undefined : profiles.find(p => p.id === selectedId)),
    [profiles, selectedId],
  );

  const isReadOnly = selectedProfile ? isDefaultProfile(selectedProfile.id) : false;

  const agentNames = useMemo(
    () => new Map(agents.map(agent => [agent.id, agent.name])),
    [agents],
  );

  const validationErrors = useMemo(
    () => (isReadOnly ? [] : validateProfileDraft(draft, agents)),
    [draft, agents, isReadOnly],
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
      setDraft(applyAnthropicCompatibleTemplate(createEmptyProfileDraft("claude"), nextRowId));
    } else {
      setDraft(prev => applyAnthropicCompatibleTemplate(prev, nextRowId));
    }
    setError(null);
    setNotice("Template applied. Fill in your endpoint base URL and secret token.");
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
        setNotice(`Created profile "${created.name}".`);
      } else {
        const updated = await onUpdate(
          selectedId,
          buildUpdateProfilePayload(draft, selectedProfile),
        );
        setDraft(profileToDraft(updated));
        setNotice(`Saved changes to "${updated.name}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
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
      setNotice(`Deleted profile "${selectedProfile.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete profile");
    } finally {
      setDeleting(false);
    }
  }

  const hasAnthropicBaseUrlRow = draft.env.some(
    row => row.key.trim() === "ANTHROPIC_BASE_URL",
  );

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profiles-dialog-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="profiles-dialog-title">Profiles</h2>
            <p className="modal-subtitle">
              Configure agent × endpoint/env × model profiles. Secret values are write-only.
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={onRefresh}
              disabled={loading}
            >
              {loading ? "Loading…" : "Refresh"}
            </button>
            <button type="button" className="btn-icon" onClick={onClose} aria-label="Close dialog">
              ×
            </button>
          </div>
        </div>

        {(loadError || profilesUnavailable || agentsUnavailable) && (
          <div className="modal-banner">
            {loadError && <div className="inline-error">{loadError}</div>}
            {(profilesUnavailable || agentsUnavailable) && (
              <p className="muted-note">
                Some server endpoints (/api/profiles or /api/agents) are not available yet.
              </p>
            )}
          </div>
        )}

        <div className="profiles-layout">
          <aside className="profiles-sidebar" aria-label="Saved profiles">
            <button
              type="button"
              className={`btn btn-primary profiles-new-btn ${selectedId === "new" ? "is-selected" : ""}`}
              onClick={startNewProfile}
            >
              + New profile
            </button>

            {profiles.length === 0 ? (
              <p className="empty-list-note">
                {loading ? "Loading profiles…" : "No profiles yet."}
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
                        <div className="profiles-nav-name">{profile.name}</div>
                        <div className="profiles-nav-meta">
                          <span className="meta-pill">
                            {agentNames.get(profile.agentId) ?? profile.agentId}
                          </span>
                          {profile.model && <span className="meta-pill">{profile.model}</span>}
                          {isDefault && <span className="meta-pill">Default</span>}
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
                  ? "New profile"
                  : isReadOnly
                    ? `${selectedProfile?.name ?? "Default profile"} (read-only)`
                    : `Edit ${selectedProfile?.name ?? "profile"}`}
              </h3>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={handleApplyAnthropicTemplate}
                title="Pre-fill ANTHROPIC_BASE_URL and secret ANTHROPIC_AUTH_TOKEN for the Claude agent"
              >
                Template: Anthropic-compatible endpoint
              </button>
            </div>

            {isReadOnly && (
              <p className="muted-note">
                Default profiles are managed by the agent registry. Click "+ New profile" or use a
                template to create a custom profile.
              </p>
            )}

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="profile-name">Name</label>
                <input
                  id="profile-name"
                  type="text"
                  className="input"
                  value={draft.name}
                  disabled={isReadOnly}
                  onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))}
                  placeholder="e.g. Claude Code · DeepSeek"
                />
              </div>

              <div className="field">
                <label htmlFor="profile-agent">Agent</label>
                <select
                  id="profile-agent"
                  className="select select-full"
                  value={draft.agentId}
                  disabled={isReadOnly}
                  onChange={event => setDraft(prev => ({ ...prev, agentId: event.target.value }))}
                >
                  <option value="" disabled>
                    Select an agent…
                  </option>
                  {agents.map(agent => (
                    <option
                      key={agent.id}
                      value={agent.id}
                      disabled={!agent.available}
                    >
                      {agent.name}
                      {!agent.available
                        ? ` (unavailable${agent.reason ? `: ${agent.reason}` : ""})`
                        : ""}
                    </option>
                  ))}
                  {draft.agentId && !agents.some(a => a.id === draft.agentId) && (
                    <option value={draft.agentId}>{draft.agentId}</option>
                  )}
                </select>
                {draft.agentId === "claude" && claudeAgent && !claudeAgent.available && (
                  <span className="field-warn">
                    Claude agent unavailable{claudeAgent.reason ? `: ${claudeAgent.reason}` : ""}
                  </span>
                )}
              </div>
            </div>

            <div className="field">
              <label htmlFor="profile-model">Model (optional)</label>
              <input
                id="profile-model"
                type="text"
                className="input"
                value={draft.model}
                disabled={isReadOnly}
                onChange={event => setDraft(prev => ({ ...prev, model: event.target.value }))}
                placeholder="e.g. deepseek-chat, glm-4.7, qwen3-coder-plus"
              />
            </div>

            <div className="field">
              <label htmlFor="profile-default-mode">Default permission mode (optional)</label>
              <input
                id="profile-default-mode"
                type="text"
                className="input"
                value={draft.defaultMode}
                disabled={isReadOnly}
                onChange={event => setDraft(prev => ({ ...prev, defaultMode: event.target.value }))}
                placeholder="Agent mode ID"
              />
            </div>

            <div className="field">
              <div className="field-header">
                <span>Environment variables</span>
                {!isReadOnly && (
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    onClick={handleAddEnvRow}
                  >
                    + Add row
                  </button>
                )}
              </div>

              {hasAnthropicBaseUrlRow && !isReadOnly && (
                <div className="template-examples">
                  <span className="template-examples-label">Example base URLs (no tokens):</span>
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
                <p className="muted-note">No custom environment variables.</p>
              ) : (
                <div className="env-table">
                  {draft.env.map(row => {
                    const valuePlaceholder = row.secret
                      ? row.hasStoredValue
                        ? `${SECRET_MASK} (saved — leave blank to keep)`
                        : (row.placeholder ?? "Enter secret value (write-only)")
                      : (row.placeholder ?? "Value");

                    return (
                      <div key={row.rowId} className="env-row">
                        <input
                          type="text"
                          className="input env-key-input"
                          value={row.key}
                          disabled={isReadOnly}
                          onChange={event =>
                            setDraft(prev => setProfileEnvRowKey(prev, row.rowId, event.target.value))
                          }
                          placeholder="KEY"
                          aria-label="Environment key"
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
                            aria-label={`Value for ${row.key || "env variable"}`}
                          />
                          {row.secret && row.hasStoredValue && !row.userEditedValue && (
                            <span className="secret-pill" title="Stored securely on server">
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
                          <span>Secret</span>
                        </label>
                        {!isReadOnly && (
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => handleRemoveEnvRow(row.rowId)}
                            title="Remove row"
                            aria-label={`Remove ${row.key || "row"}`}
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

            {error && <div className="inline-error" role="alert">{error}</div>}
            {notice && <div className="inline-notice" role="status">{notice}</div>}

            <div className="modal-footer modal-footer-split">
              <div>
                {selectedProfile && !isReadOnly && (
                  <button
                    type="button"
                    className="btn btn-danger-subtle"
                    disabled={deleting || saving}
                    onClick={() => void handleDelete()}
                  >
                    {deleting ? "Deleting…" : "Delete profile"}
                  </button>
                )}
              </div>
              <div className="modal-footer-right">
                <button type="button" className="btn btn-subtle" onClick={onClose}>
                  Close
                </button>
                {!isReadOnly && (
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={saving || validationErrors.length > 0}
                  >
                    {saving
                      ? "Saving…"
                      : selectedId === "new"
                        ? "Create profile"
                        : "Save changes"}
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
