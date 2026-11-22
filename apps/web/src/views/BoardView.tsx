import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type CSSProperties,
} from "react";
import type { BoardView as BoardViewData, FeatureView, Project, SampleStatus, SampleView } from "@ygg/protocol";
import type { ApiClient } from "../api/client.js";
import {
  BOARD_LAYER_LEGEND,
  BOARD_STATUS_LEGEND,
  buildAskAgentPrompt,
  deriveBoardBreadcrumbs,
  deriveBoardCounts,
  deriveBoardGrid,
  deriveBoardSelection,
  deriveSampleCounts,
  filterCommitsForFeature,
  formatShortSha,
  getLayerStyle,
  getSampleStatusStyle,
  initialBoardNav,
  reduceBoardNav,
  type MatchedCommit,
} from "../state/board.js";

type BoardViewProps = {
  api: ApiClient;
  project: Project | null;
  lastSeq: number;
  modalOpen: boolean;
  onOpenAddProject: () => void;
  onAskAgent: (promptText: string) => void;
};

type BoardLoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "not_found"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; board: BoardViewData };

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

function FeatureCard({
  feature,
  selected,
  style,
  onSelect,
}: {
  feature: FeatureView;
  selected: boolean;
  style?: CSSProperties;
  onSelect: (featureId: string) => void;
}) {
  const statusStyle = getSampleStatusStyle(feature.status);
  const sampleCounts = deriveSampleCounts(feature.samples);

  return (
    <button
      type="button"
      className={`board-card ${selected ? "is-selected" : ""} ${!feature.confirmed ? "is-unconfirmed" : ""}`}
      data-board-status={feature.status}
      data-border-style={statusStyle.borderStyle}
      style={style}
      onClick={() => onSelect(feature.id)}
      aria-pressed={selected}
    >
      <div className="board-card-top">
        <span className="board-card-title" title={feature.title}>
          {feature.title}
        </span>
        <StatusPill status={feature.status} />
      </div>

      {(!feature.confirmed || feature.changedSinceSeen || feature.active) && (
        <div className="board-card-badges">
          {!feature.confirmed && <span className="board-badge board-badge-draft">draft</span>}
          {feature.changedSinceSeen && (
            <span className="board-badge board-badge-changed">changed since last seen</span>
          )}
          {feature.active && <span className="board-badge board-badge-active">active</span>}
        </div>
      )}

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
    </button>
  );
}

