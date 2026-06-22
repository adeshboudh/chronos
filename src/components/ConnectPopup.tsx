import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { commands } from "../api/client";

const CONFIDENCES = ["established", "likely", "disputed", "speculative"] as const;

// relationsForPair returns a plain string[] (no Result envelope) — see
// src/bindings.ts and the existing useRelationsForPair hook in api/hooks.ts,
// which also calls it unwrapped.
function useRelationsUnion(aKind: string, bKind: string) {
  const fwd = useQuery({
    queryKey: ["relationsForPair", aKind, bKind],
    queryFn: () => commands.relationsForPair(aKind, bKind),
  });
  const rev = useQuery({
    queryKey: ["relationsForPair", bKind, aKind],
    queryFn: () => commands.relationsForPair(bKind, aKind),
  });
  return useMemo(() => {
    const set = new Set<string>([...(fwd.data ?? []), ...(rev.data ?? [])]);
    return [...set];
  }, [fwd.data, rev.data]);
}

export function ConnectPopup({
  aKind,
  bKind,
  x,
  y,
  onConfirm,
  onCancel,
  error,
}: {
  aKind: string;
  bKind: string;
  x: number;
  y: number;
  onConfirm: (relation: string, confidence: string | null) => void;
  onCancel: () => void;
  error?: string | null;
}) {
  const relations = useRelationsUnion(aKind, bKind);
  const [relation, setRelation] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<string | null>(null);

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        zIndex: 50,
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: 8,
        padding: 10,
        minWidth: 200,
        boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
        fontSize: 12,
        color: "var(--ink)",
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Connect nodes</div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {relations.length === 0 && <span style={{ color: "var(--ink-3)" }}>…</span>}
        {relations.map((r) => (
          <button
            key={r}
            onClick={() => setRelation(r)}
            style={{
              padding: "3px 8px",
              borderRadius: 5,
              cursor: "pointer",
              border: `1px solid ${relation === r ? "var(--accent)" : "var(--line)"}`,
              background: relation === r ? "var(--accent)" : "transparent",
              color: relation === r ? "#fff" : "var(--ink)",
              fontFamily: "inherit",
              fontSize: 11,
            }}
          >
            {r}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {CONFIDENCES.map((c) => (
          <button
            key={c}
            onClick={() => setConfidence(confidence === c ? null : c)}
            style={{
              padding: "2px 6px",
              borderRadius: 5,
              cursor: "pointer",
              border: `1px solid ${confidence === c ? "var(--accent)" : "var(--line)"}`,
              background: "transparent",
              color: confidence === c ? "var(--accent)" : "var(--ink-2)",
              fontFamily: "inherit",
              fontSize: 10,
            }}
          >
            {c}
          </button>
        ))}
      </div>

      {error && <div style={{ color: "var(--c-claim, #c0392b)", marginBottom: 6 }}>{error}</div>}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <button onClick={onCancel} style={{ padding: "3px 10px", fontFamily: "inherit", cursor: "pointer" }}>
          Cancel
        </button>
        <button
          disabled={!relation}
          onClick={() => relation && onConfirm(relation, confidence)}
          style={{
            padding: "3px 10px",
            fontFamily: "inherit",
            cursor: relation ? "pointer" : "default",
            opacity: relation ? 1 : 0.5,
            background: "var(--accent)",
            color: "#fff",
            border: "none",
            borderRadius: 5,
          }}
        >
          Connect
        </button>
      </div>
    </div>
  );
}
