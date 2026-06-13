import type { PointMark } from "./types";

/**
 * Nearest point to pixel `x` within `tolPx`, or null. `points` must be ascending by x
 * (buildRenderPlan guarantees this). Binary search + a 3-neighbor check around the
 * insertion point keeps this O(log n) for the dense-mark case (SD-8.3).
 */
export function hitTestPoint(points: PointMark[], x: number, tolPx = 6): PointMark | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  let ins = points.length; // first index with x >= target
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < x) {
      lo = mid + 1;
    } else {
      ins = mid;
      hi = mid - 1;
    }
  }
  let hit: PointMark | null = null;
  let best = tolPx;
  for (const i of [ins - 1, ins, ins + 1]) {
    if (i < 0 || i >= points.length) continue;
    const d = Math.abs(points[i].x - x);
    if (d <= best) {
      best = d;
      hit = points[i];
    }
  }
  return hit;
}
