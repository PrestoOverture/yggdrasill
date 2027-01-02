import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import type { BoardIntent, BoardScene } from "@ygg/protocol";
import {
  buildTreeList,
  sameTreeNode,
  sampleNodeKey,
  treeNodeKey,
  type BranchNodeViewModel,
  type FeatureNodeViewModel,
  type SampleTooltipViewModel,
  type TreeHighlightPath,
  type TreeNodeId,
} from "../state/board.js";
import { SampleDotGlyph, SampleTooltipContent } from "./BoardNodeContent.js";
import { BranchNode, FeatureNode } from "./BoardTreeNodes.js";

/**
 * A press on the mouse already moves the focus. That closes the samples of the feature that had it
 * and the rows below move away before the click lands, so the focus waits for the click.
 */
function keepFocusUntilClick(event: ReactMouseEvent) {
  event.preventDefault();
}

function focusClickedNode(event: ReactMouseEvent) {
  (event.target as Element).closest<HTMLElement>('[role="treeitem"]')?.focus({ preventScroll: true });
}

/** The Tree where three columns have no room: each branch, then its features, one row each. */
export function BoardTreeList({
  label,
  scene,
  branches,
  features,
  selectedNode,
  focusedNode,
  tabStop,
  highlightPath,
  mutationBusy,
  tooltip,
  registerRef,
  onDispatchIntent,
  onKeyDown,
  onHover,
  onFocusNode,
  onLeave,
}: {
  label: string;
  scene: BoardScene;
  branches: readonly BranchNodeViewModel[];
  features: readonly FeatureNodeViewModel[];
  selectedNode: TreeNodeId | null;
  focusedNode: TreeNodeId | null;
  tabStop: TreeNodeId;
  highlightPath: TreeHighlightPath | null;
  mutationBusy: boolean;
  tooltip: { id: string; meta: SampleTooltipViewModel } | null;
  registerRef: (key: string) => (el: HTMLElement | null) => void;
  onDispatchIntent: (intent: BoardIntent) => void;
  onKeyDown: (node: TreeNodeId, event: ReactKeyboardEvent<HTMLElement>) => void;
  onHover: (node: TreeNodeId, inside: boolean) => void;
  onFocusNode: (node: TreeNodeId) => void;
  onLeave: () => void;
}) {
  const branchById = new Map(branches.map(branch => [branch.branchId, branch]));
  const featureById = new Map(features.map(feature => [feature.featureId, feature]));
  const nodeProps = (node: TreeNodeId) => ({
    tabIndex: sameTreeNode(tabStop, node) ? (0 as const) : (-1 as const),
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => onKeyDown(node, event),
    onMouseEnter: () => onHover(node, true),
    onMouseLeave: () => onHover(node, false),
    onFocus: () => onFocusNode(node),
  });

  const samplesOf = (feature: FeatureNodeViewModel) => (
    <div className="board-list-samples" data-filter-dimmed={feature.filterDimmed ? "true" : undefined}>
      {[...feature.samples].sort((a, b) => a.place - b.place).map(sample => {
        const node: TreeNodeId = { kind: "sample", featureId: feature.featureId, sampleId: sample.sampleId };
        const key = treeNodeKey(node);
        const selected = sameTreeNode(selectedNode, node);
        const highlighted = highlightPath?.sampleKeys.has(sampleNodeKey(feature.featureId, sample.sampleId));
        return (
          <button
            key={key}
            ref={registerRef(key)}
            type="button"
            role="treeitem"
            aria-label={sample.ariaLabel}
            aria-selected={selected}
            aria-describedby={tooltip?.meta.sampleId === sample.sampleId &&
              tooltip.meta.featureId === feature.featureId ? tooltip.id : undefined}
            className={[
              "board-sample-dot",
              selected ? "is-selected" : "",
              sameTreeNode(focusedNode, node) ? "is-focused" : "",
              highlighted ? "is-path-highlighted" : "",
            ].filter(Boolean).join(" ")}
            data-feature-id={feature.featureId}
            data-sample-id={sample.sampleId}
            data-board-status={sample.status.token.code}
            data-sample-planned={sample.planned ? "true" : undefined}
            data-sample-shape={sample.dotVisual.shape}
            data-salience={sample.effectiveSalience}
            onClick={() => {
              if (sample.selectIntent) onDispatchIntent(sample.selectIntent);
            }}
            {...nodeProps(node)}
          >
            <svg width={20} height={20} viewBox="-10 -10 20 20" aria-hidden="true">
              <SampleDotGlyph visual={sample.dotVisual} />
            </svg>
          </button>
        );
      })}
      {tooltip?.meta.featureId === feature.featureId && (
        <div id={tooltip.id} role="tooltip" className="board-sample-tooltip">
          <SampleTooltipContent meta={tooltip.meta} />
        </div>
      )}
    </div>
  );

  return (
    <div
      className="board-tree-list"
      role="tree"
      aria-label={label}
      onMouseDown={keepFocusUntilClick}
      onClickCapture={focusClickedNode}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
      }}
    >
      {buildTreeList(scene).map(({ branchId, featureIds }) => {
        const branch = branchById.get(branchId);
        if (!branch) return null;
        const branchNode: TreeNodeId = { kind: "branch", branchId };
        return (
          <div key={branchId} className="board-list-branch" role="none">
            <BranchNode
              branch={branch}
              selected={sameTreeNode(selectedNode, branchNode)}
              highlighted={highlightPath?.branchIds.has(branchId) ?? false}
              leaderHighlighted={false}
              setNodeRef={registerRef(treeNodeKey(branchNode))}
              onDispatchIntent={onDispatchIntent}
              {...nodeProps(branchNode)}
            />
            <div className="board-list-features" role="group" aria-label={branch.fullName}>
              {featureIds.map(featureId => {
                const feature = featureById.get(featureId);
                if (!feature) return null;
                const featureNode: TreeNodeId = { kind: "feature", featureId };
                return (
                  <div key={featureId} role="none">
                    <FeatureNode
                      feature={feature}
                      selected={sameTreeNode(selectedNode, featureNode)}
                      highlighted={highlightPath?.featureIds.has(featureId) ?? false}
                      leaderHighlighted={false}
                      mutationBusy={mutationBusy}
                      setNodeRef={registerRef(treeNodeKey(featureNode))}
                      onDispatchIntent={onDispatchIntent}
                      {...nodeProps(featureNode)}
                    />
                    {feature.nodeMarks.showSamples && samplesOf(feature)}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
