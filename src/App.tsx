import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-dialog";
import { Library } from "./views/Library";
import { Timeline } from "./views/Timeline";
import { GraphView } from "./views/GraphView";
import { Detail } from "./views/Detail";
import { VaultPicker } from "./views/VaultPicker";
import { ProblemsPanel } from "./components/ProblemsPanel";
import { EditModal } from "./components/EditModal";
import { ThemeToggle } from "./components/ThemeToggle";
import { Titlebar } from "./components/Titlebar";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { useReindex, useTimelineExtent, useVaultInfo } from "./api/hooks";
import { commands } from "./api/client";
import { useUi } from "./stores/ui";
import { NodeGlyph } from "./components/NodeGlyph";
import { IconPlus, IconRefresh, IconSearch, IconMinus, IconChevronLeft } from "./components/icons";
import { zoomAt, clampDpp, clampFuture } from "./timeline/viewport";
import type { Viewport } from "./timeline/types";
import type { EditingKind } from "./stores/ui";

const KINDS: { kind: EditingKind; label: string }[] = [
  { kind: "event",    label: "Event" },
  { kind: "document", label: "Document" },
  { kind: "entity",   label: "Entity" },
  { kind: "concept",  label: "Concept" },
  { kind: "claim",    label: "Claim" },
];

const ENTITY_TYPES = [
  { type: "person",      label: "Person" },
  { type: "org",         label: "Organization" },
  { type: "place",       label: "Place" },
  { type: "product",     label: "Product" },
  { type: "party",       label: "Party" },
  { type: "institution", label: "Institution" },
];

