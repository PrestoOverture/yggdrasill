import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentEvent, Run } from "@ygg/protocol";
import { stripControlCodes } from "../state/terminal-text.js";
import { STRINGS } from "../i18n/strings.js";
import { formatBoardTimestamp } from "../state/board.js";
import { getRunStatusBadge, getTopologyLabel } from "../state/orchestration.js";
import {
  formatHistoryBriefingPreview,
  formatHistorySessionTitle,
  formatHistoryStatusDetail,
  getHistoryEventPresentation,
  getStatusBadge,
  isHistoryBriefingEvent,
  isHistoryTimelineNearNewest,
  partitionHistorySessions,
  resolveSelectedHistorySessionId,
  scrollHistoryTimelineToNewest,
  type ManagedM8SessionRole,
  type SessionViewModel,
} from "../state/viewModels.js";
import { AgentQuotaHint } from "./AgentQuotaHint.js";
import { useUiLocale } from "./LanguageSwitcher.js";

type HistoryViewProps = {
  sessions: readonly SessionViewModel[];
  runs: readonly Run[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  coordinatorSessionId?: string | null;
  workItemSessionIds?: ReadonlySet<string>;
  initialSessionId?: string | null;
};

function SessionHistorySplit({
  entries,
  timelines,
  initialSessionId = null,
}: {
  entries: readonly { vm: SessionViewModel; managedRole?: ManagedM8SessionRole }[];
  timelines: ReadonlyMap<string, readonly AgentEvent[]>;
  initialSessionId?: string | null;
}) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(() =>
    resolveSelectedHistorySessionId(entries, null, initialSessionId),
  );

  const effectiveSessionId = resolveSelectedHistorySessionId(
    entries,
    selectedSessionId,
    initialSessionId,
  );
  const selectedEntry =
    entries.find(entry => entry.vm.session.id === effectiveSessionId) ?? null;

  const detailRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastSessionIdRef = useRef<string | null>(null);
  const jumpedInitialRef = useRef<string | null>(null);

  const activeSessionId = selectedEntry?.vm.session.id ?? null;
  const itemCount = selectedEntry?.vm.items.length ?? 0;

  useLayoutEffect(() => {
    const switched = lastSessionIdRef.current !== activeSessionId;
    lastSessionIdRef.current = activeSessionId;
    if (switched) stickToBottomRef.current = true;
    if (stickToBottomRef.current) {
      scrollHistoryTimelineToNewest(timelineRef.current);
    }
  }, [activeSessionId, itemCount]);

  useEffect(() => {
    if (!initialSessionId || initialSessionId !== activeSessionId) return;
    if (jumpedInitialRef.current === initialSessionId) return;
    jumpedInitialRef.current = initialSessionId;
    detailRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeSessionId, initialSessionId]);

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
              <div className="m8-history-item-title">
                {formatHistorySessionTitle(vm.session.title)}
              </div>
              <div className="m8-history-item-meta">
                {managedRole && (
                  <span className="meta-pill" data-managed-role={managedRole}>
                    {managedRole === "coordinator"
                      ? STRINGS.settings.managedRoleCoordinator
                      : STRINGS.settings.managedRoleWorker}
                  </span>
                )}
                <span className="meta-pill">{vm.agentName}</span>
                <span className="meta-pill">
                  {getStatusBadge(vm.status, vm.statusDetail).label}
                </span>
                <span>{formatBoardTimestamp(vm.session.createdAt)}</span>
              </div>
            </button>
          </li>
        ))}
      </ul>

      {selectedEntry && (
        <div className="m8-history-detail" ref={detailRef}>
          <div className="m8-history-detail-head">
            <strong>{formatHistorySessionTitle(selectedEntry.vm.session.title)}</strong>
            <span className="meta-pill">
              {getStatusBadge(selectedEntry.vm.status, selectedEntry.vm.statusDetail).label}
            </span>
          </div>
          <div
            className="m8-history-timeline"
            ref={timelineRef}
            onScroll={event => {
              stickToBottomRef.current = isHistoryTimelineNearNewest(event.currentTarget);
            }}
          >
            {selectedEntry.vm.items.length === 0 ? (
              <p className="muted-note">
                {(timelines.get(selectedEntry.vm.session.id) ?? []).length === 0
                  ? STRINGS.settings.historyNoEvents
                  : STRINGS.settings.historyEventsFoldedEmpty}
              </p>
            ) : (
              selectedEntry.vm.items.map(item => {
                const presentation = getHistoryEventPresentation(selectedEntry.vm.session, item, {
                  managedRole: selectedEntry.managedRole ?? null,
                });
                const eventKey = `${selectedEntry.vm.session.id}:${item.key}`;

                if (isHistoryBriefingEvent(presentation) && "text" in item) {
                  const cleanText = stripControlCodes(item.text);
                  const preview = formatHistoryBriefingPreview(cleanText);
                  return (
                    <details
                      key={eventKey}
                      className="m8-history-event m8-history-briefing"
                      data-history-event-kind={presentation.kindCode}
                    >
                      <summary className="m8-history-briefing-summary">
                        <span className="meta-pill">{presentation.label}</span>
                        {preview && <span className="m8-history-briefing-preview">{preview}</span>}
                      </summary>
                      <div className="m8-history-event-text m8-history-briefing-body">
                        {cleanText}
                      </div>
                    </details>
                  );
                }

                return (
                  <div
                    key={eventKey}
                    className="m8-history-event"
                    data-history-event-kind={presentation.kindCode}
                  >
                    <span className="meta-pill">{presentation.label}</span>
                    {"text" in item && (
                      <span className="m8-history-event-text">{stripControlCodes(item.text)}</span>
                    )}
                    {"title" in item && item.title && (
                      <span className="m8-history-event-text">{stripControlCodes(item.title)}</span>
                    )}
                    {"detail" in item && item.detail.trim() && (
                      <span className="m8-history-event-text">
                        {stripControlCodes(formatHistoryStatusDetail(item.detail))}
                      </span>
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
  initialSessionId = null,
}: HistoryViewProps) {
  useUiLocale();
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
            <SessionHistorySplit
              entries={managedSessions}
              timelines={timelines}
              initialSessionId={initialSessionId}
            />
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
            <SessionHistorySplit
              entries={legacyEntries}
              timelines={timelines}
              initialSessionId={initialSessionId}
            />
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
