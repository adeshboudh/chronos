import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline, useListNodes, useNode, useAddLink } from "../api/hooks";
import { resolveEdge } from "../timeline/edge";
import { ConnectPopup } from "../components/ConnectPopup";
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
  const chipLaneOverrides = useUi((s) => s.chipLaneOverrides);
  const setChipLaneOverride = useUi((s) => s.setChipLaneOverride);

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
    // include user lane drags — a chip dragged to a high lane must stay reachable
    for (const lane of Object.values(chipLaneOverrides)) if (lane > maxLane) maxLane = lane;
    const contentH = CHIP_TOP_OFFSET + maxLane * CHIP_LANE_H + CHIP_H;
    return Math.max(0, contentH - (size.height - axisY) + 20);
  }, [layout, lifespans, chipLaneOverrides, size.height, axisY]);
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

  const hoveredRef = useRef<string | null>(null);       // chip under cursor (no press)
  const connectRef = useRef<{ fromId: string; fromKind: string; toX: number; toY: number } | null>(null);

  // Latest scene inputs, read by the stable draw fn (so the imperative drag loop
  // always sees current data without recreating the callback).
  const sceneRef = useRef({
    layout, lifespans, ticks, nodePos, edges: selectionEdges,
    selectedId, dim: dimOpacity, axisY, eraStripH, size,
    stream: timelineMode === "stream", laneOverride: chipLaneOverrides,
    hoveredId: hoveredRef.current,
    connect: connectRef.current
      ? { fromId: connectRef.current.fromId, toX: connectRef.current.toX, toY: connectRef.current.toY }
      : null,
  });
  sceneRef.current = {
    layout, lifespans, ticks, nodePos, edges: selectionEdges,
    selectedId, dim: dimOpacity, axisY, eraStripH, size,
    stream: timelineMode === "stream", laneOverride: chipLaneOverrides,
    hoveredId: hoveredRef.current,
    connect: connectRef.current
      ? { fromId: connectRef.current.fromId, toX: connectRef.current.toX, toY: connectRef.current.toY }
      : null,
  };
  // Live chip lane-drag (imperative — read by drawAll, not React state).
  const chipDrag = useRef<{ id: string; y: number; startY: number } | null>(null);
  // Transient fractional-lane tween on drop/swap (imperative, read by drawAll).
  const laneAnim = useRef<Record<string, number>>({});
  const animRaf = useRef<number | null>(null);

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
      laneOverride: sc.laneOverride,
      laneAnim: laneAnim.current,
      drag: chipDrag.current,
      colors: colorsRef.current,
      selectedId: sc.selectedId,
      dim: sc.dim,
      edges: sc.edges,
      nodePos: sc.nodePos,
      edgeDash: EDGE_DASH,
      hoveredId: sc.hoveredId,
      connect: sc.connect,
    });
    fps.current.tick();
    if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
  }, []);

  // Redraw whenever scene inputs or the committed pan offset change.
  useEffect(() => {
    const raf = requestAnimationFrame(() => drawAll(panOffsetPx));
    return () => cancelAnimationFrame(raf);
  }, [drawAll, panOffsetPx, layout, lifespans, ticks, nodePos, selectionEdges, selectedId, dimOpacity, size, axisY, eraStripH, theme, timelineMode, chipLaneOverrides]);

  // Once a pan commits (viewport changes → trackRows recompute → bands re-render
  // at their new x), drop the live wrapper translate before paint so it doesn't
  // double-apply on top of the freshly committed positions.
  useLayoutEffect(() => {
    if (tracksWrapRef.current) tracksWrapRef.current.style.setProperty("--pan-x", "0px");
  }, [trackRows, panOffsetPx]);

  // ── interaction ─────────────────────────────────────────────────────────────
  // A press starts undecided; the FIRST move picks the gesture: vertical drag on a
  // draggable chip → lane reorder, anything else → pan. A tap (no move) → select.
  const addLink = useAddLink();
  const [popup, setPopup] = useState<
    | { x: number; y: number; aKind: string; aId: string; bKind: string; bId: string; error: string | null }
    | null
  >(null);
  const press = useRef<{ x: number; y: number; offset: number; hit: HitRect | null } | null>(null);
  const mode = useRef<"none" | "pan" | "chip">("none");
  const drag = useRef<{ startX: number; startOffset: number; lastOffset: number } | null>(null);
  const dragMoved = useRef(false);
  const [dragging, setDragging] = useState(false);
  const panRaf = useRef<number | null>(null);
  const pendingClientX = useRef(0);
  // Tracks mode bands are React DOM at vp-derived x; pan is imperative (canvas
  // only), so the bands lag the axis during a drag. Live-translate this wrapper
  // by the pan delta to keep them in sync; cleared once the committed viewport
  // re-renders the bands at their new x (layout effect below → no flash).
  const tracksWrapRef = useRef<HTMLDivElement>(null);

  // Drop-lane collision avoidance — only for below-axis range (span) chips.
  // Point chips are narrow and stack freely; range chips look broken when they
  // overlap horizontally, so a span dropped onto an occupied lane gets bumped to
  // the nearest free lane (downward bias) where its x-extent doesn't collide.
  // Plan a chip drop. Preferred outcome is a *swap*: the dragged chip takes the
  // target lane and any range chip it overlaps there is displaced to the dragged
  // chip's old lane (rows interchange). But a swap is only used if it leaves the
  // whole zone overlap-free — e.g. dropping a wide span onto a lane holding two
  // narrow chips would shove a displaced chip on top of a sibling, so instead the
  // dragged chip is bumped to the nearest free lane and nobody else moves.
  // Returns the full list of [id, lane] assignments to apply.
  const planDrop = useCallback(
    (id: string, target: number, maxLane = Infinity): [string, number][] => {
      if (!layout) return [[id, target]];
      // Unified range-box list. The below zone shares one lane space between
      // event/doc span chips AND entity lifespan bars (both anchor at
      // CHIP_TOP_OFFSET + lane*CHIP_LANE_H). Above zone holds doc spans only.
      type Box = { id: string; left: number; right: number; lane: number; above: boolean; kind: string };
      const boxes: Box[] = [];
      for (const c of layout.chips)
        if (c.isSpan)
          boxes.push({ id: c.id, left: c.x, right: c.x + Math.max(c.x1 - c.x, 60), lane: c.lane, above: c.isAbove, kind: c.kind });
      for (const c of lifespans)
        boxes.push({ id: c.id, left: c.x0, right: c.x0 + Math.max(c.x1 - c.x0, 80), lane: c.lane, above: false, kind: "entity" });
      const me = boxes.find((b) => b.id === id);
      if (!me) return [[id, target]]; // not a range chip → just place it
      // Overlap restriction is per node kind: two entities (or two events, …) must
      // not stack, but an entity and an event may share a lane/time freely.
      const collides = (a: Box, b: Box) =>
        a.kind === b.kind && !(a.right + 4 <= b.left || b.right + 4 <= a.left);

      // candidate: swap me → target, displacing overlapped same-kind chips to my old lane.
      const origLane = chipLaneOverrides[id] ?? me.lane;
      const displaced = boxes.filter(
        (b) => b.id !== id && (chipLaneOverrides[b.id] ?? b.lane) === target && collides(me, b),
      );
      const swap = new Map<string, number>([[id, target]]);
      for (const b of displaced) swap.set(b.id, origLane);

      // Only the moved chips need checking, and only at their NEW lanes — ignore
      // pre-existing overlaps elsewhere (e.g. from older persisted drags) so they
      // don't veto an otherwise-clean swap. A chip lands cleanly when nothing of
      // its kind already sits, overlapping, at its destination lane.
      const effLane = (bid: string) => swap.get(bid) ?? chipLaneOverrides[bid] ?? boxes.find((b) => b.id === bid)!.lane;
      const landsClean = (mb: Box) =>
        boxes.every((b) => b.id === mb.id || effLane(b.id) !== swap.get(mb.id) || !collides(mb, b));
      const moved = [me, ...displaced];
      if (moved.every(landsClean)) return [...swap.entries()];

      // swap would create an overlap → bump only the dragged chip to a free lane.
      const laneClear = (lane: number) =>
        boxes.every((b) => b.id === id || (chipLaneOverrides[b.id] ?? b.lane) !== lane || !collides(me, b));
      for (let k = 0; k < 200; k++) {
        if (target + k <= maxLane && laneClear(target + k)) return [[id, target + k]];
        if (target - k >= 0 && laneClear(target - k)) return [[id, target - k]];
      }
      return [[id, target]];
    },
    [layout, lifespans, chipLaneOverrides],
  );

  const baseLaneOf = (cid: string): number => {
    const c = layout?.chips.find((x) => x.id === cid);
    if (c) return c.lane;
    return lifespans.find((x) => x.id === cid)?.lane ?? 0;
  };

  // Tween a set of chips from a fractional start lane to their resting lane after
  // a drop/swap. Drives the canvas imperatively (no React renders); laneAnim takes
  // precedence over laneOverride in the scene, so the override (already committed)
  // holds the final position while this overlay animates into it.
  const startLaneAnim = (anims: { id: string; from: number; to: number }[]) => {
    if (anims.length === 0) return;
    const DUR = 160;
    for (const a of anims) laneAnim.current[a.id] = a.from;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / DUR);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // easeInOutQuad
      for (const a of anims) laneAnim.current[a.id] = a.from + (a.to - a.from) * e;
      if (t < 1) {
        drawAll(panOffsetPx);
        animRaf.current = requestAnimationFrame(tick);
      } else {
        for (const a of anims) delete laneAnim.current[a.id];
        animRaf.current = null;
        drawAll(panOffsetPx);
      }
    };
    if (animRaf.current != null) cancelAnimationFrame(animRaf.current);
    animRaf.current = requestAnimationFrame(tick);
  };

  const kindOf = useCallback((id: string): string | null => {
    const m = data?.marks.find((mk) => mk.id === id);
    if (m) return m.kind;
    const en = entityList?.items.find((x) => x.id === id);
    return en ? en.kind : null;
  }, [data, entityList]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    const rect = containerRef.current?.getBoundingClientRect();
    const sx = rect ? e.clientX - rect.left : e.clientX;
    const sy = rect ? e.clientY - rect.top : e.clientY;
    const hit = rect ? hitTest(hitsRef.current, sx, sy, panOffsetPx) : null;
    // handle press → start a connect drag (4th gesture)
    if (hit?.handle) {
      const fromKind = kindOf(hit.id);
      if (fromKind) {
        connectRef.current = { fromId: hit.id, fromKind, toX: sx, toY: sy };
        mode.current = "none"; // not pan/chip; connect is tracked via connectRef
        press.current = null;
        setDragging(true);
        drawAll(panOffsetPx);
      }
      // kind unresolved (e.g. data not loaded yet) → ignore the press entirely;
      // do not fall through to a normal press, which would misattribute the
      // subsequent drag as a pan (handle rects have draggable unset).
      return;
    }
    press.current = { x: e.clientX, y: e.clientY, offset: panOffsetPx, hit };
    mode.current = "none";
    dragMoved.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!press.current && !connectRef.current) {
      const rect = containerRef.current?.getBoundingClientRect();
      const hit = rect ? hitTest(hitsRef.current, e.clientX - rect.left, e.clientY - rect.top, panOffsetPx) : null;
      // only chips/lifespans (draggable) get a handle; ignore clusters/handles themselves
      const id = hit && hit.draggable ? hit.id : null;
      if (id !== hoveredRef.current) {
        hoveredRef.current = id;
        drawAll(panOffsetPx);
      }
      return;
    }
    if (connectRef.current) {
      const rect = containerRef.current?.getBoundingClientRect();
      connectRef.current.toX = rect ? e.clientX - rect.left : e.clientX;
      connectRef.current.toY = rect ? e.clientY - rect.top : e.clientY;
      if (panRaf.current == null) {
        panRaf.current = requestAnimationFrame(() => { panRaf.current = null; drawAll(panOffsetPx); });
      }
      return;
    }
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    // resolve gesture once past the dead zone
    if (mode.current === "none") {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      dragMoved.current = true;
      if (p.hit?.draggable && Math.abs(dy) > Math.abs(dx)) {
        mode.current = "chip";
        chipDrag.current = { id: p.hit.id, y: p.hit.y, startY: p.hit.y };
        setDragging(true);
      } else {
        mode.current = "pan";
        drag.current = { startX: p.x, startOffset: p.offset, lastOffset: p.offset };
        setDragging(true);
      }
    }
    if (mode.current === "chip" && chipDrag.current) {
      const rect = containerRef.current?.getBoundingClientRect();
      chipDrag.current.y = (rect ? e.clientY - rect.top : e.clientY) - CHIP_H / 2;
      if (panRaf.current == null) {
        panRaf.current = requestAnimationFrame(() => { panRaf.current = null; drawAll(panOffsetPx); });
      }
    } else if (mode.current === "pan" && drag.current) {
      pendingClientX.current = e.clientX;
      if (panRaf.current == null) {
        panRaf.current = requestAnimationFrame(() => {
          panRaf.current = null;
          if (!drag.current) return;
          const offset = drag.current.startOffset + (pendingClientX.current - drag.current.startX);
          drag.current.lastOffset = offset;
          drawAll(offset); // imperative redraw, no React render
          // keep tracks-mode DOM bands locked to the panning axis (labels stay
          // pinned — only .track-shift layers read --pan-x)
          if (tracksWrapRef.current) tracksWrapRef.current.style.setProperty("--pan-x", `${offset - panOffsetPx}px`);
        });
      }
    }
  };
  // Commit the in-flight gesture. Driven from pointerup, but also from
  // pointercancel / lostpointercapture: on WebKitGTK a captured pointer's
  // release frequently arrives as one of those instead of pointerup, which
  // otherwise left a dragged chip "carried" until the next click. `mode` is
  // cleared up front so a duplicate event (e.g. up then lostcapture) no-ops.
  // `allowTap` is false for cancel-style events (no reliable hit / intent).
  const commitGesture = (e: React.PointerEvent, allowTap: boolean) => {
    if (panRaf.current != null) { cancelAnimationFrame(panRaf.current); panRaf.current = null; }
    if (connectRef.current) {
      const c = connectRef.current;
      connectRef.current = null;
      setDragging(false);
      try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ }
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : e.clientX;
      const sy = rect ? e.clientY - rect.top : e.clientY;
      const target = rect ? hitTest(hitsRef.current, sx, sy, panOffsetPx) : null;
      // drop on empty / self / a handle-only hit → cancel
      if (target && target.draggable && !target.handle && target.id !== c.fromId) {
        const bKind = kindOf(target.id);
        if (bKind) {
          setPopup({ x: sx, y: sy, aKind: c.fromKind, aId: c.fromId, bKind, bId: target.id, error: null });
        }
      }
      drawAll(panOffsetPx);
      return;
    }
    const p = press.current;
    const m = mode.current;
    press.current = null;
    mode.current = "none";
    setDragging(false);
    // release after clearing state — releasePointerCapture can synchronously
    // dispatch lostpointercapture, which re-enters here; the cleared mode no-ops it.
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ }

    if (m === "chip" && chipDrag.current) {
      const cd = chipDrag.current;
      chipDrag.current = null;
      const meta = layout?.chips.find((c) => c.id === cd.id);
      let plan: [string, number][];
      let fracFrom: number; // dragged chip's fractional lane at the moment of release
      if (meta?.isAbove) {
        // above-axis chips stack upward from the axis; invert the resting formula
        // and clamp to the lanes that actually fit in the above band.
        const frac = (axisY - CHIP_ABOVE_GAP - CHIP_H - cd.y) / CHIP_LANE_H;
        const maxAbove = Math.max(0, Math.floor((axisY - CHIP_ABOVE_GAP - CHIP_H) / CHIP_LANE_H));
        const target = Math.min(Math.max(0, Math.round(frac)), maxAbove);
        fracFrom = Math.max(0, Math.min(frac, maxAbove));
        plan = planDrop(cd.id, target, maxAbove);
      } else {
        const frac = (cd.y - axisY - CHIP_TOP_OFFSET + scrollYRef.current) / CHIP_LANE_H;
        const target = Math.max(0, Math.round(frac));
        fracFrom = Math.max(0, frac);
        plan = planDrop(cd.id, target);
      }
      // tween: dragged chip animates from its drop position, displaced chips from
      // their current lane, all into the freshly committed resting lanes.
      const anims = plan.map(([pid, toLane]) => ({
        id: pid,
        from: pid === cd.id ? fracFrom : (chipLaneOverrides[pid] ?? baseLaneOf(pid)),
        to: toLane,
      }));
      for (const [pid, plane] of plan) setChipLaneOverride(pid, plane);
      startLaneAnim(anims);
      return;
    }
    if (m === "pan" && drag.current) {
      const d = drag.current;
      drag.current = null;
      const dPx = d.lastOffset - d.startOffset;
      const cur = useUi.getState().viewport;
      setViewport({ centerDay: cur.centerDay - dPx * cur.dpp, dpp: cur.dpp });
      return;
    }
    if (!allowTap) return;
    // tap → select whatever was under the press
    const hit = p?.hit ?? null;
    if (!hit) { select(null); return; }
    if (hit.id.startsWith("cluster:")) {
      const [, c, start, end] = hit.id.split(":");
      const span = Number(end) - Number(start);
      setViewport({ centerDay: Number(c), dpp: Math.max(0.01, (span * 2) / Math.max(1, size.width)) });
      return;
    }
    select(hit.id);
  };
  const onPointerUp = (e: React.PointerEvent) => commitGesture(e, true);
  const onPointerCancel = (e: React.PointerEvent) => commitGesture(e, false);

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
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
    >
      <canvas ref={canvasRef} style={{ position: "absolute", inset: 0 }} />

      {timelineMode === "tracks" && (
        <div ref={tracksWrapRef} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <TimelineTracks rows={trackRows} axisY={axisY} width={size.width} height={size.height} />
        </div>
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

      {popup && (
        <ConnectPopup
          aKind={popup.aKind}
          bKind={popup.bKind}
          x={popup.x}
          y={popup.y}
          error={popup.error}
          onCancel={() => setPopup(null)}
          onConfirm={(relation, confidence) => {
            const { fromId, toId } = resolveEdge(popup.aKind, popup.aId, popup.bKind, popup.bId, relation);
            addLink.mutate(
              { fromId, toId, relation, confidence },
              {
                onSuccess: () => setPopup(null),
                onError: (err) =>
                  setPopup((p) => (p ? { ...p, error: err instanceof Error ? err.message : String(err) } : p)),
              },
            );
          }}
        />
      )}
    </div>
  );
}
