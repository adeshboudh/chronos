import { useEffect } from "react";
import { Library } from "./views/Library";
import { Timeline } from "./views/Timeline";
import { Detail } from "./views/Detail";
import { ProblemsPanel } from "./components/ProblemsPanel";
import { EditModal } from "./components/EditModal";
import { useReindex, useProblems } from "./api/hooks";
import { useUi } from "./stores/ui";
import { zoomAt } from "./timeline/viewport";
import type { Viewport } from "./timeline/types";

export default function App() {
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const theme = useUi((s) => s.theme);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const showProblems = useUi((s) => s.showProblems);
  const toggleProblems = useUi((s) => s.toggleProblems);
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const openCreate = useUi((s) => s.openCreate);
  const editing = useUi((s) => s.editing);

  const reindex = useReindex();
  const { data: problems } = useProblems();
  const problemCount = problems?.length ?? 0;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const zoomIn = () => {
    const vp: Viewport = { ...viewport, width: 1000, height: 600 };
    const next = zoomAt(vp, 1 / 1.3, 500);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };
  const zoomOut = () => {
    const vp: Viewport = { ...viewport, width: 1000, height: 600 };
    const next = zoomAt(vp, 1.3, 500);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };
  const pxPerYear = 365.25 / viewport.dpp;
  const zoomLabel = pxPerYear >= 1 ? `${Math.round(pxPerYear)} px/yr` : `${pxPerYear.toFixed(1)} px/yr`;

  return (
    <div style={{ height: "100vh", width: "100vw", display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--bg)", color: "var(--ink)" }}>
      {/* Header */}
      <header style={{
        height: 54, flexShrink: 0, display: "flex", alignItems: "center", gap: 18,
        padding: "0 16px", borderBottom: "1px solid var(--line)", background: "var(--surface)", zIndex: 20,
      }}>
        {/* Logo + vault name */}
        <div style={{ display: "flex", alignItems: "center", gap: 9, flexShrink: 0 }}>
          <div style={{ width: 10, height: 10, background: "var(--accent)", transform: "rotate(45deg)", borderRadius: 2 }} />
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.02em" }}>Chronos</span>
          <span style={{
            fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-3)",
            padding: "3px 8px", border: "1px solid var(--line)", borderRadius: 6, marginLeft: 2,
          }}>
            my-vault
          </span>
        </div>

        {/* View switcher */}
        <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 8, padding: 3, gap: 2, flexShrink: 0 }}>
          {(["timeline", "library"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              style={{
                height: 28, padding: "0 14px", border: "none", borderRadius: 6, cursor: "pointer",
                background: view === v ? "var(--surface)" : "transparent",
                color: view === v ? "var(--ink)" : "var(--ink-2)",
                fontWeight: view === v ? 700 : 500, fontSize: 13, fontFamily: "inherit",
              }}
            >
              {v.charAt(0).toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>

        {/* Search */}
        <div style={{ flex: 1, maxWidth: 440, position: "relative", display: "flex", alignItems: "center" }}>
          <span style={{ position: "absolute", left: 12, fontSize: 14, color: "var(--ink-3)", pointerEvents: "none" }}>⌕</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search nodes, claims, sources…"
            style={{
              width: "100%", height: 36, padding: "0 12px 0 32px", border: "1px solid var(--line)",
              borderRadius: 9, background: "var(--bg)", color: "var(--ink)", fontSize: 13, outline: "none", fontFamily: "inherit",
            }}
          />
        </div>

        <div style={{ flex: 1 }} />

        {/* Zoom controls (timeline only) */}
        {view === "timeline" && (
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-3)", marginRight: 4 }}>{zoomLabel}</span>
            {[{ label: "–", action: zoomOut }, { label: "Fit", action: () => {} }, { label: "+", action: zoomIn }].map(({ label, action }) => (
              <button key={label} onClick={action} style={iconBtnStyle}>{label}</button>
            ))}
          </div>
        )}

        {/* Problems button */}
        <button
          onClick={toggleProblems}
          style={{ ...iconBtnStyle, gap: 8, color: "var(--ink-2)", fontSize: 13 }}
        >
          ▲ Problems
          {problemCount > 0 && (
            <span style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: 11,
              background: "var(--c-claim)", color: "#fff", borderRadius: 9, padding: "1px 7px", fontWeight: 600,
            }}>
              {problemCount}
            </span>
          )}
        </button>

        {/* New node */}
        <button
          onClick={() => openCreate("event")}
          style={{
            height: 34, padding: "0 14px", border: "none", borderRadius: 9,
            background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 600, fontSize: 13, cursor: "pointer",
          }}
        >
          + New node
        </button>

        {/* Theme toggle */}
        <button onClick={toggleTheme} style={iconBtnStyle}>
          {theme === "light" ? "☽" : "☀"}
        </button>

        {/* Reindex (dev convenience) */}
        <button
          onClick={() => reindex.mutate()}
          disabled={reindex.isPending}
          style={{ ...iconBtnStyle, fontSize: 11, color: "var(--ink-3)" }}
        >
          {reindex.isPending ? "…" : "⟳"}
        </button>
      </header>

      {/* Workspace */}
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <main style={{ flex: 1, position: "relative", minWidth: 0, background: "var(--bg)" }}>
          {view === "timeline" ? <Timeline /> : <Library />}
        </main>
        <Detail />
      </div>

      {/* Problems panel */}
      {showProblems && <ProblemsPanel onClose={toggleProblems} />}

      {/* Edit modal */}
      {editing && <EditModal />}
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  height: 34, minWidth: 34, padding: "0 10px", border: "1px solid var(--line)",
  borderRadius: 9, background: "var(--surface)", color: "var(--ink)", fontSize: 15,
  cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center",
  gap: 6, fontFamily: "inherit",
};
