import { describe, it, expect, vi } from "vitest";
import { drawScene, type SceneInput } from "./scene";

function fakeCtx() {
  return {
    canvas: { width: 1000, height: 400 },
    clearRect: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(),
    arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    fillText: vi.fn(), roundRect: vi.fn(), save: vi.fn(), restore: vi.fn(), clip: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    rect: vi.fn(), setLineDash: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
    set fillStyle(_v: unknown) {}, set strokeStyle(_v: unknown) {}, set lineWidth(_v: unknown) {},
    set font(_v: unknown) {}, set textAlign(_v: unknown) {}, set textBaseline(_v: unknown) {},
    set globalAlpha(_v: unknown) {},
  } as unknown as CanvasRenderingContext2D;
}

const colors = {
  grid: "#000", gridStrong: "#000", axis: "#000", ink: "#000", ink2: "#000", ink3: "#000",
  surface: "#fff", line: "#ccc", accent: "#00f", kind: { event: "#0a0" }, kindBg: { event: "#efe" },
};

function baseInput(over: Partial<SceneInput>): SceneInput {
  return {
    ctx: fakeCtx(), width: 1000, height: 400, axisY: 160, eraStripH: 80,
    offset: 0, scrollY: 0, scrollYEra: 0, laneOverride: {}, drag: null, stream: true,
    ticks: [],
    layout: {
      chips: [{ id: "p", kind: "event", title: "P", x: 300, x1: 300, lane: 0, isAbove: false, isSpan: false, fuzzy: false } as never],
      eraBands: [], claimMarks: [], clusters: [],
    } as never,
    lifespans: [], colors: colors as never, selectedId: null,
    dim: () => 1, edges: [], nodePos: {}, edgeDash: {},
    connect: null,
    ...over,
  };
}

describe("drawScene connect handle", () => {
  it("emits a handle hit for the selected chip", () => {
    const hits = drawScene(baseInput({ selectedId: "p" }));
    expect(hits.some((h) => h.id === "p" && h.handle === true)).toBe(true);
  });

  it("emits no handle hit when nothing is selected", () => {
    const hits = drawScene(baseInput({ selectedId: null }));
    expect(hits.some((h) => (h as { handle?: boolean }).handle === true)).toBe(false);
  });
});
