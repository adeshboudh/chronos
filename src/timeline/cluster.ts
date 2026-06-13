import type { Bucket, Viewport, PointMark, ClusterPill } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";

export interface ClusterResult {
  points: PointMark[];
  clusters: ClusterPill[];
}

/** Buckets holding more than `threshold` marks collapse to a counted pill (SD-8.3). */
export function cluster(buckets: Bucket[], vp: Viewport, bucketPx = 24, threshold = 3): ClusterResult {
  const widthDays = bucketPx * vp.dpp;
  if (widthDays === 0) return { points: [], clusters: [] };
  const points: PointMark[] = [];
  const clusters: ClusterPill[] = [];
  for (const b of buckets) {
    if (b.marks.length > threshold) {
      const startDay = vp.centerDay + b.index * widthDays;
      const endDay = startDay + widthDays;
      const centerDay = startDay + widthDays / 2;
      clusters.push({ x: dayToX(centerDay, vp), count: b.marks.length, centerDay, startDay, endDay });
    } else {
      for (const m of b.marks) {
        points.push({ mark: m, x: dayToX(m.sort_key, vp), fuzzy: isFuzzy(m) });
      }
    }
  }
  return { points, clusters };
}
