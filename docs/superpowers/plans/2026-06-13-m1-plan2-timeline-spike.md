# M1 Plan 2 — Timeline Frontend Spike (canvas track + DOM overlay + pure pipeline + 60 fps gate)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the M1 timeline view — a Canvas 2D track with a DOM label/hit overlay, driven by a pure, vitest-covered `src/timeline/` pipeline (viewport math → bucket → cluster → lane-pack → label), and run the SD-8.3 spike gate (sustained pan ≥ 60 fps; window query < 30 ms; bucket+cluster+pack < 16 ms) against the 5k synthetic vault Plan 1 produces.

**Architecture:** All view computation lives in the frontend (SD-2.1). A set of pure functions in `src/timeline/` turn flat `TimelineMark[]` + a `Viewport` (center day + days-per-pixel) into a `RenderPlan`; `render.ts` paints it to a `<canvas>`; `Timeline.tsx` owns the rAF loop, pointer interaction, the DOM overlay, and the `query_timeline(raw)` fetch (window quantized so small pans hit the TanStack cache). The backend is untouched — Plan 1 already shipped `query_timeline` with the `mode` escape hatch. If the gate fails, a later plan moves clustering to Rust behind `mode="clustered"` without changing the API.

**Tech Stack:** React 18 + TypeScript, Canvas 2D, TanStack Query v5, Zustand, Vitest. No new dependencies.

---

## M1 Roadmap (context — this plan is Plan 2 of 3)

1. **Plan 1 (done, merged):** `chronos-devtools` generator + `query_timeline` backend. Ships `mode="raw"` plus a forward-compatible `mode` parameter.
2. **Plan 2 (this doc):** Timeline frontend spike — canvas track + DOM overlay, continuous viewport math, the pure `src/timeline/` bucket→cluster→lane-pack pipeline (vitest), and the 60 fps spike gate (SD-8.3) measured on the 5k vault.
3. **Plan 3:** `rename_node` command + UI (rewrite all inbound references across the vault, SD-12 M1 row).

**The gate decides the pivot (SD-2.1, SD-8.3):** if the spike fails any budget, clustering moves to Rust behind `mode="clustered"` and the frontend keeps render-only. Plan 2 builds the `raw` path and *measures*; it does not pre-build the Rust pivot.

---

## What already exists (do not rebuild)

**Backend contract (from `src/bindings.ts`, generated — do not hand-edit):**

```ts
export type TimelineWindow = { start: number; end: number } // signed days from epoch
export type TimelineMark = {
  id: string; kind: string; title: string;
  sort_key: number;       // span_start, days from epoch
  sort_key_end: number;   // span_end; for ongoing ranges this is i64::MAX (9223372036854775807)
  ongoing: boolean;       // open-ended range
  precision: string | null; // "day" | "month" | "year" | "decade" | "century"
  circa: boolean;
}
export type TimelineSlice = { marks: TimelineMark[]; window: TimelineWindow; truncated: boolean }
export type Filters = { tags?: string[]; entities?: string[]; concepts?: string[] }
// commands.queryTimeline(window: TimelineWindow, filters: Filters | null, mode: string | null)
//   : Promise<Result<TimelineSlice, ApiError>>
```

**Verified backend facts (anchored against `chronos-core`):**

- `sort_key` is `span_start` (days from epoch), `sort_key_end` is `span_end` — these are the band endpoints, *not* a midpoint. A day-precision mark has `sort_key_end === sort_key`. A decade/century/month/year/range mark has `sort_key_end > sort_key`. So **`sort_key_end > sort_key` ⇔ render as a band; equal ⇔ render as a point.**
- Days-from-epoch use proleptic Gregorian. JavaScript's UTC `Date` agrees exactly across the BCE→AD range (verified: day `0`→1970-01-01, `-8175`→1947-08-15, `-1668793`→-2599-01-01 i.e. 2600 BC, `-719528`→year 0 i.e. 1 BC). So `dateLabel` may use native `Date` — **no custom JDN needed in TS.**
- `precision` wire strings are lowercase: `"day"`, `"month"`, `"year"`, `"decade"`, `"century"` (`chronos-core/src/edtf.rs:50-54`).
- Core's humanized display (`edtf.rs:222-242`): `circa` → `"c. "` prefix; decade/century → `"{year}s"`; year → `"YYYY"` or `"N BC"` (astronomical year ≤ 0 → `1 - year` BC); month → `"Mon YYYY"`; day → `"D Mon YYYY"`. `dateLabel` mirrors this for visual consistency.

**Frontend patterns (follow these):**

- `src/api/client.ts` re-exports `commands`, `events`, and all bindings types. Import bindings types from `./client`.
- `src/api/hooks.ts`: every command is one TanStack hook; an `unwrap<T>()` helper peels the `{status:"ok",data} | {status:"error",error}` envelope.
- `src/api/keys.ts`: central query-key factory.
- `src/stores/ui.ts`: Zustand store; `view` enum, `selectedId`, `select(id)`. **No router** — the view switch is `setView` + selection.
- `src/views/Detail.tsx` is driven entirely by `useUi(s => s.selectedId)`. Clicking a timeline mark calls `select(id)` and the existing Detail panel updates for free.
- `src/App.tsx` renders the toolbar + main surface + permanent Detail panel.
- Tests: Vitest. Pure `*.test.ts` need no setup. `src/test-setup.ts` wires jest-dom for component `*.test.tsx`.
- There is **no global CSS file yet**; the M0 shell uses class names with no stylesheet. The timeline needs real layout CSS (absolute-positioned canvas + overlay), so this plan adds `src/timeline/timeline.css` and imports it from `Timeline.tsx`.

---

## File Structure

**Create — pure pipeline (`src/timeline/`, vitest-covered):**

