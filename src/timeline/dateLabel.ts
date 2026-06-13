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
