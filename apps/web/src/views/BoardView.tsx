import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type {
  BoardIntent,
  BoardSampleScene,
  BoardScene,
  Profile,
  Project,
  PublicProfile,
} from "@ygg/protocol";
import type { ApiClient } from "../api/client.js";
import {
  BOARD_REFETCH_DEBOUNCE_MS,
  buildBoardHeaderViewModel,
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildCardViewModels,
  buildL0RailViewModel,
  buildL1RailViewModel,
  buildL2RailViewModel,
  buildTrunkViewModel,
  createDebouncedBoardRefetcher,
  dispatchBoardIntent,
  findDraftSession,
  formatShortSha,
  initialBoardNav,
  layoutBoardScene,
  mergeBoardViewportMeasurement,
  readBoardViewportMeasurement,
  reduceBoardNav,
  resolveBoardLayoutInput,
  type BoardIntentContext,
  type BoardLens,
  type BoardNavAction,
  type BoardNavState,
  type BoardSlot,
  type BoardViewportMeasurement,
  type BranchNodeViewModel,
  type BranchRailViewModel,
  type CardViewModel,
  type L0RailViewModel,
  type L1RailViewModel,
  type L2RailViewModel,
  type LayerVisual,
  type PositionedBranch,
  type PositionedCard,
  type StatusVisual,
} from "../state/board.js";
import type { AgentCatalogEntry } from "../state/catalog.js";
import type { SessionViewModel } from "../state/viewModels.js";
import type { BoardSignal } from "../state/workspace.js";
import { DraftBoardDialog } from "./DraftBoardDialog.js";
import { MoveFeatureDialog } from "./MoveFeatureDialog.js";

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

type SceneLoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "not_found"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; scene: BoardScene; revisionTick: number };

type SampleLoadState =
  | { kind: "idle" }
  | { kind: "loading"; featureId: string; sampleId: string }
  | { kind: "not_found"; featureId: string; sampleId: string; message: string }
  | { kind: "error"; featureId: string; sampleId: string; message: string }
  | { kind: "ready"; sample: BoardSampleScene };

