import type { TimelineMark, TimelineWindow } from "../api/client";

export type { TimelineMark, TimelineWindow };

/** Full viewport. The store persists only centerDay + dpp; the component adds width/height. */
export interface Viewport {
  centerDay: number; // days from epoch at screen center
  dpp: number;       // days per pixel (> 0)
  width: number;     // canvas CSS px
  height: number;    // canvas CSS px
}

export interface PointMark {
  mark: TimelineMark;
  x: number;     // px
  fuzzy: boolean;
}

export interface Band {
  mark: TimelineMark;
  x0: number;    // px (start)
  x1: number;    // px (end; clamped for ongoing)
  lane: number;  // 0-based
  fuzzy: boolean;
  ongoing: boolean;
  nextX0?: number; // px start of the next band sharing this lane, if any — caps render width
}

export interface ClusterPill {
  x: number;        // px center
  count: number;
  centerDay: number; // click-to-zoom target center
  startDay: number;  // bucket bounds
  endDay: number;
}

export interface Bucket {
  index: number;
  marks: TimelineMark[];
}

export interface RenderPlan {
  bands: Band[];
  points: PointMark[];
  clusters: ClusterPill[];
  laneCount: number;
}
