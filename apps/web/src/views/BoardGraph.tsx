import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { BoardIntent, BoardScene, WorkItem } from "@ygg/protocol";
import type { BoardFilterKey } from "../state/board-filters.js";
import {
  buildGraphViewModel,
  getGraphNodeTabIndex,
  isIncidentTo,
  layoutBoardGraph,
  moveGraphFocus,
  placeGraphEdgeSentence,
  type GraphNavigationKey,
} from "../state/board-graph.js";
import {
  localizeBoardDisabledReason,
  resolveFeatureDisplayName,
  type BoardLens,
  type BoardPoint,
  type BoardSceneNavState,
  type BoardViewportMeasurement,
} from "../state/board-scene.js";
import { STRINGS } from "../i18n/strings.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import { BoardEvidenceMark, BoardNodeMarkers, FeatureName, FeatureSignal } from "./BoardNodeContent.js";

type GraphLayout = ReturnType<typeof layoutBoardGraph>;
type GraphEdge = GraphLayout["edges"][number];
type EdgeTarget = { key: string; pointer?: BoardPoint };

const GRAPH_NAVIGATION_KEYS: ReadonlySet<string> = new Set<GraphNavigationKey>([
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End",
]);

function GraphEdgeSentence({ id, edge, target, layout, visibleEdges, canvas, pane, fallback }: {
  id: string;
  edge: GraphEdge;
  target: EdgeTarget;
  layout: GraphLayout;
  visibleEdges: readonly GraphEdge[];
  canvas: RefObject<HTMLDivElement | null>;
  pane: RefObject<HTMLDivElement | null>;
  fallback: RefObject<HTMLDivElement | null>;
}) {
  const textRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<BoardPoint | null>(null);

  useLayoutEffect(() => {
    const map = pane.current;
    const surface = canvas.current;
    const label = textRef.current;
    const toolbar = fallback.current?.parentElement;
    if (!map || !surface || !label || !toolbar) return;
    const place = () => {
      const mapRect = map.getBoundingClientRect();
      const canvasRect = surface.getBoundingClientRect();
      const textRect = label.getBoundingClientRect();
      const toolbarBottom = toolbar.getBoundingClientRect().bottom;
      const top = Math.max(0, toolbarBottom - canvasRect.top, mapRect.top - canvasRect.top);
      const bottom = mapRect.top + map.clientHeight - canvasRect.top;
      setPosition(placeGraphEdgeSentence(
        edge.pxPoints,
        { width: textRect.width, height: textRect.height },
        { left: 0, top, width: Math.min(layout.canvas.widthPx, map.clientWidth), height: bottom - top },
        layout.nodes.map(node => node.pxRect),
        visibleEdges.map(other => other.pxPoints),
        target.pointer && { x: target.pointer.x - canvasRect.left, y: target.pointer.y - canvasRect.top },
      ));
    };
    place();
    map.addEventListener("scroll", place, { passive: true });
    return () => map.removeEventListener("scroll", place);
  }, [canvas, edge, fallback, layout, pane, target, visibleEdges]);

  return (
    <>
      <div
        ref={textRef}
        id={position ? id : undefined}
        role={position ? "tooltip" : undefined}
        aria-hidden={!position}
        className="board-graph-edge-sentence"
        style={position ? { left: position.x, top: position.y } : undefined}
        data-placed={position !== null}
      >
        {edge.text}
      </div>
      {!position && fallback.current && createPortal(
        <div className="board-graph-edge-sentence-fallback" id={id} role="tooltip">{edge.text}</div>,
        fallback.current,
      )}
    </>
  );
}

