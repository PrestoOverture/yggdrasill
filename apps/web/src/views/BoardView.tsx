import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { Profile, Project, PublicProfile, SampleStatus, SampleView } from "@ygg/protocol";
import type { ApiClient } from "../api/client.js";
import {
  BOARD_CONFLICT_NOTICE,
  BOARD_LAYER_LEGEND,
  BOARD_REFETCH_DEBOUNCE_MS,
  BOARD_STATUS_LEGEND,
  applyOptimisticFeatureMove,
  buildAskAgentPrompt,
  classifyBoardAttention,
  createDebouncedBoardRefetcher,
  deriveActivePulseInfo,
  deriveBoardBreadcrumbs,
  deriveBoardCounts,
  deriveBoardGrid,
  deriveBoardSelection,
  deriveBoardZoomDirection,
  deriveDragDropExpansionSlots,
  deriveRunTestsButtonState,
  deriveSampleCounts,
  deriveUnconfirmedFeatureIds,
  filterCommitsForFeature,
  findDraftSession,
  formatDurationMs,
  formatLastRunFailure,
  formatShortSha,
  getLayerStyle,
  getSampleStatusStyle,
  initialBoardNav,
  reduceBoardNav,
  resolveOptimisticMove,
  type BoardNavAction,
  type BoardNavState,
  type BoardSlot,
  type BoardZoomDirection,
  type FeatureAttention,
  type MatchedCommit,
  type WebBoardView,
  type WebFeatureView,
} from "../state/board.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import type { SessionViewModel } from "../state/viewModels.js";
import type { BoardSignal } from "../state/workspace.js";
import { DraftBoardDialog } from "./DraftBoardDialog.js";

type BoardViewProps = {
  api: ApiClient;
  project: Project | null;
  lastSeq: number;
  profiles: readonly (Profile | PublicProfile)[];
  agents: readonly AgentCatalogEntry[];
  catalogLoading: boolean;
  catalogError: string | null;
  onRefreshCatalog: () => void;
  sessions: readonly SessionViewModel[];
  boardSignal: BoardSignal | null;
  modalOpen: boolean;
  onOpenAddProject: () => void;
  onAskAgent: (promptText: string) => void;
  onJumpToSession: (sessionId: string) => void;
};

type BoardLoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "not_found"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; board: WebBoardView };

type NavWithZoom = {
  nav: BoardNavState;
  zoomDirection: BoardZoomDirection;
};

const initialNavWithZoom: NavWithZoom = {
  nav: initialBoardNav,
  zoomDirection: "none",
};

function reduceNavWithZoom(state: NavWithZoom, action: BoardNavAction): NavWithZoom {
  const nextNav = reduceBoardNav(state.nav, action);
  return {
    nav: nextNav,
    zoomDirection: deriveBoardZoomDirection(state.nav, nextNav),
  };
}

const SAMPLE_STATUS_ORDER: readonly SampleStatus[] = [
  "failed",
  "stale",
  "untested",
  "passed_unfalsified",
];

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getLatestDraftActivity(session: SessionViewModel | null): string {
  if (!session) return "Starting board draft session…";
  for (let i = session.items.length - 1; i >= 0; i -= 1) {
    const item = session.items[i];
    if (item?.kind === "tool_call" && item.status === "in_progress") {
      return item.title;
    }
  }
  if (session.statusDetail) return session.statusDetail;
  if (session.status === "idle") return "Draft turn finished — review the proposed features.";
  if (session.status === "error") return "Draft session reported an error.";
  if (session.status === "awaiting_approval") return "Waiting for approval in Chat mode.";
  return "Inspecting repository and drafting features…";
}

function countCompletedToolCalls(session: SessionViewModel | null): number {
  if (!session) return 0;
  let count = 0;
  for (const item of session.items) {
    if (item.kind === "tool_call" && item.status === "completed") {
      count += 1;
    }
  }
  return count;
}

function StatusPill({ status, label }: { status: SampleStatus; label?: string }) {
  const style = getSampleStatusStyle(status);
  return (
    <span
      className="board-status-pill"
      data-board-status={status}
      data-border-style={style.borderStyle}
      title={style.description}
    >
      {label ?? style.shortLabel}
    </span>
  );
}

