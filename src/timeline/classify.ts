import type { TimelineMark } from "./types";

/** A mark renders as a band when it covers a span, or when its range is open-ended. */
export const isSpan = (m: TimelineMark): boolean => m.ongoing || m.sort_key_end > m.sort_key;

/** A mark renders with soft/gradient styling when it is approximate or low-precision. */
export const isFuzzy = (m: TimelineMark): boolean =>
  m.circa || (m.precision !== null && m.precision !== "day");
