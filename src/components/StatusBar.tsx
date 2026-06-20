import { useUi } from "../stores/ui";
import { useListNodes, useProblems } from "../api/hooks";
import { IconAlertTriangle } from "./icons";

export function StatusBar({ vaultPath, zoomLabel }: { vaultPath: string; zoomLabel?: string }) {
  const { data } = useListNodes(undefined);
  const { data: problems } = useProblems();
  const toggleProblems = useUi((s) => s.toggleProblems);
  const view = useUi((s) => s.view);

  const nodeCount = data?.items.length ?? 0;
  const problemCount = problems?.length ?? 0;

  const cell: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "0 10px",
    height: "100%",
    fontSize: 11,
    color: "var(--ink-3)",
    fontFamily: "'JetBrains Mono', monospace",
  };

  return (
    <footer
      style={{
        height: 24,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        background: "var(--surface-2)",
        borderTop: "1px solid var(--line)",
        userSelect: "none",
      }}
    >
      <span style={cell}>{nodeCount} nodes</span>
      <span style={{ ...cell, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block", lineHeight: "24px" }}>
        {vaultPath}
      </span>
      {view === "timeline" && zoomLabel && <span style={cell}>{zoomLabel}</span>}
      <button
        onClick={toggleProblems}
        style={{
          ...cell,
          border: "none",
          background: "transparent",
          cursor: "pointer",
          color: problemCount > 0 ? "var(--c-claim)" : "var(--ink-3)",
        }}
        title="Toggle Problems panel"
      >
        <IconAlertTriangle size={11} /> {problemCount} {problemCount === 1 ? "problem" : "problems"}
      </button>
    </footer>
  );
}
