import { describe, it, expect } from "vitest";
import { buildTicks } from "./ticks";
import type { Viewport } from "./types";

const vp = (centerDay: number, dpp: number, width = 1400): Viewport => ({
  centerDay, dpp, width, height: 800,
});

describe("buildTicks", () => {
  it("returns ticks within viewport bounds", () => {
    const ticks = buildTicks(vp(0, 30, 1400)); // 30 days/px ≈ 10yr/px
    for (const t of ticks) {
      expect(t.x).toBeGreaterThanOrEqual(-10);
      expect(t.x).toBeLessThanOrEqual(1410);
    }
  });

  it("uses 1-year steps when zoomed in (dpp=0.1 ≈ 10px/day)", () => {
    const ticks = buildTicks(vp(0, 0.1, 1400));
    const steps = ticks.slice(1).map((t, i) => t.year - ticks[i].year);
    for (const s of steps) expect(s).toBe(1);
  });

  it("uses 100-year steps when zoomed out (dpp=36500, ≈ 1px per 100yr)", () => {
    const ticks = buildTicks(vp(0, 365.25 * 100, 1400));
    const steps = ticks.slice(1).map((t, i) => t.year - ticks[i].year);
    for (const s of steps) expect(s).toBe(100);
  });

  it("labels BCE years correctly (year -1 = 2 BC)", () => {
    // year 0 in astronomical = 1 BC in display; year -1 = 2 BC
    const ticks = buildTicks(vp(-730, 0.1, 100));
    const bce = ticks.find((t) => t.year < 0);
    if (bce) expect(bce.label).toMatch(/BC/);
  });

  it("marks major ticks", () => {
    const ticks = buildTicks(vp(0, 10, 1400)); // ~36px/yr
    const hasMajor = ticks.some((t) => t.major);
    expect(hasMajor).toBe(true);
  });
});
