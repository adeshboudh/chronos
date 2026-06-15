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

export function DatePicker({ value, onChange, placeholder, inputStyle }: Props) {
  const today = new Date();
  const [open, setOpen]           = useState(false);
  const [precision, setPrecision] = useState<Precision>("day");
  const [view, setView]           = useState<ViewLevel>("day");
  const [viewYear, setViewYear]   = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const containerRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  // Local text draft — user may type an incomplete or invalid string mid-edit.
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  const parsed = parseValue(value);

  const handleOpen = () => {
    const p = parsed?.precision ?? "day";
    setPrecision(p);
    setView(p as ViewLevel);
    setViewYear(parsed?.y ?? today.getFullYear());
    setViewMonth(parsed?.m ?? today.getMonth());
    setOpen(true);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setDraft(v);
    if (parseValue(v)) onChange(v);
  };

  const handleTextBlur = () => {
    if (!draft) { onChange(""); return; }
    const p = parseValue(draft);
    if (p) {
      const norm = buildValue(p.y, p.m, p.d);
      setDraft(norm);
      onChange(norm);
    } else {
      // Revert to last valid value
      setDraft(value);
    }
  };

  // Position the portaled popover under the input; flip up if it would overflow.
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
  const decadeStart    = Math.floor(viewYear / 10) * 10;
  const yearGridItems  = Array.from({ length: 12 }, (_, i) => decadeStart - 1 + i);
  const centuryStart   = Math.floor(viewYear / 100) * 100;
  const decadeGridItems = Array.from({ length: 12 }, (_, i) => (centuryStart - 10) + i * 10);

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth  = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  // ── selection ──
  const pickDay = (day: number) => {
    onChange(buildValue(viewYear, viewMonth, day));
    setOpen(false);
  };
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

  return (
    <div ref={containerRef} style={{ position: "relative", flex: 1 }}>
      <div style={{ display: "flex", gap: 6 }}>
        {/* Text input — direct typing, placeholder shows the expected format */}
        <input
          type="text"
          value={draft}
          onChange={handleTextChange}
          onBlur={handleTextBlur}
          placeholder={placeholder ?? "YYYY-MM-DD"}
          style={{
            flex: 1,
            height: h,
            padding: "0 12px",
            border: "1px solid var(--line)",
            borderRadius: 9,
            background: "var(--bg)",
            color: "var(--ink)",
            fontSize: 14,
            fontFamily: "'JetBrains Mono', monospace",
            boxSizing: "border-box",
            outline: "none",
          }}
        />
        {/* Calendar picker trigger */}
        <button
          type="button"
          onClick={handleOpen}
          title="Pick from calendar"
          style={iconBtn(h, 36)}
        >
          <CalendarIcon />
        </button>
        {/* Clear */}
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
              <button key={p} type="button"
                onClick={() => { setPrecision(p); setView(p as ViewLevel); }}
                style={{
                  flex: 1, height: 26,
                  border: `1px solid ${precision === p ? "var(--accent)" : "var(--line)"}`,
                  borderRadius: 6,
                  background: precision === p ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--surface)",
                  color: precision === p ? "var(--accent)" : "var(--ink-3)",
                  fontWeight: precision === p ? 700 : 400, fontSize: 11,
                  cursor: "pointer", fontFamily: "inherit",
                }}
              >
                {p === "day" ? "Full date" : p === "month" ? "Month" : "Year"}
              </button>
            ))}
          </div>

          {/* Nav bar — shared across all views */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8 }}>
            <button onClick={prevPeriod} style={navBtn}>‹</button>
            <button
              type="button"
              onClick={canZoomOut ? zoomOut : undefined}
              title={canZoomOut ? "Zoom out" : undefined}
              style={{
                flex: 1, height: 28, border: "none", borderRadius: 6,
                background: canZoomOut ? "var(--surface-2)" : "transparent",
                color: "var(--ink)", fontWeight: 700, fontSize: 13,
                cursor: canZoomOut ? "pointer" : "default", fontFamily: "inherit",
              }}
            >
              {headerLabel()}
            </button>
            <button onClick={nextPeriod} style={navBtn}>›</button>
          </div>

          {/* ── DAY grid ── */}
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

          {/* ── MONTH grid ── */}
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

          {/* ── YEAR grid ── */}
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

          {/* ── DECADE grid ── */}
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
