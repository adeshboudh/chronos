import { useState } from "react";
import { useNode, useDelete, useRename } from "../api/hooks";
import { useUi } from "../stores/ui";
import { NodeGlyph } from "../components/NodeGlyph";
import { MiniGraph } from "../components/MiniGraph";
import { Markdown } from "../components/Markdown";
import type { EditingKind } from "../stores/ui";
import type { ResolvedLink } from "../bindings";

const KIND_LABELS: Record<string, string> = {
  event: "Event", document: "Document", entity: "Entity", concept: "Concept", claim: "Claim",
};

/** Human-readable message for a rename failure (ApiError envelope). */
function slugConflictMessage(err: unknown): string {
  const e = err as { code?: string; data?: { id?: string; message?: string } } | null;
  if (e?.code === "slug_conflict") return `"${e.data?.id}" already exists — pick another id.`;
  if (e?.code === "io") return e.data?.message ?? "Rename failed.";
  return "Rename failed.";
}
const CONF_COLORS: Record<string, string> = {
  established: "var(--c-supports)",
  likely: "var(--c-involves)",
  disputed: "var(--c-causes)",
  speculative: "var(--ink-3)",
};
const STATUS_LABELS: Record<string, string> = {
  open: "Open", supported: "Supported", contested: "Contested", refuted: "Refuted",
};

function groupLinks(links: ResolvedLink[]): { label: string; color: string; items: ResolvedLink[] }[] {
  const groups: Record<string, { label: string; color: string; items: ResolvedLink[] }> = {};
  for (const l of links) {
    const key = l.relation;
    if (!groups[key]) groups[key] = { label: l.relation, color: "var(--c-involves)", items: [] };
    groups[key].items.push(l);
  }
  return Object.values(groups);
}

interface RoleMeta {
  role?: string;
  start_sort_key?: number | null;
  end_sort_key?: number | null;
  ongoing?: boolean;
}

function PersonTimeline({
  roles,
  birthSortKey,
  deathSortKey,
  birthRaw,
  deathRaw,
}: {
  roles: RoleMeta[];
  birthSortKey: number | null;
  deathSortKey: number | null;
  birthRaw: string | null;
  deathRaw: string | null;
}) {
  const todayDay = Math.floor(Date.now() / 86400000);
  const lo = birthSortKey;
  const hi = deathSortKey ?? todayDay;
  if (lo == null || hi <= lo) return null;

  const span = hi - lo;
  const pct = (day: number) =>
    Math.max(0, Math.min(100, ((day - lo) / span) * 100));

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-3)", fontWeight: 600, marginBottom: 10 }}>
        Lifespan
      </div>
      <div style={{ position: "relative", height: 58, userSelect: "none" }}>
        {/* Track */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 22, height: 2, background: "var(--line)", borderRadius: 1 }} />

        {/* Role bands */}
        {roles.map((r, i) => {
          if (r.start_sort_key == null) return null;
          const ongoing = !!r.ongoing || r.end_sort_key == null;
          const x0 = pct(r.start_sort_key);
          const x1 = pct(ongoing ? todayDay : r.end_sort_key!);
          const w = Math.max(x1 - x0, 0.5);
          return (
            <div
              key={`role-${i}`}
              title={r.role}
              style={{
                position: "absolute",
                left: `${x0}%`,
                width: `${w}%`,
                top: 12,
                height: 20,
                background: "var(--accent)",
                borderRadius: 4,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                fontSize: 9,
                fontWeight: 700,
                color: "var(--accent-ink)",
                opacity: 0.9,
              }}
            >
              {w > 8 ? r.role : null}
            </div>
          );
        })}

        {/* Birth marker */}
        <div style={{ position: "absolute", left: 0, top: 16, width: 8, height: 8, marginLeft: -4, borderRadius: "50%", background: "var(--ink-2)", opacity: 0.55 }} />
        {/* Death marker */}
        <div style={{ position: "absolute", right: 0, top: 15, width: 2, height: 10, marginRight: -1, background: "var(--ink-2)", opacity: deathRaw ? 0.55 : 0.25 }} />

        {/* Axis labels */}
        <div style={{ position: "absolute", left: 0, bottom: 0, fontSize: 10, fontFamily: "'JetBrains Mono', monospace", color: "var(--ink-3)", lineHeight: 1 }}>
          {birthRaw}
        </div>
        <div style={{ position: "absolute", right: 0, bottom: 0, fontSize: 10, fontFamily: "'JetBrains Mono', monospace", color: "var(--ink-3)", lineHeight: 1, textAlign: "right" }}>
          {deathRaw ?? "present"}
        </div>
      </div>

      {roles.length === 0 && (
        <div style={{ fontSize: 11, color: "var(--ink-3)", fontStyle: "italic", marginTop: 6 }}>
          No roles yet — link an event to this entity with relation "involves" and a role.
        </div>
      )}
    </div>
  );
}

