import { describe, it, expect } from "vitest";
import { hitTestPoint } from "./hitTest";
import type { PointMark, TimelineMark } from "./types";

const mk = (id: string, x: number): PointMark => ({
  mark: { id, kind: "event", title: id, sort_key: 0, sort_key_end: 0, ongoing: false, precision: "day", circa: false } as TimelineMark,
  x,
  fuzzy: false,
});

const pts = [mk("a", 100), mk("b", 200), mk("c", 350)]; // x-sorted

describe("hitTestPoint", () => {
  it("returns the nearest point within tolerance", () => {
    expect(hitTestPoint(pts, 203)!.mark.id).toBe("b");
  });
  it("returns null when nothing is within tolerance", () => {
    expect(hitTestPoint(pts, 270)).toBeNull();
  });
  it("handles the empty list", () => {
    expect(hitTestPoint([], 100)).toBeNull();
  });
  it("hits the first and last entries", () => {
    expect(hitTestPoint(pts, 101)!.mark.id).toBe("a");
    expect(hitTestPoint(pts, 349)!.mark.id).toBe("c");
  });
});
