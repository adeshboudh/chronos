import type { Viewport, TimelineWindow } from "./types";

// Zoom clamp — matches the design baseline (chronos-ui), which clamps the
// scale in px/year (width-independent), not days-visible. Finest 420 px/yr
// (~3 yr on a 1400px canvas), coarsest 0.35 px/yr (~4000 yr).
const PX_PER_YEAR_MAX = 420;
const PX_PER_YEAR_MIN = 0.35;
const DPP_MIN = 365.25 / PX_PER_YEAR_MAX; // finest zoom (smallest days/px)
const DPP_MAX = 365.25 / PX_PER_YEAR_MIN; // coarsest zoom (largest days/px)

export function dayToX(day: number, vp: Viewport): number {
  return (day - vp.centerDay) / vp.dpp + vp.width / 2;
}

export function xToDay(x: number, vp: Viewport): number {
  return (x - vp.width / 2) * vp.dpp + vp.centerDay;
}

export function viewportWindow(vp: Viewport): TimelineWindow {
  return {
    start: Math.floor(xToDay(0, vp)),
    end: Math.ceil(xToDay(vp.width, vp)),
  };
}

export function clampDpp(dpp: number, _width: number): number {
  return Math.min(DPP_MAX, Math.max(DPP_MIN, dpp));
}

// Timeline can't be scrolled past this many years into the future (product rule:
// Chronos maps the past, not speculation). The right edge is hard-capped here.
const FUTURE_LIMIT_YEARS = 100;

/** Day-from-epoch of the future cap (today + FUTURE_LIMIT_YEARS). */
export function maxVisibleDay(): number {
  const todayDay = Date.now() / 86_400_000; // ms→days since 1970-01-01
  return todayDay + FUTURE_LIMIT_YEARS * 365.25;
}

/** Pull centerDay left so the viewport's right edge never exceeds the future cap. */
export function clampFuture(vp: Viewport): Viewport {
  const maxCenter = maxVisibleDay() - (vp.width / 2) * vp.dpp;
  return vp.centerDay > maxCenter ? { ...vp, centerDay: maxCenter } : vp;
}

/** factor < 1 zooms in, > 1 zooms out; the day under anchorX stays put. */
export function zoomAt(
  vp: Viewport,
  factor: number,
  anchorX: number,
): Viewport {
  const anchorDay = xToDay(anchorX, vp);
  const dpp = clampDpp(vp.dpp * factor, vp.width);
  const centerDay = anchorDay - (anchorX - vp.width / 2) * dpp;
  return clampFuture({ ...vp, dpp, centerDay });
}

export function panBy(vp: Viewport, dxPx: number): Viewport {
  return clampFuture({ ...vp, centerDay: vp.centerDay - dxPx * vp.dpp });
}

/**
 * The window to fetch: the visible range plus `marginScreens` of pre-fetch on each
 * side, snapped to a power-of-two day grid. Snapping keeps the query key stable
 * across small pans within a zoom band, so those pans hit the TanStack cache (SD-8.3).
 */
export function quantizeWindow(
  vp: Viewport,
  marginScreens = 1,
): TimelineWindow {
  const visibleDays = vp.dpp * vp.width;
  const step = Math.pow(2, Math.ceil(Math.log2(Math.max(visibleDays, 1))));
  const lo = vp.centerDay - visibleDays * (0.5 + marginScreens);
  const hi = vp.centerDay + visibleDays * (0.5 + marginScreens);
  return {
    start: Math.floor(lo / step) * step,
    end: Math.ceil(hi / step) * step,
  };
}
