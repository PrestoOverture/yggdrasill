import { useState } from "react";
import type { AgentEvent, Run } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatBoardTimestamp } from "../state/board.js";
import { getRunStatusBadge, getTopologyLabel } from "../state/orchestration.js";
import type { SessionViewModel } from "../state/viewModels.js";

type HistoryViewProps = {
  sessions: readonly SessionViewModel[];
  runs: readonly Run[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
};

export function HistoryView({ sessions, runs, timelines }: HistoryViewProps) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    sessions[0]?.session.id ?? null,
  );

  const selectedSession =
    sessions.find(vm => vm.session.id === selectedSessionId) ?? sessions[0] ?? null;

  return (
    <div className="m8-history-view">
      <p className="muted-note">{STRINGS.settings.historyNotice}</p>

      <div className="m8-history-grid">
        <section className="m8-history-section" aria-label={STRINGS.settings.legacySessionsTitle}>
          <h3>
            {STRINGS.settings.legacySessionsTitle} ({sessions.length})
          </h3>
          {sessions.length === 0 ? (
            <p className="muted-note">{STRINGS.settings.noLegacySessions}</p>
          ) : (
            <div className="m8-history-split">
              <ul className="m8-history-list">
                {sessions.map(vm => (
                  <li key={vm.session.id}>
                    <button
                      type="button"
                      className={`m8-history-item ${
                        selectedSession?.session.id === vm.session.id ? "is-active" : ""
                      }`}
                      onClick={() => setSelectedSessionId(vm.session.id)}
                    >
                      <div className="m8-history-item-title">{vm.title}</div>
                      <div className="m8-history-item-meta">
                        <span className="meta-pill">{vm.agentName}</span>
                        <span className="meta-pill">{vm.statusBadge.label}</span>
                        <span>{formatBoardTimestamp(vm.session.createdAt)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>

              {selectedSession && (
                <div className="m8-history-detail">
                  <div className="m8-history-detail-head">
                    <strong>{selectedSession.title}</strong>
                    <span className="meta-pill">{selectedSession.statusBadge.label}</span>
                  </div>
                  <div className="m8-history-timeline">
                    {selectedSession.items.length === 0 ? (
                      <p className="muted-note">
                        {(timelines.get(selectedSession.session.id) ?? []).length === 0
                          ? "No recorded session events."
                          : "Session events folded empty."}
                      </p>
                    ) : (
                      selectedSession.items.map(item => (
                        <div key={item.key} className="m8-history-event">
                          <span className="meta-pill">{item.kind.replace("_", " ")}</span>
                          {"text" in item && <span>{item.text}</span>}
                          {"title" in item && item.title && <span>{item.title}</span>}
                          {"message" in item && <span>{item.message}</span>}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="m8-history-section" aria-label={STRINGS.settings.legacyRunsTitle}>
          <h3>
            {STRINGS.settings.legacyRunsTitle} ({runs.length})
          </h3>
          {runs.length === 0 ? (
            <p className="muted-note">{STRINGS.settings.noLegacyRuns}</p>
          ) : (
            <ul className="m8-history-list">
              {runs.map(run => {
                const badge = getRunStatusBadge(run.status);
                return (
                  <li key={run.id} className="m8-history-run-card">
                    <div className="m8-history-item-meta">
                      <span className="topology-pill" data-topology={run.topology}>
                        {getTopologyLabel(run.topology)}
                      </span>
                      <span className="meta-pill">{badge.label}</span>
                      <span>{formatBoardTimestamp(run.createdAt)}</span>
                    </div>
                    <div className="m8-history-item-title">{run.prompt}</div>
                    {run.result && <div className="muted-note">{run.result}</div>}
                    {run.error && <div className="inline-error">{run.error}</div>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
