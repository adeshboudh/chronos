import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { commands } from "../api/client";

interface Props {
  onVaultOpened: () => void;
}

export function VaultPicker({ onVaultOpened }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (mode: "open" | "new") => {
    setError(null);
    const selected = await open({
      directory: true,
      multiple: false,
      title: mode === "open" ? "Choose Vault Folder" : "Choose Folder for New Vault",
    });
    if (!selected) return; // user cancelled
    const path = typeof selected === "string" ? selected : (selected as string[])[0];

    setBusy(true);
    const result = await commands.openVault(path);
    setBusy(false);

    if (result.status === "ok") {
      onVaultOpened();
    } else {
      const err = result.error as { message?: string } | string;
      setError(typeof err === "string" ? err : (err?.message ?? "Failed to open vault"));
    }
  };

  return (
    <div style={{
      height: "100vh", width: "100vw",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      background: "var(--bg)", color: "var(--ink)",
      gap: 0,
    }}>
      {/* Logo */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 40 }}>
        <div style={{
          width: 18, height: 18,
          background: "var(--accent)",
          transform: "rotate(45deg)",
          borderRadius: 4,
          flexShrink: 0,
        }} />
        <span style={{ fontWeight: 800, fontSize: 28, letterSpacing: "-0.03em" }}>Chronos</span>
      </div>

      <p style={{ color: "var(--ink-3)", fontSize: 14, marginBottom: 36, marginTop: 0 }}>
        Your temporal knowledge map
      </p>

      {/* Cards */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12, width: 360 }}>
        <button
          onClick={() => pick("open")}
          disabled={busy}
          style={cardStyle}
        >
          <div style={{ fontSize: 22, marginBottom: 6 }}>📂</div>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Open vault</div>
          <div style={{ fontSize: 13, color: "var(--ink-3)", lineHeight: 1.5 }}>
            Choose a folder that already contains Chronos notes
          </div>
        </button>

        <button
          onClick={() => pick("new")}
          disabled={busy}
          style={cardStyle}
        >
          <div style={{ fontSize: 22, marginBottom: 6 }}>✦</div>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Create new vault</div>
          <div style={{ fontSize: 13, color: "var(--ink-3)", lineHeight: 1.5 }}>
            Start fresh — pick any empty folder
          </div>
        </button>
      </div>

      {error && (
        <div style={{
          marginTop: 20, fontSize: 13, color: "var(--c-claim)",
          background: "var(--c-claim-bg)", border: "1px solid var(--c-claim)",
          borderRadius: 8, padding: "8px 14px", maxWidth: 360, textAlign: "center",
        }}>
          {error}
        </div>
      )}

      {busy && (
        <div style={{ marginTop: 16, fontSize: 13, color: "var(--ink-3)" }}>
          Opening vault…
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  width: "100%",
  padding: "18px 20px",
  border: "1px solid var(--line)",
  borderRadius: 14,
  background: "var(--surface)",
  color: "var(--ink)",
  cursor: "pointer",
  textAlign: "left",
  fontFamily: "inherit",
  transition: "border-color 0.15s, background 0.15s",
};
