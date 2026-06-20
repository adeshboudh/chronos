import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline, useListNodes, useNode } from "../api/hooks";
import type { Viewport } from "../timeline/types";
import { quantizeWindow, zoomAt, dayToX } from "../timeline/viewport";
import { buildDomLayout } from "../timeline/domLayout";
import { buildTicks } from "../timeline/ticks";
import { buildTracks, entityRoleBands } from "../timeline/tracks";
import { makeFpsMeter } from "../timeline/fps";
import { TimelineTracks } from "./TimelineTracks";
import {
  drawScene,
  hitTest,
  spanChipWidth,
  AXIS_RATIO,
  CHIP_TOP_OFFSET,
  CHIP_ABOVE_GAP,
  CHIP_LANE_H,
  CHIP_W,
  CHIP_H,
  ERA_TOP,
  ERA_LANE_H,
  CLAIM_TOP_OFFSET,
  CLAIM_LANE_H,
  type SceneColors,
  type HitRect,
  type LifeBar,
} from "../timeline/scene";
import "../timeline/timeline.css";

const SHOW_FPS = import.meta.env.DEV;

const EDGE_DASH: Record<string, string> = {
  involves: "5,4",
  contradicts: "2,4",
  mentions: "3,3",
};

const DEFAULT_COLORS: SceneColors = {
  grid: "oklch(0.91 0.008 85)",
  gridStrong: "oklch(0.82 0.012 85)",
  axis: "oklch(0.40 0.012 70)",
  ink: "oklch(0.24 0.012 70)",
  ink2: "oklch(0.46 0.012 70)",
  ink3: "oklch(0.63 0.010 70)",
  surface: "oklch(0.995 0.004 85)",
  line: "oklch(0.90 0.008 85)",
  accent: "oklch(0.52 0.16 264)",
  kind: {},
  kindBg: {},
};

const KIND_KEYS = ["event", "document", "entity", "concept", "claim"];
const RELATION_KEYS = [
  "causes", "influences", "supports", "contradicts", "mentions",
  "involves", "part_of", "responds_to", "concerns", "related_to",
];

