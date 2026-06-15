import { useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline, useListNodes } from "../api/hooks";
import type { Viewport } from "../timeline/types";
import { quantizeWindow, zoomAt, panBy, dayToX } from "../timeline/viewport";
import { buildDomLayout } from "../timeline/domLayout";
import { buildTicks } from "../timeline/ticks";
import { buildTracks, entityRoleBands } from "../timeline/tracks";
import { makeFpsMeter } from "../timeline/fps";
import { NodeGlyph } from "../components/NodeGlyph";
import { TimelineTracks } from "./TimelineTracks";
import "../timeline/timeline.css";

const AXIS_RATIO = 0.56;
const CHIP_TOP_OFFSET = 58;
const CHIP_LANE_H = 52;
const CHIP_H = 40;
const CHIP_W = 160;
const ERA_LANE_H = 24;
const ERA_TOP = 14;
const CLAIM_TOP_OFFSET = 43;

const SHOW_FPS = import.meta.env.DEV;

/** Re-assign lanes for a pool of chips: overrides are fixed; free chips greedily
 *  re-slot around them, starting from their original auto-lane, bumping up only
 *  when they'd collide with an already-placed chip. */
function repackWithOverrides(
  items: { id: string; x0: number; x1: number; autoLane: number }[],
  overrides: Record<string, number>,
): Record<string, number> {
  const result: Record<string, number> = {};
  const occupied = new Map<number, { x0: number; x1: number }[]>();

  function addSeg(lane: number, x0: number, x1: number) {
    const segs = occupied.get(lane) ?? [];
    segs.push({ x0, x1 });
    occupied.set(lane, segs);
  }

  function collides(lane: number, x0: number, x1: number): boolean {
    return (occupied.get(lane) ?? []).some((s) => x0 < s.x1 + 6 && x1 > s.x0 - 6);
  }

  // First pass: overrides — prefer the stored lane but bump if it collides with a
  // previously-placed override (items processed in array order, so earlier items win).
  for (const item of items) {
    const ov = overrides[item.id];
    if (ov == null) continue;
    let lane = ov;
    while (collides(lane, item.x0, item.x1)) lane++;
    result[item.id] = lane;
    addSeg(lane, item.x0, item.x1);
  }
  // Second pass: free chips — start from autoLane, bump above overrides/prior free chips.
  for (const item of items) {
    if (overrides[item.id] != null) continue;
    let lane = item.autoLane;
    while (collides(lane, item.x0, item.x1)) lane++;
    result[item.id] = lane;
    addSeg(lane, item.x0, item.x1);
  }

  return result;
}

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

  const fetchWindow = useMemo(() => quantizeWindow(vp), [vp]);
  const { data } = useTimeline(fetchWindow, undefined, size.width > 0);

  const { data: entityList } = useListNodes("entity");
  const todayDay = useMemo(() => Math.floor(Date.now() / 86400000), []);

  const axisY = Math.round(size.height * AXIS_RATIO);

  const ticks = useMemo(() => (size.width > 0 ? buildTicks(vp) : []), [vp, size.width]);

  const layout = useMemo(
    () => (size.width > 0 && data ? buildDomLayout(data.marks, vp) : null),
    [data, vp, size.width],
  );

  const q = search.trim().toLowerCase();
  const matches = (title: string) => !q || title.toLowerCase().includes(q);

  // Stream mode: entity lifespan chips with greedy lane packing (same logic as event chips).
  const lifespanChips = useMemo(() => {
    if (timelineMode !== "stream" || !entityList || size.width === 0) return [];
    const laneEnds: number[] = [];
    if (layout) {
      for (const chip of layout.chips) {
        const chipW = chip.isSpan ? Math.max(chip.x1 - chip.x, 60) : CHIP_W;
        const endX = chip.x + chipW;
        if (laneEnds[chip.lane] == null || endX > laneEnds[chip.lane]) laneEnds[chip.lane] = endX;
      }
    }
    return entityList.items.flatMap((en) => {
      const meta = en.meta as Record<string, unknown>;
      const birthKey = meta.birth_sort_key as number | null | undefined;
      const deathKey = meta.death_sort_key as number | null | undefined;
      if (birthKey == null) return [];
      const x0 = dayToX(birthKey, vp);
      const x1 = dayToX(deathKey ?? todayDay, vp);
      if (x0 > size.width || x1 < 0) return [];
      let lane = 0;
      while (lane < laneEnds.length && (laneEnds[lane] ?? 0) > x0 + 4) lane++;
      laneEnds[lane] = x1;
      const roles = entityRoleBands(meta, vp, todayDay);
      return [{ id: en.id, title: en.title, x0, x1, ongoing: deathKey == null, lane, roles }];
    });
  }, [timelineMode, entityList, layout, vp, todayDay, size.width]);

  // Tracks mode: per-entity Gantt rows (lifespan bar + role bands from entity.roles).
  const trackRows = useMemo(() => {
    if (timelineMode !== "tracks" || !entityList || size.width === 0) return [];
    return buildTracks(entityList.items, vp, todayDay);
  }, [timelineMode, entityList, vp, todayDay, size.width]);

  // Effective lane maps: overridden chips fixed in place, free chips re-slotted around them.
  const effectiveEventLanes = useMemo(() => {
    if (!layout) return {} as Record<string, number>;
    return repackWithOverrides(
      layout.chips.map((c) => ({
        id: c.id,
        x0: c.x,
        x1: c.x + (c.isSpan ? Math.max(c.x1 - c.x, 60) : CHIP_W),
        autoLane: c.lane,
      })),
      chipLaneOverrides,
    );
  }, [layout, chipLaneOverrides]);

  // Effective entity lanes: overrides fixed, free chips re-slotted around them.
  const effectiveEntityLanes = useMemo(() => {
    return repackWithOverrides(
      lifespanChips.map((b) => ({ id: b.id, x0: b.x0, x1: Math.max(b.x1, b.x0 + 60), autoLane: b.lane })),
      chipLaneOverrides,
    );
  }, [lifespanChips, chipLaneOverrides]);

  // Role band stripes: visual-only horizontal background bands.
  // Each unique role name gets a stripe spanning the lane range of entities that held it.
  const roleBandStripes = useMemo(() => {
    const roleToLanes = new Map<string, { min: number; max: number }>();
    for (const chip of lifespanChips) {
      const lane = effectiveEntityLanes[chip.id] ?? chip.lane;
      for (const r of chip.roles) {
        const ex = roleToLanes.get(r.role);
        if (!ex) roleToLanes.set(r.role, { min: lane, max: lane });
        else { ex.min = Math.min(ex.min, lane); ex.max = Math.max(ex.max, lane); }
      }
    }
    return Array.from(roleToLanes.entries()).map(([role, { min, max }]) => ({
      role,
      top: CHIP_TOP_OFFSET + min * CHIP_LANE_H - 6,
      bottom: CHIP_TOP_OFFSET + (max + 1) * CHIP_LANE_H + 6,
    }));
  }, [lifespanChips, effectiveEntityLanes]);

  // Max scroll = content bottom - visible area below axis (clamp to 0 when all fits).
  const maxChipScrollY = useMemo(() => {
    let maxLane = 0;
    for (const lane of Object.values(effectiveEventLanes)) if (lane > maxLane) maxLane = lane;
    for (const lane of Object.values(effectiveEntityLanes)) if (lane > maxLane) maxLane = lane;
    const contentH = CHIP_TOP_OFFSET + maxLane * CHIP_LANE_H + CHIP_H;
    const visibleH = size.height - axisY;
    return Math.max(0, contentH - visibleH);
  }, [effectiveEventLanes, effectiveEntityLanes, size.height, axisY]);

  // Canvas: grid lines + axis only
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const dpr = typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Pull theme-aware colors from CSS vars (canvas can't resolve var() itself).
    const css = getComputedStyle(document.documentElement);
    const majorColor = css.getPropertyValue("--line-strong").trim() || "oklch(0.82 0.012 85)";
    const minorColor = css.getPropertyValue("--grid").trim() || "oklch(0.91 0.008 85)";
    const axisColor = css.getPropertyValue("--axis").trim() || "oklch(0.40 0.012 70)";
    const raf = requestAnimationFrame(() => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      ctx.lineWidth = 1;
      for (const tick of ticks) {
        const baseAlpha = tick.major ? 0.85 : 0.5;
        const alpha = baseAlpha * tick.opacity;
        if (alpha <= 0) continue;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = tick.major ? majorColor : minorColor;
        ctx.beginPath();
        ctx.moveTo(tick.x, 0);
        ctx.lineTo(tick.x, size.height);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = axisColor;
      ctx.fillRect(0, axisY, size.width, 2);
      fps.current.tick();
      if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
    });
    return () => cancelAnimationFrame(raf);
  }, [ticks, axisY, size.width, size.height, theme]);

  // Interaction
  const drag = useRef<{ x: number } | null>(null);
  const dragMoved = useRef(false);
  const [dragging, setDragging] = useState(false);

  // Chip vertical drag (stream mode lane override)
  const chipDrag = useRef<{ id: string; startY: number; baseLane: number; baseLaneY: number } | null>(null);
  const [chipLiveDrag, setChipLiveDrag] = useState<{ id: string; y: number } | null>(null);
  const wasDragged = useRef(false);

  // Vertical scroll offset for the below-axis chip canvas.
  const [chipScrollY, setChipScrollY] = useState(0);

  // Suppress text selection globally while any drag is active.
  useEffect(() => {
    const active = dragging || !!chipLiveDrag;
    document.body.style.userSelect = active ? "none" : "";
    return () => { document.body.style.userSelect = ""; };
  }, [dragging, chipLiveDrag]);

  // Re-clamp scroll when content shrinks (zoom-out, pan to sparser region).
  useEffect(() => {
    setChipScrollY((prev) => Math.min(prev, maxChipScrollY));
  }, [maxChipScrollY]);

  function getEffectiveLane(id: string, lanes: Record<string, number>, autoLane: number): number {
    return lanes[id] ?? autoLane;
  }

  // chipTopY is in scroll-container-inner coords (origin = axisY, no chipScrollY applied).
  function onChipPointerDown(e: React.PointerEvent, id: string, effectiveLane: number, chipTopY: number) {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    chipDrag.current = { id, startY: e.clientY, baseLane: effectiveLane, baseLaneY: chipTopY };
    wasDragged.current = false;
  }

  function onChipPointerMove(e: React.PointerEvent) {
    if (!chipDrag.current) return;
    const { id, startY, baseLaneY } = chipDrag.current;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 4) wasDragged.current = true;
    const y = Math.max(0, baseLaneY + dy);
    setChipLiveDrag({ id, y });
  }

  function onChipPointerUp(e: React.PointerEvent) {
    if (!chipDrag.current) return;
    const { id, startY, baseLane, baseLaneY } = chipDrag.current;
    const dy = e.clientY - startY;
    const clampedY = Math.max(0, baseLaneY + dy);
    const lane = Math.round((clampedY - CHIP_TOP_OFFSET) / CHIP_LANE_H);
    if (wasDragged.current && lane !== baseLane) setChipLaneOverride(id, Math.max(0, lane));
    setChipLiveDrag(null);
    chipDrag.current = null;
  }

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      // Zoom: anchor at cursor X position.
      const rect = containerRef.current!.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const factor = Math.exp(e.deltaY * 0.0016);
      const next = zoomAt(vp, factor, anchorX);
      setViewport({ centerDay: next.centerDay, dpp: next.dpp });
    } else {
      // Vertical scroll of the below-axis chip canvas, clamped to content bounds.
      setChipScrollY((prev) => Math.max(0, Math.min(maxChipScrollY, prev + e.deltaY)));
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-chip]")) return;
    drag.current = { x: e.clientX };
    dragMoved.current = false;
    setDragging(true);
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 3) dragMoved.current = true;
    drag.current.x = e.clientX;
    const next = panBy(vp, dx);
    setViewport({ centerDay: next.centerDay, dpp: vp.dpp });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!dragMoved.current) select(null);
    drag.current = null;
    setDragging(false);
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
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
      {/* Canvas: grid + axis */}
      <canvas ref={canvasRef} style={{ position: "absolute", inset: 0 }} />

      {/* Tracks mode: per-entity Gantt rows below the axis (direct child of
          .timeline so clips get pointer events — not under the none-overlay). */}
      {timelineMode === "tracks" && (
        <TimelineTracks rows={trackRows} axisY={axisY} width={size.width} height={size.height} />
      )}

      {/* DOM overlay */}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {/* Tick labels */}
        {ticks.map((t) => (
          <div
            key={`tick-${t.year}`}
            style={{
              position: "absolute",
              left: t.x + 5,
              top: axisY - 19,
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 11,
              color: t.major ? "var(--ink-2)" : "var(--ink-3)",
              fontWeight: t.major ? 600 : 400,
              opacity: t.opacity,
              pointerEvents: "none",
              whiteSpace: "nowrap",
            }}
          >
            {t.label}
          </div>
        ))}

        {/* Zone labels */}
        <div style={{ position: "absolute", left: 14, top: axisY + 8, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.05em", pointerEvents: "none" }}>
          below — events &amp; sources
        </div>
        <div style={{ position: "absolute", left: 14, top: axisY - 40, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.05em", pointerEvents: "none" }}>
          above — concepts &amp; claims
        </div>

        {/* Axis marks for entity lifespans — one bar per entity, pinned to axis. */}
        {timelineMode === "stream" && lifespanChips.map((chip) => {
          const w = Math.max(chip.x1 - chip.x0, 4);
          if (chip.x0 + w < 0 || chip.x0 > size.width) return null;
          const opacity = q && !matches(chip.title) ? 0.22 : selectedId && chip.id !== selectedId ? 0.35 : 1;
          return (
            <div
              key={`entityaxis-${chip.id}`}
              style={{
                position: "absolute", left: chip.x0, top: axisY - 4,
                width: w, height: 8,
                background: "var(--c-entity)", borderRadius: 4,
                opacity: opacity * 0.75, pointerEvents: "none", zIndex: 4,
              }}
            />
          );
        })}

        {/* Axis marks for event/doc chips — pinned to axis, not scrolled. */}
        {timelineMode === "stream" && layout?.chips.map((chip) => {
          const chipW = chip.isSpan ? Math.max(chip.x1 - chip.x, 60) : CHIP_W;
          if (chip.x + chipW < 0 || chip.x > size.width) return null;
          const color = `var(--c-${chip.kind})`;
          const opacity = q && !matches(chip.title) ? 0.22 : (selectedId && chip.id !== selectedId ? 0.35 : 1);
          const anchorX = chip.isSpan ? chip.x + chipW / 2 : chip.x;
          return chip.isSpan ? (
            <div
              key={`axismark-${chip.id}`}
              style={{
                position: "absolute", left: chip.x, top: axisY - 4,
                width: Math.max(chip.x1 - chip.x, 4), height: 8,
                background: color, borderRadius: 4, opacity, pointerEvents: "none", zIndex: 4,
              }}
            />
          ) : (
            <div
              key={`axismark-${chip.id}`}
              style={{
                position: "absolute", left: anchorX - 5, top: axisY - 5,
                width: 8, height: 8, background: color,
                borderRadius: chip.fuzzy ? 2 : "50%",
                border: "2px solid var(--surface)", boxSizing: "content-box" as const,
                transform: chip.fuzzy ? "rotate(45deg)" : "none",
                opacity, pointerEvents: "none", zIndex: 5,
              }}
            />
          );
        })}

        {/* Below-axis scroll container — clips chips that scroll above the axis.
            Inner div shifts by -chipScrollY; chip tops are relative to axisY. */}
        <div
          style={{
            position: "absolute",
            left: 0, top: axisY, right: 0, bottom: 0,
            overflow: "hidden",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: 0, top: -chipScrollY, right: 0,
              pointerEvents: "none",
            }}
          >
            {/* Role band stripes — purely visual, full-width background, one per role name */}
            {roleBandStripes.map((stripe) => (
              <div key={`stripe-${stripe.role}`} style={{ display: "contents" }}>
                <div style={{
                  position: "absolute", left: 0, right: 0,
                  top: stripe.top, height: stripe.bottom - stripe.top,
                  background: "color-mix(in srgb, var(--c-entity) 5%, transparent)",
                  borderTop: "1px solid color-mix(in srgb, var(--c-entity) 14%, transparent)",
                  borderBottom: "1px solid color-mix(in srgb, var(--c-entity) 14%, transparent)",
                  pointerEvents: "none", zIndex: 0,
                }} />
                <div style={{
                  position: "absolute", left: 10,
                  top: stripe.top + 4,
                  fontSize: 9, fontWeight: 700,
                  fontFamily: "'JetBrains Mono', monospace",
                  color: "color-mix(in srgb, var(--c-entity) 45%, transparent)",
                  textTransform: "uppercase", letterSpacing: "0.07em",
                  pointerEvents: "none", zIndex: 1, whiteSpace: "nowrap",
                }}>
                  {stripe.role}
                </div>
              </div>
            ))}

            {/* Entity lifespan chips — lane-packed, draggable, same system as event chips */}
            {timelineMode === "stream" && lifespanChips.map((chip) => {
              const chipW = Math.max(chip.x1 - chip.x0, 80);
              if (chip.x0 + chipW < 0 || chip.x0 > size.width) return null;
              const isDraggingThis = chipLiveDrag?.id === chip.id;
              const chipEffectiveLane = getEffectiveLane(chip.id, effectiveEntityLanes, chip.lane);
              const chipTop = isDraggingThis
                ? chipLiveDrag!.y
                : CHIP_TOP_OFFSET + chipEffectiveLane * CHIP_LANE_H;
              const isSelected = chip.id === selectedId;
              const opacity = q && !matches(chip.title) ? 0.22 : selectedId && chip.id !== selectedId ? 0.35 : 1;
              return (
                <div
                  key={`entity-${chip.id}`}
                  data-chip="1"
                  onClick={() => { if (wasDragged.current) { wasDragged.current = false; return; } select(chip.id); }}
                  onPointerDown={(e) => onChipPointerDown(e, chip.id, chipEffectiveLane, chipTop)}
                  onPointerMove={onChipPointerMove}
                  onPointerUp={onChipPointerUp}
                  onPointerCancel={onChipPointerUp}
                  style={{
                    position: "absolute",
                    left: chip.x0, top: chipTop,
                    width: chipW, height: CHIP_H,
                    display: "flex", alignItems: "center", gap: 8, padding: "0 10px",
                    background: "var(--c-entity-bg)",
                    border: `1px ${chip.ongoing ? "dashed" : "solid"} ${isSelected ? "var(--c-entity)" : "var(--line)"}`,
                    borderLeft: "3px solid var(--c-entity)",
                    borderRadius: 3,
                    boxShadow: isDraggingThis
                      ? "0 0 0 2px var(--c-entity), 0 16px 32px var(--shadow)"
                      : isSelected ? "0 0 0 2px var(--c-entity), 0 8px 20px var(--shadow)" : "0 1px 2px var(--shadow)",
                    cursor: isDraggingThis ? "grabbing" : "grab",
                    transform: isDraggingThis ? "scale(1.02)" : undefined,
                    transition: isDraggingThis ? undefined : "top 220ms cubic-bezier(0.4,0,0.2,1), transform 120ms ease, box-shadow 120ms ease",
                    opacity, zIndex: isDraggingThis ? 20 : isSelected ? 9 : 3,
                    pointerEvents: "auto", overflow: "hidden",
                  }}
                >
                  <NodeGlyph kind="entity" size={10} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--ink)" }}>
                      {chip.title}
                    </div>
                  </div>
                  {/* Role period bars — bottom strip, one per role, clipped by chip overflow:hidden */}
                  {chip.roles.map((r, ri) => {
                    const rLeft = r.x0 - chip.x0;
                    const rW = Math.max(r.x1 - r.x0, 4);
                    return (
                      <div key={ri} style={{
                        position: "absolute", left: rLeft, bottom: 0,
                        width: rW, height: 5,
                        background: "var(--accent)", opacity: 0.75,
                        pointerEvents: "none",
                      }} />
                    );
                  })}
                </div>
              );
            })}

            {/* Event / document chip connectors + cards — stream mode only */}
            {timelineMode === "stream" && layout?.chips.map((chip) => {
              const chipW = chip.isSpan ? Math.max(chip.x1 - chip.x, 60) : CHIP_W;
              const chipLeft = chip.x;
              const isDraggingThis = chipLiveDrag?.id === chip.id;
              const chipEffectiveLane = getEffectiveLane(chip.id, effectiveEventLanes, chip.lane);
              // Coords relative to scroll-container inner div (origin = axisY).
              const chipTop = isDraggingThis
                ? chipLiveDrag!.y
                : CHIP_TOP_OFFSET + chipEffectiveLane * CHIP_LANE_H;
              if (chipLeft + chipW < 0 || chipLeft > size.width) return null;
              const color = `var(--c-${chip.kind})`;
              const isSelected = chip.id === selectedId;
              const opacity = q && !matches(chip.title) ? 0.22 : (selectedId && chip.id !== selectedId ? 0.35 : 1);
              const anchorX = chip.isSpan ? chip.x + chipW / 2 : chip.x;

              return (
                <div key={chip.id} style={{ display: "contents" }}>
                  {/* Connector line (point events only) — from axis (top:0 in container) to chip */}
                  {!chip.isSpan && (
                    <div style={{
                      position: "absolute", left: anchorX, top: 0,
                      width: 1, height: chipTop,
                      background: color, opacity: opacity * 0.6, pointerEvents: "none", zIndex: 2,
                      transition: isDraggingThis ? undefined : "height 220ms cubic-bezier(0.4,0,0.2,1)",
                    }} />
                  )}

                  {/* Chip card */}
                  <div
                    data-chip="1"
                    onClick={() => { if (wasDragged.current) { wasDragged.current = false; return; } select(chip.id); }}
                    onPointerDown={(e) => onChipPointerDown(e, chip.id, chipEffectiveLane, chipTop)}
                    onPointerMove={onChipPointerMove}
                    onPointerUp={onChipPointerUp}
                    onPointerCancel={onChipPointerUp}
                    style={{
                      position: "absolute", left: chipLeft, top: chipTop,
                      width: chipW, height: CHIP_H,
                      display: "flex", alignItems: "center", gap: 8, padding: "0 10px",
                      background: chip.isSpan ? `var(--c-${chip.kind}-bg)` : "var(--surface)",
                      border: `1px ${chip.fuzzy ? "dashed" : "solid"} ${isSelected ? color : "var(--line)"}`,
                      borderLeft: `3px solid ${color}`,
                      borderRadius: 3,
                      boxShadow: isDraggingThis
                        ? `0 0 0 2px ${color}, 0 16px 32px var(--shadow)`
                        : isSelected ? `0 0 0 2px ${color}, 0 8px 20px var(--shadow)` : "0 1px 2px var(--shadow)",
                      cursor: isDraggingThis ? "grabbing" : "grab",
                      transform: isDraggingThis ? "scale(1.02)" : undefined,
                      transition: isDraggingThis ? undefined : "top 220ms cubic-bezier(0.4,0,0.2,1), transform 120ms ease, box-shadow 120ms ease",
                      opacity, zIndex: isDraggingThis ? 20 : isSelected ? 9 : 3,
                      pointerEvents: "auto",
                    }}
                  >
                    <NodeGlyph kind={chip.kind} size={10} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--ink)" }}>
                        {chip.title}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Era bands: concepts + entity ranges (above axis) */}
        {layout?.eraBands.map((b) => {
          const w = Math.max(b.x1 - b.x0, 46);
          if (b.x0 + w < 0 || b.x0 > size.width) return null;
          const top = ERA_TOP + b.lane * ERA_LANE_H;
          const color = `var(--c-${b.kind})`;
          const isSelected = b.id === selectedId;
          const opacity = q && !matches(b.title) ? 0.22 : (selectedId && b.id !== selectedId ? 0.35 : 1);
          return (
            <div
              key={b.id}
              data-chip="1"
              onClick={() => select(b.id)}
              style={{
                position: "absolute", left: b.x0, top, width: w, height: 20,
                display: "flex", alignItems: "center", gap: 6, padding: "0 8px",
                background: `var(--c-${b.kind}-bg)`, border: `1px dashed ${color}`,
                borderRadius: 5, fontSize: 11, fontWeight: 600, color,
                whiteSpace: "nowrap", overflow: "hidden", cursor: "pointer",
                opacity, boxShadow: isSelected ? `0 0 0 2px ${color}` : "none", zIndex: isSelected ? 7 : 3,
                pointerEvents: "auto",
              }}
            >
              <NodeGlyph kind={b.kind} size={8} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{b.title}</span>
            </div>
          );
        })}

        {/* Claim marks (above axis, rotated diamonds) */}
        {layout?.claimMarks.map((m) => {
          if (m.x < -14 || m.x > size.width + 14) return null;
          const isSelected = m.id === selectedId;
          const opacity = q && !matches(m.id) ? 0.22 : 1;
          return (
            <div
              key={m.id}
              data-chip="1"
              onClick={() => select(m.id)}
              style={{
                position: "absolute",
                left: m.x - 7, top: axisY - CLAIM_TOP_OFFSET,
                width: 14, height: 14,
                background: "var(--c-claim)",
                transform: "rotate(45deg)", borderRadius: 2,
                border: "2px solid var(--surface)",
                boxShadow: isSelected ? "0 0 0 4px oklch(0.57 0.20 20 / 0.4)" : "0 1px 3px var(--shadow)",
                cursor: "pointer", opacity, zIndex: isSelected ? 8 : 6,
                pointerEvents: "auto",
              }}
            />
          );
        })}

        {/* Cluster pills — stream mode only */}
        {timelineMode === "stream" && layout?.clusters.map((cl, i) => {
          const sz = Math.min(70, 30 + cl.count * 5);
          return (
            <div
              key={`cl-${i}`}
              data-chip="1"
              onClick={() => {
                const span = cl.endDay - cl.startDay;
                setViewport({ centerDay: cl.centerDay, dpp: Math.max(0.01, (span * 2) / Math.max(1, size.width)) });
              }}
              style={{
                position: "absolute", left: cl.x - sz / 2, top: axisY - sz / 2,
                width: sz, height: sz, borderRadius: "50%",
                background: "var(--surface)", border: "2px solid var(--accent)",
                color: "var(--ink)", display: "flex", alignItems: "center", justifyContent: "center",
                fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, fontSize: 15,
                cursor: "pointer", boxShadow: "0 2px 10px var(--shadow)", zIndex: 6,
                pointerEvents: "auto",
              }}
            >
              {cl.count}
            </div>
          );
        })}

        {/* Pan hint */}
        <div style={{ position: "absolute", left: 14, bottom: 12, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.04em", pointerEvents: "none", opacity: 0.8 }}>
          drag to pan · ctrl+scroll to zoom · scroll to pan rows
        </div>

        {/* FPS meter (dev only) */}
        {SHOW_FPS && (
          <div style={{ position: "absolute", right: 12, bottom: 12, fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 6, padding: "4px 8px", pointerEvents: "none" }}>
            {fpsValue} fps
          </div>
        )}
      </div>
    </div>
  );
}
