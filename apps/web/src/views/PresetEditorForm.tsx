import { useMemo, useState, type FormEvent } from "react";
import type { CreatePresetRequest, Preset } from "@ygg/protocol";
import type { ProfileChoice } from "../state/catalog.js";
import {
  buildCreatePresetPayload,
  buildTopologyDiagram,
  createDefaultPresetDraft,
  presetToDraft,
  validatePreset,
  type PresetDraft,
  type PresetRole,
  type Topology,
} from "../state/orchestration.js";
import { TopologyDiagramView } from "./TopologyDiagramView.js";

type PresetEditorFormProps = {
  initialPreset?: Preset;
  profileChoices: readonly ProfileChoice[];
  profileNames: ReadonlyMap<string, string>;
  onSave: (payload: CreatePresetRequest, existingId?: string) => Promise<void>;
  onCancel: () => void;
};

const ROLE_OPTIONS_BY_TOPOLOGY: Record<Topology, readonly PresetRole["role"][]> = {
  solo: ["participant"],
  lead_workers: ["lead", "worker"],
  roundtable: ["participant", "synthesizer"],
};

export function PresetEditorForm({
  initialPreset,
  profileChoices,
  profileNames,
  onSave,
  onCancel,
}: PresetEditorFormProps) {
  const defaultProfileId = useMemo(
    () =>
      profileChoices.find(c => c.available)?.profile.id ??
      profileChoices[0]?.profile.id ??
      "",
    [profileChoices],
  );

  const [draft, setDraft] = useState<PresetDraft>(() =>
    initialPreset
      ? presetToDraft(initialPreset)
      : createDefaultPresetDraft("solo", defaultProfileId),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => validatePreset(draft), [draft]);
  const diagram = useMemo(
    () => buildTopologyDiagram(draft, { profileNames }),
    [draft, profileNames],
  );

  function handleTopologyChange(nextTopology: Topology) {
    const template = createDefaultPresetDraft(nextTopology, defaultProfileId);
    setDraft(prev => ({
      ...template,
      ...(prev.id ? { id: prev.id } : {}),
      name: prev.name,
    }));
  }

  function handleUpdateRole(index: number, patch: Partial<PresetRole>) {
    setDraft(prev => ({
      ...prev,
      roles: prev.roles.map((role, i) => (i === index ? { ...role, ...patch } : role)),
    }));
  }

  function handleAddRole() {
    const nextRole: PresetRole =
      draft.topology === "lead_workers"
        ? {
            role: "worker",
            profileId: defaultProfileId,
            access: "rw",
            isolation: "worktree",
          }
        : draft.topology === "roundtable"
          ? {
              role: "participant",
              profileId: defaultProfileId,
              access: "ro",
              isolation: "snapshot",
            }
          : {
              role: "participant",
              profileId: defaultProfileId,
              access: "rw",
              isolation: "none",
            };

    setDraft(prev => ({ ...prev, roles: [...prev.roles, nextRole] }));
  }

  function handleRemoveRole(index: number) {
    setDraft(prev => ({
      ...prev,
      roles: prev.roles.filter((_, i) => i !== index),
    }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!validation.valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(buildCreatePresetPayload(draft), initialPreset?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save preset");
    } finally {
      setSaving(false);
    }
  }

  const allowedRoles = ROLE_OPTIONS_BY_TOPOLOGY[draft.topology];

  return (
    <form className="preset-editor" onSubmit={event => void handleSubmit(event)}>
      <div className="preset-editor-head">
        <h3>{initialPreset ? `Edit preset: ${initialPreset.name}` : "New custom preset"}</h3>
      </div>

      <div className="form-grid-2">
        <div className="field">
          <label htmlFor="preset-name-input">Preset name</label>
          <input
            id="preset-name-input"
            type="text"
            className="input"
            value={draft.name}
            onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))}
            placeholder="e.g. Architecture roundtable"
          />
        </div>

        <div className="field">
          <label htmlFor="preset-topology-select">Topology</label>
          <select
            id="preset-topology-select"
            className="select select-full"
            value={draft.topology}
            onChange={event => handleTopologyChange(event.target.value as Topology)}
          >
            <option value="solo">Solo (side by side)</option>
            <option value="lead_workers">Lead–Workers (delegate + worktrees)</option>
            <option value="roundtable">Roundtable (rounds + synthesizer)</option>
          </select>
        </div>
      </div>

      {draft.topology === "roundtable" && (
        <div className="field">
          <label htmlFor="preset-rounds-input">Rounds (1–5)</label>
          <input
            id="preset-rounds-input"
            type="number"
            min={1}
            max={5}
            step={1}
            className="input input-narrow"
            value={draft.rounds ?? 2}
            onChange={event =>
              setDraft(prev => ({
                ...prev,
                rounds: event.target.value === "" ? undefined : Number(event.target.value),
              }))
            }
          />
        </div>
      )}

      {draft.topology === "lead_workers" && (
        <div className="field">
          <label htmlFor="preset-concurrency-input">Max concurrent workers</label>
          <input
            id="preset-concurrency-input"
            type="number"
            min={1}
            step={1}
            className="input input-narrow"
            value={draft.maxConcurrentWorkers ?? ""}
            onChange={event =>
              setDraft(prev => ({
                ...prev,
                maxConcurrentWorkers:
                  event.target.value === "" ? undefined : Number(event.target.value),
              }))
            }
            placeholder="Optional (e.g. 2)"
          />
        </div>
      )}

      <TopologyDiagramView diagram={diagram} />

      <div className="field">
        <div className="field-header">
          <span>Roles ({draft.roles.length})</span>
          <button type="button" className="btn btn-sm btn-subtle" onClick={handleAddRole}>
            + Add role
          </button>
        </div>

        <div className="preset-roles-list">
          {draft.roles.map((role, index) => (
            <div key={index} className="preset-role-row">
              <select
                className="select"
                value={role.role}
                aria-label={`Role ${index + 1} type`}
                onChange={event =>
                  handleUpdateRole(index, {
                    role: event.target.value as PresetRole["role"],
                  })
                }
              >
                {allowedRoles.map(roleOpt => (
                  <option key={roleOpt} value={roleOpt}>
                    {roleOpt}
                  </option>
                ))}
              </select>

              <select
                className="select select-grow"
                value={role.profileId}
                aria-label={`Role ${index + 1} profile`}
                onChange={event => handleUpdateRole(index, { profileId: event.target.value })}
              >
                <option value="" disabled>
                  Select profile…
                </option>
                {profileChoices.map(choice => (
                  <option
                    key={choice.profile.id}
                    value={choice.profile.id}
                    disabled={!choice.available}
                  >
                    {choice.profile.name}
                    {!choice.available
                      ? ` (unavailable${choice.unavailableReason ? `: ${choice.unavailableReason}` : ""})`
                      : ""}
                  </option>
                ))}
                {role.profileId &&
                  !profileChoices.some(c => c.profile.id === role.profileId) && (
                    <option value={role.profileId}>{role.profileId}</option>
                  )}
              </select>

              <select
                className="select select-compact"
                value={role.access}
                aria-label={`Role ${index + 1} access`}
                onChange={event =>
                  handleUpdateRole(index, {
                    access: event.target.value as PresetRole["access"],
                  })
                }
              >
                <option value="ro">ro</option>
                <option value="rw">rw</option>
              </select>

              <select
                className="select select-compact"
                value={role.isolation}
                aria-label={`Role ${index + 1} isolation`}
                onChange={event =>
                  handleUpdateRole(index, {
                    isolation: event.target.value as PresetRole["isolation"],
                  })
                }
              >
                <option value="none">none</option>
                <option value="worktree">worktree</option>
                <option value="snapshot">snapshot</option>
              </select>

              <button
                type="button"
                className="btn-icon"
                onClick={() => handleRemoveRole(index)}
                aria-label={`Remove role ${index + 1}`}
                title="Remove role"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      {validation.errors.length > 0 && (
        <ul className="validation-list" role="alert">
          {validation.errors.map(err => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      {error && <div className="inline-error" role="alert">{error}</div>}

      <div className="modal-footer">
        <button type="button" className="btn btn-subtle" onClick={onCancel}>
          Back
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!validation.valid || saving}
        >
          {saving ? "Saving…" : initialPreset ? "Save preset" : "Create preset"}
        </button>
      </div>
    </form>
  );
}