- `src/timeline/types.ts` — `Viewport`, `PointMark`, `Band`, `ClusterPill`, `RenderPlan`, `Bucket`; re-exports `TimelineMark`, `TimelineWindow` from the API.
- `src/timeline/classify.ts` — `isSpan(mark)`, `isFuzzy(mark)`.
- `src/timeline/viewport.ts` — `dayToX`, `xToDay`, `viewportWindow`, `clampDpp`, `zoomAt`, `panBy`, `quantizeWindow`.
- `src/timeline/dateLabel.ts` — `dateLabel(sortKey, precision, circa)`.
- `src/timeline/bucket.ts` — `bucketize(points, vp, bucketPx?)`.
- `src/timeline/cluster.ts` — `cluster(buckets, vp, bucketPx?, threshold?)`.
- `src/timeline/lanePack.ts` — `lanePack(spans, vp)`.
- `src/timeline/pipeline.ts` — `buildRenderPlan(marks, vp)`.
- `src/timeline/hitTest.ts` — `hitTestPoint(points, x, tolPx?)`.
- Test files alongside each: `viewport.test.ts`, `dateLabel.test.ts`, `bucket.test.ts`, `cluster.test.ts`, `lanePack.test.ts`, `pipeline.test.ts`, `hitTest.test.ts`.

**Create — rendering + component (interaction; lighter tests):**

- `src/timeline/render.ts` — `draw(ctx, plan, vp, selectedId)`; pure over its `ctx` arg.
- `src/timeline/render.test.ts` — stub-ctx smoke test (draw-call counts).
- `src/timeline/fps.ts` — dev fps meter (`makeFpsMeter()`).
- `src/views/Timeline.tsx` — the view: canvas + overlay, rAF, pan/zoom, fetch, selection.
- `src/timeline/timeline.css` — canvas/overlay/pill layout.

**Modify:**

- `src/api/keys.ts` — add `timeline` key.
- `src/api/hooks.ts` — add `useTimeline`.
- `src/stores/ui.ts` — add `view: "timeline"`, `setView`, `viewport`, `setViewport`.
- `src/App.tsx` — view-switch buttons + render `Timeline` when active.

**Create — spike record:**

- `docs/superpowers/spikes/2026-06-13-m1-timeline-fps.md` — protocol, results table, pass/fail decision.

---

## Conventions used throughout

A `Viewport` is `{ centerDay, dpp, width, height }`. The **store** persists only `centerDay` + `dpp` (the logical viewport, per SD-8.1); `Timeline.tsx` measures `width`/`height` from the canvas and assembles the full `Viewport` each frame.

Canonical test viewport (used in several tests): `{ centerDay: 0, dpp: 10, width: 1000, height: 400 }`. Under it: `dayToX(0)=500`, `dayToX(100)=510`, `xToDay(500)=0`, `xToDay(510)=100`.

Test mark factories (paste into each test file that needs them):

```ts
import type { TimelineMark } from "./types";

const pt = (id: string, day: number, precision = "day", circa = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision, circa });

const span = (id: string, s: number, e: number, precision = "year", ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision, circa: false });
```

---

# Part A — Pure pipeline

### Task 1: Shared types + classify helpers

**Files:**
- Create: `src/timeline/types.ts`
- Create: `src/timeline/classify.ts`
- Test: `src/timeline/classify.test.ts`

- [ ] **Step 1: Write `src/timeline/types.ts`**

```ts
import type { TimelineMark, TimelineWindow } from "../api/client";

export type { TimelineMark, TimelineWindow };

/** Full viewport. The store persists only centerDay + dpp; the component adds width/height. */
export interface Viewport {
  centerDay: number; // days from epoch at screen center
  dpp: number;       // days per pixel (> 0)
  width: number;     // canvas CSS px
  height: number;    // canvas CSS px
}

export interface PointMark {
  mark: TimelineMark;
  x: number;     // px
  fuzzy: boolean;
}

export interface Band {
  mark: TimelineMark;
  x0: number;    // px (start)
  x1: number;    // px (end; clamped for ongoing)
  lane: number;  // 0-based
  fuzzy: boolean;
  ongoing: boolean;
}

export interface ClusterPill {
  x: number;        // px center
  count: number;
  centerDay: number; // click-to-zoom target center
  startDay: number;  // bucket bounds
  endDay: number;
}

export interface Bucket {
  index: number;
  marks: TimelineMark[];
}

export interface RenderPlan {
  bands: Band[];
  points: PointMark[];
  clusters: ClusterPill[];
  laneCount: number;
}
```

- [ ] **Step 2: Write the failing test `src/timeline/classify.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { isSpan, isFuzzy } from "./classify";
import type { TimelineMark } from "./types";

const pt = (id: string, day: number, precision = "day", circa = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision, circa });
const span = (id: string, s: number, e: number, precision = "year", ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision, circa: false });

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
  });
});
```

- [ ] **Step 3: Run it — expect failure**

Run: `npm run test -- src/timeline/classify.test.ts`
Expected: FAIL — `classify.ts` does not exist.

- [ ] **Step 4: Write `src/timeline/classify.ts`**

```ts
import type { TimelineMark } from "./types";

/** A mark renders as a band when it covers a span, or when its range is open-ended. */
export const isSpan = (m: TimelineMark): boolean => m.ongoing || m.sort_key_end > m.sort_key;

/** A mark renders with soft/gradient styling when it is approximate or low-precision. */
export const isFuzzy = (m: TimelineMark): boolean =>
  m.circa || (m.precision != null && m.precision !== "day");
```

- [ ] **Step 5: Run it — expect pass**

Run: `npm run test -- src/timeline/classify.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add src/timeline/types.ts src/timeline/classify.ts src/timeline/classify.test.ts
git commit -m "feat(timeline): shared types + span/fuzzy classification"
```

---

### Task 2: Viewport projection, zoom, pan

**Files:**
- Create: `src/timeline/viewport.ts`
- Test: `src/timeline/viewport.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/viewport.test.ts`**

```ts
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
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/viewport.test.ts`
Expected: FAIL — `viewport.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/viewport.ts`**