export function Detail() {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const openEdit = useUi((s) => s.openEdit);
  const detailWidth = useUi((s) => s.detailWidth);
  const { data: node } = useNode(selectedId);
  const del = useDelete();
  const rename = useRename();
  const [renaming, setRenaming] = useState<string | null>(null);

  if (!selectedId || !node) return null;

  const submitRename = () => {
    const newId = (renaming ?? "").trim();
    if (!newId || newId === node.id) { setRenaming(null); return; }
    rename.mutate(
      { id: node.id, newId },
      { onSuccess: (report) => { setRenaming(null); select(report.new_id); } },
    );
  };

  const fm = (node.frontmatter ?? {}) as Record<string, unknown>;
  const confidence = fm.confidence as string | undefined;
  const claimStatus = fm.status as string | undefined;

  const outGroups = groupLinks(node.outbound);
  const inGroups = groupLinks(node.inbound);

  const linkRowStyle: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 8, padding: "8px 10px",
    borderRadius: 8, cursor: "pointer", border: "1px solid var(--line)",
    background: "var(--surface-2)", marginBottom: 5,
  };

  return (
    <aside style={{
      position: "absolute", top: 0, right: 0, bottom: 0, zIndex: 20,
      width: detailWidth,
      borderLeft: "1px solid var(--line)",
      boxShadow: "-8px 0 32px var(--shadow)",
      background: "var(--surface)", display: "flex", flexDirection: "column",
    }}>
      {/* Header */}
      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--line)" }}>
        <NodeGlyph kind={node.kind} size={12} />
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: `var(--c-${node.kind})`, fontWeight: 600 }}>
          {KIND_LABELS[node.kind] ?? node.kind}
        </span>
        <div style={{ flex: 1 }} />
        <button
          onClick={() => openEdit(node.kind as EditingKind, node.id)}
          style={{ height: 28, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)", color: "var(--ink)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
        >
          Edit
        </button>
        <button
          onClick={() => select(null)}
          style={{ width: 28, height: 28, border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)", color: "var(--ink-2)", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          ✕
        </button>
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflow: "auto", padding: "18px 16px" }}>
        <MiniGraph nodeId={node.id} />

        <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em", lineHeight: 1.25, color: "var(--ink)", marginBottom: 8, marginTop: 16 }}>
          {node.title}
        </div>

        {node.kind === "entity" && fm.birth_sort_key != null && (
          <PersonTimeline
            roles={(fm.roles as RoleMeta[] | undefined) ?? []}
            birthSortKey={fm.birth_sort_key as number}
            deathSortKey={(fm.death_sort_key as number | null | undefined) ?? null}
            birthRaw={(fm.birth_date_raw as string | null | undefined) ?? null}
            deathRaw={(fm.death_date_raw as string | null | undefined) ?? null}
          />
        )}

        {fm.date != null && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "var(--ink-2)", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 7, padding: "4px 9px", marginBottom: 14 }}>
            {String(JSON.stringify(fm.date))}
          </div>
        )}

        {confidence && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <span style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Confidence</span>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, fontWeight: 600, color: "#fff", background: CONF_COLORS[confidence] ?? "var(--ink-3)", borderRadius: 6, padding: "3px 9px" }}>
              {confidence.charAt(0).toUpperCase() + confidence.slice(1)}
            </span>
          </div>
        )}

        {claimStatus && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <span style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Status</span>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, fontWeight: 600, color: "var(--ink-2)", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 6, padding: "3px 9px" }}>
              {STATUS_LABELS[claimStatus] ?? claimStatus}
            </span>
          </div>
        )}

        {node.problems.length > 0 && (
          <div style={{ display: "flex", gap: 9, alignItems: "flex-start", background: "var(--c-claim-bg)", border: "1px solid var(--c-claim)", borderRadius: 9, padding: "10px 12px", marginBottom: 16 }}>
            <span style={{ flexShrink: 0, marginTop: 2, color: "var(--c-claim)" }}>▲</span>
            <div style={{ fontSize: 12, lineHeight: 1.45, color: "var(--ink)" }}>
              {node.problems.map((p, i) => (
                <div key={i}>{p.code}: {p.message}</div>
              ))}
            </div>
          </div>
        )}

        {node.body && (
          <Markdown
            text={node.body}
            style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 18, lineHeight: 1.55 }}
          />
        )}

        {outGroups.length > 0 && (
          <>
            <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-3)", fontWeight: 600, marginBottom: 10 }}>Typed links</div>
            {outGroups.map((g) => (
              <div key={g.label} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: g.color, marginBottom: 5, fontFamily: "'JetBrains Mono', monospace" }}>{g.label} →</div>
                {g.items.map((l, i) => (
                  <div
                    key={i}
                    onClick={() => l.other_id && select(l.other_id)}
                    style={{ ...linkRowStyle, opacity: l.other_title ? 1 : 0.5 }}
                  >
                    <NodeGlyph kind={l.other_kind ?? "event"} size={9} />
                    <span style={{ flex: 1, fontSize: 13, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {l.other_title ?? `⚠ ${l.other_id} (missing)`}
                    </span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)", textTransform: "uppercase" }}>
                      {l.other_kind}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}

        {inGroups.length > 0 && (
          <>
            <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-3)", fontWeight: 600, marginBottom: 10, marginTop: 6 }}>Referenced by</div>
            {inGroups.map((g) => (
              <div key={`in-${g.label}`} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: g.color, marginBottom: 5, fontFamily: "'JetBrains Mono', monospace" }}>← {g.label}</div>
                {g.items.map((l, i) => (
                  <div key={i} onClick={() => l.other_id && select(l.other_id)} style={linkRowStyle}>
                    <NodeGlyph kind={l.other_kind ?? "event"} size={9} />
                    <span style={{ flex: 1, fontSize: 13, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {l.other_title ?? `⚠ ${l.other_id}`}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}

        {node.entities.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 14 }}>
            {node.entities.map((t) => (
              <span key={t} style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-2)", background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 6, padding: "3px 8px" }}>
                #{t}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      {renaming !== null ? (
        <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--line)" }}>
          <div style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Rename id <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{node.id}</span> — rewrites all references
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              autoFocus
              value={renaming}
              onChange={(e) => setRenaming(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") submitRename(); if (e.key === "Escape") setRenaming(null); }}
              placeholder="new-slug"
              style={{ flex: 1, height: 36, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 9, background: "var(--surface-2)", color: "var(--ink)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
            />
            <button
              onClick={submitRename}
              disabled={rename.isPending}
              style={{ height: 36, padding: "0 14px", border: "1px solid var(--accent)", borderRadius: 9, background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
            >
              {rename.isPending ? "…" : "Rename"}
            </button>
            <button
              onClick={() => setRenaming(null)}
              style={{ height: 36, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 9, background: "transparent", color: "var(--ink-2)", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
            >
              Cancel
            </button>
          </div>
          {rename.isError && (
            <div style={{ fontSize: 12, color: "var(--c-claim)" }}>
              {slugConflictMessage(rename.error)}
            </div>
          )}
        </div>
      ) : (
        <div style={{ flexShrink: 0, display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--line)" }}>
          <button
            onClick={() => openEdit(node.kind as EditingKind, node.id)}
            style={{ flex: 1, height: 36, border: "1px solid var(--line)", borderRadius: 9, background: "var(--surface)", color: "var(--ink)", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
          >
            Edit node
          </button>
          <button
            onClick={() => setRenaming(node.id)}
            style={{ height: 36, padding: "0 14px", border: "1px solid var(--line)", borderRadius: 9, background: "var(--surface)", color: "var(--ink)", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
          >
            Rename
          </button>
          <button
            onClick={() => { del.mutate(node.id); select(null); }}
            style={{ height: 36, padding: "0 14px", border: "1px solid var(--line)", borderRadius: 9, background: "transparent", color: "var(--c-claim)", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
          >
            Delete
          </button>
        </div>
      )}
    </aside>
  );
}
