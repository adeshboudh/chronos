import { describe, it, expect } from "vitest";
import { radialLayout, RING_GAP } from "./layout";
import type { LocalGraph } from "../bindings";

const g: LocalGraph = {
  focus: "a",
  truncated: false,
  nodes: [
    { id: "a", kind: "entity", title: "A", depth: 0 },
    { id: "b", kind: "event", title: "B", depth: 1 },
    { id: "c", kind: "event", title: "C", depth: 1 },
    { id: "d", kind: "concept", title: "D", depth: 2 },
  ],
  edges: [
    { from: "b", to: "a", relation: "involves", role: null, confidence: null, note: null },
  ],
};

describe("radialLayout", () => {
  it("places the focus node at the origin", () => {
    const l = radialLayout(g);
    const focus = l.nodes.find((n) => n.id === "a")!;
    expect(focus.x).toBe(0);
    expect(focus.y).toBe(0);
    expect(focus.isFocus).toBe(true);
  });

  it("puts deeper nodes on larger-radius rings", () => {
    const l = radialLayout(g);
    const r = (id: string) => {
      const n = l.nodes.find((x) => x.id === id)!;
      return Math.hypot(n.x, n.y);
    };
    expect(r("b")).toBeCloseTo(RING_GAP);
    expect(r("d")).toBeCloseTo(2 * RING_GAP);
  });

  it("is deterministic", () => {
    expect(radialLayout(g)).toEqual(radialLayout(g));
  });

  it("carries edges through unchanged", () => {
    expect(radialLayout(g).edges).toEqual(g.edges);
  });
});
