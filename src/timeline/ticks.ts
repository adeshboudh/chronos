import type { Viewport } from "./types";
import { dayToX, xToDay } from "./viewport";

export interface Tick {
  year: number;
  x: number;
  major: boolean;
  label: string;
}

const YEAR_STEPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000];
const MIN_PX_BETWEEN_TICKS = 1;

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
  let step = YEAR_STEPS[0];
  for (const s of YEAR_STEPS) {
    if (s * pxPerYear >= MIN_PX_BETWEEN_TICKS) {
      step = s;
      break;
    }
  }

  const leftYear = dayToYear(xToDay(0, vp));
  const rightYear = dayToYear(xToDay(vp.width, vp));
  const startYear = Math.ceil(leftYear / step) * step;

  const majorEvery = step < 10 ? step * 5 : step * 2;

  const ticks: Tick[] = [];
  for (let y = startYear; y <= rightYear + step; y += step) {
    const x = dayToX(yearToDay(y), vp);
    if (x < -2 || x > vp.width + 2) continue;
    ticks.push({
      year: y,
      x,
      major: y % majorEvery === 0,
      label: formatYear(y),
    });
  }
  return ticks;
}
