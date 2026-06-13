import { useState } from "react";
import { useUi } from "../stores/ui";
import { useUpsert, useListNodes } from "../api/hooks";
import { NodeGlyph } from "./NodeGlyph";
import type { Draft, EntityType, ClaimStatus, Relation } from "../bindings";

const KINDS = ["event", "document", "entity", "concept", "claim"] as const;
type Kind = (typeof KINDS)[number];

const KIND_LABELS: Record<Kind, string> = {
  event: "Event",
  document: "Document",
  entity: "Entity",
  concept: "Concept",
  claim: "Claim",
};

const ENTITY_TYPES: EntityType[] = ["person", "org", "place", "product", "party", "institution"];
const CLAIM_STATUSES: ClaimStatus[] = ["open", "supported", "contested", "refuted"];
const QUICK_RELATIONS: Relation[] = ["causes", "supports", "involves", "contradicts"];

export function EditModal() {
  const editing = useUi((s) => s.editing);
  const closeEditing = useUi((s) => s.closeEditing);
  const select = useUi((s) => s.select);
  const upsert = useUpsert();

  const [kind, setKind] = useState<Kind>((editing?.kind as Kind) ?? "event");
  const [title, setTitle] = useState("");
  const [dateRaw, setDateRaw] = useState("");
  const [url, setUrl] = useState("");
  const [entityType, setEntityType] = useState<EntityType>("person");
  const [claimStatus, setClaimStatus] = useState<ClaimStatus>("open");
  const [tags, setTags] = useState("");
  const [body, setBody] = useState("");
  const [links, setLinks] = useState<Array<{ to: string; relation: Relation }>>([]);
  const [linkRelation, setLinkRelation] = useState<Relation>("causes");
  const [linkQuery, setLinkQuery] = useState("");

  const { data: listData } = useListNodes(undefined);
  const suggestions = linkQuery.trim()
    ? (listData?.items ?? [])
        .filter((n) => n.title.toLowerCase().includes(linkQuery.toLowerCase()))
        .slice(0, 6)
    : [];

  const save = () => {
    const tagArr = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const wireLinks = links.map((l) => ({ to: l.to, relation: l.relation, sources: [] }));

    let draft: Draft;
    if (kind === "event") {
      draft = {
        kind: "event",
        id: editing?.editingId ?? null,
        title,
        date: { Point: dateRaw },
        tags: tagArr,
        links: wireLinks,
        body,
      };
    } else if (kind === "document") {
      draft = {
        kind: "document",
        id: editing?.editingId ?? null,
        title,
        url: url || null,
        tags: tagArr,
        links: wireLinks,
        body,
      };
    } else if (kind === "entity") {
      draft = {
        kind: "entity",
        id: editing?.editingId ?? null,
        name: title,
        entity_type: entityType,
        tags: tagArr,
        links: wireLinks,
        body,
      };
    } else if (kind === "concept") {
      draft = {
        kind: "concept",
        id: editing?.editingId ?? null,
        name: title,
        tags: tagArr,
        links: wireLinks,
        body,
      };
    } else {
      draft = {
        kind: "claim",
        id: editing?.editingId ?? null,
        statement: title,
        status: claimStatus,
        tags: tagArr,
        links: wireLinks,
        body,
      };
    }

    upsert.mutate(
      { draft, dryRun: false },
      {
        onSuccess: (detail) => {
          select(detail.id);
          closeEditing();
        },
      },
    );
  };

  /* ── styles ── */
  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: "0.07em",
    color: "var(--ink-3)",
    fontWeight: 600,
    marginBottom: 8,
    display: "block",
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    height: 40,
    padding: "0 12px",
    border: "1px solid var(--line)",
    borderRadius: 9,
    background: "var(--bg)",
    color: "var(--ink)",
    fontSize: 14,
    outline: "none",
    fontFamily: "inherit",
    boxSizing: "border-box",
  };

  const optBtn = (active: boolean, color?: string): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    height: 34,
    padding: "0 13px",
    borderRadius: 8,
    border: `1px solid ${active ? (color ?? "var(--accent)") : "var(--line)"}`,
    background: active
      ? color
        ? `${color}22`
        : "var(--surface-2)"
      : "var(--surface)",
    color: active ? (color ?? "var(--ink)") : "var(--ink-2)",
    fontWeight: active ? 600 : 500,
    fontSize: 13,
    cursor: "pointer",
    fontFamily: "inherit",
  });

  return (
    <div
      onClick={closeEditing}
      style={{
        position: "fixed",
        inset: 0,
        background: "oklch(0.15 0.02 270 / 0.45)",
        backdropFilter: "blur(2px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 60,
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 620,
          maxWidth: "100%",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--surface)",
          border: "1px solid var(--line)",
          borderRadius: 16,
          boxShadow: "0 24px 70px var(--shadow)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            padding: "16px 20px",
            borderBottom: "1px solid var(--line)",
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.01em" }}>
            {editing?.editingId ? "Edit node" : "New node"}
          </span>
          <div style={{ flex: 1 }} />
          <button
            onClick={closeEditing}
            style={{
              width: 28,
              height: 28,
              border: "1px solid var(--line)",
              borderRadius: 7,
              background: "var(--surface)",
              color: "var(--ink-2)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
            }}
          >
            ✕
          </button>
        </div>

        {/* Scrollable body */}
        <div
          style={{
            flex: 1,
            overflow: "auto",
            padding: 20,
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          {/* Kind selector */}
          <div>
            <label style={labelStyle}>Node kind</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {KINDS.map((k) => (
                <button key={k} onClick={() => setKind(k)} style={optBtn(kind === k, `var(--c-${k})`)}>
                  <NodeGlyph kind={k} size={9} />
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          </div>

          {/* Title / Statement */}
          <div>
            <label style={labelStyle}>{kind === "claim" ? "Statement" : "Title"}</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === "claim"
                  ? "State the assertion under investigation…"
                  : `Name this ${kind}…`
              }
              style={inputStyle}
            />
          </div>

          {/* Date — event, document, concept, claim */}
          {kind !== "entity" && (
            <div>
              <label style={labelStyle}>Date</label>
              <input
                value={dateRaw}
                onChange={(e) => setDateRaw(e.target.value)}
                placeholder="1962-10-22 or 1962 or ~1960 or 44 BC"
                style={inputStyle}
              />
            </div>
          )}

          {/* URL — document only */}
          {kind === "document" && (
            <div>
              <label style={labelStyle}>Source URL</label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
                style={inputStyle}
              />
            </div>
          )}

          {/* Entity type */}
          {kind === "entity" && (
            <div>
              <label style={labelStyle}>Entity type</label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {ENTITY_TYPES.map((t) => (
                  <button key={t} onClick={() => setEntityType(t)} style={optBtn(entityType === t)}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Claim status */}
          {kind === "claim" && (
            <div>
              <label style={labelStyle}>Status</label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {CLAIM_STATUSES.map((s) => (
                  <button key={s} onClick={() => setClaimStatus(s)} style={optBtn(claimStatus === s)}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          <div>
            <label style={labelStyle}>
              Description{" "}
              <span
                style={{
                  textTransform: "none",
                  letterSpacing: 0,
                  color: "var(--ink-3)",
                  fontWeight: 400,
                }}
              >
                · markdown
              </span>
            </label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Notes, context, **emphasis**, `terms`…"
              style={{
                ...inputStyle,
                height: 84,
                resize: "vertical",
                lineHeight: 1.5,
                paddingTop: 9,
              }}
            />
          </div>

          {/* Tags */}
          <div>
            <label style={labelStyle}>
              Tags{" "}
              <span
                style={{
                  textTransform: "none",
                  letterSpacing: 0,
                  color: "var(--ink-3)",
                  fontWeight: 400,
                }}
              >
                · comma separated
              </span>
            </label>
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="policy, nuclear, 1962"
              style={inputStyle}
            />
          </div>

          {/* Typed links */}
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
            <label style={labelStyle}>Add typed link</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {QUICK_RELATIONS.map((r) => (
                <button key={r} onClick={() => setLinkRelation(r)} style={optBtn(linkRelation === r)}>
                  {r}
                </button>
              ))}
            </div>
            <div style={{ position: "relative" }}>
              <input
                value={linkQuery}
                onChange={(e) => setLinkQuery(e.target.value)}
                placeholder="Type to find a target node…"
                style={inputStyle}
              />
              {suggestions.length > 0 && (
                <div
                  style={{
                    position: "absolute",
                    top: 42,
                    left: 0,
                    right: 0,
                    background: "var(--surface)",
                    border: "1px solid var(--line)",
                    borderRadius: 9,
                    boxShadow: "0 10px 30px var(--shadow)",
                    zIndex: 5,
                    overflow: "hidden",
                    maxHeight: 200,
                    overflowY: "auto",
                  }}
                >
                  {suggestions.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => {
                        setLinks((prev) => [...prev, { to: s.id, relation: linkRelation }]);
                        setLinkQuery("");
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "9px 11px",
                        cursor: "pointer",
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLElement).style.background = "var(--surface-2)";
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLElement).style.background = "";
                      }}
                    >
                      <NodeGlyph kind={s.kind} size={9} />
                      <span style={{ flex: 1, fontSize: 13 }}>{s.title}</span>
                      <span
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: 10,
                          color: "var(--ink-3)",
                          textTransform: "uppercase",
                        }}
                      >
                        {s.kind}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {links.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                {links.map((l, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      background: "var(--surface-2)",
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "7px 10px",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      {l.relation} →
                    </span>
                    <span style={{ flex: 1, fontSize: 13 }}>{l.to}</span>
                    <button
                      onClick={() => setLinks((prev) => prev.filter((_, j) => j !== i))}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--ink-3)",
                        cursor: "pointer",
                        fontSize: 14,
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            justifyContent: "flex-end",
            gap: 10,
            padding: "14px 20px",
            borderTop: "1px solid var(--line)",
          }}
        >
          <button
            onClick={closeEditing}
            style={{
              height: 38,
              padding: "0 18px",
              border: "1px solid var(--line)",
              borderRadius: 9,
              background: "var(--surface)",
              color: "var(--ink)",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={upsert.isPending}
            style={{
              height: 38,
              padding: "0 22px",
              border: "none",
              borderRadius: 9,
              background: "var(--accent)",
              color: "var(--accent-ink)",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {upsert.isPending ? "Saving…" : "Save node"}
          </button>
        </div>
      </div>
    </div>
  );
}
