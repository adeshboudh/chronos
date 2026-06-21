import { describe, it, expect } from "vitest";
import { screenToGraph, hitTestNode, neighborSet, fadeOpacity, kindMatches } from "./canvasMath";

describe("screenToGraph", () => {
  it("maps the canvas center to the pan origin at zoom 1", () => {
    expect(screenToGraph(400, 300, 800, 600, 1, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it("scales the offset by zoom", () => {
    expect(screenToGraph(450, 300, 800, 600, 2, { x: 0, y: 0 })).toEqual({ x: 25, y: 0 });
  });

  it("adds the pan offset", () => {
    expect(screenToGraph(400, 300, 800, 600, 1, { x: 50, y: -20 })).toEqual({ x: 50, y: -20 });
  });
});

describe("hitTestNode", () => {
  const nodes = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 100, y: 0 }];

  it("picks the nearest node within the hit radius", () => {
    expect(hitTestNode({ x: 2, y: 1 }, nodes)).toBe("a");
  });

  it("returns null when no node is within range", () => {
    expect(hitTestNode({ x: 50, y: 50 }, nodes)).toBeNull();
  });
});

describe("neighborSet", () => {
  const edges = [{ from: "a", to: "b" }, { from: "c", to: "a" }];

  it("includes the focus node and its direct neighbors", () => {
    expect(neighborSet("a", edges)).toEqual(new Set(["a", "b", "c"]));
  });

  it("is empty when there is no focus", () => {
    expect(neighborSet(null, edges)).toEqual(new Set());
  });
});

describe("fadeOpacity", () => {
  const neighbors = new Set(["a", "b"]);

  it("returns full opacity for the focus node and its neighbors", () => {
    expect(fadeOpacity("a", "a", neighbors)).toBe(1);
    expect(fadeOpacity("b", "a", neighbors)).toBe(1);
  });

  it("returns faded opacity for non-neighbors", () => {
    expect(fadeOpacity("z", "a", neighbors)).toBe(0.25);
  });

  it("returns full opacity for everyone when nothing is focused", () => {
    expect(fadeOpacity("z", null, neighbors)).toBe(1);
  });
});

describe("kindMatches", () => {
  it("matches everything when no filter is active", () => {
    expect(kindMatches("event", null)).toBe(true);
  });

  it("matches a kind present in the active set", () => {
    expect(kindMatches("event", new Set(["event", "document"]))).toBe(true);
  });

  it("does not match a kind absent from the active set", () => {
    expect(kindMatches("claim", new Set(["event", "document"]))).toBe(false);
  });
});
