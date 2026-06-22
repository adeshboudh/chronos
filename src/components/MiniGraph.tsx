import { useUi } from "../stores/ui";
import { useLocalGraph } from "../api/hooks";
import { GraphCanvas } from "../graph/GraphCanvas";

export function MiniGraph({ nodeId }: { nodeId: string }) {
  const select = useUi((s) => s.select);
  const { data } = useLocalGraph(nodeId, 1);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--ink-2)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          Connections
        </span>
      </div>
      <div style={{ aspectRatio: "1 / 1", width: "100%", display: "flex", border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface-2)" }}>
        {data && data.nodes.length > 1 ? (
          <GraphCanvas nodes={data.nodes} edges={data.edges} focusId={nodeId} onSelect={select} compact />
        ) : (
          <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-3)", fontSize: 12, fontStyle: "italic" }}>
            No connections.
          </div>
        )}
      </div>
    </div>
  );
}