export default function App() {
  const view = useUi((s) => s.view);
  const timelineMode = useUi((s) => s.timelineMode);
  const setTimelineMode = useUi((s) => s.setTimelineMode);
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const theme = useUi((s) => s.theme);
  const showProblems = useUi((s) => s.showProblems);
  const toggleProblems = useUi((s) => s.toggleProblems);
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const openCreate = useUi((s) => s.openCreate);
  const editing = useUi((s) => s.editing);
  const timelineWidth = useUi((s) => s.timelineWidth);

  const qc = useQueryClient();
  const { data: vaultInfo, isLoading: vaultLoading } = useVaultInfo();
  const getExtent = useTimelineExtent();
  const reindex = useReindex();

  // Layout effect (not passive): the attribute must land in the commit phase so
  // child passive effects — notably Timeline's canvas color sampling, which reads
  // getComputedStyle — see the new theme. Passive effects run child→parent, so a
  // useEffect here would apply the attribute AFTER Timeline already sampled the
  // stale theme, leaving the canvas one theme behind until the next redraw.
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const zoomBy = (factor: number) => {
    const width = timelineWidth || 1000;
    const vp: Viewport = { ...viewport, width, height: 600 };
    const next = zoomAt(vp, factor, width / 2);
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };
  const zoomIn = () => zoomBy(1 / 1.3);
  const zoomOut = () => zoomBy(1.3);
  const fitAll = async () => {
    const ext = await getExtent();
    if (!ext) return; // no dated nodes — nothing to frame
    const width = timelineWidth || 1000;
    const pad = (ext.max - ext.min) * 0.05 + 365.25;
    const lo = ext.min - pad;
    const hi = ext.max + pad;
    const dpp = clampDpp((hi - lo) / width, width);
    const next = clampFuture({ centerDay: (lo + hi) / 2, dpp, width, height: 600 });
    setViewport({ centerDay: next.centerDay, dpp: next.dpp });
  };
  const pxPerYear = 365.25 / viewport.dpp;
  const zoomLabel = pxPerYear >= 1 ? `${Math.round(pxPerYear)} px/yr` : `${pxPerYear.toFixed(1)} px/yr`;

  const switchVault = async () => {
    const selected = await open({ directory: true, multiple: false, title: "Switch Vault" });
    if (!selected) return;
    const path = typeof selected === "string" ? selected : (selected as string[])[0];
    const result = await commands.openVault(path);
    if (result.status === "ok") qc.invalidateQueries();
  };

  const [showKindPicker, setShowKindPicker] = useState(false);
  const [pickerStep, setPickerStep] = useState<"kind" | "entityType">("kind");
  const kindPickerRef = useRef<HTMLDivElement>(null);
  const newBtnRef = useRef<HTMLButtonElement>(null);

  const closeKindPicker = () => { setShowKindPicker(false); setPickerStep("kind"); };

  useEffect(() => {
    if (!showKindPicker) return;
    const handler = (e: MouseEvent) => {
      if (kindPickerRef.current?.contains(e.target as Node)) return;
      if (newBtnRef.current?.contains(e.target as Node)) return;
      closeKindPicker();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showKindPicker]);


  if (vaultLoading) {
    return (
      <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg)", color: "var(--ink-3)", fontSize: 14 }}>
        Loading…
      </div>
    );
  }

  if (!vaultInfo) {
    return <VaultPicker onVaultOpened={() => qc.invalidateQueries()} />;
  }

  return (
    <div style={{ height: "100vh", width: "100vw", display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--bg)", color: "var(--ink)" }}>
      <Titlebar vaultName={vaultInfo.name} />

      {/* Body: sidebar + workspace */}
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <Sidebar onSwitchVault={switchVault} />

        <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          {/* Toolbar */}
          <div style={{
            height: 42, flexShrink: 0, display: "flex", alignItems: "center", gap: 10,
            padding: "0 12px", borderBottom: "1px solid var(--line)", background: "var(--surface)",
          }}>
            {/* Search */}
            <div style={{ flex: 1, maxWidth: 420, position: "relative", display: "flex", alignItems: "center" }}>
              <span style={{ position: "absolute", left: 9, display: "flex", color: "var(--ink-3)", pointerEvents: "none" }}>
                <IconSearch size={12.5} />
              </span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search nodes…"
                style={{
                  width: "100%", height: 28, padding: "0 10px 0 28px", border: "1px solid var(--line)",
                  borderRadius: 6, background: "var(--bg)", color: "var(--ink)", fontSize: 12.5, outline: "none", fontFamily: "inherit",
                }}
              />
            </div>

            <div style={{ flex: 1 }} />

            {view === "timeline" && (
              <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 6, padding: 2, gap: 2 }}>
                {(["stream", "tracks"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setTimelineMode(m)}
                    style={{
                      height: 24, padding: "0 11px", border: "none", borderRadius: 5, cursor: "pointer",
                      background: timelineMode === m ? "var(--surface)" : "transparent",
                      color: timelineMode === m ? "var(--ink)" : "var(--ink-2)",
                      fontWeight: timelineMode === m ? 700 : 500, fontSize: 12, fontFamily: "inherit",
                    }}
                  >
                    {m.charAt(0).toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>
            )}

            {view === "timeline" && (
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5, color: "var(--ink-3)", marginRight: 2 }}>{zoomLabel}</span>
                <button onClick={zoomOut} style={{ ...toolBtn, display: "flex", alignItems: "center", justifyContent: "center" }} title="Zoom out">
                  <IconMinus size={12} />
                </button>
                <button onClick={fitAll} style={toolBtn}>Fit</button>
                <button onClick={zoomIn} style={{ ...toolBtn, display: "flex", alignItems: "center", justifyContent: "center" }} title="Zoom in">
                  <IconPlus size={12} />
                </button>
              </div>
            )}

            <div style={{ position: "relative" }}>
              <button ref={newBtnRef} onClick={() => setShowKindPicker((v) => !v)} style={{
                height: 28, padding: "0 12px", border: "none", borderRadius: 6,
                background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 600, fontSize: 12.5, cursor: "pointer",
                display: "flex", alignItems: "center", gap: 6,
              }}>
                <IconPlus size={13} />
                New
              </button>
              {showKindPicker && (
                <div ref={kindPickerRef} style={{
                  position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 200,
                  background: "var(--surface)", border: "1px solid var(--line)",
                  borderRadius: 10, boxShadow: "0 8px 28px var(--shadow)",
                  padding: 6, minWidth: 172,
                }}>
                  {pickerStep === "kind" && KINDS.map(({ kind, label }) => (
                    <button
                      key={kind}
                      onClick={() => {
                        if (kind === "entity") { setPickerStep("entityType"); return; }
                        closeKindPicker(); openCreate(kind);
                      }}
                      style={{
                        display: "flex", alignItems: "center", gap: 9,
                        width: "100%", padding: "7px 10px",
                        border: "none", borderRadius: 7,
                        background: "transparent", cursor: "pointer",
                        color: "var(--ink)", fontSize: 13, fontWeight: 500,
                        fontFamily: "inherit", textAlign: "left",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      <NodeGlyph kind={kind} size={10} />
                      <span style={{ color: `var(--c-${kind})`, fontWeight: 600 }}>{label}</span>
                      {kind === "entity" && <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--ink-3)" }}>›</span>}
                    </button>
                  ))}
                  {pickerStep === "entityType" && (
                    <>
                      <button
                        onClick={() => setPickerStep("kind")}
                        style={{
                          display: "flex", alignItems: "center", gap: 6,
                          width: "100%", padding: "6px 10px", marginBottom: 2,
                          border: "none", borderRadius: 7, background: "transparent",
                          cursor: "pointer", color: "var(--ink-3)", fontSize: 12,
                          fontFamily: "inherit", textAlign: "left",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <IconChevronLeft size={11} /> <NodeGlyph kind="entity" size={9} />
                        <span style={{ color: "var(--c-entity)", fontWeight: 600 }}>Entity type</span>
                      </button>
                      <div style={{ height: 1, background: "var(--line)", margin: "2px 6px 4px" }} />
                      {ENTITY_TYPES.map(({ type, label }) => (
                        <button
                          key={type}
                          onClick={() => { closeKindPicker(); openCreate("entity", type); }}
                          style={{
                            display: "flex", alignItems: "center", gap: 9,
                            width: "100%", padding: "7px 10px",
                            border: "none", borderRadius: 7, background: "transparent",
                            cursor: "pointer", color: "var(--ink)", fontSize: 13, fontWeight: 500,
                            fontFamily: "inherit", textAlign: "left",
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        >
                          {label}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            <ThemeToggle />

            <button onClick={() => reindex.mutate()} disabled={reindex.isPending} style={{ ...toolBtn, color: "var(--ink-3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {reindex.isPending ? "…" : <IconRefresh size={13} />}
            </button>
          </div>

          {/* Content — Detail floats as an overlay so it never squeezes the canvas */}
          <div style={{ flex: 1, position: "relative", minHeight: 0, minWidth: 0, background: "var(--bg)" }}>
            {view === "timeline" && <Timeline />}
            {view === "library" && <Library />}
            {view === "graph" && <GraphView />}
            <Detail />
          </div>
        </main>
      </div>

      <StatusBar vaultPath={vaultInfo.path} zoomLabel={zoomLabel} />

      {showProblems && <ProblemsPanel onClose={toggleProblems} />}
      {editing && <EditModal />}
    </div>
  );
}

const toolBtn: React.CSSProperties = {
  height: 28, minWidth: 28, padding: "0 8px", border: "1px solid var(--line)",
  borderRadius: 6, background: "var(--surface)", color: "var(--ink)", fontSize: 13,
  cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center",
  gap: 5, fontFamily: "inherit",
};
