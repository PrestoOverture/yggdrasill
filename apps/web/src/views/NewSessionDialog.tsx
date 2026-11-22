import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Profile, Project, PublicProfile } from "@ygg/protocol";
import {
  deriveProfileChoices,
  deriveUnavailableAgentsWithoutProfile,
  type AgentCatalogEntry,
} from "../state/catalog.js";

type NewSessionDialogProps = {
  project: Project;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  loading: boolean;
  profilesUnavailable: boolean;
  agentsUnavailable: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onCreate: (input: { projectId: string; profileId: string; title?: string }) => Promise<void>;
  onClose: () => void;
};

export function NewSessionDialog({
  project,
  profiles,
  agents,
  loading,
  profilesUnavailable,
  agentsUnavailable,
  loadError,
  onRefresh,
  onCreate,
  onClose,
}: NewSessionDialogProps) {
  const choices = useMemo(() => deriveProfileChoices(profiles, agents), [profiles, agents]);
  const unprofiledUnavailable = useMemo(
    () => deriveUnavailableAgentsWithoutProfile(profiles, agents),
    [profiles, agents],
  );

  const firstAvailableId = useMemo(
    () => choices.find(choice => choice.available)?.profile.id ?? "",
    [choices],
  );

  const [selectedProfileId, setSelectedProfileId] = useState(firstAvailableId);
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const selectedStillAvailable = choices.some(
      choice => choice.profile.id === selectedProfileId && choice.available,
    );
    if (!selectedStillAvailable) {
      setSelectedProfileId(firstAvailableId);
    }
  }, [choices, firstAvailableId, selectedProfileId]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedProfileId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const trimmedTitle = title.trim();
      await onCreate({
        projectId: project.id,
        profileId: selectedProfileId,
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="new-session-title">
        <div className="modal-header">
          <div>
            <h2 id="new-session-title">New session</h2>
            <p className="modal-subtitle">{project.name} · <code>{project.path}</code></p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close dialog">
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={event => void handleSubmit(event)}>
          <div className="field">
            <label htmlFor="session-title-input">Title (optional)</label>
            <input
              id="session-title-input"
              type="text"
              className="input"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="e.g. Refactor auth middleware"
              autoFocus
            />
          </div>

          <div className="field">
            <div className="field-header">
              <span>Profile</span>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={onRefresh}
                disabled={loading}
              >
                {loading ? "Loading…" : "Refresh"}
              </button>
            </div>

            {loadError && <div className="inline-error">{loadError}</div>}

            {(profilesUnavailable || agentsUnavailable) && (
              <p className="muted-note">
                {profilesUnavailable && agentsUnavailable
                  ? "Server endpoints /api/profiles and /api/agents are not available yet (404)."
                  : profilesUnavailable
                    ? "Server endpoint /api/profiles is not available yet (404)."
                    : "Server endpoint /api/agents is not available yet (404)."}
              </p>
            )}

            {choices.length === 0 && unprofiledUnavailable.length === 0 ? (
              <p className="empty-list-note">
                {loading ? "Loading profiles and agents…" : "No profiles available yet."}
              </p>
            ) : (
              <div className="profile-list" role="radiogroup" aria-label="Agent profiles">
                {choices.map(choice => {
                  const isSelected = selectedProfileId === choice.profile.id;
                  return (
                    <label
                      key={choice.profile.id}
                      className={`profile-option ${isSelected ? "is-selected" : ""} ${!choice.available ? "is-disabled" : ""}`}
                      aria-disabled={!choice.available}
                    >
                      <input
                        type="radio"
                        name="profile"
                        value={choice.profile.id}
                        checked={isSelected}
                        disabled={!choice.available}
                        onChange={() => setSelectedProfileId(choice.profile.id)}
                      />
                      <div className="profile-option-body">
                        <div className="profile-option-top">
                          <span className="profile-option-name">{choice.profile.name}</span>
                          <span className="meta-pill">{choice.agentName}</span>
                          {choice.profile.model && (
                            <span className="meta-pill">{choice.profile.model}</span>
                          )}
                        </div>
                        {!choice.available && choice.unavailableReason && (
                          <div className="profile-reason">{choice.unavailableReason}</div>
                        )}
                      </div>
                    </label>
                  );
                })}

                {unprofiledUnavailable.map(agent => (
                  <div
                    key={`unavail-${agent.id}`}
                    className="profile-option is-disabled"
                    aria-disabled="true"
                  >
                    <input type="radio" name="profile" disabled />
                    <div className="profile-option-body">
                      <div className="profile-option-top">
                        <span className="profile-option-name">{agent.name}</span>
                        <span className="meta-pill">Unavailable</span>
                      </div>
                      <div className="profile-reason">
                        {agent.reason ?? "Agent is unavailable"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <div className="inline-error" role="alert">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="btn btn-subtle" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!selectedProfileId || submitting}
            >
              {submitting ? "Creating…" : "Create session"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
