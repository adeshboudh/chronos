import { useProblems } from "../api/hooks";
import { useUi } from "../stores/ui";

export function ProblemsPanel({ onClose }: { onClose: () => void }) {
  const { data: problems } = useProblems();
  const select = useUi((s) => s.select);
  const setView = useUi((s) => s.setView);

  const count = problems?.length ?? 0;

  return (
    <div style={{ flexShrink: 0, height: 210, borderTop: "1px solid var(--line)", background: "var(--surface)", display: "flex", flexDirection: "column", zIndex: 15 }}>
      {/* Header */}
      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, padding: "11px 18px", borderBottom: "1px solid var(--line)" }}>
        <span style={{ color: "var(--c-claim)" }}>▲</span>
        <span style={{ fontWeight: 700, fontSize: 13 }}>Problems</span>
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "var(--ink-3)" }}>{count} {count === 1 ? "issue" : "issues"}</span>
        <div style={{ flex: 1 }} />
        <button
          onClick={onClose}
          aria-label="✕"
          style={{ width: 28, height: 28, border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)", color: "var(--ink-2)", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          ✕
        </button>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflow: "auto", padding: "8px 12px" }}>
        {count === 0 && (
          <p style={{ color: "var(--ink-3)", fontSize: 13, padding: "8px 0" }}>No problems — vault is clean.</p>
        )}
        {problems?.map((p, i) => (
          <div
            key={`${p.node_id ?? p.file_path}-${i}`}
            onClick={() => {
              if (p.node_id) { select(p.node_id); setView("timeline"); }
            }}
            style={{
              display: "flex", alignItems: "center", gap: 12, padding: "9px 10px",
              borderRadius: 8, cursor: p.node_id ? "pointer" : "default",
              border: "1px solid transparent",
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--surface-2)"; (e.currentTarget as HTMLElement).style.borderColor = "var(--line)"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = ""; (e.currentTarget as HTMLElement).style.borderColor = "transparent"; }}
          >
            <span style={{ color: "var(--c-claim)", flexShrink: 0 }}>▲</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)", minWidth: 160, flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {p.node_id ?? p.file_path}
            </span>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, textTransform: "uppercase", color: "var(--ink-3)", flexShrink: 0 }}>
              {p.severity}
            </span>
            <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{p.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
