import { useState } from "react";
import { useUi } from "../stores/ui";
import { useFullGraph, useListNodes, useTopConnected } from "../api/hooks";
import { GraphCanvas } from "../graph/GraphCanvas";
import { NodeGlyph } from "../components/NodeGlyph";
import { IconSearch } from "../components/icons";

const PICK_LIMIT = 8;

function GraphPicker() {
  const select = useUi((s) => s.select);
  const [q, setQ] = useState("");
  const { data } = useListNodes(undefined);
  const { data: topConnected } = useTopConnected(PICK_LIMIT);

  const query = q.trim().toLowerCase();
  const matches = query
    ? (data?.items ?? []).filter((n) => n.title.toLowerCase().includes(query)).slice(0, PICK_LIMIT)
    : [];

  return (
    <div style={{ position: "absolute", top: 12, left: 12, width: 280, zIndex: 1 }}>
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

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, position: "relative" }}>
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
        <GraphCanvas nodes={data.nodes} edges={data.edges} focusId={selectedId} onSelect={select} />
      )}
      <GraphPicker />
    </div>
  );
}
