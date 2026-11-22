import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  CreatePresetRequest,
  Preset,
  Profile,
  Project,
  PublicProfile,
  Run,
} from "@ygg/protocol";
import { deriveProfileChoices, type AgentCatalogEntry } from "../state/catalog.js";
import {
  buildRunOverrides,
  buildTopologyDiagram,
  getTopologyLabel,
  isReadOnlyPreset,
  type CreateRunPayload,
} from "../state/orchestration.js";
import { PresetEditorForm } from "./PresetEditorForm.js";
import { TopologyDiagramView } from "./TopologyDiagramView.js";

type RunLauncherDialogProps = {
  project: Project;
  presets: readonly Preset[];
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  loadingPresets: boolean;
  presetsUnavailable: boolean;
  presetsError: string | null;
  onRefreshPresets: () => void;
  onCreatePreset: (payload: CreatePresetRequest) => Promise<Preset>;
  onUpdatePreset: (id: string, payload: Partial<CreatePresetRequest>) => Promise<Preset>;
  onDeletePreset: (id: string) => Promise<void>;
  onStartRun: (payload: CreateRunPayload) => Promise<Run>;
  onClose: () => void;
};

export function RunLauncherDialog({
  project,
  presets,
  profiles,
  agents,
  loadingPresets,
  presetsUnavailable,
  presetsError,
  onRefreshPresets,
  onCreatePreset,
  onUpdatePreset,
  onDeletePreset,
  onStartRun,
  onClose,
}: RunLauncherDialogProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(presets[0]?.id ?? "");
  const [editorMode, setEditorMode] = useState<"none" | "create" | "edit">("none");
  const [roleProfileIds, setRoleProfileIds] = useState<string[]>([]);
  const [rounds, setRounds] = useState<number | undefined>(undefined);
  const [maxConcurrentWorkers, setMaxConcurrentWorkers] = useState<number | undefined>(undefined);
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingPreset, setDeletingPreset] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profileChoices = useMemo(
    () => deriveProfileChoices(profiles, agents),
    [profiles, agents],
  );
  const profileNames = useMemo(
    () => new Map(profiles.map(p => [p.id, p.name])),
    [profiles],
  );

  useEffect(() => {
    if (presets.length === 0) {
      setSelectedPresetId("");
      return;
    }
    if (!presets.some(p => p.id === selectedPresetId)) {
      setSelectedPresetId(presets[0]?.id ?? "");
    }
  }, [presets, selectedPresetId]);

  const selectedPreset = useMemo(
    () => presets.find(p => p.id === selectedPresetId),
    [presets, selectedPresetId],
  );

  useEffect(() => {
    if (!selectedPreset) {
      setRoleProfileIds([]);
      setRounds(undefined);
      setMaxConcurrentWorkers(undefined);
      return;
    }
    setRoleProfileIds(selectedPreset.roles.map(r => r.profileId));
    setRounds(selectedPreset.rounds);
    setMaxConcurrentWorkers(selectedPreset.maxConcurrentWorkers);
    setError(null);
  }, [selectedPreset]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const effectivePresetPreview = useMemo(() => {
    if (!selectedPreset) return null;
    return {
      topology: selectedPreset.topology,
      roles: selectedPreset.roles.map((role, idx) => ({
        ...role,
        profileId: roleProfileIds[idx] ?? role.profileId,
      })),
      rounds,
      maxConcurrentWorkers,
    };
  }, [selectedPreset, roleProfileIds, rounds, maxConcurrentWorkers]);

  const diagram = useMemo(
    () =>
      effectivePresetPreview
        ? buildTopologyDiagram(effectivePresetPreview, { profileNames })
        : null,
    [effectivePresetPreview, profileNames],
  );

  const overrideValidationError = useMemo(() => {
    if (!selectedPreset) return null;
    if (selectedPreset.topology === "roundtable" && rounds !== undefined) {
      if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) {
        return "Rounds must be a whole number between 1 and 5.";
      }
    }
    if (selectedPreset.topology === "lead_workers" && maxConcurrentWorkers !== undefined) {
      if (!Number.isInteger(maxConcurrentWorkers) || maxConcurrentWorkers < 1) {
        return "Max concurrent workers must be a whole number of at least 1.";
      }
    }
    return null;
  }, [selectedPreset, rounds, maxConcurrentWorkers]);

  async function handleSavePreset(payload: CreatePresetRequest, existingId?: string) {
    const saved = existingId
      ? await onUpdatePreset(existingId, payload)
      : await onCreatePreset(payload);
    setSelectedPresetId(saved.id);
    setEditorMode("none");
  }

  async function handleDeletePreset() {
    if (!selectedPreset || deletingPreset || isReadOnlyPreset(selectedPreset.id)) return;
    setDeletingPreset(true);
    setError(null);
    try {
      await onDeletePreset(selectedPreset.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete preset");
    } finally {
      setDeletingPreset(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedPreset || !prompt.trim() || submitting || overrideValidationError) return;
    setSubmitting(true);
    setError(null);
    try {
      const overrides = buildRunOverrides(selectedPreset, {
        roleProfileIds,
        rounds,
        maxConcurrentWorkers,
      });
      await onStartRun({
        projectId: project.id,
        presetId: selectedPreset.id,
        prompt: prompt.trim(),
        ...(overrides ? { overrides } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start run");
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
      <div
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="run-launcher-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="run-launcher-title">New run</h2>
            <p className="modal-subtitle">
              {project.name} · Choose how agents collaborate, override roles, and launch.
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={onRefreshPresets}
              disabled={loadingPresets}
            >
              {loadingPresets ? "Loading…" : "Refresh"}
            </button>
            <button type="button" className="btn-icon" onClick={onClose} aria-label="Close dialog">
              ×
            </button>
          </div>
        </div>

        <div className="modal-body">
          {presetsUnavailable && (
            <div className="inline-notice">
              Run engine / presets endpoint is not available yet on this server.
            </div>
          )}
          {presetsError && <div className="inline-error">{presetsError}</div>}

          {editorMode !== "none" ? (
            <PresetEditorForm
              initialPreset={editorMode === "edit" ? selectedPreset : undefined}
              profileChoices={profileChoices}
              profileNames={profileNames}
              onSave={handleSavePreset}
              onCancel={() => setEditorMode("none")}
            />
          ) : (
            <form className="run-launcher-form" onSubmit={event => void handleSubmit(event)}>
              <div className="field">
                <div className="field-header">
                  <span>Preset</span>
                  <div className="preset-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-subtle"
                      onClick={() => setEditorMode("create")}
                    >
                      + New preset
                    </button>
                    {selectedPreset && !isReadOnlyPreset(selectedPreset.id) && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-subtle"
                          onClick={() => setEditorMode("edit")}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-subtle"
                          disabled={deletingPreset}
                          onClick={() => void handleDeletePreset()}
                        >
                          {deletingPreset ? "Deleting…" : "Delete"}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {presets.length === 0 ? (
                  <p className="empty-list-note">
                    {loadingPresets
                      ? "Loading presets…"
                      : presetsUnavailable
                        ? "Engine not available yet — no presets loaded."
                        : "No presets yet. Create a custom preset to start a run."}
                  </p>
                ) : (
                  <div className="preset-picker" role="radiogroup" aria-label="Orchestration presets">
                    {presets.map(preset => {
                      const isSelected = preset.id === selectedPresetId;
                      return (
                        <label
                          key={preset.id}
                          className={`preset-card ${isSelected ? "is-selected" : ""}`}
                        >
                          <input
                            type="radio"
                            name="preset"
                            value={preset.id}
                            checked={isSelected}
                            onChange={() => setSelectedPresetId(preset.id)}
                          />
                          <div className="preset-card-body">
                            <div className="preset-card-top">
                              <span className="preset-card-name">{preset.name}</span>
                              <span className="topology-pill" data-topology={preset.topology}>
                                {getTopologyLabel(preset.topology)}
                              </span>
                            </div>
                            <div className="preset-card-meta">
                              {preset.roles.length} role{preset.roles.length === 1 ? "" : "s"}
                              {preset.topology === "roundtable" && preset.rounds !== undefined
                                ? ` · ${preset.rounds} round${preset.rounds === 1 ? "" : "s"}`
                                : ""}
                              {preset.topology === "lead_workers" &&
                              preset.maxConcurrentWorkers !== undefined
                                ? ` · max ${preset.maxConcurrentWorkers} workers`
                                : ""}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedPreset && diagram && (
                <>
                  <TopologyDiagramView diagram={diagram} />

                  <div className="field">
                    <span className="field-label-text">Role profile overrides</span>
                    <div className="override-roles-list">
                      {selectedPreset.roles.map((role, idx) => (
                        <div key={`${role.role}-${idx}`} className="override-role-row">
                          <span className="role-badge" data-role={role.role}>
                            {role.role}
                          </span>
                          <select
                            className="select select-grow"
                            value={roleProfileIds[idx] ?? role.profileId}
                            aria-label={`Profile for ${role.role} ${idx + 1}`}
                            onChange={event => {
                              const nextValue = event.target.value;
                              setRoleProfileIds(prev => {
                                const copy = [...prev];
                                copy[idx] = nextValue;
                                return copy;
                              });
                            }}
                          >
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
                            {!profileChoices.some(
                              c => c.profile.id === (roleProfileIds[idx] ?? role.profileId),
                            ) && (
                              <option value={roleProfileIds[idx] ?? role.profileId}>
                                {roleProfileIds[idx] ?? role.profileId}
                              </option>
                            )}
                          </select>
                          <span className="meta-pill">{role.access}</span>
                          <span className="meta-pill">{role.isolation}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {selectedPreset.topology === "roundtable" && (
                    <div className="field">
                      <label htmlFor="run-rounds-override">Rounds (1–5)</label>
                      <input
                        id="run-rounds-override"
                        type="number"
                        min={1}
                        max={5}
                        step={1}
                        className="input input-narrow"
                        value={rounds ?? ""}
                        onChange={event =>
                          setRounds(
                            event.target.value === "" ? undefined : Number(event.target.value),
                          )
                        }
                      />
                    </div>
                  )}

                  {selectedPreset.topology === "lead_workers" && (
                    <div className="field">
                      <label htmlFor="run-concurrency-override">Max concurrent workers</label>
                      <input
                        id="run-concurrency-override"
                        type="number"
                        min={1}
                        step={1}
                        className="input input-narrow"
                        value={maxConcurrentWorkers ?? ""}
                        onChange={event =>
                          setMaxConcurrentWorkers(
                            event.target.value === "" ? undefined : Number(event.target.value),
                          )
                        }
                        placeholder="Default"
                      />
                    </div>
                  )}
                </>
              )}

              <div className="field">
                <label htmlFor="run-prompt-input">Prompt</label>
                <textarea
                  id="run-prompt-input"
                  className="prompt-input run-prompt-textarea"
                  rows={4}
                  value={prompt}
                  onChange={event => setPrompt(event.target.value)}
                  placeholder="Describe the task or question for this run…"
                />
              </div>

              {overrideValidationError && (
                <div className="inline-error" role="alert">
                  {overrideValidationError}
                </div>
              )}
              {error && (
                <div className="inline-error" role="alert">
                  {error}
                </div>
              )}

              <div className="modal-footer">
                <button type="button" className="btn btn-subtle" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    !selectedPreset ||
                    !prompt.trim() ||
                    submitting ||
                    Boolean(overrideValidationError)
                  }
                >
                  {submitting ? "Starting…" : "Start run"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
