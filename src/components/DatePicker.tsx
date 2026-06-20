import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Precision = "day" | "month" | "year";
type ViewLevel = "day" | "month" | "year" | "decade";

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY_HEADERS = ["Su","Mo","Tu","We","Th","Fr","Sa"];
const VIEW_STACK: ViewLevel[] = ["day","month","year","decade"];

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  inputStyle?: React.CSSProperties;
}

interface Parsed { y: number; m: number | null; d: number | null; precision: Precision }

function parseValue(s: string): Parsed | null {
  if (!s) return null;
  const full = s.match(/^(-?\d{4})-(\d{2})-(\d{2})$/);
  if (full) return { y: +full[1], m: +full[2] - 1, d: +full[3], precision: "day" };
  const my = s.match(/^(-?\d{4})-(\d{2})$/);
  if (my) return { y: +my[1], m: +my[2] - 1, d: null, precision: "month" };
  const yr = s.match(/^(-?\d{4})$/);
  if (yr) return { y: +yr[1], m: null, d: null, precision: "year" };
  return null;
}

function pad2(n: number) { return String(Math.abs(n)).padStart(2, "0"); }
function fmtYear(y: number) {
  return y < 0 ? `-${String(Math.abs(y)).padStart(4, "0")}` : String(y).padStart(4, "0");
}
function buildValue(y: number, m: number | null, d: number | null): string {
  const ys = fmtYear(y);
  if (m === null) return ys;
  if (d === null) return `${ys}-${pad2(m + 1)}`;
  return `${ys}-${pad2(m + 1)}-${pad2(d)}`;
}

// ── Per-precision mask config ──────────────────────────────────────────────
const MASKS: Record<Precision, string> = {
  day:   "__-__-____",  // DD-MM-YYYY
  month: "__-____",     // MM-YYYY
  year:  "____",        // YYYY
};

// Digit-slot indices inside the mask string
const DIGIT_POS: Record<Precision, number[]> = {
  day:   [0, 1, 3, 4, 6, 7, 8, 9],
  month: [0, 1, 3, 4, 5, 6],
  year:  [0, 1, 2, 3],
};

const MAX_DIGITS: Record<Precision, number> = { day: 8, month: 6, year: 4 };

function digitsToMask(digits: string, prec: Precision): string {
  switch (prec) {
    case "day": {
      const d = digits.slice(0, 8);
      return [d[0]??'_', d[1]??'_', '-', d[2]??'_', d[3]??'_', '-', d[4]??'_', d[5]??'_', d[6]??'_', d[7]??'_'].join('');
    }
    case "month": {
      const d = digits.slice(0, 6);
      return [d[0]??'_', d[1]??'_', '-', d[2]??'_', d[3]??'_', d[4]??'_', d[5]??'_'].join('');
    }
    case "year": {
      const d = digits.slice(0, 4);
      return [d[0]??'_', d[1]??'_', d[2]??'_', d[3]??'_'].join('');
    }
  }
}

function valueToDisplay(v: string): string {
  if (!v) return "";
  const p = parseValue(v);
  if (!p) return "";
  switch (p.precision) {
    case "day": {
      const dd = pad2(p.d!); const mm = pad2(p.m! + 1); const yyyy = String(Math.abs(p.y)).padStart(4,"0");
      return `${dd}-${mm}-${yyyy}`;
    }
    case "month": {
      const mm = pad2(p.m! + 1); const yyyy = String(Math.abs(p.y)).padStart(4,"0");
      return `${mm}-${yyyy}`;
    }
    case "year":
      return String(Math.abs(p.y)).padStart(4, "0");
  }
}

function buildFromDigits(digits: string, prec: Precision): string | null {
  if (digits.length < MAX_DIGITS[prec]) return null;
  switch (prec) {
    case "day": {
      // digits = D D M M Y Y Y Y
      const v = `${digits.slice(4,8)}-${digits.slice(2,4)}-${digits.slice(0,2)}`;
      return parseValue(v) ? v : null;
    }
    case "month": {
      // digits = M M Y Y Y Y
      const v = `${digits.slice(2,6)}-${digits.slice(0,2)}`;
      return parseValue(v) ? v : null;
    }
    case "year": {
      const v = digits.slice(0, 4);
      return parseValue(v) ? v : null;
    }
  }
}

