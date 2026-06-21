import { useMemo, useState } from "react";
import { useUi } from "../stores/ui";
import { useLocalGraph, useListNodes, useTopConnected } from "../api/hooks";
import { radialLayout } from "../graph/layout";
import { GraphSvg } from "../graph/GraphSvg";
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
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 360 }}>
        <div style={{ color: "var(--ink-3)", fontStyle: "italic", marginBottom: 14, textAlign: "center" }}>
          Select a node to see its connections.
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)" }}>
          <IconSearch size={13} />
          <input
            autoFocus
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
          <div style={{ marginTop: 8, fontSize: 12, color: "var(--ink-3)", textAlign: "center" }}>No matches.</div>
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
    </div>
  );
}

export function GraphView() {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const graphDepth = useUi((s) => s.graphDepth);
  const setGraphDepth = useUi((s) => s.setGraphDepth);
  const { data, isLoading } = useLocalGraph(selectedId, graphDepth);

  const layout = useMemo(() => (data ? radialLayout(data) : null), [data]);

  if (!selectedId) {
    return <GraphPicker />;
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--line)" }}>
        <span style={{ fontSize: 12, color: "var(--ink-2)" }}>Depth</span>
        {([1, 2, 3] as const).map((d) => (
          <button
            key={d}
            onClick={() => setGraphDepth(d)}
            style={{
              padding: "2px 9px",
              borderRadius: 5,
              border: "1px solid var(--line)",
              background: graphDepth === d ? "var(--accent)" : "var(--surface)",
              color: graphDepth === d ? "var(--accent-ink)" : "var(--ink-2)",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            {d}
          </button>
        ))}
        {data?.truncated && (
          <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--c-claim)" }}>
            showing first 150 nodes
          </span>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {isLoading && <div style={{ padding: 24, color: "var(--ink-3)" }}>Loading…</div>}
        {layout && layout.nodes.length <= 1 && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-3)", fontStyle: "italic" }}>
            No connections.
          </div>
        )}
        {layout && <GraphSvg layout={layout} focusId={selectedId} onSelect={select} />}
      </div>
    </div>
  );
}
