import { describe, it, expect, vi } from "vitest";
import { draw } from "./render";
import type { RenderPlan, Viewport } from "./types";

function fakeCtx() {
  return {
    canvas: { width: 1000, height: 400 },
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn(),
    roundRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    set fillStyle(_v: unknown) {},
    set strokeStyle(_v: unknown) {},
    set lineWidth(_v: unknown) {},
    set font(_v: unknown) {},
    set textAlign(_v: unknown) {},
    set textBaseline(_v: unknown) {},
    set globalAlpha(_v: unknown) {},
  } as unknown as CanvasRenderingContext2D;
}

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("draw", () => {
  it("clears once and renders every band, point and cluster", () => {
    const ctx = fakeCtx();
    const plan: RenderPlan = {
      bands: [{ mark: { id: "r", kind: "event", title: "r", sort_key: 0, sort_key_end: 0, ongoing: false, precision: "day", circa: false } as never, x0: 10, x1: 200, lane: 0, fuzzy: false, ongoing: false }],
      points: [{ mark: { id: "p", kind: "event", title: "p", sort_key: 0, sort_key_end: 0, ongoing: false, precision: "day", circa: false } as never, x: 300, fuzzy: false }],
      clusters: [{ x: 500, count: 7, centerDay: 0, startDay: 0, endDay: 240 }],
      laneCount: 1,
    };
    draw(ctx, plan, vp, null);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect((ctx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1); // ≥1 band
    expect((ctx.arc as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);      // ≥1 point
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);  // cluster count
  });
});
