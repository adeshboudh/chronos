import { useState } from "react";
import type { GraphLayout, PositionedNode } from "./layout";
import { NodeGlyph } from "../components/NodeGlyph";

function relColor(relation: string): string {
  return `var(--c-${relation}, var(--accent))`;
}

export function GraphSvg({
  layout,
  focusId,
  onSelect,
  compact = false,
}: {
  layout: GraphLayout;
  focusId: string;
  onSelect: (id: string) => void;
  compact?: boolean;
}) {
  const [hoverEdge, setHoverEdge] = useState<number | null>(null);
  const pos = new Map<string, PositionedNode>(layout.nodes.map((n) => [n.id, n]));
  const R = compact ? 5 : 7;
  const labelSize = compact ? 9 : 11;

  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`${layout.minX} ${layout.minY} ${layout.width} ${layout.height}`}
      style={{ display: "block", userSelect: "none" }}
    >
      {/* edges */}
      {layout.edges.map((e, i) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        const col = relColor(e.relation);
        const touchesFocus = e.from === focusId || e.to === focusId;
        const showLabel = hoverEdge === i || touchesFocus;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        return (
          <g key={`e-${i}`} onMouseEnter={() => setHoverEdge(i)} onMouseLeave={() => setHoverEdge(null)}>
            <title>{e.relation}</title>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={1.5} opacity={0.6} />
            {/* source: hollow dot; target: filled dot */}
            <circle cx={a.x} cy={a.y} r={3} fill="var(--surface)" stroke={col} strokeWidth={1.5} />
            <circle cx={b.x} cy={b.y} r={3.5} fill={col} />
            {showLabel && !compact && (
              <text x={mx} y={my - 3} fontSize={9} textAnchor="middle" fill="var(--ink-2)" style={{ pointerEvents: "none" }}>
                {e.relation}
              </text>
            )}
          </g>
        );
      })}

      {/* nodes */}
      {layout.nodes.map((n) => (
        <g
          key={n.id}
          data-node-id={n.id}
          transform={`translate(${n.x},${n.y})`}
          style={{ cursor: "pointer" }}
          onClick={() => onSelect(n.id)}
        >
          <circle
            r={n.isFocus ? R + 5 : R + 2}
            fill="var(--surface)"
            stroke={n.isFocus ? "var(--accent)" : "var(--line)"}
            strokeWidth={n.isFocus ? 2 : 1}
          />
          <foreignObject x={-R} y={-R} width={R * 2} height={R * 2} style={{ overflow: "visible" }}>
            <NodeGlyph kind={n.kind} size={R * 1.6} />
          </foreignObject>
          <text
            x={0}
            y={R + 12}
            fontSize={labelSize}
            textAnchor="middle"
            fill="var(--ink)"
            style={{ pointerEvents: "none" }}
          >
            {n.title.length > 22 ? `${n.title.slice(0, 21)}…` : n.title}
          </text>
        </g>
      ))}
    </svg>
  );
}
