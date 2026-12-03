import { useMemo, useState } from "react";
import type { Profile, PublicProfile } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  deriveCoordinatorProfileChoices,
  type CoordinatorAgentInfo,
} from "../state/m8-coordinator.js";

type CoordinatorPickerProps = {
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly CoordinatorAgentInfo[];
  busy: boolean;
  error: string | null;
  onSelectProfile: (profileId: string) => Promise<void>;
  onManageProfiles: () => void;
};

export function CoordinatorPicker({
  profiles,
  agents,
  busy,
  error,
  onSelectProfile,
  onManageProfiles,
}: CoordinatorPickerProps) {
  const choices = useMemo(
    () => deriveCoordinatorProfileChoices(profiles, agents),
    [profiles, agents],
  );
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const hasCompatible = choices.some(choice => choice.compatible);
  const selectedChoice = choices.find(choice => choice.profile.id === selectedProfileId);
  const canSubmit = Boolean(selectedChoice?.compatible && !busy);
  const displayedError = error ?? submitError;

  return (
    <section className="m8-coordinator-picker" aria-label={STRINGS.coordinator.pickerTitle}>
      <div className="m8-picker-card">
        <h2>{STRINGS.coordinator.pickerTitle}</h2>
        <p className="m8-picker-subtitle">{STRINGS.coordinator.pickerSubtitle}</p>

        {choices.length === 0 || !hasCompatible ? (
          <div className="m8-picker-empty">
            <p className="muted-note">{STRINGS.coordinator.noProfilesAvailable}</p>
          </div>
        ) : null}

        <div className="m8-picker-list" role="radiogroup" aria-label="Coordinator profile">
          {choices.map(choice => {
            const isSelected = selectedProfileId === choice.profile.id;
            return (
              <label
                key={choice.profile.id}
                className={`m8-picker-option ${isSelected ? "is-selected" : ""} ${
                  !choice.compatible ? "is-disabled" : ""
                }`}
              >
                <input
                  type="radio"
                  name="coordinator-profile"
                  value={choice.profile.id}
                  checked={isSelected}
                  disabled={!choice.compatible || busy}
                  onChange={() => {
                    setSelectedProfileId(choice.profile.id);
                    setSubmitError(null);
                  }}
                />
                <div className="m8-picker-option-body">
                  <div className="m8-picker-option-title">
                    <span>{choice.profile.name}</span>
                    <span className="meta-pill">{choice.agentName}</span>
                    {choice.profile.model && (
                      <span className="meta-pill">{choice.profile.model}</span>
                    )}
                  </div>
                  {!choice.compatible && choice.incompatibleReason && (
                    <div className="m8-picker-option-reason">{choice.incompatibleReason}</div>
                  )}
                </div>
              </label>
            );
          })}
        </div>

        {displayedError && (
          <div className="inline-error" role="alert">
            {displayedError}
          </div>
        )}

        <div className="m8-picker-actions">
          <button type="button" className="btn btn-subtle" onClick={onManageProfiles}>
            {STRINGS.coordinator.manageProfiles}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSubmit}
            onClick={() => {
              if (!canSubmit) return;
              setSubmitError(null);
              void onSelectProfile(selectedProfileId).catch(err => {
                setSubmitError(
                  err instanceof Error ? err.message : "Failed to select coordinator",
                );
              });
            }}
          >
            {busy ? STRINGS.coordinator.startingCoordinator : STRINGS.coordinator.startCoordinator}
          </button>
        </div>
      </div>
    </section>
  );
}
