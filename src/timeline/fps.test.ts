import { describe, it, expect, vi } from "vitest";
import { makeFpsMeter } from "./fps";

describe("makeFpsMeter", () => {
  it("computes fps once a one-second window elapses", () => {
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(0);
    const m = makeFpsMeter();
    for (let i = 0; i < 60; i++) {
      now.mockReturnValue(i * 10); // 60 frames across 600 ms → no report yet
      m.tick();
    }
    expect(m.value).toBe(0);
    now.mockReturnValue(1000); // cross 1s boundary on the next tick
    m.tick();
    expect(m.value).toBeCloseTo(60, 0); // 60 frames in ~1000ms = 60 fps
    now.mockRestore();
  });
});
