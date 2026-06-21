import type { LocalGraph, GraphEdge, GraphNode } from "../bindings";

export const RING_GAP = 120;
const PAD = 70;

export interface PositionedNode {
  id: string;
  kind: string;
  title: string;
  depth: number;
  x: number;
  y: number;
  isFocus: boolean;
}

export interface GraphLayout {
  nodes: PositionedNode[];
  edges: GraphEdge[];
  minX: number;
  minY: number;
  width: number;
  height: number;
}

/** Concentric radial layout: focus at the origin, one ring per BFS depth,
 *  nodes spread evenly by angle within their ring. Deterministic. */
export function radialLayout(graph: LocalGraph): GraphLayout {
  const byDepth = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) {
    const arr = byDepth.get(n.depth) ?? [];
    arr.push(n);
    byDepth.set(n.depth, arr);
  }

  const nodes: PositionedNode[] = [];
  for (const [depth, group] of byDepth) {
    if (depth === 0) {
      for (const n of group) nodes.push({ ...n, x: 0, y: 0, isFocus: true });
      continue;
    }
    const r = depth * RING_GAP;
    const offset = depth * 0.4; // stagger rings so spokes don't align
    group.forEach((n, i) => {
      const ang = offset + (i / group.length) * Math.PI * 2;
      nodes.push({ ...n, x: Math.cos(ang) * r, y: Math.sin(ang) * r, isFocus: false });
    });
  }

  const xs = nodes.map((p) => p.x);
  const ys = nodes.map((p) => p.y);
  const minX = Math.min(0, ...xs) - PAD;
  const maxX = Math.max(0, ...xs) + PAD;
  const minY = Math.min(0, ...ys) - PAD;
  const maxY = Math.max(0, ...ys) + PAD;

  return { nodes, edges: graph.edges, minX, minY, width: maxX - minX, height: maxY - minY };
}
