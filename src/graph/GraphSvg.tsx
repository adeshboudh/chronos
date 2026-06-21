import { useEffect, useRef, useState } from "react";
import type { GraphLayout, PositionedNode } from "./layout";
import { NodeGlyph } from "../components/NodeGlyph";

function relColor(relation: string): string {
  return `var(--c-${relation}, var(--accent))`;
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 1.12;
const DRAG_THRESHOLD = 3; // px — below this, a pointerdown/up is a click, not a pan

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

  // Pan/zoom (full view only — the compact mini-graph stays static, auto-fit).
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);

  // Re-center on a new focus node — a fresh subject shouldn't inherit the
  // previous one's pan/zoom.
  useEffect(() => {
    if (!compact) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [focusId, compact]);

  const vbW = layout.width / zoom;
  const vbH = layout.height / zoom;
  const vbX = layout.minX + layout.width / 2 + pan.x - vbW / 2;
  const vbY = layout.minY + layout.height / 2 + pan.y - vbH / 2;

  function unitsPerPx() {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 1;
    return vbW / rect.width;
  }

  function onWheel(e: React.WheelEvent) {
    if (compact) return;
    e.preventDefault();
    setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, e.deltaY < 0 ? z * ZOOM_STEP : z / ZOOM_STEP)));
  }

  function onPointerDown(e: React.PointerEvent) {
    if (compact) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD) return;
    d.moved = true;
    const upp = unitsPerPx();
    setPan({ x: d.panX - dxPx * upp, y: d.panY - dyPx * upp });
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  return (
    <svg
      ref={svgRef}
      width="100%"
      height="100%"
      viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      style={{ display: "block", userSelect: "none", cursor: compact ? "default" : "grab" }}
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
