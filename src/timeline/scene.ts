// Canvas renderer for the timeline marks. DOM cannot hold thousands of chips at
// 60fps; this draws every mark on the same canvas as the grid, and returns a
// hit-list (layout-space rects) for click selection. Pan = redraw at a new
// offset (cheap); zoom/data = rebuild layout upstream then redraw.

import type { DomLayout, ChipData } from "./domLayout";

// ── render constants (the renderer owns these) ──────────────────────────────
export const AXIS_RATIO = 0.4; // ~40% above the axis (concepts/era bands + docs)
export const CHIP_TOP_OFFSET = 58;
export const CHIP_ABOVE_GAP = 8;
export const CHIP_LANE_H = 52;
export const CHIP_H = 40;
export const CHIP_W = 160; // point-chip width (also the resting doc/event chip width)
export const CHIP_MIN_W = 60; // span floor — keeps glyph + start of label visible
export const ERA_LANE_H = 24;
export const ERA_TOP = 14;
export const CLAIM_TOP_OFFSET = 43;
export const CLAIM_LANE_H = 16;
export const HANDLE_R = 5;

/** Span render width follows the chip's actual date range in px (so it tracks
 *  zoom), floored at CHIP_MIN_W; never below the floor even when a neighbour
 *  crowds it, so chips stay legible at any zoom. */
export function spanChipWidth(chip: { x: number; x1: number; nextX0?: number }): number {
  const desired = Math.max(chip.x1 - chip.x, CHIP_MIN_W);
  if (chip.nextX0 == null) return desired;
  return Math.max(CHIP_MIN_W, Math.min(desired, chip.nextX0 - chip.x - 2));
}

/** Point-chip (event/doc) render width grows to fit the title in full — never
 *  truncated — floored at CHIP_W so it never shrinks below the resting size. */
function pointChipWidth(ctx: CanvasRenderingContext2D, title: string): number {
  return Math.max(CHIP_W, Math.ceil(ctx.measureText(title).width) + 34);
}

export interface LifeBar {
  id: string;
  title: string;
  x0: number;
  x1: number;
  lane: number;
  ongoing: boolean;
  roles: { x0: number; x1: number }[];
}

export interface SceneColors {
  grid: string;
  gridStrong: string;
  axis: string;
  ink: string;
  ink2: string;
  ink3: string;
  surface: string;
  line: string;
  accent: string;
  kind: Record<string, string>;
  kindBg: Record<string, string>;
}

export interface Tick {
  x: number;
  label: string;
  major: boolean;
  opacity: number;
  year: number;
}

export interface SceneEdge {
  fromId: string;
  toId: string;
  relation: string;
}

export interface HitRect {
  id: string;
  x: number; // layout-space (no pan offset)
  y: number;
  w: number;
  h: number;
  draggable?: boolean; // below-axis chips/lifespans can be lane-dragged
  handle?: boolean; // the connect-handle hit for the selected chip (id = chip id)
}

export interface SceneInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  axisY: number;
  eraStripH: number;
  offset: number; // pan px applied to every x
  scrollY: number; // vertical scroll of the below-axis lane stack
  scrollYEra: number; // vertical scroll of the above-axis era strip (concepts)
  laneOverride: Record<string, number>; // user lane drags (below chips/lifespans)
  laneAnim?: Record<string, number>; // transient fractional lane while a drop/swap tweens
  drag: { id: string; y: number } | null; // chip being lane-dragged (live top)
  stream: boolean; // false in Tracks mode: skip chips/lifespans/clusters
  ticks: Tick[];
  layout: DomLayout;
  lifespans: LifeBar[];
  colors: SceneColors;
  selectedId: string | null;
  /** opacity for a mark given its id + title (search/selection dimming). */
  dim: (id: string, title: string) => number;
  /** selection connection edges + anchor positions (layout-space). */
  edges: SceneEdge[];
  nodePos: Record<string, { cx: number; cy: number }>;
  edgeDash: Record<string, string>;
  connect: { fromId: string; toX: number; toY: number } | null; // live drag rubber-band (screen space)
}

const FONT = "12px 'JetBrains Mono', ui-monospace, monospace";
const SMALL = "11px 'JetBrains Mono', ui-monospace, monospace";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
}

