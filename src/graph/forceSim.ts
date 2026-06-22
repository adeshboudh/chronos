import {
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCenter,
  forceCollide,
  type Simulation,
  type SimulationNodeDatum,
} from "d3-force";
import type { GraphNode, GraphEdge } from "../bindings";

export interface SimNode extends SimulationNodeDatum {
  id: string;
  kind: string;
  title: string;
}

interface SimLink {
  source: string | SimNode;
  target: string | SimNode;
  relation: string;
}

/** Node draw radius — kept in sync with GraphCanvas's NODE_R; collide force
 *  pads it so circles never visually overlap regardless of physics noise. */
export const COLLIDE_RADIUS = 13;

/** d3-force simulation over a graph. Runs continuously at a slow alpha-decay
 *  so the layout stays gently "alive" rather than settling once and going
 *  static (the Obsidian/Neo4j feel this view is built to match). Force
 *  stack/tuning borrowed from a known-good graph-topology implementation:
 *  charge.distanceMax bounds repulsion range so far-apart nodes don't pull
 *  on each other (perf + stability at vault scale); collide keeps circles
 *  from overlapping with extra padding for visible breathing room between
 *  nodes; velocityDecay (friction) and alphaDecay (cooling rate) are the
 *  two knobs that control overall "settle" feel. */
export function createSimulation(nodes: GraphNode[], edges: GraphEdge[]): Simulation<SimNode, SimLink> {
  const simNodes: SimNode[] = nodes.map((n) => ({ id: n.id, kind: n.kind, title: n.title }));
  const simLinks: SimLink[] = edges.map((e) => ({ source: e.from, target: e.to, relation: e.relation }));

  return forceSimulation(simNodes)
    .force("charge", forceManyBody().strength(-110).distanceMax(380))
    .force(
      "link",
      forceLink<SimNode, SimLink>(simLinks)
        .id((d) => d.id)
        .distance(110)
        .strength(0.32),
    )
    .force("center", forceCenter(0, 0))
    .force("collide", forceCollide<SimNode>(COLLIDE_RADIUS))
    .alphaDecay(0.02)
    .velocityDecay(0.42)
    .alphaMin(0.001);
}
