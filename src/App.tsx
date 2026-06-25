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
import { useDeleteLens, useLenses, useReindex, useSaveLens, useSearch, useTimelineExtent, useVaultInfo } from "./api/hooks";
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
  const setView = useUi((s) => s.setView);
  const timelineMode = useUi((s) => s.timelineMode);
  const setTimelineMode = useUi((s) => s.setTimelineMode);
  const viewport = useUi((s) => s.viewport);
  const setViewport = useUi((s) => s.setViewport);
  const theme = useUi((s) => s.theme);
  const showProblems = useUi((s) => s.showProblems);
  const toggleProblems = useUi((s) => s.toggleProblems);
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const select = useUi((s) => s.select);
  const openCreate = useUi((s) => s.openCreate);
  const editing = useUi((s) => s.editing);
  const timelineWidth = useUi((s) => s.timelineWidth);

  // `search` (ui.ts) also drives Library's instant client-side title filter —
  // that stays untouched. This box additionally debounces into a vault-wide
  // FTS dropdown (title/body/tags/aliases) so any view can jump straight to a node.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(search), 150);
    return () => clearTimeout(t);
  }, [search]);
  const { data: searchResults } = useSearch(debouncedQuery);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const showSearchResults = searchFocused && search.trim().length > 0;

  useEffect(() => {
    if (!showSearchResults) return;
    const handler = (e: MouseEvent) => {
      if (searchBoxRef.current?.contains(e.target as Node)) return;
      setSearchFocused(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSearchResults]);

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

  // Lens switcher (SD-8.6) — saves/restores the active view + timeline
  // viewport. `filters` is always empty for now: there's no tag/entity/concept
  // FilterBar yet to populate it from.
  const { data: lenses } = useLenses();
  const saveLens = useSaveLens();
  const deleteLens = useDeleteLens();
  const [showLensPicker, setShowLensPicker] = useState(false);
  const [savingLensName, setSavingLensName] = useState<string | null>(null);
  const lensPickerRef = useRef<HTMLDivElement>(null);
  const lensBtnRef = useRef<HTMLButtonElement>(null);

  const saveCurrentAsLens = (name: string) => {
    saveLens.mutate({
      name,
      filters: { tags: [], entities: [], concepts: [] },
      view,
      center_day: viewport.centerDay,
      dpp: viewport.dpp,
    });
  };
  const applyLens = (lens: NonNullable<typeof lenses>[number]) => {
    setView(lens.view as typeof view);
    if (lens.center_day != null && lens.dpp != null) {
      setViewport({ centerDay: lens.center_day, dpp: lens.dpp });
    }
  };

  const closeKindPicker = () => { setShowKindPicker(false); setPickerStep("kind"); };
  const closeLensPicker = () => { setShowLensPicker(false); setSavingLensName(null); };

  useEffect(() => {
    if (!showLensPicker) return;
    const handler = (e: MouseEvent) => {
      if (lensPickerRef.current?.contains(e.target as Node)) return;
      if (lensBtnRef.current?.contains(e.target as Node)) return;
      closeLensPicker();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showLensPicker]);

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
            <div ref={searchBoxRef} style={{ flex: 1, maxWidth: 420, position: "relative", display: "flex", alignItems: "center" }}>
              <span style={{ position: "absolute", left: 9, display: "flex", color: "var(--ink-3)", pointerEvents: "none" }}>
                <IconSearch size={12.5} />
              </span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={(e) => { if (e.key === "Escape") setSearchFocused(false); }}
                placeholder="Search nodes…"
                style={{
                  width: "100%", height: 28, padding: "0 10px 0 28px", border: "1px solid var(--line)",
                  borderRadius: 6, background: "var(--bg)", color: "var(--ink)", fontSize: 12.5, outline: "none", fontFamily: "inherit",
                }}
              />
              {showSearchResults && (
                <div style={{
                  position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 200,
                  background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8,
                  boxShadow: "0 12px 32px var(--shadow)", overflow: "hidden",
                }}>
                  {searchResults && searchResults.length > 0 ? (
                    searchResults.map((hit) => (
                      <div
                        key={hit.id}
                        onClick={() => { select(hit.id); setSearchFocused(false); }}
                        style={{
                          display: "flex", flexDirection: "column", gap: 2, padding: "8px 11px",
                          cursor: "pointer", borderBottom: "1px solid var(--line)",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <NodeGlyph kind={hit.kind} size={9} />
                          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {hit.title}
                          </span>
                        </div>
                        {hit.snippet && (
                          <div style={{ fontSize: 11, color: "var(--ink-3)", paddingLeft: 17, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {hit.snippet}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div style={{ padding: "10px 12px", fontSize: 12, color: "var(--ink-3)", fontStyle: "italic" }}>
                      No matches.
                    </div>
                  )}
                </div>
              )}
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
              <button
                ref={lensBtnRef}
                onClick={() => setShowLensPicker((v) => !v)}
                style={{ ...toolBtn, fontWeight: 600 }}
                title="Saved lenses"
              >
                Lenses
              </button>
              {showLensPicker && (
                <div ref={lensPickerRef} style={{
                  position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 200,
                  background: "var(--surface)", border: "1px solid var(--line)",
                  borderRadius: 10, boxShadow: "0 8px 28px var(--shadow)",
                  padding: 6, minWidth: 220,
                }}>
                  {(lenses ?? []).map((lens) => (
                    <div key={lens.name} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <button
                        onClick={() => { applyLens(lens); closeLensPicker(); }}
                        style={{
                          flex: 1, display: "flex", alignItems: "center", gap: 8,
                          padding: "7px 10px", border: "none", borderRadius: 7,
                          background: "transparent", cursor: "pointer",
                          color: "var(--ink)", fontSize: 13, fontWeight: 500,
                          fontFamily: "inherit", textAlign: "left",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        {lens.name}
                        <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--ink-3)" }}>{lens.view}</span>
                      </button>
                      <button
                        onClick={() => deleteLens.mutate(lens.name)}
                        title="Delete lens"
                        style={{ width: 22, height: 22, border: "none", borderRadius: 5, background: "transparent", color: "var(--ink-3)", cursor: "pointer", fontSize: 12 }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  {(lenses ?? []).length === 0 && (
                    <div style={{ padding: "7px 10px", fontSize: 12, color: "var(--ink-3)", fontStyle: "italic" }}>
                      No saved lenses.
                    </div>
                  )}
                  <div style={{ borderTop: "1px solid var(--line)", marginTop: 6, paddingTop: 6 }}>
                    {savingLensName === null ? (
                      <button
                        onClick={() => setSavingLensName("")}
                        style={{
                          width: "100%", padding: "7px 10px", border: "none", borderRadius: 7,
                          background: "transparent", cursor: "pointer", color: "var(--accent)",
                          fontSize: 13, fontWeight: 600, fontFamily: "inherit", textAlign: "left",
                        }}
                      >
                        + Save current as lens…
                      </button>
                    ) : (
                      <div style={{ display: "flex", gap: 6, padding: "4px 6px" }}>
                        <input
                          autoFocus
                          value={savingLensName}
                          onChange={(e) => setSavingLensName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && savingLensName.trim()) {
                              saveCurrentAsLens(savingLensName.trim());
                              closeLensPicker();
                            }
                            if (e.key === "Escape") setSavingLensName(null);
                          }}
                          placeholder="Lens name…"
                          style={{
                            flex: 1, height: 28, padding: "0 8px", border: "1px solid var(--line)",
                            borderRadius: 6, background: "var(--bg)", color: "var(--ink)", fontSize: 12.5, outline: "none", fontFamily: "inherit",
                          }}
                        />
                        <button
                          disabled={!savingLensName.trim()}
                          onClick={() => {
                            saveCurrentAsLens(savingLensName.trim());
                            closeLensPicker();
                          }}
                          style={{
                            height: 28, padding: "0 10px", border: "none", borderRadius: 6,
                            background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 600,
                            fontSize: 12, cursor: savingLensName.trim() ? "pointer" : "not-allowed",
                            opacity: savingLensName.trim() ? 1 : 0.5, fontFamily: "inherit",
                          }}
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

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

          {/* Content — Detail overlays the right edge (absolute) instead of sitting
              as a flex sibling, so opening/closing it never resizes the main view
              (which would jolt the Graph canvas's camera via its ResizeObserver). */}
          <div style={{ flex: 1, display: "flex", minHeight: 0, minWidth: 0, background: "var(--bg)", position: "relative" }}>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", position: "relative", minHeight: 0, minWidth: 0 }}>
              {view === "timeline" && <Timeline />}
              {view === "library" && <Library />}
              {view === "graph" && <GraphView />}
            </div>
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