function glyph(ctx: CanvasRenderingContext2D, kind: string, cx: number, cy: number, size: number, color: string, fuzzy: boolean) {
  const s = size;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (kind === "concept") {
    ctx.beginPath();
    ctx.arc(cx, cy, s / 2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === "entity") {
    ctx.beginPath();
    ctx.moveTo(cx, cy - s / 2);
    ctx.lineTo(cx + s / 2, cy + s / 2);
    ctx.lineTo(cx - s / 2, cy + s / 2);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "document") {
    roundRect(ctx, cx - s / 2, cy - s / 2, s, s, 2);
    ctx.fill();
  } else if (kind === "claim" || fuzzy) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-s / 2, -s / 2, s, s);
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, s / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, color: string) {
  if (maxW < 28) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y - 9, maxW, 16);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function drawScene(s: SceneInput): HitRect[] {
  const { ctx, width, height, axisY, eraStripH, offset, layout, colors, selectedId } = s;
  const hits: HitRect[] = [];
  // Live connection anchors built as each node is drawn, so selection arrows
  // attach to the node's *current* rectangle (lane drag, swap tween, scroll all
  // included) at the edge facing the axis — uniform across kinds. Falls back to
  // the static nodePos for off-screen/culled nodes.
  const live: Record<string, { cx: number; cy: number }> = {};
  const ox = offset;

  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 1;
  ctx.font = FONT;

  // ── grid + tick labels ────────────────────────────────────────────────────
  for (const t of s.ticks) {
    const x = t.x + ox;
    if (x < 0 || x > width) continue;
    const a = (t.major ? 0.65 : 0.38) * t.opacity;
    if (a > 0) {
      ctx.globalAlpha = a;
      ctx.strokeStyle = t.major ? colors.gridStrong : colors.grid;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";
  for (const t of s.ticks) {
    const x = t.x + 5 + ox;
    if (x < -40 || x > width) continue;
    ctx.globalAlpha = t.opacity;
    ctx.fillStyle = t.major ? colors.ink2 : colors.ink3;
    ctx.fillText(t.label, x, axisY - 22);
  }
  ctx.globalAlpha = 1;

  // axis
  ctx.fillStyle = colors.axis;
  ctx.fillRect(0, axisY, width, 2);

  // ── era bands (concepts + entity ranges), clipped to the era strip ─────────
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, eraStripH);
  ctx.clip();
  for (const b of layout.eraBands) {
    const x = b.x0 + ox;
    const w = Math.max(b.x1 - b.x0, 46);
    if (x + w < 0 || x > width) continue;
    const top = ERA_TOP + b.lane * ERA_LANE_H - s.scrollYEra;
    if (top + 20 < 0 || top > eraStripH) continue;
    const col = colors.kind[b.kind] ?? colors.ink2;
    const alpha = s.dim(b.id, b.title);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colors.kindBg[b.kind] ?? colors.surface;
    roundRect(ctx, x, top, w, 20, 5);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (b.id === selectedId) {
      ctx.lineWidth = 2;
      roundRect(ctx, x, top, w, 20, 5);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    glyph(ctx, b.kind, x + 12, top + 10, 8, b.color || col, false);
    label(ctx, b.title, x + 22, top + 10, w - 26, col);
    hits.push({ id: b.id, x: b.x0, y: top, w, h: 20 });
    live[b.id] = { cx: b.x0 + w / 2, cy: top + 20 }; // bottom edge (faces axis)
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // ── below-axis zone (lifespans + event chips): clipped + vertically scrolled ─
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, axisY + 1, width, height - axisY);
  ctx.clip();
  if (s.stream) for (const c of s.lifespans) {
    const x = c.x0 + ox;
    const w = Math.max(c.x1 - c.x0, 80);
    if (x + w < 0 || x > width) continue;
    const lane = s.laneAnim?.[c.id] ?? s.laneOverride[c.id] ?? c.lane;
    const top = s.drag?.id === c.id
      ? s.drag.y
      : axisY + CHIP_TOP_OFFSET + lane * CHIP_LANE_H - s.scrollY;
    if (top + CHIP_H < axisY || top > height) continue;
    const col = colors.kind.entity;
    ctx.globalAlpha = s.dim(c.id, c.title);
    ctx.fillStyle = colors.kindBg.entity;
    roundRect(ctx, x, top, w, CHIP_H, 3);
    ctx.fill();
    ctx.strokeStyle = c.id === selectedId ? col : colors.line;
    ctx.lineWidth = c.id === selectedId ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = col; // left accent
    ctx.fillRect(x, top, 3, CHIP_H);
    ctx.lineWidth = 1;
    glyph(ctx, "entity", x + 12, top + CHIP_H / 2, 10, col, false);
    label(ctx, c.title, x + 24, top + CHIP_H / 2, w - 30, colors.ink);
    for (const r of c.roles) {
      const rx = Math.max(x, r.x0 + ox);
      const rw = Math.max((r.x1 + ox) - rx, 3);
      ctx.fillStyle = colors.accent;
      ctx.globalAlpha = 0.7 * s.dim(c.id, c.title);
      ctx.fillRect(rx, top + CHIP_H - 5, Math.min(rw, x + w - rx), 4);
    }
    hits.push({ id: c.id, x: c.x0, y: top, w, h: CHIP_H, draggable: true });
    live[c.id] = { cx: c.x0 + w / 2, cy: top }; // top edge (faces axis)
  }
  ctx.globalAlpha = 1;

  // ── event/doc chips ─────────────────────────────────────────────────────────
  const drawChip = (chip: ChipData) => {
    const col = chip.color || colors.kind[chip.kind] || colors.ink2;
    const alpha = s.dim(chip.id, chip.title);
    if (chip.isAbove) {
      const w = chip.isSpan ? spanChipWidth(chip) : pointChipWidth(ctx, chip.title);
      const x = chip.x + ox;
      if (x + w < 0 || x > width) return;
      const lane = s.laneAnim?.[chip.id] ?? s.laneOverride[chip.id] ?? chip.lane;
      const top = s.drag?.id === chip.id
        ? s.drag.y
        : axisY - CHIP_ABOVE_GAP - CHIP_H - lane * CHIP_LANE_H;
      if (top + CHIP_H < 0 || top > axisY) return;
      // connector (only when chip sits in its resting place, above the axis)
      if (s.drag?.id !== chip.id) {
        ctx.globalAlpha = alpha * 0.6;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(x + Math.min(CHIP_W, w) / 2, top + CHIP_H);
        ctx.lineTo(x + Math.min(CHIP_W, w) / 2, axisY - CHIP_ABOVE_GAP);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors.surface;
      roundRect(ctx, x, top, w, CHIP_H, 3);
      ctx.fill();
      ctx.strokeStyle = chip.id === selectedId ? col : colors.line;
      ctx.lineWidth = chip.id === selectedId ? 2 : 1;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(x, top, 3, CHIP_H);
      ctx.lineWidth = 1;
      glyph(ctx, chip.kind, x + 12, top + CHIP_H / 2, 10, col, chip.fuzzy);
      label(ctx, chip.title, x + 24, top + CHIP_H / 2, w - 30, colors.ink);
      hits.push({ id: chip.id, x: chip.x, y: top, w, h: CHIP_H, draggable: true });
      live[chip.id] = { cx: chip.x + Math.min(CHIP_W, w) / 2, cy: top + CHIP_H }; // bottom edge (faces axis)
      return;
    }
    // below axis
    const w = chip.isSpan ? spanChipWidth(chip) : pointChipWidth(ctx, chip.title);
    const x = chip.x + ox;
    if (x + w < 0 || x > width) return;
    const lane = s.laneAnim?.[chip.id] ?? s.laneOverride[chip.id] ?? chip.lane;
    const top = s.drag?.id === chip.id
      ? s.drag.y
      : axisY + CHIP_TOP_OFFSET + lane * CHIP_LANE_H - s.scrollY;
    if (top + CHIP_H < axisY || top > height) return;
    const anchorX = chip.isSpan ? x + w / 2 : x;
    // connector axis→chip (points only)
    if (!chip.isSpan) {
      ctx.globalAlpha = alpha * 0.6;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(anchorX, axisY);
      ctx.lineTo(anchorX, top);
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = chip.isSpan ? (colors.kindBg[chip.kind] ?? colors.surface) : colors.surface;
    roundRect(ctx, x, top, w, CHIP_H, 3);
    ctx.fill();
    ctx.strokeStyle = chip.id === selectedId ? col : colors.line;
    ctx.lineWidth = chip.id === selectedId ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(x, top, 3, CHIP_H);
    ctx.lineWidth = 1;
    glyph(ctx, chip.kind, x + 12, top + CHIP_H / 2, 10, col, chip.fuzzy);
    label(ctx, chip.title, x + 24, top + CHIP_H / 2, w - 30, colors.ink);
    hits.push({ id: chip.id, x: chip.x, y: top, w, h: CHIP_H, draggable: true });
    live[chip.id] = { cx: chip.isSpan ? chip.x + w / 2 : chip.x, cy: top }; // top edge (faces axis)
  };
  // below first (so above connectors don't get overdrawn oddly); order is fine either way
  if (s.stream) for (const chip of layout.chips) if (!chip.isAbove) drawChip(chip);
  ctx.restore(); // end below-zone clip
  if (s.stream) for (const chip of layout.chips) if (chip.isAbove) drawChip(chip);
  ctx.globalAlpha = 1;

  // ── claim diamonds (above axis) ─────────────────────────────────────────────
  for (const m of layout.claimMarks) {
    const x = m.x + ox;
    if (x < -14 || x > width + 14) continue;
    const cy = axisY - CLAIM_TOP_OFFSET - m.lane * CLAIM_LANE_H + 7;
    ctx.globalAlpha = s.dim(m.id, m.id);
    glyph(ctx, "claim", x, cy, 14, colors.kind.claim, false);
    if (m.id === selectedId) {
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = colors.kind.claim;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, cy, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    hits.push({ id: m.id, x: m.x - 9, y: cy - 9, w: 18, h: 18 });
    live[m.id] = { cx: m.x, cy: cy + 9 }; // bottom tip (faces axis)
  }
  ctx.globalAlpha = 1;

  // ── cluster pills ───────────────────────────────────────────────────────────
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (s.stream) for (const cl of layout.clusters) {
    const x = cl.x + ox;
    const sz = Math.min(70, 30 + cl.count * 5);
    if (x + sz < 0 || x - sz > width) continue;
    ctx.fillStyle = colors.surface;
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, axisY, sz / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = colors.ink;
    ctx.font = "700 15px 'JetBrains Mono', ui-monospace, monospace";
    ctx.fillText(String(cl.count), x, axisY + 1);
    ctx.font = FONT;
    // clusters carry no id; encode the day window for the click→zoom handler
    hits.push({ id: `cluster:${cl.centerDay}:${cl.startDay}:${cl.endDay}`, x: cl.x - sz / 2, y: axisY - sz / 2, w: sz, h: sz });
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // ── selection connections: halo + directional endpoint dots ─────────────────
  // Bezier curves + arrowheads collapse when zoomed out: endpoints converge
  // horizontally, the cubic's last control point lands on the target, and the
  // tangent (and thus the arrowhead angle) degenerates. Edges are selection-
  // scoped (every edge touches the selected node), so they radiate from one
  // point and don't tangle — represent each as a faint straight tie plus a glow
  // halo at each end, a hollow dot at the source and a filled dot at the target.
  // Direction reads from dot fill, not an arrowhead, so nothing degenerates.
  for (const e of s.edges) {
    const a = live[e.fromId] ?? s.nodePos[e.fromId];
    const b = live[e.toId] ?? s.nodePos[e.toId];
    if (!a || !b) continue;
    const sx = a.cx + ox;
    const sy = a.cy;
    const tx = b.cx + ox;
    const ty = b.cy;
    const col = colors.kind[e.relation] ?? colors.accent;

    // faint straight tie — no arrowhead, nothing to degenerate at any zoom
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.5;
    const dash = s.edgeDash[e.relation];
    ctx.setLineDash(dash ? dash.split(",").map(Number) : []);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    // glow halos at both ends
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(tx, ty, 8, 0, Math.PI * 2);
    ctx.fill();

    // source: hollow dot (surface-filled, colored ring)
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = col;
    ctx.fillStyle = colors.surface;
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // target: filled dot
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(tx, ty, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  // ── connect handle (selected chip) ──────────────────────────────────────────
  if (s.selectedId) {
    const a = live[s.selectedId] ?? s.nodePos[s.selectedId];
    if (a) {
      const hx = a.cx + ox;
      const hy = a.cy;
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.accent;
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hx, hy, HANDLE_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // hit is in layout space (hitTest subtracts offset), so store a.cx not hx.
      hits.push({ id: s.selectedId, x: a.cx - HANDLE_R, y: a.cy - HANDLE_R, w: HANDLE_R * 2, h: HANDLE_R * 2, handle: true });
    }
  }

  // ── connect rubber-band (active drag) ───────────────────────────────────────
  if (s.connect) {
    const a = live[s.connect.fromId] ?? s.nodePos[s.connect.fromId];
    if (a) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(a.cx + ox, a.cy);
      ctx.lineTo(s.connect.toX, s.connect.toY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.globalAlpha = 1;

  return hits;
}

/** Topmost hit at screen (sx,sy) given the current pan offset. */
export function hitTest(hits: HitRect[], sx: number, sy: number, offset: number): HitRect | null {
  const lx = sx - offset;
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (lx >= h.x && lx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h) return h;
  }
  return null;
}
