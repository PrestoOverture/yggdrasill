import { Fragment, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { BoardIntent } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  localizeBoardDisabledReason,
  resolveFeatureDisplayName,
  resolveFeatureNodeBox,
  type BoardPxRect,
  type BranchNodeViewModel,
  type FeatureNodeViewModel,
  type PositionedBranch,
  type PositionedFeature,
} from "../state/board.js";
import { BoardNodeMarkers, ConcernIcon, FeatureName, FeatureSignal, TreeStatusGlyph } from "./BoardNodeContent.js";

function branchMapStyle(positioned: { pxRect: BoardPxRect } | undefined): CSSProperties | undefined {
  if (!positioned) return undefined;
  const { left, top, width, height } = positioned.pxRect;
  // Keep line-1 vertically centred on the incoming/outgoing edge (top + height / 2)
  // while letting the button grow downward so the selection outline wraps a 2-line subtitle.
  const line1HalfHeightPx = 8;
  const paddingTop = Math.max(2, Math.round(height / 2 - line1HalfHeightPx));
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    minHeight: `${height}px`,
    paddingTop: `${paddingTop}px`,
  };
}

function featureMapStyle(
  positioned: { pxRect: BoardPxRect } | undefined,
  options: { canvasWidthPx?: number; constrainWidth: boolean },
): CSSProperties | undefined {
  if (!positioned) return undefined;
  const box = resolveFeatureNodeBox(positioned.pxRect, options);
  return {
    left: `${box.left}px`,
    top: `${box.top}px`,
    height: `${box.height}px`,
    ...(box.width !== undefined ? { width: `${box.width}px` } : { width: "max-content" }),
    ...(box.minWidth !== undefined ? { minWidth: `${box.minWidth}px` } : {}),
    ...(box.maxWidth !== undefined ? { maxWidth: `${box.maxWidth}px` } : {}),
  };
}

