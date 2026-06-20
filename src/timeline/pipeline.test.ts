import { describe, it, expect } from "vitest";
import { buildRenderPlan } from "./pipeline";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false, entities: [], color: null });
const span = (id: string, s: number, e: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing: false, precision: "year", circa: false, entities: [], color: null });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("buildRenderPlan", () => {
  it("routes spans to bands and points to clusters/points", () => {
    const marks = [
      span("range", 0, 2000),
      pt("p1", 0), pt("p2", 5), pt("p3", 10), pt("p4", 15), // 4 in one bucket → pill
      pt("lonely", 5000),
    ];
    const plan = buildRenderPlan(marks, vp);
    expect(plan.bands).toHaveLength(1);
    expect(plan.bands[0].mark.id).toBe("range");
    expect(plan.clusters).toHaveLength(1);
    expect(plan.clusters[0].count).toBe(4);
    expect(plan.points.map((p) => p.mark.id)).toEqual(["lonely"]);
  });
  it("emits points sorted ascending by x (precondition for hit-testing)", () => {
    const plan = buildRenderPlan([pt("b", 100), pt("a", -100), pt("c", 300)], vp);
    const xs = plan.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((m, n) => m - n));
  });
  it("emits points x-sorted even when input order is reversed", () => {
    // Two marks in the same bucket (days 10 and 50 both in bucket index 0 with widthDays=240)
    // Input order is reverse of sort_key order
    const plan = buildRenderPlan([pt("late", 50), pt("early", 10)], vp);
    const xs = plan.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((m, n) => m - n));
  });
});
