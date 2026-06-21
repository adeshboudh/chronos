import { useUi } from "../stores/ui";
import { useListNodes } from "../api/hooks";
import { NodeGlyph } from "./NodeGlyph";
import { IconChevronsLeft, IconChevronsRight, IconTimeline, IconLibrary, IconVault, IconGraph } from "./icons";
import type { EditingKind } from "../stores/ui";

const KINDS: { kind: EditingKind; label: string }[] = [
  { kind: "event", label: "Events" },
  { kind: "document", label: "Documents" },
  { kind: "entity", label: "Entities" },
  { kind: "concept", label: "Concepts" },
  { kind: "claim", label: "Claims" },
];

export function Sidebar({ onSwitchVault }: { onSwitchVault: () => void }) {
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const toggle = useUi((s) => s.toggleSidebar);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const libraryKind = useUi((s) => s.libraryKind);
  const setLibraryKind = useUi((s) => s.setLibraryKind);
  const { data } = useListNodes(undefined);
  const items = data?.items ?? [];
  const countOf = (k: EditingKind) => items.filter((n) => n.kind === k).length;

  const width = collapsed ? 48 : 212;

  const navRow = (active: boolean): React.CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 9,
    height: 30,
    padding: collapsed ? "0" : "0 10px",
    justifyContent: collapsed ? "center" : "flex-start",
    borderRadius: 7,
    cursor: "pointer",
    fontSize: 13,
    fontWeight: active ? 600 : 500,
    color: active ? "var(--ink)" : "var(--ink-2)",
    background: active ? "var(--surface-2)" : "transparent",
  });

  const sectionLabel: React.CSSProperties = {
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    color: "var(--ink-3)",
    fontWeight: 700,
    padding: "0 10px",
    marginBottom: 6,
  };

  return (
    <aside
      style={{
        width,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--surface)",
        borderRight: "1px solid var(--line)",
        transition: "width 0.12s ease",
        overflow: "hidden",
      }}
    >
      {/* Vault header */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 8px 8px", minHeight: 0 }}>
        <button
          onClick={toggle}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          style={{
            width: 30, height: 30, flexShrink: 0, border: "none", borderRadius: 7,
            background: "transparent", color: "var(--ink-2)", cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          {collapsed ? <IconChevronsRight size={14} /> : <IconChevronsLeft size={14} />}
        </button>
        {!collapsed && (
          <button
            onClick={onSwitchVault}
            title="Switch vault"
            style={{
              flex: 1, minWidth: 0, textAlign: "left", height: 30, padding: "0 9px",
              border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface-2)",
              color: "var(--ink)", cursor: "pointer", fontSize: 12, fontWeight: 600,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              display: "flex", alignItems: "center", gap: 7,
            }}
          >
            <IconVault size={12} />
            Vault
          </button>
        )}
      </div>

      <div style={{ height: 1, background: "var(--line)", margin: "2px 8px 8px" }} />

      {/* Views */}
      <div style={{ padding: "0 6px", display: "flex", flexDirection: "column", gap: 2 }}>
        {!collapsed && <div style={sectionLabel}>Views</div>}
        <div style={navRow(view === "timeline")} onClick={() => setView("timeline")} title="Timeline">
          <span style={{ width: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <IconTimeline size={13} />
          </span>
          {!collapsed && <span>Timeline</span>}
        </div>
        <div
          style={navRow(view === "library" && libraryKind === null)}
          onClick={() => { setView("library"); setLibraryKind(null); }}
          title="Library"
        >
          <span style={{ width: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <IconLibrary size={13} />
          </span>
          {!collapsed && <span>Library</span>}
        </div>
        <div style={navRow(view === "graph")} onClick={() => setView("graph")} title="Graph">
          <span style={{ width: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <IconGraph size={13} />
          </span>
          {!collapsed && <span>Graph</span>}
        </div>
      </div>

      <div style={{ height: 1, background: "var(--line)", margin: "10px 8px" }} />

      {/* Kinds */}
      <div style={{ padding: "0 6px", display: "flex", flexDirection: "column", gap: 2, overflowY: "auto" }}>
        {!collapsed && <div style={sectionLabel}>Node kinds</div>}
        {KINDS.map(({ kind, label }) => {
          const active = view === "library" && libraryKind === kind;
          return (
            <div key={kind} style={navRow(active)} onClick={() => setLibraryKind(kind)} title={label}>
              <NodeGlyph kind={kind} size={10} />
              {!collapsed && (
                <>
                  <span style={{ flex: 1 }}>{label}</span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-3)" }}>
                    {countOf(kind)}
                  </span>
                </>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ flex: 1 }} />
    </aside>
  );
}
