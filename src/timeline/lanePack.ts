import type { TimelineMark, Viewport, Band } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";

const MIN_BAND_PX = 4; // zero-width spans still claim a visible slot
const LANE_GAP_PX = 2;  // horizontal breathing room between bands in a lane

/** Greedy interval scheduling: each span takes the first lane it fits, else a new one. */
export function lanePack(spans: TimelineMark[], vp: Viewport): { bands: Band[]; laneCount: number } {
  const sorted = [...spans].sort((a, b) => a.sort_key - b.sort_key);
  const laneEnds: number[] = []; // lane index → last band's x1
  const bands: Band[] = [];
  for (const m of sorted) {
    const x0 = dayToX(m.sort_key, vp);
    let x1 = m.ongoing ? vp.width + 20 : dayToX(m.sort_key_end, vp);
    if (x1 < x0 + MIN_BAND_PX) x1 = x0 + MIN_BAND_PX;
    let lane = laneEnds.findIndex((end) => end <= x0 - LANE_GAP_PX);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(x1);
    } else {
      laneEnds[lane] = x1;
    }
    bands.push({ mark: m, x0, x1, lane, fuzzy: isFuzzy(m), ongoing: m.ongoing });
  }
  return { bands, laneCount: laneEnds.length };
}
