import type { TopologyDiagram } from "../state/orchestration.js";

type TopologyDiagramViewProps = {
  diagram: TopologyDiagram;
};

export function TopologyDiagramView({ diagram }: TopologyDiagramViewProps) {
  return (
    <div className="topology-diagram" data-topology={diagram.topology}>
      <svg
        className="topology-svg"
        viewBox={`0 0 ${diagram.width} ${diagram.height}`}
        role="img"
        aria-label={diagram.summary}
      >
        <g className="topology-edges">
          {diagram.edges.map(edge => (
            <line
              key={edge.id}
              className={`topology-edge ${edge.dashed ? "is-dashed" : ""}`}
              x1={edge.x1}
              y1={edge.y1}
              x2={edge.x2}
              y2={edge.y2}
            />
          ))}
        </g>

        <g className="topology-nodes">
          {diagram.nodes.map(node => {
            const left = node.x - node.width / 2;
            const top = node.y - node.height / 2;
            return (
              <g
                key={node.id}
                className={`topology-node ${node.highlighted ? "is-highlighted" : ""}`}
                data-role={node.role}
              >
                <rect
                  className="topology-node-rect"
                  x={left}
                  y={top}
                  width={node.width}
                  height={node.height}
                  rx={6}
                  ry={6}
                />
                <text
                  className="topology-node-label"
                  x={node.x}
                  y={node.sublabel ? node.y - 4 : node.y + 4}
                  textAnchor="middle"
                >
                  {node.label}
                </text>
                {node.sublabel && (
                  <text
                    className="topology-node-sublabel"
                    x={node.x}
                    y={node.y + 11}
                    textAnchor="middle"
                  >
                    {node.sublabel}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="topology-caption">{diagram.summary}</div>
    </div>
  );
}