```ts
import type { Viewport, TimelineWindow } from "./types";

// Zoom clamp (spike-tunable, SD §15: ~6 orders of magnitude). Expressed as
// "days visible across the full canvas width" so it is width-independent.
const DAYS_VISIBLE_MAX = 400 * 365.25; // coarsest: ~4 centuries on screen
const DAYS_VISIBLE_MIN = 3;            // finest: ~3 days on screen

export function dayToX(day: number, vp: Viewport): number {
  return (day - vp.centerDay) / vp.dpp + vp.width / 2;
}

export function xToDay(x: number, vp: Viewport): number {
  return (x - vp.width / 2) * vp.dpp + vp.centerDay;
}

export function viewportWindow(vp: Viewport): TimelineWindow {
  return { start: Math.floor(xToDay(0, vp)), end: Math.ceil(xToDay(vp.width, vp)) };
}

export function clampDpp(dpp: number, width: number): number {
  const max = DAYS_VISIBLE_MAX / width;
  const min = DAYS_VISIBLE_MIN / width;
  return Math.min(max, Math.max(min, dpp));
}

/** factor < 1 zooms in, > 1 zooms out; the day under anchorX stays put. */
export function zoomAt(vp: Viewport, factor: number, anchorX: number): Viewport {
  const anchorDay = xToDay(anchorX, vp);
  const dpp = clampDpp(vp.dpp * factor, vp.width);
  const centerDay = anchorDay - (anchorX - vp.width / 2) * dpp;
  return { ...vp, dpp, centerDay };
}

export function panBy(vp: Viewport, dxPx: number): Viewport {
  return { ...vp, centerDay: vp.centerDay - dxPx * vp.dpp };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/viewport.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/viewport.ts src/timeline/viewport.test.ts
git commit -m "feat(timeline): viewport projection, zoom, pan with dpp clamp"
```

---

### Task 3: Window quantization (cache-friendly fetch window)

**Files:**
- Modify: `src/timeline/viewport.ts` (add `quantizeWindow`)
- Test: `src/timeline/viewport.test.ts` (add a describe block)

- [ ] **Step 1: Add the failing test to `src/timeline/viewport.test.ts`**

Append this block (and add `quantizeWindow` to the existing import at the top of the file):

```ts
import { quantizeWindow } from "./viewport"; // add to the existing import line

describe("quantizeWindow", () => {
  const base: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };
  it("snaps to a power-of-two grid wider than the viewport (with margin)", () => {
    // visibleDays = 10000 → step = 2^14 = 16384; lo=-15000, hi=15000
    expect(quantizeWindow(base)).toEqual({ start: -16384, end: 16384 });
  });
  it("returns the same window for a small pan within one grid step (cache hit)", () => {
    const panned: Viewport = { ...base, centerDay: 100 };
    expect(quantizeWindow(panned)).toEqual(quantizeWindow(base));
  });
  it("returns a different window when the zoom band changes", () => {
    const zoomed: Viewport = { ...base, dpp: 40 }; // visibleDays=40000 → step=2^16
    expect(quantizeWindow(zoomed)).not.toEqual(quantizeWindow(base));
  });
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/viewport.test.ts`
Expected: FAIL — `quantizeWindow` is not exported.

- [ ] **Step 3: Add `quantizeWindow` to `src/timeline/viewport.ts`**

```ts
/**
 * The window to fetch: the visible range plus `marginScreens` of pre-fetch on each
 * side, snapped to a power-of-two day grid. Snapping keeps the query key stable
 * across small pans within a zoom band, so those pans hit the TanStack cache (SD-8.3).
 */
export function quantizeWindow(vp: Viewport, marginScreens = 1): TimelineWindow {
  const visibleDays = vp.dpp * vp.width;
  const step = Math.pow(2, Math.ceil(Math.log2(Math.max(visibleDays, 1))));
  const lo = vp.centerDay - visibleDays * (0.5 + marginScreens);
  const hi = vp.centerDay + visibleDays * (0.5 + marginScreens);
  return { start: Math.floor(lo / step) * step, end: Math.ceil(hi / step) * step };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/viewport.test.ts`
Expected: PASS (all viewport tests).

- [ ] **Step 5: Commit**

```bash
git add src/timeline/viewport.ts src/timeline/viewport.test.ts
git commit -m "feat(timeline): cache-friendly quantized fetch window"
```

---

### Task 4: Date labels (days-from-epoch → human, BCE-aware)

**Files:**
- Create: `src/timeline/dateLabel.ts`
- Test: `src/timeline/dateLabel.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/dateLabel.test.ts`**

Constants below are real day-from-epoch values, cross-checked against `chronos-core` anchors.

```ts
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
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/dateLabel.test.ts`
Expected: FAIL — `dateLabel.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/dateLabel.ts`**

```ts
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

// astronomical year ≤ 0 → "N BC" (year 0 = 1 BC), matching chronos-core (§6).
function fmtYear(y: number): string {
  return y <= 0 ? `${1 - y} BC` : String(y);
}

/**
 * Humanize a span_start (days from epoch) at the given precision. Uses native UTC
 * Date, which matches chronos-core's proleptic-Gregorian day counts across BCE→AD.
 * Mirrors chronos-core's Edtf::display (edtf.rs:222-242) for visual consistency.
 */
export function dateLabel(sortKey: number, precision: string | null, circa: boolean): string {
  const d = new Date(sortKey * DAY_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const prefix = circa ? "c. " : "";
  let core: string;
  switch (precision) {
    case "decade":
    case "century":
      core = `${y}s`;
      break;
    case "month":
      core = `${MONTHS[m - 1]} ${fmtYear(y)}`;
      break;
    case "day":
      core = `${day} ${MONTHS[m - 1]} ${fmtYear(y)}`;
      break;
    case "year":
    default:
      core = fmtYear(y);
      break;
  }
  return prefix + core;
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/dateLabel.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/timeline/dateLabel.ts src/timeline/dateLabel.test.ts
git commit -m "feat(timeline): BCE-aware date labels from days-from-epoch"
```

---

### Task 5: Bucketize points

**Files:**
- Create: `src/timeline/bucket.ts`
- Test: `src/timeline/bucket.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/bucket.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { bucketize } from "./bucket";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false });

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
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/bucket.test.ts`
Expected: FAIL — `bucket.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/bucket.ts`**

