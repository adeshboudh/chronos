import { describe, it, expect } from "vitest";
import { dayToX, xToDay, viewportWindow, clampDpp, zoomAt, panBy } from "./viewport";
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
  it("clamps to the coarsest and finest zoom for the given width", () => {
    expect(clampDpp(10, 1000)).toBe(10);              // in range
    expect(clampDpp(1e6, 1000)).toBeCloseTo(146.1, 3); // coarsest = 146100/1000
    expect(clampDpp(1e-9, 1000)).toBeCloseTo(0.003, 6); // finest = 3/1000
  });
  it("returns dpp unchanged when width is zero", () => {
    expect(clampDpp(10, 0)).toBe(10);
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

describe("panBy", () => {
  it("shifts center opposite to the drag direction", () => {
    expect(panBy(vp, 50).centerDay).toBe(-500); // drag content right → view moves earlier
  });
});
