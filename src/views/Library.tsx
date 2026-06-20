import { useState, useRef, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useListNodes } from "../api/hooks";
import { useUi } from "../stores/ui";
import { NodeGlyph } from "../components/NodeGlyph";

// grid metrics — kept in sync with the inline styles below
const CARD_MIN = 280;
const GRID_GAP = 12;
const GRID_PAD = 20;

const ALL_KINDS = ["event", "document", "entity", "concept", "claim"] as const;
type Kind = typeof ALL_KINDS[number];
const KIND_LABELS: Record<Kind, string> = {
  event: "Event", document: "Document", entity: "Entity", concept: "Concept", claim: "Claim",
};
const SORT_OPTIONS = [
  { key: "date", label: "Date" },
  { key: "title", label: "Title" },
] as const;
type SortKey = "date" | "title";

export function Library() {
  const kind = useUi((s) => s.libraryKind) ?? undefined;
  const setLibraryKind = useUi((s) => s.setLibraryKind);
  const setKind = (k: Kind | undefined) => setLibraryKind(k ?? null);
  const [sort, setSort] = useState<SortKey>("date");
  const { data: allData } = useListNodes(undefined);
  const { data: filteredData, isLoading, error } = useListNodes(kind);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const search = useUi((s) => s.search);

  const counts: Record<string, number> = { all: allData?.total ?? 0 };
  ALL_KINDS.forEach((k) => {
    counts[k] = allData?.items.filter((n) => n.kind === k).length ?? 0;
  });

  const q = search.trim().toLowerCase();
  let items = filteredData?.items ?? [];
  if (q) items = items.filter((n) => n.title.toLowerCase().includes(q));
  if (sort === "title") items = [...items].sort((a, b) => a.title.localeCompare(b.title));

  // ── Row virtualization (perf #4) ──────────────────────────────────────────
  // Responsive grid → track column count from the scroll container's width,
  // then virtualize ROWS (each holds `cols` cards). Keeps the DOM to ~visible
  // rows even on a 5k-node vault.
  const parentRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(1);
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const recompute = () => {
      const w = el.clientWidth - GRID_PAD * 2;
      setCols(Math.max(1, Math.floor((w + GRID_GAP) / (CARD_MIN + GRID_GAP))));
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rowCount = Math.ceil(items.length / cols);
  const rowVirt = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 96 + GRID_GAP,
    overscan: 6,
  });

  const chipBtnStyle = (active: boolean): React.CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 7, height: 32, padding: "0 12px",
    borderRadius: 8, border: `1px solid ${active ? "transparent" : "var(--line)"}`,
    background: active ? "var(--ink)" : "var(--surface)",
    color: active ? "var(--bg)" : "var(--ink-2)", fontWeight: active ? 600 : 500,
    fontSize: 12, cursor: "pointer", fontFamily: "inherit",
  });

  const segBtnStyle = (active: boolean): React.CSSProperties => ({
    height: 28, padding: "0 12px", border: "none", borderRadius: 6,
    background: active ? "var(--surface)" : "transparent",
    color: active ? "var(--ink)" : "var(--ink-2)", fontWeight: active ? 700 : 500,
    fontSize: 12, cursor: "pointer", fontFamily: "inherit",
  });

  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
      {/* Filter bar */}
      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, padding: "14px 20px", borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
        <button style={chipBtnStyle(!kind)} onClick={() => setKind(undefined)}>
          All
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, opacity: 0.65 }}>{counts.all}</span>
        </button>
        {ALL_KINDS.map((k) => (
          <button key={k} style={chipBtnStyle(kind === k)} onClick={() => setKind(k)}>
            <NodeGlyph kind={k} size={9} />
            {KIND_LABELS[k]}
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, opacity: 0.65 }}>{counts[k]}</span>
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: "var(--ink-3)" }}>Sort</span>
        <div style={{ display: "flex", background: "var(--surface-2)", borderRadius: 8, padding: 3, gap: 2 }}>
          {SORT_OPTIONS.map((o) => (
            <button key={o.key} style={segBtnStyle(sort === o.key)} onClick={() => setSort(o.key)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grid (virtualized rows) */}
      <div ref={parentRef} style={{ flex: 1, overflow: "auto", padding: `18px ${GRID_PAD}px` }}>
        {isLoading && <p style={{ color: "var(--ink-3)" }}>Loading…</p>}
        {error && <p style={{ color: "var(--c-claim)" }}>Failed to load nodes</p>}
        {!isLoading && items.length === 0 && (
          <p style={{ color: "var(--ink-3)" }}>No nodes{q ? ` matching "${q}"` : ""}.</p>
        )}
        {items.length > 0 && (
          <div style={{ height: rowVirt.getTotalSize(), position: "relative" }}>
            {rowVirt.getVirtualItems().map((vr) => {
              const rowItems = items.slice(vr.index * cols, vr.index * cols + cols);
              return (
                <div
                  key={vr.key}
                  data-index={vr.index}
                  ref={rowVirt.measureElement}
                  style={{
                    position: "absolute", top: 0, left: 0, width: "100%",
                    transform: `translateY(${vr.start}px)`,
                    display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    gap: GRID_GAP, paddingBottom: GRID_GAP,
                  }}
                >
                  {rowItems.map((n) => {
                    const isSelected = n.id === selectedId;
                    return (
                      <div
                        key={n.id}
                        onClick={() => select(n.id)}
                        style={{
                          background: "var(--surface)", border: `1px solid var(--line)`,
                          borderRadius: 12, padding: "14px 15px", cursor: "pointer",
                          boxShadow: isSelected ? `0 0 0 2px var(--c-${n.kind})` : "0 1px 2px var(--shadow)",
                          transition: "box-shadow 0.1s",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                          <NodeGlyph kind={n.kind} size={11} />
                          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.08em", color: `var(--c-${n.kind})`, fontWeight: 600 }}>
                            {KIND_LABELS[n.kind as Kind] ?? n.kind}
                          </span>
                          <div style={{ flex: 1 }} />
                          {n.date_raw && (
                            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-3)" }}>
                              {n.date_raw}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: "var(--ink)", marginBottom: 5 }}>
                          {n.title}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
