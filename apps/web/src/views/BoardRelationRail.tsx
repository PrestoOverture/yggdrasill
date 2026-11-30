import type { BoardIntent } from "@ygg/protocol";
import { buildRelationGroups } from "../state/board-graph.js";
import { getStatusVisual, type L1RailViewModel } from "../state/board-scene.js";
import { StatusTokenBadge } from "./BoardNodeContent.js";

type Relation = L1RailViewModel["relations"]["checkNext"]["items"][number];

function RelationList({ items, onDispatchIntent }: {
  items: readonly Relation[];
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return (
    <ul className="board-graph-rail-list">
      {items.map(item => (
        <li key={item.featureId} className="board-graph-rail-item" data-verified={item.verified}>
          <button
            type="button"
            className="board-graph-rail-link"
            disabled={!item.intent.enabled}
            title={item.intent.disabledReason ?? undefined}
            onClick={() => onDispatchIntent(item.intent)}
          >
            <span>{item.name}</span>
            <StatusTokenBadge token={item.status} visual={getStatusVisual(item.status.code)} compact />
          </button>
          <p>{item.text}</p>
          {item.recheck && <p className="board-graph-rail-recheck">{item.recheck}</p>}
          <details className="board-graph-rail-evidence">
            <summary>Evidence</summary>
            <ul>
              {item.evidence.map(({ path, quote, found }, index) => (
                <li key={index}>
                  <code>{path}</code>
                  <blockquote>{quote}</blockquote>
                  {!found && <span>Quote missing from this file</span>}
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function BoardRelationRail({ rail, onDispatchIntent }: {
  rail: L1RailViewModel;
  onDispatchIntent: (intent: BoardIntent) => void;
}) {
  return buildRelationGroups(rail, rail.relations).map(group => (
    <section key={group.key} className="board-section" aria-label={group.title}>
      <h3 className="board-section-title">{group.title}</h3>
      <RelationList items={group.visible} onDispatchIntent={onDispatchIntent} />
      {group.collapsed.length > 0 && (
        <details className="board-graph-rail-more">
          <summary>{group.collapsed.length} more</summary>
          <RelationList items={group.collapsed} onDispatchIntent={onDispatchIntent} />
        </details>
      )}
    </section>
  ));
}
