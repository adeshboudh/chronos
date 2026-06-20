import { describe, it, expect } from "vitest";
import { bucketize } from "./bucket";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false, entities: [], color: null });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };
// bucketPx 24 * dpp 10 = 240 days per bucket; origin at centerDay (0).

describe("bucketize", () => {
  it("groups points that fall within one bucket width together", () => {
    const buckets = bucketize([pt("a", 0), pt("b", 50), pt("c", 100), pt("d", 239)], vp);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].index).toBe(0);
    expect(buckets[0].marks).toHaveLength(4);
  });
  it("separates points across bucket boundaries and returns buckets sorted by index", () => {
    const buckets = bucketize([pt("late", 300), pt("early", 0)], vp);
    expect(buckets.map((b) => b.index)).toEqual([0, 1]); // 300/240 → index 1
  });
  it("returns empty for zero-width buckets", () => {
    expect(bucketize([pt("a", 0)], { ...vp, dpp: 0 })).toEqual([]);
  });
});