export function DatePicker({ value, onChange, placeholder, inputStyle }: Props) {
  const today = new Date();
  const [open, setOpen]           = useState(false);
  const [precision, setPrecision] = useState<Precision>(() => parseValue(value)?.precision ?? "day");
  const [view, setView]           = useState<ViewLevel>(() => parseValue(value)?.precision ?? "day");
  const [viewYear, setViewYear]   = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const containerRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const [draft, setDraft] = useState(() => valueToDisplay(value) || MASKS[parseValue(value)?.precision ?? "day"]);

  // Sync precision + draft when value changes externally (e.g. form hydration)
  useEffect(() => {
    const p = parseValue(value);
    const prec = p?.precision ?? "day";
    setPrecision(prec);
    setDraft(valueToDisplay(value) || MASKS[prec]);
  }, [value]);

  const parsed = parseValue(value);

  const handleOpen = () => {
    const p = parsed?.precision ?? "day";
    setPrecision(p);
    setView(p as ViewLevel);
    setViewYear(parsed?.y ?? today.getFullYear());
    setViewMonth(parsed?.m ?? today.getMonth());
    setOpen(true);
  };

  const handlePrecisionChange = (p: Precision) => {
    setPrecision(p);
    setView(p as ViewLevel);
    // Clear draft to new precision's empty mask; value stays until user picks
    setDraft(MASKS[p]);
  };

  const inputRef = useRef<HTMLInputElement>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      const cur = draft.replace(/[^0-9]/g, "");
      if (cur.length >= MAX_DIGITS[precision]) return;
      const next = cur + e.key;
      setDraft(digitsToMask(next, precision));
      const built = buildFromDigits(next, precision);
      if (built) onChange(built);
      const dpos = DIGIT_POS[precision];
      const cursorPos = dpos[next.length] ?? dpos[dpos.length - 1] + 1;
      requestAnimationFrame(() => inputRef.current?.setSelectionRange(cursorPos, cursorPos));
    } else if (e.key === "Backspace") {
      e.preventDefault();
      const cur = draft.replace(/[^0-9]/g, "");
      if (!cur) return;
      const next = cur.slice(0, -1);
      setDraft(next.length ? digitsToMask(next, precision) : MASKS[precision]);
      if (!next.length) onChange("");
      const dpos = DIGIT_POS[precision];
      const cursorPos = dpos[next.length] ?? 0;
      requestAnimationFrame(() => inputRef.current?.setSelectionRange(cursorPos, cursorPos));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData("text").replace(/[^0-9]/g, "").slice(0, MAX_DIGITS[precision]);
    if (!digits) return;
    setDraft(digitsToMask(digits, precision));
    const built = buildFromDigits(digits, precision);
    if (built) onChange(built);
  };

  const handleTextBlur = () => {
    const digits = draft.replace(/[^0-9]/g, "");
    if (!digits) { onChange(""); setDraft(MASKS[precision]); return; }
    const built = buildFromDigits(digits, precision);
    if (built) {
      setDraft(valueToDisplay(built) || MASKS[precision]);
      onChange(built);
    } else {
      setDraft(valueToDisplay(value) || MASKS[precision]);
    }
  };

  // Position portaled popover under input; flip up if it would overflow.
  useLayoutEffect(() => {
    if (!open || !containerRef.current) return;
    const r = containerRef.current.getBoundingClientRect();
    const POP_H = 320;
    const below = r.bottom + 6;
    const top = below + POP_H > window.innerHeight ? Math.max(8, r.top - POP_H - 6) : below;
    const left = Math.min(r.left, window.innerWidth - 274);
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (containerRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // ── navigation ──
  const zoomOut = () => {
    const idx = VIEW_STACK.indexOf(view);
    if (idx < VIEW_STACK.length - 1) setView(VIEW_STACK[idx + 1]);
  };
  const canZoomOut = VIEW_STACK.indexOf(view) < VIEW_STACK.length - 1;

  const prevPeriod = () => {
    if (view === "day")    { viewMonth === 0 ? (setViewMonth(11), setViewYear(y => y - 1)) : setViewMonth(m => m - 1); }
    if (view === "month")  setViewYear(y => y - 1);
    if (view === "year")   setViewYear(y => y - 10);
    if (view === "decade") setViewYear(y => y - 100);
  };
  const nextPeriod = () => {
    if (view === "day")    { viewMonth === 11 ? (setViewMonth(0), setViewYear(y => y + 1)) : setViewMonth(m => m + 1); }
    if (view === "month")  setViewYear(y => y + 1);
    if (view === "year")   setViewYear(y => y + 10);
    if (view === "decade") setViewYear(y => y + 100);
  };

  // ── grid data ──
  const decadeStart     = Math.floor(viewYear / 10) * 10;
  const yearGridItems   = Array.from({ length: 12 }, (_, i) => decadeStart - 1 + i);
  const centuryStart    = Math.floor(viewYear / 100) * 100;
  const decadeGridItems = Array.from({ length: 12 }, (_, i) => (centuryStart - 10) + i * 10);

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth  = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  // ── selection ──
  const pickDay = (day: number) => { onChange(buildValue(viewYear, viewMonth, day)); setOpen(false); };
  const pickMonth = (m: number) => {
    setViewMonth(m);
    if (precision === "month") { onChange(buildValue(viewYear, m, null)); setOpen(false); }
    else setView("day");
  };
  const pickYear = (y: number) => {
    setViewYear(y);
    if (precision === "year") { onChange(buildValue(y, null, null)); setOpen(false); }
    else setView("month");
  };
  const pickDecade = (ds: number) => { setViewYear(ds + 5); setView("year"); };

  // ── header ──
  const headerLabel = () => {
    if (view === "day")    return `${MONTHS_SHORT[viewMonth]} ${viewYear}`;
    if (view === "month")  return String(viewYear);
    if (view === "year")   return `${decadeStart}–${decadeStart + 9}`;
    return `${decadeGridItems[0]}s – ${decadeGridItems[11]}s`;
  };

  const h = (inputStyle?.height as number | undefined) ?? 40;
  const maskPlaceholder = placeholder ?? MASKS[precision];

  return (
    <div ref={containerRef} style={{ position: "relative", flex: 1 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={draft === MASKS[precision] ? "" : draft}
          placeholder={maskPlaceholder}
          onChange={() => {}}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={handleTextBlur}
          onFocus={(e) => {
            if (!draft || draft === MASKS[precision]) setDraft(MASKS[precision]);
            const digits = draft.replace(/[^0-9]/g, "");
            const dpos = DIGIT_POS[precision];
            const p = dpos[digits.length] ?? 0;
            requestAnimationFrame(() => e.target.setSelectionRange(p, p));
          }}
          style={{
            flex: 1, height: h, padding: "0 12px",
            border: "1px solid var(--line)", borderRadius: 9,
            background: "var(--bg)", color: "var(--ink)",
            fontSize: 14, fontFamily: "'JetBrains Mono', monospace",
            boxSizing: "border-box", outline: "none",
          }}
        />
        <button type="button" onClick={handleOpen} title="Pick from calendar" style={iconBtn(h, 36)}>
          <CalendarIcon />
        </button>
        {value && (
          <button type="button" onClick={() => { onChange(""); setDraft(""); }} title="Clear" style={iconBtn(h, 30)}>
            ✕
          </button>
        )}
      </div>

      {open && createPortal(
        <div ref={popRef} style={{
          position: "fixed", top: pos.top, left: pos.left, zIndex: 1000,
          width: 262, background: "var(--surface)", border: "1px solid var(--line)",
          borderRadius: 12, boxShadow: "0 12px 36px var(--shadow)", padding: 12,
        }}>
          {/* Precision selector */}
          <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
            {(["day","month","year"] as Precision[]).map(p => (
              <button key={p} type="button" onClick={() => handlePrecisionChange(p)} style={{
                flex: 1, height: 26,
                border: `1px solid ${precision === p ? "var(--accent)" : "var(--line)"}`,
                borderRadius: 6,
                background: precision === p ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--surface)",
                color: precision === p ? "var(--accent)" : "var(--ink-3)",
                fontWeight: precision === p ? 700 : 400, fontSize: 11,
                cursor: "pointer", fontFamily: "inherit",
              }}>
                {p === "day" ? "Full date" : p === "month" ? "Month" : "Year"}
              </button>
            ))}
          </div>

          {/* Nav bar */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8 }}>
            <button onClick={prevPeriod} style={navBtn}>‹</button>
            <button type="button" onClick={canZoomOut ? zoomOut : undefined}
              title={canZoomOut ? "Zoom out" : undefined}
              style={{
                flex: 1, height: 28, border: "none", borderRadius: 6,
                background: canZoomOut ? "var(--surface-2)" : "transparent",
                color: "var(--ink)", fontWeight: 700, fontSize: 13,
                cursor: canZoomOut ? "pointer" : "default", fontFamily: "inherit",
              }}>
              {headerLabel()}
            </button>
            <button onClick={nextPeriod} style={navBtn}>›</button>
          </div>

          {/* DAY grid */}
          {view === "day" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 1, marginBottom: 2 }}>
                {DAY_HEADERS.map(h => (
                  <div key={h} style={{ textAlign: "center", fontSize: 10, color: "var(--ink-3)", fontWeight: 600, padding: "2px 0" }}>{h}</div>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 1 }}>
                {cells.map((day, i) => {
                  if (!day) return <div key={`_${i}`} />;
                  const isSel = parsed?.precision === "day" && parsed.y === viewYear && parsed.m === viewMonth && parsed.d === day;
                  const isTod = today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === day;
                  return (
                    <button key={day} type="button" onClick={() => pickDay(day)} style={{
                      height: 30, border: "none", borderRadius: 6, cursor: "pointer",
                      fontFamily: "inherit", fontSize: 12,
                      background: isSel ? "var(--accent)" : isTod ? "var(--surface-2)" : "transparent",
                      color: isSel ? "var(--accent-ink)" : "var(--ink)",
                      fontWeight: isSel ? 700 : 400,
                      outline: isTod && !isSel ? "1px solid var(--line)" : "none",
                    }}>{day}</button>
                  );
                })}
              </div>
            </>
          )}

          {/* MONTH grid */}
          {view === "month" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
              {MONTHS_SHORT.map((name, m) => {
                const isSel = parsed && parsed.y === viewYear && parsed.m === m && parsed.precision !== "year";
                const isCur = today.getFullYear() === viewYear && today.getMonth() === m;
                return (
                  <button key={name} type="button" onClick={() => pickMonth(m)} style={{
                    height: 34,
                    border: isSel ? "none" : isCur ? "1px solid var(--line)" : "1px solid transparent",
                    borderRadius: 7,
                    background: isSel ? "var(--accent)" : "transparent",
                    color: isSel ? "var(--accent-ink)" : "var(--ink)",
                    fontWeight: isSel ? 700 : 400, fontSize: 12,
                    cursor: "pointer", fontFamily: "inherit",
                  }}>{name}</button>
                );
              })}
            </div>
          )}

          {/* YEAR grid */}
          {view === "year" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
              {yearGridItems.map(y => {
                const isOuter = y < decadeStart || y > decadeStart + 9;
                const isSel   = parsed?.y === y && parsed.precision === "year";
                const isCur   = today.getFullYear() === y;
                return (
                  <button key={y} type="button" onClick={() => pickYear(y)} style={{
                    height: 30,
                    border: isSel ? "none" : isCur ? "1px solid var(--line)" : "1px solid transparent",
                    borderRadius: 6,
                    background: isSel ? "var(--accent)" : "transparent",
                    color: isSel ? "var(--accent-ink)" : isOuter ? "var(--ink-3)" : "var(--ink)",
                    fontWeight: isSel ? 700 : 400, fontSize: 12,
                    cursor: "pointer", fontFamily: "inherit",
                  }}>{y}</button>
                );
              })}
            </div>
          )}

          {/* DECADE grid */}
          {view === "decade" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
              {decadeGridItems.map(ds => {
                const isOuter = ds < centuryStart || ds >= centuryStart + 100;
                const isCur   = ds <= today.getFullYear() && today.getFullYear() < ds + 10;
                const isSel   = parsed && ds <= parsed.y && parsed.y < ds + 10;
                return (
                  <button key={ds} type="button" onClick={() => pickDecade(ds)} style={{
                    height: 34,
                    border: isSel ? "none" : isCur ? "1px solid var(--line)" : "1px solid transparent",
                    borderRadius: 7,
                    background: isSel ? "color-mix(in srgb, var(--accent) 20%, transparent)" : "transparent",
                    color: isOuter ? "var(--ink-3)" : "var(--ink)",
                    fontWeight: isSel ? 700 : 400, fontSize: 12,
                    cursor: "pointer", fontFamily: "inherit",
                  }}>{ds}s</button>
                );
              })}
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="2.5" width="12" height="10.5" rx="1.5" />
      <line x1="1" y1="6" x2="13" y2="6" />
      <line x1="4.5" y1="1" x2="4.5" y2="4" />
      <line x1="9.5" y1="1" x2="9.5" y2="4" />
    </svg>
  );
}

const navBtn: React.CSSProperties = {
  width: 28, height: 28, border: "1px solid var(--line)", borderRadius: 7,
  background: "var(--surface)", color: "var(--ink)", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
  fontSize: 16, fontFamily: "inherit",
};

function iconBtn(h: number, w: number): React.CSSProperties {
  return {
    flexShrink: 0, height: h, width: w,
    border: "1px solid var(--line)", borderRadius: 9,
    background: "var(--surface)", color: "var(--ink-2)",
    cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
    fontSize: 13, fontFamily: "inherit",
  };
}
