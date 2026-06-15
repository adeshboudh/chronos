import { useState, useEffect, useRef } from "react";
import { useUi } from "../stores/ui";
import { useUpsert, useListNodes, useNode } from "../api/hooks";
import { NodeGlyph } from "./NodeGlyph";
import { DatePicker } from "./DatePicker";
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
  const [dateMode, setDateMode] = useState<"point" | "range">("point");
  const [dateRaw, setDateRaw] = useState("");
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [url, setUrl] = useState("");
  const [entityType, setEntityType] = useState<EntityType>("person");
  const [claimStatus, setClaimStatus] = useState<ClaimStatus>("open");
  const [tags, setTags] = useState("");
  const [body, setBody] = useState("");
  const [entityIdList, setEntityIdList] = useState<string[]>([]);
  const [entityQuery, setEntityQuery] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [deathDate, setDeathDate] = useState("");
  const [roleList, setRoleList] = useState<Array<{ role: string; start: string; end: string }>>([]);
  const [links, setLinks] = useState<Array<{ to: string; relation: Relation }>>([]);
  const [linkRelation, setLinkRelation] = useState<Relation>("causes");
  const [linkQuery, setLinkQuery] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const hydrated = useRef(false);
  const { data: existingNode } = useNode(editing?.editingId ?? null);

  // Hydrate form from existing node when editing
  useEffect(() => {
    if (!existingNode || hydrated.current) return;
    hydrated.current = true;

    setKind(existingNode.kind as Kind);
    setTitle(existingNode.title);
    setBody(existingNode.body);
    setTags(existingNode.tags.join(", "));

    const fm = existingNode.frontmatter as Record<string, unknown>;

    if (existingNode.kind === "event") {
      setEntityIdList(existingNode.entities);
    }
    if (existingNode.kind === "event" && existingNode.date_raw) {
      const raw = existingNode.date_raw;
      if (raw.includes("/")) {
        const [start, end] = raw.split("/");
        setDateMode("range");
        setDateStart(start);
        setDateEnd(end === ".." ? "" : end);
      } else {
        setDateMode("point");
        setDateRaw(raw);
      }
    }
    if (existingNode.kind === "document") {
      setUrl((fm.url as string) ?? "");
      setDateRaw((fm.published_raw as string) ?? "");
    }
    if (existingNode.kind === "entity") {
      setEntityType((fm.type as EntityType) ?? "person");
      setBirthDate((fm.birth_date_raw as string) ?? "");
      setDeathDate((fm.death_date_raw as string) ?? "");
      const rawRoles = (fm.roles as Array<Record<string, unknown>> | undefined) ?? [];
      setRoleList(
        rawRoles.map((r) => ({
          role: (r.role as string) ?? "",
          start: (r.start_raw as string) ?? "",
          end: (r.end_raw as string) ?? "",
        })),
      );
    }
    if (existingNode.kind === "claim") {
      setClaimStatus((fm.status as ClaimStatus) ?? "open");
    }

    setLinks(
      existingNode.outbound.map((l) => ({
        to: l.other_id,
        relation: l.relation as Relation,
      }))
    );
  }, [existingNode]);

  const { data: listData } = useListNodes(undefined);
  const suggestions = linkQuery.trim()
    ? (listData?.items ?? [])
        .filter((n) => n.title.toLowerCase().includes(linkQuery.toLowerCase()))
        .slice(0, 6)
    : [];

  const { data: entityData } = useListNodes("entity");
  const entitySuggestions = entityQuery.trim()
    ? (entityData?.items ?? [])
        .filter(
          (n) =>
            !entityIdList.includes(n.id) &&
            (n.title.toLowerCase().includes(entityQuery.toLowerCase()) ||
              n.id.toLowerCase().includes(entityQuery.toLowerCase())),
        )
        .slice(0, 6)
    : [];
  const entityTitle = (id: string) =>
    (entityData?.items ?? []).find((n) => n.id === id)?.title ?? id;

  const save = () => {
    setSaveError(null);
    if (!title.trim()) { setSaveError("Title is required."); return; }
    if (kind === "event") {
      if (dateMode === "point" && !dateRaw.trim()) { setSaveError("Date is required for events."); return; }
      if (dateMode === "range" && !dateStart.trim()) { setSaveError("Start date is required for range events."); return; }
    }

    const tagArr = tags.split(",").map((t) => t.trim()).filter(Boolean);
    const wireLinks = links.map((l) => ({ to: l.to, relation: l.relation, sources: [] }));

    let draft: Draft;
    if (kind === "event") {
      const date = dateMode === "range"
        ? { Range: { start: dateStart.trim(), end: dateEnd.trim() || null } }
        : { Point: dateRaw.trim() };
      draft = {
        kind: "event",
        id: editing?.editingId ?? null,
        title,
        date,
        entities: entityIdList,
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
        published_date: dateRaw.trim() || null,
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
        birth_date: birthDate.trim() || null,
        death_date: deathDate.trim() || null,
        roles: roleList
          .filter((r) => r.role.trim())
          .map((r) => ({
            role: r.role.trim(),
            start: r.start.trim() || null,
            end: r.end.trim() || null,
          })),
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
        onError: (err) => {
          const msg = typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: string }).message)
            : JSON.stringify(err);
          setSaveError(msg);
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
        zIndex: 100,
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
          {/* Kind selector — new nodes only; editing locks kind to prevent silent file corruption */}
          {editing?.editingId ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <NodeGlyph kind={kind} size={11} />
              <span style={{ fontSize: 13, fontWeight: 600, color: `var(--c-${kind})` }}>
                {KIND_LABELS[kind]}
              </span>
            </div>
          ) : (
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
          )}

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

          {/* Date — event gets Point/Range toggle; document gets published date */}
          {kind === "event" && (
            <div>
              <label style={labelStyle}>Date</label>
              <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                {(["point", "range"] as const).map((m) => (
                  <button key={m} onClick={() => setDateMode(m)} style={optBtn(dateMode === m)}>
                    {m === "point" ? "Point" : "Range"}
                  </button>
                ))}
              </div>
              {dateMode === "point" ? (
                <DatePicker
                  value={dateRaw}
                  onChange={setDateRaw}
                  placeholder="Pick a date…"
                  inputStyle={inputStyle}
                />
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <DatePicker
                    value={dateStart}
                    onChange={setDateStart}
                    placeholder="Start date…"
                    inputStyle={inputStyle}
                  />
                  <DatePicker
                    value={dateEnd}
                    onChange={setDateEnd}
                    placeholder="End date (optional)…"
                    inputStyle={inputStyle}
                  />
                </div>
              )}
            </div>
          )}
          {/* Entities — event only: which persons/orgs this event belongs to */}
          {kind === "event" && (
            <div>
              <label style={labelStyle}>
                Entities{" "}
                <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                  · who this event belongs to
                </span>
              </label>
              {entityIdList.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                  {entityIdList.map((id) => (
                    <span
                      key={id}
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 6, height: 26,
                        padding: "0 6px 0 10px", borderRadius: 7, fontSize: 12, fontWeight: 600,
                        background: "var(--c-entity-bg)", border: "1px solid var(--c-entity)", color: "var(--ink)",
                      }}
                    >
                      {entityTitle(id)}
                      <button
                        onClick={() => setEntityIdList(entityIdList.filter((x) => x !== id))}
                        style={{
                          width: 16, height: 16, border: "none", borderRadius: 4, cursor: "pointer",
                          background: "transparent", color: "var(--ink-3)", fontSize: 12, lineHeight: 1,
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div style={{ position: "relative" }}>
                <input
                  value={entityQuery}
                  onChange={(e) => setEntityQuery(e.target.value)}
                  placeholder="Search entities to link…"
                  style={inputStyle}
                />
                {entitySuggestions.length > 0 && (
                  <div
                    style={{
                      position: "absolute", top: 44, left: 0, right: 0, zIndex: 5,
                      background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 9,
                      boxShadow: "0 8px 24px var(--shadow)", overflow: "hidden",
                    }}
                  >
                    {entitySuggestions.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => { setEntityIdList([...entityIdList, n.id]); setEntityQuery(""); }}
                        style={{
                          display: "flex", alignItems: "center", gap: 8, padding: "8px 11px",
                          cursor: "pointer", fontSize: 13, color: "var(--ink)",
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      >
                        <NodeGlyph kind="entity" size={9} />
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: "var(--ink-3)" }}>{n.id}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {kind === "document" && (
            <div>
              <label style={labelStyle}>Published date</label>
              <DatePicker
                value={dateRaw}
                onChange={setDateRaw}
                placeholder="Pick publication date…"
                inputStyle={inputStyle}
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
          {/* Birth / Death dates — person entities */}
          {kind === "entity" && entityType === "person" && (
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>Birth date</label>
                <DatePicker
                  value={birthDate}
                  onChange={setBirthDate}
                  placeholder="Birth date…"
                  inputStyle={inputStyle}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>Death date</label>
                <DatePicker
                  value={deathDate}
                  onChange={setDeathDate}
                  placeholder="Death date (if applicable)…"
                  inputStyle={inputStyle}
                />
              </div>
            </div>
          )}

          {/* Roles / positions — entity. Render as bands inside the entity clip. */}
          {kind === "entity" && (
            <div>
              <label style={labelStyle}>
                Roles / positions{" "}
                <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--ink-3)", fontWeight: 400 }}>
                  · periods shown inside the lifespan clip
                </span>
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {roleList.map((r, i) => (
                  <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      value={r.role}
                      onChange={(e) => setRoleList(roleList.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
                      placeholder="Role, e.g. Prime Minister"
                      style={{ ...inputStyle, flex: 1.4 }}
                    />
                    <div style={{ flex: 1 }}>
                      <DatePicker
                        value={r.start}
                        onChange={(v) => setRoleList(roleList.map((x, j) => (j === i ? { ...x, start: v } : x)))}
                        placeholder="Start…"
                        inputStyle={inputStyle}
                      />
                    </div>
                    <div style={{ flex: 1 }}>
                      <DatePicker
                        value={r.end}
                        onChange={(v) => setRoleList(roleList.map((x, j) => (j === i ? { ...x, end: v } : x)))}
                        placeholder="End (blank = ongoing)…"
                        inputStyle={inputStyle}
                      />
                    </div>
                    <button
                      onClick={() => setRoleList(roleList.filter((_, j) => j !== i))}
                      style={{
                        width: 34, height: 40, flexShrink: 0, border: "1px solid var(--line)", borderRadius: 9,
                        background: "var(--surface)", color: "var(--ink-3)", cursor: "pointer", fontSize: 13,
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => setRoleList([...roleList, { role: "", start: "", end: "" }])}
                  style={{
                    alignSelf: "flex-start", height: 32, padding: "0 12px", border: "1px dashed var(--line)",
                    borderRadius: 8, background: "transparent", color: "var(--ink-2)", cursor: "pointer",
                    fontSize: 12, fontWeight: 600, fontFamily: "inherit",
                  }}
                >
                  + Add role
                </button>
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
            flexDirection: "column",
            gap: 8,
            padding: "14px 20px",
            borderTop: "1px solid var(--line)",
          }}
        >
          {saveError && (
            <div style={{
              fontSize: 12,
              color: "var(--c-claim)",
              background: "var(--c-claim-bg)",
              border: "1px solid var(--c-claim)",
              borderRadius: 8,
              padding: "7px 12px",
            }}>
              {saveError}
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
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
    </div>
  );
}
