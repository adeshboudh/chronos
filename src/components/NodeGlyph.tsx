import type { CSSProperties } from "react";

const KIND_COLORS: Record<string, string> = {
  event:    "var(--c-event)",
  document: "var(--c-document)",
  entity:   "var(--c-entity)",
  concept:  "var(--c-concept)",
  claim:    "var(--c-claim)",
};

export function NodeGlyph({ kind, size = 10, color: colorOverride }: { kind: string; size?: number; color?: string | null }) {
  const color = colorOverride || KIND_COLORS[kind] || "var(--ink-3)";
  const base: CSSProperties = { width: size, height: size, display: "inline-block", flexShrink: 0 };

  let extra: CSSProperties;
  switch (kind) {
    case "event":
      extra = { borderRadius: "50%", background: color };
      break;
    case "document":
      extra = { borderRadius: 2, background: color };
      break;
    case "entity":
      return (
        <span
          data-kind={kind}
          style={{
            width: 0,
            height: 0,
            display: "inline-block",
            flexShrink: 0,
            borderLeft: `${size / 2}px solid transparent`,
            borderRight: `${size / 2}px solid transparent`,
            borderBottom: `${size}px solid ${color}`,
          }}
        />
      );
    case "concept":
      extra = { borderRadius: "50%", border: `2px solid ${color}`, boxSizing: "border-box", background: "transparent" };
      break;
    case "claim":
      extra = { background: color, transform: "rotate(45deg)", borderRadius: 1 };
      break;
    default:
      extra = { borderRadius: "50%", background: color };
  }

  return <span data-kind={kind} style={{ ...base, ...extra }} />;
}