```ts
import type { TimelineMark, Viewport, Bucket } from "./types";

/** Group point marks into fixed-pixel-width buckets (default ~24 px, SD-8.3). */
export function bucketize(points: TimelineMark[], vp: Viewport, bucketPx = 24): Bucket[] {
  const widthDays = bucketPx * vp.dpp;
  const map = new Map<number, TimelineMark[]>();
  for (const m of points) {
    const index = Math.floor((m.sort_key - vp.centerDay) / widthDays);
    const arr = map.get(index);
    if (arr) arr.push(m);
    else map.set(index, [m]);
  }
  return [...map.entries()]
    .map(([index, marks]) => ({ index, marks }))
    .sort((a, b) => a.index - b.index);
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/bucket.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/bucket.ts src/timeline/bucket.test.ts
git commit -m "feat(timeline): bucketize points into pixel-width buckets"
```

---

### Task 6: Cluster dense buckets into pills

**Files:**
- Create: `src/timeline/cluster.ts`
- Test: `src/timeline/cluster.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/cluster.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { cluster } from "./cluster";
import { bucketize } from "./bucket";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("cluster", () => {
  it("turns a bucket over threshold into one pill and keeps sparse buckets as points", () => {
    const buckets = bucketize(
      [pt("a", 0), pt("b", 10), pt("c", 20), pt("d", 30), pt("far", 300)], // 4 in bucket 0, 1 in bucket 1
      vp,
    );
    const { points, clusters } = cluster(buckets, vp); // threshold 3
    expect(clusters).toHaveLength(1);
    expect(clusters[0].count).toBe(4);
    expect(points).toHaveLength(1);
    expect(points[0].mark.id).toBe("far");
  });
  it("exposes the pill's day bounds for click-to-zoom", () => {
    const buckets = bucketize([pt("a", 0), pt("b", 1), pt("c", 2), pt("d", 3)], vp);
    const { clusters } = cluster(buckets, vp);
    expect(clusters[0].startDay).toBe(0);    // centerDay + index*240
    expect(clusters[0].endDay).toBe(240);
    expect(clusters[0].centerDay).toBe(120);
  });
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/cluster.test.ts`
Expected: FAIL — `cluster.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/cluster.ts`**

```ts
import type { Bucket, Viewport, PointMark, ClusterPill } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";

export interface ClusterResult {
  points: PointMark[];
  clusters: ClusterPill[];
}

/** Buckets holding more than `threshold` marks collapse to a counted pill (SD-8.3). */
export function cluster(buckets: Bucket[], vp: Viewport, bucketPx = 24, threshold = 3): ClusterResult {
  const widthDays = bucketPx * vp.dpp;
  const points: PointMark[] = [];
  const clusters: ClusterPill[] = [];
  for (const b of buckets) {
    if (b.marks.length > threshold) {
      const startDay = vp.centerDay + b.index * widthDays;
      const endDay = startDay + widthDays;
      const centerDay = startDay + widthDays / 2;
      clusters.push({ x: dayToX(centerDay, vp), count: b.marks.length, centerDay, startDay, endDay });
    } else {
      for (const m of b.marks) {
        points.push({ mark: m, x: dayToX(m.sort_key, vp), fuzzy: isFuzzy(m) });
      }
    }
  }
  return { points, clusters };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/cluster.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/cluster.ts src/timeline/cluster.test.ts
git commit -m "feat(timeline): cluster dense buckets into counted pills"
```

---

### Task 7: Lane-pack spans

**Files:**
- Create: `src/timeline/lanePack.ts`
- Test: `src/timeline/lanePack.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/lanePack.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { lanePack } from "./lanePack";
import type { TimelineMark, Viewport } from "./types";

const span = (id: string, s: number, e: number, ongoing = false): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing, precision: "year", circa: false });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("lanePack", () => {
  it("puts overlapping spans on separate lanes", () => {
    const { bands, laneCount } = lanePack([span("a", 0, 1000), span("b", 500, 1500)], vp);
    expect(laneCount).toBe(2);
    expect(bands.find((b) => b.mark.id === "a")!.lane).toBe(0);
    expect(bands.find((b) => b.mark.id === "b")!.lane).toBe(1);
  });
  it("reuses a lane for disjoint spans", () => {
    const { laneCount } = lanePack([span("a", 0, 1000), span("b", 2000, 3000)], vp);
    expect(laneCount).toBe(1);
  });
  it("clamps an ongoing span to the right edge", () => {
    const { bands } = lanePack([span("war", 0, 0, true)], vp);
    expect(bands[0].ongoing).toBe(true);
    expect(bands[0].x1).toBe(vp.width + 20);
  });
  it("gives zero-width spans a minimum visual width", () => {
    const { bands } = lanePack([span("blip", 100, 100)], vp); // sort_key_end==sort_key but forced span input
    const b = bands[0];
    expect(b.x1 - b.x0).toBeGreaterThanOrEqual(4);
  });
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/lanePack.test.ts`
Expected: FAIL — `lanePack.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/lanePack.ts`**

```ts
import type { TimelineMark, Viewport, Band } from "./types";
import { dayToX } from "./viewport";
import { isFuzzy } from "./classify";

const MIN_BAND_PX = 4; // zero-width spans still claim a visible slot
const LANE_GAP_PX = 2;  // horizontal breathing room between bands in a lane

/** Greedy interval scheduling: each span takes the first lane it fits, else a new one. */
export function lanePack(spans: TimelineMark[], vp: Viewport): { bands: Band[]; laneCount: number } {
  const sorted = [...spans].sort((a, b) => a.sort_key - b.sort_key);
  const laneEnds: number[] = []; // lane index → last band's x1
  const bands: Band[] = [];
  for (const m of sorted) {
    const x0 = dayToX(m.sort_key, vp);
    let x1 = m.ongoing ? vp.width + 20 : dayToX(m.sort_key_end, vp);
    if (x1 < x0 + MIN_BAND_PX) x1 = x0 + MIN_BAND_PX;
    let lane = laneEnds.findIndex((end) => end <= x0 - LANE_GAP_PX);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(x1);
    } else {
      laneEnds[lane] = x1;
    }
    bands.push({ mark: m, x0, x1, lane, fuzzy: isFuzzy(m), ongoing: m.ongoing });
  }
  return { bands, laneCount: laneEnds.length };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/lanePack.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/lanePack.ts src/timeline/lanePack.test.ts
git commit -m "feat(timeline): greedy lane-packing for span bands"
```

---

### Task 8: Compose the render plan

