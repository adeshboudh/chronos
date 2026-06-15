import { describe, it, expect } from "vitest";
import { dayToX, xToDay, viewportWindow, clampDpp, zoomAt, panBy, quantizeWindow, clampFuture, maxVisibleDay } from "./viewport";
import type { Viewport } from "./types";

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("projection", () => {
  it("maps day to x around the screen center", () => {
    expect(dayToX(0, vp)).toBe(500);
    expect(dayToX(100, vp)).toBe(510);
  });
  it("inverts x back to day", () => {
    expect(xToDay(500, vp)).toBe(0);
    expect(xToDay(510, vp)).toBe(100);
  });
  it("derives the visible day window from the edges", () => {
    const w = viewportWindow(vp);
    expect(w.start).toBe(-5000); // xToDay(0) = (0-500)*10
    expect(w.end).toBe(5000);    // xToDay(1000) = (1000-500)*10
  });
});

describe("clampDpp", () => {
  it("clamps to the coarsest and finest zoom (px/yr scale, width-independent)", () => {
    expect(clampDpp(10, 1000)).toBe(10);                  // in range
    expect(clampDpp(1e6, 1000)).toBeCloseTo(1043.571, 2); // coarsest = 365.25/0.35 px/yr
    expect(clampDpp(1e-9, 1000)).toBeCloseTo(0.86964, 4); // finest = 365.25/420 px/yr
  });
  it("clamp is width-independent (design clamps scale, not days-visible)", () => {
    expect(clampDpp(1e6, 100)).toBeCloseTo(clampDpp(1e6, 5000), 6);
  });
});

describe("zoomAt", () => {
  it("keeps the day under the anchor pixel fixed", () => {
    const z = zoomAt(vp, 0.5, 1000); // zoom in around the right edge
    expect(z.dpp).toBe(5);
    expect(dayToX(xToDay(1000, vp), z)).toBeCloseTo(1000, 6);
  });
  it("keeps center fixed when anchored at center", () => {
    const z = zoomAt(vp, 0.5, 500);
    expect(z.centerDay).toBe(0);
    expect(z.dpp).toBe(5);
  });
});

describe("clampFuture", () => {
  it("pulls center back so the right edge never passes the future cap", () => {
    const future: Viewport = { centerDay: maxVisibleDay() + 1_000_000, dpp: 10, width: 1000, height: 400 };
    const clamped = clampFuture(future);
    const rightEdgeDay = xToDay(future.width, clamped);
    expect(rightEdgeDay).toBeCloseTo(maxVisibleDay(), 0);
  });
  it("leaves a past-facing viewport untouched", () => {
    const past: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };
    expect(clampFuture(past).centerDay).toBe(0);
  });
});

describe("panBy", () => {
  it("shifts center opposite to the drag direction", () => {
    expect(panBy(vp, 50).centerDay).toBe(-500); // drag content right → view moves earlier
  });
});

describe("quantizeWindow", () => {
  const base: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };
  it("snaps to a power-of-two grid wider than the viewport (with margin)", () => {
    // visibleDays = 10000 → step = 2^14 = 16384; lo=-15000, hi=15000
    expect(quantizeWindow(base)).toEqual({ start: -16384, end: 16384 });
  });
  it("returns the same window for a small pan within one grid step (cache hit)", () => {
    const panned: Viewport = { ...base, centerDay: 100 };
    expect(quantizeWindow(panned)).toEqual(quantizeWindow(base));
  });
  it("returns a different window when the zoom band changes", () => {
    const zoomed: Viewport = { ...base, dpp: 40 }; // visibleDays=40000 → step=2^16
    expect(quantizeWindow(zoomed)).not.toEqual(quantizeWindow(base));
  });
});
