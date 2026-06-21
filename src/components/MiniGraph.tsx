import { useMemo } from "react";
import { useUi } from "../stores/ui";
import { useLocalGraph } from "../api/hooks";
import { radialLayout } from "../graph/layout";
import { GraphSvg } from "../graph/GraphSvg";

export function MiniGraph({ nodeId }: { nodeId: string }) {
  const select = useUi((s) => s.select);
  const setView = useUi((s) => s.setView);
  const { data } = useLocalGraph(nodeId, 1);
  const layout = useMemo(() => (data ? radialLayout(data) : null), [data]);

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--ink-2)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          Connections
        </span>
        <button
          onClick={() => setView("graph")}
          title="Open in Graph view"
          style={{ marginLeft: "auto", border: "none", background: "transparent", color: "var(--accent)", cursor: "pointer", fontSize: 12 }}
        >
          ↗ expand
        </button>
      </div>
      <div style={{ height: 180, border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface-2)" }}>
        {layout && layout.nodes.length > 1 ? (
          <GraphSvg layout={layout} focusId={nodeId} onSelect={select} compact />
        ) : (
          <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-3)", fontSize: 12, fontStyle: "italic" }}>
            No connections.
          </div>
        )}
      </div>
    </div>
  );
}
