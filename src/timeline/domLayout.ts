import type { TimelineMark } from "../api/client";
import type { Viewport } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";
import { bucketize } from "./bucket";
import { cluster } from "./cluster";
import { lanePack } from "./lanePack";

export interface ChipData {
  id: string;
  kind: string;
  title: string;
  x: number;    // anchor x (left edge for spans, center for points)
  x1: number;   // right edge (== x for points)
  nextX0?: number; // px start of next chip sharing this lane — caps render width
  lane: number;
  fuzzy: boolean;
  ongoing: boolean;
  isSpan: boolean;
  isAbove: boolean; // point marks render above axis; span marks render below
  color?: string | null;
}

export interface EraBandData {
  id: string;
  kind: string;
  title: string;
  x0: number;
  x1: number;
  lane: number;
  fuzzy: boolean;
  color?: string | null;
}

export interface ClaimMarkData {
  id: string;
  x: number;
  fuzzy: boolean;
  lane: number;
}

export interface ClusterData {
  x: number;
  count: number;
  centerDay: number;
  startDay: number;
  endDay: number;
}

export interface DomLayout {
  chips: ChipData[];
  eraBands: EraBandData[];
  claimMarks: ClaimMarkData[];
  clusters: ClusterData[];
}

const CLUSTER_THRESHOLD = 3;

export function buildDomLayout(marks: TimelineMark[], vp: Viewport, todayDay: number): DomLayout {
  const eventDocs = marks.filter((m) => m.kind === "event" || m.kind === "document");
  const concepts = marks.filter((m) => m.kind === "concept");
  const claims = marks.filter((m) => m.kind === "claim");
  const entities = marks.filter((m) => m.kind === "entity");

  // Point vs span
  const spanMarks = eventDocs.filter((m) => m.ongoing || m.sort_key_end > m.sort_key);
  const pointMarks = eventDocs.filter((m) => !m.ongoing && m.sort_key_end <= m.sort_key);

  // Cluster point marks
  const buckets = bucketize(pointMarks, vp);
  const { points, clusters: clusterPills } = cluster(buckets, vp, 24, CLUSTER_THRESHOLD);

  // Lane-pack span marks
  const { bands } = lanePack(spanMarks, vp, todayDay);

  // Build chips
  const chips: ChipData[] = [
    ...points.map((p) => ({
      id: p.mark.id,
      kind: p.mark.kind,
      title: p.mark.title,
      x: p.x,
      x1: p.x,
      lane: 0,
      fuzzy: p.fuzzy,
      ongoing: false,
      isSpan: false,
      isAbove: p.mark.kind === "document", // docs hang above; events go below
      color: p.mark.color,
    })),
    ...bands.map((b) => ({
      id: b.mark.id,
      kind: b.mark.kind,
      title: b.mark.title,
      x: b.x0,
      x1: b.x1,
      nextX0: b.nextX0,
      lane: b.lane,
      fuzzy: b.fuzzy,
      ongoing: b.ongoing,
      isSpan: true,
      isAbove: b.mark.kind === "document", // doc spans above; event spans below
      color: b.mark.color,
    })),
  ].sort((a, b) => a.x - b.x);

  // Era bands: concepts
  const conceptsSorted = [...concepts].sort((a, b) => a.sort_key - b.sort_key);
  const laneEndsEra: number[] = [];
  const eraBands: EraBandData[] = conceptsSorted.map((m) => {
    const x0 = dayToX(m.sort_key, vp);
    const x1 = m.ongoing ? dayToX(todayDay, vp) : dayToX(m.sort_key_end, vp);
    let lane = laneEndsEra.findIndex((end) => end <= x0 - 6);
    if (lane === -1) { lane = laneEndsEra.length; laneEndsEra.push(x1); }
    else { laneEndsEra[lane] = x1; }
    return { id: m.id, kind: m.kind, title: m.title, x0, x1, lane, fuzzy: isFuzzy(m), color: m.color };
  });

  // Entity ranges as era bands
  const entityBands: EraBandData[] = entities
    .filter((m) => m.sort_key_end > m.sort_key || m.ongoing)
    .sort((a, b) => a.sort_key - b.sort_key)
    .map((m) => {
      const x0 = dayToX(m.sort_key, vp);
      const x1 = m.ongoing ? dayToX(todayDay, vp) : dayToX(m.sort_key_end, vp);
      let lane = laneEndsEra.findIndex((end) => end <= x0 - 6);
      if (lane === -1) { lane = laneEndsEra.length; laneEndsEra.push(x1); }
      else { laneEndsEra[lane] = x1; }
      return { id: m.id, kind: m.kind, title: m.title, x0, x1, lane, fuzzy: isFuzzy(m), color: m.color };
    });

  // Claim marks — greedily lane-stack ones that fall close together on the x
  // axis so overlapping claims don't render exactly on top of each other
  // (which made the connection arrow look like it pointed at the wrong one).
  const CLAIM_GAP_PX = 16;
  const laneEndsClaim: number[] = [];
  const claimMarks: ClaimMarkData[] = [...claims]
    .sort((a, b) => a.sort_key - b.sort_key)
    .map((m) => {
      const x = dayToX(m.sort_key, vp);
      let lane = laneEndsClaim.findIndex((endX) => endX <= x - CLAIM_GAP_PX);
      if (lane === -1) { lane = laneEndsClaim.length; laneEndsClaim.push(x); }
      else { laneEndsClaim[lane] = x; }
      return { id: m.id, x, fuzzy: isFuzzy(m), lane };
    });

  return { chips, eraBands: [...eraBands, ...entityBands], claimMarks, clusters: clusterPills };
}
