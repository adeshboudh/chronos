import { useState } from "react";
import { useUi } from "../stores/ui";
import { useFullGraph, useListNodes, useTopConnected } from "../api/hooks";
import { GraphCanvas } from "../graph/GraphCanvas";
import { NodeGlyph } from "../components/NodeGlyph";
import { IconSearch } from "../components/icons";

const PICK_LIMIT = 8;

const ALL_KINDS = ["event", "document", "entity", "concept", "claim"] as const;
type Kind = (typeof ALL_KINDS)[number];
const KIND_LABELS: Record<Kind, string> = {
  event: "Event", document: "Document", entity: "Entity", concept: "Concept", claim: "Claim",
};

function GraphPicker({
  visibleKinds,
  onToggleKind,
}: {
  visibleKinds: ReadonlySet<string>;
  onToggleKind: (k: Kind) => void;
}) {
  const select = useUi((s) => s.select);
  const [q, setQ] = useState("");
  const { data } = useListNodes(undefined);
  const { data: topConnected } = useTopConnected(PICK_LIMIT);

  const query = q.trim().toLowerCase();
  const matches = query
    ? (data?.items ?? []).filter((n) => n.title.toLowerCase().includes(query)).slice(0, PICK_LIMIT)
    : [];

  const chipStyle = (active: boolean): React.CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 5, height: 24, padding: "0 8px",
    borderRadius: 6, border: `1px solid ${active ? "transparent" : "var(--line)"}`,
    background: active ? "var(--ink)" : "var(--surface)",
    color: active ? "var(--bg)" : "var(--ink-3)", fontWeight: active ? 600 : 500,
    fontSize: 11, cursor: "pointer", fontFamily: "inherit",
  });

  return (
    <div style={{ position: "absolute", top: 12, left: 12, width: 280, zIndex: 1 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        {ALL_KINDS.map((k) => (
          <button key={k} style={chipStyle(visibleKinds.has(k))} onClick={() => onToggleKind(k)}>
            <NodeGlyph kind={k} size={8} />
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <div
        style={{
          display: "flex", alignItems: "center", gap: 8, padding: "6px 10px",
          border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)",
        }}
      >
        <IconSearch size={13} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a node…"
          style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--ink)", fontSize: 13 }}
        />
      </div>
      {matches.length > 0 && (
        <div style={{ marginTop: 8, border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden", background: "var(--surface)" }}>
          {matches.map((n) => (
            <div
              key={n.id}
              onClick={() => select(n.id)}
              style={{
                display: "flex", alignItems: "center", gap: 8, padding: "7px 10px",
                cursor: "pointer", fontSize: 13, color: "var(--ink)",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <NodeGlyph kind={n.kind} size={9} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
            </div>
          ))}
        </div>
      )}
      {query && matches.length === 0 && (
        <div style={{ marginTop: 8, fontSize: 12, color: "var(--ink-3)" }}>No matches.</div>
      )}
      {!query && topConnected && topConnected.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ink-2)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
            Most connected
          </div>
          <div style={{ border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden", background: "var(--surface)" }}>
            {topConnected.map((n) => (
              <div
                key={n.id}
                onClick={() => select(n.id)}
                style={{
                  display: "flex", alignItems: "center", gap: 8, padding: "7px 10px",
                  cursor: "pointer", fontSize: 13, color: "var(--ink)",
                  borderBottom: "1px solid var(--line)",
                }}
              >
                <NodeGlyph kind={n.kind} size={9} />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
                <span style={{ fontSize: 11, color: "var(--ink-3)" }}>{n.degree}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function GraphView() {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const { data, isLoading } = useFullGraph();
  const [visibleKinds, setVisibleKinds] = useState<Set<Kind>>(new Set(ALL_KINDS));

  const toggleKind = (k: Kind) => {
    setVisibleKinds((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", minWidth: 0, position: "relative" }}>
      {isLoading && <div style={{ padding: 24, color: "var(--ink-3)" }}>Loading…</div>}
      {data && data.nodes.length === 0 && (
        <div
          style={{
            position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
            color: "var(--ink-3)", fontStyle: "italic",
          }}
        >
          No nodes yet.
        </div>
      )}
      {data && data.nodes.length > 0 && (
        <GraphCanvas
          nodes={data.nodes}
          edges={data.edges}
          focusId={selectedId}
          onSelect={select}
          visibleKinds={visibleKinds}
        />
      )}
      <GraphPicker visibleKinds={visibleKinds} onToggleKind={toggleKind} />
    </div>
  );
}
