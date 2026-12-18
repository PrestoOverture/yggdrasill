import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Profile, Project, PublicProfile } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { deriveDraftEligibleProfiles } from "../state/board.js";
import type { AgentCatalogEntry } from "../state/catalog.js";

type DraftBoardDialogProps = {
  project: Project;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  loading: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onStartDraft: (profileId: string) => Promise<void>;
  onClose: () => void;
};

export function DraftBoardDialog({
  project,
  profiles,
  agents,
  loading,
  loadError,
  onRefresh,
  onStartDraft,
  onClose,
}: DraftBoardDialogProps) {
  const eligible = useMemo(
    () => deriveDraftEligibleProfiles(profiles, agents),
    [profiles, agents],
  );

  const firstEligibleId = eligible[0]?.profile.id ?? "";
  const [selectedProfileId, setSelectedProfileId] = useState(firstEligibleId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stillValid = eligible.some(choice => choice.profile.id === selectedProfileId);
    if (!stillValid) {
      setSelectedProfileId(firstEligibleId);
    }
  }, [eligible, firstEligibleId, selectedProfileId]);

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
      await onStartDraft(selectedProfileId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start board draft");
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
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="draft-board-title">
        <div className="modal-header">
          <div>
            <h2 id="draft-board-title">{STRINGS.board.empty.draftBoard}</h2>
            <p className="modal-subtitle">
              {STRINGS.board.empty.draftDialogSubtitle(project.name)}
            </p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label={STRINGS.addProject.closeDialog}
          >
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={event => void handleSubmit(event)}>
          <div className="field">
            <div className="field-header">
              <span>{STRINGS.board.empty.draftDialogChooseProfile}</span>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={onRefresh}
                disabled={loading}
              >
                {loading ? STRINGS.board.empty.draftDialogRefreshing : STRINGS.board.empty.refresh}
              </button>
            </div>

            {loadError && <div className="inline-error">{loadError}</div>}

            {eligible.length === 0 ? (
              <p className="empty-list-note">
                {loading
                  ? STRINGS.board.empty.draftDialogCheckingProfiles
                  : STRINGS.board.empty.draftDialogNoProfiles}
              </p>
            ) : (
              <div className="profile-list" role="radiogroup" aria-label="Draft-eligible profiles">
                {eligible.map(choice => {
                  const isSelected = selectedProfileId === choice.profile.id;
                  return (
                    <label
                      key={choice.profile.id}
                      className={`profile-option ${isSelected ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="draft-profile"
                        value={choice.profile.id}
                        checked={isSelected}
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
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="inline-error" role="alert">
              {error}
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-subtle" onClick={onClose}>
              {STRINGS.addProject.cancel}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!selectedProfileId || submitting}
            >
              {submitting ? STRINGS.board.empty.draftDialogStarting : STRINGS.board.empty.draftBoard}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
