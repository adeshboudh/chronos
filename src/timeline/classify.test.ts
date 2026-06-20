import { describe, it, expect } from "vitest";
import { isSpan, isFuzzy } from "./classify";
import type { TimelineMark } from "./types";

const pt = (id: string, day: number, precision = "day", circa = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision, circa, entities: [], color: null });
const span = (id: string, s: number, e: number, precision = "year", ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision, circa: false, entities: [], color: null });

describe("classify", () => {
  it("treats equal sort keys as a point, wider keys as a span", () => {
    expect(isSpan(pt("a", 100))).toBe(false);
    expect(isSpan(span("b", 0, 365))).toBe(true);
  });
  it("treats ongoing ranges as spans regardless of keys", () => {
    expect(isSpan(span("c", 100, 100, "year", true))).toBe(true);
  });
  it("flags circa and non-day precision as fuzzy", () => {
    expect(isFuzzy(pt("a", 0, "day", false))).toBe(false);
    expect(isFuzzy(pt("b", 0, "day", true))).toBe(true);   // circa
    expect(isFuzzy(pt("c", 0, "decade", false))).toBe(true);
    expect(isFuzzy(pt("d", 0, "century", false))).toBe(true);
    const nullPrec: TimelineMark = { id: "e", kind: "event", title: "e", sort_key: 0, sort_key_end: 0, ongoing: false, precision: null, circa: false, entities: [], color: null };
    expect(isFuzzy(nullPrec)).toBe(false); // null precision → not fuzzy
  });
});
