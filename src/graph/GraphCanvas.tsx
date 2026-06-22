import { useEffect, useRef } from "react";
import type { GraphNode, GraphEdge } from "../bindings";
import { createSimulation, type SimNode } from "./forceSim";
import { screenToGraph, hitTestNode, neighborSet, fadeOpacity, kindMatches, type Vec2 } from "./canvasMath";
import { IconMaximize } from "../components/icons";

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.12;
const DRAG_THRESHOLD = 3; // px — below this, a pointerdown/up is a click, not a pan
const PAN_TO_MS = 420; // time-based (not frame-count) so speed is independent of refresh rate
function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}
const NODE_R = 6;
const NODE_R_COMPACT = 4;
const LABEL_FADE_OUT_ZOOM = 1; // below this zoom: labels invisible
const LABEL_FULL_ZOOM = 2;     // above this zoom: labels at full opacity

interface Pan {
  x: number;
  y: number;
}

// Rounded rect via arcTo — ctx.roundRect is unsupported in older WebKitGTK
// (Linux Tauri webview) and throws, which would abort the whole draw frame.
function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number) {
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawNodeShape(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number) {
  ctx.beginPath();
  switch (kind) {
    case "document":
      roundedRectPath(ctx, x - r, y - r, r * 2, r * 2, 2);
      break;
    case "entity":
      ctx.moveTo(x, y - r * 1.3);
      ctx.lineTo(x + r * 1.1, y + r * 0.9);
      ctx.lineTo(x - r * 1.1, y + r * 0.9);
      ctx.closePath();
      break;
    case "claim":
      ctx.moveTo(x, y - r * 1.2);
      ctx.lineTo(x + r * 1.1, y);
      ctx.lineTo(x, y + r * 1.2);
      ctx.lineTo(x - r * 1.1, y);
      ctx.closePath();
      break;
    default: // event, concept, unknown
      ctx.arc(x, y, r, 0, Math.PI * 2);
  }
}

function cssColor(canvas: HTMLCanvasElement, token: string, fallback: string): string {
  const v = getComputedStyle(canvas).getPropertyValue(token).trim();
  return v || fallback;
}

export function GraphCanvas({
  nodes,
  edges,
  focusId,
  onSelect,
  compact = false,
  visibleKinds = null,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focusId?: string | null;
  onSelect: (id: string | null) => void;
  compact?: boolean;
  /** Active kind filter — null means no filter (everything shown full opacity). */
  visibleKinds?: ReadonlySet<string> | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<ReturnType<typeof createSimulation> | null>(null);
  const nodeMapRef = useRef<Map<string, SimNode>>(new Map());
  const sizeRef = useRef({ width: 0, height: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef<Pan>({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);
  const dragNodeRef = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);
  const panToRef = useRef<{ x0: number; y0: number; targetId: string; start: number } | null>(null);
  const rafRef = useRef(0);

  // (Re)build the simulation whenever the input graph changes. d3 keeps it
  // running on its own internal timer for the "gently alive" feel.
  useEffect(() => {
    const sim = createSimulation(nodes, edges);
    simRef.current = sim;
    nodeMapRef.current = new Map(sim.nodes().map((n) => [n.id, n]));
    return () => {
      sim.stop();
      simRef.current = null;
    };
  }, [nodes, edges]);

  // Smooth pan-to the focus node when it changes (full view only — compact
  // mode has no camera to move).
  useEffect(() => {
    if (compact || !focusId) return;
    if (!nodeMapRef.current.has(focusId)) return;
    panToRef.current = {
      x0: panRef.current.x,
      y0: panRef.current.y,
      targetId: focusId,
      start: performance.now(),
    };
  }, [focusId, compact]);

  useEffect(() => {
    const el = containerRef.current;
    const canvasElement = canvasRef.current;
    if (!el || !canvasElement) return;

    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      sizeRef.current = { width: r.width, height: r.height };
    });
    ro.observe(el);

    const draw = (canvas: HTMLCanvasElement) => {
      rafRef.current = requestAnimationFrame(() => draw(canvas));
      const { width, height } = sizeRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx || width === 0 || height === 0) return;

      const dpr = typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const pt = panToRef.current;
      if (pt) {
        const target = nodeMapRef.current.get(pt.targetId);
        const x1 = target?.x ?? pt.x0;
        const y1 = target?.y ?? pt.y0;
        const t = easeOutCubic(Math.min(1, (performance.now() - pt.start) / PAN_TO_MS));
        panRef.current = { x: pt.x0 + (x1 - pt.x0) * t, y: pt.y0 + (y1 - pt.y0) * t };
        if (t >= 1) panToRef.current = null;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);
      ctx.translate(width / 2, height / 2);
      ctx.scale(zoomRef.current, zoomRef.current);
      ctx.translate(-panRef.current.x, -panRef.current.y);

      const nodeMap = nodeMapRef.current;
      const neighbors = neighborSet(focusId, edges);
      const r = compact ? NODE_R_COMPACT : NODE_R;
      const zoom = zoomRef.current;
      const labelAlpha = Math.max(0, Math.min(1, (zoom - LABEL_FADE_OUT_ZOOM) / (LABEL_FULL_ZOOM - LABEL_FADE_OUT_ZOOM)));
      const colorCache = new Map<string, string>();
      const accentColor = cssColor(canvas, "--accent", "#888");
      const relColor = (relation: string) => {
        const cached = colorCache.get(relation);
        if (cached) return cached;
        const c = cssColor(canvas, `--c-${relation}`, accentColor);
        colorCache.set(relation, c);
        return c;
      };
      const inkColor = cssColor(canvas, "--ink", "#222");
      const surfaceColor = cssColor(canvas, "--surface", "#fff");

      for (const e of edges) {
        const a = nodeMap.get(e.from);
        const b = nodeMap.get(e.to);
        if (!a || !b || a.x == null || a.y == null || b.x == null || b.y == null) continue;
        const filterFade = kindMatches(a.kind, visibleKinds) && kindMatches(b.kind, visibleKinds) ? 1 : 0.25;
        ctx.globalAlpha = fadeOpacity(e.from, focusId, neighbors) * filterFade * 0.6;
        ctx.strokeStyle = relColor(e.relation);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      for (const n of nodeMap.values()) {
        if (n.x == null || n.y == null) continue;
        const isFocus = n.id === focusId;
        const filterFade = kindMatches(n.kind, visibleKinds) ? 1 : 0.25;
        const nodeFade = fadeOpacity(n.id, focusId, neighbors) * filterFade;
        const kindColor = cssColor(canvas, `--c-${n.kind}`, accentColor);

        // focus halo behind the shape
        if (isFocus) {
          ctx.globalAlpha = nodeFade * 0.22;
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 5, 0, Math.PI * 2);
          ctx.fillStyle = accentColor;
          ctx.fill();
        }

        ctx.globalAlpha = nodeFade;
        drawNodeShape(ctx, n.kind, n.x, n.y, r);

        if (n.kind === "concept") {
          ctx.fillStyle = surfaceColor;
          ctx.fill();
          ctx.strokeStyle = isFocus ? accentColor : kindColor;
          ctx.lineWidth = isFocus ? 2.5 : 1.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = kindColor;
          ctx.fill();
          if (isFocus) {
            ctx.strokeStyle = accentColor;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }

        if (!compact && labelAlpha > 0) {
          ctx.globalAlpha = nodeFade * labelAlpha;
          ctx.fillStyle = inkColor;
          ctx.font = "11px sans-serif";
          ctx.textAlign = "center";
          const label = n.title.length > 22 ? `${n.title.slice(0, 21)}…` : n.title;
          ctx.fillText(label, n.x, n.y + r + 12);
        }
      }

      ctx.restore();
    };

    draw(canvasElement);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [edges, focusId, compact, visibleKinds]);

  // React's onWheel is passive in React 17+; e.preventDefault() would be ignored,
  // causing the browser/parent to scroll instead of the canvas zooming. Native
  // listener with { passive: false } is required.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      zoomRef.current = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, e.deltaY < 0 ? zoomRef.current * ZOOM_STEP : zoomRef.current / ZOOM_STEP),
      );
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, []);

  // Screen (CSS px, canvas-relative) → graph-space point, given the current pan/zoom.
  function eventToGraphPoint(e: { clientX: number; clientY: number }): Vec2 | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = sizeRef.current;
    return screenToGraph(e.clientX - rect.left, e.clientY - rect.top, width, height, zoomRef.current, panRef.current);
  }

  function hitNodeAt(pt: Vec2): string | null {
    const candidates = Array.from(nodeMapRef.current.values()).filter(
      (n): n is SimNode & { x: number; y: number } => n.x != null && n.y != null,
    );
    return hitTestNode(pt, candidates);
  }

  function onPointerDown(e: React.PointerEvent) {
    const pt = eventToGraphPoint(e);
    const hit = pt && hitNodeAt(pt);
    if (hit) {
      // Don't pin yet — a plain click (no movement) should still select.
      // Pinning/reheating only kicks in once onPointerMove sees real drag.
      dragNodeRef.current = { id: hit, startX: e.clientX, startY: e.clientY, moved: false };
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    panToRef.current = null; // manual pan overrides any in-flight pan-to-focus animation
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: panRef.current.x, panY: panRef.current.y, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const nd = dragNodeRef.current;
    if (nd) {
      const dxPx = e.clientX - nd.startX;
      const dyPx = e.clientY - nd.startY;
      if (!nd.moved) {
        if (Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD) return;
        nd.moved = true;
        simRef.current?.alphaTarget(0.3).restart();
      }
      const pt = eventToGraphPoint(e);
      const node = nodeMapRef.current.get(nd.id);
      if (pt && node) {
        node.fx = pt.x;
        node.fy = pt.y;
      }
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD) return;
    d.moved = true;
    const upp = 1 / zoomRef.current;
    panRef.current = { x: d.panX - dxPx * upp, y: d.panY - dyPx * upp };
  }

  function releasePinnedNode(id: string) {
    const node = nodeMapRef.current.get(id);
    if (node) {
      node.fx = undefined;
      node.fy = undefined;
    }
    simRef.current?.alphaTarget(0);
  }

  function onPointerUp(e: React.PointerEvent) {
    const nd = dragNodeRef.current;
    if (nd) {
      dragNodeRef.current = null;
      if (nd.moved) releasePinnedNode(nd.id);
      else onSelect(nd.id); // released without dragging — a click, select it
      return;
    }
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.moved) return;
    const pt = eventToGraphPoint(e);
    const hit = pt && hitNodeAt(pt);
    if (hit) onSelect(hit);
    else if (!compact) onSelect(null); // blank-canvas click deselects (full Graph view only)
  }

  function onPointerLeave() {
    dragRef.current = null;
    const nd = dragNodeRef.current;
    dragNodeRef.current = null;
    if (nd?.moved) releasePinnedNode(nd.id);
  }

  // Reset camera (zoom + pan) to the default framing. Read by the draw loop
  // each frame, so the change is visible on the next paint.
  function resetView() {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    panToRef.current = null;
  }

  return (
    <div ref={containerRef} style={{ flex: 1, minHeight: 0, width: "100%", position: "relative" }}>
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        style={{ display: "block", width: "100%", height: "100%", userSelect: "none", touchAction: "none", cursor: "grab" }}
      />
      <button
        onClick={resetView}
        title="Reset view"
        style={{
          position: "absolute", bottom: 8, right: 8,
          width: compact ? 24 : 28, height: compact ? 24 : 28,
          display: "flex", alignItems: "center", justifyContent: "center",
          border: "1px solid var(--line)", borderRadius: 6,
          background: "var(--surface)", color: "var(--ink-2)", cursor: "pointer",
        }}
      >
        <IconMaximize size={compact ? 12 : 13} />
      </button>
    </div>
  );
}
