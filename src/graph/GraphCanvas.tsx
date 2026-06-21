import { useEffect, useRef } from "react";
import type { GraphNode, GraphEdge } from "../bindings";
import { createSimulation, type SimNode } from "./forceSim";
import { screenToGraph, hitTestNode, neighborSet, fadeOpacity, kindMatches, type Vec2 } from "./canvasMath";

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.12;
const DRAG_THRESHOLD = 3; // px — below this, a pointerdown/up is a click, not a pan
const PAN_TO_FRAMES = 20;
const NODE_R = 6;
const NODE_R_COMPACT = 4;

interface Pan {
  x: number;
  y: number;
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
  onSelect: (id: string) => void;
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
  const panToRef = useRef<{ x0: number; y0: number; x1: number; y1: number; frame: number } | null>(null);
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
    const target = nodeMapRef.current.get(focusId);
    if (!target) return;
    panToRef.current = {
      x0: panRef.current.x,
      y0: panRef.current.y,
      x1: target.x ?? 0,
      y1: target.y ?? 0,
      frame: 0,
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
        pt.frame += 1;
        const t = Math.min(1, pt.frame / PAN_TO_FRAMES);
        panRef.current = { x: pt.x0 + (pt.x1 - pt.x0) * t, y: pt.y0 + (pt.y1 - pt.y0) * t };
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
        ctx.globalAlpha = fadeOpacity(n.id, focusId, neighbors) * filterFade;
        ctx.beginPath();
        ctx.arc(n.x, n.y, isFocus ? r + 3 : r, 0, Math.PI * 2);
        ctx.fillStyle = surfaceColor;
        ctx.fill();
        ctx.strokeStyle = isFocus ? accentColor : inkColor;
        ctx.lineWidth = isFocus ? 2 : 1;
        ctx.stroke();

        if (!compact) {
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

  function onWheel(e: React.WheelEvent) {
    if (compact) return;
    e.preventDefault();
    zoomRef.current = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, e.deltaY < 0 ? zoomRef.current * ZOOM_STEP : zoomRef.current / ZOOM_STEP),
    );
  }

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
    if (!compact) {
      const pt = eventToGraphPoint(e);
      const hit = pt && hitNodeAt(pt);
      if (hit) {
        // Don't pin yet — a plain click (no movement) should still select.
        // Pinning/reheating only kicks in once onPointerMove sees real drag.
        dragNodeRef.current = { id: hit, startX: e.clientX, startY: e.clientY, moved: false };
        (e.target as Element).setPointerCapture?.(e.pointerId);
        return;
      }
    }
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
    if (compact) return; // track "moved" to suppress click-after-drag, but never pan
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
  }

  function onPointerLeave() {
    dragRef.current = null;
    const nd = dragNodeRef.current;
    dragNodeRef.current = null;
    if (nd?.moved) releasePinnedNode(nd.id);
  }

  return (
    <div ref={containerRef} style={{ width: "100%", height: "100%", position: "relative" }}>
      <canvas
        ref={canvasRef}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        style={{ display: "block", width: "100%", height: "100%", userSelect: "none", cursor: compact ? "default" : "grab" }}
      />
    </div>
  );
}
