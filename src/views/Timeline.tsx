import { useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline } from "../api/hooks";
import type { Viewport } from "../timeline/types";
import { quantizeWindow, zoomAt, panBy, dayToX } from "../timeline/viewport";
import { buildDomLayout } from "../timeline/domLayout";
import { buildTicks } from "../timeline/ticks";
import { makeFpsMeter } from "../timeline/fps";
import { NodeGlyph } from "../components/NodeGlyph";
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

export function Timeline() {
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const search = useUi((s) => s.search);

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
      setSize({ width: Math.round(r.width), height: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const vp: Viewport = useMemo(
    () => ({ centerDay: viewport.centerDay, dpp: viewport.dpp, width: size.width, height: size.height }),
    [viewport.centerDay, viewport.dpp, size.width, size.height],
  );

  const fetchWindow = useMemo(() => quantizeWindow(vp), [vp]);
  const { data } = useTimeline(fetchWindow, undefined, size.width > 0);

  const axisY = Math.round(size.height * AXIS_RATIO);

  const ticks = useMemo(() => (size.width > 0 ? buildTicks(vp) : []), [vp, size.width]);

  const layout = useMemo(
    () => (size.width > 0 && data ? buildDomLayout(data.marks, vp) : null),
    [data, vp, size.width],
  );

  const q = search.trim().toLowerCase();
  const matches = (title: string) => !q || title.toLowerCase().includes(q);

  // Canvas: grid lines + axis only
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const dpr = typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const raf = requestAnimationFrame(() => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      for (const tick of ticks) {
        ctx.beginPath();
        ctx.moveTo(tick.x, 0);
        ctx.lineTo(tick.x, size.height);
        ctx.strokeStyle = tick.major ? "oklch(0.82 0.012 85 / 0.7)" : "oklch(0.91 0.008 85 / 0.45)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = "oklch(0.40 0.012 70)";
      ctx.fillRect(0, axisY, size.width, 2);
      fps.current.tick();
      if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
    });
    return () => cancelAnimationFrame(raf);
  }, [ticks, axisY, size.width, size.height]);

  // Interaction
  const drag = useRef<{ x: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current!.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const factor = e.deltaY > 0 ? 1.1 : 0.9;
    const next = zoomAt(vp, factor, anchorX);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-chip]")) return;
    drag.current = { x: e.clientX };
    setDragging(true);
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    drag.current.x = e.clientX;
    const next = panBy(vp, dx);
    setViewport({ centerDay: next.centerDay, dpp: vp.dpp });
  };
  const onPointerUp = (e: React.PointerEvent) => {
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

        {/* Era bands: concepts + entity ranges (above axis) */}
        {layout?.eraBands.map((b) => {
          const w = Math.max(b.x1 - b.x0, 46);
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

        {/* Event / document chips (below axis) */}
        {layout?.chips.map((chip) => {
          const chipW = chip.isSpan ? Math.max(chip.x1 - chip.x, 60) : CHIP_W;
          const chipLeft = Math.min(Math.max(chip.x, 4), size.width - chipW - 6);
          const chipTop = axisY + CHIP_TOP_OFFSET + chip.lane * CHIP_LANE_H;
          const color = `var(--c-${chip.kind})`;
          const isSelected = chip.id === selectedId;
          const opacity = q && !matches(chip.title) ? 0.22 : (selectedId && chip.id !== selectedId ? 0.35 : 1);
          const anchorX = chip.isSpan ? chip.x + chipW / 2 : chip.x;

          return (
            <div key={chip.id} style={{ display: "contents" }}>
              {/* Dot / bar on axis */}
              {chip.isSpan ? (
                <div style={{
                  position: "absolute", left: chip.x, top: axisY - 4,
                  width: Math.max(chip.x1 - chip.x, 4), height: 8,
                  background: color, borderRadius: 4, opacity, pointerEvents: "none", zIndex: 4,
                }} />
              ) : (
                <div style={{
                  position: "absolute", left: anchorX - 5, top: axisY - 5,
                  width: 8, height: 8, background: color,
                  borderRadius: chip.fuzzy ? 2 : "50%",
                  border: "2px solid var(--surface)", boxSizing: "content-box" as const,
                  transform: chip.fuzzy ? "rotate(45deg)" : "none",
                  opacity, pointerEvents: "none", zIndex: 5,
                }} />
              )}

              {/* Connector line (point events only) */}
              {!chip.isSpan && (
                <div style={{
                  position: "absolute", left: anchorX, top: axisY,
                  width: 1, height: chipTop - axisY,
                  background: color, opacity: opacity * 0.6, pointerEvents: "none", zIndex: 2,
                }} />
              )}

              {/* Chip card */}
              <div
                data-chip="1"
                onClick={() => select(chip.id)}
                style={{
                  position: "absolute", left: chipLeft, top: chipTop,
                  width: chipW, height: CHIP_H,
                  display: "flex", alignItems: "center", gap: 8, padding: "0 10px",
                  background: chip.isSpan ? `var(--c-${chip.kind}-bg)` : "var(--surface)",
                  border: `1px ${chip.fuzzy ? "dashed" : "solid"} ${isSelected ? color : "var(--line)"}`,
                  borderLeft: `3px solid ${color}`,
                  borderRadius: 8,
                  boxShadow: isSelected ? `0 0 0 2px ${color}, 0 8px 20px var(--shadow)` : "0 1px 2px var(--shadow)",
                  cursor: "pointer", opacity, zIndex: isSelected ? 9 : 3,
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

        {/* Cluster pills */}
        {layout?.clusters.map((cl, i) => {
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
          drag to pan · scroll to zoom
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
