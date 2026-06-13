export function ProblemsPanel({ onClose }: { onClose: () => void }) {
  return <div style={{ height: 210, borderTop: "1px solid var(--line)", background: "var(--surface)", flexShrink: 0 }}>
    <button onClick={onClose}>✕ Problems</button>
  </div>;
}
