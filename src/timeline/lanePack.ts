import type { TimelineMark, Viewport, Band } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";

const MIN_BAND_PX = 4; // zero-width spans still claim a visible slot

/**
 * Greedy interval scheduling: each span takes the first lane it fits, else a new one.
 * Lane-fit is decided on the underlying date (sort_key), not pixel position — two spans
 * that share a boundary day (e.g. back-to-back terms, term N ends the day term N+1 starts)
 * must land in the same lane regardless of zoom; comparing on-screen pixels would treat
 * that zero-width gap as an overlap and falsely bump the later span to a new lane.
 */
export function lanePack(spans: TimelineMark[], vp: Viewport, todayDay: number): { bands: Band[]; laneCount: number } {
  const sorted = [...spans].sort((a, b) => a.sort_key - b.sort_key);
  const laneEndDays: number[] = []; // lane index → last band's sort_key_end (or Infinity if ongoing)
  const bands: Band[] = [];
  for (const m of sorted) {
    const x0 = dayToX(m.sort_key, vp);
    // Ongoing spans end at today, not the viewport edge — panning shouldn't make
    // an open-ended span appear to keep growing past the actual current date.
    let x1 = m.ongoing ? dayToX(todayDay, vp) : dayToX(m.sort_key_end, vp);
    if (x1 < x0 + MIN_BAND_PX) x1 = x0 + MIN_BAND_PX;
    const endDay = m.ongoing ? Infinity : m.sort_key_end;
    let lane = laneEndDays.findIndex((end) => end <= m.sort_key);
    if (lane === -1) {
      lane = laneEndDays.length;
      laneEndDays.push(endDay);
    } else {
      laneEndDays[lane] = endDay;
    }
    bands.push({ mark: m, x0, x1, lane, fuzzy: isFuzzy(m), ongoing: m.ongoing });
  }

  // A render-width min (60px, applied by the chip components for label legibility)
  // can make a short span visually wider than its real date range, overlapping the
  // next chip in the same lane — e.g. two back-to-back terms sharing a boundary day.
  // Record each band's next-in-lane start so the renderer can cap visual width to it.
  const byLane = new Map<number, Band[]>();
  for (const b of bands) {
    const arr = byLane.get(b.lane);
    if (arr) arr.push(b);
    else byLane.set(b.lane, [b]);
  }
  for (const arr of byLane.values()) {
    arr.sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i < arr.length - 1; i++) arr[i].nextX0 = arr[i + 1].x0;
  }

  return { bands, laneCount: laneEndDays.length };
}
