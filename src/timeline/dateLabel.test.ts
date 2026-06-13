import { describe, it, expect } from "vitest";
import { dateLabel } from "./dateLabel";

describe("dateLabel", () => {
  it("formats day precision", () => {
    expect(dateLabel(-8175, "day", false)).toBe("15 Aug 1947");
  });
  it("formats month precision", () => {
    expect(dateLabel(-8189, "month", false)).toBe("Aug 1947"); // 1947-08-01
  });
  it("formats year precision", () => {
    expect(dateLabel(10957, "year", false)).toBe("2000"); // 2000-01-01
  });
  it("formats decade and century as Ns", () => {
    expect(dateLabel(-10958, "decade", false)).toBe("1940s"); // 1940-01-01
    expect(dateLabel(-25567, "century", false)).toBe("1900s"); // 1900-01-01
  });
  it("prefixes circa", () => {
    expect(dateLabel(-2922, "year", true)).toBe("c. 1962"); // 1962-01-01
  });
  it("renders BCE astronomical years as N BC", () => {
    expect(dateLabel(-1668793, "year", false)).toBe("2600 BC"); // astronomical -2599
  });
  it("falls back to year when precision is null", () => {
    expect(dateLabel(10957, null, false)).toBe("2000");
  });
});
