import { describe, it, expect } from "vitest";
import { lanePack } from "./lanePack";
import type { TimelineMark, Viewport } from "./types";

const span = (id: string, s: number, e: number, ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision: "year", circa: false, entities: [] });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("lanePack", () => {
  it("puts overlapping spans on separate lanes", () => {
    const { bands, laneCount } = lanePack([span("a", 0, 1000), span("b", 500, 1500)], vp);
    expect(laneCount).toBe(2);
    expect(bands.find((b) => b.mark.id === "a")!.lane).toBe(0);
    expect(bands.find((b) => b.mark.id === "b")!.lane).toBe(1);
  });
  it("reuses a lane for disjoint spans", () => {
    const { laneCount } = lanePack([span("a", 0, 1000), span("b", 2000, 3000)], vp);
    expect(laneCount).toBe(1);
  });
  it("clamps an ongoing span to the right edge", () => {
    const { bands } = lanePack([span("war", 0, 0, true)], vp);
    expect(bands[0].ongoing).toBe(true);
    expect(bands[0].x1).toBe(vp.width + 20);
  });
  it("gives zero-width spans a minimum visual width", () => {
    const { bands } = lanePack([span("blip", 100, 100)], vp);
    const b = bands[0];
    expect(b.x1 - b.x0).toBeGreaterThanOrEqual(4);
  });
});