function FeatureDetailPanel({
  feature,
  commits,
  hasBaseline,
  selectedSampleId,
  onSelectSample,
  onClose,
}: {
  feature: FeatureView;
  commits: readonly MatchedCommit[];
  hasBaseline: boolean;
  selectedSampleId: string | null;
  onSelectSample: (featureId: string, sampleId: string) => void;
  onClose: () => void;
}) {
  const statusStyle = getSampleStatusStyle(feature.status);

  return (
    <aside className="board-detail-pane" aria-label={`Feature ${feature.title}`}>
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
            {feature.active && <span className="board-badge board-badge-active">active</span>}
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
                          <span className="board-io-arrow" aria-hidden="true">→</span>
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
  onBackToFeature,
  onAskAgent,
}: {
  feature: FeatureView;
  sample: SampleView;
  onBackToFeature: () => void;
  onAskAgent: () => void;
}) {
  const statusStyle = getSampleStatusStyle(sample.status);
  const layerStyle = getLayerStyle(sample.layer);
  const testFile = sample.test?.file ?? sample.result?.file;
  const testName = sample.test?.name ?? sample.result?.name;

  return (
    <aside className="board-detail-pane" aria-label={`Sample ${sample.text}`}>
      <div className="board-detail-header">
        <div className="board-detail-title-group">
          <button
            type="button"
            className="board-back-link"
            onClick={onBackToFeature}
          >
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

        <button
          type="button"
          className="btn btn-primary"
          onClick={onAskAgent}
        >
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
              <span className="board-io-arrow" aria-hidden="true">→</span>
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
                  <code>{sample.result.durationMs} ms</code>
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
  modalOpen,
  onOpenAddProject,
  onAskAgent,
}: BoardViewProps) {
  const [loadState, setLoadState] = useState<BoardLoadState>({ kind: "idle" });
  const [nav, dispatchNav] = useReducer(reduceBoardNav, initialBoardNav);
  const [actionBusy, setActionBusy] = useState<"test-run" | "seen" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const projectId = project?.id ?? null;

  const fetchBoard = useCallback(
    async (id: string, showLoading: boolean) => {
      if (showLoading) {
        setLoadState({ kind: "loading" });
      }
      const result = await api.getBoard(id);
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

  useEffect(() => {
    setActionError(null);
    dispatchNav({ type: "go_to_board" });
    if (!projectId) {
      setLoadState({ kind: "idle" });
      return;
    }

    let cancelled = false;
    setLoadState({ kind: "loading" });

    void api.getBoard(projectId).then(result => {
      if (cancelled) return;
      if (result.status === "ok") {
        setLoadState({ kind: "ready", board: result.board });
      } else if (result.status === "not_found") {
        setLoadState({ kind: "not_found", message: result.message });
      } else {
        setLoadState({ kind: "error", message: result.message });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [api, projectId]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || modalOpen) return;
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
  }, [modalOpen]);

  const board = loadState.kind === "ready" ? loadState.board : null;
  const grid = useMemo(() => deriveBoardGrid(board?.features ?? []), [board]);
  const counts = useMemo(() => (board ? deriveBoardCounts(board) : null), [board]);
  const selection = useMemo(() => deriveBoardSelection(nav, board), [nav, board]);
  const breadcrumbs = useMemo(() => deriveBoardBreadcrumbs(nav, board), [nav, board]);

  const featureCommits = useMemo(() => {
    if (!board || !selection.feature) return [];
    return filterCommitsForFeature(board, selection.feature);
  }, [board, selection.feature]);

  async function handleRunTests() {
    if (!projectId || actionBusy) return;
    setActionBusy("test-run");
    setActionError(null);
    try {
      const updated = await api.runBoardTests(projectId);
      if (updated) {
        setLoadState({ kind: "ready", board: updated });
        dispatchNav({ type: "reconcile", board: updated });
      } else {
        await fetchBoard(projectId, false);
      }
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
            Create <code>{project.path}/.yggdrasill/board.json</code> (version 1) and refresh to
            see the project map.
          </p>
          <button
            type="button"
            className="btn btn-subtle"
            onClick={() => void fetchBoard(project.id, true)}
          >
            Refresh
          </button>
        </div>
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

  return (
    <section className="board-view" aria-label={`Board for ${project.name}`}>
      <header className="board-header">
        <div className="board-header-top">
          <div className="board-header-left">
            <nav className="board-breadcrumbs" aria-label="Board navigation">
              {breadcrumbs.map((crumb, idx) => (
                <span key={`${crumb.level}-${idx}`} className="board-crumb-wrap">
                  {idx > 0 && <span className="board-crumb-sep" aria-hidden="true">›</span>}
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
              {board.lastRun ? (
                <span
                  className="board-meta-item"
                  title={`Run ${board.lastRun.id} at ${board.lastRun.startedAt} (${board.lastRun.commit})`}
                >
                  Last run <code>{formatShortSha(board.lastRun.commit)}</code> ·{" "}
                  {formatTimestamp(board.lastRun.startedAt)}
                </span>
              ) : (
                <span className="board-meta-item">No test run yet</span>
              )}
            </div>

            <div className="board-header-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={actionBusy !== null}
                onClick={() => void handleRunTests()}
              >
                {actionBusy === "test-run" ? "Running tests…" : "Run tests"}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={actionBusy !== null}
                onClick={() => void handleMarkAsRead()}
                title={`Mark read at HEAD ${formatShortSha(board.head)} (event seq ${lastSeq})`}
              >
                {actionBusy === "seen" ? "Marking…" : "Mark as read"}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={actionBusy !== null}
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
        </div>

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

      <div className={`board-body ${selection.feature ? "has-detail" : ""}`}>
        <div className="board-map-pane">
          {grid.cells.length === 0 ? (
            <div className="board-empty-map">
              <p>This board has no features defined yet.</p>
            </div>
          ) : (
            <div className="board-grid" style={gridStyle} role="grid" aria-label="Feature map">
              {grid.cells.map(cell => {
                const cellStyle: CSSProperties = {
                  gridRow: cell.row - grid.minRow + 1,
                  gridColumn: cell.col - grid.minCol + 1,
                };
                if (cell.kind === "empty") {
                  return (
                    <div
                      key={cell.key}
                      className="board-slot-empty"
                      style={cellStyle}
                      aria-hidden="true"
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
                    style={cellStyle}
                    onSelect={featureId => dispatchNav({ type: "select_feature", featureId })}
                  />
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
                    onSelect={featureId => dispatchNav({ type: "select_feature", featureId })}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {selection.level === "L1" && selection.feature && (
          <FeatureDetailPanel
            feature={selection.feature}
            commits={featureCommits}
            hasBaseline={board.sinceLastSeen !== null}
            selectedSampleId={null}
            onSelectSample={(featureId, sampleId) =>
              dispatchNav({ type: "select_sample", featureId, sampleId })
            }
            onClose={() => dispatchNav({ type: "go_to_board" })}
          />
        )}

        {selection.level === "L2" && selection.feature && selection.sample && (
          <SampleDetailPanel
            feature={selection.feature}
            sample={selection.sample}
            onBackToFeature={() => dispatchNav({ type: "go_to_feature" })}
            onAskAgent={() => onAskAgent(buildAskAgentPrompt(selection.feature!, selection.sample!))}
          />
        )}
      </div>
    </section>
  );
}
