import { describe, it, expect } from "vitest";
import { createSimulation } from "./forceSim";
import type { GraphNode, GraphEdge } from "../bindings";

const nodes: GraphNode[] = [
  { id: "a", kind: "event", title: "A", depth: 0 },
  { id: "b", kind: "event", title: "B", depth: 0 },
  { id: "c", kind: "event", title: "C", depth: 0 },
];
const edges: GraphEdge[] = [
  { from: "a", to: "b", relation: "causes", role: null, confidence: null, note: null },
  { from: "b", to: "c", relation: "causes", role: null, confidence: null, note: null },
];

describe("createSimulation", () => {
  it("produces finite, non-overlapping positions after settling", () => {
    const sim = createSimulation(nodes, edges);
    // d3 auto-starts its own timer loop on creation; stop it and tick
    // manually so the test is deterministic and doesn't depend on rAF.
    sim.stop();
    for (let i = 0; i < 300; i++) sim.tick();

    const out = sim.nodes();
    expect(out).toHaveLength(3);
    for (const n of out) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
    const [a, b] = out;
    expect(Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0))).toBeGreaterThan(0);
  });

  it("preserves node identity (id/kind/title) from the input", () => {
    const sim = createSimulation(nodes, edges);
    sim.stop();
    const byId = new Map(sim.nodes().map((n) => [n.id, n]));
    expect(byId.get("a")?.kind).toBe("event");
    expect(byId.get("a")?.title).toBe("A");
  });
});
