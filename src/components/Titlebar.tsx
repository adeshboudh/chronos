import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Frameless-window title bar. The center region is a Tauri drag handle
 * (data-tauri-drag-region); the right side carries window controls.
 */
export function Titlebar({ vaultName }: { vaultName?: string }) {
  const win = getCurrentWindow();

  const ctrlBtn: React.CSSProperties = {
    width: 40,
    height: "100%",
    border: "none",
    background: "transparent",
    color: "var(--ink-2)",
    cursor: "pointer",
    fontSize: 13,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  };

  return (
    <div
      data-tauri-drag-region
      style={{
        height: 36,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        background: "var(--surface-2)",
        borderBottom: "1px solid var(--line)",
        userSelect: "none",
        zIndex: 50,
      }}
    >
      {/* Brand */}
      <div
        data-tauri-drag-region
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 12px", pointerEvents: "none" }}
      >
        <div style={{ width: 9, height: 9, background: "var(--accent)", transform: "rotate(45deg)", borderRadius: 2 }} />
        <span style={{ fontWeight: 700, fontSize: 12.5, letterSpacing: "-0.01em", color: "var(--ink)" }}>Chronos</span>
        {vaultName && (
          <span style={{ fontSize: 11.5, color: "var(--ink-3)" }}>
            — {vaultName}
          </span>
        )}
      </div>

      {/* Drag spacer */}
      <div data-tauri-drag-region style={{ flex: 1, height: "100%" }} />

      {/* Window controls */}
      <button
        style={ctrlBtn}
        onClick={() => win.minimize()}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        title="Minimize"
      >
        ─
      </button>
      <button
        style={ctrlBtn}
        onClick={() => win.toggleMaximize()}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        title="Maximize"
      >
        ▢
      </button>
      <button
        style={ctrlBtn}
        onClick={() => win.close()}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--c-claim)";
          e.currentTarget.style.color = "#fff";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "transparent";
          e.currentTarget.style.color = "var(--ink-2)";
        }}
        title="Close"
      >
        ✕
      </button>
    </div>
  );
}
