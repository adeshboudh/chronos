import { useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline } from "../api/hooks";
import type { Viewport } from "../timeline/types";
import { quantizeWindow, zoomAt, panBy } from "../timeline/viewport";
import { buildRenderPlan } from "../timeline/pipeline";
import { hitTestPoint } from "../timeline/hitTest";
import { dateLabel } from "../timeline/dateLabel";
import { draw } from "../timeline/render";
import { makeFpsMeter } from "../timeline/fps";
import "../timeline/timeline.css";

const SHOW_FPS = import.meta.env.DEV;

export function Timeline() {
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const fps = useRef(makeFpsMeter());
  const [fpsValue, setFpsValue] = useState(0);

  // Measure the container.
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

  const plan = useMemo(() => {
    if (!(size.width > 0 && data)) return null;
    const t0 = performance.now();
    const p = buildRenderPlan(data.marks, vp);
    if (import.meta.env.DEV) console.log("pipeline ms:", (performance.now() - t0).toFixed(2), "marks:", data.marks.length);
    return p;
  }, [data, vp, size.width]);

  // Draw on a rAF tick whenever the plan or selection changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || size.width === 0) return;
    const dpr = window2dpr();
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const render = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(ctx, plan, vp, selectedId);
      fps.current.tick();
      if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [plan, vp, selectedId, size.width, size.height]);

  // Wheel = zoom around the cursor.
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const factor = e.deltaY > 0 ? 1.1 : 0.9; // down = zoom out
    const next = zoomAt(vp, factor, anchorX);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };

  // Drag = pan.
  const drag = useRef<{ x: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX };
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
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
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  };

  // Click on the canvas = hit-test points; pills handled via their own overlay targets.
  const onClick = (e: React.MouseEvent) => {
    if (!plan) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const hit = hitTestPoint(plan.points, x);
    if (hit) select(hit.mark.id);
  };

  return (
    <div
      ref={containerRef}
      className={`timeline${dragging ? " dragging" : ""}`}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={onClick}
    >
      <canvas ref={canvasRef} />
      <div className="timeline-overlay">
        {plan?.points.map((p) => (
          <span
            key={p.mark.id}
            className="timeline-label"
            style={{ left: p.x, top: 4 }}
          >
            {dateLabel(p.mark.sort_key, p.mark.precision, p.mark.circa)}
          </span>
        ))}
        {plan?.clusters.map((c, i) => (
          <span
            key={`cl-${i}`}
            className="timeline-hit"
            style={{ left: c.x, top: 24, pointerEvents: "auto" }}
            title={`${c.count} marks`}
            onClick={(e) => {
              e.stopPropagation();
              const span = c.endDay - c.startDay;
              setViewport({ centerDay: c.centerDay, dpp: Math.max(0.01, (span * 2) / Math.max(1, size.width)) });
            }}
          />
        ))}
      </div>
      {SHOW_FPS && <div className="timeline-fps">{fpsValue} fps</div>}
    </div>
  );
}

// react-query's hook shadows the DOM `window`; read devicePixelRatio safely.
function window2dpr(): number {
  return typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
}