function getLatestDraftActivity(session: SessionViewModel | null): string {
  if (!session) return "Starting board draft session…";
  for (let i = session.items.length - 1; i >= 0; i -= 1) {
    const item = session.items[i];
    if (item?.kind === "tool_call" && item.status === "in_progress") {
      return item.title;
    }
  }
  if (session.statusDetail) return session.statusDetail;
  if (session.status === "idle") return "Board update finished.";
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

function StatusIcon({ visual }: { visual: StatusVisual }) {
  switch (visual.symbol) {
    case "cross":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "hollow-tick":
      return (
        <svg className="board-status-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2.2 8.6L3.6 7.2L6.3 9.9L12.4 3.8L13.8 5.2L6.3 12.7Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "clock":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 4.2V7.2L9.2 8.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "hollow-circle":
      return (
        <svg className="board-status-icon" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    case "solid-tick":
      return (
        <svg className="board-status-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2.2 8.6L3.6 7.2L6.3 9.9L12.4 3.8L13.8 5.2L6.3 12.7Z"
            fill="currentColor"
          />
        </svg>
      );
  }
}

function StatusTokenBadge({
  token,
  visual,
  compact,
  symbolOnly,
  accessibleLabel,
}: {
  token: { code: string; text: string };
  visual: StatusVisual;
  compact?: boolean;
  symbolOnly?: boolean;
  accessibleLabel?: string;
}) {
  const label = accessibleLabel ?? token.text;
  return (
    <span
      className={[
        "board-status-pill",
        compact ? "is-compact" : "",
        symbolOnly ? "is-symbol-only" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-board-status={token.code}
      data-border-style={visual.borderStyle}
      data-status-tone={visual.tone}
      data-status-symbol={visual.symbol}
      role={symbolOnly ? "img" : undefined}
      aria-label={symbolOnly ? label : undefined}
      title={symbolOnly ? label : undefined}
    >
      <StatusIcon visual={visual} />
      {!symbolOnly && <span className="board-status-pill-text">{token.text}</span>}
    </span>
  );
}

function LayerTag({ layer }: { layer: LayerVisual }) {
  if (!layer.visibleLabel) return null;
  return (
    <span className="board-layer-tags">
      <span
        className={`board-layer-chip ${layer.code === "verdict" ? "is-highlighted" : ""}`}
        data-layer={layer.code}
        data-layer-rail={layer.railStyle}
      >
        {layer.visibleLabel}
      </span>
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

function BranchNode({
  branch,
  positioned,
  selected,
  onDispatchIntent,
}: {
  branch: BranchNodeViewModel;
  positioned: PositionedBranch;
  selected: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return (
    <button
      type="button"
      className={["board-branch-node", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
      data-branch-id={branch.branchId}
      data-salience={branch.effectiveSalience}
      data-board-status={branch.status.token.code}
      disabled={!branch.selectIntent?.enabled}
      title={branch.selectIntent?.disabledReason ?? `${branch.fullName} · ${branch.statusLine}`}
      aria-pressed={selected}
      style={{
        left: `${positioned.pxRect.left}px`,
        top: `${positioned.pxRect.top}px`,
        width: `${positioned.pxRect.width}px`,
        height: `${positioned.pxRect.height}px`,
      }}
      onClick={() => {
        if (branch.selectIntent) onDispatchIntent(branch.selectIntent);
      }}
    >
      <span className="board-branch-name" title={branch.fullName}>
        {branch.name}
      </span>
      <span className="board-branch-status" title={branch.statusLine}>
        {branch.statusLine}
      </span>
    </button>
  );
}

function BranchConnector({ connector }: { connector: PositionedBranch["connector"] }) {
  const midX = connector.width / 2;
  const ys = connector.rowCenterOffsets;
  const firstY = ys[0] ?? connector.height / 2;
  const lastY = ys[ys.length - 1] ?? firstY;
  const centerY = connector.height / 2;
  return (
    <svg
      className="board-branch-connector"
      aria-hidden="true"
      viewBox={`0 0 ${connector.width} ${connector.height}`}
      style={{
        left: `${connector.left}px`,
        top: `${connector.top}px`,
        width: `${connector.width}px`,
        height: `${connector.height}px`,
      }}
    >
      {ys.length <= 1 ? (
        <line x1={0} y1={firstY} x2={connector.width} y2={firstY} />
      ) : (
        <>
          <line x1={0} y1={centerY} x2={midX} y2={centerY} />
          <line x1={midX} y1={firstY} x2={midX} y2={lastY} />
          {ys.map((y, idx) => (
            <line key={idx} x1={midX} y1={y} x2={connector.width} y2={y} />
          ))}
        </>
      )}
    </svg>
  );
}

function SceneCard({
  card,
  positioned,
  selected,
  mutationBusy,
  isDragging,
  isDropTarget,
  onDispatchIntent,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  card: CardViewModel;
  positioned: PositionedCard;
  selected: boolean;
  mutationBusy: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}) {
  const line1 = card.visibleLines.find(line => line.line === 1);
  const line2 = card.visibleLines.find(line => line.line === 2);

  const canDrag = Boolean(card.moveIntent?.enabled && !mutationBusy);

  function handlePrimaryKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      (event.key === "m" || event.key === "M") &&
      card.moveIntent &&
      !mutationBusy
    ) {
      event.preventDefault();
      onDispatchIntent(card.moveIntent);
    }
  }

  return (
    <div
      className={[
        "board-card",
        line2 ? "has-signal" : "",
        selected ? "is-selected" : "",
        isDragging ? "is-dragging" : "",
        isDropTarget ? "is-drop-target" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-feature-id={card.featureId}
      data-salience={card.effectiveSalience}
      data-board-status={line1?.status.token.code ?? "untested"}
      data-border-style={line1?.status.visual.borderStyle ?? "solid"}
      style={{
        left: `${positioned.pxRect.left}px`,
        top: `${positioned.pxRect.top}px`,
        width: `${positioned.pxRect.width}px`,
        height: `${positioned.pxRect.height}px`,
      }}
      draggable={canDrag}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="board-card-surface"
        disabled={!card.selectIntent?.enabled}
        title={card.selectIntent?.disabledReason ?? undefined}
        aria-pressed={selected}
        onClick={() => {
          if (card.selectIntent) onDispatchIntent(card.selectIntent);
        }}
        onKeyDown={handlePrimaryKeyDown}
      >
        {line1 && (
          <div className="board-card-line-1">
            <StatusTokenBadge
              token={line1.status.token}
              visual={line1.status.visual}
              symbolOnly={line1.status.display === "symbol_only"}
              accessibleLabel={line1.status.accessibleLabel}
            />
            <span className="board-card-title" title={line1.title}>
              {line1.title}
            </span>
          </div>
        )}

        {line2 && (
          <div className="board-card-line-4" data-signal={line2.signal.code}>
            {line2.signal.code === "active" && (
              <span className="board-pulse-dot" aria-hidden="true" />
            )}
            <span className="board-card-signal-text" title={line2.signal.text}>
              {line2.signal.text}
            </span>
          </div>
        )}
      </button>

      {card.moveIntent && (
        <button
          type="button"
          className="btn btn-sm btn-subtle board-card-move-btn"
          draggable={false}
          disabled={!card.moveIntent.enabled || mutationBusy}
          title={card.moveIntent.disabledReason ?? "Move card (M)"}
          aria-label={`Move ${card.title}`}
          onClick={event => {
            event.stopPropagation();
            if (card.moveIntent) onDispatchIntent(card.moveIntent);
          }}
        >
          Move
        </button>
      )}
    </div>
  );
}

function L0AttentionRail({
  rail,
  onDispatchIntent,
}: {
  rail: L0RailViewModel;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return (
    <div className="board-rail-content" data-rail-level="L0">
      <div className="board-rail-header">
        <h2 className="board-rail-title">{rail.title}</h2>
      </div>

      <div className="board-rail-scroll">
        {rail.attention.length === 0 && rail.empty ? (
          <div className="board-rail-empty">
            <p className="board-rail-empty-title">{rail.empty.text}</p>
            <p className="board-rail-empty-meta">{rail.empty.lastRunLine}</p>
          </div>
        ) : (
          <ul className="board-attention-list">
            {rail.attention.map((item, idx) => {
              return (
                <li key={`${item.code}-${idx}`}>
                  <button
                    type="button"
                    className="board-attention-link"
                    data-attention-code={item.code}
                    disabled={!item.intent.enabled}
                    title={item.intent.disabledReason ?? undefined}
                    onClick={() => onDispatchIntent(item.intent)}
                  >
                    <span className="board-attention-tag" data-attention-code={item.code}>
                      {item.code === "changed_since_seen" ? "changed" : item.code}
                    </span>
                    <span className="board-attention-text">{item.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function BranchRail({
  rail,
  onDispatchIntent,
}: {
  rail: BranchRailViewModel;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return (
    <div className="board-rail-content" data-rail-level="branch">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          {rail.backIntent && (
            <button
              type="button"
              className="board-back-link"
              disabled={!rail.backIntent.enabled}
              title={rail.backIntent.disabledReason ?? undefined}
              onClick={() => onDispatchIntent(rail.backIntent!)}
            >
              ← Board
            </button>
          )}
          {rail.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.zoomOutIntent.enabled}
              title={rail.zoomOutIntent.disabledReason ?? "Close branch panel (Esc)"}
              aria-label="Close branch panel"
              onClick={() => onDispatchIntent(rail.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2 className="board-detail-title">{rail.name}</h2>
          <StatusTokenBadge token={rail.status.token} visual={rail.status.visual} />
        </div>

        {rail.summary && <p className="board-rail-summary">{rail.summary}</p>}
        <p className="board-status-sentence">{rail.statusLine}</p>
      </div>

      <div className="board-rail-scroll">
        {rail.leaves.length === 0 ? (
          <p className="muted-note">No features on this branch.</p>
        ) : (
          <ul className="board-branch-leaf-list">
            {rail.leaves.map(leaf => (
              <li key={leaf.featureId}>
                <button
                  type="button"
                  className="board-branch-leaf-item"
                  disabled={!leaf.intent.enabled}
                  title={leaf.intent.disabledReason ?? undefined}
                  onClick={() => onDispatchIntent(leaf.intent)}
                >
                  <div className="board-branch-leaf-top">
                    <span className="board-branch-leaf-name">{leaf.name}</span>
                    <StatusTokenBadge
                      token={leaf.status.token}
                      visual={leaf.status.visual}
                      compact
                    />
                  </div>
                  {leaf.line && <div className="board-branch-leaf-line">{leaf.line}</div>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function L1FeatureRail({
  rail,
  mutationBusy,
  onDispatchIntent,
  onJumpToSession,
}: {
  rail: L1RailViewModel;
  mutationBusy: boolean;
  onDispatchIntent: (intent: BoardIntent) => void;
  onJumpToSession: (sessionId: string) => void;
}) {
  const [showAllBehaviours, setShowAllBehaviours] = useState(false);
  const [showAllSamples, setShowAllSamples] = useState(false);
  const [pathsExpanded, setPathsExpanded] = useState(rail.paths.visibleCount > 0);

  const visibleBehaviours = showAllBehaviours
    ? rail.behaviours.items
    : rail.behaviours.items.slice(0, rail.behaviours.visibleCount);
  const hiddenBehaviours = rail.behaviours.count - visibleBehaviours.length;

  const visibleSamples = showAllSamples
    ? rail.samples.items
    : rail.samples.items.slice(0, rail.samples.visibleCount);
  const hiddenSamples = rail.samples.count - visibleSamples.length;

  return (
    <div className="board-rail-content" data-rail-level="L1">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          <button
            type="button"
            className="board-back-link"
            disabled={!rail.header.branch.intent.enabled}
            title={rail.header.branch.intent.disabledReason ?? undefined}
            onClick={() => onDispatchIntent(rail.header.branch.intent)}
          >
            ← {rail.header.branch.text}
          </button>
          {rail.header.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.header.zoomOutIntent.enabled}
              title={rail.header.zoomOutIntent.disabledReason ?? "Back to branch (Esc)"}
              aria-label="Back to branch"
              onClick={() => onDispatchIntent(rail.header.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2 className="board-detail-title">{rail.header.title}</h2>
          <StatusTokenBadge
            token={rail.header.status.token}
            visual={rail.header.status.visual}
          />
        </div>

        {rail.header.summary && <p className="board-rail-summary">{rail.header.summary}</p>}

        {(rail.header.sampleCounts.length > 0 || rail.header.primaryReason) && (
          <div className="board-l1-samples-row">
            {rail.header.sampleCounts.length > 0 && (
              <div className="board-card-samples" aria-label="Sample counts">
                {rail.header.sampleCounts.map(item => (
                  <span
                    key={item.code}
                    className="board-sample-count"
                    data-board-status={item.code}
                  >
                    <StatusIcon visual={item.visual} />
                    {item.count}
                  </span>
                ))}
              </div>
            )}
            {rail.header.primaryReason && (
              <span className="board-l1-primary-reason">{rail.header.primaryReason.text}</span>
            )}
          </div>
        )}

        <p className="board-status-sentence">{rail.header.statusSentence}</p>

        {rail.header.actionControls.length > 0 && (
          <div className="board-rail-actions">
            {rail.header.actionControls.map((control, idx) => (
              <button
                key={`${control.intent.code}-${idx}`}
                type="button"
                className={`btn btn-sm ${
                  control.tone === "primary" ? "btn-primary" : "btn-subtle"
                }`}
                disabled={!control.intent.enabled || mutationBusy}
                title={control.intent.disabledReason ?? undefined}
                onClick={() => onDispatchIntent(control.intent)}
              >
                {control.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="board-rail-scroll">
        {rail.sinceLastSeen && (
          <section className="board-section" aria-label={rail.titles.sinceLastSeen}>
            <h3 className="board-section-title">{rail.titles.sinceLastSeen}</h3>
            {rail.sinceLastSeen.commits.length > 0 && (
              <ul className="board-commit-list">
                {rail.sinceLastSeen.commits.map(commit => (
                  <li key={commit.sha} className="board-commit-item">
                    <div className="board-commit-row">
                      <code className="board-sha" title={commit.sha}>
                        {formatShortSha(commit.sha)}
                      </code>
                      <span className="board-commit-subject">{commit.subject}</span>
                    </div>
                  </li>
                ))}
                {rail.sinceLastSeen.remainingCommits > 0 && (
                  <li className="muted-note">
                    +{rail.sinceLastSeen.remainingCommits} more{" "}
                    {rail.sinceLastSeen.remainingCommits === 1 ? "commit" : "commits"}
                  </li>
                )}
              </ul>
            )}

            {rail.sinceLastSeen.sampleStatusChanges.length > 0 && (
              <ul className="board-status-changes">
                {rail.sinceLastSeen.sampleStatusChanges.map(change => (
                  <li key={change.sampleId}>
                    <button
                      type="button"
                      className="board-status-change-btn"
                      disabled={!change.intent.enabled}
                      title={change.intent.disabledReason ?? undefined}
                      onClick={() => onDispatchIntent(change.intent)}
                    >
                      <span className="board-status-change-text">{change.text}</span>
                      <span className="board-status-change-pair">
                        <StatusTokenBadge
                          token={change.before}
                          visual={change.beforeVisual}
                          compact
                        />
                        <span aria-hidden="true">→</span>
                        <StatusTokenBadge
                          token={change.now}
                          visual={change.nowVisual}
                          compact
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {rail.workingNow.length > 0 && (
          <section className="board-section" aria-label={rail.titles.workingNow}>
            <h3 className="board-section-title">{rail.titles.workingNow}</h3>
            <div className="board-working-list">
              {rail.workingNow.map(session => (
                <button
                  key={session.sessionId}
                  type="button"
                  className="board-pulse-link"
                  onClick={() => onJumpToSession(session.sessionId)}
                  title="Jump to session in Chat mode"
                >
                  <span className="board-pulse-dot" aria-hidden="true" />
                  <span>{session.title}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="board-section" aria-label={rail.titles.behaviours}>
          <h3 className="board-section-title">
            {rail.titles.behaviours} ({rail.behaviours.count})
          </h3>
          {rail.behaviours.count === 0 ? (
            <p className="muted-note">No expected behaviours recorded.</p>
          ) : (
            <>
              <ul className="board-layer-list">
                {visibleBehaviours.map(item => (
                  <li
                    key={item.id}
                    className={`board-layer-item ${item.layer.code === "verdict" ? "is-highlighted" : ""}`}
                    data-layer={item.layer.code}
                    data-layer-rail={item.layer.railStyle}
                  >
                    <span className="board-layer-text">{item.text}</span>
                    <LayerTag layer={item.layer} />
                  </li>
                ))}
              </ul>
              {hiddenBehaviours > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllBehaviours(true)}
                >
                  Show {hiddenBehaviours} more
                </button>
              )}
              {showAllBehaviours && rail.behaviours.count > rail.behaviours.visibleCount && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllBehaviours(false)}
                >
                  Show fewer
                </button>
              )}
            </>
          )}
        </section>

        <section className="board-section" aria-label={rail.titles.samples}>
          <h3 className="board-section-title">
            {rail.titles.samples} ({rail.samples.count})
          </h3>
          {rail.samples.count === 0 ? (
            <p className="muted-note">No samples attached to this feature.</p>
          ) : (
            <>
              <ul className="board-sample-list">
                {visibleSamples.map(sample => (
                  <li key={sample.id}>
                    <button
                      type="button"
                      className={`board-sample-item board-layer-item ${
                        sample.layer.code === "verdict" ? "is-highlighted" : ""
                      }`}
                      data-layer={sample.layer.code}
                      data-layer-rail={sample.layer.railStyle}
                      disabled={!sample.intent?.enabled}
                      title={sample.intent?.disabledReason ?? undefined}
                      onClick={() => {
                        if (sample.intent) onDispatchIntent(sample.intent);
                      }}
                    >
                      <div className="board-sample-top">
                        <span className="board-sample-text">{sample.text}</span>
                        <div className="board-sample-meta">
                          <LayerTag layer={sample.layer} />
                          <StatusTokenBadge
                            token={sample.status.token}
                            visual={sample.status.visual}
                            compact
                          />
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
                      {sample.summary && (
                        <div className="board-sample-summary">{sample.summary}</div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {hiddenSamples > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllSamples(true)}
                >
                  Show {hiddenSamples} more
                </button>
              )}
              {showAllSamples && rail.samples.count > rail.samples.visibleCount && (
                <button
                  type="button"
                  className="btn btn-sm btn-subtle board-collapse-toggle"
                  onClick={() => setShowAllSamples(false)}
                >
                  Show fewer
                </button>
              )}
            </>
          )}
        </section>

        <section className="board-section" aria-label={rail.titles.paths}>
          <button
            type="button"
            className="board-paths-toggle"
            aria-expanded={pathsExpanded}
            onClick={() => setPathsExpanded(prev => !prev)}
          >
            <span className="board-section-title">
              {rail.titles.paths} ({rail.paths.count})
            </span>
            <span className="board-paths-chevron" aria-hidden="true">
              {pathsExpanded ? "▾" : "▸"}
            </span>
          </button>
          {pathsExpanded &&
            (rail.paths.count === 0 ? (
              <p className="muted-note">No paths mapped.</p>
            ) : (
              <div className="board-path-list">
                {rail.paths.items.map(path => (
                  <code key={path} className="loc-chip">
                    {path}
                  </code>
                ))}
              </div>
            ))}
        </section>
      </div>
    </div>
  );
}

function L2SampleRail({
  rail,
  onDispatchIntent,
}: {
  rail: L2RailViewModel;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return (
    <div className="board-rail-content" data-rail-level="L2">
      <div className="board-rail-header">
        <div className="board-rail-nav-row">
          {rail.backIntent && (
            <button
              type="button"
              className="board-back-link"
              disabled={!rail.backIntent.enabled}
              title={rail.backIntent.disabledReason ?? undefined}
              onClick={() => onDispatchIntent(rail.backIntent!)}
            >
              ← {rail.featureTitle}
            </button>
          )}
          {rail.zoomOutIntent && (
            <button
              type="button"
              className="btn-icon"
              disabled={!rail.zoomOutIntent.enabled}
              title={rail.zoomOutIntent.disabledReason ?? "Back to feature (Esc)"}
              aria-label="Back to feature"
              onClick={() => onDispatchIntent(rail.zoomOutIntent!)}
            >
              ×
            </button>
          )}
        </div>

        <div className="board-detail-title-row">
          <h2 className="board-detail-title">{rail.text}</h2>
        </div>

        <div className="board-card-badges">
          <StatusTokenBadge token={rail.status.token} visual={rail.status.visual} />
          <LayerTag layer={rail.layer} />
          {rail.boundBy && <span className="board-bound-by">{rail.boundBy}</span>}
        </div>

        {rail.askAgentIntent && (
          <div className="board-rail-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!rail.askAgentIntent.enabled}
              title={rail.askAgentIntent.disabledReason ?? undefined}
              onClick={() => onDispatchIntent(rail.askAgentIntent!)}
            >
              Ask an agent
            </button>
          </div>
        )}
      </div>

      <div className="board-rail-scroll">
        {(rail.input !== undefined || rail.output !== undefined) && (
          <section className="board-section">
            <h3 className="board-section-title">Example</h3>
            <div
              className={`board-layer-item board-l2-io ${
                rail.layer.code === "verdict" ? "is-highlighted" : ""
              }`}
              data-layer={rail.layer.code}
              data-layer-rail={rail.layer.railStyle}
            >
              <div>
                <span className="board-kv-label">Input</span>
                <div className="board-kv-val">{rail.input ?? "—"}</div>
              </div>
              <span className="board-io-arrow" aria-hidden="true">
                →
              </span>
              <div>
                <span className="board-kv-label">Output</span>
                <div className="board-kv-val">{rail.output ?? "—"}</div>
              </div>
            </div>
          </section>
        )}

        {rail.reasons.length > 0 && (
          <section className="board-section" aria-label="Status reasons">
            <h3 className="board-section-title">Reasons</h3>
            <ul className="board-reason-list">
              {rail.reasons.map(reason => (
                <li key={reason.code} className="board-reason-item">
                  {reason.text}
                </li>
              ))}
            </ul>
          </section>
        )}

        {rail.failureMessage !== null && (
          <section className="board-section" aria-label="Failure message">
            <h3 className="board-section-title">Failure message</h3>
            <pre className="board-failure-box">{rail.failureMessage}</pre>
          </section>
        )}

        <section className="board-section" aria-label="Test source">
          <h3 className="board-section-title">Test source</h3>
          {rail.source.code === "found" ? (
            <div className="board-source-card">
              <div className="board-source-meta">
                <code className="board-source-file">{rail.source.file}</code>
                <span className="board-source-range">
                  L{rail.source.startLine}
                  {rail.source.endLine !== rail.source.startLine
                    ? `–${rail.source.endLine}`
                    : ""}
                </span>
                <code className="board-sha" title={rail.source.commit}>
                  {formatShortSha(rail.source.commit)}
                </code>
              </div>
              <div className="board-source-lines" role="region" aria-label="Test source code">
                {rail.source.lines.map(line => (
                  <div key={line.lineNumber} className="board-source-line">
                    <span className="board-source-gutter" aria-hidden="true">
                      {line.lineNumber}
                    </span>
                    <code className="board-source-code">{line.text || " "}</code>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="muted-note">{rail.source.text}</p>
          )}
        </section>

        <section className="board-section" aria-label="Run history">
          <h3 className="board-section-title">History ({rail.history.length})</h3>
          {rail.history.length === 0 ? (
            <p className="muted-note">No run history recorded for this sample.</p>
          ) : (
            <ul className="board-history-list">
              {rail.history.map((entry, idx) => (
                <li key={`${entry.commit}-${entry.startedAt}-${idx}`} className="board-history-item">
                  <span className="board-history-result" data-result-code={entry.result.code}>
                    {entry.result.text}
                  </span>
                  <code className="board-sha" title={entry.commit}>
                    {formatShortSha(entry.commit)}
                  </code>
                  <span className="board-history-time" title={entry.startedAt}>
                    {entry.startedAtLabel}
                  </span>
                  <code className="board-history-duration">{entry.durationLabel}</code>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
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
  const [sceneState, setSceneState] = useState<SceneLoadState>({ kind: "idle" });
  const [sampleState, setSampleState] = useState<SampleLoadState>({ kind: "idle" });
  const [nav, dispatchNav] = useReducer(reduceBoardNav, initialBoardNav);
  const [lens, setLens] = useState<BoardLens>("all");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [moveDialogTarget, setMoveDialogTarget] = useState<{
    featureId: string;
    expectedRev: number;
  } | null>(null);
  const [draftSessionByProject, setDraftSessionByProject] = useState<Record<string, string>>({});
  const [draggingFeatureId, setDraggingFeatureId] = useState<string | null>(null);
  const [dragOverTargetKey, setDragOverTargetKey] = useState<string | null>(null);
  const [viewport, setViewport] = useState<BoardViewportMeasurement | null>(null);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const mapPaneRef = useRef<HTMLDivElement | null>(null);
  const projectId = project?.id ?? null;
  const projectIdRef = useRef<string | null>(projectId);
  projectIdRef.current = projectId;
  const sceneFetchTokenRef = useRef(0);
  const sampleFetchTokenRef = useRef(0);

  const scene = sceneState.kind === "ready" ? sceneState.scene : null;
  const activeSampleScene = sampleState.kind === "ready" ? sampleState.sample : null;
  const sceneBoundsKey = scene
    ? `${scene.map.bounds.x}:${scene.map.bounds.y}:${scene.map.bounds.w}:${scene.map.bounds.h}`
    : "";
  const sceneCardCount = scene ? scene.map.branches.length + scene.map.leaves.length : 0;
  const measuredContainerWidthPx = viewport?.containerWidthPx ?? null;

  const measureViewport = useCallback(() => {
    const next = readBoardViewportMeasurement(bodyRef.current, mapPaneRef.current);
    if (!next) return;
    setViewport(prev => mergeBoardViewportMeasurement(prev, next));
  }, []);

  useLayoutEffect(() => {
    if (!projectId || sceneState.kind !== "ready") {
      setViewport(null);
      return;
    }
    measureViewport();
  }, [
    projectId,
    sceneState.kind,
    sceneBoundsKey,
    sceneCardCount,
    measuredContainerWidthPx,
    measureViewport,
  ]);

  useEffect(() => {
    if (!projectId || sceneState.kind !== "ready") return;
    const bodyNode = bodyRef.current;
    const mapNode = mapPaneRef.current;
    if (!bodyNode || !mapNode) return;
    measureViewport();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measureViewport);
      return () => window.removeEventListener("resize", measureViewport);
    }
    const observer = new ResizeObserver(() => measureViewport());
    observer.observe(bodyNode);
    observer.observe(mapNode);
    return () => observer.disconnect();
  }, [projectId, sceneState.kind, measureViewport]);

  const fetchScene = useCallback(
    async (id: string, showLoading: boolean) => {
      const requestToken = ++sceneFetchTokenRef.current;
      if (showLoading) {
        setSceneState({ kind: "loading" });
      }
      const result = await api.getBoardScene(id);
      if (projectIdRef.current !== id || requestToken !== sceneFetchTokenRef.current) {
        return;
      }
      if (result.status === "ok") {
        setSceneState(prev => ({
          kind: "ready",
          scene: result.scene,
          revisionTick: prev.kind === "ready" ? prev.revisionTick + 1 : 1,
        }));
        dispatchNav({ type: "reconcile", scene: result.scene });
      } else if (result.status === "not_found") {
        setSceneState({ kind: "not_found", message: result.message });
        dispatchNav({ type: "go_to_board" });
      } else {
        setSceneState({ kind: "error", message: result.message });
      }
    },
    [api],
  );

  const fetchSampleScene = useCallback(
    async (id: string, featureId: string, sampleId: string, showLoading: boolean) => {
      const requestToken = ++sampleFetchTokenRef.current;
      if (showLoading) {
        setSampleState({ kind: "loading", featureId, sampleId });
      }
      const result = await api.getBoardSampleScene(id, featureId, sampleId);
      if (projectIdRef.current !== id || requestToken !== sampleFetchTokenRef.current) {
        return;
      }
      if (result.status === "ok") {
        setSampleState({ kind: "ready", sample: result.sample });
      } else if (result.status === "not_found") {
        setSampleState({
          kind: "not_found",
          featureId,
          sampleId,
          message: result.message,
        });
      } else {
        setSampleState({
          kind: "error",
          featureId,
          sampleId,
          message: result.message,
        });
      }
    },
    [api],
  );

  const refetcherRef = useRef(
    createDebouncedBoardRefetcher(targetProjectId => {
      void fetchScene(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS),
  );

  useEffect(() => {
    const refetcher = createDebouncedBoardRefetcher(targetProjectId => {
      void fetchScene(targetProjectId, false);
    }, BOARD_REFETCH_DEBOUNCE_MS);
    refetcherRef.current = refetcher;
    return () => refetcher.cancel();
  }, [fetchScene]);

  useEffect(() => {
    setActionError(null);
    setConflictNotice(null);
    setDraftDialogOpen(false);
    setMoveDialogTarget(null);
    setDraggingFeatureId(null);
    setDragOverTargetKey(null);
    setSampleState({ kind: "idle" });
    refetcherRef.current.cancel();
    dispatchNav({ type: "go_to_board" });

    if (!projectId) {
      setSceneState({ kind: "idle" });
      return;
    }

    void fetchScene(projectId, true);
  }, [fetchScene, projectId]);

  const revisionTick = sceneState.kind === "ready" ? sceneState.revisionTick : 0;
  const navSampleFeatureId = nav.level === "L2" ? nav.featureId : null;
  const navSampleId = nav.level === "L2" ? nav.sampleId : null;

  useEffect(() => {
    if (!projectId || !navSampleFeatureId || !navSampleId) {
      sampleFetchTokenRef.current += 1;
      setSampleState({ kind: "idle" });
      return;
    }
    const showLoading =
      sampleState.kind !== "ready" ||
      sampleState.sample.featureId !== navSampleFeatureId ||
      sampleState.sample.id !== navSampleId;
    void fetchSampleScene(projectId, navSampleFeatureId, navSampleId, showLoading);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchSampleScene, navSampleFeatureId, navSampleId, projectId, revisionTick]);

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

  const layout = useMemo(() => {
    if (!scene) return null;
    const input = resolveBoardLayoutInput(viewport);
    if (!input) return null;
    return layoutBoardScene(scene, input.containerWidthPx, "L0", "all", {
      mapClientWidthPx: input.mapClientWidthPx,
    });
  }, [scene, viewport]);
  const headerVm = useMemo(
    () => (scene ? buildBoardHeaderViewModel(scene, nav, lens, activeSampleScene) : null),
    [scene, nav, lens, activeSampleScene],
  );
  const hudVm = headerVm?.hud ?? null;
  const trunkVm = useMemo(
    () => (scene ? buildTrunkViewModel(scene, project?.name) : null),
    [scene, project?.name],
  );
  const branchNodeVms = useMemo(
    () => (scene ? buildBranchNodeViewModels(scene, lens) : []),
    [scene, lens],
  );
  const cardVms = useMemo(() => (scene ? buildCardViewModels(scene, lens) : []), [scene, lens]);
  const l0RailVm = useMemo(() => (scene ? buildL0RailViewModel(scene) : null), [scene]);
  const branchRailVm = useMemo(
    () => (scene && nav.level === "branch" ? buildBranchRailViewModel(scene, nav.branchId) : null),
    [scene, nav],
  );
  const l1RailVm = useMemo(
    () =>
      scene && (nav.level === "L1" || nav.level === "L2")
        ? buildL1RailViewModel(scene, nav.featureId)
        : null,
    [scene, nav],
  );
  const l2RailVm = useMemo(
    () =>
      nav.level === "L2" &&
      activeSampleScene &&
      activeSampleScene.featureId === nav.featureId &&
      activeSampleScene.id === nav.sampleId
        ? buildL2RailViewModel(activeSampleScene, scene)
        : null,
    [activeSampleScene, nav, scene],
  );

  function navigateTo(next: BoardNavState) {
    if (next.level === "L0") {
      dispatchNav({ type: "go_to_board" });
    } else if (next.level === "branch") {
      dispatchNav({ type: "select_branch", branchId: next.branchId });
    } else if (next.level === "L1") {
      dispatchNav({ type: "select_feature", featureId: next.featureId });
    } else {
      dispatchNav({
        type: "select_sample",
        featureId: next.featureId,
        sampleId: next.sampleId,
      });
    }
  }

  const dispatchIntent = useCallback(
    async (intent: BoardIntent) => {
      if (!projectId || !scene) return;
      const isMutation =
        intent.code === "run_tests" ||
        intent.code === "mark_seen" ||
        intent.code === "move_feature";

      if (isMutation && intent.enabled && actionBusy) return;
      if (isMutation && intent.enabled) {
        setActionBusy(true);
        setActionError(null);
        setConflictNotice(null);
      }

      const context: BoardIntentContext = {
        projectId,
        scene,
        sampleScene: activeSampleScene,
        lastSeq,
        api,
        navigate: navigateTo,
        zoomOut: () => dispatchNav({ type: "escape", scene }),
        setLens: nextLens => setLens(nextLens),
        openDraftDialog: () => {
          setDraftDialogOpen(true);
          onRefreshCatalog();
        },
        onDraftStarted: sessionId => {
          setDraftSessionByProject(prev => ({ ...prev, [projectId]: sessionId }));
          setActionError(null);
          setConflictNotice(null);
          refetcherRef.current.trigger(projectId);
        },
        openMoveDialog: (featureId, expectedRev) => {
          setMoveDialogTarget({ featureId, expectedRev });
        },
        onAskAgent,
        refetchScene: () => fetchScene(projectId, false),
        onConflict: message => setConflictNotice(message),
        onError: message => setActionError(message),
      };

      try {
        await dispatchBoardIntent(intent, context);
      } finally {
        if (isMutation && intent.enabled) {
          setActionBusy(false);
        }
      }
    },
    [
      actionBusy,
      activeSampleScene,
      api,
      fetchScene,
      lastSeq,
      onAskAgent,
      onRefreshCatalog,
      projectId,
      scene,
    ],
  );

  // Esc = zoom_out via scene intent
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || modalOpen || draftDialogOpen || moveDialogTarget) return;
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
      if (nav.level === "branch" && branchRailVm?.zoomOutIntent) {
        void dispatchIntent(branchRailVm.zoomOutIntent);
      } else if (nav.level === "L1" && l1RailVm?.header.zoomOutIntent) {
        void dispatchIntent(l1RailVm.header.zoomOutIntent);
      } else if (nav.level === "L2") {
        const zoomOutIntent = l2RailVm?.zoomOutIntent ?? {
          code: "zoom_out" as const,
          enabled: true,
          disabledReason: null,
        };
        void dispatchIntent(zoomOutIntent);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    branchRailVm,
    dispatchIntent,
    draftDialogOpen,
    l1RailVm,
    l2RailVm,
    modalOpen,
    moveDialogTarget,
    nav.level,
  ]);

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

  function handleSlotDragOver(targetKey: string, event: DragEvent) {
    if (!draggingFeatureId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverTargetKey !== targetKey) {
      setDragOverTargetKey(targetKey);
    }
  }

  function handleSlotDrop(targetSlot: BoardSlot, event: DragEvent) {
    event.preventDefault();
    const sourceId = draggingFeatureId || event.dataTransfer.getData("text/plain");
    setDraggingFeatureId(null);
    setDragOverTargetKey(null);
    if (!sourceId) return;
    const sourceCard = cardVms.find(card => card.featureId === sourceId);
    if (!sourceCard?.moveIntent) return;
    const { branchId, place } = sourceCard.moveIntent.params;
    if (branchId === targetSlot.branchId && place === targetSlot.place) return;
    void dispatchIntent({
      ...sourceCard.moveIntent,
      params: { ...sourceCard.moveIntent.params, ...targetSlot },
    });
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

  if (sceneState.kind === "loading" || sceneState.kind === "idle") {
    return (
      <section className="board-empty" aria-label="Board mode">
        <div className="board-empty-card">
          <h2>Loading board…</h2>
          <p>Fetching board scene for {project.name}.</p>
        </div>
      </section>
    );
  }

  if (sceneState.kind === "not_found") {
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
              onClick={() => void fetchScene(project.id, true)}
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

  if (sceneState.kind === "error" || !scene || !headerVm || !hudVm || !l0RailVm) {
    return (
      <section className="board-empty" aria-label="Board mode">
        <div className="board-empty-card">
          <h2>Could not load board</h2>
          <p>{sceneState.kind === "error" ? sceneState.message : "Unknown error"}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void fetchScene(project.id, true)}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const branchById = new Map(branchNodeVms.map(branch => [branch.branchId, branch]));
  const cardById = new Map(cardVms.map(card => [card.featureId, card]));
  const moveCard = moveDialogTarget ? cardById.get(moveDialogTarget.featureId) : undefined;
  const draftAction = hudVm.actionControls.find(c => c.intent.code === "draft_board");
  const isMapEmpty = branchNodeVms.length === 0 && cardVms.length === 0;

  return (
    <section className="board-view" aria-label={`Board for ${project.name}`}>
      <header className="board-header">
        <div className="board-header-row board-header-nav-row">
          <nav className="board-breadcrumbs" aria-label="Board navigation">
            {headerVm.breadcrumbs.map((crumb, idx) => (
              <span
                key={`${crumb.kind}-${idx}`}
                className={`board-crumb-wrap is-${crumb.role}`}
                data-crumb-role={crumb.role}
              >
                {idx > 0 && (
                  <span className="board-crumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                {crumb.intent ? (
                  <button
                    type="button"
                    className="board-crumb-btn"
                    disabled={!crumb.intent.enabled}
                    title={crumb.intent.disabledReason ?? crumb.title}
                    onClick={() => void dispatchIntent(crumb.intent!)}
                  >
                    {crumb.text}
                  </button>
                ) : (
                  <span
                    className={`board-crumb ${crumb.isCurrent ? "is-active" : ""}`}
                    aria-current={crumb.isCurrent ? "page" : undefined}
                    title={crumb.title}
                  >
                    {crumb.text}
                  </span>
                )}
              </span>
            ))}

            {headerVm.showEscHint && (
              <span className="board-esc-hint" title="Press Escape to zoom out">
                Esc ↑
              </span>
            )}
          </nav>

          <div className="board-header-controls">
            <div className="board-lens-toggle" role="group" aria-label="Map lens">
              {hudVm.lensControls.map(control => (
                <button
                  key={control.lens}
                  type="button"
                  className={`board-lens-btn ${control.active ? "is-active" : ""}`}
                  aria-pressed={control.active}
                  disabled={!control.intent.enabled}
                  title={control.intent.disabledReason ?? undefined}
                  onClick={() => void dispatchIntent(control.intent)}
                >
                  {control.label}
                </button>
              ))}
            </div>

            <div className="board-header-actions">
              {hudVm.actionControls.map(control => (
                <button
                  key={control.intent.code}
                  type="button"
                  className={`btn btn-sm ${
                    control.tone === "primary" ? "btn-primary" : "btn-subtle"
                  }`}
                  disabled={!control.intent.enabled || actionBusy}
                  title={control.intent.disabledReason ?? undefined}
                  onClick={() => void dispatchIntent(control.intent)}
                >
                  {control.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="board-header-row board-header-hud-row">
          <div className="board-counts" aria-label="Board counts">
            {hudVm.counts.map(item => (
              <span
                key={item.key}
                className={`board-count-pill ${item.emphasized ? "is-emphasized" : ""}`}
                data-count-key={item.key}
                data-board-status={item.statusCode ?? undefined}
              >
                {item.label} <strong>{item.count}</strong>
              </span>
            ))}
            {hudVm.coverageGap > 0 && (
              <span className="board-count-pill">
                Unmapped <strong>{hudVm.coverageGap}</strong>
              </span>
            )}
          </div>

          <div className="board-run-meta">
            <span className="board-meta-item" title={`HEAD ${hudVm.head}`}>
              HEAD <code>{formatShortSha(hudVm.head)}</code>
            </span>
            {hudVm.running && <span className="board-meta-item">Running tests…</span>}
            {hudVm.lastRun ? (
              <span
                className={`board-meta-item is-last-run ${
                  hudVm.lastRun.isFailure ? "is-run-failure" : ""
                }`}
                title={`${hudVm.lastRun.text} (${hudVm.lastRun.startedAt})`}
              >
                {hudVm.lastRun.text}
              </span>
            ) : !hudVm.running ? (
              <span className="board-meta-item">No test runs yet</span>
            ) : null}
          </div>
        </div>

        {activeDraftSessionId && !isMapEmpty && (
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

      <div ref={bodyRef} className="board-body" data-zoom-level={nav.level} data-lens={lens}>
        <div ref={mapPaneRef} className="board-map-pane" aria-label="Feature map">
          {isMapEmpty ? (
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

                {draftAction && (
                  <div className="board-empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!draftAction.intent.enabled || actionBusy}
                      title={draftAction.intent.disabledReason ?? undefined}
                      onClick={() => void dispatchIntent(draftAction.intent)}
                    >
                      Draft the board
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {trunkVm && (
                <div className="board-trunk-line">
                  {trunkVm.projectName && (
                    <strong className="board-trunk-project">{trunkVm.projectName}</strong>
                  )}
                  <span className="board-trunk-sentence">{trunkVm.sentence}</span>
                </div>
              )}

              {layout && (
                <div
                  className={`board-map-canvas ${draggingFeatureId ? "is-dragging-card" : ""}`}
                  style={{
                    width: `${layout.canvas.widthPx}px`,
                    height: `${layout.canvas.heightPx}px`,
                  }}
                >
                  {layout.trunkBar && (
                    <div
                      className="board-trunk-bar"
                      aria-hidden="true"
                      style={{
                        left: `${layout.trunkBar.left}px`,
                        top: `${layout.trunkBar.top}px`,
                        width: `${layout.trunkBar.width}px`,
                        height: `${layout.trunkBar.height}px`,
                      }}
                    />
                  )}

                  {layout.dividers.map(divider => (
                    <div
                      key={`divider-${divider.branchId}`}
                      className="board-branch-divider"
                      aria-hidden="true"
                      style={{
                        left: `${divider.left}px`,
                        top: `${divider.top}px`,
                        width: `${divider.width}px`,
                      }}
                    />
                  ))}

                  {layout.branches.map(positioned => {
                    const branch = branchById.get(positioned.branchId);
                    if (!branch) return null;
                    const selected = nav.level === "branch" && nav.branchId === branch.branchId;
                    return (
                      <div key={branch.branchId}>
                        <BranchNode
                          branch={branch}
                          positioned={positioned}
                          selected={selected}
                          onDispatchIntent={intent => void dispatchIntent(intent)}
                        />
                        <BranchConnector connector={positioned.connector} />
                      </div>
                    );
                  })}

                  {draggingFeatureId &&
                    layout.freePlaces.map((free, idx) => {
                      const key = `free-${idx}`;
                      const isDropTarget = dragOverTargetKey === key;
                      return (
                        <div
                          key={key}
                          className={`board-free-slot ${isDropTarget ? "is-drop-target" : ""}`}
                          style={{
                            left: `${free.pxRect.left}px`,
                            top: `${free.pxRect.top}px`,
                            width: `${free.pxRect.width}px`,
                            height: `${free.pxRect.height}px`,
                          }}
                          onDragOver={event => handleSlotDragOver(key, event)}
                          onDragLeave={() => {
                            if (dragOverTargetKey === key) setDragOverTargetKey(null);
                          }}
                          onDrop={event => handleSlotDrop(free.slot, event)}
                          aria-label="Open drop slot"
                        />
                      );
                    })}

                  {layout.leaves.map(positioned => {
                    const card = cardById.get(positioned.featureId);
                    if (!card) return null;
                    const dropKey = `card-${card.featureId}`;
                    const selected =
                      (nav.level === "L1" || nav.level === "L2") &&
                      nav.featureId === card.featureId;
                    return (
                      <SceneCard
                        key={card.featureId}
                        card={card}
                        positioned={positioned}
                        selected={selected}
                        mutationBusy={actionBusy}
                        isDragging={draggingFeatureId === card.featureId}
                        isDropTarget={
                          dragOverTargetKey === dropKey && draggingFeatureId !== card.featureId
                        }
                        onDispatchIntent={intent => void dispatchIntent(intent)}
                        onDragStart={event => {
                          setDraggingFeatureId(card.featureId);
                          event.dataTransfer.setData("text/plain", card.featureId);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragOver={event => handleSlotDragOver(dropKey, event)}
                        onDragLeave={() => {
                          if (dragOverTargetKey === dropKey) setDragOverTargetKey(null);
                        }}
                        onDrop={event => handleSlotDrop(positioned.slot, event)}
                        onDragEnd={() => {
                          setDraggingFeatureId(null);
                          setDragOverTargetKey(null);
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <aside
          className="board-rail-pane"
          style={layout ? { width: `${layout.areas.railArea.width}px` } : undefined}
          aria-label="Board detail rail"
        >
          {nav.level === "L0" && (
            <L0AttentionRail
              rail={l0RailVm}
              onDispatchIntent={intent => void dispatchIntent(intent)}
            />
          )}

          {nav.level === "branch" && branchRailVm && (
            <BranchRail
              key={`branch:${branchRailVm.branchId}`}
              rail={branchRailVm}
              onDispatchIntent={intent => void dispatchIntent(intent)}
            />
          )}

          {nav.level === "branch" && !branchRailVm && (
            <L0AttentionRail
              rail={l0RailVm}
              onDispatchIntent={intent => void dispatchIntent(intent)}
            />
          )}

          {nav.level === "L1" && l1RailVm && (
            <L1FeatureRail
              key={`L1:${l1RailVm.featureId}`}
              rail={l1RailVm}
              mutationBusy={actionBusy}
              onDispatchIntent={intent => void dispatchIntent(intent)}
              onJumpToSession={onJumpToSession}
            />
          )}

          {nav.level === "L1" && !l1RailVm && (
            <L0AttentionRail
              rail={l0RailVm}
              onDispatchIntent={intent => void dispatchIntent(intent)}
            />
          )}

          {nav.level === "L2" && (
            <>
              {l2RailVm ? (
                <L2SampleRail
                  key={`L2:${l2RailVm.featureId}:${l2RailVm.sampleId}`}
                  rail={l2RailVm}
                  onDispatchIntent={intent => void dispatchIntent(intent)}
                />
              ) : sampleState.kind === "error" || sampleState.kind === "not_found" ? (
                <div className="board-rail-content" data-rail-level="L2">
                  <div className="board-rail-header">
                    <button
                      type="button"
                      className="board-back-link"
                      onClick={() =>
                        void dispatchIntent(
                          cardById.get(nav.featureId)?.selectIntent ?? {
                            code: "zoom_out",
                            enabled: true,
                            disabledReason: null,
                          },
                        )
                      }
                    >
                      ← {l1RailVm?.header.title ?? "Back to feature"}
                    </button>
                  </div>
                  <div className="board-rail-empty">
                    <p className="board-rail-empty-title">Could not load sample</p>
                    <p className="board-rail-empty-meta">{sampleState.message}</p>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        void fetchSampleScene(project.id, nav.featureId, nav.sampleId, true)
                      }
                    >
                      Retry
                    </button>
                  </div>
                </div>
              ) : (
                <div className="board-rail-content" data-rail-level="L2">
                  <div className="board-rail-header">
                    <button
                      type="button"
                      className="board-back-link"
                      onClick={() =>
                        void dispatchIntent(
                          cardById.get(nav.featureId)?.selectIntent ?? {
                            code: "zoom_out",
                            enabled: true,
                            disabledReason: null,
                          },
                        )
                      }
                    >
                      ← {l1RailVm?.header.title ?? "Back to feature"}
                    </button>
                  </div>
                  <div className="board-rail-empty">
                    <p className="board-rail-empty-title">Loading sample…</p>
                  </div>
                </div>
              )}
            </>
          )}
        </aside>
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

      {moveDialogTarget && moveCard?.moveIntent && (
        <MoveFeatureDialog
          scene={scene}
          featureId={moveDialogTarget.featureId}
          busy={actionBusy}
          onConfirmMove={async slot => {
            await dispatchIntent({
              ...moveCard.moveIntent!,
              params: {
                featureId: moveDialogTarget.featureId,
                expectedRev: moveDialogTarget.expectedRev,
                ...slot,
              },
            });
            setMoveDialogTarget(null);
          }}
          onClose={() => setMoveDialogTarget(null)}
        />
      )}
    </section>
  );
}
