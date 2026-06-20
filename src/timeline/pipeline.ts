import type { TimelineMark, Viewport, RenderPlan } from "./types";
import { isSpan } from "./classify";
import { bucketize } from "./bucket";
import { cluster } from "./cluster";
import { lanePack } from "./lanePack";

/** marks + viewport → everything the canvas needs to draw one frame (SD-8.3 data flow). */
export function buildRenderPlan(marks: TimelineMark[], vp: Viewport): RenderPlan {
  const spans = marks.filter(isSpan);
  const points = marks.filter((m) => !isSpan(m));
  const todayDay = Math.floor(Date.now() / 86400000);
  const { bands, laneCount } = lanePack(spans, vp, todayDay);
  const { points: pts, clusters } = cluster(bucketize(points, vp), vp);
  // bucketize returns buckets in index order and cluster preserves it, so pts are x-sorted.
  return { bands, points: pts, clusters, laneCount };
}