export function BoardGraph({
  scene,
  nav,
  lens,
  viewport,
  paneRef,
  projectName,
  mutationBusy,
  activeFilter = null,
  disconnected = false,
  workItemsById,
  draftBusy = false,
  draftLabel,
  onDispatchIntent,
}: {
  scene: BoardScene;
  nav: BoardSceneNavState;
  lens: BoardLens;
  viewport: BoardViewportMeasurement | null;
  paneRef: RefObject<HTMLDivElement | null>;
  projectName: string;
  mutationBusy: boolean;
  activeFilter?: BoardFilterKey | null;
  disconnected?: boolean;
  workItemsById?: ReadonlyMap<string, WorkItem>;
  draftBusy?: boolean;
  draftLabel?: string;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  const [rovingId, setRovingId] = useState<string | null>(null);
  const [hoveredFeatureId, setHoveredFeatureId] = useState<string | null>(null);
  const [focusedFeatureId, setFocusedFeatureId] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<EdgeTarget | null>(null);
  const [focusedEdgeKey, setFocusedEdgeKey] = useState<string | null>(null);
  const keyboardEdgeAnchor = useRef<string | null>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const edgeRefs = useRef(new Map<string, SVGPathElement>());
  const canvasRef = useRef<HTMLDivElement>(null);
  const sentenceFallbackRef = useRef<HTMLDivElement>(null);
  const arrowId = useId();
  const helpId = useId();
  const tooltipId = useId();
  const uiLocale = useUiLocale();
  const view = useMemo(
    () =>
      buildGraphViewModel(scene, nav, lens, {
        hoveredFeatureId,
        focusedFeatureId,
        activeFilter,
        disconnected,
        workItemsById,
      }),
    [scene, nav, lens, hoveredFeatureId, focusedFeatureId, activeFilter, disconnected, workItemsById, uiLocale],
  );
  const layout = useMemo(
    () => viewport ? layoutBoardGraph(scene.graph, viewport.mapClientWidthPx) : null,
    [scene.graph, viewport],
  );
  const visibleEdgeKeys = useMemo(() => new Set(view.edges.map(edge => edge.key)), [view]);
  const visibleEdges = useMemo(
    () => layout?.edges.filter(edge => visibleEdgeKeys.has(edge.key)) ?? [],
    [layout, visibleEdgeKeys],
  );
  const activeEdge = hoveredEdge ?? (focusedEdgeKey ? { key: focusedEdgeKey } : null);
  const activeRoute = visibleEdges.find(edge => edge.key === activeEdge?.key);
  const nodesById = new Map(view.nodes.map(node => [node.featureId, node]));
  const edgeInfo = new Map(view.edges.map(edge => [edge.key, edge]));
  const activeNode = (rovingId && nodesById.has(rovingId) && rovingId)
    || view.nodes.find(node => node.selected)?.featureId
    || moveGraphFocus(scene.graph.nodes, null, "Home");
  const rearrange = scene.graph.intents.find(intent => intent.code === "rearrange_graph");
  const overviewCount = scene.graph.edges.filter(edge => edge.overview).length;
  const draft = scene.hud.intents.find(intent => intent.code === "draft_board");

  function inspectEdge(featureId: string, currentKey?: string, previous = false) {
    const incident = visibleEdges.filter(edge => isIncidentTo(edge, featureId));
    if (!incident.length) return;
    const current = incident.findIndex(edge => edge.key === currentKey);
    const step = previous ? -1 : 1;
    const origin = current < 0 && previous ? 0 : current;
    const next = incident[(origin + step + incident.length) % incident.length]!;
    keyboardEdgeAnchor.current = featureId;
    edgeRefs.current.get(next.key)?.focus();
  }

  return (
    <>
      <div className="board-graph-toolbar">
        <p id={helpId}>
          {scene.graph.empty ? STRINGS.board.railControls.noRelations : (
            <>{STRINGS.board.graphHelpSummary(overviewCount, scene.graph.edges.length)}<br /><kbd>R</kbd> {STRINGS.board.graphHelpShortcutSuffix}</>
          )}
        </p>
        <div ref={sentenceFallbackRef} className="board-graph-toolbar-sentence" />
        <div className="board-graph-toolbar-actions">
          {scene.graph.empty && draft && (
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={!draft.enabled || mutationBusy || draftBusy}
              aria-busy={draftBusy || undefined}
              title={localizeBoardDisabledReason(draft.disabledReason) ?? undefined}
              onClick={() => onDispatchIntent(draft)}
            >
              {draftLabel ?? STRINGS.board.actions.draftBoard}
            </button>
          )}
          {rearrange && (
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              disabled={!rearrange.enabled || mutationBusy}
              title={localizeBoardDisabledReason(rearrange.disabledReason) ?? undefined}
              onClick={() => onDispatchIntent(rearrange)}
            >
              {STRINGS.board.actions.rearrange}
            </button>
          )}
        </div>
      </div>
      {layout && (
        <div
          ref={canvasRef}
          className="board-graph-canvas"
          role="group"
          aria-label={`Relation Graph for ${projectName}`}
          aria-describedby={helpId}
          style={{ width: layout.canvas.widthPx, height: layout.canvas.heightPx }}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              keyboardEdgeAnchor.current = null;
              setFocusedFeatureId(null);
              setFocusedEdgeKey(null);
            }
          }}
        >
          {layout.nodes.map(({ featureId, pxRect }) => {
            const node = nodesById.get(featureId)!;
            const { intent } = node;
            return (
              <button
                key={featureId}
                type="button"
                className={`board-graph-node ${node.selected ? "is-selected" : ""}`}
                data-feature-id={featureId}
                data-salience={node.salience}
                data-related={node.related}
                data-board-status={node.status.code}
                data-work-status={node.workStatus.isWorking ? "working" : undefined}
                data-executing={node.workStatus.isExecuting ? "true" : "false"}
                data-planned={node.workStatus.isPlanned ? "true" : undefined}
                data-merged={node.workStatus.isMerged ? "true" : undefined}
                data-problem={node.workStatus.isProblem ? "true" : undefined}
                data-verified={node.workStatus.isVerified ? "true" : undefined}
                data-filter-dimmed={node.filterDimmed ? "true" : undefined}
                aria-label={[
                  node.title,
                  node.nodeMarks.evidenceMark.label,
                  node.concern?.label,
                  node.markers?.needsYou?.text,
                  node.markers?.upcoming?.text,
                  node.signal?.text ?? node.branchName,
                ]
                  .filter(Boolean)
                  .join(" — ")}
                aria-current={node.selected ? "true" : undefined}
                aria-keyshortcuts="R"
                tabIndex={getGraphNodeTabIndex(featureId, activeNode, !!focusedEdgeKey && visibleEdgeKeys.has(focusedEdgeKey))}
                disabled={!intent?.enabled}
                ref={el => {
                  if (el) nodeRefs.current.set(featureId, el);
                  else nodeRefs.current.delete(featureId);
                }}
                style={{ left: pxRect.left, top: pxRect.top, width: pxRect.width, height: pxRect.height }}
                onClick={() => { if (intent) onDispatchIntent(intent); }}
                onPointerEnter={() => setHoveredFeatureId(featureId)}
                onPointerLeave={() => setHoveredFeatureId(null)}
                onFocus={() => {
                  keyboardEdgeAnchor.current = null;
                  setRovingId(featureId);
                  setFocusedFeatureId(featureId);
                  setFocusedEdgeKey(null);
                }}
                onKeyDown={event => {
                  if (GRAPH_NAVIGATION_KEYS.has(event.key)) {
                    event.preventDefault();
                    const next = moveGraphFocus(scene.graph.nodes, featureId, event.key as GraphNavigationKey);
                    if (next) nodeRefs.current.get(next)?.focus();
                  } else if (event.key.toLowerCase() === "r" && !event.metaKey && !event.ctrlKey && !event.altKey) {
                    event.preventDefault();
                    inspectEdge(featureId);
                  }
                }}
              >
                <span className="board-graph-node-name-line">
                  <BoardEvidenceMark mark={node.nodeMarks.evidenceMark} />
                  <FeatureName
                    name={resolveFeatureDisplayName(node.name, node.title)}
                    fullTitle={node.title}
                    className="board-graph-node-name"
                  />
                  <BoardNodeMarkers nodeMarks={node.nodeMarks} />
                </span>
                {node.signal &&
                !(node.signal.code === "active" && node.nodeMarks.workMark?.kind === "working") ? (
                  <FeatureSignal
                    signal={node.signal}
                    className="board-graph-node-signal"
                    textClassName="board-graph-node-secondary"
                    executing={node.workStatus.isExecuting}
                  />
                ) : (
                  <span className="board-graph-node-secondary">{node.branchName}</span>
                )}
              </button>
            );
          })}
          <svg className="board-graph-svg" width={layout.canvas.widthPx} height={layout.canvas.heightPx}>
            <defs>
              <marker
                id={arrowId}
                markerUnits="userSpaceOnUse"
                markerWidth="8"
                markerHeight="6"
                viewBox="0 0 8 6"
                refX="8"
                refY="3"
                orient="auto"
              >
                <path className="board-graph-arrow" d="M 0 0 L 8 3 L 0 6 Z" />
              </marker>
            </defs>
            <g aria-hidden="true">
              {visibleEdges.map(edge => ({
                edge,
                info: edgeInfo.get(edge.key)!,
                active: activeEdge?.key === edge.key,
              })).sort((a, b) =>
                Number(a.active) - Number(b.active) || Number(a.info.prominent) - Number(b.info.prominent)
              ).map(({ edge, info, active }) => (
                <g
                  key={edge.key}
                  className="board-graph-edge"
                  data-from={edge.from}
                  data-to={edge.to}
                  data-salience={info.salience}
                  data-verified={edge.verified}
                  data-prominent={info.prominent}
                  data-active={active}
                >
                  <path className="board-graph-edge-casing" d={edge.path} />
                  <path className="board-graph-edge-line" d={edge.path} markerEnd={`url(#${arrowId})`} />
                </g>
              ))}
            </g>
            {visibleEdges.map(edge => (
              <path
                key={edge.key}
                className="board-graph-edge-hit"
                data-from={edge.from}
                data-to={edge.to}
                role="img"
                aria-label={`${edgeInfo.get(edge.key)!.label} — ${edge.text}`}
                aria-describedby={activeRoute?.key === edge.key ? tooltipId : undefined}
                tabIndex={focusedEdgeKey === edge.key ? 0 : -1}
                d={edge.path}
                ref={el => {
                  if (el) edgeRefs.current.set(edge.key, el);
                  else edgeRefs.current.delete(edge.key);
                }}
                onPointerEnter={event => setHoveredEdge({
                  key: edge.key, pointer: { x: event.clientX, y: event.clientY },
                })}
                onPointerLeave={() => setHoveredEdge(null)}
                onPointerDown={event => {
                  keyboardEdgeAnchor.current = null;
                  event.currentTarget.focus();
                }}
                onFocus={() => {
                  setFocusedFeatureId(keyboardEdgeAnchor.current);
                  setFocusedEdgeKey(edge.key);
                }}
                onKeyDown={event => {
                  const anchor = keyboardEdgeAnchor.current ?? activeNode;
                  if (!anchor) return;
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    nodeRefs.current.get(anchor)?.focus();
                  }
                  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    inspectEdge(anchor, edge.key, event.key === "ArrowLeft");
                  }
                }}
              />
            ))}
          </svg>
          {activeRoute && activeEdge && (
            <GraphEdgeSentence
              key={activeRoute.key}
              id={tooltipId}
              edge={activeRoute}
              target={activeEdge}
              layout={layout}
              visibleEdges={visibleEdges}
              canvas={canvasRef}
              pane={paneRef}
              fallback={sentenceFallbackRef}
            />
          )}
        </div>
      )}
    </>
  );
}
