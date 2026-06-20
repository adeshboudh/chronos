import type { Viewport } from "./types";
import { dayToX, xToDay } from "./viewport";

export interface Tick {
  year: number;
  x: number;
  major: boolean;
  label: string;
  opacity: number; // 0..1 — sub-ticks fade in/out across zoom for smooth transitions
}

const YEAR_STEPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000];
// Primary ticks aim for >= TARGET_PX apart. The next-finer level fades in over
// [FADE_LO, TARGET_PX] px of spacing, so lines/labels appear and vanish smoothly
// instead of popping when the step changes.
const TARGET_PX = 78;
const FADE_LO = 34;

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

function yearToDay(year: number): number {
  return (year - 1970) * 365.25;
}

function dayToYear(day: number): number {
  return day / 365.25 + 1970;
}

function formatYear(year: number): string {
  if (year <= 0) return `${1 - year} BC`;
  return String(year);
}

export function buildTicks(vp: Viewport): Tick[] {
  if (vp.width <= 0) return [];

  const pxPerYear = 365.25 / vp.dpp;

  // Primary step: smallest YEAR_STEP whose spacing clears TARGET_PX.
  let primaryIdx = YEAR_STEPS.length - 1;
  for (let i = 0; i < YEAR_STEPS.length; i++) {
    if (YEAR_STEPS[i] * pxPerYear >= TARGET_PX) {
      primaryIdx = i;
      break;
    }
  }
  const step = YEAR_STEPS[primaryIdx];

  // Next-finer level (if any): emitted faded, ramping with its own spacing.
  const subStep = primaryIdx > 0 ? YEAR_STEPS[primaryIdx - 1] : 0;
  const subSpacing = subStep * pxPerYear;
  // Cap at 0.55 so sub-ticks never reach primary prominence at transition boundaries.
  const subOpacity = subStep
    ? Math.max(0, Math.min(0.55, (subSpacing - FADE_LO) / (TARGET_PX - FADE_LO)))
    : 0;

  // Sub-ticks only contribute when visible; otherwise draw primaries alone.
  const drawSub = subStep > 0 && subOpacity > 0;
  // Iterate on the gcd so both levels land exactly (2.5x ratios don't divide).
  const grid = drawSub ? gcd(step, subStep) : step;

  const majorEvery = step < 10 ? step * 5 : step * 2;

  const leftYear = dayToYear(xToDay(0, vp));
  const rightYear = dayToYear(xToDay(vp.width, vp));
  const startYear = Math.ceil(leftYear / grid) * grid;

  const ticks: Tick[] = [];
  for (let y = startYear; y <= rightYear + grid; y += grid) {
    const isPrimary = y % step === 0;
    // With grid = gcd, some y are neither primary nor sub — skip them.
    if (!isPrimary && (!drawSub || y % subStep !== 0)) continue;
    const x = dayToX(yearToDay(y), vp);
    if (x < -2 || x > vp.width + 2) continue;
    ticks.push({
      year: y,
      x,
      major: isPrimary && y % majorEvery === 0,
      label: formatYear(y),
      opacity: isPrimary ? 1 : subOpacity,
    });
  }
  return ticks;
}