export function BranchNode({
  branch,
  positioned,
  selected,
  highlighted,
  leaderHighlighted,
  tabIndex,
  setNodeRef,
  onDispatchIntent,
  onKeyDown,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  subtitleLines,
}: {
  subtitleLines?: number;
  branch: BranchNodeViewModel;
  /** Its place on the map. Without one the branch is a heading of the one-column Tree. */
  positioned?: PositionedBranch;
  selected: boolean;
  highlighted: boolean;
  leaderHighlighted: boolean;
  tabIndex: 0 | -1;
  setNodeRef: (el: HTMLElement | null) => void;
  onDispatchIntent: (intent: BoardIntent) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
}) {
  return (
    <button
      ref={setNodeRef}
      type="button"
      role="treeitem"
      tabIndex={tabIndex}
      className={[
        "board-tree-branch",
        selected ? "is-selected" : "",
        highlighted ? "is-path-highlighted" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-branch-id={branch.branchId}
      data-salience={branch.effectiveSalience}
      data-board-status={branch.status.token.code}
      disabled={!branch.selectIntent?.enabled}
      title={branch.selectIntent?.disabledReason ?? `${branch.fullName} · ${branch.statusLine}`}
      aria-label={branch.ariaLabel}
      aria-selected={selected}
      style={branchMapStyle(positioned)}
      onClick={() => {
        if (branch.selectIntent) onDispatchIntent(branch.selectIntent);
      }}
      onKeyDown={onKeyDown}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
    >
      <div className="board-tree-branch-line-1">
        <span className="board-tree-status-mark" data-board-status={branch.status.token.code}>
          <TreeStatusGlyph visual={branch.status.dotVisual} />
        </span>
        <span className="board-tree-branch-name" title={branch.fullName}>
          {positioned ? resolveFeatureDisplayName(branch.name, branch.fullName) : branch.fullName}
        </span>
        {positioned && branch.hasOutgoingEdges && (
          <span
            className={`board-tree-leader ${leaderHighlighted ? "is-path-highlighted" : ""}`}
            data-salience={branch.effectiveSalience}
            aria-hidden="true"
          />
        )}
      </div>
      <span
        className="board-tree-branch-status"
        title={branch.statusLine}
        style={subtitleLines === undefined ? undefined : { maxHeight: `${subtitleLines * 12}px` }}
      >
        {branch.statusLine.split(" · ").map((part, index, parts) => (
          <Fragment key={part}>
            <span>{index < parts.length - 1 ? `${part} ·` : part}</span>{" "}
          </Fragment>
        ))}
      </span>
    </button>
  );
}

export function FeatureNode({
  feature,
  positioned,
  canvasWidthPx,
  selected,
  highlighted,
  leaderHighlighted,
  tabIndex,
  mutationBusy,
  isDragging,
  isDropTarget,
  setNodeRef,
  onDispatchIntent,
  onKeyDown,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  feature: FeatureNodeViewModel;
  /** Its place on the map. Without one the feature is a row of the one-column Tree and can't be dragged. */
  positioned?: PositionedFeature;
  canvasWidthPx?: number;
  selected: boolean;
  highlighted: boolean;
  leaderHighlighted: boolean;
  tabIndex: 0 | -1;
  mutationBusy: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  setNodeRef: (el: HTMLElement | null) => void;
  onDispatchIntent: (intent: BoardIntent) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}) {
  const line1 = feature.visibleLines.find(line => line.line === 1);
  const rawLine2 = feature.visibleLines.find(line => line.line === 2);
  const line2 =
    rawLine2 &&
    !(rawLine2.signal.code === "active" && feature.nodeMarks.workMark?.kind === "working")
      ? rawLine2
      : undefined;
  const canDrag = Boolean(positioned && feature.moveIntent?.enabled && !mutationBusy);

  return (
    <div
      className={[
        "board-tree-feature",
        line2 ? "has-signal" : "",
        selected ? "is-selected" : "",
        highlighted ? "is-path-highlighted" : "",
        isDragging ? "is-dragging" : "",
        isDropTarget ? "is-drop-target" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-feature-id={feature.featureId}
      data-salience={feature.effectiveSalience}
      data-board-status={line1?.status.token.code ?? "untested"}
      data-work-status={feature.workStatus.isWorking ? "working" : undefined}
      data-executing={feature.workStatus.isExecuting ? "true" : "false"}
      data-planned={feature.workStatus.isPlanned ? "true" : undefined}
      data-merged={feature.workStatus.isMerged ? "true" : undefined}
      data-problem={feature.workStatus.isProblem ? "true" : undefined}
      data-verified={feature.workStatus.isVerified ? "true" : undefined}
      data-filter-dimmed={feature.filterDimmed ? "true" : undefined}
      data-filter-match={feature.filterMatch ? "true" : undefined}
      style={featureMapStyle(positioned, {
        canvasWidthPx,
        constrainWidth: Boolean(feature.nodeMarks.showSamples && feature.hasOutgoingTwig),
      })}
      draggable={canDrag}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        ref={setNodeRef}
        type="button"
        role="treeitem"
        tabIndex={tabIndex}
        className="board-tree-feature-btn"
        disabled={!feature.selectIntent?.enabled}
        title={feature.selectIntent?.disabledReason ?? feature.fullTitle}
        aria-label={feature.ariaLabel}
        aria-selected={selected}
        onClick={() => {
          if (feature.selectIntent) onDispatchIntent(feature.selectIntent);
        }}
        onKeyDown={onKeyDown}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onFocus={onFocus}
      >
        {line1 && (
          <div className="board-tree-feature-line-1">
            {feature.nodeMarks.evidenceMark.kind === "concern" ? (
              <span
                className="board-tree-status-mark board-concern-status-mark"
                data-concern={feature.nodeMarks.evidenceMark.code}
                data-emphasized={feature.nodeMarks.evidenceMark.emphasized}
                data-evidence-mark="concern"
                role="img"
                aria-label={feature.nodeMarks.evidenceMark.label}
                title={feature.nodeMarks.evidenceMark.label}
              >
                <ConcernIcon />
              </span>
            ) : (
              <span
                className="board-tree-status-mark"
                data-board-status={feature.nodeMarks.evidenceMark.code}
                data-evidence-mark="status"
                role="img"
                aria-label={feature.nodeMarks.evidenceMark.label}
                title={feature.nodeMarks.evidenceMark.label}
              >
                <TreeStatusGlyph visual={feature.nodeMarks.evidenceMark.dotVisual} />
              </span>
            )}
            <FeatureName
              className="board-tree-feature-name"
              fullTitle={feature.fullTitle}
              name={positioned ? resolveFeatureDisplayName(line1.title, feature.fullTitle) : feature.fullTitle}
            />
            <BoardNodeMarkers nodeMarks={feature.nodeMarks} />
            {positioned && feature.hasOutgoingTwig && feature.nodeMarks.showSamples && (
              <span
                className={`board-tree-leader ${leaderHighlighted ? "is-path-highlighted" : ""}`}
                data-salience={feature.effectiveSalience}
                aria-hidden="true"
              />
            )}
          </div>
        )}

        {line2 && (
          <FeatureSignal
            className="board-tree-feature-signal"
            textClassName="board-tree-feature-signal-text"
            signal={line2.signal}
            showTitle
            executing={feature.workStatus.isExecuting}
          />
        )}
      </button>

      {feature.moveIntent && (
        <button
          type="button"
          tabIndex={-1}
          className="btn btn-sm btn-subtle board-feature-move-btn"
          draggable={false}
          disabled={!feature.moveIntent.enabled || mutationBusy}
          title={
            localizeBoardDisabledReason(feature.moveIntent.disabledReason) ??
            STRINGS.board.moveFeatureHint
          }
          aria-label={`${STRINGS.board.moveButton} ${feature.fullTitle}`}
          onClick={event => {
            event.stopPropagation();
            if (feature.moveIntent) onDispatchIntent(feature.moveIntent);
          }}
        >
          {STRINGS.board.moveButton}
        </button>
      )}
    </div>
  );
}
