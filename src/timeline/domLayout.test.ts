import { describe, it, expect } from "vitest";
import { buildDomLayout } from "./domLayout";
import type { TimelineMark } from "../api/client";
import type { Viewport } from "./types";

const vp: Viewport = { centerDay: 0, dpp: 1, width: 1000, height: 800 };
const todayDay = 100000;

function mark(overrides: Partial<TimelineMark> & { id: string; kind: string; sort_key: number }): TimelineMark {
  return {
    title: "Test",
    sort_key_end: overrides.sort_key,
    ongoing: false,
    precision: "day",
    circa: false,
    entities: [],
    color: null,
    ...overrides,
  };
}

describe("buildDomLayout", () => {
  it("separates events into chips and concepts into eraBands", () => {
    const marks: TimelineMark[] = [
      mark({ id: "e1", kind: "event", sort_key: 0 }),
      mark({ id: "c1", kind: "concept", sort_key: -365, sort_key_end: 365 }),
    ];
    const layout = buildDomLayout(marks, vp, todayDay);
    expect(layout.chips.some((c) => c.id === "e1")).toBe(true);
    expect(layout.eraBands.some((b) => b.id === "c1")).toBe(true);
  });

  it("puts claims into claimMarks", () => {
    const marks: TimelineMark[] = [
      mark({ id: "cl1", kind: "claim", sort_key: 0 }),
    ];
    const layout = buildDomLayout(marks, vp, todayDay);
    expect(layout.claimMarks.some((m) => m.id === "cl1")).toBe(true);
  });

  it("produces clusters when CLUSTER_THRESHOLD exceeded", () => {
    const marks: TimelineMark[] = Array.from({ length: 10 }, (_, i) =>
      mark({ id: `e${i}`, kind: "event", sort_key: i })
    );
    // Very zoomed out: dpp=365 means 365 days/px → events close together
    const wideVp: Viewport = { ...vp, dpp: 365 };
    const layout = buildDomLayout(marks, wideVp, todayDay);
    expect(layout.clusters.length).toBeGreaterThan(0);
  });

  it("chips are x-sorted", () => {
    const marks: TimelineMark[] = [
      mark({ id: "e2", kind: "event", sort_key: 100 }),
      mark({ id: "e1", kind: "event", sort_key: -100 }),
    ];
    const layout = buildDomLayout(marks, vp, todayDay);
    const xs = layout.chips.map((c) => c.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
  });
});
