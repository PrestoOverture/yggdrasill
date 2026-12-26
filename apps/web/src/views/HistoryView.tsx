import { useMemo, useState } from "react";
import type { AgentEvent, Run } from "@ygg/protocol";
import { stripControlCodes } from "../state/terminal-text.js";
import { STRINGS } from "../i18n/strings.js";
import { formatBoardTimestamp } from "../state/board.js";
import { getRunStatusBadge, getTopologyLabel } from "../state/orchestration.js";
import {
  getHistoryEventPresentation,
  partitionHistorySessions,
  type ManagedM8SessionRole,
  type SessionViewModel,
} from "../state/viewModels.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";

type HistoryViewProps = {
  sessions: readonly SessionViewModel[];
  runs: readonly Run[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  coordinatorSessionId?: string | null;
  workItemSessionIds?: ReadonlySet<string>;
};

function SessionHistorySplit({
  entries,
  timelines,
}: {
  entries: readonly { vm: SessionViewModel; managedRole?: ManagedM8SessionRole }[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
}) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    entries[0]?.vm.session.id ?? null,
  );

  const selectedEntry =
    entries.find(entry => entry.vm.session.id === selectedSessionId) ?? entries[0] ?? null;

  return (
    <div className="m8-history-split">
      <ul className="m8-history-list">
        {entries.map(({ vm, managedRole }) => (
          <li key={vm.session.id}>
            <button
              type="button"
              className={`m8-history-item ${
                selectedEntry?.vm.session.id === vm.session.id ? "is-active" : ""
              }`}
              onClick={() => setSelectedSessionId(vm.session.id)}
            >
              <div className="m8-history-item-title">{vm.title}</div>
              <div className="m8-history-item-meta">
                {managedRole && (
                  <span className="meta-pill" data-managed-role={managedRole}>
                    {managedRole === "coordinator"
                      ? STRINGS.settings.managedRoleCoordinator
                      : STRINGS.settings.managedRoleWorker}
                  </span>
                )}
                <span className="meta-pill">{vm.agentName}</span>
                <span className="meta-pill">{vm.statusBadge.label}</span>
                <span>{formatBoardTimestamp(vm.session.createdAt)}</span>
              </div>
            </button>
          </li>
        ))}
      </ul>

      {selectedEntry && (
        <div className="m8-history-detail">
          <div className="m8-history-detail-head">
            <strong>{selectedEntry.vm.title}</strong>
            <span className="meta-pill">{selectedEntry.vm.statusBadge.label}</span>
          </div>
          <div className="m8-history-timeline">
            {selectedEntry.vm.items.length === 0 ? (
              <p className="muted-note">
                {(timelines.get(selectedEntry.vm.session.id) ?? []).length === 0
                  ? "No recorded session events."
                  : "Session events folded empty."}
              </p>
            ) : (
              selectedEntry.vm.items.map(item => {
                const presentation = getHistoryEventPresentation(selectedEntry.vm.session, item, {
                  managedRole: selectedEntry.managedRole ?? null,
                });
                return (
                  <div
                    key={item.key}
                    className="m8-history-event"
                    data-history-event-kind={presentation.kindCode}
                  >
                    <span className="meta-pill">{presentation.label}</span>
                    {"text" in item && <span className="m8-history-event-text">{stripControlCodes(item.text)}</span>}
                    {"title" in item && item.title && (
                      <span className="m8-history-event-text">{stripControlCodes(item.title)}</span>
                    )}
                    {"message" in item && (
                      <div className="m8-history-event-text">
                        {stripControlCodes(item.message)}
                        {item.quota && <AgentQuotaHint {...item.quota} />}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function HistoryView({
  sessions,
  runs,
  timelines,
  coordinatorSessionId = null,
  workItemSessionIds,
}: HistoryViewProps) {
  const { managedSessions, legacySessions } = useMemo(
    () =>
      partitionHistorySessions(sessions, {
        coordinatorSessionId,
        workItemSessionIds,
      }),
    [sessions, coordinatorSessionId, workItemSessionIds],
  );

  const legacyEntries = useMemo(
    () => legacySessions.map(vm => ({ vm })),
    [legacySessions],
  );

  return (
    <div className="m8-history-view">
      <div className="m8-history-grid">
        {managedSessions.length > 0 && (
          <section
            className="m8-history-section"
            aria-label={STRINGS.settings.managedSessionsTitle}
            data-history-group="managed"
          >
            <h3>
              {STRINGS.settings.managedSessionsTitle} ({managedSessions.length})
            </h3>
            <p className="muted-note">{STRINGS.settings.managedSessionsNotice}</p>
            <SessionHistorySplit entries={managedSessions} timelines={timelines} />
          </section>
        )}

        <section
          className="m8-history-section"
          aria-label={STRINGS.settings.legacySessionsTitle}
          data-history-group="legacy"
        >
          <h3>
            {STRINGS.settings.legacySessionsTitle} ({legacySessions.length})
          </h3>
          <p className="muted-note">{STRINGS.settings.historyNotice}</p>
          {legacySessions.length === 0 ? (
            <p className="muted-note">{STRINGS.settings.noLegacySessions}</p>
          ) : (
            <SessionHistorySplit entries={legacyEntries} timelines={timelines} />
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