**Files:**
- Create: `src/timeline/pipeline.ts`
- Test: `src/timeline/pipeline.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/pipeline.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildRenderPlan } from "./pipeline";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false });
const span = (id: string, s: number, e: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: s, sort_key_end: e, ongoing: false, precision: "year", circa: false });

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
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/pipeline.test.ts`
Expected: FAIL — `pipeline.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/pipeline.ts`**

```ts
import type { TimelineMark, Viewport, RenderPlan } from "./types";
import { isSpan } from "./classify";
import { bucketize } from "./bucket";
import { cluster } from "./cluster";
import { lanePack } from "./lanePack";

/** marks + viewport → everything the canvas needs to draw one frame (SD-8.3 data flow). */
export function buildRenderPlan(marks: TimelineMark[], vp: Viewport): RenderPlan {
  const spans = marks.filter(isSpan);
  const points = marks.filter((m) => !isSpan(m));
  const { bands, laneCount } = lanePack(spans, vp);
  const { points: pts, clusters } = cluster(bucketize(points, vp), vp);
  // bucketize returns buckets in index order and cluster preserves it, so pts are x-sorted.
  return { bands, points: pts, clusters, laneCount };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/pipeline.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/pipeline.ts src/timeline/pipeline.test.ts
git commit -m "feat(timeline): compose bucket/cluster/lane-pack into a render plan"
```

---

### Task 9: Hit-testing (binary search over x-sorted points)

**Files:**
- Create: `src/timeline/hitTest.ts`
- Test: `src/timeline/hitTest.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/hitTest.test.ts`**

```ts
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
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/hitTest.test.ts`
Expected: FAIL — `hitTest.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/hitTest.ts`**

```ts
import type { PointMark } from "./types";

/**
 * Nearest point to pixel `x` within `tolPx`, or null. `points` must be ascending by x
 * (buildRenderPlan guarantees this). Binary search + a 3-neighbor check around the
 * insertion point keeps this O(log n) for the dense-mark case (SD-8.3).
 */
export function hitTestPoint(points: PointMark[], x: number, tolPx = 6): PointMark | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  let ins = points.length; // first index with x >= target
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < x) {
      lo = mid + 1;
    } else {
      ins = mid;
      hi = mid - 1;
    }
  }
  let hit: PointMark | null = null;
  let best = tolPx;
  for (const i of [ins - 1, ins, ins + 1]) {
    if (i < 0 || i >= points.length) continue;
    const d = Math.abs(points[i].x - x);
    if (d <= best) {
      best = d;
      hit = points[i];
    }
  }
  return hit;
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/hitTest.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/hitTest.ts src/timeline/hitTest.test.ts
git commit -m "feat(timeline): binary-search hit-testing over visible points"
```

---

# Part B — API + state wiring

### Task 10: `useTimeline` hook + query key

**Files:**
- Modify: `src/api/keys.ts`
- Modify: `src/api/hooks.ts`

- [ ] **Step 1: Add the `timeline` key to `src/api/keys.ts`**

Replace the file with:

```ts
export const keys = {
  list: (kind?: string, filtersHash = "") => ["list", kind ?? "all", filtersHash] as const,
  node: (id: string) => ["node", id] as const,
  problems: () => ["problems"] as const,
  timeline: (window: { start: number; end: number }, filtersHash = "") =>
    ["timeline", window.start, window.end, filtersHash] as const,
};
```

- [ ] **Step 2: Add `useTimeline` to `src/api/hooks.ts`**

Add this import to the existing `import type` line for client types:

```ts
import type { Draft, NodeDetail, Filters, TimelineWindow } from "./client";
```

Append the hook at the end of the file:

```ts
export function useTimeline(window: TimelineWindow, filters?: Filters, enabled = true) {
  return useQuery({
    queryKey: keys.timeline(window, filters ? JSON.stringify(filters) : ""),
    queryFn: () => unwrap(commands.queryTimeline(window, filters ?? null, "raw")),
    enabled,
    // keepPreviousData (v5): show the last slice while the next window loads → no flicker on pan.
    placeholderData: (prev) => prev,
  });
}
```

- [ ] **Step 3: Type-check**

Run: `npm run build -- --mode development` *(or)* `npx tsc --noEmit`
Expected: no type errors.

- [ ] **Step 4: Run the whole frontend suite to confirm nothing regressed**

Run: `npm run test`
Expected: PASS (all existing + Part A tests).

- [ ] **Step 5: Commit**

```bash
git add src/api/keys.ts src/api/hooks.ts
git commit -m "feat(api): useTimeline hook with quantized-window query key"
```

---

### Task 11: Viewport + view state in the UI store

**Files:**
- Modify: `src/stores/ui.ts`

- [ ] **Step 1: Replace `src/stores/ui.ts`**

```ts
import { create } from "zustand";

export type View = "library" | "timeline";
export type DraftMode = { kind: "event" | "document"; editingId: string | null } | null;

/** Logical timeline viewport (SD-8.1). Width/height are measured by the component each frame. */
export interface ViewportState {
  centerDay: number; // days from epoch at screen center
  dpp: number;       // days per pixel
}

// Default: centered on year 2000 (day 10957), ~30 days/px (≈ 80 yr across a 1000 px canvas).
const DEFAULT_VIEWPORT: ViewportState = { centerDay: 10_957, dpp: 30 };

interface UiState {
  view: View;
  selectedId: string | null;
  draft: DraftMode;
  viewport: ViewportState;
  setView: (v: View) => void;
  select: (id: string | null) => void;
  setViewport: (vp: ViewportState) => void;
  openCreate: (kind: "event" | "document") => void;
  openEdit: (kind: "event" | "document", id: string) => void;
  closeDraft: () => void;
}

export const useUi = create<UiState>((set) => ({
  view: "library",
  selectedId: null,
  draft: null,
  viewport: DEFAULT_VIEWPORT,
  setView: (view) => set({ view }),
  select: (id) => set({ selectedId: id, draft: null }),
  setViewport: (viewport) => set({ viewport }),
  openCreate: (kind) => set({ draft: { kind, editingId: null } }),
  openEdit: (kind, id) => set({ draft: { kind, editingId: id }, selectedId: id }),
  closeDraft: () => set({ draft: null }),
}));
```

