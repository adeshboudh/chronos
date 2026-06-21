import { describe, it, expect } from "vitest";
import { createSimulation, COLLIDE_RADIUS } from "./forceSim";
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

  it("keeps nodes apart by at least the collide radius after settling", () => {
    const sim = createSimulation(nodes, edges);
    sim.stop();
    for (let i = 0; i < 300; i++) sim.tick();
    const out = sim.nodes();
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const d = Math.hypot((out[i].x ?? 0) - (out[j].x ?? 0), (out[i].y ?? 0) - (out[j].y ?? 0));
        expect(d).toBeGreaterThanOrEqual(COLLIDE_RADIUS * 2 - 1); // small float slack
      }
    }
  });

  it("respects a pinned node's fx/fy across ticks", () => {
    const sim = createSimulation(nodes, edges);
    sim.stop();
    const pinned = sim.nodes().find((n) => n.id === "a")!;
    pinned.fx = 500;
    pinned.fy = -500;
    for (let i = 0; i < 50; i++) sim.tick();
    expect(pinned.x).toBe(500);
    expect(pinned.y).toBe(-500);
  });
});
