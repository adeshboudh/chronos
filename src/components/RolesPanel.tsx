import { useMemo } from "react";
import { useListNodes } from "../api/hooks";
import { useUi } from "../stores/ui";

interface RoleMeta {
  role?: string;
  start_sort_key?: number | null;
  end_sort_key?: number | null;
  ongoing?: boolean;
}

const dayToDate = (day: number) =>
  new Date(day * 86400000).toISOString().slice(0, 10);

export function RolesPanel({ onClose }: { onClose: () => void }) {
  const { data } = useListNodes("entity");
  const select = useUi((s) => s.select);

  const roles = useMemo(() => {
    const byRole = new Map<string, { entity: string; entityId: string; start: number | null; end: number | null; ongoing: boolean }[]>();
    for (const n of data?.items ?? []) {
      const meta = n.meta as Record<string, unknown>;
      const list = (meta.roles as RoleMeta[] | undefined) ?? [];
      for (const r of list) {
        if (!r.role) continue;
        const arr = byRole.get(r.role) ?? [];
        arr.push({
          entity: n.title,
          entityId: n.id,
          start: r.start_sort_key ?? null,
          end: r.end_sort_key ?? null,
          ongoing: !!r.ongoing,
        });
        byRole.set(r.role, arr);
      }
    }
    return Array.from(byRole.entries())
      .map(([role, holders]) => ({ role, holders: holders.sort((a, b) => (a.start ?? 0) - (b.start ?? 0)) }))
      .sort((a, b) => a.role.localeCompare(b.role));
  }, [data]);

  return (
    <div style={{
      flexShrink: 0, borderTop: "1px solid var(--line)",
      background: "var(--surface)", display: "flex", flexDirection: "column", zIndex: 15,
      maxHeight: 320,
    }}>
      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, padding: "11px 18px", borderBottom: "1px solid var(--line)" }}>
        <span style={{ fontSize: 13 }}>◈</span>
        <span style={{ fontWeight: 700, fontSize: 13 }}>Roles</span>
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "var(--ink-3)" }}>
          {roles.length} in use
        </span>
        <div style={{ flex: 1 }} />
        <button
          onClick={onClose}
          style={{ width: 28, height: 28, border: "1px solid var(--line)", borderRadius: 7, background: "var(--surface)", color: "var(--ink-2)", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          ✕
        </button>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "12px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        {roles.length === 0 && (
          <div style={{ fontSize: 12, color: "var(--ink-3)", fontStyle: "italic" }}>
            No roles yet. Roles appear here once an event links to an entity with relation
            "involves" and a role set.
          </div>
        )}
        {roles.map(({ role, holders }) => (
          <div key={role}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--accent)", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              {role}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {holders.map((h, i) => (
                <div
                  key={i}
                  onClick={() => select(h.entityId)}
                  style={{
                    display: "flex", alignItems: "center", gap: 8, cursor: "pointer",
                    fontSize: 12, padding: "3px 6px", borderRadius: 5,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "")}
                >
                  <span style={{ flex: 1, fontWeight: 500 }}>{h.entity}</span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "var(--ink-3)" }}>
                    {h.start != null ? dayToDate(h.start) : "?"} → {h.ongoing || h.end == null ? "present" : dayToDate(h.end)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