export function Timeline() {
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const search = useUi((s) => s.search);
  const setTimelineWidth = useUi((s) => s.setTimelineWidth);
  const theme = useUi((s) => s.theme);
  const timelineMode = useUi((s) => s.timelineMode);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const fps = useRef(makeFpsMeter());
  const [fpsValue, setFpsValue] = useState(0);
  const colorsRef = useRef<SceneColors>(DEFAULT_COLORS);
  const hitsRef = useRef<HitRect[]>([]);
  const scrollYRef = useRef(0);       // vertical lane scroll (below axis)
  const maxScrollYRef = useRef(0);
  const scrollYEraRef = useRef(0);    // vertical scroll of the era strip (above axis)
  const maxScrollYEraRef = useRef(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      const width = Math.round(r.width);
      setSize({ width, height: Math.round(r.height) });
      setTimelineWidth(width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [setTimelineWidth]);

  const vp: Viewport = useMemo(
    () => ({ centerDay: viewport.centerDay, dpp: viewport.dpp, width: size.width, height: size.height }),
    [viewport.centerDay, viewport.dpp, size.width, size.height],
  );

  // 0.5-screen prefetch each side. Layout is built against a stable viewport
  // centered on the (quantized) fetch window; pan within a band is just a redraw
  // at a new pixel offset — no layout rebuild, no React render (imperative drag).
  const fetchWindow = useMemo(() => quantizeWindow(vp, 0.5), [vp]);
  const { data } = useTimeline(fetchWindow, undefined, size.width > 0);

  const layoutCenterDay = useMemo(() => (fetchWindow.start + fetchWindow.end) / 2, [fetchWindow]);
  const layoutVp: Viewport = useMemo(
    () => ({ centerDay: layoutCenterDay, dpp: viewport.dpp, width: size.width, height: size.height }),
    [layoutCenterDay, viewport.dpp, size.width, size.height],
  );
  const panOffsetPx = (layoutCenterDay - viewport.centerDay) / viewport.dpp;

  const { data: entityList } = useListNodes("entity");
  const todayDay = useMemo(() => Math.floor(Date.now() / 86400000), []);

  const ticks = useMemo(() => (size.width > 0 ? buildTicks(layoutVp) : []), [layoutVp, size.width]);

  const layout = useMemo(
    () => (size.width > 0 && data ? buildDomLayout(data.marks, layoutVp, todayDay) : null),
    [data, layoutVp, size.width, todayDay],
  );

  const axisY = Math.round(size.height * AXIS_RATIO);
  const eraStripH = Math.max(60, Math.min(200, axisY * 0.6));

  const q = search.trim().toLowerCase();
  const matches = useCallback((title: string) => !q || title.toLowerCase().includes(q), [q]);

  // Entity lifespan bars (stream mode) — greedy lane packing around event lanes.
  const lifespans: LifeBar[] = useMemo(() => {
    if (timelineMode !== "stream" || !entityList || size.width === 0) return [];
    const laneEnds: number[] = [];
    if (layout) {
      for (const chip of layout.chips) {
        const chipW = chip.isSpan ? spanChipWidth(chip) : CHIP_W;
        const endX = chip.x + chipW;
        if (laneEnds[chip.lane] == null || endX > laneEnds[chip.lane]) laneEnds[chip.lane] = endX;
      }
    }
    return entityList.items.flatMap((en) => {
      const meta = en.meta as Record<string, unknown>;
      const birthKey = meta.birth_sort_key as number | null | undefined;
      const deathKey = meta.death_sort_key as number | null | undefined;
      if (birthKey == null) return [];
      const x0 = dayToX(birthKey, layoutVp);
      const x1 = dayToX(deathKey ?? todayDay, layoutVp);
      let lane = 0;
      while (lane < laneEnds.length && (laneEnds[lane] ?? 0) > x0 + 4) lane++;
      laneEnds[lane] = x1;
      const roles = entityRoleBands(meta, layoutVp, todayDay).map((r) => ({ x0: r.x0, x1: r.x1 }));
      return [{ id: en.id, title: en.title, x0, x1, ongoing: deathKey == null, lane, roles }];
    });
  }, [timelineMode, entityList, layout, layoutVp, todayDay, size.width]);

  // Vertical scroll extent for the below-axis lane stack.
  const maxScrollY = useMemo(() => {
    let maxLane = 0;
    if (layout) for (const c of layout.chips) if (!c.isAbove && c.lane > maxLane) maxLane = c.lane;
    for (const c of lifespans) if (c.lane > maxLane) maxLane = c.lane;
    const contentH = CHIP_TOP_OFFSET + maxLane * CHIP_LANE_H + CHIP_H;
    return Math.max(0, contentH - (size.height - axisY) + 20);
  }, [layout, lifespans, size.height, axisY]);
  maxScrollYRef.current = maxScrollY;

  // Vertical scroll extent for the above-axis era strip (concepts + entity ranges).
  const maxScrollYEra = useMemo(() => {
    let maxLane = 0;
    if (layout) for (const b of layout.eraBands) if (b.lane > maxLane) maxLane = b.lane;
    const contentH = ERA_TOP + maxLane * ERA_LANE_H + 24;
    return Math.max(0, contentH - eraStripH);
  }, [layout, eraStripH]);
  maxScrollYEraRef.current = maxScrollYEra;

  // Tracks mode: per-entity Gantt rows (live viewport — its own pinned labels).
  const trackRows = useMemo(() => {
    if (timelineMode !== "tracks" || !entityList || size.width === 0) return [];
    return buildTracks(entityList.items, vp, todayDay);
  }, [timelineMode, entityList, vp, todayDay, size.width]);

  const { data: selectedNode } = useNode(selectedId);

  const selectionEdges = useMemo(() => {
    if (!selectedNode) return [];
    const out = selectedNode.outbound.map((l) => ({ fromId: selectedNode.id, toId: l.other_id, relation: l.relation }));
    const inc = selectedNode.inbound.map((l) => ({ fromId: l.other_id, toId: selectedNode.id, relation: l.relation }));
    return [...out, ...inc];
  }, [selectedNode]);

  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedId) return set;
    set.add(selectedId);
    for (const e of selectionEdges) { set.add(e.fromId); set.add(e.toId); }
    return set;
  }, [selectedId, selectionEdges]);

  const dimOpacity = useCallback((id: string, title: string) => {
    if (q && !matches(title)) return 0.22;
    if (selectedId && !connectedIds.has(id)) return 0.3;
    return 1;
  }, [q, matches, selectedId, connectedIds]);

  // Connection-arrow anchors (layout space; axis-pinned so they don't depend on
  // lane vertical position).
  const nodePos = useMemo(() => {
    const pos: Record<string, { cx: number; cy: number }> = {};
    if (timelineMode !== "stream") return pos;
    for (const c of lifespans) pos[c.id] = { cx: c.x0, cy: axisY };
    for (const chip of layout?.chips ?? []) {
      const chipW = chip.isSpan ? spanChipWidth(chip) : CHIP_W;
      const anchorX = chip.isSpan ? chip.x + chipW / 2 : chip.x;
      pos[chip.id] = chip.isAbove
        ? { cx: chip.x + CHIP_W / 2, cy: axisY - CHIP_ABOVE_GAP }
        : { cx: anchorX, cy: axisY };
    }
    for (const b of layout?.eraBands ?? []) {
      const w = Math.max(b.x1 - b.x0, 46);
      pos[b.id] = { cx: b.x0 + w / 2, cy: ERA_TOP + b.lane * ERA_LANE_H + 10 };
    }
    for (const m of layout?.claimMarks ?? []) {
      pos[m.id] = { cx: m.x, cy: axisY - CLAIM_TOP_OFFSET - m.lane * CLAIM_LANE_H + 7 };
    }
    return pos;
  }, [timelineMode, lifespans, layout, axisY]);

  // Sample theme colors once per theme flip (never per frame).
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const g = (n: string, f: string) => css.getPropertyValue(n).trim() || f;
    const kind: Record<string, string> = {};
    const kindBg: Record<string, string> = {};
    for (const k of KIND_KEYS) {
      kind[k] = g(`--c-${k}`, "#888");
      kindBg[k] = g(`--c-${k}-bg`, "#eee");
    }
    for (const r of RELATION_KEYS) kind[r] = g(`--c-${r}`, "#888");
    colorsRef.current = {
      grid: g("--grid", DEFAULT_COLORS.grid),
      gridStrong: g("--line-strong", DEFAULT_COLORS.gridStrong),
      axis: g("--axis", DEFAULT_COLORS.axis),
      ink: g("--ink", DEFAULT_COLORS.ink),
      ink2: g("--ink-2", DEFAULT_COLORS.ink2),
      ink3: g("--ink-3", DEFAULT_COLORS.ink3),
      surface: g("--surface", DEFAULT_COLORS.surface),
      line: g("--line", DEFAULT_COLORS.line),
      accent: g("--accent", DEFAULT_COLORS.accent),
      kind,
      kindBg,
    };
  }, [theme]);

  // Latest scene inputs, read by the stable draw fn (so the imperative drag loop
  // always sees current data without recreating the callback).
  const sceneRef = useRef({
    layout, lifespans, ticks, nodePos, edges: selectionEdges,
    selectedId, dim: dimOpacity, axisY, eraStripH, size, stream: timelineMode === "stream",
  });
  sceneRef.current = {
    layout, lifespans, ticks, nodePos, edges: selectionEdges,
    selectedId, dim: dimOpacity, axisY, eraStripH, size, stream: timelineMode === "stream",
  };

  const drawAll = useCallback((offset: number) => {
    const canvas = canvasRef.current;
    const sc = sceneRef.current;
    if (!canvas || sc.size.width === 0) return;
    const dpr = typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
    if (canvas.width !== sc.size.width * dpr) canvas.width = sc.size.width * dpr;
    if (canvas.height !== sc.size.height * dpr) canvas.height = sc.size.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!sc.layout) { ctx.clearRect(0, 0, sc.size.width, sc.size.height); return; }
    const scrollY = Math.max(0, Math.min(scrollYRef.current, maxScrollYRef.current));
    scrollYRef.current = scrollY;
    const scrollYEra = Math.max(0, Math.min(scrollYEraRef.current, maxScrollYEraRef.current));
    scrollYEraRef.current = scrollYEra;
    hitsRef.current = drawScene({
      ctx,
      width: sc.size.width,
      height: sc.size.height,
      axisY: sc.axisY,
      eraStripH: sc.eraStripH,
      offset,
      scrollY,
      scrollYEra,
      stream: sc.stream,
      ticks: sc.ticks,
      layout: sc.layout,
      lifespans: sc.lifespans,
      colors: colorsRef.current,
      selectedId: sc.selectedId,
      dim: sc.dim,
      edges: sc.edges,
      nodePos: sc.nodePos,
      edgeDash: EDGE_DASH,
    });
    fps.current.tick();
    if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
  }, []);

  // Redraw whenever scene inputs or the committed pan offset change.
  useEffect(() => {
    const raf = requestAnimationFrame(() => drawAll(panOffsetPx));
    return () => cancelAnimationFrame(raf);
  }, [drawAll, panOffsetPx, layout, lifespans, ticks, nodePos, selectionEdges, selectedId, dimOpacity, size, axisY, eraStripH, theme, timelineMode]);

  // ── interaction ─────────────────────────────────────────────────────────────
  const drag = useRef<{ startX: number; startOffset: number; lastOffset: number } | null>(null);
  const dragMoved = useRef(false);
  const [dragging, setDragging] = useState(false);
  const panRaf = useRef<number | null>(null);
  const pendingClientX = useRef(0);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = { startX: e.clientX, startOffset: panOffsetPx, lastOffset: panOffsetPx };
    dragMoved.current = false;
    setDragging(true);
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    if (Math.abs(e.clientX - drag.current.startX) > 3) dragMoved.current = true;
    pendingClientX.current = e.clientX;
    if (panRaf.current == null) {
      panRaf.current = requestAnimationFrame(() => {
        panRaf.current = null;
        if (!drag.current) return;
        const offset = drag.current.startOffset + (pendingClientX.current - drag.current.startX);
        drag.current.lastOffset = offset;
        drawAll(offset); // imperative: redraw canvas, no React render
      });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (panRaf.current != null) { cancelAnimationFrame(panRaf.current); panRaf.current = null; }
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    if (dragMoved.current && d) {
      const dPx = d.lastOffset - d.startOffset;
      const cur = useUi.getState().viewport;
      setViewport({ centerDay: cur.centerDay - dPx * cur.dpp, dpp: cur.dpp });
      return;
    }
    // click → hit-test
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) { select(null); return; }
    const id = hitTest(hitsRef.current, e.clientX - rect.left, e.clientY - rect.top, panOffsetPx);
    if (!id) { select(null); return; }
    if (id.startsWith("cluster:")) {
      const [, c, start, end] = id.split(":");
      const span = Number(end) - Number(start);
      setViewport({ centerDay: Number(c), dpp: Math.max(0.01, (span * 2) / Math.max(1, size.width)) });
      return;
    }
    select(id);
  };

  const onWheel = (e: React.WheelEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const ax = rect ? e.clientX - rect.left : size.width / 2;
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY > 0 ? 1.12 : 0.89;
      const next = zoomAt(vp, factor, ax);
      setViewport({ centerDay: next.centerDay, dpp: next.dpp });
      return;
    }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      // horizontal wheel / trackpad → pan
      setViewport({ centerDay: vp.centerDay + e.deltaX * vp.dpp, dpp: vp.dpp });
      return;
    }
    // vertical wheel → scroll the zone under the cursor (above = era strip,
    // below = lane stack). Imperative redraw, no React render.
    const aboveAxis = rect ? e.clientY - rect.top < axisY : false;
    if (aboveAxis) {
      const next = Math.max(0, Math.min(maxScrollYEraRef.current, scrollYEraRef.current + e.deltaY));
      if (next !== scrollYEraRef.current) { scrollYEraRef.current = next; drawAll(panOffsetPx); }
    } else {
      const next = Math.max(0, Math.min(maxScrollYRef.current, scrollYRef.current + e.deltaY));
      if (next !== scrollYRef.current) { scrollYRef.current = next; drawAll(panOffsetPx); }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`timeline${dragging ? " dragging" : ""}`}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <canvas ref={canvasRef} style={{ position: "absolute", inset: 0 }} />

      {timelineMode === "tracks" && (
        <TimelineTracks rows={trackRows} axisY={axisY} width={size.width} height={size.height} />
      )}

      {/* Zone labels */}
      <div style={{ position: "absolute", left: 14, top: axisY + 8, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.05em", pointerEvents: "none" }}>
        below — events &amp; entities
      </div>
      <div style={{ position: "absolute", left: 14, top: axisY - 22, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.05em", pointerEvents: "none" }}>
        above — documents, concepts &amp; claims
      </div>

      {/* Pan hint */}
      <div style={{ position: "absolute", left: 14, bottom: 12, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.04em", pointerEvents: "none", opacity: 0.8 }}>
        drag to pan · ctrl+scroll to zoom · scroll to move lanes
      </div>

      {SHOW_FPS && (
        <div style={{ position: "absolute", right: 12, bottom: 10, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", pointerEvents: "none" }}>
          {fpsValue} fps
        </div>
      )}
    </div>
  );
}
