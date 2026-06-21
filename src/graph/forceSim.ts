import {
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCenter,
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

/** d3-force simulation over a graph. Runs continuously at a slow alpha-decay
 *  so the layout stays gently "alive" rather than settling once and going
 *  static (the Obsidian/Neo4j feel this view is built to match). */
export function createSimulation(nodes: GraphNode[], edges: GraphEdge[]): Simulation<SimNode, SimLink> {
  const simNodes: SimNode[] = nodes.map((n) => ({ id: n.id, kind: n.kind, title: n.title }));
  const simLinks: SimLink[] = edges.map((e) => ({ source: e.from, target: e.to, relation: e.relation }));

  return forceSimulation(simNodes)
    .force("charge", forceManyBody().strength(-120))
    .force(
      "link",
      forceLink<SimNode, SimLink>(simLinks)
        .id((d) => d.id)
        .distance(80),
    )
    .force("center", forceCenter(0, 0))
    .alphaDecay(0.01)
    .alphaMin(0.001);
}