- [ ] **Step 2: Type-check + test**

Run: `npx tsc --noEmit && npm run test`
Expected: no type errors; all tests pass.

- [ ] **Step 3: Commit**

```bash
git add src/stores/ui.ts
git commit -m "feat(store): timeline viewport + view switch state"
```

---

# Part C — Rendering + component

### Task 12: Canvas draw function

**Files:**
- Create: `src/timeline/render.ts`
- Test: `src/timeline/render.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/render.test.ts`**

A stub context records draw calls so we can assert the plan reaches the canvas.

```ts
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
      bands: [{ mark: { id: "r" } as never, x0: 10, x1: 200, lane: 0, fuzzy: false, ongoing: false }],
      points: [{ mark: { id: "p" } as never, x: 300, fuzzy: false }],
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
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/render.test.ts`
Expected: FAIL — `render.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/render.ts`**

```ts
import type { RenderPlan, Viewport } from "./types";

const LANE_H = 18;        // px per band lane
const LANE_TOP = 40;      // px from top where bands start
const POINT_Y = 24;       // px baseline for point marks
const POINT_R = 4;

const KIND_COLOR: Record<string, string> = {
  event: "#3b82f6",
  document: "#10b981",
  entity: "#f59e0b",
  concept: "#8b5cf6",
  claim: "#ef4444",
};
const color = (kind: string) => KIND_COLOR[kind] ?? "#64748b";

/** Paint one frame. Pure over `ctx`: no React, no store, no DOM beyond the 2D context. */
export function draw(ctx: CanvasRenderingContext2D, plan: RenderPlan, vp: Viewport, selectedId: string | null): void {
  ctx.clearRect(0, 0, vp.width, vp.height);

  // baseline for point marks
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, POINT_Y);
  ctx.lineTo(vp.width, POINT_Y);
  ctx.stroke();

  // bands (lane-packed)
  for (const b of plan.bands) {
    const y = LANE_TOP + b.lane * LANE_H;
    const w = Math.max(1, b.x1 - b.x0);
    const c = color(b.mark.kind);
    if (b.fuzzy) {
      const g = ctx.createLinearGradient(b.x0, 0, b.x1, 0);
      g.addColorStop(0, "rgba(100,116,139,0.05)");
      g.addColorStop(0.5, c);
      g.addColorStop(1, "rgba(100,116,139,0.05)");
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = c;
    }
    ctx.globalAlpha = b.mark.id === selectedId ? 1 : 0.8;
    ctx.fillRect(b.x0, y, w, LANE_H - 3);
    ctx.globalAlpha = 1;
    if (b.mark.id === selectedId) {
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x0, y, w, LANE_H - 3);
    }
  }

  // point marks
  for (const p of plan.points) {
    ctx.beginPath();
    ctx.arc(p.x, POINT_Y, p.mark.id === selectedId ? POINT_R + 2 : POINT_R, 0, Math.PI * 2);
    ctx.fillStyle = color(p.mark.kind);
    ctx.globalAlpha = p.fuzzy ? 0.5 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // cluster pills
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const cl of plan.clusters) {
    const w = 22;
    const h = 16;
    ctx.fillStyle = "#475569";
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(cl.x - w / 2, POINT_Y - h / 2, w, h, 8);
      ctx.fill();
    } else {
      ctx.fillRect(cl.x - w / 2, POINT_Y - h / 2, w, h);
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillText(String(cl.count), cl.x, POINT_Y);
  }
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/render.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/render.ts src/timeline/render.test.ts
git commit -m "feat(timeline): canvas draw for bands, points, fuzzy gradients, pills"
```

---

### Task 13: Dev fps meter

**Files:**
- Create: `src/timeline/fps.ts`
- Test: `src/timeline/fps.test.ts`

- [ ] **Step 1: Write the failing test `src/timeline/fps.test.ts`**

```ts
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
    expect(m.value).toBeGreaterThan(0);
    now.mockRestore();
  });
});
```

- [ ] **Step 2: Run it — expect failure**

Run: `npm run test -- src/timeline/fps.test.ts`
Expected: FAIL — `fps.ts` does not exist.

- [ ] **Step 3: Write `src/timeline/fps.ts`**

```ts
export interface FpsMeter {
  tick(): void;
  readonly value: number;
}

/** Rolling 1-second frame counter for the dev overlay (SD-8.3 / SD-9.2). */
export function makeFpsMeter(): FpsMeter {
  let frames = 0;
  let last = performance.now();
  let fps = 0;
  return {
    tick() {
      frames++;
      const now = performance.now();
      const elapsed = now - last;
      if (elapsed >= 1000) {
        fps = (frames * 1000) / elapsed;
        frames = 0;
        last = now;
      }
    },
    get value() {
      return fps;
    },
  };
}
```

- [ ] **Step 4: Run it — expect pass**

Run: `npm run test -- src/timeline/fps.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/timeline/fps.ts src/timeline/fps.test.ts
git commit -m "feat(timeline): rolling fps meter for the spike overlay"
```

---

### Task 14: Timeline view component + styles

**Files:**
- Create: `src/views/Timeline.tsx`
- Create: `src/timeline/timeline.css`

- [ ] **Step 1: Write `src/timeline/timeline.css`**

```css
.timeline {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #ffffff;
  cursor: grab;
  user-select: none;
}
.timeline.dragging { cursor: grabbing; }
.timeline canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.timeline-overlay { position: absolute; inset: 0; pointer-events: none; }
.timeline-label {
  position: absolute;
  font: 11px system-ui, sans-serif;
  color: #334155;
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}
.timeline-hit {
  position: absolute;
  width: 14px;
  height: 14px;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  cursor: pointer;
}
.timeline-fps {
  position: absolute;
  top: 6px;
  right: 8px;
  font: 11px monospace;
  color: #64748b;
  background: rgba(255, 255, 255, 0.8);
  padding: 1px 4px;
  border-radius: 3px;
  pointer-events: none;
}
```

- [ ] **Step 2: Write `src/views/Timeline.tsx`**

```tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../stores/ui";
import { useTimeline } from "../api/hooks";
import type { Viewport } from "../timeline/types";
import { quantizeWindow, zoomAt, panBy, dayToX } from "../timeline/viewport";
import { buildRenderPlan } from "../timeline/pipeline";
import { hitTestPoint } from "../timeline/hitTest";
import { dateLabel } from "../timeline/dateLabel";
import { draw } from "../timeline/render";
import { makeFpsMeter } from "../timeline/fps";
import "../timeline/timeline.css";

const SHOW_FPS = import.meta.env.DEV;

export function Timeline() {
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const fps = useRef(makeFpsMeter());
  const [fpsValue, setFpsValue] = useState(0);

  // Measure the container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize({ width: Math.round(r.width), height: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const vp: Viewport = useMemo(
    () => ({ centerDay: viewport.centerDay, dpp: viewport.dpp, width: size.width, height: size.height }),
    [viewport.centerDay, viewport.dpp, size.width, size.height],
  );

  const window = useMemo(() => quantizeWindow(vp), [vp]);
  const { data } = useTimeline(window, undefined, size.width > 0);

  const plan = useMemo(
    () => (size.width > 0 && data ? buildRenderPlan(data.marks, vp) : null),
    [data, vp, size.width],
  );

  // Draw on a rAF tick whenever the plan or selection changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan || size.width === 0) return;
    const dpr = window2dpr();
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const render = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(ctx, plan, vp, selectedId);
      fps.current.tick();
      if (SHOW_FPS) setFpsValue(Math.round(fps.current.value));
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [plan, vp, selectedId, size.width, size.height]);

  // Wheel = zoom around the cursor.
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const factor = e.deltaY > 0 ? 1.1 : 0.9; // down = zoom out
    const next = zoomAt(vp, factor, anchorX);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };

  // Drag = pan.
  const drag = useRef<{ x: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX };
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    drag.current.x = e.clientX;
    const next = panBy(vp, dx);
    setViewport({ centerDay: next.centerDay, dpp: vp.dpp });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    drag.current = null;
    setDragging(false);
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  };

  // Click on the canvas = hit-test points; pills handled via their own overlay targets.
  const onClick = (e: React.MouseEvent) => {
    if (!plan) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const hit = hitTestPoint(plan.points, x);
    if (hit) select(hit.mark.id);
  };

  return (
    <div
      ref={containerRef}
      className={`timeline${dragging ? " dragging" : ""}`}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={onClick}
    >
      <canvas ref={canvasRef} />
      <div className="timeline-overlay">
        {plan?.points.map((p) => (
          <span
            key={p.mark.id}
            className="timeline-label"
            style={{ left: p.x, top: 4 }}
          >
            {dateLabel(p.mark.sort_key, p.mark.precision, p.mark.circa)}
          </span>
        ))}
        {plan?.clusters.map((c, i) => (
          <span
            key={`cl-${i}`}
            className="timeline-hit"
            style={{ left: c.x, top: 24, pointerEvents: "auto" }}
            title={`${c.count} marks`}
            onClick={(e) => {
              e.stopPropagation();
              // zoom to the bucket: center on it, dpp so the bucket fills ~half the screen.
              const span = c.endDay - c.startDay;
              setViewport({ centerDay: c.centerDay, dpp: Math.max(0.01, (span * 2) / Math.max(1, size.width)) });
            }}
          />
        ))}
      </div>
      {SHOW_FPS && <div className="timeline-fps">{fpsValue} fps</div>}
    </div>
  );
}

// react-query's hook shadows the DOM `window`; read devicePixelRatio safely.
function window2dpr(): number {
  return typeof globalThis.devicePixelRatio === "number" ? globalThis.devicePixelRatio : 1;
}
```

- [ ] **Step 3: Type-check**

Run: `npx tsc --noEmit`
Expected: no type errors.

> Note: the local `const window = useMemo(...)` deliberately shadows the global `window`; `window2dpr()` reads `globalThis.devicePixelRatio` to avoid the shadow. If `tsc` flags the shadow as an error (not just a lint), rename the local to `fetchWindow` and update the `useTimeline(fetchWindow, ...)` call.

- [ ] **Step 4: Confirm the suite still passes**

Run: `npm run test`
Expected: PASS (no test for the component yet; interaction is verified in the spike, Task 16).

- [ ] **Step 5: Commit**

```bash
git add src/views/Timeline.tsx src/timeline/timeline.css
git commit -m "feat(timeline): canvas+overlay view with pan, zoom, clusters, selection"
```

---

### Task 15: Wire the view switch into the app

**Files:**
- Modify: `src/App.tsx`

- [ ] **Step 1: Replace `src/App.tsx`**

```tsx
import { Library } from "./views/Library";
import { Timeline } from "./views/Timeline";
import { Detail } from "./views/Detail";
import { useReindex } from "./api/hooks";
import { useUi } from "./stores/ui";

export default function App() {
  const reindex = useReindex();
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);

  return (
    <div className="app">
      <header className="toolbar">
        <strong>Chronos</strong>
        <button className={view === "library" ? "active" : ""} onClick={() => setView("library")}>
          Library
        </button>
        <button className={view === "timeline" ? "active" : ""} onClick={() => setView("timeline")}>
          Timeline
        </button>
        <button onClick={() => reindex.mutate()} disabled={reindex.isPending}>
          {reindex.isPending ? "Reindexing…" : "Reindex"}
        </button>
      </header>
      <div className="workspace">
        <main className="main-surface">
          {view === "timeline" ? <Timeline /> : <Library />}
        </main>
        <aside className="detail-panel">
          <Detail />
        </aside>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Type-check + test**

Run: `npx tsc --noEmit && npm run test`
Expected: no type errors; all tests pass.

- [ ] **Step 3: Manual smoke check**

Run: `make gen-vault` then `make dev` (vault defaults to `/tmp/chronos-5k`).
Expected: app opens; "Timeline" toolbar button switches the main surface to the canvas; bands/points/pills render; drag pans; wheel zooms; clicking a mark fills the Detail panel.

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx
git commit -m "feat(app): toolbar Library/Timeline view switch"
```

---

# Part D — The spike gate

### Task 16: Run the SD-8.3 spike gate and record the verdict

