import { useMemo } from "react";
import { useUi } from "../stores/ui";
import { useLocalGraph } from "../api/hooks";
import { radialLayout } from "../graph/layout";
import { GraphSvg } from "../graph/GraphSvg";

export function GraphView() {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const graphDepth = useUi((s) => s.graphDepth);
  const setGraphDepth = useUi((s) => s.setGraphDepth);
  const { data, isLoading } = useLocalGraph(selectedId, graphDepth);

  const layout = useMemo(() => (data ? radialLayout(data) : null), [data]);

  if (!selectedId) {
    return (
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-3)", fontStyle: "italic" }}>
        Select a node to see its connections.
      </div>
    );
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
