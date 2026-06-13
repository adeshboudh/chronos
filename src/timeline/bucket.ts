import type { TimelineMark, Viewport, Bucket } from "./types";

/** Group point marks into fixed-pixel-width buckets (default ~24 px, SD-8.3). */
export function bucketize(points: TimelineMark[], vp: Viewport, bucketPx = 24): Bucket[] {
  const widthDays = bucketPx * vp.dpp;
  if (widthDays === 0) return [];
  const map = new Map<number, TimelineMark[]>();
  for (const m of points) {
    const index = Math.floor((m.sort_key - vp.centerDay) / widthDays);
    const arr = map.get(index);
    if (arr) arr.push(m);
    else map.set(index, [m]);
  }
  return [...map.entries()]
    .map(([index, marks]) => ({ index, marks: marks.slice().sort((a, b) => a.sort_key - b.sort_key) }))
    .sort((a, b) => a.index - b.index);
}