This task is **measurement + decision**, not TDD. It produces a committed record and a go/no-go on the `mode="clustered"` pivot.

**Files:**
- Create: `docs/superpowers/spikes/2026-06-13-m1-timeline-fps.md`

- [ ] **Step 1: Generate the 5k BCE vault**

```bash
make gen-vault   # writes 5000 events + entity/concept pools + problem files to /tmp/chronos-5k
```

- [ ] **Step 2: Add temporary instrumentation for the two compute budgets**

In `src/views/Timeline.tsx`, wrap the plan build to log its duration (remove before the final commit of this task):

```tsx
const plan = useMemo(() => {
  if (!(size.width > 0 && data)) return null;
  const t0 = performance.now();
  const p = buildRenderPlan(data.marks, vp);
  if (import.meta.env.DEV) console.log("pipeline ms:", (performance.now() - t0).toFixed(2), "marks:", data.marks.length);
  return p;
}, [data, vp, size.width]);
```

For the query budget, the `useTimeline` request time is visible in the browser devtools Network/Performance panel (Tauri webview → right-click → Inspect). Record the `query_timeline` round-trip at the century zoom level.

- [ ] **Step 3: Run the measurement protocol**

```bash
CHRONOS_VAULT=/tmp/chronos-5k make dev
```

At each of three zoom levels — **century-per-screen**, **decade-per-screen**, **year-per-screen** — do a sustained click-drag pan across the canvas for ~5 seconds and record:

| Metric | Budget (SD-8.3) | century | decade | year |
| --- | --- | --- | --- | --- |
| Sustained pan fps (overlay) | ≥ 60 | | | |
| `query_timeline` round-trip | < 30 ms | | | |
| `buildRenderPlan` per frame | < 16 ms | | | |

- [ ] **Step 4: Write the record `docs/superpowers/spikes/2026-06-13-m1-timeline-fps.md`**

```markdown
# M1 Timeline Spike — FPS Gate (SD-8.3)

**Date:** 2026-06-13
**Vault:** 5,000 events (BCE→2026), `make gen-vault` seed 1, `/tmp/chronos-5k`
**Hardware:** <fill in: CPU / GPU / OS / display refresh rate>
**Build:** `make dev` (dev profile), Tauri webview

## Budgets (SD-8.3)
- Sustained pan ≥ 60 fps
- `query_timeline` round-trip < 30 ms
- `bucket + cluster + lane-pack` < 16 ms per frame's data

## Results

| Metric | Budget | century | decade | year |
| --- | --- | --- | --- | --- |
| Sustained pan fps | ≥ 60 | <x> | <x> | <x> |
| query_timeline round-trip | < 30 ms | <x> | <x> | <x> |
| buildRenderPlan / frame | < 16 ms | <x> | <x> | <x> |

## Verdict

<PASS — frontend `raw` clustering meets all budgets; no Rust pivot needed. Proceed to Plan 3.>

— or —

<FAIL on <metric> at <zoom>. Per SD-2.1/SD-8.3 the next step is to move clustering to Rust behind
`mode="clustered"` (the `query_timeline` API already carries `mode`, so the contract is unchanged).
Scope that as a follow-up plan; the frontend pipeline stays as the render-only consumer.>

## Notes
<Observations: GC pauses, overlay DOM count at dense zoom, truncation hits (TimelineSlice.truncated), etc.>
```

Fill every `<...>` with real measurements and the actual verdict.

- [ ] **Step 5: Remove the temporary pipeline-timing log from `Timeline.tsx`**

Restore the `plan` `useMemo` to its Task 14 form (no `console.log`).

- [ ] **Step 6: Final suite + lint + commit**

```bash
npm run test
npx tsc --noEmit
git add docs/superpowers/spikes/2026-06-13-m1-timeline-fps.md src/views/Timeline.tsx
git commit -m "docs(spike): record M1 timeline fps gate results and verdict"
```

---

## Self-Review

**Spec coverage (SD-8.3 + roadmap):**
- Canvas 2D track + DOM overlay → Tasks 12, 14. ✓
- Lane-packed range bands, point marks, gradient fuzzy bands, cluster pills → Tasks 7, 6, 12. ✓
- DOM overlay labels + invisible hit targets → Task 14 (`.timeline-label`, `.timeline-hit`). ✓
- Hit-testing via binary search over x-sorted visible marks → Task 9; points proven x-sorted in Task 8. ✓
- Continuous log-scale days-per-pixel zoom, clamped → Task 2 (`clampDpp`, `zoomAt`). ✓
- Pan = drag/wheel; rAF redraws → Task 14. ✓
- Window quantized to zoom band so pans hit cache → Task 3 + Task 10 (`placeholderData`). ✓
- Pure `src/timeline/` pipeline, vitest-covered → Tasks 1-9, 12, 13. ✓
- Clustering rule (≈24 px buckets, > 3 marks → pill, click-to-zoom) → Tasks 5, 6, 14. ✓
- Spike exit criteria measured on 5k BCE vault → Task 16. ✓
- `mode` escape hatch preserved (frontend sends `"raw"`) → Task 10. ✓

**Known deferral (documented, not a gap):** SD-8.3's "`part_of` children collapse into the parent band" is **out of scope** for Plan 2. The `query_timeline` payload (`TimelineMark`) carries no parent/child link data, so collapse would require a payload extension. It is a tunable refinement, not a gate criterion — defer to a post-gate refinement plan. Flag this to the reviewer rather than silently skipping it.

**Type consistency:** `Viewport` (`centerDay`/`dpp`/`width`/`height`) is consistent across viewport.ts, bucket.ts, cluster.ts, lanePack.ts, render.ts, Timeline.tsx. `RenderPlan` (`bands`/`points`/`clusters`/`laneCount`) is produced in pipeline.ts and consumed identically in render.ts and the render test. `ViewportState` (store, `centerDay`/`dpp` only) is widened to `Viewport` in Timeline.tsx with measured width/height. `TimelineMark` fields (`sort_key`/`sort_key_end`/`ongoing`/`precision`/`circa`) match `src/bindings.ts` exactly.

**Placeholder scan:** No TBD/TODO; every code step is complete; all test constants are real, backend-anchored values.
