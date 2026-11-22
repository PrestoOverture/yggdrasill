import { useMemo, useState } from "react";
import type { AgentEvent, Preset, Run } from "@ygg/protocol";
import {
  deriveLeadWorkersViewModel,
  deriveRoundtableViewModel,
  getRunStatusBadge,
  getTopologyLabel,
  type WorktreeActionResult,
} from "../state/orchestration.js";
import type { SessionViewModel } from "../state/viewModels.js";
import { SessionPane } from "./SessionPane.js";

type RunsViewProps = {
  runs: readonly Run[];
  presets: readonly Preset[];
  sessionsById: ReadonlyMap<string, SessionViewModel>;
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
  hasProject: boolean;
  loading: boolean;
  runsUnavailable: boolean;
  runsError: string | null;
  onRefreshRuns: () => void;
  onOpenAddProject: () => void;
  onOpenNewRun: () => void;
  onCancelRun: (runId: string) => Promise<void>;
  onMergeWorktree: (worktreeId: string) => Promise<WorktreeActionResult>;
  onDiscardWorktree: (worktreeId: string) => Promise<WorktreeActionResult>;
  onPrompt: (sessionId: string, text: string) => Promise<void>;
  onSetMode: (sessionId: string, modeId: string) => Promise<void>;
  onCancelSession: (sessionId: string) => Promise<void>;
  onResumeSession: (sessionId: string) => Promise<void>;
  onCloseSession: (sessionId: string) => Promise<void>;
  onResolveApproval: (sessionId: string, requestId: string, optionId: string | null) => Promise<void>;
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function RunsView({
  runs,
  presets,
  sessionsById,
  timelines,
  selectedRunId,
  onSelectRun,
  hasProject,
  loading,
  runsUnavailable,
  runsError,
  onRefreshRuns,
  onOpenAddProject,
  onOpenNewRun,
  onCancelRun,
  onMergeWorktree,
  onDiscardWorktree,
  onPrompt,
  onSetMode,
  onCancelSession,
  onResumeSession,
  onCloseSession,
  onResolveApproval,
}: RunsViewProps) {
  const [cancellingRunId, setCancellingRunId] = useState<string | null>(null);
  const [runActionError, setRunActionError] = useState<string | null>(null);
  const [busyWorktrees, setBusyWorktrees] = useState<Record<string, "merge" | "discard">>({});
  const [worktreeResults, setWorktreeResults] = useState<Record<string, WorktreeActionResult>>({});

  const presetById = useMemo(
    () => new Map(presets.map(preset => [preset.id, preset])),
    [presets],
  );

  const activeRun = useMemo(() => {
    if (runs.length === 0) return null;
    return runs.find(r => r.id === selectedRunId) ?? runs[0] ?? null;
  }, [runs, selectedRunId]);

  const activePreset = activeRun ? presetById.get(activeRun.presetId) : undefined;

  const leadWorkersVm = useMemo(
    () =>
      activeRun && activeRun.topology === "lead_workers"
        ? deriveLeadWorkersViewModel(activeRun, sessionsById)
        : null,
    [activeRun, sessionsById],
  );

  const roundtableVm = useMemo(
    () =>
      activeRun && activeRun.topology === "roundtable"
        ? deriveRoundtableViewModel(activeRun, sessionsById, timelines, activePreset)
        : null,
    [activeRun, sessionsById, timelines, activePreset],
  );

  if (!hasProject) {
    return (
      <div className="empty-workspace">
        <h2>No project selected</h2>
        <p>Add a local Git repository to launch and monitor orchestration runs.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenAddProject}>
          + Add project
        </button>
      </div>
    );
  }

  if (runs.length === 0) {
    return (
      <div className="empty-workspace">
        <h2>{runsUnavailable ? "Run engine not available yet" : "No runs in this project"}</h2>
        <p>
          {runsUnavailable
            ? "The server returned 501/404 for /api/runs. Start a run once the orchestration engine is active."
            : "Launch a solo, lead–workers, or roundtable run to coordinate multiple agents."}
        </p>
        {runsError && <div className="inline-error">{runsError}</div>}
        <div className="empty-workspace-actions">
          <button type="button" className="btn btn-primary" onClick={onOpenNewRun}>
            + New run
          </button>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={onRefreshRuns}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>
    );
  }

  async function handleCancel(runId: string) {
    setCancellingRunId(runId);
    setRunActionError(null);
    try {
      await onCancelRun(runId);
    } catch (err) {
      setRunActionError(err instanceof Error ? err.message : "Failed to cancel run");
    } finally {
      setCancellingRunId(null);
    }
  }

  async function handleWorktreeAction(worktreeId: string, action: "merge" | "discard") {
    setBusyWorktrees(prev => ({ ...prev, [worktreeId]: action }));
    try {
      const result =
        action === "merge"
          ? await onMergeWorktree(worktreeId)
          : await onDiscardWorktree(worktreeId);
      setWorktreeResults(prev => ({ ...prev, [worktreeId]: result }));
    } finally {
      setBusyWorktrees(prev => {
        const copy = { ...prev };
        delete copy[worktreeId];
        return copy;
      });
    }
  }

  const activeStatusBadge = activeRun ? getRunStatusBadge(activeRun.status) : null;

  return (
    <div className="runs-view">
      <aside className="runs-sidebar" aria-label="Project runs">
        <div className="runs-sidebar-header">
          <strong>Runs ({runs.length})</strong>
          <div className="runs-sidebar-actions">
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={onRefreshRuns}
              disabled={loading}
            >
              {loading ? "…" : "Refresh"}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onOpenNewRun}>
              + New
            </button>
          </div>
        </div>

        {runsUnavailable && (
          <div className="runs-sidebar-notice">Engine not available yet</div>
        )}
        {runsError && <div className="inline-error">{runsError}</div>}

        <ul className="runs-list">
          {runs.map(run => {
            const badge = getRunStatusBadge(run.status);
            const isSelected = activeRun?.id === run.id;
            return (
              <li key={run.id}>
                <button
                  type="button"
                  className={`run-list-item ${isSelected ? "is-selected" : ""}`}
                  onClick={() => onSelectRun(run.id)}
                >
                  <div className="run-list-top">
                    <span className="topology-pill" data-topology={run.topology}>
                      {getTopologyLabel(run.topology)}
                    </span>
                    <span className="status-badge" data-tone={badge.tone}>
                      <span className="status-dot" aria-hidden="true" />
                      {badge.label}
                    </span>
                  </div>
                  <div className="run-list-prompt" title={run.prompt}>
                    {run.prompt}
                  </div>
                  <div className="run-list-meta">
                    <span>
                      {run.sessionIds.length} session{run.sessionIds.length === 1 ? "" : "s"}
                    </span>
                    <span>{formatTime(run.createdAt)}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {activeRun && activeStatusBadge && (
        <section className="run-detail" aria-label="Run details">
          <header className="run-detail-header">
            <div className="run-detail-meta">
              <div className="run-detail-badges">
                <span className="topology-pill" data-topology={activeRun.topology}>
                  {getTopologyLabel(activeRun.topology)}
                </span>
                <span className="status-badge" data-tone={activeStatusBadge.tone}>
                  <span className="status-dot" aria-hidden="true" />
                  {activeStatusBadge.label}
                </span>
                {activePreset && <span className="meta-pill">{activePreset.name}</span>}
                <span className="meta-pill">{formatTime(activeRun.createdAt)}</span>
              </div>
              <p className="run-detail-prompt">{activeRun.prompt}</p>
            </div>

            {activeRun.status === "running" && (
              <button
                type="button"
                className="btn btn-sm btn-danger-subtle"
                disabled={cancellingRunId === activeRun.id}
                onClick={() => void handleCancel(activeRun.id)}
              >
                {cancellingRunId === activeRun.id ? "Cancelling…" : "Cancel run"}
              </button>
            )}
          </header>

          {runActionError && (
            <div className="inline-error run-action-error" role="alert">
              <span>{runActionError}</span>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setRunActionError(null)}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          <div className="run-detail-body">
            {activeRun.topology === "lead_workers" && leadWorkersVm && (
              <div className="lead-workers-layout">
                <div className="lead-section">
                  <div className="section-label">Lead</div>
                  {leadWorkersVm.lead ? (
                    <div className="lead-pane-wrap">
                      <SessionPane
                        vm={leadWorkersVm.lead}
                        onPrompt={onPrompt}
                        onSetMode={onSetMode}
                        onCancel={onCancelSession}
                        onResume={onResumeSession}
                        onClose={onCloseSession}
                        onResolveApproval={onResolveApproval}
                      />
                    </div>
                  ) : (
                    <div className="run-missing-pane">
                      Waiting for lead session{leadWorkersVm.leadSessionId ? ` (${leadWorkersVm.leadSessionId})` : ""}…
                    </div>
                  )}
                </div>

                <div className="workers-section">
                  <div className="section-label">
                    Workers ({leadWorkersVm.workers.length})
                  </div>
                  {leadWorkersVm.workers.length === 0 ? (
                    <p className="muted-note">No worker sessions delegated yet.</p>
                  ) : (
                    <div className="workers-grid">
                      {leadWorkersVm.workers.map(worker => {
                        const wtId = worker.worktreeId;
                        const wtBusy = wtId ? busyWorktrees[wtId] : undefined;
                        const wtResult = wtId ? worktreeResults[wtId] : undefined;

                        return (
                          <div key={worker.sessionId} className="worker-card">
                            {wtId && (
                              <div className="worktree-bar">
                                <div className="worktree-bar-top">
                                  <span className="worktree-id">
                                    Worktree <code>{wtId}</code>
                                  </span>
                                  <div className="worktree-actions">
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-primary"
                                      disabled={
                                        wtBusy !== undefined ||
                                        wtResult?.merged === true ||
                                        wtResult?.discarded === true
                                      }
                                      onClick={() => void handleWorktreeAction(wtId, "merge")}
                                    >
                                      {wtBusy === "merge"
                                        ? "Merging…"
                                        : wtResult?.merged
                                          ? "Merged"
                                          : "Merge"}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-danger-subtle"
                                      disabled={
                                        wtBusy !== undefined ||
                                        wtResult?.merged === true ||
                                        wtResult?.discarded === true
                                      }
                                      onClick={() => void handleWorktreeAction(wtId, "discard")}
                                    >
                                      {wtBusy === "discard"
                                        ? "Discarding…"
                                        : wtResult?.discarded
                                          ? "Discarded"
                                          : "Discard"}
                                    </button>
                                  </div>
                                </div>

                                {wtResult && (
                                  <div
                                    className={`worktree-result ${wtResult.ok ? "is-ok" : "is-error"}`}
                                    role={wtResult.ok ? "status" : "alert"}
                                  >
                                    <div>
                                      {wtResult.message ??
                                        (wtResult.merged
                                          ? "Worktree merged into current branch."
                                          : wtResult.discarded
                                            ? "Worktree discarded."
                                            : "Worktree action failed.")}
                                    </div>
                                    {wtResult.conflicts.length > 0 && (
                                      <div className="worktree-conflicts">
                                        <strong>Conflict files:</strong>
                                        <ul>
                                          {wtResult.conflicts.map(file => (
                                            <li key={file}>
                                              <code>{file}</code>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="worker-pane-wrap">
                              {worker.vm ? (
                                <SessionPane
                                  vm={worker.vm}
                                  onPrompt={onPrompt}
                                  onSetMode={onSetMode}
                                  onCancel={onCancelSession}
                                  onResume={onResumeSession}
                                  onClose={onCloseSession}
                                  onResolveApproval={onResolveApproval}
                                />
                              ) : (
                                <div className="run-missing-pane">
                                  Session {worker.sessionId} loading…
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeRun.topology === "roundtable" && roundtableVm && (
              <div className="roundtable-layout">
                {roundtableVm.participants.length === 0 ? (
                  <p className="muted-note">Waiting for roundtable participants…</p>
                ) : (
                  <div
                    className="roundtable-columns"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(roundtableVm.participants.length, 4)}, minmax(240px, 1fr))`,
                    }}
                  >
                    {roundtableVm.participants.map(participant => (
                      <div key={participant.sessionId} className="roundtable-column">
                        <div className="roundtable-col-header">
                          <div className="roundtable-col-title">{participant.title}</div>
                          <div className="roundtable-col-meta">
                            <span className="meta-pill">{participant.agentName}</span>
                            {participant.profileName &&
                              participant.profileName !== participant.agentName && (
                                <span className="meta-pill">{participant.profileName}</span>
                              )}
                            {participant.status && (
                              <span className="meta-pill">{participant.status}</span>
                            )}
                          </div>
                        </div>

                        <div className="roundtable-rounds-list">
                          {Array.from(
                            { length: Math.max(roundtableVm.roundCount, participant.rounds.length, 1) },
                            (_, idx) => {
                              const roundData = participant.rounds[idx];
                              return (
                                <div key={idx} className="roundtable-round-card">
                                  <div className="roundtable-round-label">
                                    <span>Round {idx + 1}</span>
                                    {roundData?.streaming && (
                                      <span className="meta-pill">Streaming…</span>
                                    )}
                                  </div>
                                  <div className="roundtable-round-body">
                                    {roundData?.text ? (
                                      roundData.text
                                    ) : (
                                      <span className="muted-note">
                                        {activeRun.status === "running"
                                          ? "Waiting for answer…"
                                          : "No response"}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            },
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="roundtable-synthesis" role="region" aria-label="Roundtable synthesis">
                  <div className="roundtable-synthesis-header">
                    <strong>Synthesis</strong>
                    {roundtableVm.synthesizerSession && (
                      <span className="meta-pill">
                        {roundtableVm.synthesizerSession.profileName ??
                          roundtableVm.synthesizerSession.agentName}
                      </span>
                    )}
                  </div>
                  <div className="roundtable-synthesis-body">
                    {roundtableVm.synthesis ? (
                      roundtableVm.synthesis
                    ) : roundtableVm.synthesizerLiveText ? (
                      roundtableVm.synthesizerLiveText
                    ) : (
                      <span className="muted-note">
                        {activeRun.status === "running"
                          ? "Synthesis will appear here once rounds complete…"
                          : "No synthesis produced."}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeRun.topology === "solo" && (
              <div className="solo-run-grid">
                {activeRun.sessionIds.length === 0 ? (
                  <p className="muted-note">Waiting for session…</p>
                ) : (
                  activeRun.sessionIds.map(sessionId => {
                    const vm = sessionsById.get(sessionId);
                    return (
                      <div key={sessionId} className="solo-pane-wrap">
                        {vm ? (
                          <SessionPane
                            vm={vm}
                            onPrompt={onPrompt}
                            onSetMode={onSetMode}
                            onCancel={onCancelSession}
                            onResume={onResumeSession}
                            onClose={onCloseSession}
                            onResolveApproval={onResolveApproval}
                          />
                        ) : (
                          <div className="run-missing-pane">
                            Session {sessionId} loading…
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
