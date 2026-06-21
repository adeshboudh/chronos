export interface Vec2 {
  x: number;
  y: number;
}

export interface HitTarget {
  id: string;
  x: number;
  y: number;
}

/** Graph-space units within which a click counts as hitting a node. */
const HIT_RADIUS = 10;

/** Inverse of the canvas draw transform: translate(width/2,height/2) →
 *  scale(zoom) → translate(-pan). Converts a canvas-local screen point
 *  (CSS px, origin at canvas top-left) into graph-space coordinates. */
export function screenToGraph(
  screenX: number,
  screenY: number,
  width: number,
  height: number,
  zoom: number,
  pan: Vec2,
): Vec2 {
  return {
    x: (screenX - width / 2) / zoom + pan.x,
    y: (screenY - height / 2) / zoom + pan.y,
  };
}

/** Nearest node to `point` within HIT_RADIUS graph-space units, or null. */
export function hitTestNode(point: Vec2, nodes: HitTarget[]): string | null {
  let bestId: string | null = null;
  let bestDist = HIT_RADIUS;
  for (const n of nodes) {
    const d = Math.hypot(n.x - point.x, n.y - point.y);
    if (d <= bestDist) {
      bestDist = d;
      bestId = n.id;
    }
  }
  return bestId;
}

/** The focus node plus every node directly connected to it. Empty set when
 *  there is no focus (nothing is highlighted/faded). */
export function neighborSet(
  focusId: string | null | undefined,
  edges: { from: string; to: string }[],
): Set<string> {
  const s = new Set<string>();
  if (!focusId) return s;
  s.add(focusId);
  for (const e of edges) {
    if (e.from === focusId) s.add(e.to);
    if (e.to === focusId) s.add(e.from);
  }
  return s;
}

/** Full opacity when nothing is focused, or when `id` is the focus/a direct
 *  neighbor; faded opacity otherwise. */
export function fadeOpacity(
  id: string,
  focusId: string | null | undefined,
  neighbors: Set<string>,
  full = 1,
  faded = 0.25,
): number {
  if (!focusId) return full;
  return neighbors.has(id) ? full : faded;
}

/** True when `kind` passes the active kind filter. `activeKinds` of `null`
 *  (or any falsy value) means no filter is active — everything matches. */
export function kindMatches(kind: string, activeKinds: ReadonlySet<string> | null): boolean {
  if (!activeKinds) return true;
  return activeKinds.has(kind);
}
