import { describe, it, expect } from "vitest";
import { lanePack } from "./lanePack";
import { dayToX } from "./viewport";
import type { TimelineMark, Viewport } from "./types";

const span = (id: string, s: number, e: number, ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision: "year", circa: false, entities: [], color: null });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };
const todayDay = 5000;

describe("lanePack", () => {
  it("puts overlapping spans on separate lanes", () => {
    const { bands, laneCount } = lanePack([span("a", 0, 1000), span("b", 500, 1500)], vp, todayDay);
    expect(laneCount).toBe(2);
    expect(bands.find((b) => b.mark.id === "a")!.lane).toBe(0);
    expect(bands.find((b) => b.mark.id === "b")!.lane).toBe(1);
  });
  it("reuses a lane for disjoint spans", () => {
    const { laneCount } = lanePack([span("a", 0, 1000), span("b", 2000, 3000)], vp, todayDay);
    expect(laneCount).toBe(1);
  });
  it("clamps an ongoing span to today's date, not the viewport edge", () => {
    const { bands } = lanePack([span("war", 0, 0, true)], vp, todayDay);
    expect(bands[0].ongoing).toBe(true);
    expect(bands[0].x1).toBe(dayToX(todayDay, vp));
  });
  it("gives zero-width spans a minimum visual width", () => {
    const { bands } = lanePack([span("blip", 100, 100)], vp, todayDay);
    const b = bands[0];
    expect(b.x1 - b.x0).toBeGreaterThanOrEqual(4);
  });
  it("keeps back-to-back spans sharing a boundary day on one lane", () => {
    // term2 ends the exact day term3 starts — touching, not overlapping.
    const { laneCount, bands } = lanePack(
      [span("term1", 0, 1000), span("term2", 1000, 2000), span("term3", 2000, 2000, true)],
      vp,
      todayDay,
    );
    expect(laneCount).toBe(1);
    expect(bands.every((b) => b.lane === 0)).toBe(true);
  });
});