function DraftSessionStatusInline({
  session,
  sessionId,
  compact,
  onJumpToSession,
  onDismiss,
}: {
  session: SessionViewModel | null;
  sessionId: string;
  compact?: boolean;
  onJumpToSession: (sessionId: string) => void;
  onDismiss?: () => void;
}) {
  const badge = session?.statusBadge ?? {
    status: "starting" as const,
    label: "Starting",
    tone: "active" as const,
  };
  const title = session?.title ?? "Draft board";
  const activity = getLatestDraftActivity(session);
  const canDismiss =
    Boolean(onDismiss) &&
    session !== null &&
    session.status !== "starting" &&
    session.status !== "running" &&
    session.status !== "awaiting_approval";

  return (
    <div
      className={`board-draft-status ${compact ? "is-compact" : ""}`}
      role="status"
      aria-live="polite"
    >
      <div className="board-draft-status-main">
        <span className="status-badge" data-tone={badge.tone}>
          <span className="status-dot" aria-hidden="true" />
          {badge.label}
        </span>
        <span className="board-draft-status-title">{title}</span>
        <span className="board-draft-status-detail">{activity}</span>
      </div>
      <div className="board-draft-status-actions">
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          onClick={() => onJumpToSession(sessionId)}
        >
          Open in Chat →
        </button>
        {canDismiss && onDismiss && (
          <button
            type="button"
            className="btn-icon"
            onClick={onDismiss}
            aria-label="Dismiss draft status"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

function FeatureCard({
  feature,
  selected,
  attention,
  style,
  draggable,
  isDragging,
  isDropTarget,
  mutationBusy,
  onSelect,
  onConfirm,
  onReject,
  onJumpToSession,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  feature: WebFeatureView;
  selected: boolean;
  attention: FeatureAttention;
  style?: CSSProperties;
  draggable?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  mutationBusy: boolean;
  onSelect: (featureId: string) => void;
  onConfirm: (featureId: string) => void;
  onReject: (featureId: string) => void;
  onJumpToSession: (sessionId: string) => void;
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}) {
  const statusStyle = getSampleStatusStyle(feature.status);
  const sampleCounts = deriveSampleCounts(feature.samples);
  const pulse = deriveActivePulseInfo(feature);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(feature.id);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      draggable={draggable}
      className={[
        "board-card",
        selected ? "is-selected" : "",
        !feature.confirmed ? "is-unconfirmed" : "",
        feature.active ? "is-active" : "",
        isDragging ? "is-dragging" : "",
        isDropTarget ? "is-drop-target" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-board-status={feature.status}
      data-border-style={statusStyle.borderStyle}
      data-attention={attention}
      style={style}
      onClick={() => onSelect(feature.id)}
      onKeyDown={handleKeyDown}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      aria-pressed={selected}
    >
      <div className="board-card-top">
        <span className="board-card-title" title={feature.title}>
          {feature.title}
        </span>
        <StatusPill status={feature.status} />
      </div>

      {(!feature.confirmed || feature.changedSinceSeen || pulse) && (
        <div className="board-card-badges">
          {!feature.confirmed && <span className="board-badge board-badge-draft">draft</span>}
          {feature.changedSinceSeen && (
            <span className="board-badge board-badge-changed">changed since last seen</span>
          )}
          {pulse &&
            (pulse.primarySession ? (
              <button
                type="button"
                className="board-pulse-link"
                draggable={false}
                onClick={event => {
                  event.stopPropagation();
                  onJumpToSession(pulse.primarySession!.sessionId);
                }}
                title="Jump to session in Chat mode"
              >
                <span className="board-pulse-dot" aria-hidden="true" />
                <span>{pulse.label}</span>
              </button>
            ) : (
              <span className="board-badge board-badge-active">
                <span className="board-pulse-dot" aria-hidden="true" />
                <span>{pulse.label}</span>
              </span>
            ))}
        </div>
      )}

      <div className="board-card-footer">
        <div className="board-card-samples" aria-label="Samples by status">
          {sampleCounts.total === 0 ? (
            <span className="board-card-empty-samples">No samples</span>
          ) : (
            SAMPLE_STATUS_ORDER.filter(status => sampleCounts[status] > 0).map(status => {
              const st = getSampleStatusStyle(status);
              return (
                <span
                  key={status}
                  className="board-sample-count"
                  data-board-status={status}
                  data-border-style={st.borderStyle}
                  title={`${sampleCounts[status]} ${st.label.toLowerCase()}`}
                >
                  {sampleCounts[status]} {st.shortLabel.toLowerCase()}
                </span>
              );
            })
          )}
        </div>

        {!feature.confirmed && (
          <div className="board-card-draft-actions" role="group" aria-label="Draft review actions">
            <button
              type="button"
              className="btn btn-sm btn-draft-confirm"
              draggable={false}
              disabled={mutationBusy}
              onClick={event => {
                event.stopPropagation();
                onConfirm(feature.id);
              }}
            >
              Confirm
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              draggable={false}
              disabled={mutationBusy}
              onClick={event => {
                event.stopPropagation();
                onReject(feature.id);
              }}
            >
              Reject
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function FeatureDetailPanel({
  feature,
  commits,
  hasBaseline,
  selectedSampleId,
  zoomDirection,
  mutationBusy,
  onSelectSample,
  onConfirm,
  onReject,
  onJumpToSession,
  onClose,
}: {
  feature: WebFeatureView;
  commits: readonly MatchedCommit[];
  hasBaseline: boolean;
  selectedSampleId: string | null;
  zoomDirection: BoardZoomDirection;
  mutationBusy: boolean;
  onSelectSample: (featureId: string, sampleId: string) => void;
  onConfirm: (featureId: string) => void;
  onReject: (featureId: string) => void;
  onJumpToSession: (sessionId: string) => void;
  onClose: () => void;
}) {
  const statusStyle = getSampleStatusStyle(feature.status);
  const pulse = deriveActivePulseInfo(feature);

  return (
    <aside
      className="board-detail-pane"
      data-zoom-direction={zoomDirection}
      aria-label={`Feature ${feature.title}`}
    >
      <div className="board-detail-header">
        <div className="board-detail-title-group">
          <div className="board-detail-title-row">
            <h2 className="board-detail-title">{feature.title}</h2>
            <StatusPill status={feature.status} label={statusStyle.label} />
          </div>
          <div className="board-card-badges">
            {!feature.confirmed && <span className="board-badge board-badge-draft">draft</span>}
            {feature.changedSinceSeen && (
              <span className="board-badge board-badge-changed">changed since last seen</span>
            )}
            {pulse &&
              (pulse.sessions.length > 0 ? (
                pulse.sessions.map(sessionRef => (
                  <button
                    key={sessionRef.sessionId}
                    type="button"
                    className="board-pulse-link"
                    onClick={() => onJumpToSession(sessionRef.sessionId)}
                    title="Jump to session in Chat mode"
                  >
                    <span className="board-pulse-dot" aria-hidden="true" />
                    <span>being changed by {sessionRef.title}</span>
                  </button>
                ))
              ) : (
                <span className="board-badge board-badge-active">
                  <span className="board-pulse-dot" aria-hidden="true" />
                  <span>{pulse.label}</span>
                </span>
              ))}
            <span className="meta-pill">
              slot ({feature.slot.row}, {feature.slot.col})
            </span>
          </div>
        </div>
        <button
          type="button"
          className="btn-icon"
          onClick={onClose}
          title="Back to Board (Esc)"
          aria-label="Close feature panel"
        >
          ×
        </button>
      </div>

      {!feature.confirmed && (
        <div className="board-detail-draft-bar" role="region" aria-label="Draft verdict">
          <span className="board-detail-draft-label">
            Proposed draft — confirm to pin it on the board or reject to remove it.
          </span>
          <div className="board-detail-draft-actions">
            <button
              type="button"
              className="btn btn-sm btn-draft-confirm"
              disabled={mutationBusy}
              onClick={() => onConfirm(feature.id)}
            >
              Confirm
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              disabled={mutationBusy}
              onClick={() => onReject(feature.id)}
            >
              Reject
            </button>
          </div>
        </div>
      )}

      <div className="board-detail-body">
        {feature.summary && <p className="board-summary">{feature.summary}</p>}

        <div className="board-layer-legend" aria-label="Layer legend">
          <span className="board-legend-label">Layers:</span>
          {BOARD_LAYER_LEGEND.map(layer => (
            <span
              key={layer.layer}
              className={`board-layer-chip ${layer.highlighted ? "is-highlighted" : ""}`}
              data-layer={layer.layer}
              data-border-style={layer.borderStyle}
            >
              {layer.label}
            </span>
          ))}
        </div>

        <section className="board-section">
          <h3 className="board-section-title">Behaviours ({feature.behaviours.length})</h3>
          {feature.behaviours.length === 0 ? (
            <p className="muted-note">No behaviours recorded yet.</p>
          ) : (
            <ul className="board-layer-list">
              {feature.behaviours.map(behaviour => {
                const layerStyle = getLayerStyle(behaviour.layer);
                return (
                  <li
                    key={behaviour.id}
                    className={`board-layer-item ${layerStyle.highlighted ? "is-highlighted" : ""}`}
                    data-layer={behaviour.layer}
                    data-border-style={layerStyle.borderStyle}
                  >
                    <span className="board-layer-text">{behaviour.text}</span>
                    <span className="meta-pill board-layer-tag">{layerStyle.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="board-section">
          <h3 className="board-section-title">Samples ({feature.samples.length})</h3>
          {feature.samples.length === 0 ? (
            <p className="muted-note">No samples attached to this feature.</p>
          ) : (
            <ul className="board-sample-list">
              {feature.samples.map(sample => {
                const layerStyle = getLayerStyle(sample.layer);
                const sampleStatusStyle = getSampleStatusStyle(sample.status);
                const isSelected = selectedSampleId === sample.id;
                return (
                  <li key={sample.id}>
                    <button
                      type="button"
                      className={`board-sample-item board-layer-item ${layerStyle.highlighted ? "is-highlighted" : ""} ${isSelected ? "is-selected" : ""}`}
                      data-layer={sample.layer}
                      data-border-style={layerStyle.borderStyle}
                      onClick={() => onSelectSample(feature.id, sample.id)}
                    >
                      <div className="board-sample-top">
                        <span className="board-sample-text">{sample.text}</span>
                        <div className="board-sample-meta">
                          <span className="meta-pill board-layer-tag">{layerStyle.label}</span>
                          <StatusPill status={sample.status} label={sampleStatusStyle.shortLabel} />
                        </div>
                      </div>
                      {(sample.input !== undefined || sample.output !== undefined) && (
                        <div className="board-sample-io">
                          <span className="board-io-in">{sample.input ?? "—"}</span>
                          <span className="board-io-arrow" aria-hidden="true">
                            →
                          </span>
                          <span className="board-io-out">{sample.output ?? "—"}</span>
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="board-section">
          <h3 className="board-section-title">Paths ({feature.paths.length})</h3>
          {feature.paths.length === 0 ? (
            <p className="muted-note">No paths mapped.</p>
          ) : (
            <div className="board-path-list">
              {feature.paths.map(path => (
                <code key={path} className="loc-chip">
                  {path}
                </code>
              ))}
            </div>
          )}
        </section>

        <section className="board-section">
          <h3 className="board-section-title">
            Commits since last seen ({commits.length})
            <span className="board-section-note">matched by path prefix</span>
          </h3>
          {!hasBaseline ? (
            <p className="muted-note">
              No read baseline yet. Click &ldquo;Mark as read&rdquo; to start tracking changes.
            </p>
          ) : commits.length === 0 ? (
            <p className="muted-note">No commits since last seen touch this feature&apos;s paths.</p>
          ) : (
            <ul className="board-commit-list">
              {commits.map(commit => (
                <li key={commit.sha} className="board-commit-item">
                  <div className="board-commit-row">
                    <code className="board-sha" title={commit.sha}>
                      {formatShortSha(commit.sha)}
                    </code>
                    <span className="board-commit-subject">{commit.subject}</span>
                  </div>
                  <div className="board-commit-files">
                    {commit.matchedFiles.map(file => (
                      <code key={file} className="loc-chip">
                        {file}
                      </code>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}

function SampleDetailPanel({
  feature,
  sample,
  zoomDirection,
  onBackToFeature,
  onAskAgent,
}: {
  feature: WebFeatureView;
  sample: SampleView;
  zoomDirection: BoardZoomDirection;
  onBackToFeature: () => void;
  onAskAgent: () => void;
}) {
  const statusStyle = getSampleStatusStyle(sample.status);
  const layerStyle = getLayerStyle(sample.layer);
  const testFile = sample.test?.file ?? sample.result?.file;
  const testName = sample.test?.name ?? sample.result?.name;

  return (
    <aside
      className="board-detail-pane"
      data-zoom-direction={zoomDirection}
      aria-label={`Sample ${sample.text}`}
    >
      <div className="board-detail-header">
        <div className="board-detail-title-group">
          <button type="button" className="board-back-link" onClick={onBackToFeature}>
            ← {feature.title}
          </button>
          <div className="board-detail-title-row">
            <h2 className="board-detail-title">{sample.text}</h2>
          </div>
          <div className="board-card-badges">
            <StatusPill status={sample.status} label={statusStyle.label} />
            <span
              className={`board-layer-chip ${layerStyle.highlighted ? "is-highlighted" : ""}`}
              data-layer={sample.layer}
              data-border-style={layerStyle.borderStyle}
            >
              {layerStyle.label}
            </span>
          </div>
        </div>

        <button type="button" className="btn btn-primary" onClick={onAskAgent}>
          Ask an agent
        </button>
      </div>

      <div className="board-detail-body">
        {(sample.input !== undefined || sample.output !== undefined) && (
          <section className="board-section">
            <h3 className="board-section-title">Example</h3>
            <div
              className={`board-layer-item board-l2-io ${layerStyle.highlighted ? "is-highlighted" : ""}`}
              data-layer={sample.layer}
              data-border-style={layerStyle.borderStyle}
            >
              <div>
                <span className="board-kv-label">Input</span>
                <div className="board-kv-val">{sample.input ?? "—"}</div>
              </div>
              <span className="board-io-arrow" aria-hidden="true">
                →
              </span>
              <div>
                <span className="board-kv-label">Output</span>
                <div className="board-kv-val">{sample.output ?? "—"}</div>
              </div>
            </div>
          </section>
        )}

        <section className="board-section">
          <h3 className="board-section-title">Test detail</h3>
          <dl className="board-dl">
            <div className="board-dl-row">
              <dt>Status</dt>
              <dd>
                <StatusPill status={sample.status} label={statusStyle.label} />
                <span className="board-status-desc">{statusStyle.description}</span>
              </dd>
            </div>
            <div className="board-dl-row">
              <dt>Test file</dt>
              <dd>
                {testFile ? <code>{testFile}</code> : <span className="muted-note">Not linked</span>}
              </dd>
            </div>
            <div className="board-dl-row">
              <dt>Full test name</dt>
              <dd>
                {testName ? (
                  <code className="board-test-name">{testName}</code>
                ) : (
                  <span className="muted-note">Not linked</span>
                )}
              </dd>
            </div>
            <div className="board-dl-row">
              <dt>Run commit</dt>
              <dd>
                {sample.runCommit ? (
                  <code className="board-sha" title={sample.runCommit}>
                    {formatShortSha(sample.runCommit)}
                  </code>
                ) : (
                  <span className="muted-note">No run recorded</span>
                )}
              </dd>
            </div>
            {sample.result?.durationMs !== undefined && (
              <div className="board-dl-row">
                <dt>Duration</dt>
                <dd>
                  <code>{formatDurationMs(sample.result.durationMs)}</code>
                </dd>
              </div>
            )}
          </dl>
        </section>

        {sample.result?.message && (
          <section className="board-section">
            <h3 className="board-section-title">Failure message</h3>
            <pre className="board-failure-box">{sample.result.message}</pre>
          </section>
        )}
      </div>
    </aside>
  );
}

export function BoardView({
  api,
  project,
  lastSeq,
  profiles,
  agents,
  catalogLoading,
  catalogError,
  onRefreshCatalog,
  sessions,
  boardSignal,
  modalOpen,
  onOpenAddProject,
  onAskAgent,
  onJumpToSession,
}: BoardViewProps) {
  const [loadState, setLoadState] = useState<BoardLoadState>({ kind: "idle" });
  const [{ nav, zoomDirection }, dispatchNav] = useReducer(reduceNavWithZoom, initialNavWithZoom);
  const [actionBusy, setActionBusy] = useState<
    "test-run" | "seen" | "confirm-all" | "feature-action" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [draftSessionByProject, setDraftSessionByProject] = useState<Record<string, string>>({});
  const [draggingFeatureId, setDraggingFeatureId] = useState<string | null>(null);
  const [dragOverSlotKey, setDragOverSlotKey] = useState<string | null>(null);

  const projectId = project?.id ?? null;
  const projectIdRef = useRef<string | null>(projectId);
  projectIdRef.current = projectId;
  const fetchTokenRef = useRef(0);

  const fetchBoard = useCallback(
    async (id: string, showLoading: boolean) => {
      const requestToken = ++fetchTokenRef.current;
      if (showLoading) {
        setLoadState({ kind: "loading" });
      }
      const result = await api.getBoard(id);
      if (projectIdRef.current !== id || requestToken !== fetchTokenRef.current) {
        return;
      }
      if (result.status === "ok") {
        setLoadState({ kind: "ready", board: result.board });
        dispatchNav({ type: "reconcile", board: result.board });
      } else if (result.status === "not_found") {
        setLoadState({ kind: "not_found", message: result.message });
        dispatchNav({ type: "go_to_board" });
      } else {
        setLoadState({ kind: "error", message: result.message });
      }
    },
    [api],
  );

  const refetcherRef = useRef(
    createDebouncedBoardRefetcher(targetProjectId => {
      void fetchBoard(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS),
  );

  useEffect(() => {
    const refetcher = createDebouncedBoardRefetcher(targetProjectId => {
      void fetchBoard(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS);
    refetcherRef.current = refetcher;
    return () => refetcher.cancel();
  }, [fetchBoard]);

  useEffect(() => {
    setActionError(null);
    setConflictNotice(null);
    setDraftDialogOpen(false);
    setDraggingFeatureId(null);
    setDragOverSlotKey(null);
    refetcherRef.current.cancel();
    dispatchNav({ type: "go_to_board" });

    if (!projectId) {
      setLoadState({ kind: "idle" });
      return;
    }

    void fetchBoard(projectId, true);
  }, [fetchBoard, projectId]);

  // Live refresh on WS { type: "board", projectId, rev } (debounced ~300ms)
  const lastHandledTickRef = useRef<number>(boardSignal?.tick ?? 0);
  useEffect(() => {
    if (!boardSignal || boardSignal.tick === lastHandledTickRef.current) return;
    lastHandledTickRef.current = boardSignal.tick;
    refetcherRef.current.onWsMessage(
      { type: "board", projectId: boardSignal.projectId, rev: boardSignal.rev },
      projectId,
    );
  }, [boardSignal, projectId]);

  const trackedDraftSessionId = projectId ? (draftSessionByProject[projectId] ?? null) : null;
  const draftSession = useMemo(
    () => findDraftSession(sessions, trackedDraftSessionId),
    [sessions, trackedDraftSessionId],
  );
  const activeDraftSessionId = draftSession?.session.id ?? trackedDraftSessionId;

  // Refresh board smoothly as the drafting session completes tool calls or finishes
  const draftToolCount = countCompletedToolCalls(draftSession);
  const draftSessionStatus = draftSession?.status ?? null;
  const prevDraftProgressRef = useRef<string | null>(null);
  useEffect(() => {
    if (!projectId || !activeDraftSessionId) {
      prevDraftProgressRef.current = null;
      return;
    }
    const signature = `${projectId}:${activeDraftSessionId}:${draftSessionStatus ?? "pending"}:${draftToolCount}`;
    if (prevDraftProgressRef.current !== null && prevDraftProgressRef.current !== signature) {
      refetcherRef.current.trigger(projectId);
    }
    prevDraftProgressRef.current = signature;
  }, [activeDraftSessionId, draftSessionStatus, draftToolCount, projectId]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || modalOpen || draftDialogOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      dispatchNav({ type: "escape" });
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, draftDialogOpen]);

  const board = loadState.kind === "ready" ? loadState.board : null;
  const grid = useMemo(() => deriveBoardGrid(board?.features ?? []), [board]);
  const counts = useMemo(() => (board ? deriveBoardCounts(board) : null), [board]);
  const selection = useMemo(() => deriveBoardSelection(nav, board), [nav, board]);
  const breadcrumbs = useMemo(() => deriveBoardBreadcrumbs(nav, board), [nav, board]);
  const unconfirmedIds = useMemo(
    () => (board ? deriveUnconfirmedFeatureIds(board) : []),
    [board],
  );
  const attentionById = useMemo(
    () =>
      board
        ? classifyBoardAttention(board.features, board.sinceLastSeen?.changedFeatureIds)
        : new Map<string, FeatureAttention>(),
    [board],
  );
  const dragExpansionSlots = useMemo(
    () => (draggingFeatureId ? deriveDragDropExpansionSlots(grid) : []),
    [draggingFeatureId, grid],
  );

  const featureCommits = useMemo(() => {
    if (!board || !selection.feature) return [];
    return filterCommitsForFeature(board, selection.feature);
  }, [board, selection.feature]);

  function openDraftPicker() {
    setDraftDialogOpen(true);
    onRefreshCatalog();
  }

  async function handleStartDraft(profileId: string) {
    if (!projectId) return;
    const { sessionId } = await api.draftBoard(projectId, profileId);
    setDraftSessionByProject(prev => ({ ...prev, [projectId]: sessionId }));
    setActionError(null);
    setConflictNotice(null);
    refetcherRef.current.trigger(projectId);
  }

  function handleDismissDraftBanner() {
    if (!projectId) return;
    setDraftSessionByProject(prev => {
      if (!(projectId in prev)) return prev;
      const next = { ...prev };
      delete next[projectId];
      return next;
    });
  }

  async function handleConfirmFeature(featureId: string) {
    if (!projectId || !board || actionBusy) return;
    setActionBusy("feature-action");
    setActionError(null);
    setConflictNotice(null);
    try {
      const result = await api.confirmBoardFeature(projectId, featureId, board.boardRev);
      if (result.status === "ok") {
        if (result.board) {
          setLoadState({ kind: "ready", board: result.board });
          dispatchNav({ type: "reconcile", board: result.board });
        } else {
          await fetchBoard(projectId, false);
        }
      } else if (result.status === "conflict") {
        if (result.board) {
          setLoadState({ kind: "ready", board: result.board });
          dispatchNav({ type: "reconcile", board: result.board });
        } else {
          await fetchBoard(projectId, false);
        }
        setConflictNotice(result.message || BOARD_CONFLICT_NOTICE);
      } else {
        setActionError(result.message);
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleRejectFeature(featureId: string) {
    if (!projectId || !board || actionBusy) return;
    setActionBusy("feature-action");
    setActionError(null);
    setConflictNotice(null);
    try {
      const result = await api.rejectBoardFeature(projectId, featureId, board.boardRev);
      if (result.status === "ok") {
        if (result.board) {
          setLoadState({ kind: "ready", board: result.board });
          dispatchNav({ type: "reconcile", board: result.board });
        } else {
          await fetchBoard(projectId, false);
        }
      } else if (result.status === "conflict") {
        if (result.board) {
          setLoadState({ kind: "ready", board: result.board });
          dispatchNav({ type: "reconcile", board: result.board });
        } else {
          await fetchBoard(projectId, false);
        }
        setConflictNotice(result.message || BOARD_CONFLICT_NOTICE);
      } else {
        setActionError(result.message);
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleConfirmAllDrafts() {
    if (!projectId || !board || actionBusy) return;
    const targets = deriveUnconfirmedFeatureIds(board);
    if (targets.length === 0) return;

    setActionBusy("confirm-all");
    setActionError(null);
    setConflictNotice(null);
    try {
      let currentBoard: WebBoardView = board;
      for (const featureId of targets) {
        const result = await api.confirmBoardFeature(projectId, featureId, currentBoard.boardRev);
        if (result.status === "ok") {
          if (result.board) {
            currentBoard = result.board;
            setLoadState({ kind: "ready", board: currentBoard });
            dispatchNav({ type: "reconcile", board: currentBoard });
          } else {
            const refreshed = await api.getBoard(projectId);
            if (refreshed.status === "ok") {
              currentBoard = refreshed.board;
              setLoadState({ kind: "ready", board: currentBoard });
              dispatchNav({ type: "reconcile", board: currentBoard });
            }
          }
        } else if (result.status === "conflict") {
          if (result.board) {
            setLoadState({ kind: "ready", board: result.board });
            dispatchNav({ type: "reconcile", board: result.board });
          } else {
            await fetchBoard(projectId, false);
          }
          setConflictNotice(result.message || BOARD_CONFLICT_NOTICE);
          return;
        } else {
          setActionError(result.message);
          return;
        }
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleMoveFeature(featureId: string, targetSlot: BoardSlot) {
    if (!projectId || !board || actionBusy) return;
    const optimistic = applyOptimisticFeatureMove(board, featureId, targetSlot);
    if (!optimistic.moved) return;

    setActionBusy("feature-action");
    setActionError(null);
    setConflictNotice(null);
    setLoadState({ kind: "ready", board: optimistic.board });

    try {
      const result = await api.moveBoardFeature(
        projectId,
        featureId,
        targetSlot,
        optimistic.previousBoard.boardRev,
      );
      const resolution = resolveOptimisticMove(
        optimistic.previousBoard,
        optimistic.board,
        result,
      );
      setLoadState({ kind: "ready", board: resolution.board });
      dispatchNav({ type: "reconcile", board: resolution.board });
      if (resolution.notice) {
        setConflictNotice(resolution.notice);
        if (result.status === "conflict" && !result.board) {
          void fetchBoard(projectId, false);
        }
      }
      if (resolution.error) {
        setActionError(resolution.error);
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleRunTests() {
    if (!projectId || actionBusy || board?.runningRun) return;
    setActionBusy("test-run");
    setActionError(null);
    setConflictNotice(null);
    try {
      const started = await api.runBoardTests(projectId);
      if (projectIdRef.current !== projectId) return;
      setLoadState(prev => {
        if (prev.kind !== "ready" || prev.board.runningRun) return prev;
        return {
          kind: "ready",
          board: {
            ...prev.board,
            runningRun: { id: started.runId, startedAt: new Date().toISOString() },
          },
        };
      });
      await fetchBoard(projectId, false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Failed to run tests");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleMarkAsRead() {
    if (!projectId || !board || actionBusy) return;
    setActionBusy("seen");
    setActionError(null);
    setConflictNotice(null);
    try {
      const updated = await api.markBoardSeen(projectId, {
        eventSeq: lastSeq,
        commit: board.head,
      });
      if (updated) {
        setLoadState({ kind: "ready", board: updated });
        dispatchNav({ type: "reconcile", board: updated });
      } else {
        await fetchBoard(projectId, false);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Failed to mark board as read");
    } finally {
      setActionBusy(null);
    }
  }

  function handleSlotDragOver(slotKey: string, event: DragEvent) {
    if (!draggingFeatureId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverSlotKey !== slotKey) {
      setDragOverSlotKey(slotKey);
    }
  }

  function handleSlotDrop(slot: BoardSlot, event: DragEvent) {
    event.preventDefault();
    const sourceId = draggingFeatureId || event.dataTransfer.getData("text/plain");
    setDraggingFeatureId(null);
    setDragOverSlotKey(null);
    if (sourceId) {
      void handleMoveFeature(sourceId, slot);
    }
  }

  if (!project) {
    return (
      <div className="empty-workspace">
        <h2>No project selected</h2>
        <p>Add a local Git repository to view its feature board.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenAddProject}>
          + Add project
        </button>
      </div>
    );
  }

  if (loadState.kind === "loading" || loadState.kind === "idle") {
    return (
      <section className="board-empty" aria-label="Board mode">
        <div className="board-empty-card">
          <h2>Loading board…</h2>
          <p>Fetching board state for {project.name}.</p>
        </div>
      </section>
    );
  }

  if (loadState.kind === "not_found") {
    return (
      <section className="board-empty" aria-label="Board mode">
        <div className="board-empty-card">
          <h2>No board for {project.name}</h2>
          <p>
            Board mode reads <code>.yggdrasill/board.json</code> in the repository root to map
            features, behaviours, and live test samples.
          </p>
          <p className="muted-note">
            Have an agent inspect the repository and draft the initial feature map, or create{" "}
            <code>{project.path}/.yggdrasill/board.json</code> manually.
          </p>

          {activeDraftSessionId && (
            <DraftSessionStatusInline
              session={draftSession}
              sessionId={activeDraftSessionId}
              onJumpToSession={onJumpToSession}
            />
          )}

          <div className="board-empty-actions">
            <button type="button" className="btn btn-primary" onClick={openDraftPicker}>
              Draft the board
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              onClick={() => void fetchBoard(project.id, true)}
            >
              Refresh
            </button>
          </div>
        </div>

        {draftDialogOpen && (
          <DraftBoardDialog
            project={project}
            profiles={profiles}
            agents={agents}
            loading={catalogLoading}
            loadError={catalogError}
            onRefresh={onRefreshCatalog}
            onStartDraft={handleStartDraft}
            onClose={() => setDraftDialogOpen(false)}
          />
        )}
      </section>
    );
  }

  if (loadState.kind === "error" || !board || !counts) {
    return (
      <section className="board-empty" aria-label="Board mode">
        <div className="board-empty-card">
          <h2>Could not load board</h2>
          <p>{loadState.kind === "error" ? loadState.message : "Unknown error"}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void fetchBoard(project.id, true)}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const gridStyle = {
    "--board-cols": String(Math.max(1, grid.cols)),
  } as CSSProperties;

  const sinceLastSeenCommits = board.sinceLastSeen?.commits ?? [];
  const unlinkedFiles = board.unlinked.files;
  const mutationBusy = actionBusy !== null;
  const runTestsButton = deriveRunTestsButtonState(board, actionBusy);
  const lastRunFailure = formatLastRunFailure(board.lastRun);

  return (
    <section className="board-view" aria-label={`Board for ${project.name}`}>
      <header className="board-header">
        <div className="board-header-top">
          <div className="board-header-left">
            <nav className="board-breadcrumbs" aria-label="Board navigation">
              {breadcrumbs.map((crumb, idx) => (
                <span key={`${crumb.level}-${idx}`} className="board-crumb-wrap">
                  {idx > 0 && (
                    <span className="board-crumb-sep" aria-hidden="true">
                      ›
                    </span>
                  )}
                  {crumb.active ? (
                    <span className="board-crumb is-active" aria-current="page">
                      {crumb.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="board-crumb-btn"
                      onClick={() =>
                        dispatchNav(
                          crumb.level === "L0" ? { type: "go_to_board" } : { type: "go_to_feature" },
                        )
                      }
                    >
                      {crumb.label}
                    </button>
                  )}
                </span>
              ))}
              {selection.level !== "L0" && (
                <span className="board-esc-hint" title="Press Escape to go up one level">
                  Esc ↑
                </span>
              )}
            </nav>

            <div className="board-counts" aria-label="Feature status counts">
              <span className="board-count-pill board-count-changed">
                Changed <strong>{counts.changed}</strong>
              </span>
              <span className="board-count-pill" data-board-status="failed" data-border-style="solid">
                Failed <strong>{counts.failed}</strong>
              </span>
              <span className="board-count-pill" data-board-status="stale" data-border-style="solid">
                Stale <strong>{counts.stale}</strong>
              </span>
              <span className="board-count-pill" data-board-status="untested" data-border-style="solid">
                Untested <strong>{counts.untested}</strong>
              </span>
              <span
                className="board-count-pill"
                data-board-status="passed_unfalsified"
                data-border-style="dashed"
              >
                Passed <strong>{counts.passed_unfalsified}</strong>
              </span>
            </div>
          </div>

          <div className="board-header-right">
            <div className="board-run-meta">
              <span className="board-meta-item" title={`HEAD ${board.head}`}>
                HEAD <code>{formatShortSha(board.head)}</code>
              </span>
              {board.runningRun && (
                <span
                  className="board-meta-item"
                  title={`Run ${board.runningRun.id} started at ${board.runningRun.startedAt}`}
                >
                  Running tests…
                </span>
              )}
              {board.lastRun ? (
                <span
                  className="board-meta-item"
                  title={`Run ${board.lastRun.id} at ${board.lastRun.startedAt} (${board.lastRun.commit}) · ${
                    board.lastRun.timedOut
                      ? `timed out${typeof board.lastRun.timeoutSec === "number" ? ` after ${board.lastRun.timeoutSec} s` : ""}`
                      : board.lastRun.exitCode === null
                        ? "interrupted"
                        : `exit ${board.lastRun.exitCode}`
                  } · ${board.lastRun.resultCount} ${board.lastRun.resultCount === 1 ? "result" : "results"}`}
                >
                  Last run <code>{formatShortSha(board.lastRun.commit)}</code> ·{" "}
                  {formatTimestamp(board.lastRun.startedAt)} · {board.lastRun.resultCount}{" "}
                  {board.lastRun.resultCount === 1 ? "result" : "results"}
                  {board.lastRun.timedOut
                    ? " (timed out)"
                    : board.lastRun.exitCode === null
                      ? " (interrupted)"
                      : board.lastRun.exitCode !== 0
                        ? ` (exit ${board.lastRun.exitCode})`
                        : ""}
                </span>
              ) : !board.runningRun ? (
                <span className="board-meta-item">No test run yet</span>
              ) : null}
            </div>

            <div className="board-header-actions">
              {unconfirmedIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-draft-confirm"
                  disabled={mutationBusy}
                  onClick={() => void handleConfirmAllDrafts()}
                >
                  {actionBusy === "confirm-all"
                    ? "Confirming…"
                    : `Confirm all drafts (${unconfirmedIds.length})`}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={runTestsButton.disabled}
                onClick={() => void handleRunTests()}
              >
                {runTestsButton.label}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={mutationBusy}
                onClick={() => void handleMarkAsRead()}
                title={`Mark read at HEAD ${formatShortSha(board.head)} (event seq ${lastSeq})`}
              >
                {actionBusy === "seen" ? "Marking…" : "Mark as read"}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={mutationBusy}
                onClick={() => void fetchBoard(project.id, false)}
                title="Refresh board"
              >
                Refresh
              </button>
            </div>
          </div>
        </div>

        <div className="board-legend" aria-label="Status legend">
          <span className="board-legend-label">Status:</span>
          {BOARD_STATUS_LEGEND.map(item => (
            <span key={item.status} className="board-legend-item" title={item.description}>
              <span
                className="board-legend-swatch"
                data-board-status={item.status}
                data-border-style={item.borderStyle}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </span>
          ))}
          {board.features.length > 0 && (
            <span className="board-drag-hint">Drag cards to rearrange slots</span>
          )}
        </div>

        {lastRunFailure && (
          <div className="inline-error board-run-warning" role="alert">
            <span>{lastRunFailure}</span>
          </div>
        )}

        {activeDraftSessionId && board.features.length > 0 && (
          <DraftSessionStatusInline
            session={draftSession}
            sessionId={activeDraftSessionId}
            compact
            onJumpToSession={onJumpToSession}
            onDismiss={handleDismissDraftBanner}
          />
        )}

        {conflictNotice && (
          <div className="board-notice" role="status">
            <span>{conflictNotice}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setConflictNotice(null)}
              aria-label="Dismiss notice"
            >
              ×
            </button>
          </div>
        )}

        {actionError && (
          <div className="inline-error board-action-error" role="alert">
            <span>{actionError}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
      </header>

      {(sinceLastSeenCommits.length > 0 || unlinkedFiles.length > 0) && (
        <div className="board-strips">
          {sinceLastSeenCommits.length > 0 && (
            <div className="board-strip" aria-label="Commits since last seen">
              <span className="board-strip-label">
                Since last seen ({sinceLastSeenCommits.length})
              </span>
              <div className="board-strip-items">
                {sinceLastSeenCommits.map(commit => (
                  <span key={commit.sha} className="board-commit-chip" title={commit.sha}>
                    <code className="board-sha">{formatShortSha(commit.sha)}</code>
                    <span className="board-commit-chip-subject">{commit.subject}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {unlinkedFiles.length > 0 && (
            <div className="board-strip board-strip-unlinked" aria-label="Not on the map">
              <span className="board-strip-label">
                Not on the map ({unlinkedFiles.length})
              </span>
              <div className="board-strip-items">
                {unlinkedFiles.map(file => (
                  <code key={file} className="loc-chip">
                    {file}
                  </code>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div
        className={`board-body ${selection.feature ? "has-detail" : ""}`}
        data-zoom-level={selection.level}
      >
        <div className="board-map-pane">
          {grid.cells.length === 0 ? (
            <div className="board-empty-map">
              <div className="board-empty-card">
                <h2>No features on this board yet</h2>
                <p>
                  Draft the board with an available agent to map user-visible features and bind live
                  tests.
                </p>

                {activeDraftSessionId && (
                  <DraftSessionStatusInline
                    session={draftSession}
                    sessionId={activeDraftSessionId}
                    onJumpToSession={onJumpToSession}
                  />
                )}

                <div className="board-empty-actions">
                  <button type="button" className="btn btn-primary" onClick={openDraftPicker}>
                    Draft the board
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`board-grid ${draggingFeatureId ? "is-dragging-card" : ""}`}
              style={gridStyle}
              role="grid"
              aria-label="Feature map"
            >
              {grid.cells.map(cell => {
                const cellStyle: CSSProperties = {
                  gridRow: cell.row - grid.minRow + 1,
                  gridColumn: cell.col - grid.minCol + 1,
                };
                const isDropTarget = dragOverSlotKey === cell.key;

                if (cell.kind === "empty") {
                  return (
                    <div
                      key={cell.key}
                      className={`board-slot-empty ${isDropTarget ? "is-drop-target" : ""}`}
                      style={cellStyle}
                      onDragOver={event => handleSlotDragOver(cell.key, event)}
                      onDragLeave={() => {
                        if (dragOverSlotKey === cell.key) setDragOverSlotKey(null);
                      }}
                      onDrop={event => handleSlotDrop({ row: cell.row, col: cell.col }, event)}
                      aria-label={`Empty slot (${cell.row}, ${cell.col})`}
                    >
                      <span className="board-slot-coords">
                        {cell.row},{cell.col}
                      </span>
                    </div>
                  );
                }

                return (
                  <FeatureCard
                    key={cell.feature.id}
                    feature={cell.feature}
                    selected={selection.feature?.id === cell.feature.id}
                    attention={attentionById.get(cell.feature.id) ?? "normal"}
                    style={cellStyle}
                    draggable={!mutationBusy}
                    isDragging={draggingFeatureId === cell.feature.id}
                    isDropTarget={isDropTarget && draggingFeatureId !== cell.feature.id}
                    mutationBusy={mutationBusy}
                    onSelect={featureId => dispatchNav({ type: "select_feature", featureId })}
                    onConfirm={featureId => void handleConfirmFeature(featureId)}
                    onReject={featureId => void handleRejectFeature(featureId)}
                    onJumpToSession={onJumpToSession}
                    onDragStart={event => {
                      setDraggingFeatureId(cell.feature.id);
                      event.dataTransfer.setData("text/plain", cell.feature.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={event => handleSlotDragOver(cell.key, event)}
                    onDragLeave={() => {
                      if (dragOverSlotKey === cell.key) setDragOverSlotKey(null);
                    }}
                    onDrop={event => handleSlotDrop({ row: cell.row, col: cell.col }, event)}
                    onDragEnd={() => {
                      setDraggingFeatureId(null);
                      setDragOverSlotKey(null);
                    }}
                  />
                );
              })}

              {dragExpansionSlots.map(slot => {
                const slotKey = `${slot.row}:${slot.col}`;
                const cellStyle: CSSProperties = {
                  gridRow: slot.row - grid.minRow + 1,
                  gridColumn: slot.col - grid.minCol + 1,
                };
                return (
                  <div
                    key={`drop-${slotKey}`}
                    className={`board-slot-empty board-slot-drop-extra ${dragOverSlotKey === slotKey ? "is-drop-target" : ""}`}
                    style={cellStyle}
                    onDragOver={event => handleSlotDragOver(slotKey, event)}
                    onDragLeave={() => {
                      if (dragOverSlotKey === slotKey) setDragOverSlotKey(null);
                    }}
                    onDrop={event => handleSlotDrop(slot, event)}
                    aria-label={`Drop slot (${slot.row}, ${slot.col})`}
                  >
                    <span className="board-slot-coords">
                      {slot.row},{slot.col}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {grid.overflow.length > 0 && (
            <div className="board-overflow">
              <div className="board-section-title">Overlapping slots</div>
              <div className="board-overflow-grid">
                {grid.overflow.map(feature => (
                  <FeatureCard
                    key={feature.id}
                    feature={feature}
                    selected={selection.feature?.id === feature.id}
                    attention={attentionById.get(feature.id) ?? "normal"}
                    draggable={!mutationBusy}
                    isDragging={draggingFeatureId === feature.id}
                    mutationBusy={mutationBusy}
                    onSelect={featureId => dispatchNav({ type: "select_feature", featureId })}
                    onConfirm={featureId => void handleConfirmFeature(featureId)}
                    onReject={featureId => void handleRejectFeature(featureId)}
                    onJumpToSession={onJumpToSession}
                    onDragStart={event => {
                      setDraggingFeatureId(feature.id);
                      event.dataTransfer.setData("text/plain", feature.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      setDraggingFeatureId(null);
                      setDragOverSlotKey(null);
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {selection.level === "L1" && selection.feature && (
          <FeatureDetailPanel
            key={`L1:${selection.feature.id}`}
            feature={selection.feature}
            commits={featureCommits}
            hasBaseline={board.sinceLastSeen !== null}
            selectedSampleId={null}
            zoomDirection={zoomDirection}
            mutationBusy={mutationBusy}
            onSelectSample={(featureId, sampleId) =>
              dispatchNav({ type: "select_sample", featureId, sampleId })
            }
            onConfirm={featureId => void handleConfirmFeature(featureId)}
            onReject={featureId => void handleRejectFeature(featureId)}
            onJumpToSession={onJumpToSession}
            onClose={() => dispatchNav({ type: "go_to_board" })}
          />
        )}

        {selection.level === "L2" && selection.feature && selection.sample && (
          <SampleDetailPanel
            key={`L2:${selection.feature.id}:${selection.sample.id}`}
            feature={selection.feature}
            sample={selection.sample}
            zoomDirection={zoomDirection}
            onBackToFeature={() => dispatchNav({ type: "go_to_feature" })}
            onAskAgent={() => onAskAgent(buildAskAgentPrompt(selection.feature!, selection.sample!))}
          />
        )}
      </div>

      {draftDialogOpen && (
        <DraftBoardDialog
          project={project}
          profiles={profiles}
          agents={agents}
          loading={catalogLoading}
          loadError={catalogError}
          onRefresh={onRefreshCatalog}
          onStartDraft={handleStartDraft}
          onClose={() => setDraftDialogOpen(false)}
        />
      )}
    </section>
  );
}
