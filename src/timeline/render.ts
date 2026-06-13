import type { RenderPlan, Viewport } from "./types";

const LANE_H = 18;        // px per band lane
const LANE_TOP = 40;      // px from top where bands start
const POINT_Y = 24;       // px baseline for point marks
const POINT_R = 4;

const KIND_COLOR: Record<string, string> = {
  event: "#3b82f6",
  document: "#10b981",
  entity: "#f59e0b",
  concept: "#8b5cf6",
  claim: "#ef4444",
};
const color = (kind: string) => KIND_COLOR[kind] ?? "#64748b";

/** Paint one frame. Pure over `ctx`: no React, no store, no DOM beyond the 2D context. */
export function draw(ctx: CanvasRenderingContext2D, plan: RenderPlan, vp: Viewport, selectedId: string | null): void {
  ctx.clearRect(0, 0, vp.width, vp.height);

  // baseline for point marks
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, POINT_Y);
  ctx.lineTo(vp.width, POINT_Y);
  ctx.stroke();

  // bands (lane-packed)
  for (const b of plan.bands) {
    const y = LANE_TOP + b.lane * LANE_H;
    const w = Math.max(1, b.x1 - b.x0);
    const c = color(b.mark.kind);
    if (b.fuzzy) {
      const g = ctx.createLinearGradient(b.x0, 0, b.x1, 0);
      g.addColorStop(0, "rgba(100,116,139,0.05)");
      g.addColorStop(0.5, c);
      g.addColorStop(1, "rgba(100,116,139,0.05)");
      ctx.fillStyle = g as unknown as string;
    } else {
      ctx.fillStyle = c;
    }
    ctx.globalAlpha = b.mark.id === selectedId ? 1 : 0.8;
    ctx.fillRect(b.x0, y, w, LANE_H - 3);
    ctx.globalAlpha = 1;
    if (b.mark.id === selectedId) {
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x0, y, w, LANE_H - 3);
    }
  }

  // point marks
  for (const p of plan.points) {
    ctx.beginPath();
    ctx.arc(p.x, POINT_Y, p.mark.id === selectedId ? POINT_R + 2 : POINT_R, 0, Math.PI * 2);
    ctx.fillStyle = color(p.mark.kind);
    ctx.globalAlpha = p.fuzzy ? 0.5 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // cluster pills
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const cl of plan.clusters) {
    const w = 22;
    const h = 16;
    ctx.fillStyle = "#475569";
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(cl.x - w / 2, POINT_Y - h / 2, w, h, 8);
      ctx.fill();
    } else {
      ctx.fillRect(cl.x - w / 2, POINT_Y - h / 2, w, h);
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillText(String(cl.count), cl.x, POINT_Y);
  }
}
