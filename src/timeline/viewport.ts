import type { Viewport, TimelineWindow } from "./types";

// Zoom clamp (spike-tunable, SD §15: ~6 orders of magnitude). Expressed as
// "days visible across the full canvas width" so it is width-independent.
const DAYS_VISIBLE_MAX = 400 * 365.25; // coarsest: ~4 centuries on screen
const DAYS_VISIBLE_MIN = 3;            // finest: ~3 days on screen

export function dayToX(day: number, vp: Viewport): number {
  return (day - vp.centerDay) / vp.dpp + vp.width / 2;
}

export function xToDay(x: number, vp: Viewport): number {
  return (x - vp.width / 2) * vp.dpp + vp.centerDay;
}

export function viewportWindow(vp: Viewport): TimelineWindow {
  return { start: Math.floor(xToDay(0, vp)), end: Math.ceil(xToDay(vp.width, vp)) };
}

export function clampDpp(dpp: number, width: number): number {
  if (width <= 0) return dpp;
  const max = DAYS_VISIBLE_MAX / width;
  const min = DAYS_VISIBLE_MIN / width;
  return Math.min(max, Math.max(min, dpp));
}

/** factor < 1 zooms in, > 1 zooms out; the day under anchorX stays put. */
export function zoomAt(vp: Viewport, factor: number, anchorX: number): Viewport {
  const anchorDay = xToDay(anchorX, vp);
  const dpp = clampDpp(vp.dpp * factor, vp.width);
  const centerDay = anchorDay - (anchorX - vp.width / 2) * dpp;
  return { ...vp, dpp, centerDay };
}

export function panBy(vp: Viewport, dxPx: number): Viewport {
  return { ...vp, centerDay: vp.centerDay - dxPx * vp.dpp };
}

/**
 * The window to fetch: the visible range plus `marginScreens` of pre-fetch on each
 * side, snapped to a power-of-two day grid. Snapping keeps the query key stable
 * across small pans within a zoom band, so those pans hit the TanStack cache (SD-8.3).
 */
export function quantizeWindow(vp: Viewport, marginScreens = 1): TimelineWindow {
  const visibleDays = vp.dpp * vp.width;
  const step = Math.pow(2, Math.ceil(Math.log2(Math.max(visibleDays, 1))));
  const lo = vp.centerDay - visibleDays * (0.5 + marginScreens);
  const hi = vp.centerDay + visibleDays * (0.5 + marginScreens);
  return { start: Math.floor(lo / step) * step, end: Math.ceil(hi / step) * step };
}
